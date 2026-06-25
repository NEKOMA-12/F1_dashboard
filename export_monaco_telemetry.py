import os
import fastf1
import json
import numpy as np

os.makedirs('cache', exist_ok=True)
fastf1.Cache.enable_cache('cache')

def export_full_grid_telemetry():
    print("=== Multi-Car F1 Telemetry Extractor ===")
    year = 2025 
    track = 'Monaco'
    session_type = 'R'
    
    print(f"[LOADING] Fetching {year} {track} {session_type} Session...")
    try:
        session = fastf1.get_session(year, track, session_type)
        session.load(telemetry=True, weather=False, messages=False)
    except Exception as e:
        print(f"Failed to load session: {e}")
        return

    driver_list = session.drivers
    export_data = {}

    print(f"[SYSTEM] Found {len(driver_list)} drivers. Compiling spatial data grid...")

    for driver_id in driver_list:
        driver_code = session.get_driver(driver_id)['Abbreviation']
        print(f" -> Processing {driver_code}...")

        laps = session.laps.pick_drivers(driver_id)
        if laps.empty:
            print(f"    No laps for {driver_code}")
            continue

        lap = None
        # Try fastest lap
        try:
            fastest = laps.pick_fastest()
            if fastest is not None:
                pos_test = fastest.get_pos_data()
                car_test = fastest.get_car_data()
                if not pos_test.empty and not car_test.empty:
                    lap = fastest
        except: pass

        # Fallback: any quick lap with telemetry
        if lap is None:
            for _, candidate in laps.pick_quicklaps().iterlaps():
                try:
                    pos_test = candidate.get_pos_data()
                    car_test = candidate.get_car_data()
                    if not pos_test.empty and not car_test.empty:
                        lap = candidate
                        break
                except: continue

        if lap is None:
            print(f"    No suitable lap for {driver_code}")
            continue

        try:
            pos_data = lap.get_pos_data()
            car_data = lap.get_car_data()
            
            if pos_data.empty or car_data.empty:
                print(f"    Empty telemetry for {driver_code}")
                continue
                
            x_coords = pos_data['X'].values.tolist()
            y_coords = pos_data['Y'].values.tolist()
            z_coords = pos_data['Z'].values.tolist()
            
            speeds = np.interp(
                np.linspace(0, len(car_data) - 1, len(pos_data)),
                xp=np.arange(len(car_data)),
                fp=car_data['Speed'].values
            ).tolist()

            # Get tyre compound
            tyre = lap['Compound'] if 'Compound' in lap else '?'
            tyre_short = tyre[:1].upper() if tyre != '?' else '?'   # S, M, H

            export_data[driver_code] = {
                "x": x_coords,
                "y": y_coords,
                "z": z_coords,
                "speed": speeds,
                "tyre": tyre_short
            }
            print(f"    ✔ Exported {len(x_coords)} pts, tyre: {tyre_short}")
        except Exception as e:
            print(f"    Error: {e}")

    output_filename = "monaco_3d_data.json"
    with open(output_filename, "w") as f:
        json.dump(export_data, f, indent=2)
        
    print(f"\n[SUCCESS] Exported {len(export_data)} drivers to {output_filename}")

if __name__ == "__main__":
    export_full_grid_telemetry()
