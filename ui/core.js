// Strategic Monitor — core: utilities, object types, shared state, geo helpers, icons.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const safeUrl = u => { try { const x = new URL(String(u ?? ""), location.href); return /^https?:$/.test(x.protocol) ? esc(x.href) : "#"; } catch { return "#"; } };
const fmt = (n, d = 0) => n == null || isNaN(n) ? "—" : Number(n).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const pct = n => n == null ? "—" : (n > 0 ? "+" : "") + n.toFixed(2) + "%";
const nowS = () => Date.now() / 1000;
const hm = t => new Date(t * 1000).toISOString().slice(11, 16);
const dmy = t => new Date(t * 1000).toLocaleDateString("en-GB", {day: "2-digit", month: "short", timeZone: "UTC"}).toUpperCase();
const stamp = t => `${dmy(t)} ${hm(t)}Z`;
const ago = t => { const m = Math.round((nowS() - t) / 60); return m < 1 ? "now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };
const gdeltT = s => s ? Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)) / 1000 : null;
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- tiny event bus
const BUS = {h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, d) { (this.h[e] || []).forEach(f => { try { f(d); } catch (x) { console.error(e, x); } }); }};

// ---------------------------------------------------------------- object types (the ontology schema)
// key: [label, plural, color, glyph (short code shown in chips/graph), map icon]
const TYPES = {
  country:  ["Country",          "Countries",        "#7c8a9a", "CTY", null],
  aircraft: ["Aircraft",         "Aircraft",         "#4cc3ff", "AIR", "plane"],
  vessel:   ["Vessel",           "Vessels",          "#2ee6c5", "VSL", "ship"],
  facility: ["Military facility","Facilities",       "#e6edf3", "FAC", "star"],
  event:    ["Event",            "Events",           "#ff4d3d", "EVT", null],
  strike:   ["Strike report",    "Strike reports",   "#ff4d7a", "STK", "burst"],
  threat:   ["Air threat",       "Air threats",      "#ff9a1f", "THR", "uav"],
  alert:    ["Air-raid alert",   "Air-raid alerts",  "#ffc93d", "ALR", null],
  change:   ["Territory change", "Territory changes","#ff2d40", "TER", null],
  location: ["Strategic location","Locations",       "#ffd84a", "LOC", "choke"],
  zone:     ["Conflict zone",    "Conflict zones",   "#c08cff", "ZON", null],
  outage:   ["Internet outage",  "Outages",          "#f15bb5", "NET", null],
  fire:     ["Fire detection",   "Fire detections",  "#ff7b1a", "FIR", null],
  camera:   ["Webcam",           "Webcams",          "#7ee0ff", "CAM", "camera"],
  report:   ["Report",           "Reports",          "#9fb0c3", "RPT", null],
};
const TYPE_ORDER = ["aircraft", "vessel", "threat", "alert", "strike", "fire", "event", "change", "facility", "camera", "location", "zone", "outage", "country", "report"];

// relation key -> [forward label, reverse label]
const RELS = {
  located_in:  ["Located in", "Contains"],
  flag_state:  ["Flag state", "Flagged vessels"],
  registered:  ["Registered to", "Registered aircraft"],
  operated_by: ["Operated by", "Operates"],
  near:        ["Near", "Nearby"],
  acts_on:     ["Acts on", "Acted on by"],
  involves:    ["Involves", "Involved in"],
  mentions:    ["Mentions", "Mentioned in"],
  targets:     ["Targets", "Targeted by"],
  in_zone:     ["Within zone", "Zone contains"],
  sanctioned:  ["Sanctioned by", "Sanctions"],
};

const EVENT_CAT = {conflict: ["Armed clash", "#ff4d3d"], military: ["Military activity", "#4cc3ff"], protest: ["Protest / unrest", "#f2a516"], tension: ["Interstate tension", "#c08cff"]};
const THREATS = {drone: ["Attack drone", "#ffb020", "uav"], jet: ["Jet drone", "#ff7a1a", "uav"], cruise: ["Cruise missile", "#ff2d55", "missile"], ballistic: ["Ballistic missile", "#ff4dd2", "missile"],
  glide: ["Guided bomb", "#c792ff", "bomb"], aviation: ["Tactical aviation", "#ffd84a", "plane"], recon: ["Recon drone", "#7fd1ff", "uav"], other: ["Threat", "#ffffff", "uav"]};
