"""Telegram: подписка (язык + роль), рассылка по уровням тревоги, подтверждение публичного предупреждения.

Кому и когда:
  жёлтый — никому (только дашборд);
  оранжевый — лаборатории: взять пробу;
  красный — департаменту пакет доказательств с кнопкой подтверждения, предприятиям — проверить очистные;
  жителям — только после подтверждения человеком (кнопка в Telegram или на дашборде);
  зелёный после оранжевого/красного — отбой лаборатории и департаменту.
"""
from __future__ import annotations

import html
import json
import os
import threading
import time

import httpx

from store import ADVISORY_H, LEVELS, SAMPLE_WITHIN_H, last_event, post, q, resolve_frame, run

TOKEN = os.getenv("TG_BOT_TOKEN", "")
STAFF_CODE = os.getenv("STAFF_CODE", "")      # если задан, служебные роли — только по ссылке t.me/<bot>?start=<код>
PUBLIC_URL = os.getenv("PUBLIC_URL", "").rstrip("/")
API = f"https://api.telegram.org/bot{TOKEN}/"
_http = httpx.Client(timeout=40)
username = ""

STAFF_ROLES = ("lab", "department", "enterprise")

T = {
    "ru": {
        "type": {"normal": "норма", "acid": "кислотный сброс", "alkali": "щелочной сброс",
                 "salt": "солевой сброс (рост минерализации)", "turbid": "мутность (взвесь)",
                 "color": "изменение цвета (краситель)", "foam": "пена (ПАВ)", "warm": "тёплый сброс",
                 "unknown": "неизвестное загрязнение"},
        "level": {"green": "норма", "yellow": "аномалия, наблюдаем", "orange": "подтверждено",
                  "red": "сильное событие"},
        "role": {"resident": "Житель / фермер", "lab": "Лаборатория", "department": "Департамент экологии",
                 "enterprise": "Предприятие"},
        "sig": {"ph": "pH", "ec": "EC", "t_water": "T воды", "turb": "мутность", "camera_color": "цвет",
                "camera_turbid": "мутность", "camera_foam": "пена"},
        "who": "Кто вы?",
        "done": "Готово, вы подписаны: <b>{role}</b>.\n{extra}\n\n/status — состояние реки\n/role — сменить роль\n/lang — язык\n/stop — отписаться",
        "extra_resident": "Если в реке обнаружат загрязнение, мы пришлём предупреждение: что нельзя делать и сколько.",
        "extra_staff": "Сюда будут приходить тревоги поста по вашей роли.",
        "stop": "Вы отписались. /start — подписаться снова.",
        "sent": "Предупреждение отправлено: {n} получателей.",
        "already": "Уже подтверждено.",
        "denied": "Нет прав на это действие.",
        "river": "р. {river}",
        "status": "<b>{post}</b> · р. {river}\nСостояние: <b>{level}</b>{etype}\n{vals}\nОбновлено {ago}",
        "ago_s": "{n} с назад", "ago_m": "{n} мин назад", "nodata": "данных с поста ещё нет",
        "lab": "<b>Запрос на внеплановый отбор пробы</b>\n{post} · р. {river}\n\n"
               "Событие: <b>{etype}</b>{proba}\nНачало: {start}, длится {dur} мин\nСигналы: {signals}\n{deltas}{ctx}\n\n"
               "Взять пробу в створе поста <b>в течение {h} ч</b>.\nОпределить: Zn, Cu, Pb, Cd, pH, минерализация.{link}",
        "department": "<b>Пакет доказательств: сброс загрязнения</b>\n{post} · р. {river}\n\n"
                      "Тип: <b>{etype}</b>{proba}\nНачало: {start}, длительность {dur} мин\nСигналы: {signals}\n"
                      "Отклонение от фона: {deltas}{ctx}\n\nВероятные источники выше по течению:\n{suspects}\n\n"
                      "Лаборатории отправлен запрос на отбор пробы.{link}\n\n"
                      "Предупреждение жителям уйдёт <b>только после вашего подтверждения</b>.",
        "enterprise": "<b>Уведомление предприятию</b>\nНа посту «{post}» (р. {river}) с {start} фиксируется сброс: "
                      "<b>{etype}</b>.\n\nПроверьте работу очистных сооружений и состояние дамб хвостохранилищ. "
                      "О нарушениях сообщите в департамент экологии.",
        "residents": "<b>Предупреждение: загрязнение реки {river}</b>\n"
                     "На посту «{post}» обнаружено загрязнение ({etype}). Вода ниже по течению может быть опасна.\n\n"
                     "<b>Следующие {h} ч:</b>\n• не поливайте речной водой\n• не поите скот из реки\n• не ловите рыбу\n\n"
                     "Предупреждение подтверждено департаментом экологии.",
        "all_clear": "<b>Отбой</b>: показатели на посту «{post}» вернулись к норме. "
                     "Событие ({etype}) длилось {dur} мин.",
        "btn_confirm": "Предупредить жителей",
        "btn_done": "Жители предупреждены",
        "rain": "\nПогода: осадки {mm} мм за 24 ч", "snow": ", оттепель", "washout": "\nВозможно смыв после дождя — уровень снижен",
        "nosusp": "— нет данных о объектах",
        "susp": "{i}. {name} — {km} км, ~{th} ч до поста, сброс около {rel} ({p}%)",
        "report": "\nОтчёт с графиками: {url}",
    },
    "kk": {
        "type": {"normal": "қалыпты", "acid": "қышқыл төгінді", "alkali": "сілтілі төгінді",
                 "salt": "тұзды төгінді (минералдану өсуі)", "turbid": "лайлану (қалқыма заттар)",
                 "color": "түсінің өзгеруі (бояғыш)", "foam": "көбік (БАЗ)", "warm": "жылы төгінді",
                 "unknown": "белгісіз ластану"},
        "level": {"green": "қалыпты", "yellow": "ауытқу, бақылауда", "orange": "расталды",
                  "red": "күшті оқиға"},
        "role": {"resident": "Тұрғын / фермер", "lab": "Зертхана", "department": "Экология департаменті",
                 "enterprise": "Кәсіпорын"},
        "sig": {"ph": "pH", "ec": "EC", "t_water": "су T", "turb": "лайлану", "camera_color": "түс",
                "camera_turbid": "лайлану", "camera_foam": "көбік"},
        "who": "Сіз кімсіз?",
        "done": "Дайын, сіз жазылдыңыз: <b>{role}</b>.\n{extra}\n\n/status — өзеннің жағдайы\n/role — рөлді өзгерту\n/lang — тіл\n/stop — жазылымнан шығу",
        "extra_resident": "Өзенде ластану анықталса, не істеуге болмайтынын және қанша уақыт екенін хабарлаймыз.",
        "extra_staff": "Мұнда сіздің рөліңізге қатысты бекет дабылдары келеді.",
        "stop": "Жазылымнан шықтыңыз. /start — қайта жазылу.",
        "sent": "Ескерту жіберілді: {n} алушы.",
        "already": "Бұрын расталған.",
        "denied": "Бұл әрекетке құқығыңыз жоқ.",
        "river": "{river} өзені",
        "status": "<b>{post}</b> · {river} өзені\nЖағдай: <b>{level}</b>{etype}\n{vals}\nЖаңартылды: {ago}",
        "ago_s": "{n} с бұрын", "ago_m": "{n} мин бұрын", "nodata": "бекеттен әлі дерек жоқ",
        "lab": "<b>Жоспардан тыс сынама алуға сұраныс</b>\n{post} · {river} өзені\n\n"
               "Оқиға: <b>{etype}</b>{proba}\nБасталуы: {start}, {dur} мин созылуда\nСигналдар: {signals}\n{deltas}{ctx}\n\n"
               "Бекет тұсынан <b>{h} сағат ішінде</b> сынама алыңыз.\nАнықтау: Zn, Cu, Pb, Cd, pH, минералдану.{link}",
        "department": "<b>Дәлелдер пакеті: ластаушы төгінді</b>\n{post} · {river} өзені\n\n"
                      "Түрі: <b>{etype}</b>{proba}\nБасталуы: {start}, ұзақтығы {dur} мин\nСигналдар: {signals}\n"
                      "Фоннан ауытқу: {deltas}{ctx}\n\nАғыс бойынша жоғарыдағы ықтимал көздер:\n{suspects}\n\n"
                      "Зертханаға сынама алу сұранысы жіберілді.{link}\n\n"
                      "Тұрғындарға ескерту <b>тек сіз растағаннан кейін</b> жіберіледі.",
        "enterprise": "<b>Кәсіпорынға хабарлама</b>\n«{post}» бекетінде ({river} өзені) {start} бастап төгінді "
                      "тіркелуде: <b>{etype}</b>.\n\nТазарту құрылыстарының жұмысын және қалдық қоймалары бөгеттерінің "
                      "жай-күйін тексеріңіз. Бұзушылықтар туралы экология департаментіне хабарлаңыз.",
        "residents": "<b>Ескерту: {river} өзенінің ластануы</b>\n"
                     "«{post}» бекетінде ластану анықталды ({etype}). Төменгі ағыстағы су қауіпті болуы мүмкін.\n\n"
                     "<b>Келесі {h} сағат ішінде:</b>\n• өзен суымен суармаңыз\n• малды өзеннен суармаңыз\n• балық ауламаңыз\n\n"
                     "Ескертуді экология департаменті растады.",
        "all_clear": "<b>Қалыпқа келді</b>: «{post}» бекетінің көрсеткіштері қалыпты. "
                     "Оқиға ({etype}) {dur} мин созылды.",
        "btn_confirm": "Тұрғындарға ескерту",
        "btn_done": "Тұрғындар ескертілді",
        "rain": "\nАуа райы: 24 сағатта {mm} мм жауын-шашын", "snow": ", жылымық", "washout": "\nЖаңбырдан кейінгі шайылу болуы мүмкін — деңгей төмендетілді",
        "nosusp": "— нысандар туралы дерек жоқ",
        "susp": "{i}. {name} — {km} км, бекетке дейін ~{th} сағ, төгінді шамамен {rel} ({p}%)",
        "report": "\nГрафиктері бар есеп: {url}",
    },
}


