"""Имитация поста: телеметрия + признаки камеры в MQTT, по кругу «чистая вода → сброс → восстановление».

  uv run python demo.py                      # данные для настоящего river-ml (riverml.service --host localhost)
  uv run python demo.py --fake-ml            # плюс сам публикует event.v1 — когда river-ml не запущен
  uv run python demo.py --scenarios salt,foam --clean 60 --spill 240
"""
from __future__ import annotations

import argparse
import json
import math
import random
import time
import uuid

import paho.mqtt.client as mqtt

# Сдвиг на пике сброса: pH, EC25 (мкСм/см), T (°C), камера L/a/b, мутность, пена
SCEN = {
    "acid":   dict(ph=-1.6, ec=180, signals=["ph", "ec"]),
    "alkali": dict(ph=+1.8, ec=140, signals=["ph", "ec"]),
    "salt":   dict(ec=900, signals=["ec"]),
    "turbid": dict(L=+12, turb=0.35, signals=["turb", "camera_turbid"]),
    "color":  dict(L=-10, a=+9, b=+16, signals=["camera_color"]),
    "foam":   dict(L=+6, foam=0.12, ec=60, signals=["camera_foam", "ec"]),
    "warm":   dict(t=+6, ec=40, signals=["t_water", "ec"]),
}
BASE = dict(ph=7.3, ec=420.0, t=4.5, L=55.0, a=-2.0, b=6.0, turb=0.04, foam=0.003)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--node", default="post-1")
    ap.add_argument("--period", type=float, default=2.0, help="шаг замера, с")
    ap.add_argument("--scenarios", default="acid,salt,foam")
    ap.add_argument("--clean", type=float, default=90, help="чистая вода перед сбросом, с")
    ap.add_argument("--spill", type=float, default=240, help="длительность сброса, с")
    ap.add_argument("--fake-ml", action="store_true", help="публиковать event.v1 вместо river-ml")
    a = ap.parse_args()

    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    c.connect(a.host, 1883)
    c.loop_start()
    scenarios = a.scenarios.split(",")
    cycle = a.clean + a.spill
    x = {k: 0.0 for k in ("ph", "ec", "t", "L", "a", "b", "turb", "foam")}  # текущий сдвиг с инерцией датчика
    seq, t_start = 0, time.time()
    ev_id, last_emit, level = None, 0.0, "green"
    alpha = 1 - math.exp(-a.period / 15)  # постоянная времени датчика ~15 с

    while True:
        now = time.time()
        k, phase = divmod(now - t_start, cycle)
        name = scenarios[int(k) % len(scenarios)]
        sc = SCEN[name]
        spilling = phase >= a.clean
        for ch in x:
            x[ch] += alpha * ((sc.get(ch, 0.0) if spilling else 0.0) - x[ch])

        n = random.gauss
        ph = BASE["ph"] + x["ph"] + n(0, 0.01)
        t_w = BASE["t"] + x["t"] + n(0, 0.03)
        ec25 = BASE["ec"] + x["ec"] + n(0, 3)
        ec = ec25 * (1 + 0.02 * (t_w - 25))
        light = int(1800 + 300 * math.sin(now / 600) + n(0, 20))
        L, A, B = BASE["L"] + x["L"], BASE["a"] + x["a"], BASE["b"] + x["b"]
        dE = math.dist((L, A, B), (BASE["L"], BASE["a"], BASE["b"])) + abs(n(0, 0.3))
        big = max(abs(x["ph"]) / 0.3, abs(x["ec"]) / 60, abs(x["t"]) / 1, dE / 5, x["turb"] / 0.1, x["foam"] / 0.03)
        edge = "alarm" if big > 2 else "suspect" if big > 1 else "normal"
        seq += 1
        c.publish(f"water/{a.node}/telemetry", json.dumps({
            "node": a.node, "ts": int(now), "seq": seq, "ph": round(ph, 3), "ec_us_cm": round(ec, 1),
            "ec25_us_cm": round(ec25, 1), "t_water_c": round(t_w, 2), "light_raw": light, "edge_state": edge}))
        c.publish(f"water/{a.node}/camera", json.dumps({
            "node": a.node, "recv_ts": now, "L": round(L, 2), "a": round(A, 2), "b": round(B, 2), "dE": round(dE, 2),
            "turbidity": round(BASE["turb"] + x["turb"] + abs(n(0, 0.005)), 3),
            "foam_frac": round(min(1, BASE["foam"] + x["foam"] + abs(n(0, 0.001))), 4), "texture": round(18 + n(0, 1), 2)}))

        if a.fake_ml:
            in_spill = phase - a.clean if spilling else -1
            new = ("red" if in_spill >= 90 else "orange" if in_spill >= 30 else "yellow" if in_spill >= 6 else
                   level if level != "green" and big > 0.5 else "green")
            if new != level or (level != "green" and now - last_emit >= 10):
                ev_id = ev_id or uuid.uuid4().hex
                proba = {s: 0.04 for s in SCEN}
                proba[name] = 0.76
                c.publish(f"water/{a.node}/event", json.dumps({
                    "schema": "event.v1", "event_id": ev_id, "node": a.node, "ts": now, "level": new,
                    "event_type": name if new != "green" else "normal", "proba": proba,
                    "signals": sc["signals"] if new != "green" else [],
                    "baseline": {"ph": BASE["ph"], "ec25_us_cm": BASE["ec"], "t_water_c": BASE["t"]},
                    "delta": {"ph": round(x["ph"], 2), "ec25_us_cm": round(x["ec"], 1), "t_water_c": round(x["t"], 2),
                              "dE": round(dE, 2), "turbidity": round(x["turb"], 3)},
                    "duration_s": max(0.0, in_spill), "context": {"rain_mm_24h": 0.4, "snowmelt": False,
                                                                  "daylight": True, "downgraded": False},
                    "suspects": [], "evidence": {"telemetry_seq": [max(0, seq - 30), seq]}, "model_version": "fake-1"}))
                last_emit = now
                if new == "green":
                    ev_id = None
                level = new
        print(f"\r{name:7s} {'СБРОС' if spilling else 'норма'}  pH {ph:5.2f}  EC25 {ec25:6.0f}  dE {dE:5.1f}  "
              f"{edge:7s} {level if a.fake_ml else ''}   ", end="", flush=True)
        time.sleep(a.period)


if __name__ == "__main__":
    main()