const AIR = {tanker: ["Tanker", "#ffd84a"], isr: ["ISR / surveillance", "#f15bb5"], bomber: ["Bomber", "#ff4d3d"], fighter: ["Fighter", "#ff8a3d"], transport: ["Transport", "#4cc3ff"], heli: ["Helicopter", "#3ecf8e"], other: ["Other", "#c9d1d8"]};
const SHIP = {carrier: "Aircraft carrier", amphib: "Amphibious assault", destroyer: "Destroyer", cruiser: "Cruiser", command: "Command ship", littoral: "Littoral combat", submarine: "Submarine", support: "Support", other: "Warship", naval: "Warship", law: "Law enforcement", tanker: "Tanker"};

// alignment, a heuristic from state of registry / flag / operator (map symbol frames)
const AFF = {friend: ["NATO / partner", "#4aa8ff", "f-friend"], hostile: ["Russia · China · Iran · DPRK", "#ff5a4f", "f-hostile"], suspect: ["Suspect (flag watch)", "#ff9a3d", "f-hostile"],
  neutral: ["Other state", "#4fd18b", "f-neutral"], unknown: ["Unknown", "#ffd84a", "f-unknown"]};
const BLUE = new Set("USA GBR FRA DEU ITA ESP CAN POL NLD BEL NOR DNK SWE FIN EST LVA LTU ROU BGR GRC TUR PRT CZE SVK HUN HRV SVN ALB MNE MKD ISL LUX AUS JPN KOR NZL UKR".split(" "));
const RED = new Set(["RUS", "BLR", "CHN", "IRN", "PRK"]);
const affOf = iso => !iso ? "unknown" : BLUE.has(iso) ? "friend" : RED.has(iso) ? "hostile" : "neutral";

function airClass(a) {
  const t = (a.t || "").toUpperCase();
  if (/^(K35|KC46|KC10|DC10|A332M|MRTT|KC39)/.test(t)) return "tanker";
  if (/^(R135|E3|E6|E7|E8|E2|P8|P3|RQ4|Q4|MQ9|Q9|U2|GLF5|EP3|C135|CL60)/.test(t)) return "isr";
  if (/^(B52|B1|B2|TU95|TU22|TU16|T160)/.test(t)) return "bomber";
  if (/^(F1|F2|F3|EUFI|RFAL|TOR|A10|HAWK|GRIF|JAS|M2000|SU2|SU3|MIG)/.test(t)) return "fighter";
  if (/^(C17|C5|C130|C30J|A400|C2|IL76|C295|CN35|C27|KC390|E390|B737|C40|C32|C37)/.test(t)) return "transport";
  if (a.cat === "A7" || /^(H60|H47|H64|UH|EC|AS|NH90|V22|MV22|H53)/.test(t)) return "heli";
  return "other";
}

// ICAO 24-bit address blocks -> ISO3 (state of registry)
const ICAO_BLOCKS = [[0xA00000, 0xAFFFFF, "USA"], [0x400000, 0x43FFFF, "GBR"], [0x380000, 0x3BFFFF, "FRA"], [0x3C0000, 0x3FFFFF, "DEU"], [0x300000, 0x33FFFF, "ITA"],
  [0x340000, 0x37FFFF, "ESP"], [0x100000, 0x1FFFFF, "RUS"], [0x780000, 0x7BFFFF, "CHN"], [0x840000, 0x87FFFF, "JPN"], [0xC00000, 0xC3FFFF, "CAN"], [0x7C0000, 0x7FFFFF, "AUS"],
  [0x738000, 0x73FFFF, "ISR"], [0x4B8000, 0x4BFFFF, "TUR"], [0x488000, 0x48FFFF, "POL"], [0x480000, 0x487FFF, "NLD"], [0x448000, 0x44FFFF, "BEL"], [0x4A8000, 0x4AFFFF, "SWE"],
  [0x478000, 0x47FFFF, "NOR"], [0x458000, 0x45FFFF, "DNK"], [0x460000, 0x467FFF, "FIN"], [0x468000, 0x46FFFF, "GRC"], [0x508000, 0x50FFFF, "UKR"], [0x710000, 0x717FFF, "SAU"],
  [0x896000, 0x896FFF, "ARE"], [0x800000, 0x83FFFF, "IND"], [0x718000, 0x71FFFF, "KOR"], [0x4B0000, 0x4B7FFF, "CHE"], [0x440000, 0x447FFF, "AUT"], [0x498000, 0x49FFFF, "CZE"],
  [0x4A0000, 0x4A7FFF, "ROU"], [0xE40000, 0xE7FFFF, "BRA"], [0x4CA000, 0x4CAFFF, "IRL"], [0x490000, 0x497FFF, "PRT"], [0x470000, 0x477FFF, "HUN"], [0x0C0000, 0x0C0FFF, "QAT"],
  [0x06A000, 0x06AFFF, "QAT"], [0x700000, 0x700FFF, "AFG"], [0x730000, 0x737FFF, "IRN"], [0x728000, 0x72FFFF, "IRQ"], [0x740000, 0x747FFF, "JOR"], [0x710000, 0x717FFF, "SAU"]];
