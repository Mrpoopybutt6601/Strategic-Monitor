// Strategic Monitor — ontology: turns raw feeds into typed objects and typed links.
// Every object: {id, type, title, sub, lat, lon, t, end, props:[[label, value]], src, urls, conf, kind, color, raw}
"use strict";

const ONT = (() => {
  let O, L, linkKeys;
  const add = o => { o.props ||= []; o.urls ||= []; O.set(o.id, o); return o; };
  const link = (a, b, rel, w = 1, note) => {
    if (!a || !b || a === b || !O.has(a) || !O.has(b)) return;
    const k = a + "|" + rel + "|" + b;
    if (linkKeys.has(k)) { linkKeys.get(k).w += w; return; }
    const l = {a, b, rel, w, note}; linkKeys.set(k, l); L.push(l);
  };
  const cid = iso => iso ? "country:" + iso : null;
  const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  function countries() {
    const ev = S.data.events, ci = Object.fromEntries((ev?.countries || []).map(c => [c.iso, c]));
    const crit = Object.fromEntries((S.data.outages?.countries || []).map(c => [c.iso2, c.critical]));
    for (const c of GEO.countries) {
      const k = ci[c.iso] || {}, sanc = REF.sanctions[c.iso];
      const live = (k.conflict || 0) + .5 * (k.military || 0) + .25 * (k.tension || 0);
      const liveScore = Math.min(1, Math.log10(1 + live) / Math.log10(121));
      const risk = Math.min(100, Math.round(.6 * (REF.baseline[c.iso] || 8) + 35 * liveScore + (crit[c.iso2] ? 6 : 0)));
      add({id: cid(c.iso), type: "country", title: c.name, sub: `ISO ${c.iso} · risk ${risk}/100`, lat: c.ly, lon: c.lx, iso: c.iso, fid: c.fid, risk,
        counts: {conflict: k.conflict || 0, military: k.military || 0, protest: k.protest || 0, tension: k.tension || 0},
        props: [["ISO code", c.iso], ["Risk index", risk + " / 100"], ["Baseline risk", REF.baseline[c.iso] || "—"], ["Clash reports (24h)", k.conflict || 0], ["Military reports (24h)", k.military || 0],
          ["Tension reports (24h)", k.tension || 0], ["Protest reports (24h)", k.protest || 0], ["Sanctions", sanc ? sanc[1] : "None recorded"]],
        src: "Natural Earth · curated baseline · GDELT", conf: "medium", color: risk > 70 ? "#ff4d3d" : risk > 45 ? "#ff9a1f" : TYPES.country[2]});
    }
  }

  function facilities() {
    REF.bases.forEach(([name, lat, lon, op, kind, note], i) => {
      const aff = affOf(isoFromName(op.split(/\s*\/\s*/)[0]));
      const o = add({id: "facility:" + i, type: "facility", title: name, sub: `${op} · ${kind}`, lat, lon, kind, op, aff,
        props: [["Operator", op], ["Function", kind], ["Notes", note], ["Position", `${lat.toFixed(3)}, ${lon.toFixed(3)}`]],
        src: "Curated reference (data.js, mid-2026)", conf: "high", color: AFF[aff][1]});
      for (const part of op.split(/\s*\/\s*/)) link(o.id, cid(isoFromName(part)), "operated_by");
      link(o.id, cid(countryAt(lon, lat)), "located_in");
    });
    REF.chokepoints.forEach(([name, lat, lon, note], i) => add({id: "location:" + i, type: "location", title: name, sub: "Maritime chokepoint", lat, lon,
      props: [["Category", "Maritime chokepoint"], ["Significance", note]], src: "Curated reference (data.js)", conf: "high"}));
    REF.zones.forEach(([name, lat, lon, level, note], i) => {
      const o = add({id: "zone:" + i, type: "zone", title: name, sub: `${level} · curated`, lat, lon, kind: level,
        props: [["Intensity", level], ["Summary", note]], src: "Curated reference (data.js)", conf: "medium", color: level === "war" ? "#ff4d3d" : level === "insurgency" ? "#ff8a3d" : TYPES.zone[2]});
      link(o.id, cid(countryAt(lon, lat)), "located_in");
    });
  }

  function aircraft() {
    const d = S.data.flights; if (!d?.ac) return;
    const t = (d.now || Date.now()) / 1000;
    for (const a of d.ac) {
      if (a.lat == null) continue;
      const k = airClass(a), reg = icaoState(a.hex);
      const aff = affOf(reg);
      const o = add({id: "aircraft:" + a.hex, type: "aircraft", title: (a.cs || a.r || a.hex).trim(), sub: `${AIR[k][0]} · ${a.t || "type unknown"}`, lat: a.lat, lon: a.lon, t, kind: k, hdg: a.trk || 0,
        color: AFF[aff][1], aff, raw: a,
        props: [["Callsign", a.cs || "—"], ["ICAO address", a.hex.toUpperCase()], ["Registration", a.r || "—"], ["Aircraft type", a.t || "—"], ["Role (inferred)", AIR[k][0]],
          ["Altitude", a.alt === "ground" ? "On ground" : fmt(a.alt) + " ft"], ["Ground speed", fmt(a.gs) + " kt"], ["Track", fmt(a.trk) + "°"], ["Squawk", a.sq || "—"],
          ["Registry (from ICAO block)", reg ? (GEO.byIso[reg]?.name || reg) : "Unknown"], ["Alignment (heuristic)", AFF[aff][0]]],
        src: d.src || "adsb.lol", urls: [`https://globe.adsb.lol/?icao=${encodeURIComponent(a.hex)}`], conf: "high"});
      link(o.id, cid(reg), "registered");
      link(o.id, cid(countryAt(a.lon, a.lat)), "located_in");
    }
  }

  function vessels() {
    const f = S.data.fleet;
    for (const s of f?.ships || []) {
      const o = add({id: "vessel:" + s.hull, type: "vessel", title: s.name, sub: `${SHIP[s.cls] || s.cls} · ${s.hull}`, lat: s.lat, lon: s.lon, t: f.date ? Date.parse(f.date) / 1000 : null,
        kind: s.cls, navy: true, aff: "friend", color: AFF.friend[1],
        props: [["Hull number", s.hull], ["Class", SHIP[s.cls] || s.cls], ["Operator", "US Navy"], ["Reported area", s.region], ["Position quality", "Approximate (sea area)"], ["Report date", f.date?.slice(5, 16) || "—"]],
        src: f.src, urls: f.link ? [f.link] : [], conf: "low"});
      link(o.id, "country:USA", "flag_state");
    }
    const b = S.data.baltic;
    for (const s of b?.ships || []) {
      const [flag, iso] = MID[s.flag] || ["MID " + s.flag, null], watch = s.kind === "tanker" && WATCH_FLAGS.has(flag);
      const aff = watch ? "suspect" : affOf(iso);
      const o = add({id: "vessel:" + s.mmsi, type: "vessel", title: s.name || "MMSI " + s.mmsi, sub: `${SHIP[s.kind] || s.kind} · ${flag}`, lat: s.lat, lon: s.lon, t: nowS(), kind: s.kind, hdg: s.cog || 0, watch, aff,
        color: AFF[aff][1],
        props: [["MMSI", s.mmsi], ["Category", SHIP[s.kind] || s.kind], ["Flag", flag], ["Speed", fmt(s.sog, 1) + " kn"], ["Course", fmt(s.cog) + "°"], ["Destination", s.dest || "—"],
          ...(watch ? [["Flag watch", "Flag often used by Russia-linked shadow-fleet tankers (not proof by itself)"]] : [])],
        src: b.src, conf: "high"});
      link(o.id, cid(iso), "flag_state");
    }
  }

  function events() {
    const d = S.data.events; if (!d) return;
    d.clusters.forEach((c, i) => {
      const [label, color] = EVENT_CAT[c.cat] || ["Event", "#fff"];
      const o = add({id: `event:${c.cat}:${c.lat.toFixed(2)},${c.lon.toFixed(2)}`, type: "event", title: `${label} — ${c.place}`, sub: `${c.reports} sources · ${c.mentions} mentions`, lat: c.lat, lon: c.lon,
        t: gdeltT(c.last), kind: c.cat, weight: c.reports, coarse: c.countryLevel, color,
        props: [["Category", label], ["Place", c.place], ["Source articles", c.reports], ["Media mentions", c.mentions], ["Location precision", c.countryLevel ? "Country only" : "Town / region"],
          ["Actors", c.actors.join(", ") || "—"], ["Latest report", c.last ? stamp(gdeltT(c.last)) : "—"]],
        src: "GDELT 2.0 (automated news coding)", urls: c.urls, conf: c.reports >= 5 ? "medium" : "low"});
      link(o.id, cid(c.iso), "located_in");
      for (const a of c.actors) link(o.id, cid(isoFromName(a)), "involves");
    });
    for (const l of d.links || []) link(cid(l.from), cid(l.to), "acts_on", l.reports, l.main);
  }

  function attacks() {
    const d = S.data.attacks; if (!d) return;
    for (const e of d.events || []) {
      const th = THREATS[e.kind] || THREATS.other;
      add({id: "threat:" + e.id, type: "threat", title: `${e.label} → ${e.to}`, sub: `${e.region || ""}${e.from ? " · from " + e.from : ""}`, lat: e.b[1], lon: e.b[0], a: e.a, b: e.b,
        t: e.t, end: e.end, dur: e.dur, kind: e.kind, color: th[1], how: e.how, area: e.area,
        props: [["Threat type", e.label], ["Target", e.to], ["Region", e.region || "—"], ["Origin", e.from || "Not stated"], ["Warned", stamp(e.t)],
          ["Path basis", {reported: "Direction given in warning", linked: "Linked from an earlier warning", unknown: "Target only"}[e.how] || e.how], ["Original text", e.text]],
        src: d.src, urls: e.post ? [`https://t.me/kpszsu/${encodeURIComponent(e.post)}`] : [], conf: e.how === "reported" ? "medium" : "low"});
      link("threat:" + e.id, "country:UKR", "targets");
    }
    (d.strikes || []).forEach(s => {
      const o = add({id: "strike:" + hash(s.place + s.lat), type: "strike", title: `Strike reported — ${s.place.split(",")[0]}`, sub: `${s.n} articles · ${s.country}`, lat: s.lat, lon: s.lon,
        t: Math.max(...s.times), weight: s.n, props: [["Place", s.place], ["Country", s.country], ["Articles (24h)", s.n], ["First report", stamp(Math.min(...s.times))], ["Latest report", stamp(Math.max(...s.times))],
          ["Placement", "Named town, not the impact point"]], src: "GDELT 2.0 (CAMEO 195)", urls: s.urls, conf: "low", times: s.times});
      link(o.id, cid(s.iso), "located_in");
    });
  }

  function alerts() {
    const d = S.data.air, ob = S.data.oblasts; if (!d) return;
    const geo = Object.fromEntries((ob?.features || []).map(f => [f.properties.iso, f]));
    for (const a of d.ua || []) {
      const f = geo[a.iso]; let lat = 49, lon = 31;
      if (f) { let bb = [180, 90, -180, -90]; const ps = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const p of ps) for (const [x, y] of p[0]) bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; lon = (bb[0] + bb[2]) / 2; lat = (bb[1] + bb[3]) / 2; }
      const o = add({id: "alert:" + a.iso, type: "alert", title: `Air-raid alert — ${a.name}`, sub: a.mins > 10080 ? "Permanent alert" : `Active ${a.mins < 60 ? a.mins + " min" : Math.floor(a.mins / 60) + " h " + (a.mins % 60) + " min"}`,
        lat, lon, t: nowS() - a.mins * 60, iso: a.iso, region: a.name, props: [["Region", a.name], ["Duration", a.mins + " min"], ["Started", stamp(nowS() - a.mins * 60)], ["Coverage", "At least part of the region"]],
        src: "ubilling.net.ua mirror (unofficial)", conf: "medium"});
      link(o.id, "country:UKR", "located_in");
      for (const th of S.byTypeTmp.threat || []) if (th.end > nowS() - 3600 && (th.props[2][1] || "").startsWith(a.name)) link(th.id, o.id, "targets");
    }
    for (const g of d.il || []) for (const p of g.places) {
      const o = add({id: "alert:il:" + hash(p.name), type: "alert", title: `${g.threat} — ${p.name}`, sub: "Israel · active", lat: p.lat, lon: p.lon, t: g.t, props: [["Threat", g.threat], ["Place", p.name]],
        src: "tzevaadom.co.il (unofficial)", conf: "medium"});
      link(o.id, "country:ISR", "located_in");
    }
  }

  function front() {
    const f = S.data.front; if (!f?.latest) return;
    const add1 = (c, i, k) => {
      const side = k === "gained" ? "Captured by Russia" : c.contested >= .5 ? "Now contested" : "Regained by Ukraine";
      const o = add({id: `change:${k}:${i}`, type: "change", title: `${side}${c.place ? " — near " + c.place : ""}`, sub: `${fmt(c.km2, 1)} km² · ${f.days}-day window`, lat: c.lat, lon: c.lon, t: f.latest.t, kind: k, km2: c.km2,
        contested: c.contested || 0, rects: c.rects, color: k === "gained" ? "#ff2d40" : c.contested >= .5 ? "#ffd84a" : "#2f7df6",
        props: [["Change", side], ["Area", fmt(c.km2, 2) + " km²"], ["Nearest place", c.place || "—"], ["Compared", `${dmy(f.compare.t)} → ${dmy(f.latest.t)}`], ...(k === "lost" ? [["Now grey zone", Math.round((c.contested || 0) * 100) + "%"]] : [])],
        src: f.src, conf: "medium"});
      link(o.id, "country:UKR", "located_in");
    };
    f.gained.forEach((c, i) => add1(c, i, "gained")); f.lost.forEach((c, i) => add1(c, i, "lost"));
  }

  function outages() {
    for (const c of S.data.outages?.countries || []) {
      const g = GEO.byIso2[c.iso2]; if (!g) continue;
      const o = add({id: "outage:" + c.iso2, type: "outage", title: `Internet outage — ${c.name}`, sub: `${c.alerts} alerts · ${c.critical} critical`, lat: g.ly, lon: g.lx, t: c.last, weight: c.alerts,
        props: [["Country", c.name], ["Alerts (24h)", c.alerts], ["Critical", c.critical], ["Signals", c.sources.join(", ")], ["Last alert", c.last ? stamp(c.last) : "—"]], src: "IODA, Georgia Tech", conf: "medium"});
      link(o.id, cid(g.iso), "located_in");
    }
  }

  // fire / heat detections: objects only inside conflict countries; the rest are drawn as a background glow
  const FIRE_ISO = new Set("UKR RUS ISR PSE LBN SYR YEM IRN IRQ MMR".split(" "));   // active war zones; savanna/crop burning elsewhere stays on the glow layer
  function fires() {
    const d = S.data.fires; if (!d?.cells) return;
    const picked = [];
    for (const c of d.cells) {
      const [lat, lon, n, frp] = c;
      if (n < 2 && frp < 15) continue;
      if (lat < 8 || lat > 60 || lon < 24 || lon > 101) continue;          // quick box around the theatres before the costly lookup
      const iso = countryAt(lon, lat);
      if (!FIRE_ISO.has(iso) || (iso === "RUS" && lon > 50)) continue;
      picked.push([c, iso]);
    }
    picked.sort((a, b) => b[0][3] * b[0][2] - a[0][3] * a[0][2]);
    for (const [[lat, lon, n, frp, t, night], iso] of picked.slice(0, 1200)) {
      const cname = GEO.byIso[iso]?.name || iso;
      const o = add({id: `fire:${lat.toFixed(3)},${lon.toFixed(3)}`, type: "fire", title: `Heat detection — ${cname}`, sub: `${n} detection${n > 1 ? "s" : ""} · ${fmt(frp, 0)} MW peak · ${night >= .5 ? "night" : "day"}`,
        lat, lon, t, weight: n, frp, night, color: frp >= 50 ? "#ffd23d" : frp >= 10 ? "#ff9a1f" : "#ff6a1a",
        props: [["Detections (24h)", n], ["Peak fire radiative power", fmt(frp, 1) + " MW"], ["Latest pass", stamp(t)], ["Time of day", night >= .5 ? "Night" : "Day"], ["Cell size", "about 5 km"],
          ["Meaning", "A satellite saw unusual heat: wildfire, burning fields, industry, or fires caused by strikes and shelling. Not proof of an attack."]],
        src: d.src, urls: [`https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${lon.toFixed(3)},${lat.toFixed(3)},11z`], conf: n >= 3 ? "medium" : "low"});
      link(o.id, cid(iso), "located_in");
    }
  }

  // public webcams: always-on infrastructure (no time), linked to their country and to nearby facilities
  function cameras() {
    for (const c of S.data.cameras?.cams || []) {
      const op = CAM_SRC[c.s] || [c.s, null, ""];
      const video = c.h ? "Live stream" : c.m ? "Motion clips" : "Snapshots only";
      const o = add({id: "cam:" + c.i, type: "camera", title: c.n, sub: `${op[0]} · ${c.a}${c.h ? " · live video" : c.m ? " · video clips" : ""}`, lat: c.la, lon: c.lo, kind: c.s, area: c.a, views: c.v, hls: c.h || null, mp4: c.m || null, video,
        color: c.h ? "#ff8f80" : TYPES.camera[2],
        props: [["Operator", op[0]], ["Area", c.a || "—"], ...(c.d ? [["Looking", c.d]] : []), ["Views", c.v.length],
          ["Video", c.h ? "Live HLS stream (may be offline at times)" : c.m ? "Short motion clips, refreshed every few minutes" : "Snapshots only"], ["Snapshot", "Refreshed by the operator every few minutes"]],
        src: op[0] + " (published openly by the operator)", urls: op[2] ? [op[2]] : [], conf: "high"});
      link(o.id, cid(op[1] || countryAt(c.lo, c.la)), "located_in");
    }
  }

  function reports() {
    const items = (S.data.news?.items || []).filter(i => i.tags?.some(t => t === "military" || t === "geopolitics")).slice(0, 500);
    for (const i of items) {
      const isos = mentionedIsos(i.title + " " + (i.desc || "")).slice(0, 5);
      const g = isos.length ? GEO.byIso[isos[0]] : null;
      const o = add({id: "report:" + hash(i.link || i.title), type: "report", title: i.title, sub: `${i.src} · ${i.region}`, t: i.ts, lat: g?.ly, lon: g?.lx, nogeo: true,
        props: [["Outlet", i.src], ["Outlet country", i.country], ["Desk", i.region], ["Topics", (i.tags || []).join(", ")], ["Published", i.ts ? stamp(i.ts) : "—"], ["Summary", i.desc || "—"]],
        src: "RSS · " + i.src, urls: [i.link], conf: "medium", tags: i.tags});
      for (const iso of isos) link(o.id, cid(iso), "mentions");
    }
  }

  function proximity() {
    // spatial joins: assets near facilities and chokepoints, events inside conflict zones
    const fac = S.byTypeTmp.facility || [], loc = S.byTypeTmp.location || [], zon = S.byTypeTmp.zone || [];
    for (const o of [...(S.byTypeTmp.aircraft || []), ...(S.byTypeTmp.vessel || [])]) {
      for (const f of fac) if (Math.abs(f.lat - o.lat) < 1.5 && km(o.lat, o.lon, f.lat, f.lon) < (o.type === "vessel" ? 60 : 80)) link(o.id, f.id, "near");
      for (const c of loc) if (Math.abs(c.lat - o.lat) < 5 && km(o.lat, o.lon, c.lat, c.lon) < 350) link(o.id, c.id, "near");
    }
    for (const e of S.byTypeTmp.event || []) if (!e.coarse) for (const z of zon) if (Math.abs(z.lat - e.lat) < 6 && km(e.lat, e.lon, z.lat, z.lon) < 450) link(e.id, z.id, "in_zone");
    for (const s of S.byTypeTmp.strike || []) for (const z of zon) if (km(s.lat, s.lon, z.lat, z.lon) < 450) link(s.id, z.id, "in_zone");
    for (const c of S.byTypeTmp.camera || []) for (const f of fac) if (Math.abs(f.lat - c.lat) < .2 && km(c.lat, c.lon, f.lat, f.lon) < 15) link(c.id, f.id, "near");
    const fir = S.byTypeTmp.fire || [];
    if (fir.length) {
      const near = [...(S.byTypeTmp.strike || []), ...(S.byTypeTmp.event || []).filter(e => !e.coarse), ...fac];
      for (const f of fir) for (const x of near) if (Math.abs(x.lat - f.lat) < .3 && km(f.lat, f.lon, x.lat, x.lon) < 15) link(f.id, x.id, "near");
    }
    for (const [iso, s] of Object.entries(REF.sanctions)) if (s[0] >= 2) link(cid(iso), "country:USA", "sanctioned");
  }

  function build() {
    O = new Map(); L = []; linkKeys = new Map();
    countries(); facilities(); aircraft(); vessels(); events(); attacks(); front(); outages(); fires(); cameras(); reports();
    S.byTypeTmp = groupByType();
    alerts();
    S.byTypeTmp = groupByType();
    proximity();
    // adjacency
    const adj = new Map();
    for (const l of L) {
      (adj.get(l.a) || adj.set(l.a, []).get(l.a)).push({rel: l.rel, dir: 1, other: l.b, w: l.w, note: l.note});
      (adj.get(l.b) || adj.set(l.b, []).get(l.b)).push({rel: l.rel, dir: -1, other: l.a, w: l.w, note: l.note});
    }
    S.O = O; S.L = L; S.adj = adj; S.byType = S.byTypeTmp; delete S.byTypeTmp;
    for (const o of O.values()) o.deg = (adj.get(o.id) || []).length;
    BUS.emit("ontology");
  }
  function groupByType() { const g = {}; for (const o of O.values()) (g[o.type] ||= []).push(o); return g; }

  // ---------------------------------------------------------------- queries
  function inTime(o) {
    const T = S.time;
    if (T.mode === "live") return o.type !== "threat" || nowS() <= o.end + 900;
    if (o.t == null) return true;
    const hi = Math.min(T.t1, T.T ?? T.t1);           // replay: the cursor is the "present"
    if (o.type === "threat") return hi >= o.t && hi <= o.end + 300;
    if (o.type === "aircraft" || (o.type === "vessel" && !o.navy)) return hi >= nowS() - 120;
    if (o.type === "vessel" || o.type === "facility") return true;
    if (o.type === "strike") return o.times.some(t => t >= T.t0 && t <= hi);
    return o.t >= T.t0 && o.t <= hi;
  }
  function search(q, limit = 40) {
    q = q.trim().toLowerCase(); if (!q) return [];
    const terms = q.split(/\s+/), out = [];
    const typeHit = Object.entries(TYPES).find(([k, v]) => v[0].toLowerCase() === q || v[1].toLowerCase() === q || k === q);
    if (typeHit) return (S.byType[typeHit[0]] || []).slice(0, limit).map(o => ({o, s: 1}));
    for (const o of S.O.values()) {
      const hay = (o.title + " " + (o.sub || "") + " " + o.id).toLowerCase();
      let s = 0, ok = true;
      for (const t of terms) { const i = hay.indexOf(t); if (i < 0) { ok = false; break; } s += i === 0 ? 6 : hay[i - 1] === " " ? 4 : 1; }
      if (!ok) { // property values
        const pv = o.props.map(p => String(p[1])).join(" ").toLowerCase();
        if (terms.every(t => pv.includes(t))) s = .5; else continue;
      }
      s += Math.min(3, (o.deg || 0) / 10) + ({country: 2, facility: 1.5, aircraft: 1, vessel: 1}[o.type] || 0);
      out.push({o, s});
    }
    return out.sort((a, b) => b.s - a.s).slice(0, limit);
  }
  function neighbors(id) { return S.adj.get(id) || []; }
  return {build, inTime, search, neighbors};
})();
