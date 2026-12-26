// Strategic Monitor — application shell: panels, inspector, timeline, search, table, investigation, watch areas, feeds.
"use strict";

// ================================================================ chrome
const VIEWS = {map: ["Map", SVG.map], graph: ["Graph", SVG.graph], table: ["Table", SVG.table]};
$$("#views button").forEach(b => b.innerHTML = VIEWS[b.dataset.view][1] + VIEWS[b.dataset.view][0]);
const PANELS = {queue: SVG.feed, explorer: SVG.layers, overlays: SVG.globe, investigation: SVG.folder, watch: SVG.target};
$$("#rail button").forEach(b => b.innerHTML = PANELS[b.dataset.panel]);
$("#omniIc").innerHTML = SVG.search; $("#bell .ic").innerHTML = SVG.bell; $("#tlPlay").innerHTML = SVG.play;
S.panel = "queue"; S.sort = "time"; S.listLimit = 150; S.tableType = "aircraft"; S.tableSort = {k: "t", asc: false}; S.reportFilter = "all"; S.unread = 0;

const tickClock = () => { const d = new Date().toISOString(); $("#clock").textContent = `${d.slice(0, 10)}  ${d.slice(11, 19)}Z`; };
tickClock(); setInterval(tickClock, 1000);

function toast(msg, color, id) {
  const t = document.createElement("div"); t.className = "toast"; t.style.setProperty("--c", color || "var(--acc)");
  t.innerHTML = `<span>${msg}</span>`; $("#toasts").appendChild(t);
  t.onclick = () => { if (id) select(id, true); t.remove(); };
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 260); }, 5200);
}
BUS.on("toast", d => toast(esc(d.msg), d.color, d.id));

// ================================================================ views
function setView(v) {
  S.view = v;
  $$("#views button").forEach(b => b.setAttribute("aria-selected", b.dataset.view === v));
  $$(".view").forEach(el => el.classList.toggle("on", el.id === "v-" + v));
  GRAPH.setActive(v === "graph");
  if (v === "map") setTimeout(() => MAP.map?.resize(), 30);
  if (v === "table") renderTable();
  if (v === "graph") renderGraphBar();
  saveUrl();
}
$("#views").onclick = e => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); };

// ================================================================ selection
function select(id, fly = false) {
  if (id && !S.O.has(id)) id = null;
  S.sel = id;
  MAP.drawSelection();
  renderInspector(); markSelection(); renderSelbar();
  if (id) { setDock("inspector"); if (fly && S.view === "map") MAP.flyTo(S.O.get(id)); }
  saveUrl();
}
BUS.on("select", id => select(id));
function renderSelbar() {
  const o = S.sel && S.O.get(S.sel), el = $("#selbar");
  if (!o) { el.hidden = true; return; }
  const c = o.color || TYPES[o.type][2];
  el.hidden = false;
  el.innerHTML = `<span class="lbl">Selected</span><span class="chip" style="--c:${c}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><small>${esc(TYPES[o.type][0])}</small>
    ${o.lat != null ? `<button data-sb="fly" title="Fly to (F)">${SVG.target}</button>` : ""}<button data-sb="graph" title="Explore links (E)">${SVG.graph}</button>
    <button data-sb="pin" title="Pin (P)" class="${S.pins.includes(o.id) ? "on" : ""}">${SVG.pin}</button><button data-sb="x" title="Clear (Esc)">${SVG.x}</button>`;
}
$("#selbar").onclick = e => {
  const b = e.target.closest("[data-sb]"); if (!b || !S.sel) return;
  const k = b.dataset.sb;
  if (k === "fly") MAP.flyTo(S.O.get(S.sel)); if (k === "graph") exploreInGraph(S.sel); if (k === "pin") { togglePin(S.sel); renderSelbar(); } if (k === "x") select(null);
};
function markSelection() {
  $$("#left [data-id]").forEach(el => el.classList.toggle("sel", el.dataset.id === S.sel));
  $$("#grid tr[data-id]").forEach(el => el.classList.toggle("sel", el.dataset.id === S.sel));
}
function saveUrl() {
  const p = new URLSearchParams(); if (S.view !== "map") p.set("view", S.view); if (S.sel) p.set("sel", S.sel);
  history.replaceState(null, "", p.toString() ? "?" + p : location.pathname);
}

// ================================================================ left panels
$("#rail").onclick = e => {
  const b = e.target.closest("[data-panel]"); if (!b) return;
  const app = $("#app");
  if (S.panel === b.dataset.panel && !app.classList.contains("noleft")) app.classList.add("noleft");
  else { app.classList.remove("noleft"); S.panel = b.dataset.panel; }
  $$("#rail button").forEach(x => x.setAttribute("aria-pressed", x.dataset.panel === S.panel && !app.classList.contains("noleft")));
  renderLeft(true); applyPad();
};
const visibleObjs = type => (S.byType[type] || []).filter(o => ONT.inTime(o));
const matchQ = (o, q) => !q || (o.title + " " + (o.sub || "")).toLowerCase().includes(q);

function renderLeft(full) {
  const el = $("#left");
  if (S.panel === "queue") return renderQueue(el);
  if (S.panel === "spatial") return renderSpatial(el);
  if (S.panel === "explorer") return renderExplorer(el, full);
  if (S.panel === "overlays") return renderOverlays(el);
  if (S.panel === "investigation") return renderInvestigation(el);
  if (S.panel === "watch") return renderWatch(el);
}

function renderExplorer(el, full) {
  if (full || !$("#exList", el)) {
    el.innerHTML = `<div class="ph"><h2>Objects</h2><div class="acts"><button class="btn icon" id="allOn" title="Show all types">${SVG.eye}</button></div></div>
      <div class="filter"><span class="ic">${SVG.search}</span><input id="exQ" placeholder="Filter list…" value="${esc(S.exQ || "")}"></div>
      <div class="pscroll" id="exScroll"><div class="types" id="exTypes"></div>
      <div class="facets" id="exFacets"></div>
      <div class="subh"><span class="lbl" id="exTitle"></span><select id="exSort"><option value="time">Newest</option><option value="weight">Most significant</option><option value="links">Most linked</option><option value="name">A–Z</option></select></div>
      <div class="olist" id="exList"></div></div>`;
    $("#exSort", el).value = S.sort;
    $("#exQ", el).oninput = e => { S.exQ = e.target.value; S.listLimit = 150; renderExplorer(el); };
    $("#exSort", el).onchange = e => { S.sort = e.target.value; renderExplorer(el); };
    $("#allOn", el).onclick = () => { const all = TYPE_ORDER.filter(t => t !== "country" && t !== "report"); const on = all.every(t => S.visible.has(t)); all.forEach(t => on ? S.visible.delete(t) : S.visible.add(t)); persist(); MAP.refresh(); renderExplorer(el); };
    $("#exTypes", el).onclick = e => {
      const eye = e.target.closest(".eye"), ty = e.target.closest("[data-type]"); if (!ty) return;
      const t = ty.dataset.type;
      if (eye) { S.visible.has(t) ? S.visible.delete(t) : S.visible.add(t); persist(); MAP.refresh(); renderLegend(); }
      else { S.list = t; S.listLimit = 150; if (S.facet && S.facet.type !== t) { S.facet = null; MAP.refresh(); } }
      renderExplorer(el);
    };
    $("#exFacets", el).onclick = e => {
      const f = e.target.closest("[data-fv]"); if (!f) return;
      const same = S.facet && S.facet.label === f.dataset.fl && S.facet.value === f.dataset.fv;
      S.facet = same ? null : {type: S.list, label: f.dataset.fl, value: f.dataset.fv};
      MAP.refresh(); renderExplorer(el);
    };
    $("#exList", el).onclick = e => { if (e.target.closest(".more")) { S.listLimit += 300; renderExplorer(el); return; } const r = e.target.closest("[data-id]"); if (r) select(r.dataset.id, true); };
    $("#exList", el).onmouseover = e => { const r = e.target.closest("[data-id]"); MAP.setHover(r ? S.O.get(r.dataset.id) : null); };
    $("#exList", el).onmouseleave = () => MAP.setHover(null);
  }
  const q = (S.exQ || "").toLowerCase().trim();
  $("#exTypes", el).innerHTML = TYPE_ORDER.map(t => {
    const n = visibleObjs(t).filter(o => matchQ(o, q)).length, noMap = t === "report" || t === "country";
    return `<div class="ty ${S.list === t ? "on" : ""}" data-type="${t}" style="--c:${TYPES[t][2]}"><i class="sw"></i><span class="nm">${TYPES[t][1]}</span><span class="ct">${fmt(n)}</span>
      ${noMap ? '<span style="width:24px"></span>' : `<button class="eye ${S.visible.has(t) ? "on" : ""}" title="Show on map">${SVG.eye}</button>`}</div>`;
  }).join("");
  const base = visibleObjs(S.list).filter(o => matchQ(o, q));
  let list = base.filter(facetOk);
  $("#exFacets", el).innerHTML = (FACETS[S.list] || []).map(([label, fn]) => {
    const m = new Map(); for (const o of base) { const v = String(fn(o) ?? "Unknown"); m.set(v, (m.get(v) || 0) + 1); }
    const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 5), mx = Math.max(1, ...top.map(x => x[1]));
    return top.length > 1 || (S.facet?.label === label) ? `<div class="fc"><div class="fh2"><span class="lbl">${esc(label)}</span>${S.facet?.label === label ? `<button class="fx" data-fl="${esc(label)}" data-fv="${esc(S.facet.value)}">clear</button>` : ""}</div>
      ${top.map(([v, n]) => `<button class="fv ${S.facet?.label === label && S.facet.value === v ? "on" : ""}" data-fl="${esc(label)}" data-fv="${esc(v)}"><span>${esc(v)}</span><b>${fmt(n)}</b><i style="width:${n / mx * 100}%"></i></button>`).join("")}</div>` : "";
  }).join("");
  const sorters = {time: (a, b) => (b.t || 0) - (a.t || 0), weight: (a, b) => (b.weight || b.risk || b.km2 || 0) - (a.weight || a.risk || a.km2 || 0), links: (a, b) => (b.deg || 0) - (a.deg || 0), name: (a, b) => a.title.localeCompare(b.title)};
  list.sort(sorters[S.sort] || sorters.time);
  $("#exTitle", el).textContent = `${TYPES[S.list][1]} · ${fmt(list.length)}`;
  $("#exList", el).innerHTML = list.slice(0, S.listLimit).map(o => objRow(o)).join("") +
    (list.length > S.listLimit ? `<button class="more">Show ${fmt(Math.min(300, list.length - S.listLimit))} more</button>` : "") +
    (list.length ? "" : `<p class="empty">${S.O.size ? "Nothing in this time window." : "Loading feeds…"}</p>`);
}
const objRow = o => `<div class="oi ${o.id === S.sel ? "sel" : ""}" data-id="${esc(o.id)}"><span class="chip" style="--c:${o.color || TYPES[o.type][2]}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><span class="t">${o.t ? (S.list === "report" || o.type === "threat" ? ago(o.t) : "") : ""}</span><small>${esc(o.sub || "")}</small></div>`;

const OVERLAYS = [["front", "Ukraine front line", "Russian-held territory, grey zone, assault directions (DeepStateMap)"], ["links", "Country links", "Who acts on whom: animated arcs from GDELT actor pairs"],
  ["risk", "Country risk tint", "Curated baseline blended with live report volume (off by default)"], ["grid", "Graticule", "Latitude / longitude grid every 15°"], ["night", "Day / night", "Shade the night side of the Earth (follows the timeline)"],
  ["rings", "Range rings", "Distance rings and bearing ticks around the selection"], ["relief", "Terrain relief", "Hill shading on the dark basemap"], ["mini", "Overview map", "Inset showing where you are"], ["labels", "Place names", "Country, city and sea labels on the base map"]];