const icaoState = hex => { const n = parseInt(hex, 16); if (isNaN(n)) return null; const b = ICAO_BLOCKS.find(([a, z]) => n >= a && n <= z); return b ? b[2] : null; };

// AIS Maritime Identification Digits -> [country, ISO3]
const MID = {273: ["Russia", "RUS"], 230: ["Finland", "FIN"], 265: ["Sweden", "SWE"], 266: ["Sweden", "SWE"], 211: ["Germany", "DEU"], 218: ["Germany", "DEU"], 219: ["Denmark", "DNK"], 220: ["Denmark", "DNK"],
  276: ["Estonia", "EST"], 275: ["Latvia", "LVA"], 277: ["Lithuania", "LTU"], 261: ["Poland", "POL"], 257: ["Norway", "NOR"], 258: ["Norway", "NOR"], 259: ["Norway", "NOR"], 244: ["Netherlands", "NLD"],
  245: ["Netherlands", "NLD"], 246: ["Netherlands", "NLD"], 232: ["UK", "GBR"], 233: ["UK", "GBR"], 235: ["UK", "GBR"], 636: ["Liberia", "LBR"], 538: ["Marshall Is.", "MHL"], 351: ["Panama", "PAN"],
  352: ["Panama", "PAN"], 353: ["Panama", "PAN"], 354: ["Panama", "PAN"], 355: ["Panama", "PAN"], 356: ["Panama", "PAN"], 357: ["Panama", "PAN"], 370: ["Panama", "PAN"], 371: ["Panama", "PAN"],
  372: ["Panama", "PAN"], 373: ["Panama", "PAN"], 215: ["Malta", "MLT"], 229: ["Malta", "MLT"], 248: ["Malta", "MLT"], 249: ["Malta", "MLT"], 256: ["Malta", "MLT"], 209: ["Cyprus", "CYP"],
  210: ["Cyprus", "CYP"], 212: ["Cyprus", "CYP"], 518: ["Cook Islands", null], 511: ["Palau", null], 626: ["Gabon", "GAB"], 616: ["Comoros", null], 613: ["Cameroon", "CMR"], 667: ["Sierra Leone", "SLE"],
  610: ["Benin", "BEN"], 668: ["São Tomé", null], 620: ["Comoros", null], 341: ["St Kitts", null], 312: ["Belize", "BLZ"], 572: ["Tuvalu", null], 576: ["Vanuatu", "VUT"], 577: ["Vanuatu", "VUT"],
  621: ["Djibouti", "DJI"], 242: ["Morocco", "MAR"], 240: ["Greece", "GRC"], 241: ["Greece", "GRC"], 237: ["Greece", "GRC"], 239: ["Greece", "GRC"], 477: ["Hong Kong", "CHN"],
  563: ["Singapore", null], 564: ["Singapore", null], 565: ["Singapore", null], 566: ["Singapore", null]};
const WATCH_FLAGS = new Set(["Russia", "Gabon", "Comoros", "Cameroon", "Sierra Leone", "Cook Islands", "Palau", "Benin", "São Tomé", "Djibouti", "Vanuatu", "Tuvalu", "St Kitts", "Belize"]);