def hhmm(ts: float) -> str:
    return time.strftime("%H:%M %d.%m", time.localtime(ts))


def deltas_line(d: dict, lang: str) -> str:
    parts = []
    for key, label, fmt in (("ph", "ΔpH", "{:+.2f}"), ("ec25_us_cm", "ΔEC25", "{:+.0f} мкСм/см"),
                            ("t_water_c", "ΔT", "{:+.1f} °C"), ("dE", "ΔE", "{:.1f}"),
                            ("turbidity", T[lang]["sig"]["turb"], "{:+.2f}")):
        if d.get(key) is not None:
            parts.append(f"{label} {fmt.format(d[key])}")
    return " · ".join(parts) or "—"


def render(kind: str, ev: dict, lang: str) -> str:
    t, p = T[lang], post(ev["node"])
    et = ev.get("event_type", "unknown")
    proba = (ev.get("proba") or {}).get(et)
    ctx = ev.get("context") or {}
    ctx_s = ""
    if ctx.get("rain_mm_24h") is not None:
        ctx_s = t["rain"].format(mm=f"{ctx['rain_mm_24h']:.1f}") + (t["snow"] if ctx.get("snowmelt") else "")
    if ctx.get("downgraded"):
        ctx_s += t["washout"]
    susp = "\n".join(
        t["susp"].format(i=i + 1, name=html.escape(s["name"]), km=s["river_km"], th=f"{s['travel_h']:.1f}",
                         rel=time.strftime("%H:%M", time.localtime(s["release_ts"])), p=round(s["score"] * 100))
        for i, s in enumerate(ev.get("suspects") or []) if s.get("river_km") is not None
    ) or t["nosusp"]
    url = f"{PUBLIC_URL}/#/events/{ev['event_id']}" if PUBLIC_URL else ""
    return t[kind].format(
        post=p[lang], river=p[f"river_{lang}"], etype=t["type"].get(et, et),
        proba=f" ({round(proba * 100)}%)" if proba else "",
        start=hhmm(ev.get("start_ts", ev["ts"])), dur=round(ev.get("duration_s", 0) / 60),
        signals=", ".join(t["sig"].get(s, s) for s in ev.get("signals") or []) or "—",
        deltas=deltas_line(ev.get("delta") or {}, lang), ctx=ctx_s, suspects=susp,
        h=f"{SAMPLE_WITHIN_H:g}" if kind == "lab" else f"{ADVISORY_H:g}",
        link=t["report"].format(url=url) if url else "",
    )