function renderOverlays(el) {
  el.innerHTML = `<div class="ph"><h2>Map overlays</h2></div><div class="pscroll">
    ${OVERLAYS.map(([k, n, d]) => `<label class="ov"><input type="checkbox" data-ov="${k}" ${S.overlays.has(k) ? "checked" : ""}><span class="tg"></span><div><span>${n}</span><small>${d}</small></div></label>`).join("")}
    <p class="note">Object layers (aircraft, vessels, events…) are toggled with the eye icons in the Objects panel.</p>
    <p class="note">Curated layers (facilities, chokepoints, zones, sanctions, risk baseline) are a mid-2026 snapshot in data.js. GDELT is automated news coding: it double-counts and mislocates. ADS-B shows only aircraft broadcasting a transponder.</p>
    <p class="note" style="color:#ff9a8f">Air-threat positions are estimates from public warnings. Never use this for safety decisions — follow official alerts.</p></div>`;
  el.onchange = e => { const k = e.target.dataset.ov; if (!k) return; e.target.checked ? S.overlays.add(k) : S.overlays.delete(k); persist(); MAP.refresh(); MAPX.rings(); MAPX.terminator(); $("#mini").hidden = !S.overlays.has("mini"); renderLegend(); };
}

function renderInvestigation(el) {
  const pins = S.pins.map(id => S.O.get(id) || {id, missing: true});
  el.innerHTML = `<div class="ph"><h2>Investigation</h2><div class="acts">
      <button class="btn icon" id="invGraph" title="Open all in graph">${SVG.graph}</button><button class="btn icon" id="invFit" title="Show all on map">${SVG.map}</button>
      <button class="btn icon" id="invExport" title="Export as JSON">${SVG.download}</button></div></div>
    <div class="pscroll">${pins.length ? pins.map(o => o.missing
      ? `<div class="pin" data-id="${esc(o.id)}"><span class="chip" style="--c:#566577">OFF</span><b>${esc(o.id)}</b><button class="x" data-unpin="${esc(o.id)}">${SVG.x}</button><small>Not in current data (contact lost or out of window)${S.notes[o.id] ? " · note saved" : ""}</small></div>`
      : `<div class="pin ${o.id === S.sel ? "sel" : ""}" data-id="${esc(o.id)}"><span class="chip" style="--c:${o.color || TYPES[o.type][2]}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><button class="x" data-unpin="${esc(o.id)}" title="Remove">${SVG.x}</button><small>${esc(S.notes[o.id] || o.sub || "")}</small></div>`).join("")
      : `<div class="hero">${SVG.folder}<h3>No objects pinned</h3>Pin objects from the inspector to collect them into a case. Pinned aircraft and vessels raise an alert if contact is lost.</div>`}
    <p class="note">Pins and notes are saved on this computer only.</p></div>`;
  el.onclick = e => {
    const u = e.target.closest("[data-unpin]"); if (u) { togglePin(u.dataset.unpin); return; }
    if (e.target.closest("#invGraph")) { GRAPH.load(null); S.pins.filter(id => S.O.has(id)).forEach(id => GRAPH.expand(id, 6)); setView("graph"); setTimeout(GRAPH.fit, 600); return; }
    if (e.target.closest("#invFit")) { setView("map"); MAP.flyBounds(S.pins.map(id => S.O.get(id)).filter(Boolean)); return; }
    if (e.target.closest("#invExport")) { exportCase(); return; }
    const r = e.target.closest("[data-id]"); if (r && S.O.has(r.dataset.id)) select(r.dataset.id, true);
  };
}
function exportCase() {
  const data = {exported: new Date().toISOString(), objects: S.pins.map(id => { const o = S.O.get(id); return o ? {id, type: o.type, title: o.title, lat: o.lat, lon: o.lon, t: o.t, props: Object.fromEntries(o.props), source: o.src, urls: o.urls, note: S.notes[id] || "",
    links: ONT.neighbors(id).map(n => ({rel: n.dir > 0 ? RELS[n.rel][0] : RELS[n.rel][1], object: n.other}))} : {id, note: S.notes[id] || "", missing: true}; })};
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: "application/json"}));
  a.download = `investigation-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function togglePin(id) {
  const i = S.pins.indexOf(id);
  if (i >= 0) S.pins.splice(i, 1); else S.pins.unshift(id);
  persist(); updateRail(); if (S.panel === "investigation") renderLeft(); renderInspector();
}

