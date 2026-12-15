"""Missile and drone attacks: interprets public warnings into map movements.

Ukraine: the Air Force's public Telegram channel names the weapon, the region
and the towns it is passing or heading for. Nobody publishes real positions, so
every path here is an estimate between places named in the warnings.
Israel: public alert feed (tzevaadom). Both: strikes reported in the news (GDELT).
"""
import functools, html, itertools, json, math, os, re, threading, time, urllib.parse
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get("SM_DATA") or (os.path.join(os.environ["APPDATA"], "Strategic Monitor", "history") if os.environ.get("SM_EXIT_WITH_PARENT") and os.environ.get("APPDATA")
                                     else os.path.join(HERE, "cache"))
CHANNEL = "https://t.me/s/kpszsu"
KEEP_DAYS = 14

# ---------------------------------------------------------------- regions
# GeoNames code: (ISO, English name, Ukrainian stems, alert-feed name)
REGIONS = {
    "01": ("UA-71", "Cherkasy", r"черкащин|черкаськ", "Черкаська"), "02": ("UA-74", "Chernihiv", r"чернігівщин|чернігівськ", "Чернігівська"),
    "03": ("UA-77", "Chernivtsi", r"буковин|чернівеччин|чернівецьк", "Чернівецька"), "04": ("UA-12", "Dnipropetrovsk", r"дніпропетровщин|дніпропетровськ", "Дніпропетровська"),
    "05": ("UA-14", "Donetsk", r"донеччин|донецьк\w* обл", "Донецька"), "06": ("UA-26", "Ivano-Frankivsk", r"івано-франківщин|франківщин|прикарпатт|івано-франківськ\w* обл", "Івано-Франківська"),
    "07": ("UA-63", "Kharkiv", r"харківщин|харківськ", "Харківська"), "08": ("UA-65", "Kherson", r"херсонщин|херсонськ", "Херсонська"),
    "09": ("UA-68", "Khmelnytskyi", r"хмельниччин|хмельницьк\w* обл", "Хмельницька"), "10": ("UA-35", "Kirovohrad", r"кіровоградщин|кіровоградськ", "Кіровоградська"),
    "11": ("UA-43", "Crimea", r"крим(?:у|ом|і)?\b", "Крим"), "12": ("UA-30", "Kyiv city", r"м\. київ", "м. Київ"),
    "13": ("UA-32", "Kyiv", r"київщин|київськ\w* обл", "Київська"), "14": ("UA-09", "Luhansk", r"луганщин|луганськ\w* обл", "Луганська"),
    "15": ("UA-46", "Lviv", r"львівщин|львівськ", "Львівська"), "16": ("UA-48", "Mykolaiv", r"миколаївщин|миколаївськ", "Миколаївська"),
    "17": ("UA-51", "Odesa", r"одещин|одеськ", "Одеська"), "18": ("UA-53", "Poltava", r"полтавщин|полтавськ", "Полтавська"),
    "19": ("UA-56", "Rivne", r"рівненщин|рівненськ", "Рівненська"), "20": ("UA-40", "Sevastopol", r"севастопол", "Севастополь"),
    "21": ("UA-59", "Sumy", r"сумщин|сумськ", "Сумська"), "22": ("UA-61", "Ternopil", r"тернопільщин|тернопільськ", "Тернопільська"),
    "23": ("UA-05", "Vinnytsia", r"вінниччин|вінницьк", "Вінницька"), "24": ("UA-07", "Volyn", r"волин|волинськ", "Волинська"),
    "25": ("UA-21", "Zakarpattia", r"закарпатт|закарпатськ", "Закарпатська"), "26": ("UA-23", "Zaporizhzhia", r"запорізьк\w* обл|запорізьк\w* район", "Запорізька"),
    "27": ("UA-18", "Zhytomyr", r"житомирщин|житомирськ", "Житомирська"),
}
REGION_RX = [(code, re.compile(v[2], re.I)) for code, v in REGIONS.items()]
OUTSIDE = [(re.compile(rx, re.I), p, en) for rx, p, en in (      # launch or approach areas named in warnings
    (r"брянськ", (33.9, 52.6), "Bryansk, Russia"), (r"курськ", (35.6, 51.6), "Kursk, Russia"), (r"бєлгородськ|білгородськ", (36.9, 50.8), "Belgorod, Russia"),
    (r"воронезьк", (39.5, 50.6), "Voronezh, Russia"), (r"ростовськ|міллеров", (40.2, 48.9), "Rostov, Russia"), (r"приморськ.?-?ахтарськ", (38.2, 46.05), "Primorsko-Akhtarsk, Russia"),
    (r"чорн\w+ мор", (31.4, 45.9), "Black Sea"), (r"азовськ\w+ мор", (36.4, 46.1), "Sea of Azov"), (r"білорус", (29.5, 52.1), "Belarus"), (r"\bорл|\bорел", (36.1, 52.9), "Oryol, Russia"))]

