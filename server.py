"""Strategic Monitor - local backend.

Pulls free, no-key public feeds, caches them and serves them to the
map page. Standard library only.
"""
import csv, io, ipaddress, json, math, os, re, socket, sys, threading, time, zipfile, html
import urllib.error, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from xml.etree import ElementTree as ET
from xml.parsers import expat

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)            # the bundled Python does not add the script's folder itself
import attacks

PORT = int(os.environ.get("PORT", "8765"))
UA = "Mozilla/5.0 (StrategicMonitor local dashboard)"
MAX_DOWNLOAD = 15 * 1024 * 1024        # cap on any single upstream response
MAX_UNZIPPED = 60 * 1024 * 1024        # cap on a decompressed GDELT file


def public_https(url):
    """True only for https URLs whose host is on the public internet."""
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or not u.hostname:
        return False
    try:
        found = {i[4][0] for i in socket.getaddrinfo(u.hostname, u.port or 443, type=socket.SOCK_STREAM)}
        return bool(found) and all(ipaddress.ip_address(a.split("%")[0]).is_global for a in found)
    except (OSError, ValueError):
        return False


class SafeRedirects(urllib.request.HTTPRedirectHandler):
    """A source may not bounce us to plain http, this computer or the home network."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not public_https(newurl):
            raise urllib.error.HTTPError(req.full_url, code, "unsafe redirect refused", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = urllib.request.build_opener(SafeRedirects)    # every outgoing request goes through this


def get(url, timeout=25, limit=MAX_DOWNLOAD):
    if not url.startswith("https://"):
        raise ValueError("only https upstreams are allowed")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with OPENER.open(req, timeout=timeout) as r:
        raw = r.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("upstream response too large")
    return raw


def parse_xml(raw):
    """Parse untrusted feed XML, refusing entity declarations (billion laughs, external entities).

    The check runs inside the XML parser, so it holds for every text encoding.
    """
    def refuse(*_):
        raise ValueError("XML entities are not allowed")
    check = expat.ParserCreate()
    check.EntityDeclHandler = refuse
    check.Parse(raw, True)
    return ET.fromstring(raw)


def get_json(url, timeout=25):
    return json.loads(get(url, timeout))


class Cache:
    """Tiny time-based cache so the page can poll without hammering sources."""
    def __init__(self):
        self.d, self.lock = {}, threading.Lock()

    def fetch(self, key, ttl, fn):
        now = time.time()
        with self.lock:
            hit = self.d.get(key)
            if hit and now - hit[0] < ttl:
                return hit[1]
        try:
            val = fn()
        except Exception as e:  # serve stale data rather than nothing
            print(f"[{key}] {e}")
            if hit:
                return hit[1]
            return {"error": "unavailable"}
        with self.lock:
            self.d[key] = (now, val)
        return val


CACHE = Cache()

# ---------------------------------------------------------------- countries
WORLD = {"geo": None, "fips": {}, "names": {}}


def load_world():
    path = os.path.join(ROOT, "countries.geojson")
    if not os.path.exists(path):
        print("downloading country boundaries...")
        raw = get("https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson", 60)
        with open(path, "wb") as f:
            f.write(raw)
    d = json.load(open(path, encoding="utf-8"))
    feats = []
    for f in d["features"]:
        p = f["properties"]
        iso = p.get("ISO_A3_EH") if p.get("ISO_A3_EH") not in (None, "-99") else p.get("ADM0_A3")
        f["properties"] = {"iso": iso, "iso2": p.get("ISO_A2_EH"), "name": p.get("NAME"), "lx": p.get("LABEL_X"), "ly": p.get("LABEL_Y")}
        f["id"] = len(feats)
        feats.append(f)
        if p.get("FIPS_10") and p["FIPS_10"] != "-99":
            WORLD["fips"][p["FIPS_10"]] = iso
        WORLD["names"][iso] = p.get("NAME")
    # Natural Earth leaves these without a FIPS code; GDELT locates events with them
    for fips, iso in {"IS": "ISR", "WE": "PSE", "GZ": "PSE", "NO": "NOR", "OD": "SSD"}.items():
        WORLD["fips"].setdefault(fips, iso)
    WORLD["geo"] = {"type": "FeatureCollection", "features": feats}


# ---------------------------------------------------------------- GDELT events
# GDELT 2.0 publishes every 15 minutes a file of news-reported events,
# CAMEO-coded and geolocated. We keep a rolling 24h window in memory.
ARMED = {"MIL", "REB", "INS", "SEP", "UAF"}
WAR_CODES = {"190", "191", "192", "194", "195", "196"}
EVENTS = {}            # stamp -> list of event tuples
EV_LOCK = threading.Lock()
GD_BASE = "https://data.gdeltproject.org/gdeltv2/"


def classify(r):
    root = r[28]
    t1, t2 = r[12], r[22]
    armed = t1 in ARMED or t2 in ARMED
    if "CRM" in (t1, t2) or ("COP" in (t1, t2) and not armed):
        return None
    # conventional force, blockade, occupation, artillery, air strikes,
    # ceasefire violations, mass violence; or any assault/fight by armed groups
    foreign = bool(r[7] and r[17] and r[7] != r[17])
    heavy = root == "20" or r[26] in ("194", "195")
    if (heavy or ((r[26] in WAR_CODES or root in ("18", "19")) and (armed or foreign))) and int(r[31] or 0) >= 2:
        return "conflict"
    if root == "15" or (armed and root in ("13", "17")):
        return "military"
    if root == "14":
        return "protest"
    c1, c2 = r[7], r[17]
    if root in ("13", "16", "17") and c1 and c2 and c1 != c2 and "GOV" in (t1, t2):
        return "tension"
    return None


def parse_export(raw, stamp):
    z = zipfile.ZipFile(io.BytesIO(raw))
    info = z.infolist()[0]
    if info.file_size > MAX_UNZIPPED:       # zip-bomb guard
        raise ValueError(f"GDELT file {stamp} too large when unpacked")
    out = []
    with z.open(info) as fh:
        for r in csv.reader(io.TextIOWrapper(fh, encoding="utf-8", errors="replace"), delimiter="\t"):
            if len(r) < 61 or not r[56] or not r[57]:
                continue
            cat = classify(r)
            if not cat:
                continue
            try:
                lat, lon = float(r[56]), float(r[57])
            except ValueError:
                continue
            out.append((cat, lat, lon, r[53], r[52], int(r[31] or 1), r[60],
                        r[6].title(), r[16].title(), r[26], int(r[51] or 0),
                        r[7], r[17]))   # actor 1 / actor 2 country (CAMEO, mostly ISO3)
    return out


def fetch_stamp(stamp):
    try:
        raw = get(f"{GD_BASE}{stamp}.export.CSV.zip", 40)
        ev = parse_export(raw, stamp)
    except Exception as e:
        if "404" not in str(e):
            print(f"[gdelt {stamp}] {e}")
        ev = []
    with EV_LOCK:
        EVENTS[stamp] = ev


def latest_stamp():
    txt = get(GD_BASE + "lastupdate.txt").decode()
    return re.search(r"/(\d{14})\.export", txt).group(1)


def gdelt_loop():
    while True:
        try:
            last = datetime.strptime(latest_stamp(), "%Y%m%d%H%M%S")
            want = [(last - timedelta(minutes=15 * i)).strftime("%Y%m%d%H%M%S") for i in range(96)]
            with EV_LOCK:
                missing = [s for s in want if s not in EVENTS]
                for s in list(EVENTS):
                    if s not in want:
                        del EVENTS[s]
            if missing:
                print(f"GDELT: fetching {len(missing)} files (newest first)")
                with ThreadPoolExecutor(8) as ex:
                    list(ex.map(fetch_stamp, missing))
                print("GDELT: up to date")
        except Exception as e:
            print(f"[gdelt loop] {e}")
        time.sleep(300)


def events_payload(hours):
    hours = max(1, min(24, hours))
    with EV_LOCK:
        if not EVENTS:
            return {"clusters": [], "countries": [], "loaded": 0}
        newest = max(EVENTS)
        cutoff = (datetime.strptime(newest, "%Y%m%d%H%M%S") - timedelta(hours=hours)).strftime("%Y%m%d%H%M%S")
        rows = [(s, e) for s, evs in EVENTS.items() if s > cutoff for e in evs]
        loaded = sum(1 for s in EVENTS if s > cutoff)
    clusters, countries, timeline, tl_seen, pairs = {}, {}, {}, set(), {}
    for stamp, (cat, lat, lon, fips, place, ment, url, a1, a2, code, gtype, c1, c2) in rows:
        # country-to-country links: actor 1's country acting on actor 2's country
        if c1 and c2 and c1 != c2 and cat != "protest" and c1 in WORLD["names"] and c2 in WORLD["names"]:
            p = pairs.setdefault((c1, c2), {"conflict": set(), "military": set(), "tension": set(), "urls": {}, "last": stamp})
            p[cat].add(url)
            p["urls"][url] = p["urls"].get(url, 0) + ment
            p["last"] = max(p["last"], stamp)
        key = (cat, round(lat, 1), round(lon, 1))
        c = clusters.get(key)
        if not c:
            c = clusters[key] = {"cat": cat, "lat": lat, "lon": lon, "place": place,
                                 "urls": {}, "actors": {}, "mentions": 0, "last": stamp,
                                 "countryLevel": gtype == 1, "iso": WORLD["fips"].get(fips, "")}
        if url not in c["urls"]:
            c["urls"][url] = ment
        if (cat, url) not in tl_seen:
            tl_seen.add((cat, url))
            b = timeline.setdefault(stamp[:10], {"conflict": 0, "military": 0, "protest": 0, "tension": 0})
            b[cat] += 1
        c["mentions"] += ment
        c["last"] = max(c["last"], stamp)
        for a in (a1, a2):
            if a:
                c["actors"][a] = c["actors"].get(a, 0) + 1
        iso = WORLD["fips"].get(fips)
        if iso:
            k = countries.setdefault(iso, {"iso": iso, "name": WORLD["names"].get(iso, iso),
                                           "conflict": set(), "military": set(), "protest": set(), "tension": set()})
            k[cat].add(url)
    out = []
    for c in clusters.values():
        urls = sorted(c["urls"].items(), key=lambda x: -x[1])
        out.append({"cat": c["cat"], "lat": c["lat"], "lon": c["lon"], "place": c["place"],
                    "reports": len(urls), "mentions": c["mentions"], "last": c["last"],
                    "countryLevel": c["countryLevel"], "iso": c["iso"],
                    "urls": [u for u, _ in urls[:4]],
                    "actors": [a for a, _ in sorted(c["actors"].items(), key=lambda x: -x[1])[:4]]})
    clist = [{"iso": k["iso"], "name": k["name"], **{cat: len(k[cat]) for cat in ("conflict", "military", "protest", "tension")}}
             for k in countries.values()]
    tl = [{"hour": h, **v} for h, v in sorted(timeline.items())]
    links = []
    for (a, b), p in pairs.items():
        n = {k: len(p[k]) for k in ("conflict", "military", "tension")}
        total = len(p["urls"])
        if total < 3:          # need several independent reports before drawing a link
            continue
        links.append({"from": a, "to": b, "fromName": WORLD["names"][a], "toName": WORLD["names"][b],
                      "reports": total, **n, "main": max(n, key=n.get), "last": p["last"],
                      "urls": [u for u, _ in sorted(p["urls"].items(), key=lambda x: -x[1])[:4]]})
    links.sort(key=lambda x: -x["reports"])
    return {"clusters": out, "countries": clist, "timeline": tl, "links": links[:60], "loaded": loaded, "hours": hours, "newest": newest}


# ---------------------------------------------------------------- military aircraft
def flights():
    d = get_json("https://api.adsb.lol/v2/mil")
    out = []
    for a in d.get("ac", []):
        if a.get("lat") is None:
            continue
        out.append({"hex": a.get("hex"), "cs": (a.get("flight") or "").strip(), "t": a.get("t") or "",
                    "r": a.get("r") or "", "lat": a["lat"], "lon": a["lon"],
                    "alt": a.get("alt_baro"), "gs": a.get("gs"), "trk": a.get("track") or 0,
                    "sq": a.get("squawk") or "", "cat": a.get("category") or ""})
    return {"ac": out, "now": d.get("now"), "src": "adsb.lol (community ADS-B, unfiltered military set)"}


# ---------------------------------------------------------------- naval
# 1) USNI News Fleet Tracker: weekly, approximate positions of US Navy
#    carrier strike groups, amphibious ready groups and other deployed ships.
SEAS = {  # sea area named in the article -> rough centre (lat, lon)
    "philippine sea": (20, 131), "south china sea": (14, 114), "east china sea": (29, 125),
    "sea of japan": (40, 135), "western pacific": (15, 142), "eastern pacific": (15, -112),
    "pacific": (22, -150), "arabian sea": (17, 63), "red sea": (20, 38.4), "gulf of aden": (12.6, 47.5),
    "persian gulf": (27, 51.5), "arabian gulf": (27, 51.5), "gulf of oman": (24.6, 58.6),
    "north arabian sea": (21, 63), "indian ocean": (-5, 75), "eastern mediterranean": (34, 30),
    "western mediterranean": (38, 5), "mediterranean": (35, 18), "adriatic": (42, 16),
    "caribbean": (15, -75), "gulf of mexico": (25, -90), "western atlantic": (33, -70),
    "eastern atlantic": (40, -15), "north atlantic": (50, -30), "atlantic": (30, -45),
    "north sea": (56, 3), "baltic": (56, 18), "norwegian sea": (68, 5), "black sea": (43, 34),
    "coral sea": (-18, 155), "celebes sea": (3, 122), "sulu sea": (8, 120), "java sea": (-5, 111),
    "andaman sea": (10, 96), "yellow sea": (36, 123), "bay of bengal": (15, 88),
    "japan": (35.3, 139.65), "guam": (13.45, 144.7), "hawaii": (21.3, -158), "bahrain": (26.2, 50.6),
    "djibouti": (11.6, 43.15), "singapore": (1.3, 103.8), "san diego": (32.7, -117.2), "norfolk": (36.95, -76.3),
    "australia": (-32, 115.7), "spain": (36.6, -6.35), "greece": (37.9, 23.6), "italy": (40.8, 14.2),
    "south korea": (35.1, 129.0), "okinawa": (26.3, 127.8),
}
HULL = [("CVN", "carrier"), ("LHA", "amphib"), ("LHD", "amphib"), ("LPD", "amphib"), ("LSD", "amphib"),
        ("LCC", "command"), ("CG", "cruiser"), ("DDG", "destroyer"), ("LCS", "littoral"),
        ("SSGN", "submarine"), ("SSBN", "submarine"), ("SSN", "submarine"), ("T-", "support"), ("E", "support")]


def usni():
    root = parse_xml(get("https://news.usni.org/category/fleet-tracker/feed", 40))
    it = root.find("channel/item")
    body = it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or ""
    lines = [l.strip() for l in html.unescape(re.sub(r"<[^<>]*>", "\n", body[:1_000_000])).split("\n") if l.strip()]
    region, chunks = None, []
    for l in lines:
        m = len(l) < 45 and re.match(r"^(?:In|Off|Near|At) (?:the )?([A-Z][\w .'\-]+?)\s*$", l)
        if m:
            region = m.group(1)
            continue
        chunks.append((region, l))
    ships, seen = [], set()
    text_by_region = {}
    for reg, l in chunks:
        text_by_region.setdefault(reg, []).append(l)
    for reg, ls in text_by_region.items():
        if not reg:
            continue
        key = next((k for k in sorted(SEAS, key=len, reverse=True) if k in reg.lower()), None)
        if not key:
            continue
        joined = re.sub(r"\s+", " ", " ".join(ls))
        for m in re.finditer(r"\b(USS|USNS)\s+([A-Z][A-Za-z.'\- ]{1,30}?)\s*\(([A-Z]{1,4}-?[A-Z]?-?\s?\d{1,3})\)", joined):
            hull = m.group(3).replace(" ", "")
            mm = re.match(r"^([A-Z]+(?:-[A-Z]+)?)-?(\d+)$", hull)
            if mm:
                hull = mm.group(1) + "-" + mm.group(2)
            if hull in seen:
                continue
            seen.add(hull)
            cls = next((c for p, c in HULL if hull.startswith(p)), "other")
            ships.append({"name": f"{m.group(1)} {m.group(2).strip()}", "hull": hull, "cls": cls,
                          "region": reg, "lat": SEAS[key][0], "lon": SEAS[key][1]})
    # spread ships that share a sea area in a small ring so they don't overlap
    groups = {}
    for s in ships:
        groups.setdefault((s["lat"], s["lon"]), []).append(s)
    for (la, lo), g in groups.items():
        g.sort(key=lambda s: s["cls"] != "carrier")
        for i, s in enumerate(g):
            if i:
                ang = i * 2.4
                rad = 0.9 + 0.25 * i
                s["lat"] = la + rad * 0.7 * math.sin(ang)
                s["lon"] = lo + rad * math.cos(ang)
    return {"ships": ships, "title": it.findtext("title"), "link": it.findtext("link"),
            "date": it.findtext("pubDate"), "src": "USNI News Fleet Tracker (weekly, approximate)"}


# 2) Finnish Transport Infrastructure Agency (Digitraffic): live AIS for the
#    Baltic. We keep warships, law enforcement and tankers (Russian oil route).
DT_HEAD = {"Digitraffic-User": "StrategicMonitor/local", "Accept-Encoding": "gzip"}


def dt_get(url):
    req = urllib.request.Request(url, headers={**DT_HEAD, "User-Agent": UA})
    with OPENER.open(req, timeout=40) as r:
        raw = r.read(MAX_DOWNLOAD + 1)
        gz = r.headers.get("Content-Encoding") == "gzip"
    if len(raw) > MAX_DOWNLOAD:
        raise ValueError("upstream response too large")
    if gz:  # decompress with a hard ceiling (gzip-bomb guard)
        import zlib
        d = zlib.decompressobj(16 + zlib.MAX_WBITS)
        raw = d.decompress(raw, MAX_UNZIPPED)
        if d.unconsumed_tail:
            raise ValueError("upstream response too large when unpacked")
    return json.loads(raw)


def baltic():
    meta = CACHE.fetch("dt-meta", 3600, lambda: {v["mmsi"]: v for v in dt_get("https://meri.digitraffic.fi/api/ais/v1/vessels")})
    locs = dt_get("https://meri.digitraffic.fi/api/ais/v1/locations")
    out = []
    for f in locs.get("features", []):
        v = meta.get(f["mmsi"]) or meta.get(str(f["mmsi"])) or {}
        t = v.get("shipType") or 0
        kind = "naval" if t == 35 else "law" if t == 55 else "tanker" if 80 <= t <= 89 else None
        if not kind:
            continue
        p = f["properties"]
        lon, lat = f["geometry"]["coordinates"]
        out.append({"mmsi": f["mmsi"], "name": v.get("name") or str(f["mmsi"]), "kind": kind, "lat": lat, "lon": lon,
                    "sog": p.get("sog"), "cog": p.get("cog"), "hdg": p.get("heading"), "dest": v.get("destination") or "",
                    "flag": str(f["mmsi"])[:3]})
    return {"ships": out, "src": "Digitraffic AIS, Finland (Baltic coverage)"}


# ---------------------------------------------------------------- markets
SYMBOLS = [
    ("BZ=F", "Brent crude", "energy", "$/bbl"), ("CL=F", "WTI crude", "energy", "$/bbl"),
    ("NG=F", "US natural gas", "energy", "$/MMBtu"), ("TTF=F", "EU gas (TTF)", "energy", "€/MWh"),
    ("GC=F", "Gold", "haven", "$/oz"), ("ZW=F", "Wheat", "food", "¢/bu"),
    ("HG=F", "Copper", "industry", "$/lb"), ("^VIX", "VIX fear index", "risk", "pts"),
    ("^GSPC", "S&P 500", "risk", "pts"), ("DX-Y.NYB", "US dollar index", "fx", "pts"),
    ("^TNX", "US 10-yr yield", "rates", "%"), ("ITA", "US defense ETF", "defense", "$"),
    ("RHM.DE", "Rheinmetall", "defense", "€"), ("BDRY", "Dry bulk shipping ETF", "shipping", "$"),
]


def one_quote(sym):
    q = urllib.parse.quote(sym)
    d = get_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{q}?range=1mo&interval=1d")
    r = d["chart"]["result"][0]
    closes = [c for c in r["indicators"]["quote"][0]["close"] if c is not None]
    m = r["meta"]
    price = m.get("regularMarketPrice") or closes[-1]
    prev = m.get("chartPreviousClose") if len(closes) < 2 else closes[-2]
    if closes and abs(closes[-1] - price) > 1e-9:
        closes.append(price)
    return {"price": price, "day": (price / prev - 1) * 100 if prev else None,
            "month": (price / closes[0] - 1) * 100 if closes else None, "spark": closes[-22:]}


def markets():
    out = []
    with ThreadPoolExecutor(6) as ex:
        futs = {s: ex.submit(one_quote, s) for s, *_ in SYMBOLS}
    for s, name, group, unit in SYMBOLS:
        try:
            out.append({"sym": s, "name": name, "group": group, "unit": unit, **futs[s].result()})
        except Exception as e:
            out.append({"sym": s, "name": name, "group": group, "unit": unit, "error": str(e)})
    return {"quotes": out, "src": "Yahoo Finance (delayed)", "at": time.time()}


FX = ["EUR", "CNY", "JPY", "GBP", "INR", "TRY", "ILS", "KRW", "BRL", "ZAR", "PLN", "MXN"]


def fx():
    end = datetime.now(timezone.utc).date()
    start = end - timedelta(days=31)
    d = get_json(f"https://api.frankfurter.dev/v1/{start}..{end}?base=USD&symbols={','.join(FX)}")
    days = sorted(d["rates"])
    first, last = d["rates"][days[0]], d["rates"][days[-1]]
    return {"date": days[-1], "src": "ECB reference rates via Frankfurter",
            "rates": [{"ccy": c, "rate": last[c], "month": (last[c] / first[c] - 1) * 100}
                      for c in FX if c in last and c in first]}


# ---------------------------------------------------------------- internet outages
# ---------------------------------------------------------------- public webcams (official traffic / road-weather cameras)
# Only cameras their operators publish openly. Snapshots are fetched through /api/camimg by camera id, never by URL,
# and only from each source's own image host, so the proxy cannot be pointed anywhere else.
CAM_HOSTS = {"fi": {"weathercam.digitraffic.fi"}, "tfl": {"s3-eu-west-1.amazonaws.com"}, "nyc": {"webcams.nyctmc.org"},
             "ca": {"cwwp2.dot.ca.gov"}, "hk": {"tdcctv.data.one.gov.hk"}, "sg": {"images.data.gov.sg"}, "windy": set()}
CAM_URLS = {}            # camera/view id -> snapshot URL (server side only)
CAM_VIDEO = {"ca": ("https://wzmedia.dot.ca.gov/", ".m3u8"), "tfl": ("https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/", ".mp4")}


def cam_video(src, url):
    """A stream/clip URL is passed on only if it is on that operator's own video host (the page's CSP allows only these)."""
    pre, ext = CAM_VIDEO.get(src, (None, None))
    return url if pre and isinstance(url, str) and url.startswith(pre) and urllib.parse.urlsplit(url).path.endswith(ext) and ".." not in url else None
CAM_LOCK = threading.Lock()
CAM_IMG = {}             # id -> (fetched_at, bytes, content type), small LRU
SG = {"at": 0, "urls": {}}


def _cam(out, urls, src, cid, name, lat, lon, area, url, views=None, extra=None):
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
        return
    views = views or [(f"{src}:{cid}", url)]
    for vid, vurl in views:
        urls[vid] = vurl
    out.append({"i": f"{src}:{cid}", "s": src, "n": html.unescape(str(name or cid)).strip()[:90], "la": round(lat, 5), "lo": round(lon, 5),
                "a": str(area or "")[:60], "v": [v for v, _ in views], **(extra or {})})


def cam_fi(out, urls):
    for f in dt_get("https://tie.digitraffic.fi/api/weathercam/v1/stations")["features"]:
        p = f["properties"]; lon, lat = f["geometry"]["coordinates"][:2]
        views = [(f"fi:{x['id']}", f"https://weathercam.digitraffic.fi/{x['id']}.jpg") for x in p.get("presets") or [] if x.get("inCollection")]
        if views and p.get("collectionStatus") == "GATHERING":
            nm = re.sub(r"^(vt|kt|st|mt)\d+_", "", p.get("name") or p["id"]).replace("_", " ")
            _cam(out, urls, "fi", p["id"], nm, lat, lon, "Finland road weather", None, views)


def cam_tfl(out, urls):
    for c in json.loads(get("https://api.tfl.gov.uk/Place/Type/JamCam", 40)):
        props = {x["key"]: x["value"] for x in c.get("additionalProperties", [])}
        if props.get("available") == "true" and props.get("imageUrl"):
            mp4 = cam_video("tfl", props.get("videoUrl"))
            _cam(out, urls, "tfl", c["id"].split("_")[-1], c.get("commonName"), c.get("lat"), c.get("lon"), "London", props["imageUrl"], extra={"d": props.get("view", ""), **({"m": mp4} if mp4 else {})})


def cam_nyc(out, urls):
    for c in json.loads(get("https://webcams.nyctmc.org/api/cameras", 40)):
        if str(c.get("isOnline")).lower() == "true" and c.get("imageUrl"):
            _cam(out, urls, "nyc", c["id"], c.get("name"), c.get("latitude"), c.get("longitude"), f"New York · {c.get('area', '')}", c["imageUrl"])


def cam_ca(out, urls):
    def one(d):
        rows = []
        try:
            for r in json.loads(get(f"https://cwwp2.dot.ca.gov/data/d{d}/cctv/cctvStatusD{d:02d}.json", 60))["data"]:
                c = r["cctv"]; loc = c["location"]; img = (c.get("imageData") or {}).get("static", {}).get("currentImageURL")
                if c.get("inService") == "true" and img:
                    hls = cam_video("ca", (c.get("imageData") or {}).get("streamingVideoURL"))
                    rows.append((f"{d}-{c['index']}", loc.get("locationName"), loc.get("latitude"), loc.get("longitude"), f"California · {loc.get('nearbyPlace') or loc.get('county', '')}", img, loc.get("direction", ""), hls))
        except Exception as e:
            print(f"[cameras] caltrans d{d}: {e}")
        return rows
    with ThreadPoolExecutor(6) as ex:
        for rows in ex.map(one, range(1, 13)):
            for cid, nm, la, lo, area, img, dr, hls in rows:
                _cam(out, urls, "ca", cid, re.sub(r"^\w+\d*\s*--\s*", "", nm or cid), la, lo, area, img, extra={"d": dr, **({"h": hls} if hls else {})})


def cam_hk(out, urls):
    root = parse_xml(get("https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.xml", 40))
    for im in root.iter("image"):
        g = {c.tag: (c.text or "").strip() for c in im}
        if g.get("url"):
            _cam(out, urls, "hk", g.get("key"), re.sub(r"\s*\[\w+\]$", "", g.get("description", "")), g.get("latitude"), g.get("longitude"), f"Hong Kong · {g.get('district', '')}", g["url"])


def sg_list():
    if time.time() - SG["at"] > 60:
        d = json.loads(get("https://api.data.gov.sg/v1/transport/traffic-images", 25))
        SG["urls"] = {str(c["camera_id"]): (c["image"], c["location"]) for c in d["items"][0]["cameras"]}
        SG["at"] = time.time()
    return SG["urls"]


def cam_sg(out, urls):
    for cid, (img, loc) in sg_list().items():
        _cam(out, urls, "sg", cid, f"Expressway camera {cid}", loc.get("latitude"), loc.get("longitude"), "Singapore", img)


# ---------------------------------------------------------------- Windy webcams (optional: needs a free API key)
# The key is read from the WINDY_API_KEY environment variable or a windy.key file next to this script (both kept
# out of git). It is only ever sent to api.windy.com, never to the page.
WINDY_API = "https://api.windy.com/webcams/api/v3/webcams"
WINDY_AREAS = [("regions", "US.FL", 500)] + [("countries", c, 150) for c in
               ("UA", "PL", "RO", "MD", "IL", "CY", "JO", "LB", "TR", "AE", "QA", "BH", "SA", "EG", "TW")]
WINDY_IMG = {}           # webcam id -> (time, fresh image URL); Windy image links expire after 10 minutes on the free tier


def windy_key():
    k = os.environ.get("WINDY_API_KEY", "").strip()
    if not k:
        try:
            with open(os.path.join(ROOT, "windy.key"), encoding="utf-8") as f:
                k = f.read().strip()
        except OSError:
            return None
    return k if re.fullmatch(r"[A-Za-z0-9_\-]{16,128}", k or "") else None


def windy_get(query):
    key = windy_key()
    if not key:
        raise RuntimeError("no Windy key")
    req = urllib.request.Request(f"{WINDY_API}{query}", headers={"User-Agent": UA, "Accept": "application/json", "x-windy-api-key": key})
    with OPENER.open(req, timeout=30) as r:
        raw = r.read(MAX_DOWNLOAD + 1)
    if len(raw) > MAX_DOWNLOAD:
        raise ValueError("upstream response too large")
    return json.loads(raw)


WINDY_IMG_HOSTS = {"imgproxy.windy.com", "images-webcams.windy.com"}


def windy_ok_image(url):
    return isinstance(url, str) and url.startswith("https://") and urllib.parse.urlsplit(url).hostname in WINDY_IMG_HOSTS


def cam_windy(out, urls):
    if not windy_key():
        return
    seen = set()
    for kind, code, cap in WINDY_AREAS:
        for offset in range(0, cap, 50):
            d = windy_get(f"?{kind}={code}&limit=50&offset={offset}&include=location,images&lang=en&sortKey=popularity&sortDirection=desc")
            rows = d.get("webcams") or []
            for w in rows:
                wid, loc = str(w.get("webcamId")), w.get("location") or {}
                if wid in seen or w.get("status") not in (None, "active"):
                    continue
                seen.add(wid)
                img = ((w.get("images") or {}).get("current") or {}).get("preview")
                if img and windy_ok_image(img):
                    WINDY_IMG[wid] = (time.time(), img)
                place = ", ".join(x for x in (loc.get("city"), loc.get("region"), loc.get("country")) if x)
                _cam(out, urls, "windy", wid, w.get("title"), loc.get("latitude"), loc.get("longitude"), place, None, views=[(f"windy:{wid}", "")])
            if len(rows) < 50:
                break


def windy_image_url(wid):
    hit = WINDY_IMG.get(wid)
    if hit and time.time() - hit[0] < 480:
        return hit[1]
    if not re.fullmatch(r"\d{1,12}", wid):
        return None
    d = windy_get(f"?webcamIds={wid}&include=images")
    w = (d.get("webcams") or [None])[0] or {}
    img = ((w.get("images") or {}).get("current") or {}).get("preview")
    if img and windy_ok_image(img):
        WINDY_IMG[wid] = (time.time(), img)
        return img
    return None


def cameras():
    out, urls, counts = [], {}, {}
    for name, fn in (("fi", cam_fi), ("tfl", cam_tfl), ("nyc", cam_nyc), ("ca", cam_ca), ("hk", cam_hk), ("sg", cam_sg), ("windy", cam_windy)):
        n0 = len(out)
        try:
            fn(out, urls)
        except Exception as e:
            print(f"[cameras] {name}: {e}")
        counts[name] = len(out) - n0
    if not out:
        raise RuntimeError("no camera sources available")
    seen = set(); out = [c for c in out if not (c["i"] in seen or seen.add(c["i"]))]
    with CAM_LOCK:
        CAM_URLS.clear(); CAM_URLS.update(urls)
    return {"cams": out, "counts": counts, "at": time.time()}


def cam_image(cid):
    """Snapshot bytes for a known camera id. Unknown ids, foreign hosts and non-images are refused."""
    cid = str(cid or "")[:80]
    src = cid.split(":", 1)[0]
    if src not in CAM_HOSTS:
        return None
    hit = CAM_IMG.get(cid)
    if hit and time.time() - hit[0] < 30:
        return hit
    if not CAM_URLS:
        CACHE.fetch("cameras", 21600, cameras)
    if src == "windy":
        url = windy_image_url(cid.split(":", 1)[1])
        if not url or not windy_ok_image(url) or not public_https(url):
            return None
    else:
        url = sg_list().get(cid.split(":", 1)[1], (None,))[0] if src == "sg" else CAM_URLS.get(cid)
        if not url or urllib.parse.urlsplit(url).hostname not in CAM_HOSTS[src] or not public_https(url):
            return None
    raw = get(url, 20, 4 * 1024 * 1024)
    ctype = "image/jpeg" if raw[:3] == b"\xff\xd8\xff" else "image/png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else None
    if not ctype:
        return None
    hit = (time.time(), raw, ctype)
    CAM_IMG[cid] = hit
    while len(CAM_IMG) > 300:
        CAM_IMG.pop(next(iter(CAM_IMG)))
    return hit


# ---------------------------------------------------------------- fire detections (NASA FIRMS, VIIRS, last 24 h)
FIRMS = ["https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv",
         "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv"]


def fires():
    """Heat detections from the VIIRS sensors, merged into ~5 km cells: [lat, lon, count, max FRP (MW), latest unix time, night share]."""
    cells, ok = {}, 0
    for url in FIRMS:
        try:
            raw = get(url, 60).decode("utf-8", "replace")
        except Exception as e:
            print(f"[fires] {url.rsplit('/', 1)[-1]}: {e}")
            continue
        ok += 1
        for r in csv.DictReader(io.StringIO(raw)):
            try:
                if r.get("confidence", "").lower() in ("l", "low"):
                    continue
                lat, lon, frp = float(r["latitude"]), float(r["longitude"]), float(r.get("frp") or 0)
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    continue
                hhmm = (r.get("acq_time") or "0").zfill(4)
                t = datetime.strptime(f"{r['acq_date']} {hhmm}", "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc).timestamp()
            except (ValueError, KeyError):
                continue
            k = (round(lat / .05), round(lon / .05))
            c = cells.get(k)
            if c is None:
                cells[k] = c = [0.0, 0.0, 0, 0.0, 0.0, 0]
            c[0] += lat; c[1] += lon; c[2] += 1; c[3] = max(c[3], frp); c[4] = max(c[4], t); c[5] += r.get("daynight") == "N"
    if not ok:
        raise RuntimeError("FIRMS unavailable")
    out = [[round(c[0] / c[2], 4), round(c[1] / c[2], 4), c[2], round(c[3], 1), int(c[4]), round(c[5] / c[2], 2)] for c in cells.values()]
    return {"cells": out, "src": "NASA FIRMS (VIIRS NOAA-20 / NOAA-21, near real time)", "at": time.time()}


def outages():
    now = int(time.time())
    d = get_json(f"https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from={now - 86400}&until={now}&entityType=country&limit=2000")
    by = {}
    for a in d.get("data", []):
        if a.get("level") == "normal":
            continue
        e = a["entity"]
        k = by.setdefault(e["code"], {"iso2": e["code"], "name": e["name"], "alerts": 0, "critical": 0, "last": 0, "sources": set()})
        k["alerts"] += 1
        k["critical"] += a.get("level") == "critical"
        k["last"] = max(k["last"], a.get("time", 0))
        k["sources"].add(a.get("datasource"))
    out = [{**v, "sources": sorted(s for s in v["sources"] if s)} for v in by.values()]
    out.sort(key=lambda x: -x["critical"])
    return {"countries": out, "src": "IODA, Georgia Tech"}


# ---------------------------------------------------------------- news
# (outlet, country, region, category, language, url)
FEEDS = [
    # specialist / global desks
    ("Defense News", "US", "Specialist", "military", "en", "https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml"),
    ("War on the Rocks", "US", "Specialist", "military", "en", "https://warontherocks.com/feed/"),
    ("CNBC World", "US", "Specialist", "economy", "en", "https://www.cnbc.com/id/100727362/device/rss/rss.html"),
    ("OilPrice", "US", "Specialist", "economy", "en", "https://oilprice.com/rss/main"),
    # Africa
    ("AllAfrica", "Pan-African", "Africa", "geopolitics", "en", "https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf"),
    ("Africanews", "Pan-African", "Africa", "geopolitics", "en", "https://www.africanews.com/feed/rss"),
    ("Premium Times", "Nigeria", "Africa", "geopolitics", "en", "https://www.premiumtimesng.com/feed"),
    ("Daily Maverick", "South Africa", "Africa", "geopolitics", "en", "https://www.dailymaverick.co.za/dmrss/"),
    # Asia
    ("South China Morning Post", "Hong Kong", "Asia", "geopolitics", "en", "https://www.scmp.com/rss/91/feed"),
    ("The Hindu", "India", "Asia", "geopolitics", "en", "https://www.thehindu.com/news/international/feeder/default.rss"),
    ("Japan Times", "Japan", "Asia", "geopolitics", "en", "https://www.japantimes.co.jp/feed/"),
    ("Straits Times", "Singapore", "Asia", "geopolitics", "en", "https://www.straitstimes.com/news/asia/rss.xml"),
    ("Dawn", "Pakistan", "Asia", "geopolitics", "en", "https://www.dawn.com/feeds/home"),
    ("Nikkei Asia", "Japan", "Asia", "economy", "en", "https://asia.nikkei.com/rss/feed/nar"),
    ("Korea Herald", "South Korea", "Asia", "geopolitics", "en", "https://www.koreaherald.com/rss/newsAll"),
    # Europe
    ("BBC World", "UK", "Europe", "geopolitics", "en", "https://feeds.bbci.co.uk/news/world/rss.xml"),
    ("The Guardian", "UK", "Europe", "geopolitics", "en", "https://www.theguardian.com/world/rss"),
    ("DW", "Germany", "Europe", "geopolitics", "en", "https://rss.dw.com/rdf/rss-en-all"),
    ("France 24", "France", "Europe", "geopolitics", "en", "https://www.france24.com/en/rss"),
    ("Euronews", "EU", "Europe", "geopolitics", "en", "https://www.euronews.com/rss?level=theme&name=news"),
    ("Kyiv Independent", "Ukraine", "Europe", "military", "en", "https://kyivindependent.com/news-archive/rss/"),
    ("Politico Europe", "EU", "Europe", "geopolitics", "en", "https://www.politico.eu/feed/"),
    # Middle East
    ("Al Jazeera", "Qatar", "Middle East", "geopolitics", "en", "https://www.aljazeera.com/xml/rss/all.xml"),
    ("Times of Israel", "Israel", "Middle East", "geopolitics", "en", "https://www.timesofisrael.com/feed/"),
    ("Arab News", "Saudi Arabia", "Middle East", "geopolitics", "en", "https://www.arabnews.com/rss.xml"),
    ("Al-Monitor", "Regional", "Middle East", "geopolitics", "en", "https://www.al-monitor.com/rss"),
    ("The National", "UAE", "Middle East", "geopolitics", "en", "https://www.thenationalnews.com/arc/outboundfeeds/rss/?outputType=xml"),
    ("Iran International", "Iran (exile)", "Middle East", "geopolitics", "en", "https://www.iranintl.com/en/feed"),
    # North America
    ("New York Times", "US", "North America", "geopolitics", "en", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml"),
    ("Washington Post", "US", "North America", "geopolitics", "en", "https://feeds.washingtonpost.com/rss/world"),
    ("NPR", "US", "North America", "geopolitics", "en", "https://feeds.npr.org/1004/rss.xml"),
    ("Fox News", "US", "North America", "geopolitics", "en", "https://moxie.foxnews.com/google-publisher/world.xml"),
    ("CBC", "Canada", "North America", "geopolitics", "en", "https://www.cbc.ca/webfeed/rss/rss-world"),
    # Latin America
    ("MercoPress", "Uruguay", "Latin America", "geopolitics", "en", "https://en.mercopress.com/rss"),
    ("Buenos Aires Times", "Argentina", "Latin America", "geopolitics", "en", "https://www.batimes.com.ar/feed"),
    ("Mexico News Daily", "Mexico", "Latin America", "geopolitics", "en", "https://mexiconewsdaily.com/feed/"),
    ("Rio Times", "Brazil", "Latin America", "economy", "en", "https://www.riotimesonline.com/feed/"),
    ("El País (English)", "Spain / Americas", "Latin America", "geopolitics", "en", "https://feeds.elpais.com/mrss-s/pages/ep/site/english.elpais.com/portada"),
    ("Infobae", "Argentina", "Latin America", "geopolitics", "es", "https://www.infobae.com/arc/outboundfeeds/rss/"),
    ("Folha de S.Paulo", "Brazil", "Latin America", "geopolitics", "pt", "https://feeds.folha.uol.com.br/mundo/rss091.xml"),
    # Oceania
    ("ABC Australia", "Australia", "Oceania", "geopolitics", "en", "https://www.abc.net.au/news/feed/51120/rss.xml"),
    ("Guardian Australia", "Australia", "Oceania", "geopolitics", "en", "https://www.theguardian.com/australia-news/rss"),
    ("SBS News", "Australia", "Oceania", "geopolitics", "en", "https://www.sbs.com.au/news/topic/latest/feed"),
    ("RNZ Pacific", "New Zealand", "Oceania", "geopolitics", "en", "https://www.rnz.co.nz/rss/pacific.xml"),
    ("NZ Herald", "New Zealand", "Oceania", "geopolitics", "en", "https://www.nzherald.co.nz/arc/outboundfeeds/rss/section/world/?outputType=xml"),
]
KW = {
    "military": r"\b(army|navy|air force|missile|drone|strike|troops|military|defen[cs]e|warship|fighter jet|artillery|nato|pentagon|nuclear|airstrike|shelling|offensive)\b",
    "economy": r"\b(oil|gas|tariff|sanction|inflation|market|stocks?|trade|economy|bank|currency|opec|supply chain|shipping|gdp|debt|export)\b",
}


def strip(s):
    return html.unescape(re.sub(r"<[^<>]*>", " ", (s or "")[:20_000])).strip()


def local(tag):
    return tag.rsplit("}", 1)[-1]


def child(el, *names):
    """First child text matching a local name; handles RSS 2.0, RSS 1.0/RDF and Atom."""
    for c in el:
        if local(c.tag) in names:
            if local(c.tag) == "link" and c.get("href"):
                return c.get("href")
            return c.text or ""
    return ""


def when(s):
    if not s:
        return 0
    try:
        return parsedate_to_datetime(s).timestamp()
    except Exception:
        pass
    try:
        return datetime.fromisoformat(s.strip().replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0


def one_feed(name, country, region, cat, lang, url):
    root = parse_xml(get(url))
    items = []
    for it in root.iter():
        if local(it.tag) not in ("item", "entry"):
            continue
        title = strip(child(it, "title"))[:300]
        if not title:
            continue
        desc = strip(child(it, "description", "summary"))[:220]
        text = f"{title} {desc}".lower()
        tags = {cat} | {k for k, rx in KW.items() if re.search(rx, text)}
        items.append({"src": name, "country": country, "region": region, "lang": lang,
                      "title": title, "link": child(it, "link").strip()[:2000], "desc": desc,
                      "ts": min(time.time(), when(child(it, "pubDate", "date", "published", "updated"))),
                      "tags": sorted(tags)})
    items.sort(key=lambda x: -x["ts"])
    return items[:25]


def news():
    items, outlets = [], []
    with ThreadPoolExecutor(16) as ex:
        futs = [ex.submit(one_feed, *f) for f in FEEDS]
    for f, fut in zip(FEEDS, futs):
        try:
            got = fut.result()
        except Exception as e:
            print(f"[news {f[0]}] {e}")
            got = []
        items += got
        outlets.append({"name": f[0], "country": f[1], "region": f[2], "lang": f[4], "count": len(got),
                        "latest": max((i["ts"] for i in got), default=0)})
    items.sort(key=lambda x: -x["ts"])
    return {"items": items, "outlets": outlets}


# ---------------------------------------------------------------- live TV
# Free live streams published by the broadcasters themselves (HLS, CORS-enabled),
# found via the iptv-org index and limited to the broadcasters' own servers.
LIVE_TV = [
    # (region, channel, country, stream url, website)
    ("North America", "CBS News 24/7", "US", "https://cbsn-us.cbsnstream.cbsnews.com/out/v1/55a8648e8f134e82a470f83d562deeca/master.m3u8", "https://www.cbsnews.com/live/"),
    ("North America", "ABC News Live", "US", "https://abcnews-streams.akamaized.net/hls/live/2023560/abcnewshudson1/master.m3u8", "https://abcnews.go.com/Live"),
    ("North America", "Bloomberg TV US", "US", "https://www.bloomberg.com/media-manifest/streams/us.m3u8", "https://www.bloomberg.com/live/us"),
    ("North America", "LiveNOW from FOX", "US", "https://amg00488-foxdigital-livenowbyfox-lgus-y0a81.amagi.tv/playlist/amg00488-foxdigital-livenowbyfox-lgus/playlist.m3u8", "https://www.livenowfox.com/live"),
    ("North America", "Fox News Radio", "US", "https://radiovid.foxnews.com/hls/live/661547/RADIOVID/index.m3u8", "https://radio.foxnews.com/"),
    ("Europe", "DW News", "Germany", "https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/master.m3u8", "https://www.dw.com/en/live-tv/channel-english"),
    ("Europe", "France 24 English", "France", "https://live.france24.com/hls/live/2037218/F24_EN_HI_HLS/master_2300.m3u8", "https://www.france24.com/en/live"),
    ("Europe", "Euronews English", "EU", "https://cdn-euronews.akamaized.net/live/eds/euronews-en/25002/index.m3u8", "https://www.euronews.com/live"),
    ("Europe", "Bloomberg TV Europe", "UK", "https://www.bloomberg.com/media-manifest/streams/eu.m3u8", "https://www.bloomberg.com/live/europe"),
    ("Europe", "TRT World", "Turkey", "https://tv-trtworld.medya.trt.com.tr/master.m3u8", "https://www.trtworld.com/live"),
]


def check_stream(row):
    region, name, country, url, site = row
    ok = False
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with OPENER.open(req, timeout=12) as r:
            ok = b"#EXTM3U" in r.read(512)
    except Exception as e:
        print(f"[live {name}] {e}")
    return {"region": region, "name": name, "country": country, "url": url, "site": site, "up": ok}


def live_tv():
    with ThreadPoolExecutor(10) as ex:
        return {"channels": list(ex.map(check_stream, LIVE_TV)), "checked": time.time()}


# ---------------------------------------------------------------- Ukraine front (DeepStateMap)
# DeepStateMap (Ukrainian OSINT project) publishes a dated history of front-line
# maps. We compare the latest map with one from N days earlier to find ground
# Russia captured and ground Ukraine regained.
DS = "https://deepstatemap.live/api/history/"
DS_SNAP = {}                      # snapshot id -> parsed layers (immutable, safe to keep)
ROW = 0.005                       # raster row height in degrees latitude (~550 m)
RU_HELD = ("geoJSON.status.occupied", "geoJSON.territories.crimea", "geoJSON.territories.ordlo", "Tuzla")


def ds_history():
    h = json.loads(get(DS + "public", 40))
    for e in h:
        e["t"] = datetime.fromisoformat(e["createdAt"].replace("Z", "+00:00")).timestamp()
    return sorted(h, key=lambda e: e["t"])


def in_theatre(ring):
    return bool(ring) and all(20 <= p[0] <= 42.5 and 43 <= p[1] <= 54.5 for p in ring)


def ds_snapshot(sid):
    if sid in DS_SNAP:
        return DS_SNAP[sid]
    d = json.loads(get(f"{DS}{int(sid)}/geojson", 60))
    held, grey, attacks = [], [], []
    for f in d.get("features", []):
        g, name = f.get("geometry") or {}, (f.get("properties") or {}).get("name", "")
        t = g.get("type")
        if t == "Point" and "Direction of attack" in name:
            x, y = g["coordinates"][:2]
            if 21 <= x <= 41.5 and 43.5 <= y <= 53.5:
                attacks.append([round(x, 4), round(y, 4)])
            continue
        if t not in ("Polygon", "MultiPolygon"):
            continue
        polys = [g["coordinates"]] if t == "Polygon" else g["coordinates"]
        polys = [[[[round(p[0], 5), round(p[1], 5)] for p in ring] for ring in poly] for poly in polys if poly and all(in_theatre(ring) for ring in poly)]
        if not polys:
            continue
        if any(k in name for k in RU_HELD):
            held += polys
        elif "geoJSON.status.unknown" in name:
            grey += polys
    snap = {"held": held, "grey": grey, "attacks": attacks, "spans": raster(held), "grey_spans": raster(grey)}
    if len(DS_SNAP) > 8:
        DS_SNAP.pop(next(iter(DS_SNAP)))
    DS_SNAP[sid] = snap
    return snap


def raster(polys):
    """Scanline-rasterise polygons into rows of [x0, x1] spans (union of all polygons)."""
    rows = {}
    for poly in polys:
        xs = {}
        for ring in poly:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                if y1 == y2:
                    continue
                lo, hi = min(y1, y2), max(y1, y2)
                for r in range(math.ceil(lo / ROW - .5), math.ceil(hi / ROW - .5)):
                    yc = (r + .5) * ROW
                    xs.setdefault(r, []).append(x1 + (yc - y1) * (x2 - x1) / (y2 - y1))
        for r, v in xs.items():
            v.sort()
            rows.setdefault(r, []).extend(zip(v[0::2], v[1::2]))
    return {r: merge(s) for r, s in rows.items()}


def merge(spans):
    out = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def subtract(a, b):
    """Interval difference a - b (both sorted, merged)."""
    out, j = [], 0
    for x0, x1 in a:
        cur = x0
        for y0, y1 in b:
            if y1 <= cur or y0 >= x1:
                continue
            if y0 > cur:
                out.append([cur, y0])
            cur = max(cur, y1)
            if cur >= x1:
                break
        if cur < x1:
            out.append([cur, x1])
    return out


def km2(r, x0, x1):
    return (x1 - x0) * 111.32 * math.cos(math.radians((r + .5) * ROW)) * ROW * 110.57


def changes(new, old, min_km2=0.4, min_width_km=0.3):
    """Areas in `new` but not `old`, grouped into connected patches, slivers dropped."""
    spans = []
    for r, s in new.items():
        for x0, x1 in subtract(s, old.get(r, [])):
            if x1 - x0 > 1e-4:
                spans.append((r, x0, x1))
    spans.sort()
    parent = list(range(len(spans)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    by_row = {}
    for i, (r, x0, x1) in enumerate(spans):
        by_row.setdefault(r, []).append(i)
    for i, (r, x0, x1) in enumerate(spans):
        for j in by_row.get(r - 1, []):
            _, a, b = spans[j]
            if a <= x1 and b >= x0:
                parent[find(i)] = find(j)
    groups = {}
    for i in range(len(spans)):
        groups.setdefault(find(i), []).append(spans[i])
    out = []
    for g in groups.values():
        area = sum(km2(*s) for s in g)
        rows = len({s[0] for s in g})
        if area < min_km2 or area / (rows * ROW * 110.57) < min_width_km:   # drop redraw slivers
            continue
        lon = sum((s[1] + s[2]) / 2 * km2(*s) for s in g) / area
        lat = sum((s[0] + .5) * ROW * km2(*s) for s in g) / area
        rects = [[[[s[1], s[0] * ROW], [s[2], s[0] * ROW], [s[2], (s[0] + 1) * ROW], [s[1], (s[0] + 1) * ROW], [s[1], s[0] * ROW]]] for s in g]
        out.append({"km2": round(area, 2), "lon": round(lon, 4), "lat": round(lat, 4), "rects": rects})
    return sorted(out, key=lambda c: -c["km2"])


def ds_updates(hist, since):
    out = []
    for e in hist:
        if e["t"] < since:
            continue
        txt = e.get("descriptionEn") or ""
        m = re.search(r"#\d+(?:\.\d+)?/(-?\d+\.\d+)/(-?\d+\.\d+)", txt)
        clean = re.sub(r"\s+([.,;:])", r"\1", re.sub(r"\s+", " ", strip(txt))).strip()
        out.append({"t": e["t"], "text": clean[:300], "lat": float(m.group(1)) if m else None, "lon": float(m.group(2)) if m else None})
    return out[::-1]


def front(days):
    hist = CACHE.fetch("ds-hist", 1800, ds_history)
    if isinstance(hist, dict):
        raise ValueError("DeepStateMap history unavailable")
    latest = hist[-1]
    target = latest["t"] - days * 86400
    older = max((e for e in hist if e["t"] <= target), key=lambda e: e["t"], default=hist[0])
    new, old = ds_snapshot(latest["id"]), ds_snapshot(older["id"])
    gained, lost = changes(new["spans"], old["spans"]), changes(old["spans"], new["spans"])
    for c in lost:      # ground that left Russian control: now Ukrainian, or now contested grey zone?
        tot = grey = 0.0
        for rect in c["rects"]:
            (x0, y0), (x1, _) = rect[0][0], rect[0][1]
            r = round(y0 / ROW)
            tot += km2(r, x0, x1)
            for a, b in new["grey_spans"].get(r, []):
                grey += km2(r, max(a, x0), min(b, x1)) if min(b, x1) > max(a, x0) else 0
        c["contested"] = round(grey / tot, 2) if tot else 0
    for c in gained + lost:                     # name a patch after the nearest DeepState update
        c["place"] = ""
    ups = ds_updates(hist, older["t"])
    for c in gained + lost:
        near = [u for u in ups if u["lat"] is not None and abs(u["lat"] - c["lat"]) < .15 and abs(u["lon"] - c["lon"]) < .22]
        if near:
            m = re.search(r"(?:in|near|of|liberated|cleared an area near)\s+([A-Z][\w'’\-]+(?:\s[A-Z][\w'’\-]+)?)", near[0]["text"])
            c["place"] = m.group(1) if m else ""
    held_km2 = sum(km2(r, a, b) for r, s in new["spans"].items() for a, b in s)
    return {"src": "DeepStateMap (deepstatemap.live)", "days": days,
            "latest": {"id": latest["id"], "t": latest["t"]}, "compare": {"id": older["id"], "t": older["t"]},
            "held": {"type": "MultiPolygon", "coordinates": new["held"]},
            "grey": {"type": "MultiPolygon", "coordinates": new["grey"]},
            "attacks": new["attacks"], "gained": gained, "lost": lost,
            "totals": {"held_km2": round(held_km2), "gained_km2": round(sum(c["km2"] for c in gained), 1),
                       "lost_km2": round(sum(c["km2"] for c in lost), 1)},
            "updates": ups[:40]}


def days_param(q):
    try:
        return 30 if int(q.get("days", ["7"])[0]) >= 30 else 7
    except (ValueError, TypeError):
        return 7


# ---------------------------------------------------------------- missile and drone attacks
STRIKE_ISO = {"UKR", "RUS", "ISR", "PSE", "LBN", "SYR", "IRN", "YEM", "IRQ", "SAU", "ARE", "QAT", "BHR", "KWT", "JOR"}


def strikes():
    """Air, missile and drone strikes reported in the news (CAMEO 195x), last 24 h, by place."""
    with EV_LOCK:
        rows = [(s, e) for s, evs in EVENTS.items() for e in evs if e[9].startswith("195") and e[10] != 1]
    out = {}
    for stamp, (_, lat, lon, fips, place, ment, url, *_rest) in rows:
        iso = WORLD["fips"].get(fips, "")
        if iso not in STRIKE_ISO:
            continue
        p = out.setdefault((round(lat, 1), round(lon, 1)), {"lat": lat, "lon": lon, "place": place, "iso": iso, "country": WORLD["names"].get(iso, ""), "urls": {}, "times": set()})
        if place.startswith("Gaza"):          # GDELT files Gaza under Israel
            p.update(place="Gaza", iso="PSE", country="Gaza Strip")
        p["urls"][url] = p["urls"].get(url, 0) + ment
        p["times"].add(int(datetime.strptime(stamp, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).timestamp()))
    return sorted(({**p, "n": len(p["urls"]), "urls": sorted(p["urls"], key=p["urls"].get, reverse=True)[:4], "times": sorted(p["times"])} for p in out.values()), key=lambda p: -p["n"])


def attack_hours(q):
    try:
        return max(1, min(24 * attacks.KEEP_DAYS, int(q.get("hours", ["24"])[0])))
    except (ValueError, TypeError):
        return 24


def air_alerts():
    places = CACHE.fetch("il-places", 86400, lambda: attacks.il_places(get))
    known = places if "error" not in places else {}
    part = {"ua": CACHE.fetch("ua-alerts", 20, lambda: attacks.ua_alerts(get)), "il": CACHE.fetch("il-live", 10, lambda: attacks.il_live(get, known)),
            "ilHistory": CACHE.fetch("il-hist", 300, lambda: attacks.il_history(get, known))}
    return {k: v if isinstance(v, list) else None for k, v in part.items()}      # None = that feed is down


def raids():
    t, h = CACHE.fetch("raid-tally", 3600, lambda: attacks.tallies(get)), CACHE.fetch("raid-hist", 3600, lambda: attacks.alert_history(get))
    return {"nights": t if isinstance(t, list) else [], "history": h if "regions" in h else None}


def oblasts():
    with open(os.path.join(ROOT, "oblasts.geojson"), encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- http
ROUTES = {
    "/api/flights": lambda q: CACHE.fetch("flights", 30, flights),
    "/api/fleet": lambda q: CACHE.fetch("usni", 21600, usni),
    "/api/baltic": lambda q: CACHE.fetch("baltic", 60, baltic),
    "/api/markets": lambda q: CACHE.fetch("markets", 300, markets),
    "/api/fx": lambda q: CACHE.fetch("fx", 3600, fx),
    "/api/outages": lambda q: CACHE.fetch("outages", 600, outages),
    "/api/fires": lambda q: CACHE.fetch("fires", 1800, fires),
    "/api/cameras": lambda q: CACHE.fetch("cameras", 21600, cameras),
    "/api/news": lambda q: CACHE.fetch("news", 600, news),
    "/api/livetv": lambda q: CACHE.fetch("livetv", 600, live_tv),
    "/api/events": lambda q: events_payload(int(q.get("hours", ["24"])[0])),
    "/api/world": lambda q: WORLD["geo"],
}


# Only these files are ever served. Nothing else in the folder (source, config,
# README, directory listings) is reachable, whatever the URL looks like.
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/data.js": ("data.js", "text/javascript; charset=utf-8"),
    "/ui/style.css": ("ui/style.css", "text/css; charset=utf-8"),
    "/ui/core.js": ("ui/core.js", "text/javascript; charset=utf-8"),
    "/ui/ontology.js": ("ui/ontology.js", "text/javascript; charset=utf-8"),
    "/ui/map.js": ("ui/map.js", "text/javascript; charset=utf-8"),
    "/ui/graph.js": ("ui/graph.js", "text/javascript; charset=utf-8"),
    "/ui/mapx.js": ("ui/mapx.js", "text/javascript; charset=utf-8"),
    "/ui/app.js": ("ui/app.js", "text/javascript; charset=utf-8"),
    "/icon.png": ("icon.png", "image/png"),
    "/vendor/maplibre-gl.js": ("vendor/maplibre-gl.js", "text/javascript; charset=utf-8"),
    "/vendor/maplibre-gl.css": ("vendor/maplibre-gl.css", "text/css; charset=utf-8"),
    "/vendor/hls.min.js": ("vendor/hls.min.js", "text/javascript; charset=utf-8"),
    "/vendor/fonts.css": ("vendor/fonts.css", "text/css; charset=utf-8"),
    "/vendor/inter-latin.woff2": ("vendor/inter-latin.woff2", "font/woff2"),
    "/vendor/inter-latin-ext.woff2": ("vendor/inter-latin-ext.woff2", "font/woff2"),
    "/vendor/inter-tight-latin.woff2": ("vendor/inter-tight-latin.woff2", "font/woff2"),
    "/vendor/inter-tight-latin-ext.woff2": ("vendor/inter-tight-latin-ext.woff2", "font/woff2"),
}
# Hosts the browser may contact. Everything else is blocked by the page's CSP.
MAP = "https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com https://tiles-a.basemaps.cartocdn.com https://tiles-b.basemaps.cartocdn.com https://tiles-c.basemaps.cartocdn.com https://tiles-d.basemaps.cartocdn.com"
# satellite imagery (Esri World Imagery) and elevation for terrain (AWS Terrain Tiles, public dataset)
IMAGERY = "https://server.arcgisonline.com https://s3.amazonaws.com https://gibs.earthdata.nasa.gov"
# live webcam video: Caltrans HLS (fetched by hls.js) and TfL JamCam clips (played directly), nothing else
CAM_MEDIA = "https://wzmedia.dot.ca.gov https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/"
STREAMS = " ".join(sorted({"https://" + urllib.parse.urlparse(r[3]).hostname for r in LIVE_TV} | {
    "https://*.cbsnstream.cbsnews.com", "https://*.akamaized.net", "https://*.amagi.tv",
    "https://*.bloomberg.com", "https://*.france24.com", "https://*.medya.trt.com.tr"}))
CSP = "; ".join([
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    f"img-src 'self' data: blob: {MAP} {IMAGERY}",
    f"connect-src 'self' {MAP} {IMAGERY} https://wzmedia.dot.ca.gov",
    f"media-src 'self' blob: {CAM_MEDIA}",
    "worker-src 'self' blob:",
    "child-src blob:",
    "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
])
ALLOWED_HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}", f"[::1]:{PORT}"}


def hours_param(q):
    try:
        return max(1, min(24, int(q.get("hours", ["24"])[0])))
    except (ValueError, TypeError):
        return 24


ROUTES["/api/events"] = lambda q: events_payload(hours_param(q))
ROUTES["/api/attacks"] = lambda q: (lambda h: CACHE.fetch(f"attacks-{h}", 10, lambda: {**attacks.payload(h), "strikes": strikes()}))(attack_hours(q))
ROUTES["/api/airalerts"] = lambda q: air_alerts()
ROUTES["/api/raids"] = lambda q: raids()
ROUTES["/api/oblasts"] = lambda q: CACHE.fetch("oblasts", 86400, oblasts)
ROUTES["/api/front"] = lambda q: (lambda d: CACHE.fetch(f"front-{d}", 900, lambda: front(d)))(days_param(q))


class Handler(BaseHTTPRequestHandler):
    server_version = "StrategicMonitor"
    sys_version = ""
    timeout = 30                    # drop connections that stall

    def log_message(self, *a):
        pass

    def security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")

    def reply(self, code, body, ctype, extra=None):
        self.send_response(code)
        self.security_headers()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        # DNS-rebinding guard: only answer requests addressed to this machine.
        if (self.headers.get("Host") or "").lower() not in ALLOWED_HOSTS:
            return self.reply(421, b"Misdirected request", "text/plain")
        u = urllib.parse.urlsplit(self.path)
        # Browsers label requests made by other websites; they get nothing from the API.
        if u.path == "/api/camimg":
            if self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none"):
                return self.reply(403, b"Forbidden", "text/plain")
            try:
                hit = cam_image(urllib.parse.parse_qs(u.query, max_num_fields=4).get("id", [""])[0])
            except Exception as e:
                print(f"[camimg] {e}")
                hit = None
            if not hit:
                return self.reply(404, b"Not found", "text/plain")
            return self.reply(200, hit[1], hit[2])
        if u.path in ROUTES and self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none"):
            return self.reply(403, b"Forbidden", "text/plain")
        if u.path in ROUTES:
            try:
                data = ROUTES[u.path](urllib.parse.parse_qs(u.query, max_num_fields=10))
            except Exception as e:
                print(f"[{u.path}] {e}")
                data = {"error": "unavailable"}
            return self.reply(200, json.dumps(data, default=list).encode(), "application/json")
        if u.path in STATIC:
            name, ctype = STATIC[u.path]
            with open(os.path.join(ROOT, name), "rb") as f:
                body = f.read()
            extra = {"Content-Security-Policy": CSP} if name.endswith(".html") else None
            return self.reply(200, body, ctype, extra)
        self.reply(404, b"Not found", "text/plain")

    do_HEAD = do_GET


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"   # on Windows, reuse would let two programs share the port
    daemon_threads = True


def exit_with_parent():
    """Desktop app: stop as soon as the app that started us is gone (its pipe closes)."""
    while sys.stdin.buffer.read(1):
        pass
    os._exit(0)


if __name__ == "__main__":
    if os.environ.get("SM_EXIT_WITH_PARENT"):
        threading.Thread(target=exit_with_parent, daemon=True).start()
    load_world()
    httpd = LocalServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=gdelt_loop, daemon=True).start()
    threading.Thread(target=attacks.collect, args=(get,), daemon=True).start()
    print(f"Strategic Monitor running at http://localhost:{PORT} (local only)")
    httpd.serve_forever()