const WATCH_TYPES = ["aircraft", "vessel", "threat", "event", "strike", "alert", "change", "outage"];
function renderWatch(el) {
  el.innerHTML = `<div class="ph"><h2>Watch areas</h2><div class="acts"><button class="btn pri" id="aoiAdd">${SVG.box}Draw area</button></div></div>
    <div class="pscroll">${S.aois.length ? S.aois.map(a => `<div class="aoi" data-aoi="${a.id}"><div class="aoi-h"><span class="chip" style="--c:#3d8bfd">AOI</span><b>${esc(a.name)}</b>
        <button class="btn icon" data-aoi-fly="${a.id}" title="Zoom to">${SVG.target}</button><button class="btn icon" data-aoi-del="${a.id}" title="Delete">${SVG.trash}</button></div>
        <div class="tys">${WATCH_TYPES.map(t => `<label><input type="checkbox" data-aoi-t="${a.id}" value="${t}" ${a.types.includes(t) ? "checked" : ""}>${TYPES[t][1]}</label>`).join("")}</div>
        <div class="st">${a.count != null ? `${fmt(a.count)} watched objects inside now` : "Evaluating…"}</div></div>`).join("")
      : `<div class="hero">${SVG.target}<h3>No watch areas</h3>Draw a box on the map. You'll be alerted when new objects of the chosen types appear inside it.</div>`}
    <div class="subh"><span class="lbl">Recent alerts</span><button class="btn" id="alClear" ${S.alerts.length ? "" : "disabled"}>Clear</button></div>
    ${S.alerts.slice(0, 40).map(alertRow).join("") || '<p class="empty">No alerts yet.</p>'}</div>`;
  el.onclick = e => {
    if (e.target.closest("#aoiAdd")) { setView("map"); MAP.startDraw(box => { const name = `Area ${S.aois.length + 1}`; S.aois.push({id: Date.now().toString(36), name, ...box, types: ["aircraft", "vessel", "threat", "strike", "event"]}); persist(); MAP.drawAois(); evalWatch(); renderLeft(); toast(`Watch area “${esc(name)}” created`); }); return; }
    const f = e.target.closest("[data-aoi-fly]"); if (f) { const a = S.aois.find(x => x.id === f.dataset.aoiFly); setView("map"); MAP.map.fitBounds([[a.w, a.s], [a.e, a.n]], {padding: 60, duration: 1200}); return; }
    const d = e.target.closest("[data-aoi-del]"); if (d) { S.aois = S.aois.filter(x => x.id !== d.dataset.aoiDel); persist(); MAP.drawAois(); renderLeft(); return; }
    if (e.target.closest("#alClear")) { S.alerts = []; S.unread = 0; updateBell(); renderLeft(); return; }
    const r = e.target.closest("[data-al]"); if (r && S.O.has(r.dataset.al)) select(r.dataset.al, true);
  };
  el.onchange = e => { const id = e.target.dataset.aoiT; if (!id) return; const a = S.aois.find(x => x.id === id); a.types = $$(`[data-aoi-t="${id}"]:checked`, el).map(x => x.value); a.prev = null; persist(); evalWatch(); };
}
const alertRow = a => `<div class="al ${a.t > nowS() - 120 ? "new" : ""}" data-al="${esc(a.id || "")}"><span class="chip" style="--c:${a.color}">${a.code}</span><span>${a.msg}</span><small>${stamp(a.t)} · ${esc(a.where || "")}</small></div>`;
function updateRail() {
  const inv = $('#rail [data-panel="investigation"]'); inv.innerHTML = PANELS.investigation + (S.pins.length ? `<span class="n">${S.pins.length}</span>` : "");
  const w = $('#rail [data-panel="watch"]'); w.innerHTML = PANELS.watch + (S.aois.length ? `<span class="n">${S.aois.length}</span>` : "");
}

// ================================================================ triage queue
S.reviewed = new Set(JSON.parse(localStorage.getItem("sm.reviewed") || "[]"));
S.qFilter = "open";
const PRI = {1: "#ff5a4f", 2: "#ff9a3d", 3: "#ffd84a", 4: "#7fb6ff", 5: "#8a97a6"};
function queueItems() {
  const now = nowS(), out = [];
  const first = (id, rels) => { const n = ONT.neighbors(id).find(x => rels.includes(x.rel) && x.dir > 0 && S.O.get(x.other)?.type !== "country") || ONT.neighbors(id).find(x => rels.includes(x.rel) && x.dir > 0); return n && S.O.get(n.other); };
  for (const o of S.byType.threat || []) if (now <= o.end + 300) {
    const eta = o.end - now;
    out.push({o, p: 1, why: "Inbound air threat", sub: first(o.id, ["targets"]), eta: eta > 60 ? `est. ${Math.round(eta / 60)} min to target` : "at / past target"});
  }
  for (const o of S.byType.alert || []) if (now - o.t < 3600) out.push({o, p: 2, why: "Air-raid alert began", eta: ago(o.t)});
  for (const o of S.byType.strike || []) if (now - o.t < 6 * 3600) out.push({o, p: 2, why: "Strike reported", sub: first(o.id, ["located_in"]), eta: ago(o.t)});
  for (const a of S.alerts.slice(0, 20)) if (a.id && S.O.has(a.id) && now - a.t < 7200) out.push({o: S.O.get(a.id), p: 2, why: "Entered " + (a.where || "watch area"), eta: ago(a.t), key: "aoi:" + a.id});
  for (const o of S.byType.event || []) if (o.kind === "conflict" && !o.coarse && o.weight >= 8 && now - o.t < 6 * 3600) out.push({o, p: 3, why: "Clash cluster", sub: first(o.id, ["in_zone", "located_in"]), eta: ago(o.t)});
  for (const o of S.byType.change || []) out.push({o, p: o.km2 >= 2 ? 3 : 4, why: "Front line moved", sub: null, eta: dmy(o.t)});
  for (const o of (S.byType.fire || []).filter(f => (f.weight >= 4 || f.frp >= 40) && now - f.t < 12 * 3600).sort((a, b) => b.frp - a.frp).slice(0, 15))
    out.push({o, p: 3, why: "Heat signature", sub: ONT.neighbors(o.id).map(n => S.O.get(n.other)).find(x => x && x.type !== "country"), eta: ago(o.t)});
  for (const o of S.byType.outage || []) if (o.props[2][1] >= 5) out.push({o, p: 4, why: "Critical internet outage", eta: o.t ? ago(o.t) : ""});
  for (const o of (S.byType.vessel || []).filter(v => v.watch).slice(0, 12)) out.push({o, p: 5, why: "Flag-watch tanker", sub: first(o.id, ["near"]), eta: o.props[3][1]});
  out.forEach(q => q.key ||= q.o.id);
  return out.sort((a, b) => a.p - b.p || (b.o.t || 0) - (a.o.t || 0));
}
function renderQueue(el) {
  const all = queueItems(), open = all.filter(q => !S.reviewed.has(q.key));
  const list = S.qFilter === "open" ? open : S.qFilter === "high" ? all.filter(q => q.p <= 2) : all;
  const scroll = $(".pscroll", el)?.scrollTop || 0;
  el.innerHTML = `<div class="ph"><h2>Triage queue</h2><div class="acts"><button class="btn" id="qAll" title="Mark all as reviewed">Mark all reviewed</button></div></div>
    <div class="qbanner" id="qGo"><b>${open.length}</b><span>${open.length === 1 ? "item" : "items"} ready for review.<br>Click to view the highest priority.</span></div>
    <div class="qseg seg" style="background:none;border:0;backdrop-filter:none">${[["open", "Unreviewed"], ["high", "P1–P2"], ["all", "All"]].map(([k, n]) => `<button data-qf="${k}" aria-pressed="${S.qFilter === k}">${n}</button>`).join("")}</div>
    <div class="pscroll">${list.slice(0, 120).map(q => { const o = q.o, c = o.color || TYPES[o.type][2], done = S.reviewed.has(q.key);
      return `<div class="qcard ${done ? "done" : ""} ${o.id === S.sel ? "sel" : ""}" style="--c:${c}" data-id="${esc(o.id)}" data-key="${esc(q.key)}">
        <div class="qtop"><span class="chip" style="--c:${c}">${TYPES[o.type][3]}</span><span class="lbl" style="font-size:9px">${esc(q.why)}</span><span class="pri" style="--pc:${PRI[q.p]}">P${q.p}</span></div>
        <h5>${esc(o.title)}</h5><p>${esc(o.sub || "")}</p>
        ${q.sub || q.eta ? `<div class="qsub"><span style="color:var(--mute)">↳</span>${q.sub ? `<span class="ent" data-id="${esc(q.sub.id)}" style="color:var(--acc2);cursor:pointer">${esc(q.sub.title)}</span>` : ""}<span class="eta">${esc(q.eta || "")}</span></div>` : ""}
        <div class="qacts"><button class="btn" data-qa="fly">${SVG.target}Fly to</button><button class="btn" data-qa="graph">${SVG.graph}Links</button><button class="btn" data-qa="rev">${done ? "Reopen" : "✓ Reviewed"}</button></div></div>`; }).join("")
      || `<div class="hero">${SVG.feed}<h3>Queue clear</h3>Nothing new needs review. Inbound threats, new alerts, strikes, watch-area entries, front changes and outages appear here.</div>`}</div>`;
  $(".pscroll", el).scrollTop = scroll;
  el.onclick = e => {
    const f = e.target.closest("[data-qf]"); if (f) { S.qFilter = f.dataset.qf; renderQueue(el); return; }
    if (e.target.closest("#qGo")) { const q = open[0]; if (q) { setView("map"); select(q.o.id, true); } return; }
    if (e.target.closest("#qAll")) { open.forEach(q => S.reviewed.add(q.key)); saveReviewed(); renderQueue(el); return; }
    const ent = e.target.closest(".ent[data-id]"); if (ent) { select(ent.dataset.id, true); return; }
    const card = e.target.closest(".qcard"); if (!card) return;
    const a = e.target.closest("[data-qa]")?.dataset.qa, id = card.dataset.id;
    if (a === "rev") { S.reviewed.has(card.dataset.key) ? S.reviewed.delete(card.dataset.key) : S.reviewed.add(card.dataset.key); saveReviewed(); renderQueue(el); return; }
    if (a === "graph") { select(id); exploreInGraph(id); return; }
    if (a === "fly") setView("map");
    select(id, true);
  };
  const n = $('#rail [data-panel="queue"]'); if (n) n.innerHTML = PANELS.queue + (open.length ? `<span class="n" style="background:#ff5a4f">${open.length > 99 ? "99" : open.length}</span>` : "");
}
function saveReviewed() { localStorage.setItem("sm.reviewed", JSON.stringify([...S.reviewed].slice(-2000))); }

// ================================================================ spatial (radius) search results
BUS.on("spatial", () => { S.spatialType = null; openPanel("spatial"); });
function renderSpatial(el) {
  const sp = S.spatial;
  if (!sp) { el.innerHTML = `<div class="ph"><h2>Area search</h2></div><div class="hero">${SVG.search}<h3>No area searched</h3>Use the radius tool on the map toolbar: click a centre, then click again to set the radius.</div>`; return; }
  const hits = [];
  for (const o of S.O.values()) if (o.lat != null && !o.nogeo && o.type !== "country" && ONT.inTime(o)) { const d = km(sp.c[1], sp.c[0], o.lat, o.lon); if (d <= sp.r) hits.push([o, d]); }
  hits.sort((a, b) => a[1] - b[1]);
  const byT = {}; for (const [o] of hits) byT[o.type] = (byT[o.type] || 0) + 1;
  const mx = Math.max(1, ...Object.values(byT)), list = S.spatialType ? hits.filter(([o]) => o.type === S.spatialType) : hits;
  el.innerHTML = `<div class="ph"><h2>Area search</h2><div class="acts"><button class="btn icon" id="spWatch" title="Watch this area">${SVG.target}</button><button class="btn icon" id="spGraph" title="Open results in graph">${SVG.graph}</button><button class="btn icon" id="spClear" title="Clear">${SVG.x}</button></div></div>
    <div class="note" style="padding:10px 14px 4px">Centre <b class="num">${MAPX.mgrs(sp.c[1], sp.c[0])}</b> · radius <b>${sp.r >= 1 ? fmt(sp.r, 1) + " km" : fmt(sp.r * 1000) + " m"}</b> · ${fmt(hits.length)} objects in the current time window</div>
    <div class="facets"><div class="fc">${TYPE_ORDER.filter(t => byT[t]).map(t => `<button class="fv ${S.spatialType === t ? "on" : ""}" data-spt="${t}"><span><span class="chip" style="--c:${TYPES[t][2]};margin-right:6px">${TYPES[t][3]}</span>${TYPES[t][1]}</span><b>${fmt(byT[t])}</b><i style="width:${byT[t] / mx * 100}%"></i></button>`).join("")}</div></div>
    <div class="pscroll"><div class="olist">${list.slice(0, 300).map(([o, d]) => `<div class="oi" data-id="${esc(o.id)}"><span class="chip" style="--c:${o.color || TYPES[o.type][2]}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><span class="t">${d >= 1 ? fmt(d, 0) + " km" : fmt(d * 1000) + " m"}</span><small>${esc(o.sub || "")}</small></div>`).join("") || '<p class="empty">Nothing found in this area.</p>'}</div></div>`;
  el.onclick = e => {
    const t = e.target.closest("[data-spt]"); if (t) { S.spatialType = S.spatialType === t.dataset.spt ? null : t.dataset.spt; renderSpatial(el); return; }
    if (e.target.closest("#spClear")) { MAPX.clearSearch(); openPanel("queue"); return; }
    if (e.target.closest("#spGraph")) { GRAPH.load(null); hits.slice(0, 40).forEach(([o]) => GRAPH.expand(o.id, 3)); setView("graph"); GRAPH.fit(); return; }
    if (e.target.closest("#spWatch")) {
      const dLat = sp.r / 111, dLon = sp.r / (111 * Math.cos(sp.c[1] * D2R)), name = `Area ${S.aois.length + 1}`;
      S.aois.push({id: Date.now().toString(36), name, w: sp.c[0] - dLon, e: sp.c[0] + dLon, s: sp.c[1] - dLat, n: sp.c[1] + dLat, types: ["aircraft", "vessel", "threat", "strike", "event"]});
      persist(); MAP.drawAois(); evalWatch(); updateRail(); toast(`Watch area “${esc(name)}” created from the search`); return;
    }
    const r = e.target.closest("[data-id]"); if (r) select(r.dataset.id, true);
  };
  el.onmouseover = e => { const r = e.target.closest(".oi[data-id]"); MAP.setHover(r ? S.O.get(r.dataset.id) : null); };
}

// ================================================================ watch evaluation (AOIs + pinned contacts)
const aoiState = {};
function raise(a) { S.alerts.unshift(a); S.alerts.length = Math.min(S.alerts.length, 200); S.unread++; updateBell(); toast(a.msg, a.color, a.id); }
function evalWatch() {
  for (const a of S.aois) {
    const inside = [];
    for (const t of a.types) for (const o of S.byType[t] || []) if (o.lat != null && o.lat >= a.s && o.lat <= a.n && o.lon >= a.w && o.lon <= a.e && liveOk(o)) inside.push(o);
    const prev = aoiState[a.id];
    if (prev) {
      const fresh = inside.filter(o => !prev.has(o.id));
      fresh.slice(0, 4).forEach(o => raise({t: nowS(), id: o.id, code: TYPES[o.type][3], color: o.color || TYPES[o.type][2], msg: `<b>${esc(o.title)}</b> entered ${esc(a.name)}`, where: a.name}));
      if (fresh.length > 4) raise({t: nowS(), code: "AOI", color: "#3d8bfd", msg: `${fresh.length - 4} more objects entered ${esc(a.name)}`, where: a.name});
    }
    aoiState[a.id] = new Set(inside.map(o => o.id)); a.count = inside.length;
  }
  for (const id of S.pins) {
    const was = aoiState["pin:" + id], is = S.O.has(id);
    if (was && !is && /^(aircraft|vessel):/.test(id)) raise({t: nowS(), code: "LOS", color: "#ffb020", msg: `Contact lost: <b>${esc(was)}</b>`, where: "Investigation"});
    aoiState["pin:" + id] = is ? S.O.get(id).title : (was || null);
  }
  if (S.panel === "watch") $$(".aoi").forEach(el => { const a = S.aois.find(x => x.id === el.dataset.aoi); const st = $(".st", el); if (a && st) st.textContent = `${fmt(a.count)} watched objects inside now`; });
}
const liveOk = o => o.type !== "threat" || nowS() <= o.end + 900;
function updateBell() { const b = $("#bellN"); b.hidden = !S.unread; b.textContent = S.unread > 99 ? "99+" : S.unread; }
$("#bell").onclick = e => {
  e.stopPropagation(); const p = $("#alertPop"); $("#healthPop").hidden = true;
  if (!p.hidden) { p.hidden = true; return; }
  S.unread = 0; updateBell();
  p.innerHTML = `<h5>Alerts<button class="btn" id="goWatch">Watch areas</button></h5>${S.alerts.slice(0, 30).map(alertRow).join("") || '<p class="empty">No alerts. Draw a watch area or pin aircraft and vessels to be alerted.</p>'}`;
  p.style.right = "110px"; p.hidden = false;
  p.onclick = ev => { if (ev.target.closest("#goWatch")) { openPanel("watch"); p.hidden = true; return; } const r = ev.target.closest("[data-al]"); if (r && S.O.has(r.dataset.al)) { select(r.dataset.al, true); p.hidden = true; } };
};
function applyPad() { const st = getComputedStyle($("#stage")), lw = parseFloat(st.getPropertyValue("--lw")) || 0, dw = parseFloat(st.getPropertyValue("--dw")) || 0, th = parseFloat(st.getPropertyValue("--th")) || 0; MAP.setPad({left: lw + 8, right: dw + 8, bottom: th + 8, top: 30}); }
window.addEventListener("resize", () => applyPad());
function openPanel(k) { S.panel = k; $("#app").classList.remove("noleft"); applyPad(); $$("#rail button").forEach(x => x.setAttribute("aria-pressed", x.dataset.panel === k)); renderLeft(true); }
document.addEventListener("click", e => { if (!e.target.closest(".pop,#bell,#health")) { $("#alertPop").hidden = true; $("#healthPop").hidden = true; } if (!e.target.closest("#omni")) $("#omniRes").hidden = true; });

// ================================================================ dock
function setDock(k) {
  S.dock = k;
  $$("#dockTabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.dock === k));
  $$(".dock-body .pane").forEach(p => p.classList.toggle("on", p.id === "d-" + k));
  if (k === "brief") renderBrief(); if (k === "reports") renderReports();
  // a stream only runs while the inspector is showing it
  if (k !== "inspector" && camPlayer) { camPlayer.p.destroy(); camPlayer = null; $("#d-inspector").dataset.id = ""; }
  if (k === "inspector" && !camPlayer && S.sel?.startsWith("cam:")) renderInspector();
}
$("#dockTabs").onclick = e => { const b = e.target.closest("[data-dock]"); if (b) setDock(b.dataset.dock); };

function renderInspector() {
  const el = $("#d-inspector"), o = S.sel && S.O.get(S.sel);
  if (!o) {
    el.innerHTML = `<div class="hero">${SVG.info}<h3>Nothing selected</h3>Click any object on the map, graph, table or list, or search with <b>Ctrl K</b>.
      <div class="kbd-l"><kbd>Ctrl K</kbd><span>Search all objects</span><kbd>1 2 3</kbd><span>Map · Graph · Table</span><kbd>F</kbd><span>Fly to selection</span><kbd>E</kbd><span>Explore links in graph</span><kbd>P</kbd><span>Pin to investigation</span><kbd>W</kbd><span>Ops wall (full screen)</span><kbd>Esc</kbd><span>Clear selection</span></div></div>`;
    el.dataset.id = ""; syncCamPlayer();
    return;
  }
  const c = o.color || TYPES[o.type][2], pinned = S.pins.includes(o.id), nb = ONT.neighbors(o.id);
  const groups = {};
  for (const n of nb) { const k = n.rel + (n.dir > 0 ? ">" : "<"); (groups[k] ||= []).push(n); }
  const order = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const scroll = el.scrollTop, same = el.dataset.id === o.id, keepCam = same && $("#camMedia");
  el.dataset.id = o.id;
  el.innerHTML = `<div class="ins-h" style="--c:${c}">
      <div class="ty-l"><span class="chip" style="--c:${c}">${TYPES[o.type][3]}</span><span class="lbl">${TYPES[o.type][0]}</span><span class="id" title="${esc(o.id)}">${esc(o.id)}</span></div>
      <h1>${esc(o.title)}</h1><p>${esc(o.sub || "")}</p>
      <div class="ins-acts">
        ${o.lat != null ? `<button class="btn" data-act="fly">${SVG.target}Fly to</button>` : ""}
        <button class="btn" data-act="graph">${SVG.graph}Explore links</button>
        <button class="btn ${pinned ? "on" : ""}" data-act="pin">${SVG.pin}${pinned ? "Pinned" : "Pin"}</button>
        ${o.urls[0] ? `<a class="btn" href="${safeUrl(o.urls[0])}" target="_blank" rel="noopener noreferrer">${SVG.ext}Source</a>` : ""}
      </div></div>
    ${o.type === "threat" ? '<div class="sec" style="color:#ff9a8f;font-size:11.5px">Estimated from a public warning. Paths and positions can be wrong, late or incomplete. Follow official alerts.</div>' : ""}
    ${o.type === "camera" ? camBlock(o) : ""}
    ${o.type === "country" ? countryBlock(o) : ""}
    <div class="sec"><h4>Properties</h4><dl class="props">${o.props.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}
      ${o.lat != null && !o.nogeo ? `<dt>Coordinates</dt><dd class="num">${Math.abs(o.lat).toFixed(3)}°${o.lat >= 0 ? "N" : "S"} ${Math.abs(o.lon).toFixed(3)}°${o.lon >= 0 ? "E" : "W"}</dd>` : ""}
      ${o.t ? `<dt>Observed</dt><dd>${stamp(o.t)} · ${ago(o.t)}</dd>` : ""}</dl></div>
    <div class="sec"><h4>Linked objects<small>${fmt(nb.length)} links</small></h4>
      ${order.length ? order.map(k => { const [rel, d] = [k.slice(0, -1), k.slice(-1)], list = groups[k].slice().sort((a, b) => (b.w || 1) - (a.w || 1)), lab = d === ">" ? RELS[rel][0] : RELS[rel][1], exp = S.expanded?.[o.id + k];
        return `<div class="lgrp"><div>${lab} <i>${list.length}</i></div>${list.slice(0, exp ? 200 : 6).map(n => { const b = S.O.get(n.other); return b ? `<div class="lk" data-id="${esc(b.id)}"><span class="chip" style="--c:${b.color || TYPES[b.type][2]}">${TYPES[b.type][3]}</span><b>${esc(b.title)}</b>${n.w > 1 ? `<small>×${fmt(n.w)}</small>` : ""}</div>` : ""; }).join("")}
          ${list.length > 6 && !exp ? `<button class="more" data-exp="${esc(o.id + k)}">Show all ${list.length}</button>` : ""}</div>`; }).join("") : '<p class="empty" style="padding:2px 0">No links found.</p>'}</div>
    <div class="sec src"><h4>Provenance</h4><dl class="props"><dt>Source</dt><dd>${esc(o.src || "—")}</dd><dt>Confidence</dt><dd><span class="conf ${o.conf || "medium"}">${o.conf || "medium"}</span></dd></dl>
      ${o.urls.length ? `<div style="margin-top:8px">${o.urls.slice(0, 8).map(u => `<a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${SVG.ext}${esc(host(u) + new URL(u, location.href).pathname.slice(0, 44))}</a>`).join("")}</div>` : ""}</div>
    <div class="sec"><h4>Analyst note</h4><textarea class="note-in" id="noteIn" placeholder="Add a note (saved on this computer)…">${esc(S.notes[o.id] || "")}</textarea></div>`;
  const nm = $("#camMedia");
  if (keepCam && nm && nm.dataset.k === keepCam.dataset.k) nm.replaceWith(keepCam);   // no flicker or stream restart on data refresh
  syncCamPlayer();
  if (same) el.scrollTop = scroll;
  $("#noteIn").oninput = e => { const v = e.target.value.trim(); if (v) S.notes[o.id] = v; else delete S.notes[o.id]; persist(); };
}
// ---------------------------------------------------------------- webcam panel: live video where the operator streams it, snapshot otherwise
S.camView = {}; S.camMode = {};
const camSrc = v => `/api/camimg?id=${encodeURIComponent(v)}&t=${Date.now()}`;
const hasVideo = o => !!(o.hls || o.mp4);
const camMode = o => hasVideo(o) ? (S.camMode[o.id] || "live") : "snap";
let hlsLoading = null, camPlayer = null, boxPlayer = null;
function loadHls() {   // hls.js is loaded only when a live stream is first opened
  if (window.Hls) return Promise.resolve(window.Hls);
  return hlsLoading ||= new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "vendor/hls.min.js"; sc.onload = () => res(window.Hls); sc.onerror = rej; document.head.appendChild(sc); });
}
// one player per <video>; reports connecting | live | clip | offline
function startPlayer(video, o, onState) {
  let hls = null, done = false, iv = 0;
  const timer = setTimeout(() => fail("timed out"), 15000);
  function fail(why) { if (done) return; done = true; clearTimeout(timer); clearInterval(iv); hls?.destroy(); hls = null; onState("offline", why); }
  video.muted = true; video.playsInline = true;
  video.addEventListener("playing", () => { if (!done) { clearTimeout(timer); onState(o.hls ? "live" : "clip"); } }, {once: true});
  let mediaRetry = 1, netRetry = 1;
  video.addEventListener("error", () => { if (hls && mediaRetry-- > 0) hls.recoverMediaError(); else fail("media error"); });
  onState("connecting");
  if (o.mp4) {   // JamCam clips: a few seconds of motion, re-cut every few minutes
    const load = () => { video.src = `${o.mp4}?t=${Math.floor(Date.now() / 60000)}`; video.play().catch(() => {}); };
    video.loop = true; load(); iv = setInterval(load, 180000);
  } else loadHls().then(Hls => {
    if (done) return;
    if (Hls.isSupported()) {
      hls = new Hls({liveSyncDurationCount: 2, maxBufferLength: 8, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 2});
      hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
      hls.on(Hls.Events.ERROR, (ev, d) => {   // standard recovery: one media-error recovery and one network retry before giving up
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetry-- > 0) hls.recoverMediaError();
        else if (d.type === Hls.ErrorTypes.NETWORK_ERROR && d.details !== "manifestLoadError" && netRetry-- > 0) hls.startLoad();
        else fail(d.details);
      });
      hls.loadSource(o.hls); hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) { video.src = o.hls; video.play().catch(() => {}); }
    else fail("HLS not supported");
  }).catch(() => fail("player failed to load"));
  return {destroy() { done = true; clearTimeout(timer); clearInterval(iv); hls?.destroy(); video.pause(); video.removeAttribute("src"); video.load(); }};
}
const BADGE = {connecting: "CONNECTING…", live: "LIVE", clip: "CLIP · LOOP", offline: "OFFLINE", snap: "SNAPSHOT"};
function camBlock(o) {
  const v = S.camView[o.id] || o.views[0], mode = camMode(o);
  const media = mode === "live"
    ? `<video id="camVid" poster="${camSrc(v)}" muted playsinline title="Click to enlarge"></video>`
    : `<img id="camImg" data-v="${esc(v)}" src="${camSrc(v)}" alt="Latest snapshot from ${esc(o.title)}" title="Click to enlarge">`;
  const tools = (hasVideo(o) ? `<button data-cm="live" aria-pressed="${mode === "live"}">● ${o.hls ? "Live video" : "Video clip"}</button><button data-cm="snap" aria-pressed="${mode === "snap"}">Snapshot</button>` : "") +
    (hasVideo(o) && o.views.length > 1 ? '<span class="sep"></span>' : "") + (o.views.length > 1 ? o.views.map((x, i) => `<button data-cv="${esc(x)}" aria-pressed="${x === v}">View ${i + 1}</button>`).join("") : "");
  return `<div class="cam" id="camMedia" data-k="${esc(o.id + "|" + mode + "|" + v)}">${media}
      <span class="cam-live" id="camBadge" data-st="${mode === "live" ? "connecting" : "snap"}"><i></i>${mode === "live" ? BADGE.connecting : BADGE.snap}</span><span class="cam-t" id="camT">${mode === "live" ? "connecting…" : "loading…"}</span></div>
    ${tools ? `<div class="cam-views">${tools}</div>` : ""}`;
}
function camState(o, st, why) {
  const b = $("#camBadge"), t = $("#camT"); if (!b) return;
  b.dataset.st = st; b.innerHTML = `<i></i>${BADGE[st]}`;
  if (t) t.textContent = {connecting: "connecting…", live: "live stream", clip: "latest clip · refreshed every few minutes", offline: "stream offline · showing snapshot"}[st];
  if (st === "offline") {   // fall back to the snapshot in place (the panel is kept, so it does not retry on every refresh)
    const vid = $("#camVid"), v = S.camView[o.id] || o.views[0];
    if (vid) { const img = document.createElement("img"); img.id = "camImg"; img.dataset.v = v; img.alt = `Latest snapshot from ${o.title}`; img.title = "Click to enlarge"; img.src = camSrc(v); vid.replaceWith(img); }
    camPlayer?.p.destroy(); camPlayer = null;
    console.info(`[webcam] ${o.title}: live stream unavailable (${why})`);
  }
}
function syncCamPlayer() {
  const vid = $("#camVid"), o = S.sel && S.O.get(S.sel);
  if (camPlayer && camPlayer.el !== vid) { camPlayer.p.destroy(); camPlayer = null; }
  if (vid && !camPlayer && o?.type === "camera") camPlayer = {el: vid, p: startPlayer(vid, o, (st, why) => camState(o, st, why))};
}
function camLoaded(img, ok) {
  const t = $("#camT"); if (!t) return;
  const off = $("#camBadge")?.dataset.st === "offline";
  t.textContent = img.dataset.t = ok ? `${off ? "stream offline · snapshot " : ""}updated ${new Date().toISOString().slice(11, 19)}Z` : "snapshot unavailable right now";
  img.classList.toggle("bad", !ok);
}
document.addEventListener("load", e => { if (e.target.id === "camImg") camLoaded(e.target, true); }, true);
document.addEventListener("error", e => { if (e.target.id === "camImg") camLoaded(e.target, false); }, true);
setInterval(() => {
  const o = S.sel && S.O.get(S.sel), img = $("#camImg");
  if (o?.type === "camera" && img && S.dock === "inspector" && !document.hidden) img.src = camSrc(img.dataset.v);
  const big = $("#camBoxImg"); if (big && !$("#camBox").hidden) big.src = camSrc(big.dataset.v);
}, 30000);
function openCamBox(o, v) {
  const box = $("#camBox"), live = camMode(o) === "live";
  closeCamBox();
  box.innerHTML = `<div class="cambox-in glass"><div class="cambox-h"><span class="chip" style="--c:${o.color}">CAM</span><b>${esc(o.title)}</b><small>${esc(o.sub)}</small><span class="cam-live inline" id="boxBadge" data-st="${live ? "connecting" : "snap"}"><i></i>${live ? BADGE.connecting : BADGE.snap}</span><button class="btn icon" id="camBoxX" title="Close (Esc)">${SVG.x}</button></div>
    ${live ? `<video id="camBoxVid" poster="${camSrc(v)}" muted playsinline controls></video>` : `<img id="camBoxImg" data-v="${esc(v)}" src="${camSrc(v)}" alt="Latest snapshot from ${esc(o.title)}">`}
    <div class="cambox-f">${esc(CAM_SRC[o.kind]?.[0] || "")} · ${live ? (o.hls ? "live public stream" : "short public clips, refreshed every few minutes") : "public snapshot, refreshes every 30 s while open"}</div></div>`;
  box.hidden = false;
  const vid = $("#camBoxVid");
  if (vid) boxPlayer = startPlayer(vid, o, st => {
    const b = $("#boxBadge"); if (b) { b.dataset.st = st; b.innerHTML = `<i></i>${BADGE[st]}`; }
    if (st === "offline" && $("#camBoxVid")) { const img = document.createElement("img"); img.id = "camBoxImg"; img.dataset.v = v; img.src = camSrc(v); img.alt = `Latest snapshot from ${o.title}`; $("#camBoxVid").replaceWith(img); }
  });
}
function closeCamBox() { boxPlayer?.destroy(); boxPlayer = null; $("#camBox").hidden = true; $("#camBox").innerHTML = ""; }
$("#camBox").onclick = e => { if (e.target.id === "camBox" || e.target.closest("#camBoxX")) closeCamBox(); };
window.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#camBox").hidden) { closeCamBox(); e.stopImmediatePropagation(); } }, true);

function countryBlock(o) {
  const k = o.counts, tot = k.conflict + k.military + k.tension + k.protest || 1;
  return `<div class="kpis"><div class="kpi"><b style="color:${o.color}">${o.risk}</b><span>Risk index / 100</span></div><div class="kpi"><b>${fmt(k.conflict)}</b><span>Clash reports · 24h</span></div></div>
    <div class="sec"><h4>Activity mix · 24h</h4><div class="bar" style="height:6px">${Object.entries(EVENT_CAT).map(([c, [, col]]) => `<i style="width:${k[c] / tot * 100}%;background:${col}"></i>`).join("")}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:7px;font-size:10.5px;color:var(--ink2)">${Object.entries(EVENT_CAT).map(([c, [n, col]]) => `<span><i style="display:inline-block;width:7px;height:7px;border-radius:2px;background:${col};margin-right:4px"></i>${n} ${fmt(k[c])}</span>`).join("")}</div></div>`;
}
$("#d-inspector").onclick = e => {
  const o = S.sel && S.O.get(S.sel); if (!o) return;
  const a = e.target.closest("[data-act]");
  if (a?.dataset.act === "fly") { setView("map"); MAP.flyTo(o); }
  if (a?.dataset.act === "graph") exploreInGraph(o.id);
  if (a?.dataset.act === "pin") togglePin(o.id);
  const x = e.target.closest("[data-exp]"); if (x) { (S.expanded ||= {})[x.dataset.exp] = true; renderInspector(); return; }
  const cv = e.target.closest("[data-cv]"); if (cv) { S.camView[o.id] = cv.dataset.cv; renderInspector(); return; }
  const cm = e.target.closest("[data-cm]"); if (cm) { S.camMode[o.id] = cm.dataset.cm; renderInspector(); return; }
  if (e.target.id === "camImg" || e.target.id === "camVid") { openCamBox(o, S.camView[o.id] || o.views[0]); return; }
  const l = e.target.closest(".lk[data-id]"); if (l) select(l.dataset.id, S.view === "map");
};
$("#d-inspector").onmouseover = e => { const l = e.target.closest(".lk[data-id]"); MAP.setHover(l ? S.O.get(l.dataset.id) : null); };
function exploreInGraph(id) { if (!GRAPH.has(id)) { if (GRAPH.size > 60) GRAPH.load(id); else GRAPH.expand(id); } setView("graph"); GRAPH.fit(); }

