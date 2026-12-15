"use strict";
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Only http(s) links from feeds become clickable; javascript:, data: etc. are neutralised.
const safeUrl = u => { try { const x = new URL(String(u ?? ""), location.href); return /^https?:$/.test(x.protocol) ? esc(x.href) : "#"; } catch { return "#"; } };
const fmt = (n, d = 0) => n == null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const pct = n => n == null ? "–" : (n > 0 ? "+" : "") + n.toFixed(1) + "%";
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const stampTime = s => s ? `${s.slice(8,10)}:${s.slice(10,12)} UTC` : "";
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

const VIEWS = {global:["Global",22,30,1.5], europe:["Europe",52,25,3.3], mena:["MENA",27,42,3.6], indopac:["Indo-Pacific",15,125,2.8], africa:["Africa",4,20,2.6], americas:["Americas",15,-80,2.2]};
const RANGES = {"1h":1, "6h":6, "24h":24};
const LAYERS = [
  ["Missile and drone attacks", [["threats","Missiles and drones (Ukraine)","--threat",1],["airalerts","Air-raid alerts now","--alert",1],["strikes","Reported strikes (news)","--strike",1]]],
  ["War fronts", [["held","Russian-held territory (Ukraine)","--held",1],["changes","Ground captured / regained","--ru",1],["grey","Contested grey zone","--grey",1],["assaults","Active assault directions","--conflict",1],["combat","Active fighting (war zones)","--conflict",1]]],
  ["Military", [["flights","Military aircraft (live)","--military",1],["fleet","US Navy deployments","--navy",1],["baltic","Baltic warships (live AIS)","--navy",1],["milEvents","Military activity (news)","--military",1],["bases","Major bases","--base",1],["zones","Conflict zones","--conflict",1]]],
  ["Geopolitical", [["links","Country-to-country links","--red",1],["conflict","Armed clashes (news)","--conflict",1],["tension","Interstate tension (news)","--tension",1],["protest","Protests and unrest","--protest",0],["risk","Country risk shading","--red",1],["sanctions","Sanctions regimes","--tension",0],["outages","Internet outages","--outage",1]]],
  ["Economic", [["chokepoints","Shipping chokepoints","--choke",1],["tankers","Baltic oil tankers (live AIS)","--tanker",0]]],
];
const THREATS = {drone: ["Attack drone", "#ffb020", "uav"], jet: ["Jet drone", "#ff7a1a", "uav"], cruise: ["Missile", "#ff2d55", "missile"], ballistic: ["Ballistic missile", "#ff4dd2", "missile"],
  glide: ["Glide bomb", "#b9a2ff", "bomb"], fast: ["High-speed target", "#ffffff", "missile"], target: ["Air target", "#ffffff", "uav"], recon: ["Recon drone", "#8fd3ff", "uav"]};
const LINK_COL = {conflict: "#ff3b2e", military: "#3fb8e6", tension: "#b195f5"};
const AIR = {tanker:["Tanker","#ffd84a"], isr:["Surveillance","#f15bb5"], bomber:["Bomber","#e8251a"], fighter:["Fighter","#ff8a3d"], transport:["Transport","#3fb8e6"], heli:["Helicopter","#3ecf8e"], other:["Other","#c9d1d8"]};
const SHIP = {carrier:["Aircraft carrier","#5ee6d0"], amphib:["Amphibious","#7fd1ff"], destroyer:["Destroyer","#9fb4ff"], cruiser:["Cruiser","#c3a6ff"], command:["Command","#d5dbe0"], littoral:["Littoral","#a0e0b0"], submarine:["Submarine","#ffd84a"], support:["Support","#aab3bb"], other:["Other","#aab3bb"]};
const MID = {273:"Russia",230:"Finland",265:"Sweden",266:"Sweden",211:"Germany",218:"Germany",219:"Denmark",220:"Denmark",276:"Estonia",275:"Latvia",277:"Lithuania",261:"Poland",257:"Norway",258:"Norway",259:"Norway",244:"Netherlands",245:"Netherlands",246:"Netherlands",232:"UK",233:"UK",235:"UK",636:"Liberia",538:"Marshall Is.",351:"Panama",352:"Panama",353:"Panama",354:"Panama",355:"Panama",356:"Panama",357:"Panama",370:"Panama",371:"Panama",372:"Panama",373:"Panama",215:"Malta",229:"Malta",248:"Malta",249:"Malta",256:"Malta",209:"Cyprus",210:"Cyprus",212:"Cyprus",518:"Cook Islands",511:"Palau",626:"Gabon",616:"Comoros",613:"Cameroon",667:"Sierra Leone",610:"Benin",668:"São Tomé",620:"Comoros",341:"St Kitts",312:"Belize",572:"Tuvalu",576:"Vanuatu",577:"Vanuatu",620:"Comoros",621:"Djibouti",242:"Morocco",240:"Greece",241:"Greece",237:"Greece",239:"Greece",538:"Marshall Is.",477:"Hong Kong",563:"Singapore",564:"Singapore",565:"Singapore",566:"Singapore"};
// flags of convenience frequently reported on Russia's "shadow fleet" tankers
const WATCH_FLAGS = new Set(["Russia","Gabon","Comoros","Cameroon","Sierra Leone","Cook Islands","Palau","Benin","São Tomé","Djibouti","Vanuatu","Tuvalu","St Kitts","Belize"]);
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

// ---- state from the URL
const qs = new URLSearchParams(location.search);
const S = {
  view: VIEWS[qs.get("view")] ? qs.get("view") : "global",
  range: RANGES[qs.get("timeRange")] ? qs.get("timeRange") : "24h",
  proj: qs.get("proj") === "mercator" ? "mercator" : "globe",
  on: new Set(qs.get("layers") ? qs.get("layers").split(",") : LAYERS.flatMap(g => g[1].filter(l => l[3]).map(l => l[0]))),
  tab: "brief", newsTag: "all", data: {}, status: {}, trails: {},
};
const v0 = VIEWS[S.view];
const start = {lat: +qs.get("lat") || v0[1], lon: +qs.get("lon") || v0[2], zoom: +qs.get("zoom") || v0[3]};
function saveUrl() {
  const c = map.getCenter();
  history.replaceState(null, "", "?" + new URLSearchParams({lat: c.lat.toFixed(4), lon: c.lng.toFixed(4), zoom: map.getZoom().toFixed(2), view: S.view, timeRange: S.range, proj: S.proj, layers: [...S.on].join(",")}));
}

// ---- header
$("#views").innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button data-v="${k}" aria-pressed="${k === S.view}">${v[0]}</button>`).join("");
$("#ranges").innerHTML = Object.keys(RANGES).map(k => `<button data-r="${k}" aria-pressed="${k === S.range}">${k}</button>`).join("");
$("#views").onclick = e => {
  const k = e.target.dataset.v; if (!k) return;
  S.view = k; const v = VIEWS[k];
  document.querySelectorAll("#views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === k));
  map.flyTo({center: [v[2], v[1]], zoom: v[3], speed: 1.2, essential: true});
};
$("#ranges").onclick = e => {
  const k = e.target.dataset.r; if (!k) return;
  S.range = k;
  document.querySelectorAll("#ranges button").forEach(b => b.setAttribute("aria-pressed", b.dataset.r === k));
  loadEvents(); saveUrl();
};
document.querySelector(".hud.proj").onclick = e => {
  const p = e.target.dataset.p; if (!p) return;
  S.proj = p; setProjection();
  document.querySelectorAll(".hud.proj button").forEach(b => b.setAttribute("aria-pressed", b.dataset.p === p));
  saveUrl();
};
const tickClock = () => { const d = new Date().toISOString(); $("#clock").textContent = `${d.slice(11, 19)} UTC · ${d.slice(0, 10)}`; };
tickClock(); setInterval(tickClock, 1000);

// ---- layer panel
function renderLayers() {
  const counts = S.counts || {};
  $("#layers").innerHTML = LAYERS.map(([g, ls]) => `<h3>${g}</h3>` + ls.map(([id, label, color]) =>
    `<label class="ly" style="--c:var(${color})"><input type="checkbox" data-l="${id}" ${S.on.has(id) ? "checked" : ""}><span class="tg"></span>${label}<span class="n">${counts[id] != null ? fmt(counts[id]) : ""}</span></label>`).join("")).join("") +
    `<p class="note">News layers come from GDELT's automated coding of world media: open a point to see its sources. US Navy positions are approximate, from USNI's weekly Fleet Tracker. Live AIS ships cover the Baltic only.</p>
     <p class="note">Bases, zones, chokepoints, sanctions and the risk baseline are a curated mid-2026 snapshot in data.js.</p>`;
}
$("#layers").onchange = e => {
  const id = e.target.dataset.l; if (!id) return;
  e.target.checked ? S.on.add(id) : S.on.delete(id);
  applyVisibility(); saveUrl();
};
document.querySelectorAll(".tab").forEach(t => t.onclick = () => {
  S.tab = t.id.slice(2);
  document.querySelectorAll(".tab").forEach(x => x.setAttribute("aria-selected", x === t));
  document.querySelectorAll(".pane").forEach(p => p.hidden = p.id !== "p-" + S.tab);
  if (S.tab === "brief") renderBrief();
  if (S.tab === "war") renderWar();
  if (S.tab !== "news" && S.lt?.cur) { stopLive(); S.lt.cur = null; renderLive(); $("#ltOver").hidden = false; $("#ltOver").innerHTML = "<span>Stream stopped. Pick a channel to watch again.</span>"; $("#ltTag").hidden = true; }
});

// ---- status strip
const FEEDS = {attacks:"Air attack warnings", events:"GDELT events", flights:"ADS-B military", fleet:"USNI fleet", baltic:"Baltic AIS", markets:"Markets", fx:"FX", outages:"IODA outages", news:"News RSS"};
function setStatus(k, s, note) { S.status[k] = [s, note || new Date().toISOString().slice(11, 16) + " UTC"]; renderStatus(); }
function renderStatus() {
  $("#status").innerHTML = Object.entries(FEEDS).map(([k, n]) => { const s = S.status[k] || ["wait", "waiting"]; return `<span><i class="dot ${s[0]}"></i>${n} · ${esc(s[1])}</span>`; }).join("");
}
renderStatus(); renderLayers();
async function api(path, key) {
  try { const r = await fetch(path); const d = await r.json(); if (d.error) throw new Error(d.error); return d; }
  catch (e) { setStatus(key, "err", "unavailable"); return null; }
}

// ---- map
const map = new maplibregl.Map({container: "map", style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json", center: [start.lon, start.lat], zoom: start.zoom, attributionControl: {compact: true}, maxZoom: 12});
map.addControl(new maplibregl.NavigationControl({visualizePitch: true}), "top-right");
map.on("moveend", () => { saveUrl(); renderBrief(); });
map.on("mousemove", e => { const {lat, lng} = e.lngLat; $("#coords").textContent = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}  ${Math.abs(lng).toFixed(2)}°${lng >= 0 ? "E" : "W"}  ·  z${map.getZoom().toFixed(1)}`; });
function setProjection() {
  try {
    map.setProjection({type: S.proj});
    if (S.proj === "globe") map.setSky({"sky-color": "#0b1825", "horizon-color": "#22405a", "fog-color": "#0b1825", "sky-horizon-blend": .7, "horizon-fog-blend": .5, "fog-ground-blend": .3, "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0]});
  } catch (e) { console.warn("projection", e); }
}

// silhouettes drawn once on a canvas, tinted per layer (SDF icons)
function icon(draw, size = 64) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"); g.fillStyle = g.strokeStyle = "#fff"; g.translate(size / 2, size / 2); draw(g, size / 2);
  return {width: size, height: size, data: g.getImageData(0, 0, size, size).data};
}
const poly = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); };
const ICONS = {
  plane: (g, r) => poly(g, [[0,-r*.9],[r*.12,-r*.6],[r*.12,-r*.15],[r*.85,r*.2],[r*.85,r*.35],[r*.12,r*.18],[r*.1,r*.6],[r*.38,r*.8],[r*.38,r*.92],[0,r*.82],[-r*.38,r*.92],[-r*.38,r*.8],[-r*.1,r*.6],[-r*.12,r*.18],[-r*.85,r*.35],[-r*.85,r*.2],[-r*.12,-r*.15],[-r*.12,-r*.6]]),
  ship: (g, r) => poly(g, [[0,-r*.92],[r*.26,-r*.45],[r*.28,r*.75],[r*.2,r*.9],[-r*.2,r*.9],[-r*.28,r*.75],[-r*.26,-r*.45]]),
  carrier: (g, r) => { poly(g, [[-r*.1,-r*.95],[r*.3,-r*.8],[r*.42,-r*.2],[r*.42,r*.9],[-r*.36,r*.9],[-r*.36,r*.1],[-r*.55,-r*.25],[-r*.42,-r*.6]]); },
  uav: (g, r) => poly(g, [[0,-r*.85],[r*.16,-r*.45],[r*.85,r*.5],[r*.85,r*.66],[r*.2,r*.52],[r*.2,r*.78],[-r*.2,r*.78],[-r*.2,r*.52],[-r*.85,r*.66],[-r*.85,r*.5],[-r*.16,-r*.45]]),
  missile: (g, r) => poly(g, [[0,-r*.95],[r*.17,-r*.6],[r*.17,-r*.05],[r*.5,r*.25],[r*.5,r*.38],[r*.17,r*.25],[r*.17,r*.62],[r*.42,r*.88],[-r*.42,r*.88],[-r*.17,r*.62],[-r*.17,r*.25],[-r*.5,r*.38],[-r*.5,r*.25],[-r*.17,-r*.05],[-r*.17,-r*.6]]),
  bomb: (g, r) => poly(g, [[0,-r*.85],[r*.28,-r*.4],[r*.3,r*.2],[r*.14,r*.5],[r*.42,r*.85],[-r*.42,r*.85],[-r*.14,r*.5],[-r*.3,r*.2],[-r*.28,-r*.4]]),
  burst: (g, r) => { g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, q = i % 2 ? r * .4 : r * (i % 4 ? .7 : .92); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); },
  star: (g, r) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .42 : r * .9; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); },
  choke: (g, r) => { g.lineWidth = r * .16; g.beginPath(); g.moveTo(0, -r*.85); g.lineTo(r*.85, 0); g.lineTo(0, r*.85); g.lineTo(-r*.85, 0); g.closePath(); g.stroke(); g.beginPath(); g.arc(0, 0, r * .24, 0, 7); g.fill(); },
};
// pulsing ring for the hottest clash locations
function pulseImage(size = 96) {
  return {width: size, height: size, data: new Uint8Array(size * size * 4),
    onAdd() { const c = document.createElement("canvas"); c.width = c.height = size; this.ctx = c.getContext("2d"); },
    render() {
      const t = REDUCED ? .55 : (performance.now() % 1800) / 1800, g = this.ctx, h = size / 2;
      g.clearRect(0, 0, size, size);
      g.beginPath(); g.arc(h, h, h * .25 + h * .7 * t, 0, 7); g.strokeStyle = `rgba(232,37,26,${1 - t})`; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(h, h, h * .2, 0, 7); g.fillStyle = "#ff3b2e"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
      this.data = g.getImageData(0, 0, size, size).data;
      if (!REDUCED) map.triggerRepaint();
      return true;
    }};
}