# --- Транспорт ---

def api(method: str, files=None, **params):
    if not TOKEN:
        return None
    try:
        r = _http.post(API + method, data=params, files=files) if files else _http.post(API + method, json=params)
        body = r.json()
        if not body.get("ok"):
            print(f"telegram {method}: {body.get('description')}")
        return body.get("result")
    except (httpx.HTTPError, ValueError) as e:
        print(f"telegram {method}: {e}")
        return None


def send(chat_id: int, text: str, buttons: list[list[tuple[str, str]]] | None = None):
    markup = {"inline_keyboard": [[{"text": a, "callback_data": b} for a, b in row] for row in buttons]} if buttons else None
    return api("sendMessage", chat_id=chat_id, text=text, parse_mode="HTML",
               disable_web_page_preview=True, **({"reply_markup": markup} if markup else {}))


def send_photo(chat_id: int, path) -> None:
    with open(path, "rb") as f:
        api("sendPhoto", files={"photo": f}, chat_id=str(chat_id))


# --- Рассылка ---

KIND_ROLES = {"lab": ["lab"], "department": ["department"], "enterprise": ["enterprise"],
              "residents": ["resident"], "all_clear": ["lab", "department"]}


def notify(ev: dict, kind: str) -> int:
    """Отправляет сообщение вида `kind` всем подписчикам нужных ролей. Один раз на событие."""
    marks = ",".join("?" * len(KIND_ROLES[kind]))
    subs = q(f"SELECT chat_id, lang FROM subscribers WHERE role IN ({marks})", *KIND_ROLES[kind])
    if not run("INSERT OR IGNORE INTO outbox VALUES(?,?,?,?,?)", time.time(), ev["event_id"], kind, 0,
               render(kind, ev, "ru")):
        return 0  # уже отправляли
    confirmed = bool(q("SELECT 1 FROM confirmations WHERE event_id=?", ev["event_id"]))
    frame = resolve_frame((ev.get("evidence") or {}).get("frame")) if kind == "department" else None
    sent = 0
    # ponytail: рассылка синхронно в потоке MQTT; при сотнях подписчиков — очередь и лимит 30 msg/s
    for s in subs:
        lang = s["lang"] if s["lang"] in T else "ru"
        buttons = None
        if kind == "department" and not confirmed:
            buttons = [[(T[lang]["btn_confirm"], f"confirm:{ev['event_id']}")]]
        if send(s["chat_id"], render(kind, ev, lang), buttons) is not None:
            sent += 1
            if frame:
                send_photo(s["chat_id"], frame)
    run("UPDATE outbox SET sent=? WHERE event_id=? AND kind=?", sent, ev["event_id"], kind)
    return sent