// common names / demonyms -> ISO3, for linking free text (actors, operators, headlines)
const NAME_ALIASES = {"us": "USA", "u.s.": "USA", "usa": "USA", "united states": "USA", "american": "USA", "america": "USA", "pentagon": "USA", "washington": "USA",
  "uk": "GBR", "britain": "GBR", "british": "GBR", "united kingdom": "GBR", "russian": "RUS", "kremlin": "RUS", "moscow": "RUS", "ukrainian": "UKR", "kyiv": "UKR", "kiev": "UKR",
  "chinese": "CHN", "beijing": "CHN", "israeli": "ISR", "idf": "ISR", "palestinian": "PSE", "gaza": "PSE", "hamas": "PSE", "west bank": "PSE", "iranian": "IRN", "tehran": "IRN", "irgc": "IRN",
  "hezbollah": "LBN", "lebanese": "LBN", "syrian": "SYR", "damascus": "SYR", "houthi": "YEM", "houthis": "YEM", "yemeni": "YEM", "iraqi": "IRQ", "baghdad": "IRQ", "turkish": "TUR", "ankara": "TUR",
  "türkiye": "TUR", "french": "FRA", "paris": "FRA", "german": "DEU", "berlin": "DEU", "japanese": "JPN", "tokyo": "JPN", "korean": "KOR", "seoul": "KOR", "north korean": "PRK", "pyongyang": "PRK",
  "taiwanese": "TWN", "taipei": "TWN", "indian": "IND", "new delhi": "IND", "pakistani": "PAK", "islamabad": "PAK", "saudi": "SAU", "riyadh": "SAU", "emirati": "ARE", "uae": "ARE", "qatari": "QAT",
  "egyptian": "EGY", "cairo": "EGY", "sudanese": "SDN", "rsf": "SDN", "polish": "POL", "warsaw": "POL", "nato": null, "venezuelan": "VEN", "caracas": "VEN", "cuban": "CUB", "mexican": "MEX",
  "afghan": "AFG", "taliban": "AFG", "libyan": "LBY", "somali": "SOM", "al-shabaab": "SOM", "ethiopian": "ETH", "nigerian": "NGA", "malian": "MLI", "belarusian": "BLR", "minsk": "BLR",
  "georgian": "GEO", "armenian": "ARM", "azerbaijani": "AZE", "serbian": "SRB", "kosovo": "XKX", "philippine": "PHL", "filipino": "PHL", "manila": "PHL", "vietnamese": "VNM", "myanmar": "MMR",
  "junta": null, "finnish": "FIN", "swedish": "SWE", "norwegian": "NOR", "danish": "DNK", "dutch": "NLD", "italian": "ITA", "rome": "ITA", "spanish": "ESP", "madrid": "ESP", "greek": "GRC",
  "canadian": "CAN", "ottawa": "CAN", "australian": "AUS", "canberra": "AUS", "brazilian": "BRA", "argentine": "ARG", "colombian": "COL", "haitian": "HTI", "congolese": "COD", "m23": "COD"};

// public webcam operators: [name, ISO3, public page]
const CAM_SRC = {fi: ["Fintraffic road-weather cameras", "FIN", "https://www.digitraffic.fi/en/road-traffic/"], tfl: ["Transport for London JamCams", "GBR", "https://tfl.gov.uk/traffic/status/"],
  nyc: ["NYC DOT traffic cameras", "USA", "https://webcams.nyctmc.org/"], ca: ["Caltrans CCTV", "USA", "https://cwwp2.dot.ca.gov/"],
  hk: ["Hong Kong Transport Department", "CHN", "https://www.hkemobility.gov.hk/"], sg: ["Singapore LTA traffic cameras", null, "https://data.gov.sg/"],
  windy: ["Windy webcams", null, "https://www.windy.com/webcams"]};