const fc = feats => ({type: "FeatureCollection", features: feats});
const pt = (lon, lat, props) => ({type: "Feature", geometry: {type: "Point", coordinates: [lon, lat]}, properties: props});
const LAYER_IDS = {threats:["threat-path","threat-trail","threat-target","threat-icons","threat-labels"], airalerts:["alert-fill","alert-line","il-alerts"], strikes:["strike-glow","strike-icons"], held:["front-held","front-line"], changes:["front-gained","front-lost","front-change-line","front-labels"], grey:["front-grey","front-grey-line"], assaults:["front-assaults"], combat:["combat"], links:["links-glow","links-base","links-hit","comet-tension","comet-military","comet-conflict","link-impacts","link-heads","link-ends"], flights:["flights","trails"], fleet:["fleet","fleet-label"], baltic:["baltic-naval"], tankers:["baltic-tanker"], milEvents:["ev-military"], conflict:["ev-heat","ev-glow","ev-conflict","pulse"], protest:["ev-protest"], tension:["ev-tension"], bases:["bases"], zones:["zones","zones-core"], chokepoints:["chokepoints","choke-label"], outages:["outages"], risk:["risk"], sanctions:["sanctions-fill","sanctions-line"]};
function applyVisibility() {
  if (!map.getLayer("risk")) return;
  for (const [k, ids] of Object.entries(LAYER_IDS)) for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", S.on.has(k) ? "visible" : "none");
}