def dispatch(ev: dict) -> None:
    lvl = LEVELS.index(ev["level"])
    if lvl >= 2:
        notify(ev, "lab")
    if lvl >= 3:
        notify(ev, "department")
        notify(ev, "enterprise")
    if lvl == 0 and q("SELECT 1 FROM outbox WHERE event_id=? AND kind IN ('lab','department')", ev["event_id"]):
        last = last_event(ev["event_id"]) or ev
        notify({**last, "duration_s": ev["ts"] - last.get("start_ts", ev["ts"])}, "all_clear")


def confirm(event_id: str, by: str) -> int | None:
    """Человек подтвердил публичное предупреждение. None — уже подтверждено или событие не красное."""
    ev = last_event(event_id)
    max_lvl = q("SELECT MAX(level) m FROM events WHERE event_id=?", event_id)[0]["m"]
    if ev is None or max_lvl is None or max_lvl < 3:
        return None
    if not run("INSERT OR IGNORE INTO confirmations VALUES(?,?,?)", event_id, time.time(), by):
        return None
    return notify(ev, "residents")


# --- Приём апдейтов ---

def lang_menu(chat_id: int):
    send(chat_id, "Тілді таңдаңыз / Выберите язык", [[("Қазақша", "lang:kk"), ("Русский", "lang:ru")]])


def role_menu(chat_id: int, lang: str, staff: bool):
    roles = ["resident", *STAFF_ROLES] if staff else ["resident"]
    send(chat_id, T[lang]["who"], [[(T[lang]["role"][r], f"role:{r}")] for r in roles])


