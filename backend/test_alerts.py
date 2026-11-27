"""Проверка логики рассылки без Telegram: uv run python test_alerts.py"""
import os
import tempfile

os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(), "t.db")
os.environ["TG_BOT_TOKEN"] = "test"

import bot  # noqa: E402
from store import run, save_event  # noqa: E402

sent: list[tuple[int, str, object]] = []
bot.send = lambda chat, text, buttons=None: sent.append((chat, text, buttons)) or {"ok": True}

for chat, role, lang in [(1, "lab", "ru"), (2, "department", "kk"), (3, "enterprise", "ru"),
                         (4, "resident", "kk"), (5, "resident", "ru")]:
    run("INSERT INTO subscribers(chat_id, lang, role, staff) VALUES(?,?,?,1)", chat, lang, role)


def ev(level, ts, etype="acid"):
    return {"event_id": "e1", "node": "post-1", "ts": ts, "level": level, "event_type": etype,
            "proba": {etype: 0.8}, "signals": ["ph", "ec"], "delta": {"ph": -1.5, "ec25_us_cm": 180},
            "duration_s": ts - 100, "context": {"rain_mm_24h": 0.0}}


def chats():
    return sorted(c for c, _, _ in sent)


bot.dispatch(save_event(ev("yellow", 100)))
assert sent == [], "жёлтый никого не беспокоит"

bot.dispatch(save_event(ev("orange", 160)))
bot.dispatch(save_event(ev("orange", 190)))  # heartbeat — повторно не шлём
assert chats() == [1] and "пробу" in sent[0][1]

sent.clear()
bot.dispatch(save_event(ev("red", 300)))
assert chats() == [2, 3], "красный: департамент + предприятие, жителям — нет"
assert sent[0][2] and sent[0][2][0][0][1] == "confirm:e1", "у департамента кнопка подтверждения"
assert "Дәлелдер" in sent[0][1], "департамент подписан по-казахски"

sent.clear()
assert bot.confirm("e1", "test") == 2 and chats() == [4, 5]
assert "ауламаңыз" in sent[0][1] and "не ловите" in sent[1][1]
assert bot.confirm("e1", "test") is None, "второе подтверждение ничего не шлёт"

sent.clear()
bot.dispatch(save_event({**ev("green", 500, "normal"), "signals": []}))
assert chats() == [1, 2] and "Қалыпқа" in sent[1][1] and "кислотный" in sent[0][1]

run("INSERT INTO events VALUES(1,'e2','post-1',2,'salt','{}')")
assert bot.confirm("e2", "test") is None, "оранжевое нельзя объявить жителям"
print("ok")
