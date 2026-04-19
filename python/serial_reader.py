#!/usr/bin/env python3
"""
serial_reader.py
================
Reads JSON sensor data from ESP32 RX via USB serial port on the Jetson Nano.

The ESP32 RX outputs lines like:
    Received: {"ph":7.2,"temp":28.5,"turbidity":30,"do":6}

This script:
1. Reads each JSON line from the serial port
2. Normalises field names  (do→dissolvedOxygen, temp→temperature, etc.)
3. Sends live reading to Node.js  POST /api/monitoring/live-reading
4. Sends snapshot   to Python bridge POST /update-snapshot
   (so Python bridge always knows the latest sensor values for test prediction)

Environment variables (all optional – defaults shown):
  SERIAL_PORT      /dev/ttyUSB0
  SERIAL_BAUD      115200
  NODEJS_URL       http://nodejs:5000
  BRIDGE_URL       http://python-bridge:8001
  RETRY_DELAY_SEC  5
"""

import os
import sys
import json
import time
import logging
import threading
import urllib.request
import urllib.error
from datetime import datetime, timezone

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [serial] %(levelname)s %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S',
)
log = logging.getLogger(__name__)

# ─── Config ──────────────────────────────────────────────────────────────────
SERIAL_PORT     = os.environ.get('SERIAL_PORT',     '/dev/ttyUSB0')
SERIAL_BAUD     = int(os.environ.get('SERIAL_BAUD', 115200))
NODEJS_URL      = os.environ.get('NODEJS_URL',      'http://nodejs:5000')
BRIDGE_URL      = os.environ.get('BRIDGE_URL',      'http://python-bridge:8001')
RETRY_DELAY     = int(os.environ.get('RETRY_DELAY_SEC', 5))

# ─── Field-name normalisation map ───────────────────────────────────────────
#  ESP32 TX code sends: {"ph":..., "temp":..., "turbidity":..., "do":...}
ALIAS_MAP = {
    'ph':              'ph',
    'PH':              'ph',
    'pH':              'ph',
    'temp':            'temperature',
    'temperature':     'temperature',
    'TEMP':            'temperature',
    'do':              'dissolvedOxygen',
    'DO':              'dissolvedOxygen',
    'dissolvedOxygen': 'dissolvedOxygen',
    'turbidity':       'turbidity',
    'TURBIDITY':       'turbidity',
    'ammonia':         'ammonia',
    'AMMONIA':         'ammonia',
    'nh3':             'ammonia',
}


def normalise(raw: dict) -> dict | None:
    """Convert raw ESP32 JSON keys to canonical names."""
    out = {}
    for raw_key, value in raw.items():
        canonical = ALIAS_MAP.get(raw_key)
        if canonical:
            try:
                out[canonical] = float(value)
            except (TypeError, ValueError):
                pass
    # Need at least ph + one more parameter
    if 'ph' not in out and 'dissolvedOxygen' not in out:
        return None
    # Fill missing optional fields with 0
    for field in ('ph', 'dissolvedOxygen', 'turbidity', 'temperature', 'ammonia'):
        out.setdefault(field, 0.0)
    return out


def post_json(url: str, payload: dict, timeout: int = 5) -> bool:
    """HTTP POST JSON payload. Returns True on success."""
    try:
        data = json.dumps(payload).encode('utf-8')
        req = urllib.request.Request(
            url,
            data=data,
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status in (200, 201)
    except Exception as exc:
        log.warning(f"POST {url} failed: {exc}")
        return False


def send_to_nodejs(reading: dict):
    """POST /api/monitoring/live-reading — stores snapshot in Node.js memory."""
    payload = {
        'pH':              reading['ph'],
        'dissolvedOxygen': reading['dissolvedOxygen'],
        'turbidity':       reading['turbidity'],
        'temperature':     reading['temperature'],
        'ammonia':         reading['ammonia'],
        'timestamp':       datetime.now(timezone.utc).isoformat(),
    }
    ok = post_json(f"{NODEJS_URL}/api/monitoring/live-reading", payload)
    if ok:
        log.info(f"→ Node.js OK  pH={payload['pH']} DO={payload['dissolvedOxygen']} "
                 f"T={payload['temperature']} Turb={payload['turbidity']}")
    return ok


def send_to_bridge(reading: dict):
    """POST /update-snapshot — keeps Python bridge snapshot current."""
    ok = post_json(f"{BRIDGE_URL}/update-snapshot", reading)
    if ok:
        log.debug("→ Bridge snapshot updated")
    return ok


def wait_for_service(url: str, name: str, check_path: str = '/health'):
    """Block until service is reachable (used at startup)."""
    full = f"{url}{check_path}"
    while True:
        try:
            with urllib.request.urlopen(full, timeout=3) as r:
                if r.status == 200:
                    log.info(f"{name} is reachable at {url}")
                    return
        except Exception:
            pass
        log.info(f"Waiting for {name} at {url} …")
        time.sleep(RETRY_DELAY)


# ─── Main loop ───────────────────────────────────────────────────────────────
def main():
    try:
        import serial  # pyserial
    except ImportError:
        log.error("pyserial not installed. Run:  pip install pyserial --break-system-packages")
        sys.exit(1)

    log.info(f"Serial reader starting — port={SERIAL_PORT} baud={SERIAL_BAUD}")
    log.info(f"Node.js  → {NODEJS_URL}")
    log.info(f"Bridge   → {BRIDGE_URL}")

    # Wait for downstream services to be ready
    log.info("Waiting for services …")
    # Run waits in parallel threads so startup is faster
    t1 = threading.Thread(target=wait_for_service, args=(NODEJS_URL, 'Node.js'), daemon=True)
    t2 = threading.Thread(target=wait_for_service, args=(BRIDGE_URL, 'Python bridge'), daemon=True)
    t1.start(); t2.start()
    t1.join();  t2.join()

    log.info("All services ready. Opening serial port …")

    while True:
        ser = None
        try:
            ser = serial.Serial(SERIAL_PORT, SERIAL_BAUD, timeout=2)
            log.info(f"Serial port {SERIAL_PORT} opened")

            while True:
                try:
                    line = ser.readline().decode('utf-8', errors='ignore').strip()
                except Exception as read_exc:
                    log.warning(f"Serial read error: {read_exc}")
                    break

                if not line:
                    continue

                # ESP32 RX prints lines like: "Received: {...}" or raw JSON
                if 'Received:' in line:
                    line = line.split('Received:', 1)[1].strip()
                elif line.startswith('From MAC:') or line.startswith('Size Error'):
                    continue   # skip debug lines

                # Try to parse JSON
                try:
                    raw = json.loads(line)
                except json.JSONDecodeError:
                    log.debug(f"Non-JSON line skipped: {line!r}")
                    continue

                reading = normalise(raw)
                if reading is None:
                    log.warning(f"Could not normalise reading: {raw}")
                    continue

                log.info(f"ESP32 data: {reading}")

                # Fire both POSTs concurrently
                threading.Thread(target=send_to_nodejs, args=(reading,), daemon=True).start()
                threading.Thread(target=send_to_bridge, args=(reading,), daemon=True).start()

        except serial.SerialException as exc:
            log.error(f"Serial error: {exc}. Retrying in {RETRY_DELAY}s …")
        except KeyboardInterrupt:
            log.info("Interrupted. Shutting down.")
            break
        finally:
            if ser and ser.is_open:
                ser.close()

        time.sleep(RETRY_DELAY)


if __name__ == '__main__':
    main()
