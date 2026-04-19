# AquaPro — Offline AI Water Monitoring System

> **Jetson Nano 2GB · ESP32 · MongoDB 4.4 · Node.js 16 · Python 3.10 · Docker**

Fully offline AI-powered aquaculture monitoring system. Sensor data flows from ESP32 via USB serial into the Jetson Nano, where a Random Forest model predicts optimal fish species for the pond conditions. Results are stored in local MongoDB and shown on a live web dashboard.

---

## Architecture

```
[Pond Sensors]
     │  (digital signal)
     ▼
[ESP32 TX]  ──── ESP-NOW wireless ────▶  [ESP32 RX]
                                               │
                                          USB Serial
                                               │
                               ┌───────────────▼────────────────────────────┐
                               │            Jetson Nano 2GB                 │
                               │                                             │
                               │   ┌──────────────────────────────────────┐ │
                               │   │  Docker Network: aquapro_net          │ │
                               │   │                                       │ │
                               │   │  ┌───────────┐   ┌────────────────┐  │ │
                               │   │  │  MongoDB  │   │  Node.js App   │  │ │
                               │   │  │  :27017   │◀──│  :5000         │  │ │
                               │   │  └───────────┘   └───────┬────────┘  │ │
                               │   │                          │            │ │
                               │   │  ┌───────────────────────▼──────────┐│ │
                               │   │  │  Python Bridge (Flask)  :8001    ││ │
                               │   │  │  Runs p1.py ML prediction        ││ │
                               │   │  └──────────────────────────────────┘│ │
                               │   │                                       │ │
                               │   │  ┌──────────────────────────────────┐│ │
                               │   │  │  Serial Reader                   ││ │
                               │   │  │  Reads /dev/ttyUSB0 (ESP32 RX)   ││ │
                               │   │  │  → Node.js live-reading API      ││ │
                               │   │  │  → Python bridge snapshot        ││ │
                               │   │  └──────────────────────────────────┘│ │
                               │   └──────────────────────────────────────┘ │
                               └────────────────────────────────────────────┘
                                                    │
                                        [Web Dashboard :5000]
                                    http://<jetson-ip>:5000
                                    (any device on same WiFi)
```

---

## Folder Structure

```
aquapro-system/
│
├── aquapro/                   ← Web app (cloned from GitHub + 2 fixed files)
│   ├── server.js              (unchanged from GitHub)
│   ├── package.json           (unchanged)
│   ├── .env                   ← FIXED: added PYTHON_BRIDGE_URL
│   ├── config/db.js           (unchanged)
│   ├── middleware/            (unchanged)
│   ├── models/                (unchanged)
│   ├── routes/                (unchanged)
│   ├── controllers/
│   │   ├── monitoringController.js  ← FIXED: exports getLatestSnapshot()
│   │   └── projectController.js    ← FIXED: createTestWithAmmonia runs ML
│   ├── public/                ← COPY FROM GITHUB CLONE (see Step 3)
│   └── seed.js                (unchanged)
│
├── python/
│   ├── p1.py                  ← ML prediction script (unchanged logic)
│   ├── python_bridge.py       ← Flask API that wraps p1.py
│   ├── serial_reader.py       ← Reads ESP32 RX USB serial
│   └── requirements.txt
│
├── data/
│   └── dataset4.xlrd          ← YOU must copy this here (see Step 4)
│
├── Dockerfile                 ← Node.js container
├── Dockerfile.python          ← Python container (bridge + serial reader)
├── docker-compose.yml         ← Orchestrates all 4 services
├── aquapro.sh                 ← 🚀 Master launcher script
└── README.md
```

---

## Step-by-Step Setup on Jetson Nano

### Step 1 — Install Docker (if not already installed)

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker

# Install docker-compose
sudo apt install docker-compose -y

# Verify
docker --version
docker-compose --version
```

### Step 2 — Clone this project to Jetson

```bash
git clone https://github.com/keerthi-raj-m-p/aquapro aquapro-system
cd aquapro-system
```

Or if you have the files as a ZIP:
```bash
unzip aquapro-patch.zip -d aquapro-system
cd aquapro-system
```

### Step 3 — Clone the GitHub web app + apply fixed backend files

The `public/` folder (HTML, CSS, JS frontend) comes from the original GitHub repo.
The two fixed controller files are provided in this package.

```bash
# Clone the original GitHub repo to get the frontend
git clone https://github.com/keerthi-raj-m-p/aquapro /tmp/aquapro_github

# Copy the public folder (frontend — unchanged)
cp -r /tmp/aquapro_github/public aquapro/public/

# The fixed backend files (controllers, .env) are already in aquapro/
# Verify structure
ls aquapro/public/   # should show index.html, css/, js/
```

### Step 4 — Place your ML dataset

```bash
# The Python bridge needs dataset4.xlrd to load the ML model
cp /path/to/dataset4.xlrd data/

