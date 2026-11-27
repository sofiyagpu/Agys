"""Сервер поста: MQTT → SQLite, REST для дашборда, рассылка тревог.

Слушает water/+/telemetry, water/+/alarm (ESP32), water/+/camera (vision), water/+/event (river-ml).
Транспорт не важен: Wi-Fi, USB через serial_bridge.py или LoRa-приёмник — JSON один и тот же.

Запуск: uv run uvicorn server:app --port 8000
"""
from __future__ import annotations

import json
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import paho.mqtt.client as mqtt
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import bot
from store import LEVELS, ROOT, SOURCES, last_event, post, q, resolve_frame, save_camera, save_event, save_telemetry

MQTT_HOST = os.getenv("MQTT_HOST", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
CAMERA_URL = os.getenv("CAMERA_URL")  # MJPEG-поток камеры поста, напр. http://localhost:8090/stream (river-ml vision run)
STALE_S = 60  # нет пакетов дольше — пост «не в сети»


def on_message(_c, _u, msg):
    try:
        _, node, kind = msg.topic.split("/", 2)
        d = json.loads(msg.payload)
        if kind in ("telemetry", "alarm"):
            save_telemetry(d, node)
        elif kind == "camera":
            save_camera(d, node)
        elif kind == "event":
            bot.dispatch(save_event(d))
    except Exception as e:  # исключение в колбэке paho убивает сетевой цикл
        print(f"mqtt {msg.topic}: {e!r}")


def on_connect(c, _u, _f, rc, _p=None):
    print(f"mqtt: подключён к {MQTT_HOST}:{MQTT_PORT} rc={rc}")
    for kind in ("telemetry", "alarm", "camera", "event"):
        c.subscribe(f"water/+/{kind}")


@asynccontextmanager
async def lifespan(_app):
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.on_connect, client.on_message = on_connect, on_message
    client.reconnect_delay_set(1, 10)
    client.connect_async(MQTT_HOST, MQTT_PORT)
    client.loop_start()
    bot.start()
    yield
    client.loop_stop()


app = FastAPI(lifespan=lifespan)


def pick_node(node: str | None) -> str:
    if node:
        return node
    r = q("SELECT node FROM telemetry ORDER BY ts DESC LIMIT 1") or q("SELECT node FROM camera ORDER BY ts DESC LIMIT 1")
    return r[0]["node"] if r else "post-1"


def episodes(node: str, since: float) -> list[dict]:
    """События (одно event_id = одно событие) с максимальным уровнем выше нормы."""
    rows = q("SELECT ts, event_id, level, data FROM events WHERE node=? AND event_id IN "
             "(SELECT event_id FROM events WHERE node=? AND ts>=?) ORDER BY ts", node, node, since)
    by_id: dict[str, dict] = {}
    for r in rows:
        e = by_id.setdefault(r["event_id"], {"event_id": r["event_id"], "start": r["ts"], "end": None,
                                            "max_level": 0, "last": None})
        e["max_level"] = max(e["max_level"], r["level"])
        e["last_ts"] = r["ts"]
        if r["level"] == 0:
            e["end"] = r["ts"]
        else:
            e["last"] = json.loads(r["data"])
    confirmed = {r["event_id"] for r in q("SELECT event_id FROM confirmations")}
    out = []
    for e in by_id.values():
        if e["max_level"] == 0 or e["last"] is None:
            continue
        last = e.pop("last")
        out.append({**e, "max_level": LEVELS[e["max_level"]], "event_type": last["event_type"],
                    "downgraded": (last.get("context") or {}).get("downgraded", False),
                    "confirmed": e["event_id"] in confirmed})
    return sorted(out, key=lambda e: -e["start"])


def series(node: str, t0: float, t1: float, points: int = 600) -> dict:
    b = max(1.0, (t1 - t0) / points)  # усреднение по корзинам, чтобы сутки не тянули 40 тыс. точек
    tel = q("SELECT CAST(ts/? AS INT)*? ts, AVG(ph) ph, AVG(ec25) ec25, AVG(t_water) t_water, AVG(light) light "
            "FROM telemetry WHERE node=? AND ts BETWEEN ? AND ? GROUP BY 1 ORDER BY 1", b, b, node, t0, t1)
    cam = q("SELECT CAST(ts/? AS INT)*? ts, AVG(dE) dE, AVG(turbidity) turbidity, AVG(foam) foam "
            "FROM camera WHERE node=? AND ts BETWEEN ? AND ? GROUP BY 1 ORDER BY 1", b, b, node, t0, t1)
    return {"telemetry": tel, "camera": cam}


@app.get("/api/state")
def state(node: str | None = None):
    node = pick_node(node)
    now = time.time()
    tel = (q("SELECT * FROM telemetry WHERE node=? ORDER BY ts DESC LIMIT 1", node) or [None])[0]
    cam = (q("SELECT * FROM camera WHERE node=? ORDER BY ts DESC LIMIT 1", node) or [None])[0]
    ev_row = (q("SELECT event_id, level FROM events WHERE node=? ORDER BY ts DESC LIMIT 1", node) or [None])[0]
    event = None
    if ev_row and ev_row["level"] > 0:
        event = last_event(ev_row["event_id"])
        event["outbox"] = q("SELECT ts, kind, sent FROM outbox WHERE event_id=?", ev_row["event_id"])
        event["confirmed"] = bool(q("SELECT 1 FROM confirmations WHERE event_id=?", ev_row["event_id"]))
    if cam:
        cam["has_frame"] = resolve_frame(cam.pop("frame")) is not None
    nodes = sorted({r["node"] for r in q("SELECT DISTINCT node FROM telemetry UNION SELECT DISTINCT node FROM camera")})
    return {"now": now, "node": node, "nodes": nodes or [node], "post": post(node),
            "online": bool(tel and now - tel["ts"] < STALE_S), "telemetry": tel, "camera": cam, "event": event,
            "bot": {"enabled": bool(bot.TOKEN), "username": bot.username}}


@app.get("/api/series")
def get_series(minutes: float = 30, node: str | None = None):
    node = pick_node(node)
    now = time.time()
    return {**series(node, now - minutes * 60, now), "episodes": episodes(node, now - minutes * 60)}


@app.get("/api/events")
def get_events(hours: float = 24 * 7, node: str | None = None):
    return episodes(pick_node(node), time.time() - hours * 3600)


@app.get("/api/events/{event_id}")
def get_event(event_id: str):
    rows = q("SELECT ts, level, data FROM events WHERE event_id=? ORDER BY ts", event_id)
    if not rows:
        raise HTTPException(404, "нет такого события")
    last = last_event(event_id)
    t0, t1 = rows[0]["ts"], rows[-1]["ts"]
    margin = max(300.0, (t1 - t0) * 0.5)
    conf = (q("SELECT ts, by FROM confirmations WHERE event_id=?", event_id) or [None])[0]
    return {
        "event": last,
        "timeline": [{"ts": r["ts"], "level": LEVELS[r["level"]]} for r in rows],
        "ended": rows[-1]["level"] == 0,
        "max_level": LEVELS[max(r["level"] for r in rows)],
        "series": series(last["node"], t0 - margin, t1 + margin),
        "outbox": q("SELECT ts, kind, sent, text FROM outbox WHERE event_id=? ORDER BY ts", event_id),
        "confirmation": conf,
        "has_frame": resolve_frame((last.get("evidence") or {}).get("frame")) is not None,
        "post": post(last["node"]),
    }


@app.post("/api/events/{event_id}/confirm")
def confirm_event(event_id: str):
    n = bot.confirm(event_id, "dashboard")
    if n is None:
        raise HTTPException(409, "уже подтверждено или событие не достигло красного уровня")
    return {"sent": n}


@app.get("/api/events/{event_id}/frame")
def event_frame(event_id: str):
    ev = last_event(event_id)
    p = resolve_frame(((ev or {}).get("evidence") or {}).get("frame"))
    if not p:
        raise HTTPException(404)
    return FileResponse(p)


@app.get("/api/frame")
def latest_frame(node: str | None = None):
    r = q("SELECT frame FROM camera WHERE node=? AND frame IS NOT NULL ORDER BY ts DESC LIMIT 1", pick_node(node))
    p = resolve_frame(r[0]["frame"]) if r else None
    if not p:
        raise HTTPException(404)
    return FileResponse(p, headers={"Cache-Control": "no-store"})


@app.get("/api/camera")
async def camera_stream():
    """Живой MJPEG с камеры поста. 503, если CAMERA_URL не задан или поток недоступен — фронт тогда берёт /api/frame."""
    if not CAMERA_URL:
        raise HTTPException(503, "CAMERA_URL не задан")
    client = httpx.AsyncClient(timeout=httpx.Timeout(3.0, read=None))
    try:
        r = await client.send(client.build_request("GET", CAMERA_URL), stream=True)
        r.raise_for_status()
    except httpx.HTTPError:
        await client.aclose()
        raise HTTPException(503, "камера недоступна")

    async def body():
        try:
            async for chunk in r.aiter_raw():
                yield chunk
        except httpx.HTTPError:
            pass
        finally:
            await r.aclose()
            await client.aclose()

    return StreamingResponse(body(), media_type=r.headers.get("content-type", "multipart/x-mixed-replace"),
                             headers={"Cache-Control": "no-store"})


@app.get("/api/sources")
def sources():
    return {"sources": SOURCES["sources"], "flow_speed_kmh": SOURCES["flow_speed_kmh"]}


@app.get("/api/bot")
def bot_info():
    return {
        "enabled": bool(bot.TOKEN), "username": bot.username,
        "subscribers": q("SELECT role, lang, COUNT(*) n FROM subscribers WHERE role IS NOT NULL GROUP BY role, lang"),
        "outbox": q("SELECT o.ts, o.event_id, o.kind, o.sent, o.text FROM outbox o ORDER BY o.ts DESC LIMIT 50"),
    }


DIST = ROOT.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="ui")