// ---------------------------------------------------------------- facets (Objects panel filters; also filter the map)
const regName = iso => iso ? (GEO.byIso[iso]?.name || iso) : "Unknown";
const linkedCountry = (o, rel) => { const n = (S.adj.get(o.id) || []).find(x => x.rel === rel && x.dir > 0); return n ? S.O.get(n.other)?.title : "Unknown"; };
const FACETS = {
  aircraft: [["Role", o => AIR[o.kind]?.[0] || "Other"], ["Alignment", o => AFF[o.aff]?.[0]], ["Registry", o => linkedCountry(o, "registered")]],
  vessel: [["Category", o => SHIP[o.kind] || o.kind], ["Alignment", o => AFF[o.aff]?.[0]], ["Flag", o => linkedCountry(o, "flag_state")]],
  event: [["Category", o => EVENT_CAT[o.kind]?.[0]], ["Country", o => linkedCountry(o, "located_in")], ["Precision", o => o.coarse ? "Country only" : "Town / region"]],
  threat: [["Type", o => (THREATS[o.kind] || THREATS.other)[0]], ["Region", o => o.props[2][1]], ["Path basis", o => o.how]],
  facility: [["Function", o => o.kind], ["Alignment", o => AFF[o.aff]?.[0]]],
  strike: [["Country", o => linkedCountry(o, "located_in")]],
  change: [["Change", o => o.props[0][1]]],
  camera: [["Video", o => o.video], ["Operator", o => CAM_SRC[o.kind]?.[0]], ["Area", o => o.area.split(" · ").pop() || o.area]],
  fire: [["Country", o => linkedCountry(o, "located_in")], ["Time of day", o => o.night >= .5 ? "Night" : "Day"], ["Intensity", o => o.frp >= 50 ? "High (≥50 MW)" : o.frp >= 10 ? "Medium" : "Low"]],
  report: [["Outlet", o => o.props[0][1]], ["Desk", o => o.props[2][1]]],
};
function facetOk(o) {
  const f = S.facet; if (!f || f.type !== o.type) return true;
  const fn = (FACETS[o.type] || []).find(x => x[0] === f.label)?.[1];
  return !fn || String(fn(o)) === f.value;
}

// ---------------------------------------------------------------- shared state
const S = {
  data: {},             // raw feed payloads by key
  status: {},           // feed health
  O: new Map(),         // id -> object
  L: [],                // links
  adj: new Map(),       // id -> [{rel, dir, other, w}]
  byType: {},           // type -> [objects]
  visible: new Set(JSON.parse(localStorage.getItem("sm.visible") || "null") || ["aircraft", "vessel", "threat", "alert", "strike", "fire", "event", "change", "facility", "camera", "location", "outage"]),
  overlays: new Set(JSON.parse(localStorage.getItem("sm.overlays") || "null") || ["front", "links", "labels", "grid", "rings", "night", "relief", "mini", "alt3d"]),
  sel: null,            // selected object id
  hover: null,
  time: {mode: "live", t0: null, t1: null, T: null, playing: false, speed: 600, span: 24},
  view: "map",          // map | graph | table
  dock: "inspector",
  query: "",
  list: "aircraft",
  trails: {},
  pins: JSON.parse(localStorage.getItem("sm.pins") || "[]"),
  notes: JSON.parse(localStorage.getItem("sm.notes") || "{}"),
  aois: JSON.parse(localStorage.getItem("sm.aois") || "[]"),
  alerts: [],
  seen: new Set(),
  frontDays: 7,
};
// settings from older versions: switch on the newer map overlays once
if (!localStorage.getItem("sm.v6")) { S.visible.add("camera"); localStorage.setItem("sm.v6", "1"); }
if (!localStorage.getItem("sm.v5")) { S.visible.add("fire"); localStorage.setItem("sm.v5", "1"); }
if (!localStorage.getItem("sm.v4")) { S.overlays.add("alt3d"); localStorage.setItem("sm.v4", "1"); }
if (!localStorage.getItem("sm.v3")) { for (const k of ["rings", "night", "relief", "mini", "grid", "labels"]) S.overlays.add(k); S.overlays.delete("risk"); localStorage.setItem("sm.v3", "1"); localStorage.removeItem("sm.globe"); }
const persist = () => {
  localStorage.setItem("sm.visible", JSON.stringify([...S.visible]));
  localStorage.setItem("sm.overlays", JSON.stringify([...S.overlays]));
  localStorage.setItem("sm.pins", JSON.stringify(S.pins));
  localStorage.setItem("sm.notes", JSON.stringify(S.notes));
  localStorage.setItem("sm.aois", JSON.stringify(S.aois.map(({id, name, w, e, s, n, types}) => ({id, name, w, e, s, n, types}))));
};

// ---------------------------------------------------------------- feeds
const FEEDS = {events: "GDELT events", attacks: "Air Force warnings", flights: "ADS-B military", fleet: "USNI fleet", baltic: "Baltic AIS", front: "DeepStateMap",
  outages: "IODA", news: "News RSS", alerts: "Air-raid alerts", fires: "NASA FIRMS", cameras: "Public webcams"};
