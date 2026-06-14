#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
p1.py — AquaPro Fish Species Prediction Engine
===============================================
Model    : RandomForestClassifier (96.6% accuracy, 56 species combos)
Dataset  : dataset4.xlsx (Sheet 1, 4857 labeled rows)
Called by: python_bridge.py → POST /predict

Logic follows the uploaded reference code:
  1. Load & clean dataset (drop NaN species rows)
  2. Normalize species labels (comma-split, tilapia variants → "Tilapia")
  3. Build combo-map → list_id encoding
  4. Train RF (n_estimators=300, max_depth=20, min_samples_leaf=3, balanced)
  5. validate_input()   — sanity check on 5 water parameters
  6. predict_species()  — ML model predicts species combo from water params
  7. decision_engine()  — remove predators → FAO preferred-order culture system
  8. predict_document() — main entry point called by python_bridge.py

Output keys (required by projectController.js in zip):
  { testNumber, projectTitle, status, waterParameters,
    fishPrediction: { predictedSpecies, removedPredators, groupedSpecies },
    stackingData:   { cultureSystem, priority, status },
    stockingRatio   ← top-level key (projectController reads here)
  }
"""

import os
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score

# =====================================================
# 1. LOAD DATASET
# =====================================================
# FILE_PATH comes from env var so Docker mounts work.
# Default path matches the docker-compose volume mount.

FILE_PATH = os.environ.get("DATASET_PATH", "/home/aqua/fish1/dataset4.xlrd")

if not os.path.isfile(FILE_PATH):
    raise FileNotFoundError(
        f"Dataset not found: {FILE_PATH}\n"
        "Place dataset4.xlrd (or .xlsx) in ./data/\n"
        "docker-compose mounts ./data → /home/aqua/fish1 inside the container."
    )

# engine='openpyxl' handles both genuine .xlsx and files named .xlrd
data = pd.read_excel(FILE_PATH, engine="openpyxl")

FEATURES = ['DO', 'TURBIDITY', 'TEMP', 'AMMONIA(mg/l)', 'PH']
TARGET   = 'species'

data = data[FEATURES + [TARGET]]
data = data[data[TARGET].notna()].reset_index(drop=True)

print(f"[p1] Dataset loaded — {len(data)} labeled rows")

# =====================================================
# 2. NORMALIZE SPECIES LABELS
# =====================================================
# The species column contains comma-separated names.
# Tilapia variants (Mozambique, Nile, plain) are collapsed to "Tilapia".

def normalize_species(species_string):
    """
    Split comma-separated species string, collapse Tilapia variants,
    return sorted unique tuple for consistent combo encoding.
    """
    parts   = [x.strip() for x in str(species_string).split(',')]
    cleaned = []
    tilapia_found = False

    for sp in parts:
        if "tilapia" in sp.lower():
            tilapia_found = True
        else:
            cleaned.append(sp)

    if tilapia_found:
        cleaned.append("Tilapia")

    return tuple(sorted(set(cleaned)))


data['species_tuple'] = data[TARGET].apply(normalize_species)

# Build encoding maps
combo_map     = {combo: idx for idx, combo in enumerate(data['species_tuple'].unique())}
id_to_species = {idx: list(combo) for combo, idx in combo_map.items()}
data['list_id'] = data['species_tuple'].apply(lambda x: combo_map.get(x))

print(f"[p1] Unique species combinations: {len(combo_map)}")

# =====================================================
# 3. TRAIN RANDOM FOREST MODEL
# =====================================================

X = data[FEATURES].replace([np.inf, -np.inf], np.nan)
X = X.fillna(X.mean())
y = data['list_id']

# Use stratify only when every class has >= 2 samples
min_class_count = y.value_counts().min()
stratify_option = y if min_class_count >= 2 else None

X_train, X_test, y_train, y_test = train_test_split(
    X, y,
    test_size=0.2,
    random_state=42,
    stratify=stratify_option
)

rf_model = RandomForestClassifier(
    n_estimators=300,
    max_depth=20,
    min_samples_leaf=3,
    class_weight='balanced',   # handles class imbalance in combo labels
    random_state=42,
    n_jobs=-1
)

rf_model.fit(X_train, y_train)

accuracy = round(accuracy_score(y_test, rf_model.predict(X_test)) * 100, 2)
print(f"[p1] Model trained — accuracy: {accuracy}%")

# =====================================================
# 4. INPUT VALIDATION
# =====================================================
# Basic sanity checks on water parameters.
# Rejects physically impossible or extremely unsafe values
# before passing to the ML model.

def validate_input(water_data):
    """
    Validate water parameter ranges.
    Returns (is_valid: bool, message: str).
    """
    do        = water_data.get('dissolvedOxygen', 0)
    ammonia   = water_data.get('ammonia',         0)
    ph        = water_data.get('ph',              7)
    temp      = water_data.get('temperature',     25)
    turbidity = water_data.get('turbidity',       0)

    if do < 3:
        return False, "Low dissolved oxygen — below minimum viable level (3 mg/L)"
    if do > 20:
        return False, "Dissolved oxygen unrealistically high (> 20 mg/L)"
    if ammonia < 0:
        return False, "Ammonia cannot be negative"
    if ammonia > 1:
        return False, "High ammonia — toxic for most species (> 1 mg/L)"
    if ph < 5 or ph > 9:
        return False, "pH out of safe aquaculture range (5–9)"
    if temp < 0 or temp > 40:
        return False, "Temperature out of viable range (0–40 °C)"
    if turbidity < 0:
        return False, "Turbidity cannot be negative"
    if turbidity > 300:
        return False, "Turbidity too high — excessive for aquaculture (> 300 NTU)"

    return True, "OK"

# =====================================================
# 5. ECOLOGICAL RULES
# =====================================================
# Species that are predatory or ecologically incompatible
# with a managed polyculture pond are removed before
# the FAO culture system is selected.

PREDATORS = [
    'Snakehead (Murrel)',
    'Barramundi',
    'Asian Seabass',
    'Catfish (Clarias)',
    'Walking Catfish',
    'Magur',
    'Singhi',
]

# FAO ecological niche groups
SURFACE    = {'Catla', 'Silver Carp'}
MIDDLE     = {'Rohu', 'Tilapia', 'Pearlspot', 'Milkfish', 'Mullet'}
BOTTOM     = {'Mrigal', 'Common Carp', 'Pangasius'}
VEGETATION = {'Grass Carp'}


def remove_predators(species_list):
    """
    Separate predators / incompatible species from approved species.
    Returns (approved_list, removed_list).
    """
    approved = []
    removed  = []
    for sp in species_list:
        if sp in PREDATORS:
            removed.append(sp)
        else:
            approved.append(sp)
    return approved, removed


def assign_groups(species_list):
    """
    Map species to FAO ecological niche groups.
    Returns dict with keys: surface, middle, bottom, vegetation.
    """
    groups = {
        'surface':    [],
        'middle':     [],
        'bottom':     [],
        'vegetation': [],
    }
    for sp in species_list:
        if sp in SURFACE:       groups['surface'].append(sp)
        elif sp in MIDDLE:      groups['middle'].append(sp)
        elif sp in BOTTOM:      groups['bottom'].append(sp)
        elif sp in VEGETATION:  groups['vegetation'].append(sp)
    return groups

# =====================================================
# 6. STOCKING RATIO SYSTEMS (FAO composite culture)
# =====================================================

def six_species():
    return {
        'Catla': 15, 'Silver Carp': 25, 'Rohu': 20,
        'Mrigal': 15, 'Common Carp': 15, 'Grass Carp': 10,
    }

def five_species():
    return {
        'Catla': 15, 'Silver Carp': 20, 'Rohu': 25,
        'Mrigal': 20, 'Grass Carp': 20,
    }

def four_species():
    return {
        'Catla': 30, 'Rohu': 30, 'Mrigal': 20, 'Common Carp': 20,
    }

def three_species():
    return {
        'Catla': 40, 'Rohu': 30, 'Common Carp': 30,
    }

# =====================================================
# 7. DECISION ENGINE
# =====================================================

# FAO preferred species in priority order (surface → column → bottom → veg)
PREFERRED_ORDER = ['Catla', 'Silver Carp', 'Rohu', 'Mrigal', 'Common Carp', 'Grass Carp']


def decision_engine(ml_species):
    """
    Takes ML-predicted species list.
    1. Removes predators / incompatible species.
    2. Filters to FAO preferred species in priority order.
    3. Auto-corrects ecological gap (Mrigal without Common Carp).
    4. Selects FAO culture system (6 → 5 → 4 → 3 species).
    5. Returns (system, priority, status, removed, groups, ratio, final_species).
    """
    # Step 1: Remove predators
    clean_species, removed = remove_predators(ml_species)
    clean_species = list(dict.fromkeys(clean_species))   # preserve order, remove dups

    # Step 2: Keep only FAO-preferred species in priority order
    recognized = [sp for sp in PREFERRED_ORDER if sp in clean_species]

    # Step 3: Auto-correct — Mrigal needs Common Carp (bottom niche complement)
    if 'Mrigal' in recognized and 'Common Carp' not in recognized:
        recognized.append('Common Carp')

    species_set = set(recognized)

    # Step 4: Select culture system
    # ── 6 Species Polyculture (best FAO system) ───────────────────────────
    if len(species_set) >= 6 and set(PREFERRED_ORDER).issubset(species_set):
        final_species = PREFERRED_ORDER
        return (
            'Polyculture',
            'High',
            'Approved',
            removed,
            assign_groups(final_species),
            six_species(),
            final_species,
        )

    # ── 5 Species Culture ─────────────────────────────────────────────────
    elif len(recognized) >= 5:
        final_species = PREFERRED_ORDER[:5]
        return (
            '5-Species Culture',
            'High',
            'Approved',
            removed,
            assign_groups(final_species),
            five_species(),
            final_species,
        )

    # ── 4 Species Composite Culture ───────────────────────────────────────
    elif len(recognized) >= 4:
        final_species = ['Catla', 'Rohu', 'Mrigal', 'Common Carp']
        return (
            '4-Species Composite Culture',
            'Medium',
            'Approved',
            removed,
            assign_groups(final_species),
            four_species(),
            final_species,
        )

    # ── 3 Species Basic Culture (default fallback) ────────────────────────
    else:
        final_species = ['Catla', 'Rohu', 'Common Carp']
        return (
            '3-Species Basic Culture',
            'Basic',
            'Approved',
            removed,
            assign_groups(final_species),
            three_species(),
            final_species,
        )

# =====================================================
# 8. MAIN PREDICTION FUNCTION
# =====================================================
# Called by python_bridge.py → POST /predict
# Signature must not change — python_bridge.py depends on it.

def predict_document(water_data, projectTitle=None, testNumber=None):
    """
    Full prediction pipeline.

    Parameters
    ----------
    water_data : dict
        Keys: dissolvedOxygen, turbidity, temperature, ammonia, ph
    projectTitle : str, optional
    testNumber : int, optional

    Returns
    -------
    dict
        MongoDB-ready prediction document.
        stockingRatio is at the TOP LEVEL (required by projectController.js).
    """

    # ── Step 1: Validate input ──────────────────────────────────────────────
    valid, validation_msg = validate_input(water_data)

    if not valid:
        return {
            'testNumber':   testNumber,
            'projectTitle': projectTitle,
            'status':       'Rejected',

            'waterParameters': water_data,

            'fishPrediction': {
                'predictedSpecies': [],
                'removedPredators': [],
                'groupedSpecies': {
                    'surface': [], 'middle': [], 'bottom': [], 'vegetation': []
                },
            },

            'stackingData': {
                'cultureSystem': 'Invalid',
                'priority':      'Low',
                'status':        validation_msg,
            },

            'stockingRatio': {},   # top-level key
        }

    # ── Step 2: Prepare ML input ────────────────────────────────────────────
    sample_df = pd.DataFrame(
        [[
            float(water_data['dissolvedOxygen']),
            float(water_data['turbidity']),
            float(water_data['temperature']),
            float(water_data['ammonia']),
            float(water_data['ph']),
        ]],
        columns=FEATURES
    )

    # ── Step 3: ML prediction ───────────────────────────────────────────────
    list_id    = rf_model.predict(sample_df)[0]
    ml_species = id_to_species.get(list_id, [])

    # Remove 'nan' entries that may appear from malformed dataset rows
    ml_species = [sp for sp in ml_species if sp != 'nan']

    # ── Step 4: Apply aquaculture rules (FAO decision engine) ───────────────
    system, priority, status, removed, groups, ratio, final_species = decision_engine(ml_species)

    # ── Step 5: Build MongoDB-ready output ──────────────────────────────────
    return {
        'testNumber':   testNumber,
        'projectTitle': projectTitle,
        'status':       'Completed',

        'waterParameters': water_data,

        'fishPrediction': {
            'predictedSpecies': final_species,
            'removedPredators': removed,
            'groupedSpecies':   groups,
        },

        'stackingData': {
            'cultureSystem': system,
            'priority':      priority,
            'status':        status,
        },

        'stockingRatio': ratio,   # top-level — projectController.js reads from here
    }