BEARING = [("північно-східн", 45), ("південно-східн", 135), ("південно-західн", 225), ("північно-західн", 315), ("північн", 0), ("східн", 90), ("південн", 180), ("західн", 270)]
SIDE = [("північного сходу|північний схід|північному сході", 45), ("південного сходу|південний схід|південному сході", 135), ("південного заходу|південний захід|південному заході", 225),
        ("північного заходу|північний захід|північному заході", 315), ("півночі|північ", 0), ("сходу|схід|сході", 90), ("півдня|південь|півдні", 180), ("заходу|захід|заході", 270)]
COMPASS = {0: "north", 45: "north-east", 90: "east", 135: "south-east", 180: "south", 225: "south-west", 270: "west", 315: "north-west"}

# kind: (pattern, label, typical speed km/h used only to pace the estimate)
KINDS = [
    ("glide", re.compile(r"КАБ|авіаційн\w+ бомб|авіабомб", re.I), "Glide bomb", 900),
    ("ballistic", re.compile(r"балісти|іскандер-м|кинджал|циркон|kn-?23|с-[34]00", re.I), "Ballistic missile", 5000),
    ("cruise", re.compile(r"бандерол|ракет|калібр|\bх-\d|іскандер-к", re.I), "Missile", 650),
    ("fast", re.compile(r"швидкісн\w+ ціл", re.I), "High-speed target", 1500),
    ("recon", re.compile(r"розвід\w*\s+бпла", re.I), "Recon drone", 120),
    ("jet", re.compile(r"реактивн\w+", re.I), "Jet drone", 450),
    ("drone", re.compile(r"бпла|шахед|дрон", re.I), "Attack drone", 180),
]
LABEL = {k: (lab, spd) for k, _, lab, spd in KINDS}
LABEL["target"] = ("Air target", 600)

# ---------------------------------------------------------------- places
PLACES, CENTRE, KYIV_PARTS = {}, {}, {}


def norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[’ʼ`´‘\"“”«»]", "'", s).replace("'", "").lower()).strip()


def load_places():
    if PLACES:
        return
    with open(os.path.join(HERE, "places_ua.json"), encoding="utf-8") as f:
        d = json.load(f)
    for names, en, lat, lon, adm, pop, part in d["places"]:
        row = (lat, lon, adm, pop, en)
        for n in names:
            (KYIV_PARTS if part else PLACES).setdefault(n, []).append(row)
    for adm, box in d["regions"].items():
        CENTRE[adm] = box        # lon, lat, half-width, half-height


def nominative(word):
    """Possible dictionary forms of an inflected Ukrainian place-name word."""
    out = [word]
    def alt(end, *subs):
        if word.endswith(end) and len(word) > len(end) + 1:
            out.extend(word[:-len(end)] + s for s in subs)
    alt("ську", "ська"); alt("цьку", "цька"); alt("у", "а", "", "о"); alt("ю", "я", "ь"); alt("ію", "ія")
    alt("ами", "и", "а"); alt("ями", "і"); alt("ою", "а"); alt("ею", "я", "а"); alt("єю", "я"); alt("ям", "я"); alt("ем", "ь", "е"); alt("ом", "", "о"); alt("им", "ий", "е", "е"); alt("ою", "а")
    alt("ковом", "ків"); alt("говом", "гів"); alt("овом", "ів", "ово"); alt("євом", "їв"); alt("ровом", "рів"); alt("ецем", "ець"); alt("цем", "ець"); alt("рогом", "ріг"); alt("полем", "піль", "поль")
    alt("ої", "а"); alt("ого", "ий", "е"); alt("ова", "ів"); alt("єва", "їв"); alt("я", "ь", "е"); alt("а", "", "о"); alt("и", "а"); alt("і", "а", "я"); alt("ї", "я"); alt("ця", "ець"); alt("ім", "ий", "е")
    return list(dict.fromkeys(out))


def find_place(phrase, hint=None):
    """Best match for a town named in a warning -> (lat, lon, region, population, English name)."""
    words = norm(phrase).split()
    if not words or len(words) > 4:
        return None
    for table in (PLACES, KYIV_PARTS if hint in ("12", "13") else {}):
        # exact spelling first, then inflected forms
        for combo in itertools.chain([tuple(words)], itertools.islice(itertools.product(*(nominative(w) for w in words)), 400)):
            rows = table.get(" ".join(combo))
            if not rows:
                continue
            if hint:
                near = [r for r in rows if r[2] == hint or {r[2], hint} == {"12", "13"}]
                if near:
                    return max(near, key=lambda r: r[3])
                continue
            return max(rows, key=lambda r: r[3])
    if hint:      # named region may only be where it is now; accept a sizeable town elsewhere
        r = find_place(phrase)
        return r if r and r[3] >= 8000 else None
    return None


def region_in(text):
    return next((c for c, rx in REGION_RX if rx.search(text)), None)


def side_of(text):
    return next((b for rx, b in SIDE if re.search(rf"\b(?:{rx})\b", text, re.I)), None)


def shift(p, bearing, km):
    lon, lat = p
    return (lon + km * math.sin(math.radians(bearing)) / (111.3 * math.cos(math.radians(lat))), lat + km * math.cos(math.radians(bearing)) / 111.2)


def region_point(code, side=None):
    lon, lat, w, h = CENTRE[code]
    if side is not None:
        lon, lat = lon + math.sin(math.radians(side)) * w * .55, lat + math.cos(math.radians(side)) * h * .55
    return (lon, lat)


def dist(a, b):
    r = math.pi / 180
    x = math.sin((b[1] - a[1]) * r / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin((b[0] - a[0]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1, x)))


# ---------------------------------------------------------------- interpreting one warning
STOP = r"(?=\s+(?:з|зі|із|повз|курс\w*|у|в|над|на|вздовж)\s|\s*➡|[.!;(]|$)"
NAME = r"([А-ЯІЇЄҐ][^.!;(➡]*?)"


def spot(phrase, hint):
    """A phrase after 'on/past/over' -> (point, English name, is_area, region)."""
    phrase = phrase.strip(" ,/:")
    if re.search(r"\bобласт[іь]\b", phrase) and hint and not region_in(phrase):
        code = hint
    else:
        code = region_in(phrase)
    if code and not (code in ("20",)):
        s = side_of(phrase)
        return region_point(code, s), (COMPASS[s] + " of " if s is not None else "") + REGIONS[code][1] + " region", True, code
    for rx, p, en in OUTSIDE:
        if rx.search(phrase):
            return p, en, True, None
    r = find_place(phrase, hint)
    return ((r[1], r[0]), r[4], False, r[2]) if r else None


@functools.lru_cache(20_000)
def parse_line(line):
    """One warning line -> list of movements (no times yet)."""
    text = re.sub(r"[\U0001F000-\U0001FAFF☀-➠➢-➿️‍]", " ", line).replace("➡", " ➡ ")
    text = re.sub(r"\s+", " ", re.sub(r"\b(?:н\.\s?п\.|м\.|смт\.?)\s*(?=[А-ЯІЇЄҐ])|\s+масив\b", "", text)).strip()
    if not text or len(text) > 260 or re.search(r"відбій|збито|знищено|не фіксу|мінус", text, re.I):
        return []
    kind = next((k for k, rx, _, _ in KINDS if rx.search(text)), None)
    if not kind:                                     # bare Kyiv district names are posted during raids on the capital
        r = find_place(text, "12") if len(text) < 30 else None
        return [{"kind": "target", "many": False, "a": None, "aName": "", "b": (r[1], r[0]), "bName": r[4] + ", Kyiv", "area": False, "region": "12"}] if r and r[2] in ("12", "13") else []
    many = bool(re.search(r"БпЛА", text, re.I) and re.search(r"реактивні|ударні|нові|групи?\b|\bБпЛА\b.*\bкурсують", text, re.I) or re.search(r"КАБи|ракети\b|Бандеролі|Пуски|цілі\b", text))
    head = re.match(r"^([^:]{3,40}):\s*", text)
    hint = region_in(head[1]) if head else None
    if head and not hint and re.match(r"київ$", norm(head[1])):
        hint = "12"
    body = text[head.end():] if head else text
    m_in = re.search(r"\bна\s+([А-ЯІЇЄҐ]\w+щині|[А-ЯІЇЄҐ]\w+ччині|[А-ЯІЇЄҐ]\w+ській області|[А-ЯІЇЄҐ]\w+ькій області)", body)
    if m_in and not hint:
        hint = region_in(m_in[1]); body = body.replace(m_in[0], " ")

    a = None
    m = re.search(r"повз\s+" + NAME + r"(?=,?\s+(?:курс\w*|у|в|з|на|водосховище)\s|\s*➡|[,.!;(]|$)", body)
    if m:
        a = spot(m[1], hint)
        body = body.replace(m[0], " ", 1)
    over = re.search(r"над\s+" + NAME + STOP, body)
    beside = re.search(r"(північніше|південніше|східніше|західніше)\s+" + NAME + r"(?=,|[.!]|$)", body)
    edge = re.search(r"меж[іи]\s+(?:між\s+)?(\S+)\s+(?:та|і|й)\s+(\S+)", body)
    frm = re.search(r"\b(?:з|зі|із)\s+(?:боку\s+|напрямку\s+|акваторії\s+)?([^.!➡]*?)(?=\s+(?:на|курсом|повз)\s|\s*➡|[.!]|$)", body)
    body2 = re.sub(r"\s+", " ", body.replace(frm[0], " ", 1) if frm else body).strip()
    cm = re.search(r"курс(?:ом)?\s+(\S+)|у\s+(\S+)\s+напрямку", body2)
    course = next((b for s, b in BEARING if cm and (cm[1] or cm[2]).lower().startswith(s)), None)

    targets = []
    for m in re.finditer(r"\bна\s+((?:північ|південь|схід|захід|північний схід|північний захід|південний схід|південний захід)\s+[^.!;(➡]+?|[А-ЯІЇЄҐ][^.!;(➡]*?)" + STOP, body2):
        for part in re.split(r"\s*[,/]\s*|\s+(?:та|і)\s+", m[1]):
            s = spot(part, hint) if part and not part.startswith("меж") else None
            if s:
                targets.append(s)
    br = re.search(r"\(([^)]+)\)", text)
    if br and "район" not in br[1]:                  # "Kharkiv region (Velykyi Burluk)": the bracket is the precise place
        inner = [s for s in (spot(p, hint or region_in(text)) for p in re.split(r"[,/]", br[1])) if s]
        targets = inner or targets

    if not a and frm:
        side = side_of(frm[1])
        s = spot(frm[1], hint) if region_in(frm[1]) or any(rx.search(frm[1]) for rx, _, _ in OUTSIDE) else None
        if s:
            a = s
        elif side is not None and targets:
            a = (shift(targets[0][0], side, 45), COMPASS[side], True, None)
    if not a and over:
        a = spot(over[1], hint)
        if a and not targets and course is None:
            targets, a = [a], None
    if not a and beside:
        s = spot(beside[2], hint)
        if s:
            b = {"північніше": 0, "південніше": 180, "східніше": 90, "західніше": 270}[beside[1]]
            a = (shift(s[0], b, 12), f"{COMPASS[b]} of {s[1]}", False, s[3])
    if not a and edge:
        c1, c2 = region_in(edge[1]), region_in(edge[2])
        if c1 and c2:
            p, q = region_point(c1), region_point(c2)
            a = (((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), f"{REGIONS[c1][1]}–{REGIONS[c2][1]} border", True, c1)
            targets = [t for t in targets if not t[2]]
    if not a and not targets and course is not None:  # "in the north of Kyiv region, heading west"
        m = re.search(r"\b(?:на|у|в)\s+([^,.!➡]+)", body2)
        a = spot(m[1], hint) if m else None
    if not targets and a and course is not None:
        targets = [(shift(a[0], course, 50), "heading " + COMPASS[course], True, a[3])]
    if not targets and a:
        targets, a = [a], None
    if not targets and hint:
        targets = [(region_point(hint), REGIONS[hint][1] + " region", True, hint)]
    return [{"kind": kind, "many": many, "a": a[0] if a else None, "aName": a[1] if a else "", "b": b, "bName": name, "area": area, "region": reg or hint or (a[3] if a else None)}
            for b, name, area, reg in targets[:6] if not a or dist(a[0], b) < 700]


def split_lines(text):
    for part in text.split("\n"):
        yield from (x for x in re.split(r"(?=[🏍🛵🚀💣✈])", part) if x.strip())


def movements(posts):
    """Chronological posts [(id, t, text)] -> movements with estimated paths and timing."""
    load_places()
    out, recent = [], {}
    for pid, t, text in posts:
        if len(text) > 400 or not text:
            continue
        for k, line in enumerate(split_lines(text)):
            key = norm(re.sub(r"[^\w\s]", " ", line))
            fresh = re.search(r"\bще\b|\bнов(?:ий|і)\b", key)
            prev = recent.get(key)
            if prev and not fresh and t - prev[0] < 420:     # the same warning repeated, not another weapon
                prev[0] = t
                for e in prev[1]:
                    e["seen"] = t
                continue
            got = []
            for j, m in enumerate(parse_line(line)):
                m = dict(m)                      # parse_line results are cached: never modify them
                speed = LABEL[m["kind"]][1]
                how = "reported" if m["a"] else "unknown"
                # a town warned about minutes ago is most likely the same threat still there, not a new arrival
                again = any(e["bName"] == m["bName"] and e["kind"] == m["kind"] and e["post"] != pid for e in itertools.takewhile(lambda e: t - e["t"] < 1200, reversed(out[-80:])))
                if not m["a"] and not m["area"] and not again and m["kind"] in ("jet", "drone", "cruise"):
                    # continue an earlier warning of the same type if the distance fits its speed
                    best = None
                    for e in reversed(out[-60:]):
                        if t - e["t"] > 1800:
                            break
                        if e["kind"] != m["kind"] or e["used"] or e["area"] or e["post"] == pid:
                            continue
                        d, dt = dist(e["b"], m["b"]), (t - e["t"]) / 3600
                        if 12 < d < 140 and .35 * speed * dt < d < 1.5 * speed * dt + 15 and (best is None or d < best[0]):
                            best = (d, e)
                    if best:
                        best[1]["used"] = True
                        m["a"], m["aName"], how = best[1]["b"], best[1]["bName"], "linked"
                km = dist(m["a"], m["b"]) if m["a"] else 0
                got.append({**m, "id": f"{pid}-{k}-{j}", "post": pid, "t": t, "seen": t, "how": how, "used": False, "km": km,
                            "dur": max(240, min(2700, km / speed * 3600)) if m["a"] else 600, "text": line.strip()[:200]})
            out += got
            recent[key] = [t, got]
    return out


def public(e):
    lab = LABEL[e["kind"]][0]
    name = lab + ("s" if e["many"] else "")
    return {"id": e["id"], "t": e["t"], "end": max(e["t"] + e["dur"], e["seen"] + 240), "dur": round(e["dur"]), "kind": e["kind"], "label": name, "how": e["how"], "area": e["area"],
            "a": [round(x, 3) for x in e["a"]] if e["a"] else None, "b": [round(x, 3) for x in e["b"]], "from": e["aName"], "to": e["bName"],
            "region": REGIONS[e["region"]][1] if e["region"] else "", "text": e["text"], "post": e["post"]}


# ---------------------------------------------------------------- collecting the channel
POSTS, LOCK, STATE = {}, threading.Lock(), {"ok": 0, "err": "", "filled": False}


def clean(s):
    return html.unescape(re.sub(r"<[^<>]*>", "", re.sub(r"<br\s*/?>", "\n", s[:20_000]))).strip()


def read_page(get, query=""):
    s = get(CHANNEL + query, 25, 3_000_000).decode("utf-8", "replace")
    out = {}
    for b in s.split('<div class="tgme_widget_message_wrap')[1:60]:
        i = re.search(r'data-post="kpszsu/(\d{1,9})"', b)
        t = re.search(r'tgme_widget_message_text[^<>]*>(.{0,20000}?)</div>', b, re.S)
        d = re.search(r'<time datetime="([0-9T:+\-]{19,25})"', b)
        if i and d:
            out[int(i[1])] = (int(i[1]), datetime.fromisoformat(d[1]).timestamp(), clean(t[1]) if t else "")
    return out


def load_store():
    try:
        with open(os.path.join(DATA, "attacks.json"), encoding="utf-8") as f:
            for i, t, text in json.load(f):
                POSTS[int(i)] = (int(i), float(t), str(text))
    except (OSError, ValueError, TypeError):
        pass


def save_store():
    os.makedirs(DATA, exist_ok=True)
    tmp = os.path.join(DATA, "attacks.tmp")
    with LOCK:
        rows = sorted(POSTS.values())
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False)
    os.replace(tmp, os.path.join(DATA, "attacks.json"))


def collect(get):
    """Keep the store current; on start, page back over the last 24 h that we don't have yet."""
    load_store()
    while True:
        try:
            page = read_page(get)
            since = time.time() - 86400
            with LOCK:
                known = set(POSTS)
            fresh, before, pages = dict(page), min(page, default=0), 0
            while before and before not in known and fresh[before][1] > since and pages < 45:
                time.sleep(.6)
                older = read_page(get, f"?before={before}")
                if not older or min(older) >= before:
                    break
                fresh.update(older); before = min(older); pages += 1
                with LOCK:
                    POSTS.update(fresh)
            with LOCK:
                new = [i for i in fresh if i not in known]
                POSTS.update(fresh)
                for i in [i for i, p in POSTS.items() if p[1] < time.time() - KEEP_DAYS * 86400]:
                    del POSTS[i]
            STATE.update(ok=time.time(), err="", filled=True)
            if new:
                save_store()
        except Exception as e:
            STATE["err"] = str(e)
            print(f"[attacks] {e}")
        time.sleep(40)


def payload(hours):
    with LOCK:
        posts = sorted((p for p in POSTS.values() if p[2]), key=lambda p: p[0])
    cut = time.time() - hours * 3600
    ev = [public(e) for e in movements([p for p in posts if p[1] > cut - 3600]) if e["t"] > cut]
    return {"events": ev, "now": time.time(), "oldest": posts[0][1] if posts else None, "ok": STATE["ok"], "filled": STATE["filled"], "src": "Ukrainian Air Force, public Telegram channel"}


# ---------------------------------------------------------------- nightly tallies and alert history
def tallies(get):
    out = {}
    for p in read_page(get, "?q=" + urllib.parse.quote("ЗБИТО")).values():
        t = re.sub(r"\s+", " ", p[2])
        day = datetime.fromtimestamp(p[1], timezone.utc).strftime("%Y-%m-%d")
        if "У ніч на" not in t:
            continue
        sent, _, rest = t.partition("За попередніми даними")
        attack = sent[sent.find("атакував"):]
        drones = re.search(r"(\d+)\s+(?:ударн\w+ )?(?:ворож\w+ )?БпЛА", attack)
        missiles = sum(int(n) for n in re.findall(r"(\d+)\s+(?:[\w\-/«»\"]+\s+){0,3}ракет", attack))
        down = re.search(r"ЗБИТО/ПОДАВЛЕНО (\d+)", t)
        hits = re.search(r"на (\d+) локаці", rest)
        if drones and down:
            out[day] = {"day": day, "drones": int(drones[1]), "missiles": missiles, "missilesNoCount": bool(re.search("ракетами", attack) and not missiles),
                        "stopped": int(down[1]), "hits": int(hits[1]) if hits else None}
    return sorted(out.values(), key=lambda x: x["day"])


HISTORY = "https://raw.githubusercontent.com/Vadimkin/ukrainian-air-raid-sirens-dataset/main/datasets/official_data_en.csv"
EN = {"Cherkaska": "Cherkasy", "Chernihivska": "Chernihiv", "Chernivetska": "Chernivtsi", "Dnipropetrovska": "Dnipropetrovsk", "Donetska": "Donetsk", "Ivano-Frankivska": "Ivano-Frankivsk",
      "Kharkivska": "Kharkiv", "Khersonska": "Kherson", "Khmelnytska": "Khmelnytskyi", "Kirovohradska": "Kirovohrad", "Kyivska": "Kyiv region", "Luhanska": "Luhansk", "Lvivska": "Lviv",
      "Mykolaivska": "Mykolaiv", "Odeska": "Odesa", "Poltavska": "Poltava", "Rivnenska": "Rivne", "Sumska": "Sumy", "Ternopilska": "Ternopil", "Vinnytska": "Vinnytsia", "Volynska": "Volyn",
      "Zakarpatska": "Zakarpattia", "Zaporizka": "Zaporizhzhia", "Zhytomyrska": "Zhytomyr", "Kyiv City": "Kyiv city"}


def alert_history(get, days=30):
    """Hours per day with an alert in at least part of each region (official data, about a day behind)."""
    path = os.path.join(DATA, "alert_history.json")
    try:
        if time.time() - os.path.getmtime(path) < 86400:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
    except (OSError, ValueError):
        pass
    raw = get(HISTORY, 90, 60 * 1024 * 1024).decode("utf-8", "replace")
    cut = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    spans, per_day = {}, {}
    for line in raw.splitlines()[1:]:
        c = line.split(",")
        if len(c) < 6 or c[4] < cut or len(c[4]) < 19 or len(c[5]) < 19:
            continue
        a, b = (datetime.fromisoformat(x).timestamp() for x in (c[4], c[5]))
        if 0 < b - a < 5 * 86400:
            spans.setdefault(c[0], []).append((a, b))
            per_day[c[4][:10]] = per_day.get(c[4][:10], 0) + 1
    regions = []
    for name, s in spans.items():
        total = end = 0
        for a, b in sorted(s):
            total += max(0, b - max(a, end)); end = max(end, b)
        regions.append({"name": EN.get(name.replace(" oblast", ""), name), "hours": round(total / 3600 / max(1, len(per_day)), 1), "alerts": len(s)})
    out = {"days": [{"day": d, "n": n} for d, n in sorted(per_day.items())], "regions": sorted(regions, key=lambda r: -r["hours"])}
    os.makedirs(DATA, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f)
    return out


# ---------------------------------------------------------------- live alerts
def ua_alerts(get):
    d = json.loads(get("https://ubilling.net.ua/aerialalerts/", 20, 200_000))
    at = datetime.strptime(d["cachedat"], "%Y-%m-%d %H:%M:%S")
    out = []
    for name, s in d["states"].items():
        code = next((c for c, v in REGIONS.items() if name.startswith(v[3])), None)
        if code and s.get("alertnow"):
            secs = (at - datetime.strptime(s["changed"], "%Y-%m-%d %H:%M:%S")).total_seconds()
            out.append({"iso": REGIONS[code][0], "name": REGIONS[code][1], "mins": int(max(0, secs) // 60)})
    return sorted(out, key=lambda a: a["mins"])


THREAT = {0: "Rocket / missile alert", 5: "Drone / aircraft alert"}      # other codes are not air attacks


def il_places(get):
    d = json.loads(get("https://www.tzevaadom.co.il/static/cities.json", 25, 3_000_000))
    return {k: (str(v.get("en") or k), float(v["lat"]), float(v["lng"])) for k, v in d["cities"].items() if v.get("lat") and v.get("lng")}


def il_group(places, t, threat, cities):
    pts = [places[c] for c in cities if c in places]
    return {"t": t, "threat": THREAT[threat], "kind": "rocket" if threat == 0 else "drone", "n": len(cities), "places": [{"name": n, "lat": a, "lon": o} for n, a, o in pts[:400]]}


def il_live(get, places):
    d = json.loads(get("https://api.tzevaadom.co.il/notifications", 15, 1_000_000))
    return [g for g in (il_group(places, int(a.get("time") or time.time()), a["threat"], a.get("cities") or []) for a in d if a.get("threat") in THREAT and not a.get("isDrill")) if g["places"]]


def il_history(get, places):
    d = json.loads(get("https://api.tzevaadom.co.il/alerts-history", 20, 5_000_000))
    out = [il_group(places, int(a["time"]), a["threat"], a["cities"]) for e in d for a in e["alerts"] if a.get("threat") in THREAT and not a.get("isDrill")]
    return sorted((g for g in out if g["places"]), key=lambda g: -g["t"])[:200]