function setStatus(k, s, note) { S.status[k] = {s, note: note || "", at: nowS()}; BUS.emit("status"); }
async function api(path, key) {
  try {
    const r = await fetch(path); const d = await r.json();
    if (d && d.error) throw new Error(d.error);
    return d;
  } catch (e) { if (key) setStatus(key, "err", "unavailable"); return null; }
}

// ---------------------------------------------------------------- geo
const R2D = 180 / Math.PI, D2R = Math.PI / 180;
function km(la1, lo1, la2, lo2) { const x = Math.sin((la2 - la1) * D2R / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin((lo2 - lo1) * D2R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }
function ringContains(ring, x, y) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function polyContains(poly, x, y) { if (!ringContains(poly[0], x, y)) return false; for (let k = 1; k < poly.length; k++) if (ringContains(poly[k], x, y)) return false; return true; }
const GEO = {countries: [], byIso: {}, byIso2: {}, byName: {}};
function indexWorld(world) {
  GEO.countries = (world?.features || []).map(f => {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    let bb = [180, 90, -180, -90];
    for (const p of polys) for (const [x, y] of p[0]) { bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; }
    return {...f.properties, fid: f.id, polys, bb};
  });
  for (const c of GEO.countries) { GEO.byIso[c.iso] = c; if (c.iso2) GEO.byIso2[c.iso2] = c; GEO.byName[c.name.toLowerCase()] = c.iso; }
  Object.assign(GEO.byName, {"united states": "USA", "dem. rep. congo": "COD", "democratic republic of the congo": "COD", "central african republic": "CAF", "south sudan": "SSD",
    "bosnia and herzegovina": "BIH", "dominican republic": "DOM", "czech republic": "CZE", "ivory coast": "CIV", "gaza strip": "PSE", "occupied palestinian territory": "PSE"});
}
function countryAt(lon, lat) {
  for (const c of GEO.countries) {
    if (lon < c.bb[0] || lon > c.bb[2] || lat < c.bb[1] || lat > c.bb[3]) continue;
    for (const p of c.polys) if (polyContains(p, lon, lat)) return c.iso;
  }
  return null;
}
function isoFromName(s) {
  if (!s) return null;
  const k = s.toLowerCase().trim();
  if (GEO.byName[k]) return GEO.byName[k];
  if (k in NAME_ALIASES) return NAME_ALIASES[k];
  return null;
}
// country names + aliases found in free text
let MENTION_RX = null;
function mentionedIsos(text) {
  if (!MENTION_RX) {
    const keys = [...Object.keys(GEO.byName).filter(k => k.length > 3 && !/[.()]/.test(k)), ...Object.keys(NAME_ALIASES).filter(k => NAME_ALIASES[k] && k.length > 2)];
    keys.sort((a, b) => b.length - a.length);
    MENTION_RX = new RegExp("\\b(" + keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "gi");
  }
  const out = new Set();
  for (const m of String(text).matchAll(MENTION_RX)) { const iso = isoFromName(m[1]); if (iso) out.add(iso); }
  return [...out];
}

// great-circle arc, bowed so A→B and B→A sit side by side
function arcPath(a, b, n = 64) {
  const v = ([lo, la]) => [Math.cos(la * D2R) * Math.cos(lo * D2R), Math.cos(la * D2R) * Math.sin(lo * D2R), Math.sin(la * D2R)];
  const A = v(a), B = v(b), w = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1)), pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s1 = w ? Math.sin((1 - t) * w) / Math.sin(w) : 1 - t, s2 = w ? Math.sin(t * w) / Math.sin(w) : t;
    const x = s1 * A[0] + s2 * B[0], y = s1 * A[1] + s2 * B[1], z = s1 * A[2] + s2 * B[2];
    pts.push([Math.atan2(y, x) * R2D, Math.atan2(z, Math.hypot(x, y)) * R2D]);
  }
  for (let i = 1; i < pts.length; i++) { while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360; while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360; }
  const dx = pts[n][0] - pts[0][0], dy = pts[n][1] - pts[0][1], len = Math.hypot(dx, dy) || 1, bow = Math.min(16, len * .15);
  return pts.map(([x, y], i) => { const k = Math.sin(Math.PI * i / n) * bow; return [x - dy / len * k, y + dx / len * k]; });
}