map.on("style.load", async () => {
  setProjection();
  for (const [k, f] of Object.entries(ICONS)) map.addImage(k, icon(f), {sdf: true, pixelRatio: 2});
  map.addImage("pulse", pulseImage(), {pixelRatio: 2});
  const fl = map.getStyle().layers.find(l => l.type === "symbol" && Array.isArray(l.layout?.["text-font"]) && l.layout["text-font"].every(x => typeof x === "string"));
  const TF = fl ? fl.layout["text-font"] : null;
  const label = (field, extra = {}) => TF ? {"text-field": ["get", field], "text-font": TF, "text-size": 11, "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true, ...extra} : null;

  const world = await api("/api/world", "events");
  S.world = world;
  map.addSource("world", {type: "geojson", data: world || fc([])});
  map.addLayer({id: "risk", type: "fill", source: "world", paint: {
    "fill-color": ["interpolate", ["linear"], ["coalesce", ["feature-state", "risk"], 0], 0, "rgba(0,0,0,0)", 20, "#3a3f2a", 40, "#8a5a1a", 60, "#c2410c", 80, "#e8251a"],
    // fades out when zoomed in, so front lines and local detail stay readable
    "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3.5, ["case", [">", ["coalesce", ["feature-state", "risk"], 0], 19], .45, 0], 5, 0]}});
  map.addLayer({id: "sanctions-fill", type: "fill", source: "world", paint: {"fill-color": "#b195f5", "fill-opacity": ["match", ["coalesce", ["feature-state", "sanc"], 0], 3, .28, 2, .18, 1, .07, 0]}});
  map.addLayer({id: "sanctions-line", type: "line", source: "world", paint: {"line-color": "#b195f5", "line-width": ["match", ["coalesce", ["feature-state", "sanc"], 0], 3, 2, 2, 1.4, 1, .8, 0]}});

  // ---- regions under an air-raid alert (below everything else)
  map.addSource("oblasts", {type: "geojson", data: fc([])});
  map.addLayer({id: "alert-fill", type: "fill", source: "oblasts", filter: ["in", ["get", "iso"], ["literal", []]], paint: {"fill-color": css("--alert"), "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3, .3, 6, .13]}});
  map.addLayer({id: "alert-line", type: "line", source: "oblasts", filter: ["in", ["get", "iso"], ["literal", []]], paint: {"line-color": css("--alert"), "line-width": 1.4, "line-opacity": .75}});

  // ---- Ukraine front (DeepStateMap) and war-zone fighting
  map.addSource("front", {type: "geojson", data: fc([])});
  map.addLayer({id: "front-held", type: "fill", source: "front", filter: ["==", ["get", "k"], "held"], paint: {"fill-color": css("--held"), "fill-opacity": .32}});
  map.addLayer({id: "front-line", type: "line", source: "front", filter: ["==", ["get", "k"], "held"], paint: {"line-color": "#ff5a4e", "line-width": ["interpolate", ["linear"], ["zoom"], 3, .8, 8, 2.2], "line-opacity": .9}});
  map.addLayer({id: "front-grey", type: "fill", source: "front", filter: ["==", ["get", "k"], "grey"], paint: {"fill-color": css("--grey"), "fill-opacity": .35}});
  map.addLayer({id: "front-grey-line", type: "line", source: "front", filter: ["==", ["get", "k"], "grey"], paint: {"line-color": "#d7ccc8", "line-width": 1, "line-dasharray": [2, 2], "line-opacity": .7}});
  // change patches are built from thin raster strips: no antialiasing (avoids seams) and no per-strip outline
  map.addLayer({id: "front-gained", type: "fill", source: "front", filter: ["==", ["get", "k"], "gained"], paint: {"fill-color": css("--ru"), "fill-opacity": .9, "fill-antialias": false}});
  map.addLayer({id: "front-lost", type: "fill", source: "front", filter: ["==", ["get", "k"], "lost"], paint: {"fill-color": ["case", [">=", ["get", "contested"], .5], "#ffd84a", css("--ua")], "fill-opacity": .9, "fill-antialias": false}});
  map.addSource("front-points", {type: "geojson", data: fc([])});
  map.addLayer({id: "front-change-line", type: "circle", source: "front-points", filter: ["==", ["get", "k"], "label"], paint: {
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 6, 9, 14], "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 1.5, "circle-stroke-opacity": .9,
    "circle-stroke-color": ["match", ["get", "side"], "ru", css("--ru"), "contested", "#ffd84a", css("--ua")]}});
  if (TF) map.addLayer({id: "front-labels", type: "symbol", source: "front-points", filter: ["==", ["get", "k"], "label"], minzoom: 5, layout: {"text-field": ["get", "text"], "text-font": TF, "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true},
    paint: {"text-color": ["match", ["get", "side"], "ru", "#ffb3ba", "contested", "#fff1a8", "#b8d4ff"], "text-halo-color": "#000", "text-halo-width": 1.4}});
  map.addLayer({id: "front-assaults", type: "symbol", source: "front-points", filter: ["==", ["get", "k"], "assault"], layout: {"icon-image": "pulse", "icon-size": ["interpolate", ["linear"], ["zoom"], 4, .45, 9, .8], "icon-allow-overlap": true}});
  map.addSource("combat", {type: "geojson", data: fc([])});
  map.addLayer({id: "combat", type: "symbol", source: "combat", layout: {"icon-image": "pulse", "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["get", "reports"], 1, .5, 30, 1.1]}});

  map.addSource("zones", {type: "geojson", data: fc(REF.zones.map(([n, la, lo, lv, note]) => pt(lo, la, {name: n, level: lv, note})))});
  const zc = ["match", ["get", "level"], "war", "#e8251a", "insurgency", "#ff8a3d", "#b195f5"];
  map.addLayer({id: "zones", type: "circle", source: "zones", paint: {"circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 16, 5, 70], "circle-color": zc, "circle-opacity": .12, "circle-blur": .7}});
  map.addLayer({id: "zones-core", type: "circle", source: "zones", paint: {"circle-radius": 5, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": zc, "circle-stroke-width": 1.6, "circle-stroke-opacity": .8}});

  map.addSource("events", {type: "geojson", data: fc([])});
  map.addLayer({id: "ev-heat", type: "heatmap", source: "events", maxzoom: 7, filter: ["==", ["get", "cat"], "conflict"], paint: {
    "heatmap-weight": ["interpolate", ["linear"], ["get", "reports"], 1, .25, 40, 1],
    "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, .8, 6, 2],
    "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 10, 6, 34],
    "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)", .15, "rgba(110,14,8,.55)", .4, "#c0180e", .7, "#ff6a3d", 1, "#ffe6c2"],
    "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 0, .85, 5, .6, 7, 0]}});
  map.addLayer({id: "ev-glow", type: "circle", source: "events", filter: ["==", ["get", "cat"], "conflict"], paint: {"circle-radius": ["interpolate", ["linear"], ["get", "reports"], 1, 8, 80, 30], "circle-color": "#e8251a", "circle-opacity": .18, "circle-blur": 1}});
  for (const cat of ["tension", "protest", "military", "conflict"]) map.addLayer({id: "ev-" + cat, type: "circle", source: "events", filter: ["==", ["get", "cat"], cat], paint: {
    "circle-radius": ["interpolate", ["linear"], ["get", "reports"], 1, 2.5, 5, 4.5, 20, 8, 80, 13, 300, 20],
    "circle-color": css("--" + cat), "circle-opacity": ["case", ["get", "cl"], .3, .85],
    "circle-stroke-color": "rgba(255,255,255,.55)", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 2, 0, 5, .8]}});
  map.addSource("pulse", {type: "geojson", data: fc([])});
  map.addLayer({id: "pulse", type: "symbol", source: "pulse", layout: {"icon-image": "pulse", "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["get", "reports"], 5, .7, 100, 1.3]}});

  map.addSource("outages", {type: "geojson", data: fc([])});
  map.addLayer({id: "outages", type: "circle", source: "outages", paint: {"circle-radius": ["interpolate", ["linear"], ["get", "alerts"], 1, 7, 20, 13, 100, 19], "circle-color": "rgba(241,91,181,.12)", "circle-stroke-color": css("--outage"), "circle-stroke-width": 2, "circle-stroke-opacity": .9}});

  map.addSource("chokepoints", {type: "geojson", data: fc(REF.chokepoints.map(([n, la, lo, note], i) => pt(lo, la, {name: n, note, i})))});
  map.addLayer({id: "chokepoints", type: "symbol", source: "chokepoints", layout: {"icon-image": "choke", "icon-size": .5, "icon-allow-overlap": true}, paint: {"icon-color": css("--choke"), "icon-halo-color": "#000", "icon-halo-width": 1.5}});
  if (TF) map.addLayer({id: "choke-label", type: "symbol", source: "chokepoints", minzoom: 2.6, layout: label("name"), paint: {"text-color": "#ffe9a0", "text-halo-color": "#000", "text-halo-width": 1.2}});

  map.addSource("bases", {type: "geojson", data: fc(REF.bases.map(([n, la, lo, op, kind, note]) => pt(lo, la, {name: n, op, kind, note})))});
  map.addLayer({id: "bases", type: "symbol", source: "bases", layout: {"icon-image": "star", "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .3, 6, .5], "icon-allow-overlap": true}, paint: {
    "icon-color": ["case", ["in", "Russia", ["get", "op"]], "#ff6b5e", ["in", "China", ["get", "op"]], "#ffb000", "#e9eef2"], "icon-halo-color": "#000", "icon-halo-width": 1.2}});

  map.addSource("baltic", {type: "geojson", data: fc([])});
  const shipLayout = {"icon-image": "ship", "icon-rotate": ["coalesce", ["get", "cog"], 0], "icon-rotation-alignment": "map", "icon-allow-overlap": true};
  map.addLayer({id: "baltic-tanker", type: "symbol", source: "baltic", filter: ["==", ["get", "kind"], "tanker"], layout: {...shipLayout, "icon-size": ["interpolate", ["linear"], ["zoom"], 2, .28, 7, .5]}, paint: {"icon-color": ["case", ["get", "watch"], "#ff5b2e", css("--tanker")], "icon-halo-color": "#000", "icon-halo-width": 1}});
  map.addLayer({id: "baltic-naval", type: "symbol", source: "baltic", filter: ["!=", ["get", "kind"], "tanker"], layout: {...shipLayout, "icon-size": ["interpolate", ["linear"], ["zoom"], 2, .38, 7, .65]}, paint: {"icon-color": ["case", ["==", ["get", "kind"], "law"], "#3ecf8e", css("--navy")], "icon-halo-color": "#000", "icon-halo-width": 1.2}});

  map.addSource("fleet", {type: "geojson", data: fc([])});
  map.addLayer({id: "fleet", type: "symbol", source: "fleet", layout: {"icon-image": ["case", ["==", ["get", "cls"], "carrier"], "carrier", ["in", ["get", "cls"], ["literal", ["amphib"]]], "carrier", "ship"],
    "icon-size": ["interpolate", ["linear"], ["zoom"], 1, ["*", .5, ["match", ["get", "cls"], "carrier", 1, "amphib", .75, .5]], 6, ["*", .9, ["match", ["get", "cls"], "carrier", 1, "amphib", .75, .5]]], "icon-allow-overlap": true},
    paint: {"icon-color": ["match", ["get", "cls"], ...Object.entries(SHIP).flatMap(([k, v]) => [k, v[1]]), "#aab3bb"], "icon-halo-color": "#00231e", "icon-halo-width": 1.5}});
  if (TF) map.addLayer({id: "fleet-label", type: "symbol", source: "fleet", filter: ["in", ["get", "cls"], ["literal", ["carrier", "amphib"]]], minzoom: 2.2, layout: label("name", {"text-size": 10.5}), paint: {"text-color": "#bff7ee", "text-halo-color": "#000", "text-halo-width": 1.2}});

  // country-to-country links: static arcs + animated "comets" flying source -> target
  const LC = ["match", ["get", "main"], "conflict", LINK_COL.conflict, "military", LINK_COL.military, LINK_COL.tension];
  map.addSource("links", {type: "geojson", data: fc([])});
  map.addLayer({id: "links-glow", type: "line", source: "links", layout: {"line-cap": "round"}, paint: {"line-color": LC, "line-width": ["interpolate", ["linear"], ["get", "reports"], 3, 4, 30, 12], "line-opacity": .07, "line-blur": 4}});
  map.addLayer({id: "links-base", type: "line", source: "links", layout: {"line-cap": "round"}, paint: {"line-color": LC, "line-width": ["interpolate", ["linear"], ["get", "reports"], 3, .8, 30, 2.6], "line-opacity": ["interpolate", ["linear"], ["get", "reports"], 3, .25, 30, .55]}});
  map.addLayer({id: "links-hit", type: "line", source: "links", paint: {"line-color": "#000", "line-width": 12, "line-opacity": 0}});
  for (const cat of ["tension", "military", "conflict"]) {
    map.addSource("comet-" + cat, {type: "geojson", data: fc([]), lineMetrics: true});
    map.addLayer({id: "comet-" + cat, type: "line", source: "comet-" + cat, layout: {"line-cap": "round"}, paint: {
      "line-width": ["interpolate", ["linear"], ["zoom"], 1, 2.2, 6, 4],
      "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(0,0,0,0)", .55, LINK_COL[cat] + "99", 1, "#ffffff"]}});
  }
  map.addSource("link-points", {type: "geojson", data: fc([])});
  map.addLayer({id: "link-impacts", type: "circle", source: "link-points", filter: ["==", ["get", "t"], "impact"], paint: {
    "circle-radius": ["get", "r"], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": LC, "circle-stroke-width": 2, "circle-stroke-opacity": ["get", "a"]}});
  map.addLayer({id: "link-heads", type: "circle", source: "link-points", filter: ["==", ["get", "t"], "head"], paint: {
    "circle-radius": 3.2, "circle-color": "#fff", "circle-stroke-color": LC, "circle-stroke-width": 3, "circle-stroke-opacity": .6, "circle-blur": .2}});
  map.addSource("link-ends", {type: "geojson", data: fc([])});
  map.addLayer({id: "link-ends", type: "circle", source: "link-ends", paint: {
    "circle-radius": ["interpolate", ["linear"], ["get", "n"], 3, 3, 60, 7], "circle-color": "#0d1012", "circle-stroke-color": "#fff", "circle-stroke-width": 1.4, "circle-stroke-opacity": .8}});

  map.addSource("trails", {type: "geojson", data: fc([])});
  map.addLayer({id: "trails", type: "line", source: "trails", layout: {"line-cap": "round"}, paint: {"line-color": ["match", ["get", "k"], ...Object.entries(AIR).flatMap(([k, v]) => [k, v[1]]), "#c9d1d8"], "line-width": 1.3, "line-opacity": .45}});
  map.addSource("flights", {type: "geojson", data: fc([])});
  map.addLayer({id: "flights", type: "symbol", source: "flights", layout: {"icon-image": "plane", "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .32, 6, .6], "icon-rotate": ["get", "trk"], "icon-rotation-alignment": "map", "icon-allow-overlap": true}, paint: {
    "icon-color": ["match", ["get", "k"], ...Object.entries(AIR).flatMap(([k, v]) => [k, v[1]]), "#c9d1d8"], "icon-halo-color": "#000", "icon-halo-width": 1}});

  // ---- missiles and drones: paths between places named in warnings (estimates, so drawn dashed)
  const TC = ["match", ["get", "kind"], ...Object.entries(THREATS).flatMap(([k, v]) => [k, v[1]]), "#fff"];
  map.addSource("strikes", {type: "geojson", data: fc([])});
  map.addLayer({id: "strike-glow", type: "circle", source: "strikes", paint: {"circle-radius": ["interpolate", ["linear"], ["get", "n"], 1, 12, 20, 26], "circle-color": css("--strike"), "circle-opacity": .28, "circle-blur": 1}});
  map.addLayer({id: "strike-icons", type: "symbol", source: "strikes", layout: {"icon-image": "burst", "icon-size": ["interpolate", ["linear"], ["get", "n"], 1, .42, 20, .85], "icon-allow-overlap": true}, paint: {"icon-color": css("--strike"), "icon-halo-color": "#fff", "icon-halo-width": .8}});
  map.addSource("il-alerts", {type: "geojson", data: fc([])});
  map.addLayer({id: "il-alerts", type: "symbol", source: "il-alerts", layout: {"icon-image": "pulse", "icon-size": .8, "icon-allow-overlap": true}, paint: {"icon-opacity": ["get", "o"]}});
  map.addSource("threat-lines", {type: "geojson", data: fc([])});
  map.addLayer({id: "threat-path", type: "line", source: "threat-lines", filter: ["==", ["get", "k"], "path"], paint: {"line-color": TC, "line-width": 1.6, "line-dasharray": [2, 2.5], "line-opacity": ["*", .55, ["get", "o"]]}});
  map.addLayer({id: "threat-trail", type: "line", source: "threat-lines", filter: ["==", ["get", "k"], "trail"], layout: {"line-cap": "round"}, paint: {"line-color": TC, "line-width": 2.6, "line-dasharray": [1.5, 1.8], "line-opacity": ["get", "o"]}});
  map.addSource("threat-points", {type: "geojson", data: fc([])});
  map.addLayer({id: "threat-target", type: "circle", source: "threat-points", filter: ["==", ["get", "k"], "target"], paint: {"circle-radius": ["get", "r"], "circle-color": TC, "circle-opacity": ["*", .1, ["get", "o"]], "circle-stroke-color": TC, "circle-stroke-width": 1.4, "circle-stroke-opacity": ["*", .7, ["get", "o"]]}});
  map.addLayer({id: "threat-icons", type: "symbol", source: "threat-points", filter: ["==", ["get", "k"], "icon"], layout: {"icon-image": ["get", "img"], "icon-size": ["interpolate", ["linear"], ["zoom"], 2, .45, 7, .95], "icon-rotate": ["get", "rot"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true},
    paint: {"icon-color": TC, "icon-opacity": ["get", "o"], "icon-halo-color": "#000", "icon-halo-width": 1.6}});
  if (TF) map.addLayer({id: "threat-labels", type: "symbol", source: "threat-points", filter: ["==", ["get", "k"], "icon"], minzoom: 5.2, layout: label("text", {"text-size": 11.5}), paint: {"text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5, "text-opacity": ["get", "o"]}});

  applyVisibility(); bindPopups(); renderLegend();
  if (world) world.features.forEach(f => { const s = REF.sanctions[f.properties.iso]; if (s) map.setFeatureState({source: "world", id: f.id}, {sanc: s[0]}); });
  loadEvents(); loadFlights(); loadOutages(); loadFleet(); loadBaltic(); loadFront();
  api("/api/oblasts", "attacks").then(d => { if (d) map.getSource("oblasts").setData(d); });
  loadAttacks(); loadAirAlerts(); loadRaids();
});

function renderLegend() {
  const sw = (c, ch = "●") => `<span style="color:${c}">${ch}</span>`;
  $("#legendBody").innerHTML = `<div style="margin-top:6px">Country risk</div><div class="ramp"></div><div class="ends"><span>lower</span><span>higher</span></div>
  <div class="lg">${Object.values(AIR).map(([n, c]) => `<span>${sw(c, "✈")} ${n}</span>`).join("")}</div>
  <div class="lg"><span>${sw("#5ee6d0", "▲")} US carrier / amphib</span><span>${sw("#9fb4ff", "▲")} US escort</span><span>${sw("#5ee6d0", "▴")} Baltic warship</span><span>${sw("#ff9f43", "▴")} Tanker</span><span>${sw("#ff5b2e", "▴")} Watch-flag tanker</span></div>
  <div class="lg">${[["drone"], ["jet"], ["cruise"], ["ballistic"], ["glide"]].map(([k]) => `<span>${sw(THREATS[k][1], "▲")} ${THREATS[k][0]}</span>`).join("")}<span>${sw("#ff7a1a", "┅")} Estimated path</span><span>${sw("#ffc400", "■")} Air-raid alert</span><span>${sw("#ff4d6d", "✸")} Reported strike</span></div>
  <div class="lg"><span>${sw("#c62828", "■")} Russian-held</span><span>${sw("#ff2d40", "■")} Captured by Russia</span><span>${sw("#2f7df6", "■")} Regained by Ukraine</span><span>${sw("#ffd84a", "■")} Now contested</span><span>${sw("#bcaaa4", "■")} Grey zone</span></div>
  <div class="lg"><span>${sw(LINK_COL.conflict, "⟶")} Clash link</span><span>${sw(LINK_COL.military, "⟶")} Military link</span><span>${sw(LINK_COL.tension, "⟶")} Tension link</span></div>
  <div class="lg"><span>${sw("#e9eef2", "★")} US/allied base</span><span>${sw("#ff6b5e", "★")} Russian</span><span>${sw("#ffb000", "★")} Chinese</span><span>${sw("#ffd84a", "◈")} Chokepoint</span></div>`;
}

// ---- popups
function bindPopups() {
  const html = {
    flights: p => { const a = S.flightIdx[p.i]; return `<h5>${esc(a.cs || a.r || a.hex)}</h5><div class="k">${esc(AIR[airClass(a)][0])} · type ${esc(a.t || "unknown")} · reg ${esc(a.r || "–")}</div>
      <div>Altitude ${a.alt === "ground" ? "on ground" : fmt(a.alt) + " ft"} · ${fmt(a.gs)} kt · heading ${fmt(a.trk)}°</div>
      <a href="https://globe.adsb.lol/?icao=${encodeURIComponent(a.hex)}" target="_blank" rel="noopener noreferrer">Track on adsb.lol</a>`; },
    fleet: p => `<h5>${esc(p.name)} (${esc(p.hull)})</h5><div class="k">${esc(SHIP[p.cls]?.[0] || p.cls)} · ${esc(p.region)}</div>
      <div class="k" style="margin-top:4px">Approximate sea-area position from the USNI Fleet Tracker, ${esc(S.data.fleet?.date?.slice(5, 16) || "")}.</div>
      ${S.data.fleet?.link ? `<a href="${safeUrl(S.data.fleet.link)}" target="_blank" rel="noopener noreferrer">Read the tracker</a>` : ""}`,
    baltic: p => `<h5>${esc(p.name)}</h5><div class="k">${p.kind === "naval" ? "Military vessel" : p.kind === "law" ? "Law enforcement" : "Tanker"} · flag ${esc(p.flagName)} · MMSI ${esc(p.mmsi)}</div>
      <div>${fmt(p.sog, 1)} kn · course ${fmt(p.cog)}°${p.dest ? " · to " + esc(p.dest) : ""}</div>${p.watch ? '<div style="color:#ff7b5e;margin-top:4px">Flag often used by Russia-linked "shadow fleet" tankers. This alone proves nothing.</div>' : ""}`,
    ev: p => { const c = S.clusters[p.i]; const names = {conflict:"Armed clash", military:"Military activity", protest:"Protest / unrest", tension:"Interstate tension"};
      return `<h5>${esc(names[c.cat])}: ${esc(c.place)}</h5><div class="k">${fmt(c.reports)} source articles · ${fmt(c.mentions)} mentions · latest ${stampTime(c.last)}${c.countryLevel ? " · located only to country level" : ""}</div>
      ${c.actors.length ? `<div>Actors: ${c.actors.map(esc).join(", ")}</div>` : ""}
      <ul>${c.urls.map(u => `<li><a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70))}</a></li>`).join("")}</ul>`; },
    bases: p => `<h5>${esc(p.name)}</h5><div class="k">${esc(p.op)} · ${esc(p.kind)}</div><div>${esc(p.note)}</div>`,
    zones: p => `<h5>${esc(p.name)}</h5><div class="k">${esc(p.level)} · curated baseline</div><div>${esc(p.note)}</div>`,
    change: p => { const f = S.data.front; const when = `${dmy(f.compare.t)} → ${dmy(f.latest.t)}`;
      const title = p.k === "gained" ? "Captured by Russia" : p.contested >= .5 ? "Left Russian control → now contested" : "Regained by Ukraine";
      return `<h5>${title}</h5><div><b>${fmt(p.km2, 1)} km²</b>${p.place ? ` near ${esc(p.place)}` : ""}</div>
        <div class="k">${when} · DeepStateMap${p.k === "lost" ? ` · ${Math.round(p.contested * 100)}% of it is now grey zone` : ""}</div>`; },
    held: () => { const t = S.data.front?.totals || {}; return `<h5>Russian-held territory</h5><div>${fmt(t.held_km2)} km² in Ukraine, about ${(t.held_km2 / 6035.5).toFixed(1)}% of the country (incl. Crimea)</div><div class="k">DeepStateMap, ${dmy(S.data.front.latest.t)}</div>`; },
    grey: () => `<h5>Contested grey zone</h5><div>Control unclear: active fighting, infiltration or no-man's-land.</div><div class="k">DeepStateMap "unknown status"</div>`,
    threat: p => { const e = S.atk.byId.get(p.id); if (!e) return "";
      const how = {reported: "Direction given in the warning. The path and position are estimates.", linked: "Path guessed by linking this to an earlier warning. It may be a different weapon.", unknown: "The warning names only the target, so no path is drawn."}[e.how];
      return `<h5><span style="color:${THREATS[e.kind]?.[1] || "#fff"}">▲</span> ${esc(e.label)} → ${esc(e.to)}</h5><div>${e.from ? `From ${esc(e.from)} · ` : ""}warned ${hm(e.t)} UTC, ${day(e.t)}</div>
        <div class="k" style="margin-top:4px">${how}${e.area ? " Only a general area was named." : ""}</div><div class="k" style="margin-top:4px">Original: ${esc(e.text)}</div>
        <a href="https://t.me/kpszsu/${encodeURIComponent(e.post)}" target="_blank" rel="noopener noreferrer">Ukrainian Air Force post</a>`; },
    strike: p => { const s = S.atk.strikes[p.i]; return s ? `<h5>Strike reported: ${esc(s.place)}</h5><div>${fmt(s.n)} source articles in 24h</div><div class="k">Air, missile or drone strike, as coded automatically from news. Placed at the named town, not the impact point.</div>
      <ul>${s.urls.map(u => `<li><a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70))}</a></li>`).join("")}</ul>` : ""; },
    il: p => `<h5>${esc(p.threat)}</h5><div>${esc(p.name)}</div><div class="k">${hm(p.t)} UTC, ${day(p.t)} · alert area, not an impact</div>`,
    alert: p => { const a = (S.data.air?.ua || []).find(x => x.iso === p.iso); return `<h5>Air-raid alert: ${esc(p.name)}</h5><div>${a ? (a.mins > 10080 ? "Permanently under alert" : `Active for ${dur(a.mins)}`) : ""}</div><div class="k">In at least part of the region</div>`; },
    assault: () => `<h5>Active assault direction</h5><div>DeepStateMap marks an active Russian direction of attack here.</div>`,
    chokepoints: p => { const w = chokeWatch()[p.i]; return `<h5>${esc(p.name)}</h5><div>${esc(p.note)}</div><div class="k" style="margin-top:4px">Within 500 km, last ${S.range}: ${fmt(w.conflict)} clash and ${fmt(w.military)} military-activity reports · ${fmt(w.navy)} US Navy ships · ${fmt(w.air)} military aircraft</div>`; },
    outages: p => `<h5>Internet outage: ${esc(p.name)}</h5><div>${fmt(p.alerts)} alerts in 24h, ${fmt(p.critical)} critical</div><div class="k">Signals: ${esc(p.sources)} · IODA</div>`,
    risk: p => { const k = (S.countryIdx || {})[p.iso] || {}; const s = REF.sanctions[p.iso];
      return `<h5>${esc(p.name)}</h5><div>Risk score ${fmt(S.riskIdx?.[p.iso] || 0)} / 100</div><div class="k">Last ${S.range}: ${fmt(k.conflict || 0)} clash, ${fmt(k.military || 0)} military, ${fmt(k.tension || 0)} tension, ${fmt(k.protest || 0)} protest reports</div>${s ? `<div style="margin-top:4px;color:#b195f5">Sanctions: ${esc(s[1])}</div>` : ""}`; },
  };
  html.link = p => { const l = S.links[p.i]; if (!l) return "";
    const back = S.links.find(x => x.from === l.to && x.to === l.from);
    const names = {conflict: "clash", military: "military", tension: "tension"};
    return `<h5>${esc(l.fromName)} → ${esc(l.toName)}</h5>
      <div>${fmt(l.reports)} source articles in ${S.range} · mostly ${names[l.main]}</div>
      <div class="bar" style="margin:6px 0 4px">${["conflict", "military", "tension"].map(k => `<i style="width:${l[k] / Math.max(1, l.conflict + l.military + l.tension) * 100}%;background:${LINK_COL[k]}"></i>`).join("")}</div>
      <div class="k">${fmt(l.conflict)} clash · ${fmt(l.military)} military · ${fmt(l.tension)} tension · latest ${stampTime(l.last)}${back ? ` · reverse direction: ${fmt(back.reports)}` : ""}</div>
      <ul>${l.urls.map(u => `<li><a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70))}</a></li>`).join("")}</ul>`; };
  const kinds = {"threat-icons":"threat", "il-alerts":"il", "strike-icons":"strike", "combat":"ev", "front-gained":"change", "front-lost":"change", "front-assaults":"assault", "link-heads":"link", "links-hit":"link", "flights":"flights", "fleet":"fleet", "baltic-naval":"baltic", "baltic-tanker":"baltic", "pulse":"ev", "ev-conflict":"ev", "ev-military":"ev", "ev-protest":"ev", "ev-tension":"ev", "bases":"bases", "zones-core":"zones", "chokepoints":"chokepoints", "outages":"outages"};
  const order = () => Object.keys(kinds).filter(id => map.getLayer(id));
  map.on("click", e => {
    let f = map.queryRenderedFeatures(e.point, {layers: order()})[0], kind = f && kinds[f.layer.id];
    if (!f) { const z = map.queryRenderedFeatures(e.point, {layers: ["front-grey", "front-held"].filter(id => map.getLayer(id))})[0];
      if (z && S.data.front) { new maplibregl.Popup({maxWidth: "340px"}).setLngLat(e.lngLat).setHTML(`<div class="pp">${html[z.layer.id === "front-grey" ? "grey" : "held"]()}</div>`).addTo(map); return; } }
    if (!f) { const z = map.queryRenderedFeatures(e.point, {layers: ["alert-fill"]})[0];
      if (z) { new maplibregl.Popup({maxWidth: "340px"}).setLngLat(e.lngLat).setHTML(`<div class="pp">${html.alert(z.properties)}</div>`).addTo(map); return; } }
    if (!f) { if (!S.on.has("risk") && !S.on.has("sanctions")) return; f = map.queryRenderedFeatures(e.point, {layers: ["risk", "sanctions-fill"]})[0]; if (!f) return; kind = "risk"; }
    new maplibregl.Popup({maxWidth: "340px"}).setLngLat(e.lngLat).setHTML(`<div class="pp">${html[kind](f.properties)}</div>`).addTo(map);
  });
  map.on("mousemove", e => { map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, {layers: order()}).length ? "pointer" : ""; });
}

// ---- loaders
async function loadEvents() {
  const d = await api("/api/events?hours=" + RANGES[S.range], "events");
  if (!d) return;
  S.clusters = d.clusters; S.data.events = d;
  S.countryIdx = Object.fromEntries(d.countries.map(c => [c.iso, c]));
  map.getSource("events")?.setData(fc(d.clusters.map((c, i) => pt(c.lon, c.lat, {cat: c.cat, reports: c.reports, cl: c.countryLevel, i}))));
  const hot = d.clusters.map((c, i) => [c, i]).filter(([c]) => c.cat === "conflict" && !c.countryLevel).sort((a, b) => b[0].reports - a[0].reports).slice(0, 8);
  map.getSource("pulse")?.setData(fc(hot.map(([c, i]) => pt(c.lon, c.lat, {reports: c.reports, i}))));
  const full = d.loaded >= RANGES[S.range] * 4 - 1;
  setStatus("events", full ? "ok" : "wait", full ? "updated " + stampTime(d.newest) : `loading ${d.loaded}/${RANGES[S.range] * 4} files`);
  if (!full) setTimeout(loadEvents, 8000);
  buildLinks(d.links || []);
  // active fighting in the two war theatres: clash / military reports placed below country level
  map.getSource("combat")?.setData(fc(d.clusters.map((c, i) => [c, i]).filter(([c]) => WAR_ISO.has(c.iso) && (c.cat === "conflict" || c.cat === "military") && !c.countryLevel && c.reports >= 2)
    .sort((a, b) => b[0].reports - a[0].reports).slice(0, 60).map(([c, i]) => pt(c.lon, c.lat, {reports: c.reports, i}))));
  computeRisk(); renderBrief(); renderWar();
}

// ---- war fronts: Russia–Ukraine territory (DeepStateMap) and Middle East fighting
const WAR_ISO = new Set(["UKR", "RUS", "ISR", "PSE", "LBN", "SYR", "IRN", "YEM", "IRQ"]);
const ME_ISO = ["ISR", "PSE", "LBN", "SYR", "IRN", "YEM", "IRQ"];
const dmy = t => new Date(t * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short", timeZone: "UTC"});
S.frontDays = 7;
async function loadFront() {
  const d = await api("/api/front?days=" + S.frontDays, "events");
  if (!d || !d.latest) { if (S.tab === "war") $("#p-war").innerHTML = '<p class="empty">Front-line data is unavailable right now.</p>'; return; }
  S.data.front = d;
  const F = [{type: "Feature", geometry: d.held, properties: {k: "held"}}, {type: "Feature", geometry: d.grey, properties: {k: "grey"}}];
  const P = d.attacks.map(([x, y]) => pt(x, y, {k: "assault"}));
  const add = (c, k) => {
    F.push({type: "Feature", geometry: {type: "MultiPolygon", coordinates: c.rects}, properties: {k, km2: c.km2, place: c.place, contested: c.contested || 0}});
    if (c.km2 >= 1) P.push(pt(c.lon, c.lat, {k: "label", side: k === "gained" ? "ru" : (c.contested >= .5 ? "contested" : "ua"), text: `${k === "gained" ? "+" : "−"}${fmt(c.km2, 1)} km²${c.place ? "\n" + c.place : ""}`}));
  };
  d.gained.forEach(c => add(c, "gained")); d.lost.forEach(c => add(c, "lost"));
  map.getSource("front")?.setData(fc(F));
  map.getSource("front-points")?.setData(fc(P));
  renderWar();
}
function renderWar() {
  const f = S.data.front, ev = S.data.events; if (S.tab !== "war") return;
  let h = attackPanel();
  if (f) {
    const t = f.totals, ua = f.lost.filter(c => c.contested < .5).reduce((s, c) => s + c.km2, 0), grey = t.lost_km2 - ua;
    const net = t.gained_km2 - ua, mx = Math.max(1, t.gained_km2, ua, grey);
    const changes = [...f.gained.map(c => ({...c, k: "gained"})), ...f.lost.map(c => ({...c, k: "lost"}))].sort((a, b) => b.km2 - a.km2).slice(0, 8);
    h += `<div class="war-h" style="--rc:#c62828"><h4>Russia–Ukraine front</h4>
      <div class="acts"><button data-fly-front>Show front</button><div class="seg" id="frontDays" role="group" aria-label="Comparison period"><button data-d="7" aria-pressed="${S.frontDays === 7}">7 days</button><button data-d="30" aria-pressed="${S.frontDays === 30}">30 days</button></div></div>
      <small>DeepStateMap ${dmy(f.compare.t)} → ${dmy(f.latest.t)}</small></div>
    <div class="kpis">
      <div class="kpi" style="--c:var(--ru)"><b>+${fmt(t.gained_km2, 1)}</b><span>km² captured by Russia</span></div>
      <div class="kpi" style="--c:var(--ua)"><b>${fmt(ua, 1)}</b><span>km² regained by Ukraine</span></div>
      <div class="kpi" style="--c:var(--held)"><b>${fmt(t.held_km2)}</b><span>km² Russian-held (${(t.held_km2 / 6035.5).toFixed(1)}% of Ukraine)</span></div>
      <div class="kpi" style="--c:var(--conflict)"><b>${fmt(f.attacks.length)}</b><span>active assault directions</span></div>
    </div>
    <div class="tug" title="Change over the period">${[[t.gained_km2, "var(--ru)"], [grey, "#ffd84a"], [ua, "var(--ua)"]].map(([v, c]) => `<i style="width:${v / (t.gained_km2 + t.lost_km2 || 1) * 100}%;background:${c}"></i>`).join("")}</div>
    <div class="tug-l"><span style="color:#ff8a95">Russia +${fmt(t.gained_km2, 1)}</span><span style="color:#ffe27a">now contested ${fmt(grey, 1)}</span><span style="color:#8fb6ff">Ukraine +${fmt(ua, 1)}</span></div>
    <p class="note" style="margin:6px 0 0">Net: ${net > 0 ? `Russia gained ${fmt(net, 1)} km²` : net < 0 ? `Ukraine gained ${fmt(-net, 1)} km²` : "no net change"} over ${f.days} days.</p>
    <div class="sec"><h4>Biggest changes</h4><small>click to zoom</small></div>
    ${changes.length ? changes.map(c => { const side = c.k === "gained" ? ["Russia captured", "var(--ru)"] : c.contested >= .5 ? ["Now contested", "#ffd84a"] : ["Ukraine regained", "var(--ua)"];
      return `<div class="row" data-zoom="${c.lon},${c.lat}"><span><span style="color:${side[1]}">■</span> ${side[0]}${c.place ? ` · near ${esc(c.place)}` : ""}</span><span class="v"><b>${fmt(c.km2, 1)}</b> km²</span>
        <div class="bar"><i style="width:${c.km2 / mx * 100}%;background:${side[1]}"></i></div></div>`; }).join("") : '<p class="empty">No measurable change in this period.</p>'}
    <div class="sec"><h4>Front updates</h4><small>DeepStateMap log</small></div>
    ${f.updates.slice(0, 12).map(u => `<div class="log" style="--c:${/enemy/i.test(u.text) ? "var(--ru)" : /liberat|cleared|repelled/i.test(u.text) ? "var(--ua)" : "var(--line)"}" ${u.lat != null ? `data-zoom="${u.lon},${u.lat}"` : ""}><small>${dmy(u.t)}</small>${esc(u.text)}</div>`).join("") || '<p class="empty">No updates in this period.</p>'}`;
  } else h += '<p class="empty">Loading front-line data…</p>';
  if (ev) {
    const ci = S.countryIdx || {}, rows = ME_ISO.map(iso => ({iso, name: ci[iso]?.name || ({PSE: "Palestine", ISR: "Israel", LBN: "Lebanon", SYR: "Syria", IRN: "Iran", YEM: "Yemen", IRQ: "Iraq"})[iso], c: ci[iso]?.conflict || 0, m: ci[iso]?.military || 0, t: ci[iso]?.tension || 0})).sort((a, b) => (b.c + b.m) - (a.c + a.m));
    const mx = Math.max(1, ...rows.map(r => r.c + r.m + r.t));
    const links = S.links.filter(l => ME_ISO.includes(l.from) || ME_ISO.includes(l.to)).slice(0, 6);
    const rx = /\b(iran|israel|gaza|hezbollah|houthi|lebanon|syria|yemen|irgc|idf|hamas|tehran|red sea)\b/i;
    const heads = (S.data.news?.items || []).filter(i => rx.test(i.title)).slice(0, 6);
    const ua = S.countryIdx?.UKR || {}, ru = S.countryIdx?.RUS || {};
    h += `<div class="sec"><h4>Fighting reported in Ukraine & Russia</h4><small>news, ${S.range}</small></div>
      <div class="row" data-iso="UKR"><span>Ukraine</span><span class="v"><b>${fmt(ua.conflict || 0)}</b> clash · ${fmt(ua.military || 0)} military</span></div>
      <div class="row" data-iso="RUS"><span>Russia</span><span class="v"><b>${fmt(ru.conflict || 0)}</b> clash · ${fmt(ru.military || 0)} military</span></div>
      <div class="war-h" style="--rc:#ff8a3d;margin-top:18px"><h4>Middle East & Iran</h4><div class="acts"><button data-fly-me>Show region</button></div><small>Live fighting from news reports, last ${S.range}</small></div>
      ${rows.map(r => `<div class="row" data-iso="${r.iso}"><span>${esc(r.name)}${REF.sanctions[r.iso] ? ' <span class="tag" style="color:#b195f5">sanctioned</span>' : ""}</span><span class="v"><b>${fmt(r.c)}</b> clash · ${fmt(r.m)} mil · ${fmt(r.t)} tension</span>
        <div class="bar"><i style="width:${r.c / mx * 100}%;background:var(--conflict)"></i><i style="width:${r.m / mx * 100}%;background:var(--military)"></i><i style="width:${r.t / mx * 100}%;background:var(--tension)"></i></div></div>`).join("")}
      <div class="sec"><h4>Who is acting on whom</h4><small>country links</small></div>
      ${links.length ? links.map(l => `<div class="row" data-link="${S.links.indexOf(l)}"><span>${esc(l.fromName)} <span style="color:${LINK_COL[l.main]}">→</span> ${esc(l.toName)}</span><span class="v"><b>${fmt(l.reports)}</b> reports</span></div>`).join("") : '<p class="empty">No links yet.</p>'}
      <div class="sec"><h4>Latest headlines</h4><small>regional outlets</small></div>
      ${heads.length ? heads.map(i => `<div class="news" style="--c:var(--conflict)"><a href="${safeUrl(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="meta"><span>${esc(i.src)}</span><span>${i.ts ? ago(i.ts) : ""}</span></div></div>`).join("") : '<p class="empty">Loading headlines…</p>'}`;
  }
  h += `<p class="note">Front lines: DeepStateMap, a Ukrainian open-source project; treat as one assessment and compare with ISW. Fighting counts come from automated news coding (GDELT) and are indicative only.</p>`;
  $("#p-war").innerHTML = h;
}
$("#p-war").onclick = e => {
  if (e.target.closest("[data-fly-atk]")) { for (const l of ["threats", "airalerts"]) S.on.add(l); applyVisibility(); renderLayers(); map.flyTo({center: [31.5, 48.9], zoom: 5, essential: true}); return; }
  if (e.target.closest("[data-replay]")) { openReplay(); map.flyTo({center: [31.5, 48.9], zoom: 5, essential: true}); return; }
  const d = e.target.closest("[data-d]"); if (d) { S.frontDays = +d.dataset.d; loadFront(); return; }
  if (e.target.closest("[data-fly-front]")) { map.flyTo({center: [36.6, 48.2], zoom: 6, essential: true}); return; }
  if (e.target.closest("[data-fly-me]")) { map.flyTo({center: [45, 30], zoom: 3.8, essential: true}); return; }
  const z = e.target.closest("[data-zoom]"); if (z) { const [lo, la] = z.dataset.zoom.split(",").map(Number); map.flyTo({center: [lo, la], zoom: +z.dataset.z || 10, essential: true}); return; }
  $("#p-brief").onclick(e);   // country rows and links behave as in the Brief tab
};

// ---- country-to-country links (threat-map style arcs)
// Arc from country A to country B along the great circle, bowed to the left of travel
// so that A->B and B->A arcs sit side by side instead of on top of each other.
function arcPath(a, b, n = 72) {
  const r = Math.PI / 180, v = ([lo, la]) => [Math.cos(la * r) * Math.cos(lo * r), Math.cos(la * r) * Math.sin(lo * r), Math.sin(la * r)];
  const A = v(a), B = v(b), dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), w = Math.acos(dot);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s1 = w ? Math.sin((1 - t) * w) / Math.sin(w) : 1 - t, s2 = w ? Math.sin(t * w) / Math.sin(w) : t;
    const x = s1 * A[0] + s2 * B[0], y = s1 * A[1] + s2 * B[1], z = s1 * A[2] + s2 * B[2];
    pts.push([Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r]);
  }
  for (let i = 1; i < pts.length; i++) { while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360; while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360; }
  const dx = pts[n][0] - pts[0][0], dy = pts[n][1] - pts[0][1], len = Math.hypot(dx, dy) || 1, bow = Math.min(18, len * .16);
  return pts.map(([x, y], i) => { const k = Math.sin(Math.PI * i / n) * bow; return [x - dy / len * k, y + dx / len * k]; });
}
S.links = []; S.linkAnim = [];
function buildLinks(links) {
  const lp = Object.fromEntries((S.world?.features || []).map(f => [f.properties.iso, [f.properties.lx, f.properties.ly]]));
  S.links = links.filter(l => lp[l.from] && lp[l.to]);
  const feats = S.links.map((l, i) => ({type: "Feature", geometry: {type: "LineString", coordinates: arcPath(lp[l.from], lp[l.to])}, properties: {i, main: l.main, reports: l.reports}}));
  map.getSource("links")?.setData(fc(feats));
  const ends = {};
  for (const l of S.links) for (const c of [l.from, l.to]) ends[c] = (ends[c] || 0) + l.reports;
  map.getSource("link-ends")?.setData(fc(Object.entries(ends).map(([c, n]) => pt(lp[c][0], lp[c][1], {n}))));
  // animate the strongest links; each gets its own speed and starting phase
  S.linkAnim = feats.slice(0, 28).map((f, i) => ({i, path: f.geometry.coordinates, main: f.properties.main,
    period: 2600 + 1800 * (1 - Math.min(1, f.properties.reports / 30)) + (i % 5) * 140, phase: (i * 0.618) % 1}));
}
function linkFrame(now) {
  const comets = {conflict: [], military: [], tension: []}, points = [];
  for (const a of S.linkAnim) {
    const p = ((now / a.period) + a.phase) % 1, n = a.path.length - 1;
    if (p < .8) {                                   // in flight
      const head = p / .8 * n, tail = Math.max(0, head - n * .3);
      const seg = [];
      for (let k = Math.floor(tail); k <= Math.floor(head); k++) seg.push(a.path[k]);
      const h0 = a.path[Math.floor(head)], h1 = a.path[Math.min(n, Math.floor(head) + 1)], f = head % 1;
      const hp = [h0[0] + (h1[0] - h0[0]) * f, h0[1] + (h1[1] - h0[1]) * f];
      seg.push(hp);
      if (seg.length > 1) comets[a.main].push({type: "Feature", geometry: {type: "LineString", coordinates: seg}, properties: {}});
      points.push(pt(hp[0], hp[1], {t: "head", main: a.main, i: a.i}));
    } else {                                        // impact ripple at the target
      const q = (p - .8) / .2;
      points.push(pt(a.path[n][0], a.path[n][1], {t: "impact", main: a.main, r: 4 + 22 * q, a: 1 - q}));
    }
  }
  for (const c of Object.keys(comets)) map.getSource("comet-" + c)?.setData(fc(comets[c]));
  map.getSource("link-points")?.setData(fc(points));
}
let lastLinkFrame = 0;
function linkLoop(now) {
  requestAnimationFrame(linkLoop);
  if (REDUCED || !S.on.has("links") || !S.linkAnim.length || document.hidden || now - lastLinkFrame < 33) return;  // ~30 fps
  lastLinkFrame = now;
  linkFrame(now);
}
requestAnimationFrame(linkLoop);
async function loadFlights() {
  const d = await api("/api/flights", "flights");
  if (!d) return;
  S.flightIdx = d.ac; S.data.flights = d;
  const seen = new Set();
  for (const a of d.ac) {
    seen.add(a.hex);
    const t = S.trails[a.hex] || (S.trails[a.hex] = []), last = t[t.length - 1];
    if (!last || last[0] !== a.lon || last[1] !== a.lat) t.push([a.lon, a.lat]);
    if (t.length > 12) t.shift();
  }
  for (const h of Object.keys(S.trails)) if (!seen.has(h)) delete S.trails[h];
  map.getSource("flights")?.setData(fc(d.ac.map((a, i) => pt(a.lon, a.lat, {trk: a.trk, k: airClass(a), i}))));
  map.getSource("trails")?.setData(fc(d.ac.filter(a => S.trails[a.hex]?.length > 1 && Math.abs(S.trails[a.hex][0][0] - a.lon) < 30).map(a => ({type: "Feature", geometry: {type: "LineString", coordinates: S.trails[a.hex]}, properties: {k: airClass(a)}}))));
  setStatus("flights", "ok", `${d.ac.length} aircraft`);
  renderBrief();
}
async function loadFleet() {
  const d = await api("/api/fleet", "fleet");
  if (!d) return;
  S.data.fleet = d;
  map.getSource("fleet")?.setData(fc(d.ships.map(s => pt(s.lon, s.lat, s))));
  setStatus("fleet", "ok", `${d.ships.length} ships · ${(d.date || "").slice(5, 16)}`);
  renderBrief();
}
async function loadBaltic() {
  const d = await api("/api/baltic", "baltic");
  if (!d) return;
  for (const s of d.ships) { s.flagName = MID[s.flag] || "MID " + s.flag; s.watch = s.kind === "tanker" && WATCH_FLAGS.has(s.flagName); }
  S.data.baltic = d;
  map.getSource("baltic")?.setData(fc(d.ships.map(s => pt(s.lon, s.lat, s))));
  setStatus("baltic", "ok", `${d.ships.length} ships`);
  renderBrief();
}
async function loadOutages() {
  const d = await api("/api/outages", "outages");
  if (!d || !S.world) return;
  S.data.outages = d;
  const by2 = Object.fromEntries(S.world.features.map(f => [f.properties.iso2, f.properties]));
  map.getSource("outages")?.setData(fc(d.countries.filter(c => by2[c.iso2]).map(c => pt(by2[c.iso2].lx, by2[c.iso2].ly, {name: c.name, alerts: c.alerts, critical: c.critical, sources: c.sources.join(", ")}))));
  setStatus("outages", "ok", `${d.countries.length} countries`);
  computeRisk(); renderBrief();
}
async function loadMarkets() {
  const [m, f] = await Promise.all([api("/api/markets", "markets"), api("/api/fx", "fx")]);
  if (m) { S.data.markets = m; setStatus("markets", "ok"); }
  if (f) { S.data.fx = f; setStatus("fx", "ok", "ECB " + f.date); }
  renderMarkets(); renderBrief(); renderTicker();
}
async function loadNews() {
  const d = await api("/api/news", "news");
  if (d) { S.data.news = d; setStatus("news", "ok", `${d.items.length} headlines`); renderNews(); renderTicker(); }
}

// ---- risk index: curated baseline blended with live report volume and outages
function computeRisk() {
  if (!S.world || !map.getSource("world")) return;
  const crit = Object.fromEntries((S.data.outages?.countries || []).map(c => [c.iso2, c.critical]));
  S.riskIdx = {};
  for (const f of S.world.features) {
    const p = f.properties, k = S.countryIdx?.[p.iso] || {};
    const live = (k.conflict || 0) + .5 * (k.military || 0) + .25 * (k.tension || 0);
    const liveScore = Math.min(1, Math.log10(1 + live) / Math.log10(1 + 120 * RANGES[S.range] / 24));
    const r = Math.min(100, Math.round(.6 * (REF.baseline[p.iso] || 8) + 35 * liveScore + (crit[p.iso2] ? 6 : 0)));
    S.riskIdx[p.iso] = r;
    map.setFeatureState({source: "world", id: f.id}, {risk: r});
  }
}
function km(a, b, c, d) { const R = 6371, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function chokeWatch() {
  return REF.chokepoints.map(([n, la, lo]) => {
    const w = {name: n, la, lo, conflict: 0, military: 0, navy: 0, air: 0};
    for (const c of S.clusters || []) if ((c.cat === "conflict" || c.cat === "military") && !c.countryLevel && km(la, lo, c.lat, c.lon) < 500) w[c.cat] += c.reports;
    for (const s of S.data.fleet?.ships || []) if (km(la, lo, s.lat, s.lon) < 500) w.navy++;
    for (const a of S.flightIdx || []) if (km(la, lo, a.lat, a.lon) < 500) w.air++;
    return w;
  });
}

// ---- charts
function arc(cx, cy, r, a0, a1) { const p = a => [cx + r * Math.cos(a), cy + r * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; }
function gauge(v) {
  const a = Math.PI * (1 + v / 100), cx = 75, cy = 80, r = 62;
  const bands = [[0, 40, "#3ecf8e"], [40, 60, "#ffd84a"], [60, 75, "#ff8a3d"], [75, 100, "#e8251a"]];
  const word = v < 40 ? "Calm" : v < 60 ? "Elevated" : v < 75 ? "High" : "Severe";
  return `<svg viewBox="0 0 150 96" role="img" aria-label="Global tension index ${v} of 100, ${word}">
    ${bands.map(([s, e, c]) => `<path d="${arc(cx, cy, r, Math.PI * (1 + s / 100) + .02, Math.PI * (1 + e / 100) - .02)}" stroke="${c}" stroke-width="10" fill="none" opacity=".9"/>`).join("")}
    <line x1="${cx}" y1="${cy}" x2="${(cx + (r - 14) * Math.cos(a)).toFixed(1)}" y2="${(cy + (r - 14) * Math.sin(a)).toFixed(1)}" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="5" fill="#fff"/>
    <text x="${cx}" y="${cy - 18}" text-anchor="middle" fill="#fff" font-family="Inter Tight" font-weight="700" font-size="22">${v}</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#9aa4ad" font-size="11">${word}</text></svg>`;
}
function drawTimeline() {
  const s = $("#tl"); if (!s) return;
  const W = s.clientWidth, H = s.clientHeight, tl = S.data.events?.timeline || [];
  if (!W || !tl.length) return;
  const cats = ["conflict", "military", "tension", "protest"].filter(c => c !== "protest" || S.on.has("protest"));
  const max = Math.max(1, ...tl.map(b => cats.reduce((t, c) => t + b[c], 0)));
  const pad = 18, bw = (W - 4) / tl.length;
  let g = "";
  tl.forEach((b, i) => {
    let y = H - pad;
    for (const c of cats) { const h = b[c] / max * (H - pad - 6); if (h > 0) { g += `<rect x="${(2 + i * bw + 1).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="${css("--" + c)}" rx="1"/>`; y -= h; } }
    if (W > 260 && i % 6 === 0) g += `<text x="${(2 + i * bw).toFixed(1)}" y="${H - 4}" fill="#9aa4ad" font-size="10">${b.hour.slice(8, 10)}:00</text>`;
  });
  s.innerHTML = g + `<line x1="0" x2="${W}" y1="${H - pad}" y2="${H - pad}" stroke="#2f353c"/>`;
}
const tlObs = new ResizeObserver(drawTimeline);
function donut(parts) {
  const tot = parts.reduce((s, p) => s + p[1], 0) || 1, C = 2 * Math.PI * 40; let off = 0;
  return `<svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="40" fill="none" stroke="#252a30" stroke-width="16"/>${parts.map(([, v, c]) => { const l = v / tot * C; const s = `<circle cx="55" cy="55" r="40" fill="none" stroke="${c}" stroke-width="16" stroke-dasharray="${l.toFixed(1)} ${(C - l).toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}" transform="rotate(-90 55 55)"/>`; off += l; return s; }).join("")}
    <text x="55" y="56" text-anchor="middle" fill="#fff" font-family="Inter Tight" font-weight="700" font-size="20">${fmt(tot)}</text><text x="55" y="72" text-anchor="middle" fill="#9aa4ad" font-size="10">airborne</text></svg>`;
}

// ---- brief
function renderBrief() {
  const d = S.data.events; if (!d || S.tab !== "brief") return;
  const b = map.getBounds();
  const lp = Object.fromEntries((S.world?.features || []).map(f => [f.properties.iso, [f.properties.lx, f.properties.ly]]));
  const ranked = d.countries.filter(c => lp[c.iso] && b.contains(lp[c.iso])).map(c => ({...c, score: c.conflict + c.military * .5 + c.tension * .25})).sort((a, b) => b.score - a.score).slice(0, 8);
  const tot = k => d.clusters.reduce((s, c) => s + (c.cat === k ? c.reports : 0), 0);
  const fleet = S.data.fleet?.ships || [], baltic = S.data.baltic?.ships || [];
  S.counts = {conflict: tot("conflict"), milEvents: tot("military"), protest: tot("protest"), tension: tot("tension"), flights: S.flightIdx?.length, fleet: fleet.length,
    baltic: baltic.filter(s => s.kind !== "tanker").length, tankers: baltic.filter(s => s.kind === "tanker").length, bases: REF.bases.length, zones: REF.zones.length, chokepoints: REF.chokepoints.length, sanctions: Object.keys(REF.sanctions).length, outages: S.data.outages?.countries.length};
  renderLayers();
  const risks = Object.values(S.riskIdx || {}).sort((a, b) => b - a).slice(0, 15);
  const tix = risks.length ? Math.round(risks.reduce((s, v) => s + v, 0) / risks.length) : 0;
  const top = ranked[0], max = Math.max(1, ...ranked.map(r => r.conflict + r.military + r.tension));
  const q = s => (S.data.markets?.quotes || []).find(x => x.sym === s), brent = q("BZ=F");
  const carriers = fleet.filter(s => s.cls === "carrier");
  const roles = Object.entries(AIR).map(([k, [n, c]]) => [n, (S.flightIdx || []).filter(a => airClass(a) === k).length, c]).filter(p => p[1]);
  const regions = {}; for (const s of fleet) (regions[s.region] = regions[s.region] || []).push(s);
  const watch = chokeWatch().sort((a, b) => (b.conflict + b.military + b.navy * 5) - (a.conflict + a.military + a.navy * 5)).slice(0, 5);
  const tankers = baltic.filter(s => s.kind === "tanker"), wt = tankers.filter(s => s.watch);
  const out = (S.data.outages?.countries || []).slice(0, 5);
  $("#p-brief").innerHTML = `
    <div class="top"><div class="gauge">${gauge(tix)}</div>
      <p class="finding">${top ? `${esc(top.name)} leads this view with ${fmt(top.conflict)} clash reports in ${S.range}` : "No clash reports in this view yet"}<small>Tension index: average risk of the 15 highest-risk countries (curated baseline + live reports).</small></p></div>
    <div class="kpis">
      <div class="kpi" style="--c:var(--conflict)"><b>${fmt(S.counts.conflict)}</b><span>clash reports, ${S.range}</span></div>
      <div class="kpi" style="--c:var(--military)"><b>${fmt(S.counts.flights)}</b><span>military aircraft airborne</span></div>
      <div class="kpi" style="--c:var(--navy)"><b>${fmt(carriers.length)}</b><span>US carriers deployed</span></div>
      <div class="kpi" style="--c:var(--choke)"><b>${brent?.price ? "$" + fmt(brent.price, 2) : "–"}</b><span>Brent <span class="${brent?.day > 0 ? "upc" : "dnc"}">${pct(brent?.day)}</span> today</span></div>
    </div>
    <div class="sec"><h4>Activity by hour</h4><small>new source articles, UTC</small></div>
    <div class="fig"><svg id="tl" role="img" aria-label="Hourly report counts by category"></svg></div>
    <div class="keys" style="grid-template-columns:repeat(4,auto);justify-content:start;gap:3px 12px;margin-top:4px"><span><i style="background:var(--conflict)"></i>Clashes</span><span><i style="background:var(--military)"></i>Military</span><span><i style="background:var(--tension)"></i>Tension</span>${S.on.has("protest") ? '<span><i style="background:var(--protest)"></i>Protests</span>' : ""}</div>
    <div class="sec"><h4>Hotspots in view</h4><small>clash · military · tension</small></div>
    ${ranked.length ? ranked.map(r => `<div class="row" data-iso="${esc(r.iso)}"><span>${esc(r.name)}${REF.sanctions[r.iso] ? ' <span class="tag" style="color:#b195f5">sanctioned</span>' : ""}</span><span class="v"><b>${fmt(r.conflict)}</b> · ${fmt(r.military)} · ${fmt(r.tension)}</span>
      <div class="bar"><i style="width:${r.conflict / max * 100}%;background:var(--conflict)"></i><i style="width:${r.military / max * 100}%;background:var(--military)"></i><i style="width:${r.tension / max * 100}%;background:var(--tension)"></i></div></div>`).join("") : '<p class="empty">Nothing reported in this view.</p>'}
    <div class="sec"><h4>Country-to-country links</h4><small>who acts on whom, ${S.range}</small></div>
    ${S.links.length ? S.links.slice(0, 8).map((l, i) => { const t = Math.max(1, l.conflict + l.military + l.tension);
      return `<div class="row" data-link="${i}"><span>${esc(l.fromName)} <span style="color:${LINK_COL[l.main]}">→</span> ${esc(l.toName)}</span><span class="v"><b>${fmt(l.reports)}</b> reports</span>
      <div class="bar">${["conflict", "military", "tension"].map(k => `<i style="width:${l[k] / t * 100}%;background:${LINK_COL[k]}"></i>`).join("")}</div></div>`; }).join("") : '<p class="empty">No links with 3+ reports yet.</p>'}
    <div class="sec"><h4>Military aircraft by role</h4><small>ADS-B, live</small></div>
    <div class="donut">${donut(roles)}<div class="keys">${roles.map(([n, v, c]) => `<span><i style="background:${c}"></i>${esc(n)}<em>${fmt(v)}</em></span>`).join("")}</div></div>
    <div class="sec"><h4>US Navy deployments</h4><small>USNI, ${esc((S.data.fleet?.date || "").slice(5, 16))}</small></div>
    ${Object.entries(regions).sort((a, b) => b[1].length - a[1].length).map(([r, ss]) => `<div class="row" data-ll="${ss[0].lon},${ss[0].lat}"><span>${esc(r)}</span><span class="v"><b>${ss.length}</b> ships</span>
      <div class="fleet">${ss.filter(s => ["carrier", "amphib"].includes(s.cls)).map(s => `<span class="cv">${esc(s.name.replace(/^USS /, ""))}</span>`).join("")}${ss.filter(s => !["carrier", "amphib"].includes(s.cls)).length ? `<span>+${ss.filter(s => !["carrier", "amphib"].includes(s.cls)).length} escorts</span>` : ""}</div></div>`).join("") || '<p class="empty">Loading fleet…</p>'}
    <div class="sec"><h4>Baltic watch</h4><small>live AIS</small></div>
    <div class="row" data-ll="24,59.6"><span>Warships and patrol</span><span class="v"><b>${fmt(S.counts.baltic)}</b></span></div>
    <div class="row" data-ll="27,59.9"><span>Oil tankers · ${fmt(wt.length)} on watch flags</span><span class="v"><b>${fmt(tankers.length)}</b></span>
      <div class="bar"><i style="width:${tankers.length ? wt.length / tankers.length * 100 : 0}%;background:#ff5b2e"></i><i style="width:${tankers.length ? (1 - wt.length / tankers.length) * 100 : 0}%;background:var(--tanker)"></i></div></div>
    <div class="sec"><h4>Chokepoint watch</h4><small>within 500 km</small></div>
    ${watch.map(w => `<div class="row" data-ll="${w.lo},${w.la}"><span>${esc(w.name)}</span><span class="v"><b>${fmt(w.conflict)}</b> clash · ${fmt(w.navy)} USN · ${fmt(w.air)} aircraft</span></div>`).join("")}
    <div class="sec"><h4>Internet outages</h4><small>IODA, 24h</small></div>
    ${out.length ? out.map(o => `<div class="row" data-iso2="${esc(o.iso2)}"><span>${esc(o.name)}</span><span class="v"><b>${fmt(o.critical)}</b> critical / ${fmt(o.alerts)}</span></div>`).join("") : '<p class="empty">No outage alerts.</p>'}`;
  tlObs.disconnect(); tlObs.observe($("#tl"));
}
$("#p-brief").onclick = e => {
  const r = e.target.closest(".row"); if (!r || !S.world) return;
  if (r.dataset.ll) { const [lo, la] = r.dataset.ll.split(",").map(Number); map.flyTo({center: [lo, la], zoom: 5, essential: true}); return; }
  if (r.dataset.link) {   // frame both countries of the link
    const l = S.links[+r.dataset.link], p = iso => S.world.features.find(x => x.properties.iso === iso)?.properties;
    const a = p(l?.from), b = p(l?.to); if (!a || !b) return;
    if (!S.on.has("links")) { S.on.add("links"); applyVisibility(); }
    map.fitBounds([[Math.min(a.lx, b.lx), Math.min(a.ly, b.ly)], [Math.max(a.lx, b.lx), Math.max(a.ly, b.ly)]], {padding: 80, maxZoom: 5, essential: true});
    return;
  }
  const f = r.dataset.iso ? S.world.features.find(x => x.properties.iso === r.dataset.iso) : S.world.features.find(x => x.properties.iso2 === r.dataset.iso2);
  if (f) map.flyTo({center: [f.properties.lx, f.properties.ly], zoom: 4.5, essential: true});
};

// ---- markets
function spark(v, up) {
  if (!v || v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), sp = hi - lo || 1, c = up ? "#3ecf8e" : "#ff6b5e";
  const pts = v.map((x, i) => `${(i / (v.length - 1) * 100).toFixed(1)},${(24 - (x - lo) / sp * 21).toFixed(1)}`);
  return `<svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,26 ${pts.join(" ")} 100,26" fill="${c}" opacity=".14"/><polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function heat(d) { if (d == null) return "#252a30"; const a = Math.min(1, Math.abs(d) / 3) * .75 + .12; return d >= 0 ? `rgba(30,150,95,${a})` : `rgba(200,45,35,${a})`; }
function renderMarkets() {
  const m = S.data.markets, f = S.data.fx;
  const groups = [["Energy", ["energy"]], ["Risk and havens", ["risk", "haven", "rates", "fx"]], ["Defense and shipping", ["defense", "shipping"]], ["Food and metals", ["food", "industry"]]];
  let h = "";
  if (m) {
    h += `<div class="sec" style="margin-top:0"><h4>Today's moves</h4><small>colour = daily change</small></div><div class="tiles">${m.quotes.filter(q => !q.error).map(q => `<div class="tile" style="background:${heat(q.day)}"><small>${esc(q.name)}</small><b>${fmt(q.price, q.price < 100 ? 2 : 0)}</b><span>${pct(q.day)}</span></div>`).join("")}</div>`;
    h += groups.map(([g, ks]) => `<div class="sec"><h4>${g}</h4><small>1 month</small></div>` + m.quotes.filter(q => ks.includes(q.group)).map(q => q.error ? `<div class="q"><span class="nm">${esc(q.name)}</span><span></span><span class="px">–</span></div>` :
      `<div class="q"><span class="nm">${esc(q.name)}<small>${esc(q.unit)} · month ${pct(q.month)}</small></span>${spark(q.spark, q.month >= 0)}<span class="px">${fmt(q.price, q.price < 100 ? 2 : 0)}<small class="${q.day >= 0 ? "upc" : "dnc"}">${pct(q.day)}</small></span></div>`).join("")).join("");
  } else h += '<p class="empty">Markets unavailable.</p>';
  if (f) {
    const mx = Math.max(1, ...f.rates.map(r => Math.abs(r.month)));
    h += `<div class="sec"><h4>Currencies vs US dollar, 1 month</h4><small>ECB ${esc(f.date)}</small></div>` + f.rates.map(r => {
      const w = Math.abs(r.month) / mx * 50, weak = r.month > 0;
      return `<div class="fx"><b>${esc(r.ccy)}</b><div class="track"><i style="${weak ? `left:50%` : `right:50%`};width:${w}%;background:${weak ? "#ff6b5e" : "#3ecf8e"}"></i></div><span class="r ${weak ? "dnc" : "upc"}">${weak ? "weaker" : "stronger"} ${Math.abs(r.month).toFixed(1)}%</span></div>`; }).join("") +
      `<p class="note" style="margin:8px 0 0">Bars to the right: currency lost value against the dollar. Rouble not published by the ECB since 2022.</p>`;
  }
  h += `<p class="note">Prices: Yahoo Finance, delayed. FX: ECB reference rates.</p>`;
  $("#p-markets").innerHTML = h;
}

// ---- ticker
function renderTicker() {
  const m = (S.data.markets?.quotes || []).filter(q => !q.error), n = (S.data.news?.items || []).slice(0, 10);
  if (!m.length && !n.length) return;
  const items = [...m.map(q => `<span class="it"><b>${esc(q.name)}</b>${fmt(q.price, q.price < 100 ? 2 : 0)} <span class="${q.day >= 0 ? "upc" : "dnc"}">${q.day >= 0 ? "▲" : "▼"} ${pct(q.day)}</span></span>`),
    ...n.map(i => `<span class="it hl">${esc(i.src)}: ${esc(i.title)}</span>`)];
  $("#tick").innerHTML = items.join("") + items.join("");
}

// ---- news
const TAGS = [["all", "All"], ["military", "Military"], ["geopolitics", "Geopolitics"], ["economy", "Economy"]];
const TAGC = {military: "var(--military)", geopolitics: "var(--tension)", economy: "var(--choke)"};
$("#newsChips").innerHTML = TAGS.map(([k, n]) => `<button class="chip" data-t="${k}" aria-pressed="${k === "all"}">${n}</button>`).join("");
$("#newsChips").onclick = e => { const k = e.target.dataset.t; if (!k) return; S.newsTag = k; document.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", c.dataset.t === k)); renderNews(); };
$("#newsQ").oninput = renderNews;
function ago(ts) { const m = Math.round((Date.now() / 1000 - ts) / 60); return m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; }
// continent -> [accent colour, map centre lon, lat, zoom]
const CONTINENTS = {"Africa": ["#f2a516", 20, 4, 2.6], "Asia": ["#ff6b5e", 105, 28, 2.4], "Europe": ["#3fb8e6", 15, 50, 3.3], "Middle East": ["#ff8a3d", 44, 28, 3.6],
  "North America": ["#9fb4ff", -100, 42, 2.4], "Latin America": ["#3ecf8e", -65, -12, 2.4], "Oceania": ["#5ee6d0", 150, -25, 2.8], "Specialist": ["#d5dbe0"]};
S.newsMode = "continent";
$("#newsMode").onclick = e => { const m = e.target.dataset.m; if (!m) return; S.newsMode = m; document.querySelectorAll("#newsMode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.m === m)); renderNews(); };
const initials = n => n.replace(/^The /, "").split(/[\s-]+/).filter(w => /^[A-Z0-9]/.test(w)).map(w => w[0]).join("").slice(0, 3) || n[0];
const topicDot = i => TAGC[["military", "economy", "geopolitics"].find(t => i.tags.includes(t))] || "var(--dim)";
function renderNews() {
  const d = S.data.news; if (!d) return;
  const q = $("#newsQ").value.trim().toLowerCase();
  const match = i => (S.newsTag === "all" || i.tags.includes(S.newsTag)) && (!q || (i.title + " " + i.desc).toLowerCase().includes(q));
  const items = d.items.filter(match);
  if (S.newsMode === "latest") {
    $("#newsList").innerHTML = items.length ? items.slice(0, 100).map(i => `<div class="news" style="--c:${TAGC[i.tags.find(t => TAGC[t])] || "var(--line)"}"><a href="${safeUrl(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a>
      <div class="meta"><span>${esc(i.src)}</span><span style="color:${CONTINENTS[i.region]?.[0] || "var(--dim)"}">${esc(i.region)}</span><span>${i.ts ? ago(i.ts) : ""}</span>${i.tags.map(t => `<span class="tag" style="color:${TAGC[t] || "var(--dim)"}">${esc(t)}</span>`).join("")}</div></div>`).join("") : '<p class="empty">No headlines match.</p>';
    return;
  }
  const day = Date.now() / 1000 - 86400;
  const conts = Object.keys(CONTINENTS).map(c => {
    const outs = (d.outlets || []).filter(o => o.region === c).map(o => ({...o, items: items.filter(i => i.src === o.name)}));
    const all = items.filter(i => i.region === c);
    return {c, outs, all, fresh: all.filter(i => i.ts > day).length};
  });
  const jump = `<div class="jump">${conts.map(x => `<button data-jump="${esc(x.c)}" style="--rc:${CONTINENTS[x.c][0]}">${esc(x.c)}<b>${fmt(x.all.length)}</b></button>`).join("")}</div>`;
  $("#newsList").innerHTML = jump + conts.map(({c, outs, all, fresh}) => {
    const [col, lon] = CONTINENTS[c];
    const mix = ["military", "geopolitics", "economy"].map(t => [t, all.filter(i => i.tags.includes(t)).length]);
    const mt = mix.reduce((s, m) => s + m[1], 0) || 1;
    const shown = outs.filter(o => o.items.length || (!q && S.newsTag === "all"));
    return `<section class="cont" id="cont-${esc(c.replace(/\s/g, "-"))}" style="--rc:${col}">
      <div class="cont-h"><h4>${esc(c)}</h4><div class="acts">${LT_REGIONS.includes(c) ? `<button class="watch" data-watch="${esc(c)}">▶ Watch live</button>` : ""}${lon != null ? `<button data-fly="${esc(c)}">Show on map</button>` : ""}</div>
        <small>${outs.length} outlets · ${fmt(fresh)} headlines in 24h · ${outs.filter(o => o.count).length}/${outs.length} feeds live</small>
        <div class="mix" title="Topic mix">${mix.map(([t, n]) => `<i style="width:${n / mt * 100}%;background:${TAGC[t]}"></i>`).join("")}</div></div>
      ${shown.length ? shown.map(o => o.count ? `<div class="outlet"><div class="outlet-h"><span class="logo">${esc(initials(o.name))}</span><b>${esc(o.name)}<small>${esc(o.country)}${o.lang !== "en" ? " · in " + (o.lang === "es" ? "Spanish" : o.lang === "pt" ? "Portuguese" : esc(o.lang)) : ""}</small></b><span class="ago">${o.latest ? "updated " + ago(o.latest) : ""}</span></div>
          <ol>${o.items.slice(0, 3).map(i => `<li><i style="background:${topicDot(i)}"></i><a href="${safeUrl(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><span class="t">${i.ts ? ago(i.ts).replace(" ago", "") : ""}</span></li>`).join("") || '<li style="color:var(--dim)">No headlines match the filter.</li>'}</ol></div>`
        : `<div class="outlet off"><div class="outlet-h"><span class="logo">${esc(initials(o.name))}</span><b>${esc(o.name)}<small>${esc(o.country)}</small></b></div><ol>Feed unavailable right now.</ol></div>`).join("") : '<p class="empty">No headlines match.</p>'}
    </section>`;
  }).join("");
}
// ---- live TV (North America and Europe)
const LT_REGIONS = ["North America", "Europe"];
const video = $("#ltVideo");
S.lt = {region: "North America", cur: null, hls: null};
async function loadLive() {
  const d = await api("/api/livetv", "news");
  if (d) { S.data.livetv = d; renderLive(); }
}
function renderLive() {
  const chs = (S.data.livetv?.channels || []).filter(c => c.region === S.lt.region);
  const col = CONTINENTS[S.lt.region][0];
  document.querySelectorAll("#ltRegion button").forEach(b => b.setAttribute("aria-pressed", b.dataset.r === S.lt.region));
  $("#ltChannels").innerHTML = chs.length ? chs.map(c => `<button class="ltc" style="--rc:${col}" data-ch="${esc(c.name)}" aria-pressed="${S.lt.cur === c.name}" ${c.up ? "" : "disabled"}>
    <span class="logo">${esc(initials(c.name))}</span><b>${esc(c.name)}<small>${esc(c.country)}${c.up ? "" : " · offline"}</small></b><i class="st ${c.up ? "" : "down"}" aria-label="${c.up ? "stream up" : "stream down"}"></i></button>`).join("")
    : '<p class="empty">Checking streams…</p>';
}
function stopLive() {
  if (S.lt.hls) { S.lt.hls.destroy(); S.lt.hls = null; }
  video.pause(); video.removeAttribute("src"); video.classList.remove("on"); video.load();
}
function playLive(name) {
  const c = (S.data.livetv?.channels || []).find(x => x.name === name);
  if (!c || !/^https:\/\//.test(c.url)) return;
  stopLive();
  S.lt.cur = name; renderLive();
  const over = $("#ltOver"), tag = $("#ltTag");
  over.hidden = false; over.innerHTML = `<span>Tuning in to ${esc(c.name)}…</span>`;
  tag.hidden = false; tag.innerHTML = `<b>LIVE</b>${esc(c.name)} · ${esc(c.country)}`;
  const fail = () => { over.hidden = false; over.innerHTML = `<span>${esc(c.name)} isn't playing here right now (it may be geo-restricted or between broadcasts).</span><a href="${safeUrl(c.site)}" target="_blank" rel="noopener noreferrer">Watch on the official site</a>`; };
  const start = () => { video.classList.add("on"); video.muted = false; video.play().then(() => over.hidden = true).catch(() => { video.muted = true; video.play().then(() => over.hidden = true).catch(fail); }); };
  if (window.Hls && Hls.isSupported()) {
    const h = S.lt.hls = new Hls({maxBufferLength: 20, liveSyncDurationCount: 3});
    h.on(Hls.Events.MANIFEST_PARSED, start);
    h.on(Hls.Events.ERROR, (ev, d) => { if (d.fatal) { h.destroy(); if (S.lt.hls === h) S.lt.hls = null; fail(); } });
    h.loadSource(c.url); h.attachMedia(video);
  } else if (video.canPlayType("application/vnd.apple.mpegurl")) { video.src = c.url; video.addEventListener("loadedmetadata", start, {once: true}); video.addEventListener("error", fail, {once: true}); }
  else fail();
}
$("#ltRegion").onclick = e => { const r = e.target.dataset.r; if (!r) return; S.lt.region = r; renderLive(); };
$("#ltChannels").onclick = e => { const b = e.target.closest("[data-ch]"); if (b && !b.disabled) playLive(b.dataset.ch); };

$("#newsList").onclick = e => {
  const w = e.target.closest("[data-watch]");
  if (w) { S.lt.region = w.dataset.watch; renderLive(); $("#livetv").scrollIntoView({behavior: REDUCED ? "auto" : "smooth", block: "start"}); return; }
  const j = e.target.closest("[data-jump]"), f = e.target.closest("[data-fly]");
  if (j) document.getElementById("cont-" + j.dataset.jump.replace(/\s/g, "-"))?.scrollIntoView({behavior: REDUCED ? "auto" : "smooth", block: "start"});
  if (f) { const [, lon, lat, z] = CONTINENTS[f.dataset.fly]; map.flyTo({center: [lon, lat], zoom: z, essential: true}); }
};

// ---- missile and drone attacks
const hm = t => new Date(t * 1000).toISOString().slice(11, 16);
const day = t => new Date(t * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short", timeZone: "UTC"});
const dur = m => m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} days`;
const nowS = () => Date.now() / 1000;
S.atk = {events: [], strikes: [], byId: new Map(), replay: false, playing: false, T: 0, speed: 600, hours: 24, lo: 0, hi: 1, last: 0, sig: ""};
async function loadAttacks() {
  const d = await api("/api/attacks?hours=" + S.atk.hours, "attacks");
  if (!d || !Array.isArray(d.events)) return;
  S.atk.events = d.events; S.atk.strikes = d.strikes || []; S.atk.byId = new Map(d.events.map(e => [e.id, e])); S.data.attacks = d;
  const stale = !d.ok || nowS() - d.ok > 300;
  setStatus("attacks", stale || !d.filled ? "wait" : "ok", stale ? "waiting for channel" : `${d.events.filter(e => e.t > nowS() - 86400).length} warnings in 24h${d.filled ? "" : ", loading"}`);
  if (S.atk.replay) drawReplay(); else showStrikes();
  renderWar();
  if (!d.filled) setTimeout(loadAttacks, 6000);
}
async function loadAirAlerts() {
  const d = await api("/api/airalerts", "attacks"); if (!d) return;
  S.data.air = d; showAlerts(); renderWar();
}
async function loadRaids() { const d = await api("/api/raids", "attacks"); if (d) { S.data.raids = d; renderWar(); } }
function showAlerts() {
  if (!map.getLayer("alert-fill")) return;
  const d = S.data.air || {}, on = S.atk.replay ? [] : (d.ua || []).map(a => a.iso);      // past alert states are not recorded, so none in a replay
  for (const l of ["alert-fill", "alert-line"]) map.setFilter(l, ["in", ["get", "iso"], ["literal", on]]);
  const T = S.atk.replay ? S.atk.T : nowS(), live = S.atk.replay ? [] : d.il || [];
  const past = (d.ilHistory || []).filter(g => g.t <= T && T - g.t < (S.atk.replay ? 900 : 1800));
  map.getSource("il-alerts")?.setData(fc([...live.map(g => [g, 1]), ...past.map(g => [g, .6])].flatMap(([g, o]) => g.places.map(p => pt(p.lon, p.lat, {name: p.name, threat: g.threat, t: g.t, o})))));
}
function showStrikes() {
  const T = S.atk.T;
  map.getSource("strikes")?.setData(fc(S.atk.strikes.map((s, i) => [s, i]).filter(([s]) => !S.atk.replay || s.times.some(t => t <= T && T - t < 3600)).map(([s, i]) => pt(s.lon, s.lat, {n: s.n, i}))));
}
const fade = () => S.atk.replay ? 240 : 900;      // live: let threats linger, since warnings are not cancelled one by one
const activeAt = T => S.atk.events.filter(e => T >= e.t && T <= e.end + fade());
function attackFrame(T) {
  const lines = [], points = [], wave = REDUCED ? .5 : (performance.now() % 1600) / 1600;
  for (const e of activeAt(T)) {
    const o = T > e.end ? 1 - (T - e.end) / fade() : 1, [bx, by] = e.b, base = {kind: e.kind, o};
    let x = bx, y = by, rot = 0;
    if (e.a) {
      const [ax, ay] = e.a, q = Math.min(1, (T - e.t) / e.dur);
      x = ax + (bx - ax) * q; y = ay + (by - ay) * q;
      rot = Math.atan2((bx - ax) * Math.cos((ay + by) / 2 * Math.PI / 180), by - ay) * 180 / Math.PI;
      if (q < 1) lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [[x, y], e.b]}, properties: {...base, k: "path"}});
      if (q > .01) lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [e.a, [x, y]]}, properties: {...base, k: "trail"}});
    }
    points.push(pt(bx, by, {...base, k: "target", r: (e.area ? 14 : 6) + 10 * wave}));
    points.push(pt(x, y, {...base, k: "icon", id: e.id, img: THREATS[e.kind]?.[2] || "uav", rot, text: `${e.label} → ${e.to}`}));
  }
  map.getSource("threat-lines")?.setData(fc(lines)); map.getSource("threat-points")?.setData(fc(points));
  return points.length / 2;
}
setInterval(() => {
  if (document.hidden || !map.getSource("threat-points")) return;
  const A = S.atk, t = performance.now(), dt = Math.min(1, (t - A.last) / 1000);
  if (!A.playing && t - A.last < (REDUCED ? 2000 : 200)) return;
  A.last = t;
  if (A.replay && A.playing) { A.T += dt * A.speed; if (A.T >= A.hi) { A.T = A.hi; A.playing = false; drawReplay(); } }
  if (S.on.has("threats") || A.replay) attackFrame(A.replay ? A.T : nowS());
  if (A.replay) { moveReplay(); const s = Math.floor(A.T / 300); if (s !== A.sig) { A.sig = s; showStrikes(); showAlerts(); } }
}, 66);

// ---- replay bar
function openReplay() {
  const A = S.atk; A.replay = true; A.playing = true; A.hi = nowS(); A.lo = Math.max(A.hi - A.hours * 3600, S.data.attacks?.oldest || 0); A.T = A.lo; A.sig = "";
  for (const l of ["threats", "strikes"]) S.on.add(l);
  applyVisibility(); renderLayers(); drawReplay(); showAlerts();
}
function closeReplay() { Object.assign(S.atk, {replay: false, playing: false}); $("#replay").className = "hud replay"; $("#replay").innerHTML = '<button id="rpOpen">↺ Replay attacks</button>'; showAlerts(); showStrikes(); attackFrame(nowS()); }
function drawReplay() {
  const A = S.atk, N = 96, bins = Array.from({length: N}, () => ({})), span = A.hi - A.lo || 1;
  for (const e of A.events) { const b = Math.floor((e.t - A.lo) / span * N); if (b >= 0 && b < N) bins[b][e.kind] = (bins[b][e.kind] || 0) + 1; }
  const mx = Math.max(1, ...bins.map(b => Object.values(b).reduce((s, v) => s + v, 0)));
  const bars = bins.map((b, i) => { let y = 44; return Object.entries(b).map(([k, v]) => { const h = v / mx * 42; y -= h; return `<rect x="${i + .1}" y="${y.toFixed(2)}" width=".8" height="${h.toFixed(2)}" fill="${THREATS[k]?.[1] || "#fff"}"/>`; }).join(""); }).join("");
  const el = $("#replay"); el.className = "hud replay on";
  el.innerHTML = `<div class="rp-row"><button class="rp-play" data-rp="play">${A.playing ? "Pause" : "Play"}</button><b id="rpTime"></b>
    ${[[300, "Slow"], [600, "Normal"], [1800, "Fast"]].map(([s, n]) => `<button data-speed="${s}" aria-pressed="${A.speed === s}">${n}</button>`).join("")}
    ${[[24, "24 h"], [72, "3 d"], [336, "14 d"]].map(([s, n]) => `<button data-span="${s}" aria-pressed="${A.hours === s}">${n}</button>`).join("")}<button data-rp="live">Back to live</button></div>
    <div class="rp-track"><svg viewBox="0 0 ${N} 44" preserveAspectRatio="none" aria-hidden="true">${bars}</svg><input type="range" min="0" max="1000" value="0" aria-label="Replay time"><i></i></div>
    <div class="cols-x"><span>${day(A.lo)} ${hm(A.lo)}</span><span>${A.hours > 24 && A.lo > A.hi - A.hours * 3600 + 3600 ? "history grows while the app is in use · " : ""}estimated paths</span><span>${day(A.hi)} ${hm(A.hi)} UTC</span></div>`;
  moveReplay();
}
function moveReplay() {
  const A = S.atk, q = (A.T - A.lo) / (A.hi - A.lo || 1), el = $("#replay"), n = activeAt(A.T).length;
  const t = el.querySelector("#rpTime"); if (!t) return;
  t.textContent = `${day(A.T)} ${hm(A.T)} UTC · ${n} active`;
  el.querySelector(".rp-track i").style.left = `${(q * 100).toFixed(2)}%`;
  const r = el.querySelector("input"); if (document.activeElement !== r || A.playing) r.value = Math.round(q * 1000);
}
$("#replay").onclick = async e => {
  const b = e.target.closest("button"), A = S.atk; if (!b) return;
  if (b.id === "rpOpen") openReplay();
  else if (b.dataset.rp === "live") closeReplay();
  else if (b.dataset.rp === "play") { if (!A.playing && A.T >= A.hi) A.T = A.lo; A.playing = !A.playing; A.last = performance.now(); drawReplay(); }
  else if (b.dataset.speed) { A.speed = +b.dataset.speed; drawReplay(); }
  else if (b.dataset.span) { A.hours = +b.dataset.span; await loadAttacks(); if (A.replay) openReplay(); }
};
$("#replay").oninput = e => { if (e.target.type !== "range") return; const A = S.atk; if (A.playing) { A.playing = false; $("#replay .rp-play").textContent = "Play"; } A.T = A.lo + e.target.value / 1000 * (A.hi - A.lo); A.sig = ""; };

// ---- attack section of the War tab
function attackPanel() {
  const d = S.data.attacks, air = S.data.air, raids = S.data.raids; if (!d) return '<p class="empty">Loading attack warnings…</p>';
  const now = nowS(), ev = d.events.filter(e => e.t > now - 86400), live = ev.filter(e => now <= e.end + 600), last = raids?.nights?.at(-1);
  const hours = Array.from({length: 24}, (_, i) => { const a = now - (24 - i) * 3600, o = {}; for (const e of ev) if (e.t >= a && e.t < a + 3600) o[e.kind] = (o[e.kind] || 0) + 1; return o; });
  const sum = o => Object.values(o).reduce((s, v) => s + v, 0), mx = Math.max(1, ...hours.map(sum));
  const kinds = Object.keys(THREATS).map(k => [k, ev.filter(e => e.kind === k).length]).filter(k => k[1]).sort((a, b) => b[1] - a[1]);
  const nights = raids?.nights || [], nm = Math.max(1, ...nights.map(n => n.drones + n.missiles)), reg = (raids?.history?.regions || []).slice(0, 8);
  const ilh = air?.ilHistory || [], st = S.atk.strikes.slice(0, 7), sm = Math.max(1, ...st.map(s => s.n));
  return `<div class="war-h" style="--rc:#ff7a1a"><h4>Missile & drone attacks</h4><div class="acts"><button data-fly-atk>Show on map</button><button data-replay>Replay 24 h</button></div><small>${d.filled ? "Air Force warnings, live" : "Loading the last 24 hours…"}</small></div>
    <p class="warn">Positions are estimates from public warnings, which can be late, wrong or incomplete. Never use this for safety: follow official alerts.</p>
    <div class="kpis"><div class="kpi" style="--c:var(--threat)"><b>${fmt(live.length)}</b><span>recent threats, Ukraine (about 20 min)</span></div>
      <div class="kpi" style="--c:var(--alert)"><b>${air?.ua ? fmt(air.ua.length) : "–"}</b><span>Ukrainian regions under alert</span></div>
      <div class="kpi" style="--c:var(--strike)"><b>${last ? fmt(last.drones) : "–"}</b><span>drones launched, night to ${last ? esc(last.day.slice(8)) + " " + day(Date.parse(last.day) / 1000).split(" ")[1] : "–"}</span></div>
      <div class="kpi" style="--c:var(--up)"><b>${last ? fmt(last.stopped) : "–"}</b><span>targets stopped that night${last?.hits != null ? `, ${fmt(last.hits)} places hit` : ""}</span></div></div>
    <div class="sec"><h4>Warnings by hour</h4><small>Ukraine, last 24h</small></div>
    <div class="cols">${hours.map(o => `<span title="${sum(o)} warnings">${Object.entries(o).map(([k, v]) => `<i style="height:${v / mx * 100}%;background:${THREATS[k]?.[1] || "#fff"}"></i>`).join("")}</span>`).join("")}</div>
    <div class="cols-x"><span>${hm(now - 86400)}</span><span>${hm(now - 43200)}</span><span>now (UTC)</span></div>
    <div class="keys" style="display:flex;flex-wrap:wrap;gap:3px 12px;margin-top:6px">${kinds.map(([k, n]) => `<span><i style="background:${THREATS[k][1]}"></i>${THREATS[k][0]} ${fmt(n)}</span>`).join("")}</div>
    <div class="sec"><h4>Latest warnings</h4><small>click to zoom</small></div>
    ${ev.slice(-8).reverse().map(e => `<div class="log" style="--c:${THREATS[e.kind]?.[1] || "#fff"}" data-zoom="${+e.b[0]},${+e.b[1]}" data-z="7"><small>${hm(e.t)} UTC${now <= e.end ? " · active" : ""}</small>${esc(e.label)} ${e.from ? `from ${esc(e.from)} ` : ""}→ ${esc(e.to)}</div>`).join("") || '<p class="empty">No warnings in the last 24 hours.</p>'}
    ${nights.length ? `<div class="sec"><h4>Night attacks on Ukraine</h4><small>official tallies</small></div><div class="cols">${nights.map(n => { const tot = n.drones + n.missiles, stop = Math.min(tot, n.stopped); return `<span title="${esc(n.day)}: ${tot} launched, ${n.stopped} stopped"><i style="height:${(tot - stop) / nm * 100}%;background:var(--strike)"></i><i style="height:${stop / nm * 100}%;background:#3b6b57"></i></span>`; }).join("")}</div>
      <div class="cols-x"><span>${day(Date.parse(nights[0].day) / 1000)}</span><span><span style="color:var(--strike)">■</span> not stopped  <span style="color:#5aa585">■</span> stopped · peak ${fmt(nm)}</span><span>${day(Date.parse(last.day) / 1000)}</span></div>
      <p class="note" style="margin:6px 0 0">Claims by the Ukrainian Air Force. Missiles it doesn't count are left out.</p>` : ""}
    ${reg.length ? `<div class="sec"><h4>Time under air-raid alert</h4><small>hours a day, last 30 days</small></div>${reg.map(r => `<div class="row" style="cursor:default"><span>${esc(r.name)}</span><span class="v"><b>${fmt(r.hours, 1)}</b> h</span><div class="bar"><i style="width:${Math.min(100, r.hours / 24 * 100)}%;background:var(--alert)"></i></div></div>`).join("")}` : ""}
    <div class="sec"><h4>Israel alerts</h4><small>rockets and drones</small></div>
    ${!air || air.il == null ? '<p class="empty">Israeli alert feed unavailable.</p>' : air.il.length ? air.il.map(g => `<div class="log" style="--c:var(--ru)" data-zoom="${+g.places[0].lon},${+g.places[0].lat}" data-z="8"><small>ACTIVE NOW</small>${esc(g.threat)}: ${esc(g.places.slice(0, 4).map(p => p.name).join(", "))}${g.n > 4 ? ` and ${g.n - 4} more` : ""}</div>`).join("") : '<p class="empty" style="padding:2px">No active alerts.</p>'}
    ${ilh.slice(0, 5).map(g => `<div class="log" style="--c:${g.kind === "rocket" ? "#ff2d55" : "#ffb020"}" data-zoom="${+g.places[0].lon},${+g.places[0].lat}" data-z="8"><small>${day(g.t)} ${hm(g.t)} UTC</small>${esc(g.threat)}: ${esc(g.places.slice(0, 3).map(p => p.name).join(", "))}${g.n > 3 ? ` and ${g.n - 3} more` : ""}</div>`).join("")}
    <div class="sec"><h4>Strikes in the news</h4><small>both war zones, 24h</small></div>
    ${st.length ? st.map(s => `<div class="row" data-zoom="${+s.lon},${+s.lat}" data-z="6"><span>${esc(s.place.split(",")[0])}${s.place === "Gaza" ? "" : ", " + esc(s.country)}</span><span class="v"><b>${fmt(s.n)}</b> articles</span><div class="bar"><i style="width:${s.n / sm * 100}%;background:var(--strike)"></i></div></div>`).join("") : '<p class="empty">None located yet.</p>'}
    <div style="height:18px"></div>`;
}

// ---- refresh cadence
setInterval(loadAttacks, 30000);
setInterval(loadAirAlerts, 20000);
setInterval(loadRaids, 3600000);
loadMarkets(); loadNews(); loadLive();
setInterval(loadFront, 1800000);
setInterval(loadLive, 600000);
setInterval(loadFlights, 30000);
setInterval(loadBaltic, 60000);
setInterval(loadEvents, 300000);
setInterval(loadMarkets, 300000);
setInterval(loadNews, 600000);
setInterval(loadOutages, 600000);
setInterval(loadFleet, 3600000);
}