def status_text(lang: str) -> str:
    t = T[lang]
    tel = q("SELECT * FROM telemetry ORDER BY ts DESC LIMIT 1")
    if not tel:
        return t["nodata"]
    tel = tel[0]
    ev = q("SELECT data, level FROM events WHERE node=? ORDER BY ts DESC LIMIT 1", tel["node"])
    level = LEVELS[ev[0]["level"]] if ev else "green"
    etype = ""
    if level != "green":
        et = json.loads(ev[0]["data"]).get("event_type", "unknown")
        etype = f" — {t['type'].get(et, et)}"
    vals = " · ".join(s for s in (
        f"pH {tel['ph']:.2f}" if tel["ph"] is not None else "",
        f"EC25 {tel['ec25']:.0f} мкСм/см" if tel["ec25"] is not None else "",
        f"T {tel['t_water']:.1f} °C" if tel["t_water"] is not None else "") if s)
    age = int(time.time() - tel["ts"])
    p = post(tel["node"])
    return t["status"].format(post=p[lang], river=p[f"river_{lang}"], level=t["level"][level],
                              etype=etype, vals=vals, ago=t["ago_s"].format(n=age) if age < 120
                              else t["ago_m"].format(n=age // 60))


def handle(upd: dict) -> None:
    if msg := upd.get("message"):
        chat, text = msg["chat"]["id"], (msg.get("text") or "").strip()
        sub = (q("SELECT * FROM subscribers WHERE chat_id=?", chat) or [None])[0]
        lang = sub["lang"] if sub else "ru"
        if text.startswith("/start"):
            code = text.partition(" ")[2].strip()
            staff = not STAFF_CODE or code == STAFF_CODE or bool(sub and sub["staff"])
            run("INSERT INTO subscribers(chat_id, staff, name) VALUES(?,?,?) ON CONFLICT(chat_id) "
                "DO UPDATE SET staff=excluded.staff, name=excluded.name",
                chat, int(staff), msg["chat"].get("username") or msg["chat"].get("first_name", ""))
            lang_menu(chat)
        elif text.startswith("/lang"):
            lang_menu(chat)
        elif text.startswith("/role") and sub:
            role_menu(chat, lang, bool(sub["staff"]))
        elif text.startswith("/stop"):
            run("DELETE FROM subscribers WHERE chat_id=?", chat)
            send(chat, T[lang]["stop"])
        elif text.startswith("/status"):
            send(chat, status_text(lang))
        elif not sub:
            lang_menu(chat)
        return

    cb = upd.get("callback_query")
    if not cb:
        return
    chat, data = cb["message"]["chat"]["id"], cb.get("data", "")
    sub = (q("SELECT * FROM subscribers WHERE chat_id=?", chat) or [None])[0]
    api("answerCallbackQuery", callback_query_id=cb["id"])
    if not sub:
        return lang_menu(chat)
    lang = sub["lang"] if sub["lang"] in T else "ru"
    action, _, arg = data.partition(":")
    if action == "lang" and arg in T:
        run("UPDATE subscribers SET lang=? WHERE chat_id=?", arg, chat)
        role_menu(chat, arg, bool(sub["staff"]))
    elif action == "role" and arg in T[lang]["role"]:
        if arg in STAFF_ROLES and not sub["staff"]:
            return send(chat, T[lang]["denied"])
        run("UPDATE subscribers SET role=? WHERE chat_id=?", arg, chat)
        send(chat, T[lang]["done"].format(role=T[lang]["role"][arg],
                                         extra=T[lang]["extra_staff" if arg in STAFF_ROLES else "extra_resident"]))
    elif action == "confirm":
        if sub["role"] != "department" or not sub["staff"]:
            return send(chat, T[lang]["denied"])
        n = confirm(arg, f"tg:{sub['name'] or chat}")
        done = [[{"text": T[lang]["btn_done"], "callback_data": "noop"}]]
        api("editMessageReplyMarkup", chat_id=chat, message_id=cb["message"]["message_id"],
            reply_markup={"inline_keyboard": done})
        send(chat, T[lang]["already"] if n is None else T[lang]["sent"].format(n=n))


def poll_forever() -> None:
    global username
    while not (me := api("getMe")):  # нет сети до Telegram или неверный токен — ждём, сайт работает и так
        print("telegram: api.telegram.org недоступен (блокировка в сети? включите VPN/раздачу с телефона), повтор через 10 с")
        time.sleep(10)
    username = me.get("username", "")
    api("setMyCommands", commands=[{"command": "status", "description": "Состояние реки / Өзен жағдайы"},
                                   {"command": "role", "description": "Роль / Рөл"},
                                   {"command": "lang", "description": "Язык / Тіл"},
                                   {"command": "stop", "description": "Отписаться / Шығу"}])
    print(f"telegram: @{username or '?'} слушает")
    offset = 0
    while True:
        try:
            r = _http.post(API + "getUpdates", json={"offset": offset, "timeout": 30}).json()
        except (httpx.HTTPError, ValueError) as e:
            print(f"telegram getUpdates: {e}")
            time.sleep(3)
            continue
        for upd in r.get("result", []):
            offset = upd["update_id"] + 1
            try:
                handle(upd)
            except Exception as e:  # один кривой апдейт не должен ронять бота
                print(f"telegram update {upd.get('update_id')}: {e!r}")


def start() -> None:
    if TOKEN:
        threading.Thread(target=poll_forever, daemon=True, name="telegram").start()
    else:
        print("telegram: TG_BOT_TOKEN не задан — бот выключен, сообщения только пишутся в журнал")