// ---------------------------------------------------------------- brief
function renderBrief() {
  if (S.dock !== "brief") return;
  const el = $("#d-brief"), now = nowS();
  const thr = (S.byType.threat || []).filter(o => now <= o.end + 900), thr24 = (S.byType.threat || []).filter(o => o.t > now - 86400);
  const f = S.data.front, ev = S.data.events, raids = S.data.raids, night = raids?.nights?.at(-1);
  const clash = (ev?.countries || []).reduce((s, c) => s + c.conflict, 0);
  const carriers = (S.byType.vessel || []).filter(o => o.navy && o.kind === "carrier").length;
  const top = (S.byType.country || []).slice().sort((a, b) => b.risk - a.risk).slice(0, 10);
  const links = S.L.filter(l => l.rel === "acts_on").sort((a, b) => b.w - a.w).slice(0, 8), mx = Math.max(1, ...links.map(l => l.w));
  const ua = f ? f.lost.filter(c => c.contested < .5).reduce((s, c) => s + c.km2, 0) : 0;
  el.innerHTML = `<div class="kpis">
      <div class="kpi"><b style="color:#ff9a1f">${fmt(thr.length)}</b><span>Active air threats · UA</span></div>
      <div class="kpi"><b style="color:#ffc93d">${fmt((S.byType.alert || []).length)}</b><span>Areas under air-raid alert</span></div>
      <div class="kpi"><b style="color:#ff4d3d">${fmt(clash)}</b><span>Clash reports · 24h</span></div>
      <div class="kpi"><b style="color:#4cc3ff">${fmt((S.byType.aircraft || []).length)}</b><span>Military aircraft airborne</span></div>
      <div class="kpi"><b style="color:#2ee6c5">${fmt((S.byType.vessel || []).length)}</b><span>Vessels tracked · ${carriers} US carriers</span></div>
      <div class="kpi"><b>${night ? fmt(night.drones + night.missiles) : "—"}</b><span>Launched at UA · night to ${night ? night.day.slice(5) : "—"}</span></div></div>
    ${f?.latest ? `<div class="sec"><h4>Russia–Ukraine front<small>${dmy(f.compare.t)} → ${dmy(f.latest.t)}</small></h4>
      <div style="display:flex;gap:6px;margin-bottom:10px"><div class="seg sm" id="frontDays"><button data-d="7" aria-pressed="${S.frontDays === 7}">7D</button><button data-d="30" aria-pressed="${S.frontDays === 30}">30D</button></div><button class="btn" id="flyFront">${SVG.target}Show front</button></div>
      <dl class="props"><dt>Captured by Russia</dt><dd style="color:#ff8a95">+${fmt(f.totals.gained_km2, 1)} km²</dd><dt>Regained by Ukraine</dt><dd style="color:#8fb6ff">${fmt(ua, 1)} km²</dd>
      <dt>Russian-held total</dt><dd>${fmt(f.totals.held_km2)} km² (${(f.totals.held_km2 / 6035.5).toFixed(1)}%)</dd><dt>Assault directions</dt><dd>${fmt(f.attacks.length)}</dd></dl></div>` : ""}
    <div class="sec"><h4>Highest-risk countries<small>click to inspect</small></h4>${top.map(c => `<div class="row" data-id="${c.id}"><b>${esc(c.title)}</b><span class="v">${c.risk}</span><div class="bar"><i style="width:${c.risk}%;background:${c.color}"></i></div></div>`).join("")}</div>
    <div class="sec"><h4>Strongest country links<small>GDELT · 24h</small></h4>${links.map(l => { const A = S.O.get(l.a), B = S.O.get(l.b); return `<div class="row" data-id="${l.a}"><b>${esc(A.title)} <span style="color:var(--mute)">→</span> ${esc(B.title)}</b><span class="v">${fmt(l.w)}</span><div class="bar"><i style="width:${l.w / mx * 100}%;background:${{conflict: "#ff4d3d", military: "#4cc3ff"}[l.note] || "#c08cff"}"></i></div></div>`; }).join("") || '<p class="empty">Loading…</p>'}</div>
    <div class="sec"><h4>Air threats by type<small>Ukraine · 24h</small></h4>${Object.entries(thr24.reduce((m, o) => (m[o.kind] = (m[o.kind] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="row" style="cursor:default"><b><span style="color:${(THREATS[k] || THREATS.other)[1]}">■</span> ${(THREATS[k] || THREATS.other)[0]}</b><span class="v">${fmt(n)}</span></div>`).join("") || '<p class="empty">No warnings in 24h.</p>'}
      <p class="note" style="padding:8px 0 0">Air Force warnings interpreted automatically. Not for safety decisions.</p></div>`;
}
$("#d-brief").onclick = e => {
  const r = e.target.closest("[data-id]"); if (r) { select(r.dataset.id, true); return; }
  const d = e.target.closest("[data-d]"); if (d) { S.frontDays = +d.dataset.d; loadFront(); return; }
  if (e.target.closest("#flyFront")) { setView("map"); MAP.map.flyTo({center: [36.6, 48.2], zoom: 6, essential: true}); }
};

// ---------------------------------------------------------------- reports
function renderReports() {
  if (S.dock !== "reports") return;
  const el = $("#d-reports");
  const F = [["all", "All"], ["military", "Military"], ["geopolitics", "Geopolitics"], ["linked", "Linked to selection"]];
  let list = (S.byType.report || []).filter(o => ONT.inTime(o));
  if (S.reportFilter === "linked") { const ids = new Set(S.sel ? ONT.neighbors(S.sel).map(n => n.other) : []); if (S.sel?.startsWith("country:")) list = list.filter(o => ids.has(o.id)); else list = list.filter(o => ONT.neighbors(o.id).some(n => S.sel && (n.other === S.sel || ids.has(n.other)))); }
  else if (S.reportFilter !== "all") list = list.filter(o => o.tags?.includes(S.reportFilter));
  list.sort((a, b) => (b.t || 0) - (a.t || 0));
  el.innerHTML = `<div class="rfil seg" style="border-radius:0;border-width:0 0 1px">${F.map(([k, n]) => `<button data-rf="${k}" aria-pressed="${S.reportFilter === k}">${n}</button>`).join("")}</div>` +
    (list.slice(0, 150).map(o => `<div class="rp" data-id="${esc(o.id)}"><a href="${safeUrl(o.urls[0])}" target="_blank" rel="noopener noreferrer">${esc(o.title)}</a>
      <div class="m"><span>${esc(o.props[0][1])}</span><span>${o.t ? ago(o.t) : ""}</span>${ONT.neighbors(o.id).slice(0, 4).map(n => `<span class="ent" data-id="${esc(n.other)}">${esc(S.O.get(n.other)?.title || "")}</span>`).join("")}</div></div>`).join("")
      || '<p class="empty">No reports match.</p>');
}
$("#d-reports").onclick = e => {
  const f = e.target.closest("[data-rf]"); if (f) { S.reportFilter = f.dataset.rf; renderReports(); return; }
  if (e.target.closest("a")) return;
  const ent = e.target.closest(".ent[data-id]"); if (ent) { select(ent.dataset.id, true); return; }
  const r = e.target.closest("[data-id]"); if (r) select(r.dataset.id);
};


// ================================================================ omnibox search
let omniSel = 0, omniItems = [];
function renderOmni() {
  const q = $("#q").value, box = $("#omniRes");
  if (!q.trim()) {
    const pins = S.pins.map(id => S.O.get(id)).filter(Boolean).slice(0, 6);
    omniItems = pins;
    box.innerHTML = (pins.length ? `<h6>Pinned</h6>${pins.map((o, i) => omniRow(o, i)).join("")}` : "") +
      `<h6>Browse by type</h6><div style="display:flex;flex-wrap:wrap;gap:4px;padding:4px 12px 10px">${TYPE_ORDER.map(t => `<button class="btn" data-omt="${t}"><span class="chip" style="--c:${TYPES[t][2]}">${TYPES[t][3]}</span>${TYPES[t][1]}</button>`).join("")}</div>`;
    box.hidden = false; return;
  }
  const res = ONT.search(q, 40).map(r => r.o);
  omniItems = res; omniSel = Math.min(omniSel, Math.max(0, res.length - 1));
  const g = {}; res.forEach((o, i) => (g[o.type] ||= []).push([o, i]));
  box.innerHTML = res.length ? TYPE_ORDER.filter(t => g[t]).map(t => `<h6>${TYPES[t][1]}</h6>` + g[t].map(([o, i]) => omniRow(o, i)).join("")).join("") : `<p class="empty">No objects match “${esc(q)}”.</p>`;
  box.hidden = false;
}
const omniRow = (o, i) => `<div class="r ${i === omniSel ? "on" : ""}" data-i="${i}"><span class="chip" style="--c:${o.color || TYPES[o.type][2]}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><small>${esc(o.sub || "")}</small></div>`;
$("#q").oninput = () => { omniSel = 0; renderOmni(); };
$("#q").onfocus = renderOmni;
$("#q").onkeydown = e => {
  if (e.key === "ArrowDown") { omniSel = Math.min(omniItems.length - 1, omniSel + 1); renderOmni(); e.preventDefault(); $("#omniRes .r.on")?.scrollIntoView({block: "nearest"}); }
  else if (e.key === "ArrowUp") { omniSel = Math.max(0, omniSel - 1); renderOmni(); e.preventDefault(); $("#omniRes .r.on")?.scrollIntoView({block: "nearest"}); }
  else if (e.key === "Enter") { const o = omniItems[omniSel]; if (o) pickOmni(o); }
  else if (e.key === "Escape") { $("#omniRes").hidden = true; $("#q").blur(); }
};
$("#omniRes").onclick = e => {
  const t = e.target.closest("[data-omt]"); if (t) { S.list = t.dataset.omt; openPanel("explorer"); $("#omniRes").hidden = true; return; }
  const r = e.target.closest("[data-i]"); if (r) pickOmni(omniItems[+r.dataset.i]);
};
function pickOmni(o) {
  $("#omniRes").hidden = true; $("#q").blur();
  if (S.visible.has(o.type) === false && !["country", "report"].includes(o.type)) { S.visible.add(o.type); persist(); MAP.refresh(); }
  if (S.view === "table") setView("map");
  select(o.id, true);
}

// ================================================================ table view
function renderTable() {
  if (S.view !== "table") return;
  const types = TYPE_ORDER.filter(t => (S.byType[t] || []).length);
  if (!types.includes(S.tableType)) S.tableType = types[0] || "aircraft";
  const list = visibleObjs(S.tableType);
  const cols = [["title", "Name"], ["sub", "Summary"], ...((list[0]?.props || []).slice(0, 6).map((p, i) => ["p" + i, p[0]])), ["t", "Observed"], ["deg", "Links"]];
  const val = (o, k) => k === "title" ? o.title : k === "sub" ? o.sub : k === "t" ? o.t || 0 : k === "deg" ? o.deg || 0 : o.props[+k.slice(1)]?.[1];
  const {k, asc} = S.tableSort;
  list.sort((a, b) => { const x = val(a, k), y = val(b, k); const r = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), undefined, {numeric: true}); return asc ? r : -r; });
  $("#tbar").innerHTML = `<select id="tType">${types.map(t => `<option value="${t}" ${t === S.tableType ? "selected" : ""}>${TYPES[t][1]}</option>`).join("")}</select>
    <span class="gstat" style="margin-left:0">${fmt(list.length)} ROWS</span><span class="sp" style="flex:1"></span><button class="btn" id="tCsv">${SVG.download}Export CSV</button>`;
  $("#grid").innerHTML = `<thead><tr>${cols.map(([c, n]) => `<th data-k="${c}" class="${c === k ? "s" + (asc ? " asc" : "") : ""}">${esc(n)}</th>`).join("")}</tr></thead>
    <tbody>${list.slice(0, 1500).map(o => `<tr data-id="${esc(o.id)}" class="${o.id === S.sel ? "sel" : ""}">${cols.map(([c]) => { const v = val(o, c); return `<td>${c === "t" ? (v ? stamp(v) : "—") : c === "title" ? `<span class="chip" style="--c:${o.color || TYPES[o.type][2]};margin-right:8px">${TYPES[o.type][3]}</span>${esc(v)}` : esc(v ?? "—")}</td>`; }).join("")}</tr>`).join("")}</tbody>`;
  $("#tType").onchange = e => { S.tableType = e.target.value; S.tableSort = {k: "t", asc: false}; renderTable(); };
  $("#tCsv").onclick = () => {
    const rows = [cols.map(c => c[1]), ...list.map(o => cols.map(([c]) => { const v = val(o, c); return c === "t" && v ? new Date(v * 1000).toISOString() : v ?? ""; }))];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], {type: "text/csv"})); a.download = `${S.tableType}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
}
$("#grid").onclick = e => {
  const th = e.target.closest("th[data-k]"); if (th) { const k = th.dataset.k; S.tableSort = {k, asc: S.tableSort.k === k ? !S.tableSort.asc : false}; renderTable(); return; }
  const tr = e.target.closest("tr[data-id]"); if (tr) select(tr.dataset.id);
};
$("#grid").ondblclick = e => { const tr = e.target.closest("tr[data-id]"); if (tr) { setView("map"); MAP.flyTo(S.O.get(tr.dataset.id)); } };

// ================================================================ graph toolbar
function renderGraphBar() {
  $("#gbar").innerHTML = `<button class="btn pri" data-g="explore">${SVG.expand}Explore selection</button><button class="btn" data-g="pins">${SVG.pin}Add pinned</button>
    <button class="btn" data-g="fit">${SVG.target}Fit</button><button class="btn" data-g="remove">${SVG.x}Remove node</button><button class="btn" data-g="clear">${SVG.trash}Clear</button>
    <span class="gstat">${GRAPH.size} NODES · ${GRAPH.edges} LINKS</span>`;
}
$("#gbar").onclick = e => {
  const b = e.target.closest("[data-g]"); if (!b) return;
  const a = b.dataset.g;
  if (a === "explore" && S.sel) GRAPH.expand(S.sel);
  if (a === "pins") S.pins.filter(id => S.O.has(id)).forEach(id => GRAPH.expand(id, 4));
  if (a === "fit") GRAPH.fit();
  if (a === "remove" && S.sel) GRAPH.remove(S.sel);
  if (a === "clear") GRAPH.clear();
  if (a !== "fit") setTimeout(GRAPH.fit, 450);
};
BUS.on("graph-change", renderGraphBar);

// ================================================================ timeline (player style: transport, lanes, playhead)
const TL = {bins: 144, drag: null, G: 70};
const LANES = [["threat", "Air threats", "#ff9a1f"], ["strike", "Strikes", "#ff4d7a"], ["event", "Events", "#ff5a4a"], ["alert", "Alerts", "#ffc93d"], ["report", "Reports", "#6f8aa8"]];
const tlCanvas = $("#tlCanvas"), tlTrack = $("#tlTrack");
const TR_ICON = {start: '<svg viewBox="0 0 16 16"><path d="M3.5 3v10"/><path d="M13 3.5L6 8l7 4.5z" class="f"/></svg>', back: '<svg viewBox="0 0 16 16"><path d="M8 3.5L2 8l6 4.5zM14.5 3.5L8.5 8l6 4.5z" class="f"/></svg>',
  fwd: '<svg viewBox="0 0 16 16"><path d="M8 3.5L14 8l-6 4.5zM1.5 3.5L7.5 8l-6 4.5z" class="f"/></svg>', end: '<svg viewBox="0 0 16 16"><path d="M12.5 3v10"/><path d="M3 3.5L10 8l-7 4.5z" class="f"/></svg>'};
$$("#tlTr [data-tr]").forEach(b => b.innerHTML = TR_ICON[b.dataset.tr]);
const tlStep = () => S.time.span <= 6 ? 900 : S.time.span <= 24 ? 1800 : 7200;
function tlDomain() { const t1 = nowS(), t0 = t1 - S.time.span * 3600; return [t0, t1]; }
const tlX = t => { const [a, b] = tlDomain(), w = tlTrack.clientWidth - TL.G; return TL.G + (t - a) / (b - a) * w; };
const tlT = x => { const [a, b] = tlDomain(), w = tlTrack.clientWidth - TL.G; return a + clamp(x - TL.G, 0, w) / w * (b - a); };
function laneCounts(t0, t1) {
  const c = {}; for (const [k] of LANES) c[k] = 0;
  for (const [k] of LANES) for (const o of S.byType[k] || []) {
    if (k === "strike") { if (o.times.some(t => t >= t0 && t <= t1)) c[k]++; }
    else if (k === "alert") c[k]++;
    else if (o.t >= t0 && o.t <= t1) c[k]++;
  }
  return c;
}
function drawTimeline() {
  const w = tlTrack.clientWidth, h = tlTrack.clientHeight, dpr = devicePixelRatio || 1;
  if (!w || !h) return;
  tlCanvas.width = w * dpr; tlCanvas.height = h * dpr;
  const g = tlCanvas.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const [t0, t1] = tlDomain(), N = TL.bins, G = TL.G, H = h - 15, lh = H / LANES.length, bw = (w - G) / N;
  const bin = t => Math.floor((t - t0) / (t1 - t0) * N);
  const series = Object.fromEntries(LANES.map(([k]) => [k, new Float32Array(N)]));
  for (const r of S.data.events?.timeline || []) { const t = gdeltT(r.hour + "00"); for (let q = 0; q < 4; q++) { const b = bin(t + q * 900 + 450); if (b >= 0 && b < N) series.event[b] += (r.conflict + r.military + r.tension + r.protest) / 4; } }
  for (const o of S.byType.threat || []) { const b = bin(o.t); if (b >= 0 && b < N) series.threat[b]++; }
  for (const o of S.byType.strike || []) for (const t of o.times) { const b = bin(t); if (b >= 0 && b < N) series.strike[b]++; }
  for (const o of S.byType.alert || []) { const a = Math.max(0, bin(o.t)); for (let b = a; b < N; b++) series.alert[b]++; }
  for (const o of S.byType.report || []) { const b = bin(o.t); if (b >= 0 && b < N) series.report[b]++; }
  // axis ticks
  g.font = "500 9.5px Inter, sans-serif"; g.textBaseline = "top"; g.textAlign = "center";
  const stepH = S.time.span <= 6 ? 1 : S.time.span <= 24 ? 2 : 12;
  for (let t = Math.ceil(t0 / (stepH * 3600)) * stepH * 3600; t < t1; t += stepH * 3600) {
    const x = tlX(t); g.strokeStyle = "rgba(120,140,160,.13)"; g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, H + 3); g.stroke();
    g.fillStyle = "#6b7b8c"; g.fillText(new Date(t * 1000).getUTCHours() === 0 ? dmy(t) : hm(t), x, H + 4);
  }
  // lanes
  LANES.forEach(([k, name, col], li) => {
    const y = li * lh, s = series[k], mx = Math.max(1, ...s), on = k === "report" || S.visible.has(k);
    g.fillStyle = li % 2 ? "rgba(255,255,255,.018)" : "rgba(255,255,255,.035)"; g.fillRect(G, y, w - G, lh);
    g.fillStyle = on ? "#8d9aab" : "#4a5563"; g.textAlign = "right"; g.textBaseline = "middle"; g.font = "600 8.5px Inter, sans-serif";
    g.fillText(name.toUpperCase(), G - 8, y + lh / 2);
    g.globalAlpha = on ? 1 : .3;
    for (let i = 0; i < N; i++) {
      if (!s[i]) continue;
      g.fillStyle = col; g.globalAlpha = (on ? 1 : .3) * (.28 + .72 * Math.sqrt(s[i] / mx));
      // merge runs into blocks, like a recording track
      let j = i; while (j + 1 < N && s[j + 1]) j++;
      g.fillRect(G + i * bw + .5, y + 2, Math.max(1.5, (j - i + 1) * bw - 1), lh - 4);
      g.globalAlpha = on ? .95 : .3; g.fillRect(G + i * bw + .5, y + 2, Math.max(1.5, (j - i + 1) * bw - 1), 1.5);
      i = j;
    }
    g.globalAlpha = 1;
  });
  g.textAlign = "center"; g.textBaseline = "top";
  // outside the window: hatched
  if (S.time.mode !== "live") {
    const a = tlX(S.time.t0), b = tlX(S.time.t1);
    g.fillStyle = "rgba(8,11,14,.6)"; g.fillRect(G, 0, Math.max(0, a - G), H); g.fillRect(b, 0, Math.max(0, w - b), H);
  }
  placeBrush(); renderTlLegend();
}
function renderTlLegend() {
  const T = S.time, [a, b] = T.mode === "live" ? tlDomain() : [T.t0, Math.min(T.t1, T.T ?? T.t1)], c = laneCounts(a, b);
  $("#tlLeg").innerHTML = LANES.map(([k, n, col]) => `<label><input type="checkbox" data-lane="${k}" ${k === "report" || S.visible.has(k) ? "checked" : ""} ${k === "report" ? "disabled" : ""}><i style="width:7px;height:7px;border-radius:2px;background:${col}"></i>${n}<b>${fmt(c[k])}</b></label>`).join("");
}
$("#tlLeg").onchange = e => { const k = e.target.dataset.lane; if (!k) return; e.target.checked ? S.visible.add(k) : S.visible.delete(k); persist(); MAP.refresh(); renderLeft(); drawTimeline(); };
function placeBrush() {
  const br = $("#tlBrush"), cur = $("#tlCursor"), T = S.time, live = T.mode === "live";
  if (live) { br.hidden = true; cur.hidden = true; }
  else {
    const a = tlX(T.t0), b = tlX(T.t1); br.hidden = false; br.style.left = a + "px"; br.style.width = Math.max(2, b - a) + "px";
    const tc = T.T ?? T.t1; cur.hidden = false; cur.style.left = tlX(tc) + "px"; $("#tlPill").textContent = hm(tc) + "Z";
  }
  const at = live ? nowS() : (T.T ?? T.t1), iso = new Date(at * 1000).toISOString();
  $("#tlDate").textContent = iso.slice(0, 10); $("#tlTime").textContent = iso.slice(11, 19) + "Z";
  $("#tlRead").textContent = live ? `LAST ${T.span}H` : `${hm(T.t0)}Z → ${hm(T.t1)}Z · ${((T.t1 - T.t0) / 3600).toFixed(1)}H`;
  $("#tlLive").setAttribute("aria-pressed", live);
  $("#tlPlay").innerHTML = (T.playing ? SVG.pause : SVG.play) + (T.playing ? "Pause" : "Play");
  $$("#tlSpan button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.span === T.span));
  $$("#tlSpeed button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.speed === T.speed));
  const st = tlStep() / 60; $('#tlTr [data-tr="back"]').title = `Back ${st >= 60 ? st / 60 + " h" : st + " min"}`; $('#tlTr [data-tr="fwd"]').title = `Forward ${st >= 60 ? st / 60 + " h" : st + " min"}`;
}
new ResizeObserver(drawTimeline).observe(tlTrack);
function setWindow(t0, t1, keepT) {
  const [a, b] = tlDomain();
  t0 = clamp(t0, a, b); t1 = clamp(t1, a, b); if (t1 - t0 < 300) t1 = Math.min(b, t0 + 300);
  Object.assign(S.time, {mode: "history", t0, t1}); if (!keepT || S.time.T == null) S.time.T = t1;
  S.time.T = clamp(S.time.T, t0, t1);
  timeChanged();
}
function enterHistory() { if (S.time.mode === "live") { const [a, b] = tlDomain(); Object.assign(S.time, {mode: "history", t0: a, t1: b, T: b}); } }
function goLive() { Object.assign(S.time, {mode: "live", playing: false, T: null}); timeChanged(); }
let timeTimer = 0;
function timeChanged() {
  drawTimeline(); BUS.emit("time");
  clearTimeout(timeTimer); timeTimer = setTimeout(() => { MAP.refresh(); renderLeft(); renderTable(); renderReports(); }, S.time.playing ? 0 : 60);
}
tlTrack.addEventListener("mousedown", e => {
  const r = tlTrack.getBoundingClientRect(), x = e.clientX - r.left;
  if (x < TL.G) return;
  const t = tlT(x), h = e.target.closest(".h"), br = e.target.closest("#tlBrush");
  S.time.playing = false;
  if (h) TL.drag = {mode: h.classList.contains("l") ? "l" : "r"};
  else if (br && !e.altKey) { TL.drag = {mode: "move", x, t0: S.time.t0, t1: S.time.t1, moved: false}; }
  else { TL.drag = {mode: "new", start: t}; setWindow(t - 1800, t); }
  e.preventDefault();
});
window.addEventListener("mousemove", e => {
  const r = tlTrack.getBoundingClientRect(), x = e.clientX - r.left, hv = $("#tlHover");
  if (e.target.closest?.("#tlTrack") && !TL.drag && x >= TL.G) { hv.hidden = false; hv.style.left = x + "px"; hv.innerHTML = `<span>${stamp(tlT(x))}</span>`; } else if (!TL.drag) hv.hidden = true;
  if (!TL.drag) return;
  const t = tlT(x), d = TL.drag;
  if (d.mode === "new") { if (Math.abs(t - d.start) > 300) setWindow(Math.min(d.start, t), Math.max(d.start, t)); }
  if (d.mode === "l") setWindow(Math.min(t, S.time.t1 - 300), S.time.t1, true);
  if (d.mode === "r") setWindow(S.time.t0, Math.max(t, S.time.t0 + 300));
  if (d.mode === "move") { d.moved = true; const dt = tlT(x) - tlT(d.x), [a, b] = tlDomain(), span = d.t1 - d.t0; const n0 = clamp(d.t0 + dt, a, b - span); setWindow(n0, n0 + span); }
});
window.addEventListener("mouseup", e => {
  const d = TL.drag; TL.drag = null;
  // a click (no drag) inside the window scrubs the playhead there
  if (d?.mode === "move" && !d.moved) { const r = tlTrack.getBoundingClientRect(); S.time.T = clamp(tlT(e.clientX - r.left), S.time.t0, S.time.t1); timeChanged(); }
});
$("#tlLive").onclick = goLive;
function togglePlay() {
  const T = S.time;
  if (T.playing) { T.playing = false; placeBrush(); return; }
  enterHistory();
  if (T.T >= T.t1 || T.T < T.t0) T.T = T.t0;
  T.playing = true; T.last = performance.now(); timeChanged();
}
$("#tlPlay").onclick = togglePlay;
$("#tlTr").onclick = e => {
  const b = e.target.closest("[data-tr]"); if (!b) return;
  const T = S.time; T.playing = false; enterHistory();
  const a = b.dataset.tr;
  if (a === "start") T.T = T.t0;
  if (a === "end") T.T = T.t1;
  if (a === "back") T.T = Math.max(T.t0, (T.T ?? T.t1) - tlStep());
  if (a === "fwd") T.T = Math.min(T.t1, (T.T ?? T.t1) + tlStep());
  timeChanged();
};
$("#tlSpan").onclick = e => { const b = e.target.closest("[data-span]"); if (!b) return; S.time.span = +b.dataset.span; if (S.time.mode !== "live") goLive(); else timeChanged(); loadAttacks(); };
$("#tlSpeed").onclick = e => { const b = e.target.closest("[data-speed]"); if (!b) return; S.time.speed = +b.dataset.speed; placeBrush(); };
let lastPlayRefresh = 0;
setInterval(() => {
  const T = S.time; if (!T.playing) return;
  const t = performance.now(), dt = Math.min(.25, (t - T.last) / 1000); T.last = t;
  T.T += dt * T.speed * (T.span / 24);
  if (T.T >= T.t1) { T.T = T.t1; T.playing = false; }
  placeBrush();
  if (t - lastPlayRefresh > 500 || !T.playing) { lastPlayRefresh = t; MAP.refresh(); renderLeft(); renderTlLegend(); }
}, 50);
setInterval(() => { if (S.time.mode === "live") drawTimeline(); else placeBrush(); }, 15000);
setInterval(() => { if (S.time.mode === "live") placeBrush(); }, 1000);

// ================================================================ legend, HUD, status
function renderLegend() {
  const v = S.visible, o = S.overlays, r = [];
  if (v.has("aircraft") || v.has("vessel") || v.has("facility")) r.push(`<div class="lbl" style="font-size:8.5px">Alignment · heuristic from registry / flag</div><div class="row">${Object.values(AFF).map(([n, c]) => `<span><i style="background:none;border:1.5px solid ${c}"></i>${n}</span>`).join("")}</div>`);
  if (v.has("event")) r.push(`<div class="row">${Object.values(EVENT_CAT).map(([n, c]) => `<span><i style="background:${c};border-radius:50%"></i>${n}</span>`).join("")}</div>`);
  if (v.has("threat") || v.has("alert")) r.push(`<div class="row"><span><i style="background:#ff9a1f"></i>Air threat (est.)</span><span><i style="background:#ffc93d"></i>Air-raid alert</span><span><i style="background:#ff4d7a"></i>Strike report</span></div>`);
  if (o.has("front") || v.has("change")) r.push(`<div class="row"><span><i style="background:#b3261e"></i>Russian-held</span><span><i style="background:#ff2d40"></i>Captured</span><span><i style="background:#2f7df6"></i>Regained</span><span><i style="background:#bcaaa4"></i>Grey zone</span></div>`);
  if (v.has("camera")) r.push(`<div class="row"><span><i style="background:#ff8f80"></i>Webcam · live video</span><span><i style="background:#7ee0ff"></i>Webcam · snapshots / clips</span></div>`);
  if (v.has("fire")) r.push(`<div class="row"><span><i style="background:#ff6a1a;border-radius:50%"></i>Heat detection</span><span><i style="background:#ffd23d;border-radius:50%"></i>Intense (≥50 MW)</span></div>`);
  if (o.has("risk")) r.push(`<div class="lbl" style="font-size:8.5px">Country risk</div><div class="ramp"></div>`);
  const open = localStorage.getItem("sm.legend") === "1";
  $("#legend").innerHTML = `<button class="lg-h" id="lgT"><span class="lbl">Legend</span><span style="margin-left:auto;color:var(--mute)">${open ? "−" : "+"}</span></button>${open ? r.join("") : ""}`;
  $("#legend").hidden = !r.length;
  $("#lgT").onclick = () => { localStorage.setItem("sm.legend", open ? "0" : "1"); renderLegend(); };
}
function renderHud() {
  const vis = TYPE_ORDER.filter(t => S.visible.has(t)).reduce((s, t) => s + visibleObjs(t).length, 0);
  $("#mapHud").innerHTML = `<div class="hudcard"><div><b>${fmt(vis)}</b><span>On map</span></div><div><b>${fmt(S.O.size)}</b><span>Objects</span></div><div><b>${fmt(S.L.length)}</b><span>Links</span></div>
    <div><b style="color:#ff9a1f">${fmt((S.byType.threat || []).filter(o => nowS() <= o.end + 900).length)}</b><span>Threats</span></div><div><b style="color:#ffc93d">${fmt((S.byType.alert || []).length)}</b><span>Alerts</span></div></div>`;
  $("#stCounts").textContent = `${fmt(S.O.size)} OBJECTS · ${fmt(S.L.length)} LINKS`;
}
function renderStatus() {
  const vals = Object.keys(FEEDS).map(k => S.status[k]?.s || "wait"), bad = vals.filter(s => s === "err").length, wait = vals.filter(s => s === "wait").length;
  $("#health .dot").className = "dot " + (bad ? "err" : wait ? "wait" : "ok");
  $("#healthTxt").textContent = bad ? `${bad} FEED${bad > 1 ? "S" : ""} DOWN` : wait ? "SYNCING" : "ALL FEEDS";
  $("#stFeeds").innerHTML = Object.entries(FEEDS).map(([k, n]) => `<span title="${esc(n)}: ${esc(S.status[k]?.note || "waiting")}"><i class="dot ${S.status[k]?.s || "wait"}"></i>${k.toUpperCase()}</span>`).join("");
  if (!$("#healthPop").hidden) showHealth();
}
function showHealth() {
  const p = $("#healthPop");
  p.innerHTML = `<h5>Feed health</h5>${Object.entries(FEEDS).map(([k, n]) => { const s = S.status[k]; return `<div class="fh"><i class="dot ${s?.s || "wait"}"></i><span>${esc(n)}<br><small>${esc(s?.note || "waiting")}</small></span><small>${s ? hm(s.at) + "Z" : ""}</small></div>`; }).join("")}`;
  p.style.right = "70px"; p.hidden = false;
}
$("#health").onclick = e => { e.stopPropagation(); $("#alertPop").hidden = true; if (!$("#healthPop").hidden) { $("#healthPop").hidden = true; return; } showHealth(); };
BUS.on("status", renderStatus);
BUS.on("cursor", ({lat, lng, z}) => { $("#stCursor").textContent = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lng).toFixed(3)}°${lng >= 0 ? "E" : "W"} · Z${z.toFixed(1)}`; });

