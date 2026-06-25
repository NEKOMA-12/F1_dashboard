"""
F1 3D Visualizer Backend
========================

A small Flask server that wraps the FastF1 library to provide per-driver
telemetry (timestamp, x, y position, speed, tyre compound) for a given race session,
in the JSON shape expected by the React/Three.js frontend.

SETUP
-----
1. Make sure Python 3.9+ is installed.
2. Install dependencies:

       pip install fastf1 flask flask-cors

   (If you get an "externally-managed-environment" error on Linux, add
    --break-system-packages, or use a virtualenv.)

3. Run the server:

       python server.py

   It starts on http://localhost:3001 and exposes:

       GET /api/extract?year=2025&track=Monaco&session_type=R

NOTES
-----
- The first time you load a given year/track/session, FastF1 downloads data
  from the F1 live timing API and caches it locally (in ./f1_cache).
- Output JSON shape now includes absolute session timestamps ("t"):

      {
        "VER": { "t": [...], "x": [...], "y": [...], "speed": [...], "tyre": "M" },
        "LEC": { "t": [...], "x": [...], "y": [...], "speed": [...], "tyre": "H" },
        ...
      }
"""

import os
import traceback
import json

from flask import Flask, request, jsonify
from flask_cors import CORS

import fastf1
import pandas as pd
import numpy as np

# ── Setup ────────────────────────────────────────────────────────────────
app = Flask(__name__)
CORS(app)  # allow requests from the frontend dev server (any origin)

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "f1_cache")
os.makedirs(CACHE_DIR, exist_ok=True)
fastf1.Cache.enable_cache(CACHE_DIR)

# Directory to cache extracted JSON files for instant subsequent loads
JSON_CACHE_DIR = os.path.join(CACHE_DIR, "json_cache")
os.makedirs(JSON_CACHE_DIR, exist_ok=True)

# Optional cap on points per driver to keep payload size sane.
# Set to 400 to drastically reduce file sizes and network loading delays
# while maintaining smooth visualization.
MAX_POINTS_PER_DRIVER = 400

def downsample_arrays(*arrays, n):
    """Evenly downsample one or more equal-length lists to at most n items."""
    length = len(arrays[0])
    if n is None or length <= n:
        return arrays
    step = length / n
    indices = [int(i * step) for i in range(n)]
    return tuple([arr[i] for i in indices] for arr in arrays)

@app.route("/api/extract", methods=["GET"])
def extract():
    year = request.args.get("year")
    track = request.args.get("track")
    session_type = request.args.get("session_type", "R")

    if not year or not track:
        return jsonify({"error": "Missing required params: year, track"}), 400

    # Check JSON cache first
    cache_filename = f"extract_{year}_{track}_{session_type}.json".lower().replace(" ", "_")
    cache_filepath = os.path.join(JSON_CACHE_DIR, cache_filename)
    if os.path.exists(cache_filepath):
        print(f"[CACHE HIT] Serving {year} {track} {session_type} from JSON cache...")
        try:
            with open(cache_filepath, "r") as f:
                return jsonify(json.load(f))
        except Exception as e:
            print(f"[CACHE ERROR] Failed to read cached JSON, re-extracting: {e}")

    try:
        year = int(year)
    except ValueError:
        return jsonify({"error": "year must be an integer"}), 400

    try:
        session = fastf1.get_session(year, track, session_type)
        session.load(telemetry=True, laps=True, weather=False, messages=False)
    except Exception as e:
        traceback.print_exc()
        return jsonify({
            "error": f"Could not load session for {track} {year} ({session_type}): {e}"
        }), 502

    result = {}

    drivers = session.drivers  # list of driver numbers as strings
    for drv_num in drivers:
        try:
            try:
                code = session.get_driver(drv_num)["Abbreviation"]
            except Exception:
                code = str(drv_num)

            laps = session.laps.pick_drivers(drv_num)
            if laps.empty:
                print(f"    No laps for {code}")
                continue

            lap = None

            # 1) Try the fastest lap first
            try:
                fastest = laps.pick_fastest()
                if fastest is not None:
                    pos_test = fastest.get_pos_data()
                    car_test = fastest.get_car_data()
                    if not pos_test.empty and not car_test.empty:
                        lap = fastest
            except Exception:
                pass

            # 2) Fallback: any quicklap with usable telemetry
            if lap is None:
                try:
                    for _, candidate in laps.pick_quicklaps().iterlaps():
                        try:
                            pos_test = candidate.get_pos_data()
                            car_test = candidate.get_car_data()
                            if not pos_test.empty and not car_test.empty:
                                lap = candidate
                                break
                        except Exception:
                            continue
                except Exception:
                    pass

            if lap is None:
                print(f"    No suitable lap for {code}")
                continue

            pos_data = lap.get_pos_data()
            car_data = lap.get_car_data()

            if pos_data.empty or car_data.empty:
                print(f"    Empty telemetry for {code}")
                continue

            pos_data = pos_data.dropna(subset=["X", "Y"])
            if pos_data.empty:
                print(f"    No valid X/Y for {code}")
                continue

            # NEW: Extract absolute timestamp and convert timedelta to total seconds
            t_coords = pos_data["Time"].dt.total_seconds().values.tolist()
            x_coords = pos_data["X"].astype(float).values.tolist()
            y_coords = pos_data["Y"].astype(float).values.tolist()

            # Interpolate car_data speed onto the position-data sample grid
            speeds = np.interp(
                np.linspace(0, len(car_data) - 1, len(pos_data)),
                xp=np.arange(len(car_data)),
                fp=car_data["Speed"].astype(float).values,
            ).tolist()

            # Optional downsampling (make sure to include t_coords so lengths match!)
            t_coords, x_coords, y_coords, speeds = downsample_arrays(
                t_coords, x_coords, y_coords, speeds, n=MAX_POINTS_PER_DRIVER
            )

            # Tyre compound used on this lap
            tyre = "?"
            try:
                compound = lap.get("Compound")
                if isinstance(compound, str) and compound:
                    tyre = compound[0].upper()  # SOFT -> S, MEDIUM -> M, etc.
            except Exception:
                pass

            result[code] = {
                "t": t_coords,
                "x": x_coords,
                "y": y_coords,
                "speed": speeds,
                "tyre": tyre,
            }
            print(f"    Exported {len(x_coords)} pts for {code}, tyre: {tyre}")
        except Exception as e:
            # Skip drivers that fail individually, don't fail the whole request
            print(f"Skipping driver {drv_num}: {e}")
            continue

    if not result:
        return jsonify({"error": "No telemetry data could be extracted for this session"}), 502

    # Save to JSON cache
    try:
        with open(cache_filepath, "w") as f:
            json.dump(result, f)
        print(f"[CACHE WRITE] Successfully saved response cache: {cache_filename}")
    except Exception as e:
        print(f"[CACHE WRITE ERROR] Failed to save JSON cache: {e}")

    return jsonify(result)

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})

if __name__ == "__main__":
    print("F1 3D Visualizer backend starting on http://localhost:3001")
    print("First request for a new session may take a while (FastF1 download + cache)...")
    app.run(host="0.0.0.0", port=3001, debug=False)