const fc = feats => ({type: "FeatureCollection", features: feats});
const pt = (lon, lat, props) => ({type: "Feature", geometry: {type: "Point", coordinates: [lon, lat]}, properties: props});

// ---------------------------------------------------------------- icons (white silhouettes → SDF, tinted per layer)
const poly = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); };
const ICONS = {
  plane: (g, r) => poly(g, [[0,-r*.9],[r*.12,-r*.6],[r*.12,-r*.15],[r*.85,r*.2],[r*.85,r*.35],[r*.12,r*.18],[r*.1,r*.6],[r*.38,r*.8],[r*.38,r*.92],[0,r*.82],[-r*.38,r*.92],[-r*.38,r*.8],[-r*.1,r*.6],[-r*.12,r*.18],[-r*.85,r*.35],[-r*.85,r*.2],[-r*.12,-r*.15],[-r*.12,-r*.6]]),
  ship: (g, r) => poly(g, [[0,-r*.92],[r*.26,-r*.45],[r*.28,r*.75],[r*.2,r*.9],[-r*.2,r*.9],[-r*.28,r*.75],[-r*.26,-r*.45]]),
  carrier: (g, r) => poly(g, [[-r*.1,-r*.95],[r*.3,-r*.8],[r*.42,-r*.2],[r*.42,r*.9],[-r*.36,r*.9],[-r*.36,r*.1],[-r*.55,-r*.25],[-r*.42,-r*.6]]),
  uav: (g, r) => poly(g, [[0,-r*.85],[r*.16,-r*.45],[r*.85,r*.5],[r*.85,r*.66],[r*.2,r*.52],[r*.2,r*.78],[-r*.2,r*.78],[-r*.2,r*.52],[-r*.85,r*.66],[-r*.85,r*.5],[-r*.16,-r*.45]]),
  missile: (g, r) => poly(g, [[0,-r*.95],[r*.17,-r*.6],[r*.17,-r*.05],[r*.5,r*.25],[r*.5,r*.38],[r*.17,r*.25],[r*.17,r*.62],[r*.42,r*.88],[-r*.42,r*.88],[-r*.17,r*.62],[-r*.17,r*.25],[-r*.5,r*.38],[-r*.5,r*.25],[-r*.17,-r*.05],[-r*.17,-r*.6]]),
  bomb: (g, r) => poly(g, [[0,-r*.85],[r*.28,-r*.4],[r*.3,r*.2],[r*.14,r*.5],[r*.42,r*.85],[-r*.42,r*.85],[-r*.14,r*.5],[-r*.3,r*.2],[-r*.28,-r*.4]]),
  burst: (g, r) => { g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, q = i % 2 ? r * .4 : r * (i % 4 ? .7 : .92); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); },
  star: (g, r) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .42 : r * .9; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); },
  choke: (g, r) => { g.lineWidth = r * .16; g.beginPath(); g.moveTo(0, -r*.85); g.lineTo(r*.85, 0); g.lineTo(0, r*.85); g.lineTo(-r*.85, 0); g.closePath(); g.stroke(); g.beginPath(); g.arc(0, 0, r * .24, 0, 7); g.fill(); },
  camera: (g, r) => { g.beginPath(); g.roundRect(-r * .78, -r * .42, r * 1.2, r * .84, r * .14); g.fill(); poly(g, [[r * .42, -r * .18], [r * .86, -r * .44], [r * .86, r * .44], [r * .42, r * .18]]); },
  square: (g, r) => { g.fillRect(-r * .55, -r * .55, r * 1.1, r * 1.1); },
  diamond: (g, r) => poly(g, [[0, -r * .8], [r * .8, 0], [0, r * .8], [-r * .8, 0]]),
  // symbol frames (outline only), drawn under the silhouettes
  "f-friend": (g, r) => { g.lineWidth = r * .1; g.beginPath(); g.roundRect(-r * .9, -r * .62, r * 1.8, r * 1.24, r * .12); g.stroke(); },
  "f-hostile": (g, r) => { g.lineWidth = r * .1; g.beginPath(); g.moveTo(0, -r * .92); g.lineTo(r * .92, 0); g.lineTo(0, r * .92); g.lineTo(-r * .92, 0); g.closePath(); g.stroke(); },
  "f-neutral": (g, r) => { g.lineWidth = r * .1; g.strokeRect(-r * .7, -r * .7, r * 1.4, r * 1.4); },
  "f-unknown": (g, r) => { g.lineWidth = r * .1; g.beginPath(); const q = r * .34; for (const [cx, cy, a0] of [[0, -q, Math.PI * .75], [q, 0, Math.PI * 1.25], [0, q, -Math.PI * .25], [-q, 0, Math.PI * .25]]) g.arc(cx, cy, q * 1.25, a0, a0 + Math.PI * 1.5); g.closePath(); g.stroke(); },
};
function iconImage(draw, size = 64) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"); g.fillStyle = g.strokeStyle = "#fff"; g.translate(size / 2, size / 2); draw(g, size / 2);
  return {width: size, height: size, data: g.getImageData(0, 0, size, size).data};
}
// small inline SVG glyphs for the UI chrome
const SVG = {
  search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
  eye: '<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg>',
  pin: '<svg viewBox="0 0 16 16"><path d="M8 15s5-4.6 5-8.5A5 5 0 0 0 3 6.5C3 10.4 8 15 8 15z"/><circle cx="8" cy="6.5" r="1.8"/></svg>',
  graph: '<svg viewBox="0 0 16 16"><circle cx="3.5" cy="8" r="2"/><circle cx="12.5" cy="3.5" r="2"/><circle cx="12.5" cy="12.5" r="2"/><path d="M5.3 7.1l5.4-2.7M5.3 8.9l5.4 2.7"/></svg>',
  map: '<svg viewBox="0 0 16 16"><path d="M1.5 3.5l4-1.5 5 2 4-1.5v10l-4 1.5-5-2-4 1.5z"/><path d="M5.5 2v10M10.5 4v10"/></svg>',
  table: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1"/><path d="M1.5 6h13M1.5 9.5h13M6 6v7.5"/></svg>',
  target: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.5"/><path d="M8 0v3M8 13v3M0 8h3M13 8h3"/></svg>',
  bell: '<svg viewBox="0 0 16 16"><path d="M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11z"/><path d="M6.5 14a1.5 1.5 0 0 0 3 0"/></svg>',
  folder: '<svg viewBox="0 0 16 16"><path d="M1.5 4a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/></svg>',
  layers: '<svg viewBox="0 0 16 16"><path d="M8 1.5l6.5 3.5L8 8.5 1.5 5z"/><path d="M1.5 8L8 11.5 14.5 8M1.5 11L8 14.5 14.5 11"/></svg>',
  play: '<svg viewBox="0 0 16 16"><path d="M4.5 2.5v11l9-5.5z" class="f"/></svg>',
  pause: '<svg viewBox="0 0 16 16"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" class="f"/></svg>',
  x: '<svg viewBox="0 0 16 16"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>',
  ext: '<svg viewBox="0 0 16 16"><path d="M9 2.5h4.5V7M13.5 2.5L7 9M11.5 9.5v4h-9v-9h4"/></svg>',
  chart: '<svg viewBox="0 0 16 16"><path d="M1.5 14.5h13M3.5 11l3-4 3 2.5 4-6"/></svg>',
  feed: '<svg viewBox="0 0 16 16"><path d="M2 3h12M2 6.5h12M2 10h8M2 13.5h6"/></svg>',
  tv: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3" width="13" height="9" rx="1"/><path d="M5.5 14.5h5"/></svg>',
  info: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5"/><path d="M8 7v4.5M8 4.5v.5"/></svg>',
  plus: '<svg viewBox="0 0 16 16"><path d="M8 2.5v11M2.5 8h11"/></svg>',
  box: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" stroke-dasharray="2 1.5"/></svg>',
  globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5"/><path d="M1.5 8h13M8 1.5c2 2 2.8 4.2 2.8 6.5S10 12.5 8 14.5C6 12.5 5.2 10.3 5.2 8S6 3.5 8 1.5z"/></svg>',
  expand: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/></svg>',
  trash: '<svg viewBox="0 0 16 16"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4"/></svg>',
  download: '<svg viewBox="0 0 16 16"><path d="M8 2v8.5M4.5 7L8 10.5 11.5 7M2.5 13.5h11"/></svg>',
};