// ================================================================ ops wall (full-screen globe, world clocks, live queue)
const WALL_ZONES = [["UTC", "UTC"], ["WASHINGTON", "America/New_York"], ["LONDON", "Europe/London"], ["KYIV", "Europe/Kyiv"], ["MOSCOW", "Europe/Moscow"], ["TEL AVIV", "Asia/Jerusalem"], ["TEHRAN", "Asia/Tehran"], ["BEIJING", "Asia/Shanghai"]];
const WALL_FMT = WALL_ZONES.map(([, tz]) => new Intl.DateTimeFormat("en-GB", {timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false}));
S.wall = false; let wallIdle = 0;
$("#wallBtn .ic").innerHTML = SVG.tv;
function setWall(on) {
  S.wall = on;
  $("#app").classList.toggle("wall", on); $("#wall").hidden = !on;
  $("#alertPop").hidden = true; $("#healthPop").hidden = true;
  if (on) {
    setView("map"); renderWall(); wallIdle = performance.now() - 6000;
    document.documentElement.requestFullscreen?.().catch(() => {});
    setTimeout(() => MAP.map?.flyTo({zoom: Math.min(MAP.map.getZoom(), 2.4), pitch: 0, bearing: 0, duration: 2200, essential: true}), 120);
  } else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  setTimeout(() => { applyPad(); MAP.map?.resize(); }, 80);
}
function renderWall() {
  if (!S.wall) return;
  const now = new Date();
  $("#wallClocks").innerHTML = WALL_ZONES.map(([n], i) => `<div class="${i ? "" : "utc"}"><b>${WALL_FMT[i].format(now)}</b><span>${n}</span></div>`).join("");
  const clash = (S.data.events?.countries || []).reduce((s, c) => s + c.conflict, 0);
  $("#wallKpis").innerHTML = [[(S.byType.threat || []).filter(o => nowS() <= o.end + 900).length, "Air threats", "#ff9a1f"], [(S.byType.alert || []).length, "Alert areas", "#ffc93d"],
    [(S.byType.aircraft || []).length, "Military aircraft", "#4aa8ff"], [(S.byType.vessel || []).length, "Vessels", "#2ee6c5"], [clash, "Clash reports 24h", "#ff5a4a"]]
    .map(([v, n, c]) => `<div><b style="color:${c}">${fmt(v)}</b><span>${n}</span></div>`).join("");
  const q = queueItems().filter(x => x.p <= 3 && !S.reviewed.has(x.key)).slice(0, 12);
  $("#wallQ").innerHTML = `<h3><i></i>PRIORITY QUEUE · ${q.length}</h3><div style="overflow:auto;flex:1">${q.map((x, i) => `<div class="wq" style="--c:${x.o.color || TYPES[x.o.type][2]};animation-delay:${i * 40}ms" data-id="${esc(x.o.id)}">
    <b>${esc(x.o.title)}</b><small><span class="pri" style="--pc:${PRI[x.p]}">P${x.p}</span>${esc(x.why)}<span class="eta">${esc(x.eta || "")}</span></small></div>`).join("") || '<p class="empty">Queue clear.</p>'}</div>`;
}
$("#wallBtn").onclick = () => setWall(!S.wall);
$("#wallX").onclick = () => setWall(false);
$("#wallQ").onclick = e => { const r = e.target.closest("[data-id]"); if (!r) return; wallIdle = performance.now() + 25000; select(r.dataset.id); MAP.flyTo(S.O.get(r.dataset.id)); };
setInterval(() => { if (S.wall) { const n = new Date(); $$("#wallClocks b").forEach((b, i) => b.textContent = WALL_FMT[i].format(n)); } }, 1000);
setInterval(renderWall, 15000);
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && S.wall) setWall(false); });
// slow auto-rotation of the globe while nobody touches it
["mousedown", "wheel", "touchstart", "keydown"].forEach(ev => window.addEventListener(ev, () => { if (S.wall) wallIdle = performance.now(); }, {passive: true}));
(function spin() {
  requestAnimationFrame(spin);
  if (!S.wall || REDUCED || !MAP.ready || performance.now() - wallIdle < 8000 || MAP.map.isMoving()) return;
  const c = MAP.map.getCenter(); MAP.map.setCenter([c.lng + .025, c.lat]);
})();