# Verify
ls -lh data/dataset4.xlrd
```

### Step 5 — Find your ESP32 RX serial port

Plug in the ESP32 RX via USB, then:

```bash
ls /dev/ttyUSB* /dev/ttyACM* 2>/dev/null
# Common values:
#   /dev/ttyUSB0   (CP2102 USB-UART chip)
#   /dev/ttyACM0   (CH340 or native USB)
```

If your device is NOT `/dev/ttyUSB0`, edit `docker-compose.yml`:
```yaml
serial-reader:
  devices:
    - /dev/ttyACM0:/dev/ttyUSB0   # ← change left side to your device
  environment:
    SERIAL_PORT: /dev/ttyUSB0     # ← keep right side as-is (inside container)
```

### Step 6 — Launch everything

```bash
chmod +x aquapro.sh
./aquapro.sh start
```

First run downloads Docker images and builds — takes **5–10 minutes** on Jetson.
Subsequent starts take ~30 seconds.

### Step 7 — Access the dashboard

```bash
./aquapro.sh ip    # shows your Jetson LAN IP
```

Open on any device on the same network:
```
http://<jetson-ip>:5000
```

Default login: **username** `keerthi` | **password** `keerthi@18`

---

## How It Works — Data Flow

### Real-Time Monitoring Flow

```
ESP32 TX → (JSON via ESP-NOW) → ESP32 RX → (USB Serial) → serial_reader.py
  │
  ├── POST /api/monitoring/live-reading → Node.js stores in memory
  │     └── Every 60s → saved to MongoDB (water_monitoring_data collection)
  │
  └── POST /update-snapshot → Python bridge stores latest sensor values
        └── Used when a test is created
```

**What the dashboard shows in real time:**
- pH, Dissolved Oxygen, Turbidity, Temperature, Ammonia line charts
- Last 4 hours of data (older records auto-cleaned)
- 30-minute trend predictions per parameter

### Test (Fish Species Prediction) Flow

```
User → enters ammonia value → clicks "Run Test"
  │
  ▼
Frontend: POST /api/projects/create-test  { projectId, ammonia }
  │
  ▼
Node.js projectController.createTestWithAmmonia()
  ├── 1. getLatestSnapshot() — get pH, DO, turbidity, temp from live ESP32 data
  ├── 2. Combine with user-entered ammonia
  └── 3. POST /predict → Python bridge
               │
               ▼
         p1.predict_document(waterData)
           - Random Forest prediction (300 trees)
           - Ecological rule engine
           - Returns: predictedSpecies, removedPredators,
                      groupedSpecies, cultureSystem, stockingRatio
               │
               ▼
  4. Save complete test to MongoDB (Project.tests[])
  5. Return to frontend → dashboard shows results
```

### MongoDB Collections

**`projects`** — one document per user (identified by phone number as unique ID):
```json
{
  "_id": "...",
  "name": "Rajesh Kumar",
  "phoneNumber": "9876543210",
  "email": "rajesh@farm.in",
  "place": "Mangalore",
  "tests": [
    {
      "waterParameters": { "ph": 7.2, "dissolvedOxygen": 6.8, "turbidity": 22, "ammonia": 0.3, "temperature": 28 },
      "fishPrediction": {
        "predictedSpecies": ["Catla", "Rohu", "Mrigal", "Silver Carp", "Grass Carp"],
        "removedPredators": ["Snakehead"],
        "groupedSpecies": { "surface": [...], "middle": [...], "bottom": [...], "vegetation": [...] }
      },
      "stackingData": {
        "cultureSystem": "Polyculture",
        "priority": "High",
        "status": "Approved",
        "stockingRatio": { "Catla": "10–15%", "Silver Carp": "30–35%", ... }
      }
    }
  ]
}
```

**`water_monitoring_data`** — time-series realtime readings (auto-purged after 4 hours):
```json
{
  "pH": 7.2,
  "dissolvedOxygen": 6.8,
  "turbidity": 22.0,
  "temperature": 28.5,
  "ammonia": 0.3,
  "timestamp": "2026-04-19T10:30:00Z"
}
```

---

## ESP32 Code Reference

The ESP32 TX and RX code is **unchanged**. Keep them as-is.

**TX sends** (every 2 seconds):
```json
{"ph": 7.2, "temp": 28.5, "turbidity": 30, "do": 6}
```

**RX prints to serial** (what serial_reader.py reads):
```
Received: {"ph":7.2,"temp":28.5,"turbidity":30,"do":6}
From MAC: 38:18:2B:8B:59:48
```

The serial reader handles both the `Received: ` prefix and skips `From MAC:` lines.

---

## Useful Commands

```bash
# Start everything
./aquapro.sh start

