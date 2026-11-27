"""Запасной канал USB: ESP32 печатает в Serial те же JSON-строки, мы публикуем их в MQTT как есть.

  uv run python serial_bridge.py                 # порт ищется сам (/dev/cu.usbserial*, SLAB, wchusbserial)
  uv run python serial_bridge.py --port /dev/cu.usbserial-0001 --baud 115200

Отладочный вывод прошивки (строки не с '{') пропускается.
Всё уходит в water/<node>/telemetry — river-ml слушает только этот топик, тревога видна по edge_state.
"""
from __future__ import annotations

import argparse
import glob
import json
import time

import paho.mqtt.client as mqtt
import serial


def find_port() -> str | None:
    for pat in ("/dev/cu.usbserial*", "/dev/cu.SLAB*", "/dev/cu.wchusbserial*", "/dev/ttyUSB*", "/dev/ttyACM*"):
        if found := sorted(glob.glob(pat)):
            return found[0]
    return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--host", default="localhost")
    a = ap.parse_args()

    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    c.connect(a.host, 1883)
    c.loop_start()
    while True:  # переподключение, если кабель выдернули
        port = a.port or find_port()
        if not port:
            print("ESP32 не найден, жду…")
            time.sleep(2)
            continue
        try:
            with serial.Serial(port, a.baud, timeout=2) as s:
                print(f"читаю {port} @ {a.baud}")
                while True:
                    line = s.readline().decode(errors="ignore").strip()
                    if not line.startswith("{"):
                        continue
                    try:
                        d = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    d["recv_ts"] = time.time()  # часы ESP32 могут быть не синхронизированы
                    c.publish(f"water/{d.get('node', 'post-1')}/telemetry", json.dumps(d))
                    print(line)
        except serial.SerialException as e:
            print(f"{port}: {e}")
            time.sleep(2)


if __name__ == "__main__":
    main()