// ================================================================ keyboard
window.addEventListener("keydown", e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#q").focus(); $("#q").select(); return; }
  if (typing) return;
  if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  else if (e.key === "Escape") { if (S.wall) setWall(false); else select(null); }
  else if (e.key.toLowerCase() === "w") setWall(!S.wall);
  else if (e.key === "1") setView("map"); else if (e.key === "2") setView("graph"); else if (e.key === "3") setView("table");
  else if (e.key.toLowerCase() === "f" && S.sel) { setView("map"); MAP.flyTo(S.O.get(S.sel)); }
  else if (e.key.toLowerCase() === "e" && S.sel) exploreInGraph(S.sel);
  else if (e.key.toLowerCase() === "p" && S.sel) togglePin(S.sel);
  else if (e.key === " ") { e.preventDefault(); togglePlay(); }
});

// ================================================================ ontology rebuild
let buildTimer = 0;
function schedule() { clearTimeout(buildTimer); buildTimer = setTimeout(rebuild, 250); }
function rebuild() {
  ONT.build();
  if (S.sel && !S.O.has(S.sel)) S.sel = S.sel; // keep id; inspector shows empty if gone
  MAP.refresh(); renderLeft(); renderInspector(); renderSelbar(); renderHud(); renderTable(); drawTimeline(); evalWatch();
  if (S.dock === "brief") renderBrief(); if (S.dock === "reports") renderReports(); renderWall();
  if (!S.firstSel && S.pendingSel && S.O.has(S.pendingSel)) { S.firstSel = true; select(S.pendingSel, true); }
}