# Check health of all containers
./aquapro.sh status

# Watch all logs live
./aquapro.sh logs

# Watch only serial reader (debug ESP32 data)
./aquapro.sh logs serial

# Watch only ML bridge (debug predictions)
./aquapro.sh logs bridge

# Watch only Node.js API (debug REST calls)
./aquapro.sh logs nodejs

# Insert sample demo data
./aquapro.sh seed

# Stop everything (data preserved)
./aquapro.sh stop

# Open shell inside a running container
./aquapro.sh shell nodejs
./aquapro.sh shell bridge

# Get Jetson IP for dashboard access
./aquapro.sh ip

# Full reset (DELETES ALL DATA)
./aquapro.sh reset
```

---

## Troubleshooting

### ESP32 data not appearing on dashboard

```bash
# 1. Check serial port is detected
ls /dev/ttyUSB* /dev/ttyACM*

# 2. Check serial reader logs
./aquapro.sh logs serial

# 3. Confirm ESP32 RX is printing JSON lines
# Open Arduino Serial Monitor on another PC to verify output

# 4. If port is /dev/ttyACM0 instead of /dev/ttyUSB0,
#    update docker-compose.yml devices section
```

### ML prediction returns "Pending" status

```bash
# 1. Check Python bridge is healthy
./aquapro.sh logs bridge

# 2. Verify dataset is present
ls -lh data/dataset4.xlrd

# 3. Test bridge directly
curl http://localhost:8001/health

# 4. Check bridge can load model
./aquapro.sh shell bridge
> python -c "import p1; print('Model OK')"
```

### MongoDB connection failed

```bash
# Check MongoDB is running
./aquapro.sh status

# Check logs
./aquapro.sh logs mongodb

# Verify data volume exists
docker volume ls | grep aquapro
```

### "Illegal instruction" error on Jetson

This means a package was compiled for x86 not ARM64. Fix:

```bash
# Rebuild Python image without cache
docker-compose build --no-cache python-bridge
```

MongoDB 4.4 is specifically chosen because it's the last version compatible
with the Jetson Nano's ARM Cortex-A57 CPU.

### Dashboard not loading on another device

```bash
# 1. Get Jetson IP
./aquapro.sh ip

# 2. Verify Node.js is running on 0.0.0.0 not 127.0.0.1
./aquapro.sh logs nodejs | grep "running"

# 3. Check firewall
sudo ufw allow 5000
```

### Serial reader keeps disconnecting

The ESP32 RX may be resetting. Check:
- USB cable quality (data cable, not charge-only)
- ESP32 RX code — ensure `Serial.begin(115200)` matches `SERIAL_BAUD=115200`
- Try a powered USB hub if Jetson USB power is insufficient

---

## What Was Fixed vs What Is New

### Fixed files from the original GitHub repo

| File | What was wrong | What was fixed |
|------|---------------|----------------|
| `controllers/projectController.js` | `createTestWithAmmonia` saved placeholder zeros for all parameters; prediction never ran | Now reads live sensor snapshot + calls Python bridge for ML prediction before saving |
| `controllers/monitoringController.js` | `latestSensorSnapshot` was private, no way for other modules to read it | Added `exports.getLatestSnapshot = () => latestSensorSnapshot` |
| `.env` | `MONGO_URI` pointed to `localhost` (breaks inside Docker network); no Python bridge URL | Changed to `mongodb://mongodb:27017/jetson`; added `PYTHON_BRIDGE_URL` |

### New files (not in original GitHub repo)

| File | Purpose |
|------|---------|
| `python/p1.py` | ML model (same logic as original; deployed inside container) |
| `python/python_bridge.py` | Flask HTTP server wrapping p1.py; called by Node.js |
| `python/serial_reader.py` | Reads ESP32 RX USB serial; pushes live data to Node.js + bridge |
| `python/requirements.txt` | Python dependencies |
| `Dockerfile` | Node.js 16 container for the web app |
| `Dockerfile.python` | Python 3.10 container for bridge + serial reader |
| `docker-compose.yml` | Orchestrates MongoDB + Node.js + Python bridge + serial reader |
| `aquapro.sh` | Single bash script to start/stop/monitor everything |

---

## RAM Usage on Jetson Nano 2GB

| Service | Approx RAM |
|---------|-----------|
| MongoDB 4.4 (cache=0.25GB) | ~350 MB |
| Node.js 16 | ~120 MB |
| Python bridge (ML model loaded) | ~300 MB |
| Serial reader | ~50 MB |
| OS + Docker overhead | ~400 MB |
| **Total** | **~1.2 GB** (safe for 2GB) |

---

## License

MIT — same as the original aquapro repository.
