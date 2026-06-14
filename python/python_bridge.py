#!/usr/bin/env python3
"""
python_bridge.py
================
Flask HTTP server that acts as the ML prediction bridge between the
Node.js dashboard and the p1.py fish-species prediction model.

Endpoint
--------
POST /predict
  Body (JSON):
    {
      "waterData": {
        "dissolvedOxygen": 7.2,
        "turbidity": 3.0,
        "temperature": 26.0,
        "ammonia": 0.2,
        "ph": 7.5
      },
      "projectTitle": "Pond A – Water Quality Trial",
      "testNumber": 1
    }
  Response (JSON): full prediction document from p1.predict_document()

GET /health  – liveness check (returns 200 OK)
GET /snapshot – returns latest live sensor reading (set by serial reader)

Internal endpoint used by serial_reader.py
POST /update-snapshot  – updates in-memory latest sensor snapshot
"""
import p1
import os
import sys
import json
import logging
import threading
from datetime import datetime
from flask import Flask, request, jsonify

# ─── Add parent dir to path so p1.py can be imported ────────────────────────
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [bridge] %(levelname)s %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S',
)
log = logging.getLogger(__name__)

# ─── Import ML model (p1.py) ─────────────────────────────────────────────────
try:
    import p1
    MODEL_READY = True
    log.info("ML model (p1.py) loaded successfully")
except Exception as exc:
    MODEL_READY = False
    log.error(f"Failed to load p1.py: {exc}")
    log.warning("Server will start but /predict will return 503 until model is fixed")

# ─── Shared in-memory snapshot (updated by serial_reader) ───────────────────
_snapshot_lock = threading.Lock()
_latest_snapshot = None   # dict: { ph, dissolvedOxygen, turbidity, temperature, ammonia, timestamp }

app = Flask(__name__)


# ─── Routes ──────────────────────────────────────────────────────────────────

@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'ok',
        'model_ready': MODEL_READY,
        'snapshot_available': _latest_snapshot is not None,
        'timestamp': datetime.utcnow().isoformat() + 'Z',
    }), 200


@app.route('/snapshot', methods=['GET'])
def get_snapshot():
    with _snapshot_lock:
        snap = _latest_snapshot
    if snap is None:
        return jsonify({'success': False, 'message': 'No sensor data received yet'}), 404
    return jsonify({'success': True, 'data': snap}), 200


@app.route('/update-snapshot', methods=['POST'])
def update_snapshot():
    """Called by serial_reader.py every time new ESP32 RX data arrives."""
    global _latest_snapshot
    body = request.get_json(force=True, silent=True)
    if not body:
        return jsonify({'success': False, 'message': 'Empty body'}), 400

    required = ['ph', 'dissolvedOxygen', 'turbidity', 'temperature', 'ammonia']
    missing = [k for k in required if k not in body]
    if missing:
        return jsonify({'success': False, 'message': f'Missing fields: {missing}'}), 400

    snap = {
        'ph':              float(body['ph']),
        'dissolvedOxygen': float(body['dissolvedOxygen']),
        'turbidity':       float(body['turbidity']),
        'temperature':     float(body['temperature']),
        'ammonia':         float(body.get('ammonia', 0)),
        'timestamp':       datetime.utcnow().isoformat() + 'Z',
    }
    with _snapshot_lock:
        _latest_snapshot = snap

    log.info(f"Snapshot updated: pH={snap['ph']} DO={snap['dissolvedOxygen']} "
             f"T={snap['temperature']} Turb={snap['turbidity']}")
    return jsonify({'success': True, 'data': snap}), 200


@app.route('/predict', methods=['POST'])
def predict():
    """
    Run fish-species ML prediction.
    Called by Node.js projectController.createTestWithAmmonia().
    """
    if not MODEL_READY:
        return jsonify({
            'success': False,
            'message': 'ML model not ready. Check dataset path and p1.py.',
        }), 503

    body = request.get_json(force=True, silent=True)
    if not body or 'waterData' not in body:
        return jsonify({'success': False, 'message': 'waterData is required'}), 400

    wd = body['waterData']
    project_title = body.get('projectTitle', 'Unknown Project')
    test_number   = body.get('testNumber', 1)

    required_fields = ['dissolvedOxygen', 'turbidity', 'temperature', 'ammonia', 'ph']
    missing = [f for f in required_fields if f not in wd]
    if missing:
        return jsonify({'success': False, 'message': f'Missing waterData fields: {missing}'}), 400

    try:
        water_data_for_model = {
            'dissolvedOxygen': float(wd['dissolvedOxygen']),
            'turbidity':       float(wd['turbidity']),
            'temperature':     float(wd['temperature']),
            'ammonia':         float(wd['ammonia']),
            'ph':              float(wd['ph']),
        }

        log.info(f"Running prediction for '{project_title}' test #{test_number}: {water_data_for_model}")

        result = p1.predict_document(
            water_data=water_data_for_model,
            projectTitle=project_title,
            testNumber=test_number,
        )

        log.info(f"Prediction OK — species: {result.get('fishPrediction', {}).get('predictedSpecies', [])}")
        return jsonify({'success': True, **result}), 200

    except Exception as exc:
        log.error(f"Prediction error: {exc}", exc_info=True)
        return jsonify({'success': False, 'message': str(exc)}), 500


# ─── Entry point ─────────────────────────────────────────────────────────────
if __name__ == '__main__':
    port = int(os.environ.get('BRIDGE_PORT', 8001))
    log.info(f"Python bridge starting on port {port}")
    app.run(host='0.0.0.0', port=port, debug=False, threaded=True)