// ================================================================ feeds
async function loadFlights() {
  const d = await api("/api/flights", "flights"); if (!d) return;
  const seen = new Set();
  for (const a of d.ac) { seen.add(a.hex); const t = S.trails[a.hex] ||= [], l = t.at(-1); if (!l || l[0] !== a.lon || l[1] !== a.lat) t.push([a.lon, a.lat]); if (t.length > 14) t.shift(); }
  for (const h of Object.keys(S.trails)) if (!seen.has(h)) delete S.trails[h];
  S.data.flights = d; setStatus("flights", "ok", `${d.ac.length} aircraft`); schedule();
}
async function loadFleet() { const d = await api("/api/fleet", "fleet"); if (d) { S.data.fleet = d; setStatus("fleet", "ok", `${d.ships.length} ships · ${(d.date || "").slice(5, 16)}`); schedule(); } }
async function loadBaltic() { const d = await api("/api/baltic", "baltic"); if (d) { S.data.baltic = d; setStatus("baltic", "ok", `${d.ships.length} ships`); schedule(); } }
async function loadOutages() { const d = await api("/api/outages", "outages"); if (d) { S.data.outages = d; setStatus("outages", "ok", `${d.countries.length} countries`); schedule(); } }
async function loadEvents() {
  const d = await api("/api/events?hours=24", "events"); if (!d) return;
  S.data.events = d; const full = d.loaded >= 95;
  setStatus("events", full ? "ok" : "wait", full ? `${d.clusters.length} clusters · ${d.links.length} links` : `loading ${d.loaded}/96 files`);
  if (!full) setTimeout(loadEvents, 8000);
  schedule();
}
async function loadAttacks() {
  const h = S.time.span > 24 ? 72 : 24;
  const d = await api("/api/attacks?hours=" + h, "attacks"); if (!d || !Array.isArray(d.events)) return;
  S.data.attacks = d;
  const stale = !d.ok || nowS() - d.ok > 300;
  setStatus("attacks", stale || !d.filled ? "wait" : "ok", stale ? "waiting for channel" : `${d.events.filter(e => e.t > nowS() - 86400).length} warnings in 24h`);
  if (!d.filled) setTimeout(loadAttacks, 6000);
  schedule();
}
async function loadAirAlerts() { const d = await api("/api/airalerts", "alerts"); if (d) { S.data.air = d; setStatus("alerts", "ok", `${(d.ua || []).length} UA regions · ${(d.il || []).length} IL`); schedule(); } }
async function loadRaids() { const d = await api("/api/raids"); if (d) { S.data.raids = d; renderBrief(); } }
async function loadFront() {
  const d = await api("/api/front?days=" + S.frontDays, "front"); if (!d?.latest) return;
  S.data.front = d; setStatus("front", "ok", `${dmy(d.latest.t)} · ${d.gained.length + d.lost.length} changes`); MAP.drawFront(); schedule(); renderBrief();
}
async function loadCameras() { const d = await api("/api/cameras", "cameras"); if (d?.cams) { S.data.cameras = d; setStatus("cameras", "ok", `${fmt(d.cams.length)} cameras · ${Object.values(d.counts).filter(Boolean).length} operators`); schedule(); } }
async function loadFires() { const d = await api("/api/fires", "fires"); if (d?.cells) { S.data.fires = d; setStatus("fires", "ok", `${fmt(d.cells.length)} cells · 24h`); schedule(); } }
async function loadNews() { const d = await api("/api/news", "news"); if (d) { S.data.news = d; setStatus("news", "ok", `${d.items.length} headlines · ${d.outlets.length} outlets`); schedule(); } }

