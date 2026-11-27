"""SQLite, настройки поста и вероятные источники выше по течению."""
from __future__ import annotations

import json
import math
import os
import sqlite3
import threading
import time
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
RIVERML_DIR = Path(os.getenv("RIVERML_DIR", ROOT.parent / "river-ml")).resolve()
DB_PATH = Path(os.getenv("DB_PATH", ROOT / "data" / "river.db"))

LEVELS = ["green", "yellow", "orange", "red"]
SAMPLE_WITHIN_H = float(os.getenv("SAMPLE_WITHIN_H", "2"))   # лаборатория: отбор пробы в течение N ч
ADVISORY_H = float(os.getenv("ADVISORY_H", "24"))            # жители: не использовать воду N ч

# Паспорт постов. Поправьте под реальный створ (lat/lon — точка на русле, см. frontend/public/ulba.json).
POSTS = {
    "post-1": {"ru": "Пост №1", "kk": "№1 бекет", "river_ru": "Ульба", "river_kk": "Үлбі",
               "lat": 49.95665, "lon": 82.62299},
}


def post(node: str) -> dict:
    return POSTS.get(node, {"ru": node, "kk": node, "river_ru": "—", "river_kk": "—"})


DB_PATH.parent.mkdir(parents=True, exist_ok=True)
_db = sqlite3.connect(DB_PATH, check_same_thread=False, isolation_level=None)
_db.row_factory = sqlite3.Row
_lock = threading.Lock()  # ponytail: одно соединение под замком, для одного поста хватает с запасом
_db.executescript("""
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS telemetry(ts REAL, node TEXT, seq INT, ph REAL, ec REAL, ec25 REAL,
    t_water REAL, light INT, edge_state TEXT);
CREATE INDEX IF NOT EXISTS i_tel ON telemetry(node, ts);
CREATE TABLE IF NOT EXISTS camera(ts REAL, node TEXT, dE REAL, turbidity REAL, foam REAL,
    L REAL, a REAL, b REAL, texture REAL, frame TEXT);
CREATE INDEX IF NOT EXISTS i_cam ON camera(node, ts);
CREATE TABLE IF NOT EXISTS events(ts REAL, event_id TEXT, node TEXT, level INT, event_type TEXT, data TEXT);
CREATE INDEX IF NOT EXISTS i_ev ON events(event_id);
CREATE INDEX IF NOT EXISTS i_ev_ts ON events(node, ts);
CREATE TABLE IF NOT EXISTS subscribers(chat_id INTEGER PRIMARY KEY, lang TEXT DEFAULT 'ru', role TEXT,
    staff INT DEFAULT 0, name TEXT);
CREATE TABLE IF NOT EXISTS outbox(ts REAL, event_id TEXT, kind TEXT, sent INT, text TEXT,
    UNIQUE(event_id, kind));
CREATE TABLE IF NOT EXISTS confirmations(event_id TEXT PRIMARY KEY, ts REAL, by TEXT);
""")


def q(sql: str, *args) -> list[dict]:
    with _lock:
        return [dict(r) for r in _db.execute(sql, args).fetchall()]


def run(sql: str, *args) -> int:
    with _lock:
        return _db.execute(sql, args).rowcount


def num(v) -> float | None:
    """JSON с ESP32 может прислать NaN/строку — в базу только конечные числа."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def save_telemetry(d: dict, node: str) -> None:
    ec, t = num(d.get("ec_us_cm")), num(d.get("t_water_c"))
    ec25 = num(d.get("ec25_us_cm"))
    if ec25 is None and ec is not None and t is not None:
        ec25 = ec / (1 + 0.02 * (t - 25))
    run("INSERT INTO telemetry VALUES(?,?,?,?,?,?,?,?,?)",
        num(d.get("recv_ts")) or time.time(), d.get("node") or node, d.get("seq"),
        num(d.get("ph")), ec, ec25, t, num(d.get("light_raw", d.get("sun_ma"))), d.get("edge_state", "normal"))


def save_camera(d: dict, node: str) -> None:
    run("INSERT INTO camera VALUES(?,?,?,?,?,?,?,?,?,?)",
        num(d.get("recv_ts")) or time.time(), d.get("node") or node, num(d.get("dE")),
        num(d.get("turbidity")), num(d.get("foam_frac")), num(d.get("L")), num(d.get("a")),
        num(d.get("b")), num(d.get("texture")), d.get("frame"))


# --- Источники выше по течению (configs/sources.yaml из river-ml) ---

def _load_sources() -> dict:
    p = RIVERML_DIR / "configs" / "sources.yaml"
    if not p.exists():
        return {"sources": [], "weights": {}, "decay_length_km": 10.0, "flow_speed_kmh": 3.6}
    return yaml.safe_load(p.read_text(encoding="utf-8"))


SOURCES = _load_sources()


def suspects(ev: dict, start_ts: float, top_k: int = 3) -> list[dict]:
    """Кандидаты + оценка времени сброса. Если river-ml уже прислал suspects — только обогащаем.

    Формула как в riverml.sources.rank: score = match(type) · exp(-km / L).
    """
    by_id = {s["id"]: s for s in SOURCES["sources"]}
    got = ev.get("suspects") or []
    if not got:
        w = SOURCES["weights"].get(ev.get("event_type"), {})
        raw = [(s, w.get(s["type"], 0) * math.exp(-s["river_km"] / SOURCES["decay_length_km"]))
               for s in SOURCES["sources"]]
        raw = sorted([r for r in raw if r[1] > 0], key=lambda r: -r[1])
        total = sum(r[1] for r in raw) or 1
        got = [{"id": s["id"], "type": s["type"], "score": v / total} for s, v in raw[:top_k]]
    out = []
    for g in got:
        src = by_id.get(g["id"], {})
        km = src.get("river_km")
        travel_h = km / SOURCES["flow_speed_kmh"] if km is not None else None
        out.append({**g, "name": src.get("name", g["id"]), "river_km": km, "travel_h": travel_h,
                    "release_ts": start_ts - travel_h * 3600 if travel_h is not None else None})
    return out


def save_event(d: dict) -> dict:
    """Пишет event.v1 и возвращает его, дополненный start_ts и suspects."""
    d = dict(d)
    first = q("SELECT MIN(ts) t FROM events WHERE event_id=?", d["event_id"])[0]["t"]
    d["start_ts"] = first if first is not None else d["ts"]
    if d["level"] != "green":
        d["suspects"] = suspects(d, d["start_ts"])
    run("INSERT INTO events VALUES(?,?,?,?,?,?)", d["ts"], d["event_id"], d["node"],
        LEVELS.index(d["level"]), d["event_type"], json.dumps(d, ensure_ascii=False))
    return d


def last_event(event_id: str) -> dict | None:
    """Последняя ненулевая запись события (на «зелёной» записи уже нет типа и дельт)."""
    r = q("SELECT data FROM events WHERE event_id=? ORDER BY level>0 DESC, ts DESC LIMIT 1", event_id)
    return json.loads(r[0]["data"]) if r else None


def resolve_frame(frame: str | None) -> Path | None:
    """Путь к кадру из сообщения камеры — только картинки внутри river-ml."""
    if not frame:
        return None
    p = Path(frame)
    p = (p if p.is_absolute() else RIVERML_DIR / p).resolve()
    if p.suffix.lower() not in {".jpg", ".jpeg", ".png"} or not p.is_relative_to(RIVERML_DIR) or not p.exists():
        return None
    return p