// ================================================================ boot
(async function boot() {
  const qs = new URLSearchParams(location.search);
  S.pendingSel = qs.get("sel");
  renderStatus(); updateRail(); renderLeft(true); renderInspector(); renderLegend(); placeBrush();
  const [world, ob] = await Promise.all([api("/api/world", "events"), api("/api/oblasts")]);
  S.data.world = world; S.data.oblasts = ob; indexWorld(world);
  MAP.init();
  GRAPH.init($("#graph"));
  BUS.on("map-ready", () => { MAP.setOblasts(ob); applyPad(); });
  rebuild();
  loadEvents(); loadFlights(); loadFleet(); loadBaltic(); loadOutages(); loadFront(); loadAttacks(); loadAirAlerts(); loadRaids(); loadNews(); loadFires(); loadCameras();
  setInterval(loadFlights, 30000); setInterval(loadBaltic, 60000); setInterval(loadAttacks, 30000); setInterval(loadAirAlerts, 20000);
  setInterval(loadEvents, 300000); setInterval(loadNews, 600000); setInterval(loadOutages, 600000); setInterval(loadFires, 1800000); setInterval(loadCameras, 21600000);
  setInterval(loadFleet, 3600000); setInterval(loadFront, 1800000); setInterval(loadRaids, 3600000);
  setInterval(() => { renderHud(); if (S.panel === "queue") renderLeft(); if (S.time.mode === "live") { MAP.refresh(); } }, 15000);
  if (qs.get("view")) setView(qs.get("view"));
})();
