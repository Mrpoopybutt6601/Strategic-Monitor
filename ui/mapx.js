// Strategic Monitor — map extensions: imagery basemaps, relief and 3D terrain, day/night terminator,
// range rings, spatial (radius) search, overview minimap, compass/camera toolbar, MGRS readout.
"use strict";

const MAPX = (() => {
  let map, mini, ready = false, spatial = null;
  const BASES = {
    dark: ["Dark", "Vector map with terrain relief"],
    satellite: ["Satellite", "High-resolution imagery"],
    hybrid: ["Hybrid", "Imagery with borders and place names"],
    today: ["Today (NASA)", "Daily satellite pass, real clouds · ~375 m"],
  };
  const st = {base: localStorage.getItem("sm.base") || "hybrid", terrain: localStorage.getItem("sm.terrain") === "1"};
  const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  const ATTR_SAT = 'Imagery © <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics';
  const ATTR_DEM = 'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>';
  // NASA GIBS: daily VIIRS true colour and 10-minute geostationary imagery
  const GIBS = (layer, time, level, ext) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${time}/GoogleMapsCompatible_Level${level}/{z}/{y}/{x}.${ext}`;
  const ATTR_GIBS = 'Daily / live imagery: <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>, FIRMS';
  // NASA's daily tiles are JPEG: areas not yet imaged (or between swaths) are solid black. A small tile handler turns those
  // no-data pixels transparent, so yesterday's pass shows underneath instead of black.
  const VIIRS = [["viirs-prev", "VIIRS_NOAA20_CorrectedReflectance_TrueColor", -1], ["viirs-n21", "VIIRS_NOAA21_CorrectedReflectance_TrueColor", 0], ["viirs-n20", "VIIRS_NOAA20_CorrectedReflectance_TrueColor", 0]];
  const viirsUrl = (layer, day) => GIBS(layer, day, 9, "jpg").replace("https://", "gibsx://");
  maplibregl.addProtocol("gibsx", async (params, abort) => {
    const res = await fetch(params.url.replace("gibsx://", "https://"), {signal: abort?.signal});
    if (!res.ok) throw new Error("tile " + res.status);
    const bm = await createImageBitmap(await res.blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d", {willReadFrequently: true});
    g.drawImage(bm, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
    let any = false;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 14) { d[i + 3] = 0; any = true; }
    if (any) g.putImageData(img, 0, 0);
    return {data: await (await c.convertToBlob({type: "image/png"})).arrayBuffer()};
  });
  const GEOS = [["geo-hima", "Himawari_AHI_Band13_Clean_Infrared"], ["geo-west", "GOES-West_ABI_GeoColor"], ["geo-east", "GOES-East_ABI_GeoColor"]];
  let imgDay = null, geoTime = null;
  st.pickDay = null;        // a date the user picked; otherwise the imagery follows the timeline
  const ymd = t => new Date(t * 1000).toISOString().slice(0, 10);

  // ---------------------------------------------------------------- setup (after MAP has built its layers)
  function setup() {
    map = MAP.map;
    const base = MAP.baseLayers, firstSym = base.find(l => l.type === "symbol")?.id;
    const afterBg = base[1]?.id;
    map.addSource("sat", {type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: ATTR_SAT});
    map.addLayer({id: "sat", type: "raster", source: "sat", paint: {"raster-saturation": -.18, "raster-contrast": .08, "raster-brightness-max": .92, "raster-fade-duration": 250}}, afterBg);
    map.addSource("dem-hs", {type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium", attribution: ATTR_DEM});
    map.addLayer({id: "relief", type: "hillshade", source: "dem-hs", paint: {"hillshade-exaggeration": .45, "hillshade-shadow-color": "rgba(0,0,0,.55)", "hillshade-highlight-color": "rgba(150,185,230,.10)", "hillshade-accent-color": "rgba(0,0,0,.25)"}}, firstSym);
    map.addSource("dem", {type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium"});
    // daily NASA imagery: yesterday under today's two passes fills the swath gaps; fades into the detailed mosaic when zoomed in
    for (const [id, layer, off] of VIIRS) {
      map.addSource(id, {type: "raster", tiles: [viirsUrl(layer, ymd(nowS() + off * 86400))], tileSize: 256, maxzoom: 9, attribution: ATTR_GIBS});
      map.addLayer({id, type: "raster", source: id, layout: {visibility: "none"}, paint: {"raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 1, 10, 0], "raster-fade-duration": 300, "raster-contrast": .05}}, "relief");
    }
    // geostationary, about every 10 minutes (GOES East/West colour; Himawari infrared over Asia-Pacific)
    for (const [id, layer] of GEOS) {
      map.addSource(id, {type: "raster", tiles: [GIBS(layer, "default", 7, "png")], tileSize: 256, maxzoom: 7, attribution: ATTR_GIBS});
      map.addLayer({id, type: "raster", source: id, layout: {visibility: "none"}, paint: {"raster-opacity": id === "geo-hima" ? .55 : .8, "raster-fade-duration": 400}}, "relief");
    }

    // night side, under the objects
    map.addSource("night", {type: "geojson", data: fc([])});
    map.addLayer({id: "night", type: "fill", source: "night", paint: {"fill-color": "#020611", "fill-opacity": .42, "fill-antialias": false}}, "country-fill");
    map.addSource("night-edge", {type: "geojson", data: fc([])});
    map.addLayer({id: "night-edge", type: "line", source: "night-edge", paint: {"line-color": "#ffcf70", "line-width": 1, "line-opacity": .35, "line-blur": 2}}, "country-fill");

    // range rings around the selection + radius-search circle
    map.addSource("rings", {type: "geojson", data: fc([])});
    map.addLayer({id: "rings", type: "line", source: "rings", filter: ["==", ["get", "k"], "ring"], paint: {"line-color": "#f0cf55", "line-width": 1, "line-opacity": .7, "line-dasharray": [4, 3]}});
    map.addLayer({id: "ring-ticks", type: "line", source: "rings", filter: ["==", ["get", "k"], "tick"], paint: {"line-color": "#f0cf55", "line-width": 1.2, "line-opacity": .8}});
    map.addLayer({id: "ring-labels", type: "symbol", source: "rings", filter: ["==", ["get", "k"], "label"], layout: {"text-field": ["get", "t"], "text-font": MAP.textFont, "text-size": 10, "text-letter-spacing": .06, "text-allow-overlap": true},
      paint: {"text-color": "#ffe58a", "text-halo-color": "rgba(0,0,0,.9)", "text-halo-width": 1.4}});
    map.addSource("search", {type: "geojson", data: fc([])});
    map.addLayer({id: "search-fill", type: "fill", source: "search", filter: ["==", ["geometry-type"], "Polygon"], paint: {"fill-color": "#5b8cff", "fill-opacity": .14}});
    map.addLayer({id: "search-line", type: "line", source: "search", filter: ["==", ["geometry-type"], "Polygon"], paint: {"line-color": "#8fb0ff", "line-width": 1.5}});
    map.addLayer({id: "search-label", type: "symbol", source: "search", filter: ["==", ["geometry-type"], "Point"], layout: {"text-field": ["get", "t"], "text-font": MAP.textFont, "text-size": 11, "text-allow-overlap": true},
      paint: {"text-color": "#cfe0ff", "text-halo-color": "rgba(0,0,0,.9)", "text-halo-width": 1.5}});

    ready = true;
    applyBase(); terminator(); rings(); imagery(true);
    setInterval(() => imagery(true), 600000);
    map.once("idle", () => setTerrain(st.terrain, false));
    map.on("move", onMove); map.on("zoomend", rings); map.on("mousemove", e => readout(e.lngLat)); map.on("click", onClick);
    map.on("mousemove", e => { if (spatial?.c) drawSearch(spatial.c, km(spatial.c[1], spatial.c[0], e.lngLat.lat, e.lngLat.lng)); });
    buildToolbar(); buildMini(); onMove();
    setInterval(terminator, 60000);
  }

  // ---------------------------------------------------------------- basemap
  function applyBase() {
    if (!ready) return;
    const b = st.base, labels = S.overlays.has("labels");
    for (const l of MAP.baseLayers) {
      if (l.type === "background") continue;
      const isLabel = l.type === "symbol", isBoundary = /boundar|admin/i.test(l.id);
      const on = b === "dark" ? (!isLabel || labels) : (b === "hybrid" || b === "today") ? ((isLabel && labels) || isBoundary) : false;
      if (map.getLayer(l.id)) map.setLayoutProperty(l.id, "visibility", on ? "visible" : "none");
    }
    const sat = b !== "dark";
    map.setLayoutProperty("sat", "visibility", sat ? "visible" : "none");
    map.setPaintProperty("sat", "raster-opacity", b === "today" ? ["interpolate", ["linear"], ["zoom"], 7.5, 0, 9.5, 1] : 1);
    for (const [id] of VIIRS) map.setLayoutProperty(id, "visibility", b === "today" ? "visible" : "none");
    for (const [id] of GEOS) map.setLayoutProperty(id, "visibility", S.overlays.has("geo") ? "visible" : "none");
    map.setLayoutProperty("relief", "visibility", !sat && S.overlays.has("relief") ? "visible" : "none");
    map.setPaintProperty("country-line", "line-color", sat ? "rgba(255,255,255,.38)" : "#3a4654");
    map.setPaintProperty("night", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 3, sat ? .45 : .3, 7, sat ? .18 : .12, 10, 0]);
    map.setLayoutProperty("night", "visibility", S.overlays.has("night") ? "visible" : "none");
    map.setLayoutProperty("night-edge", "visibility", S.overlays.has("night") ? "visible" : "none");
    $("#app").dataset.basemap = b;
    imgTag();
    $$("#basePop [data-base]").forEach(x => x.setAttribute("aria-pressed", x.dataset.base === b));
  }
  function imagery(force) {
    if (!ready) return;
    const T = S.time, t = T.mode === "live" ? nowS() : (T.T ?? T.t1);
    const day = st.pickDay || ymd(t);
    if (force || day !== imgDay) {
      imgDay = day;
      const d0 = Date.parse(day + "T12:00:00Z") / 1000;
      for (const [id, layer, off] of VIIRS) map.getSource(id)?.setTiles([viirsUrl(layer, ymd(d0 + off * 86400))]);
    }
    // geostationary: latest in live mode (refreshed every 10 min), the matching 10-minute slot in replay
    const gt = T.mode === "live" ? "default" : new Date(Math.floor(t / 600) * 600 * 1000).toISOString().slice(0, 19) + "Z";
    if (force || gt !== geoTime) {
      geoTime = gt;
      const bust = T.mode === "live" ? `?v=${Math.floor(nowS() / 600)}` : "";
      for (const [id, layer] of GEOS) map.getSource(id)?.setTiles([GIBS(layer, gt, 7, "png") + bust]);
    }
    imgTag();
  }
  function imgTag() {
    const el = $("#imgTag"); if (!el) return;
    const parts = [];
    if (st.base === "today") parts.push(`<b>NASA VIIRS</b> ${imgDay || ""} · daily · ~375 m${st.pickDay ? "" : " · follows timeline"}`);
    else if (st.base !== "dark") parts.push(`<b>Esri mosaic</b> · detailed, captured over several years`);
    if (S.overlays.has("geo")) parts.push(`<b>Geostationary</b> ${geoTime === "default" ? "latest (~10 min)" : (geoTime || "").slice(11, 16) + "Z"}`);
    el.innerHTML = parts.join("<br>"); el.hidden = !parts.length;
  }
  function setBase(b) { st.base = b; localStorage.setItem("sm.base", b); applyBase(); }

  function setTerrain(on, animate = true) {
    st.terrain = on; localStorage.setItem("sm.terrain", on ? "1" : "0");
    try { map.setTerrain(on ? {source: "dem", exaggeration: 1.4} : null); } catch (e) { console.warn("terrain", e); }
    syncButtons();
    if (animate) map.easeTo({pitch: on ? Math.max(map.getPitch(), 58) : 0, duration: 1200});
    $("#tbTerrain")?.setAttribute("aria-pressed", on);
  }

  // ---------------------------------------------------------------- day / night terminator
  function sun(t) {
    const d = t / 86400 - 10957.5, r = D2R;
    const g = (357.529 + .98560028 * d) * r, q = 280.459 + .98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = (23.439 - .00000036 * d) * r;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * R2D, dec = Math.asin(Math.sin(e) * Math.sin(L)) * R2D;
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    let lon = ra - gmst * 15; lon = ((lon + 540) % 360) - 180;
    return {lon, dec};
  }
  function terminator() {
    if (!ready) return;
    const t = S.time.mode === "live" ? nowS() : (S.time.T ?? S.time.t1), {lon: sl, dec} = sun(t), line = [];
    const td = Math.tan(dec * D2R) || 1e-6;
    for (let lo = -180; lo <= 180; lo += 2) line.push([lo, clamp(Math.atan(-Math.cos((lo - sl) * D2R) / td) * R2D, -85, 85)]);
    const pole = dec > 0 ? -85 : 85;
    map.getSource("night").setData(fc([{type: "Feature", geometry: {type: "Polygon", coordinates: [[...line, [180, pole], [-180, pole], line[0]]]}, properties: {}}]));
    map.getSource("night-edge").setData(fc([{type: "Feature", geometry: {type: "LineString", coordinates: line}, properties: {}}]));
  }

  // ---------------------------------------------------------------- range rings (selection)
  function circle([lon, lat], rkm, n = 96) {
    const pts = [], d = rkm / 6371, la = lat * D2R, lo = lon * D2R;
    for (let i = 0; i <= n; i++) {
      const b = i / n * 2 * Math.PI, la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
      const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
      pts.push([lo2 * R2D, la2 * R2D]);
    }
    for (let i = 1; i < pts.length; i++) { while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360; while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360; }
    return pts;
  }
  const dest = ([lon, lat], rkm, brg) => circle([lon, lat], rkm, 360)[Math.round(((brg % 360) + 360) % 360)];
  const fmtKm = r => r >= 1 ? `${fmt(r)} km` : `${fmt(r * 1000)} m`;
  function rings() {
    if (!ready) return;
    const o = S.sel && S.O.get(S.sel);
    if (!o || o.lat == null || !S.overlays.has("rings") || o.type === "country") { map.getSource("rings").setData(fc([])); return; }
    const z = map.getZoom(), set = z >= 11 ? [.5, 1, 2] : z >= 9 ? [2, 5, 10] : z >= 7 ? [10, 25, 50] : z >= 5 ? [50, 100, 250] : z >= 3 ? [250, 500, 1000] : [500, 1000, 2000];
    const c = [o.lon, o.lat], F = [], outer = set[set.length - 1];
    for (const r of set) {
      F.push({type: "Feature", geometry: {type: "LineString", coordinates: circle(c, r)}, properties: {k: "ring"}});
      F.push(pt(...dest(c, r, 45), {k: "label", t: fmtKm(r)}));
    }
    for (let b = 0; b < 360; b += 10) {
      const len = b % 90 === 0 ? .12 : b % 30 === 0 ? .07 : .035;
      F.push({type: "Feature", geometry: {type: "LineString", coordinates: [dest(c, outer, b), dest(c, outer * (1 - len), b)]}, properties: {k: "tick"}});
      if (b % 90 === 0) F.push(pt(...dest(c, outer * 1.08, b), {k: "label", t: ["N", "E", "S", "W"][b / 90]}));
    }
    map.getSource("rings").setData(fc(F));
  }

  // ---------------------------------------------------------------- spatial (radius) search
  function startSearch() {
    spatial = {c: null}; $("#map").classList.add("drawing"); map.getCanvas().style.cursor = "crosshair";
    BUS.emit("toast", {msg: "Click the centre, then click again to set the radius · Esc to cancel"});
  }
  function cancelSearch() { spatial = null; $("#map").classList.remove("drawing"); map.getCanvas().style.cursor = ""; }
  function drawSearch(c, r) {
    map.getSource("search").setData(fc([{type: "Feature", geometry: {type: "Polygon", coordinates: [circle(c, r)]}, properties: {}}, pt(...dest(c, r, 90), {t: "R " + fmtKm(r)})]));
  }
  function clearSearch() { map.getSource("search")?.setData(fc([])); S.spatial = null; }
  function onClick(e) {
    if (!spatial) return;
    e.preventDefault?.();
    if (!spatial.c) { spatial.c = [e.lngLat.lng, e.lngLat.lat]; return; }
    const c = spatial.c, r = Math.max(.2, km(c[1], c[0], e.lngLat.lat, e.lngLat.lng));
    cancelSearch(); drawSearch(c, r);
    S.spatial = {c, r};
    BUS.emit("spatial", S.spatial);
  }
  window.addEventListener("keydown", e => { if (e.key === "Escape" && spatial) { cancelSearch(); map.getSource("search").setData(fc([])); } });
  const isSearching = () => !!spatial;

  // ---------------------------------------------------------------- toolbar + compass
  const TB = {
    base: '<svg viewBox="0 0 16 16"><path d="M8 1.5l6.5 3.5L8 8.5 1.5 5z"/><path d="M1.5 8L8 11.5 14.5 8M1.5 11L8 14.5 14.5 11"/></svg>',
    globe: SVG.globe,
    terrain: '<svg viewBox="0 0 16 16"><path d="M1 13.5l4.5-7 3 4.5 2-3 4.5 5.5z"/><path d="M10.5 3.5l1 1.5"/></svg>',
    top: '<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1"/><circle cx="8" cy="8" r="1.2" class="f"/></svg>',
    iso: '<svg viewBox="0 0 16 16"><path d="M8 2l6 3.5v5L8 14l-6-3.5v-5z"/><path d="M2 5.5L8 9l6-3.5M8 9v5"/></svg>',
    rings: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5" stroke-dasharray="2 1.5"/><circle cx="8" cy="8" r="3.5"/><circle cx="8" cy="8" r=".8" class="f"/></svg>',
    search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="5.5" stroke-dasharray="2 1.5"/><path d="M11 11l3.5 3.5"/><circle cx="7" cy="7" r="1" class="f"/></svg>',
    night: '<svg viewBox="0 0 16 16"><path d="M12.5 10.5A5.5 5.5 0 0 1 5.5 3.5a5.5 5.5 0 1 0 7 7z"/></svg>',
    alt: '<svg viewBox="0 0 16 16"><path d="M4 14.5h8"/><path d="M8 14.5V5"/><path d="M8 1.5l3 3.5H5z" class="f"/></svg>',
    geo: '<svg viewBox="0 0 16 16"><path d="M4.5 10.5a3 3 0 0 1 .4-6 4 4 0 0 1 7.6 1.3 2.4 2.4 0 0 1-.5 4.7z"/><path d="M6 13.5l1-1.5M9 13.5l1-1.5"/></svg>',
    mini: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3" width="13" height="10" rx="1"/><rect x="8.5" y="8" width="4.5" height="3.5" class="f"/></svg>',
  };
  function buildToolbar() {
    const hud = $("#mapTools");
    hud.innerHTML = `<div class="tools glass">
        <button data-tb="base" title="Basemap">${TB.base}</button>
        <button data-tb="globe" id="tbGlobe" title="Globe / flat">${TB.globe}</button>
        <button data-tb="terrain" id="tbTerrain" title="3D terrain">${TB.terrain}</button>
        <i class="sep"></i>
        <button data-tb="top" title="Top-down camera">${TB.top}</button>
        <button data-tb="iso" title="Isometric camera">${TB.iso}</button>
        <i class="sep"></i>
        <button data-tb="alt" id="tbAlt" title="Aircraft altitude in 3D (tilt the map; heights ×3)">${TB.alt}</button>
        <button data-tb="rings" id="tbRings" title="Range rings on selection">${TB.rings}</button>
        <button data-tb="search" title="Search within a radius">${TB.search}</button>
        <button data-tb="night" id="tbNight" title="Day / night">${TB.night}</button>
        <button data-tb="geo" id="tbGeo" title="Live clouds, ~10 min (GOES / Himawari)">${TB.geo}</button>
        <button data-tb="mini" id="tbMini" title="Overview map">${TB.mini}</button>
      </div>
      <button class="compass glass" id="compass" title="Reset north and pitch"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" class="o"/><g id="needle"><path d="M20 5l4 15h-8z" class="n"/><path d="M20 35l-4-15h8z" class="s"/></g></svg>
        <span id="cmpB">0°</span><span id="cmpP">0°</span></button>
      <div class="basepop glass" id="basePop" hidden>${Object.entries(BASES).map(([k, [n, d]]) => `<button data-base="${k}"><i class="sw ${k}"></i><b>${n}</b><small>${d}</small></button>`).join("")}
        <div class="daypick"><span class="lbl">Imagery date</span><input type="date" id="dayPick"><button class="btn" id="dayFollow" title="Follow the timeline">Follow timeline</button></div>
        <label class="ov" style="padding:8px 10px"><input type="checkbox" id="geoT" ${S.overlays.has("geo") ? "checked" : ""}><span class="tg"></span><div><span>Live clouds · 10 min</span><small>GOES (Americas), Himawari IR (Asia-Pacific)</small></div></label>
        <label class="ov" style="padding:8px 10px"><input type="checkbox" id="reliefT" ${S.overlays.has("relief") ? "checked" : ""}><span class="tg"></span><div><span>Terrain relief</span><small>Shading on the dark map</small></div></label></div>`;
    hud.onclick = e => {
      const b = e.target.closest("[data-tb]"), bp = e.target.closest("#basePop [data-base]");
      if (bp) { setBase(bp.dataset.base); return; }
      if (e.target.closest("#compass")) { map.easeTo({bearing: 0, pitch: 0, duration: 800}); return; }
      if (!b) return;
      const k = b.dataset.tb;
      if (k === "base") { $("#basePop").hidden = !$("#basePop").hidden; return; }
      if (k === "globe") { const g = localStorage.getItem("sm.globe") === "0"; localStorage.setItem("sm.globe", g ? "1" : "0"); MAP.setProjection(g); map.once("idle", () => setTerrain(st.terrain, false)); syncButtons(); }
      if (k === "terrain") setTerrain(!st.terrain);
      if (k === "top") map.easeTo({pitch: 0, bearing: 0, duration: 900});
      if (k === "iso") { if (!st.terrain && map.getZoom() > 6) setTerrain(true, false); map.easeTo({pitch: 62, bearing: map.getBearing() || -25, duration: 1100}); }
      if (k === "rings") toggleOverlay("rings");
      if (k === "night") { toggleOverlay("night"); terminator(); }
      if (k === "mini") toggleOverlay("mini");
      if (k === "geo") { toggleOverlay("geo"); imagery(true); const g = $("#geoT"); if (g) g.checked = S.overlays.has("geo"); }
      if (k === "alt") { toggleOverlay("alt3d"); if (S.overlays.has("alt3d") && map.getPitch() < 15) map.easeTo({pitch: 55, duration: 900}); MAP.refresh(); }
      if (k === "search") startSearch();
    };
    $("#reliefT").onchange = e => toggleOverlay("relief", e.target.checked);
    $("#geoT").onchange = e => { toggleOverlay("geo", e.target.checked); imagery(true); };
    const dp = $("#dayPick"), today = ymd(nowS());
    dp.max = today; dp.min = ymd(nowS() - 60 * 86400); dp.value = imgDay || today;
    dp.onchange = () => { st.pickDay = dp.value || null; if (st.base !== "today") setBase("today"); imagery(true); };
    $("#dayFollow").onclick = () => { st.pickDay = null; imagery(true); dp.value = imgDay; };
    document.addEventListener("click", e => { if (!e.target.closest("#mapTools")) $("#basePop").hidden = true; });
    syncButtons();
  }
  function toggleOverlay(k, on) {
    on = on ?? !S.overlays.has(k); on ? S.overlays.add(k) : S.overlays.delete(k); persist();
    applyBase(); rings(); syncButtons();
    $("#mini").hidden = !S.overlays.has("mini");
    if (S.overlays.has("mini")) { mini?.resize(); onMove(); }
  }
  function syncButtons() {
    $("#tbGlobe")?.setAttribute("aria-pressed", localStorage.getItem("sm.globe") !== "0");
    $("#tbTerrain")?.setAttribute("aria-pressed", st.terrain);
    for (const k of ["rings", "night", "mini"]) $("#tb" + k[0].toUpperCase() + k.slice(1))?.setAttribute("aria-pressed", S.overlays.has(k));
    $("#tbAlt")?.setAttribute("aria-pressed", S.overlays.has("alt3d"));
    $("#tbGeo")?.setAttribute("aria-pressed", S.overlays.has("geo"));
  }

  // ---------------------------------------------------------------- overview minimap
  function buildMini() {
    $("#mini").hidden = !S.overlays.has("mini");
    try {
      mini = new maplibregl.Map({container: "mini", interactive: false, attributionControl: false, center: [20, 25], zoom: -.4, renderWorldCopies: false,
        style: {version: 8, sources: {w: {type: "geojson", data: S.data.world || fc([])}, v: {type: "geojson", data: fc([])}},
          layers: [{id: "bg", type: "background", paint: {"background-color": "#070b10"}}, {id: "land", type: "fill", source: "w", paint: {"fill-color": "#1c2733"}},
            {id: "edge", type: "line", source: "w", paint: {"line-color": "#2c3a4a", "line-width": .4}},
            {id: "vf", type: "fill", source: "v", paint: {"fill-color": "#3d8bfd", "fill-opacity": .18}}, {id: "vl", type: "line", source: "v", paint: {"line-color": "#8fbaff", "line-width": 1.2}}]}});
      $("#mini").onclick = e => { const r = $("#mini").getBoundingClientRect(), ll = mini.unproject([e.clientX - r.left, e.clientY - r.top]); map.flyTo({center: ll, essential: true}); };
    } catch (e) { console.warn("minimap", e); }
  }
  let lastMove = 0;
  function onMove() {
    const b = map.getBearing(), p = map.getPitch();
    $("#needle")?.setAttribute("transform", `rotate(${-b} 20 20)`);
    if ($("#cmpB")) { $("#cmpB").textContent = `${Math.round((b + 360) % 360)}°`; $("#cmpP").textContent = `${Math.round(p)}°`; }
    const now = performance.now(); if (now - lastMove < 120 || !mini || !S.overlays.has("mini")) return; lastMove = now;
    const c = map.getCenter(), z = map.getZoom(), w = clamp(360 / 2 ** z * 2.2, .5, 180), h = clamp(w * .6, .3, 80);
    mini.getSource("v")?.setData(fc([{type: "Feature", geometry: {type: "Polygon", coordinates: [[[c.lng - w, c.lat - h], [c.lng + w, c.lat - h], [c.lng + w, c.lat + h], [c.lng - w, c.lat + h], [c.lng - w, c.lat - h]]]}, properties: {}}]));
  }

  // ---------------------------------------------------------------- coordinate readout (decimal + MGRS)
  function mgrs(lat, lon) {
    if (lat < -80 || lat > 84) return "—";
    let zone = Math.floor((lon + 180) / 6) + 1;
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
    const a = 6378137, f = 1 / 298.257223563, k0 = .9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const phi = lat * D2R, lam = lon * D2R, lam0 = ((zone - 1) * 6 - 180 + 3) * D2R;
    const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
    const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
    let Nn = k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    if (lat < 0) Nn += 10000000;
    const band = "CDEFGHJKLMNPQRSTUVWXX"[Math.floor((lat + 80) / 8)];
    const col = ["STUVWXYZ", "ABCDEFGH", "JKLMNPQR"][zone % 3][Math.floor(E / 100000) - 1];
    const row = "ABCDEFGHJKLMNPQRSTUV"[(Math.floor(Nn / 100000) + (zone % 2 === 0 ? 5 : 0)) % 20];
    const pad = v => String(Math.floor(v % 100000)).padStart(5, "0");
    return `${zone}${band} ${col}${row} ${pad(E)} ${pad(Nn)}`;
  }
  function readout(ll) {
    const el = $("#coord"); if (!el) return;
    el.innerHTML = `<b>${Math.abs(ll.lat).toFixed(5)}°${ll.lat >= 0 ? "N" : "S"}, ${Math.abs(ll.lng).toFixed(5)}°${ll.lng >= 0 ? "E" : "W"}</b><span>MGRS ${mgrs(ll.lat, ll.lng)}</span>`;
  }

  BUS.on("map-ready", () => setTimeout(setup, 0));
  BUS.on("time", () => { terminator(); imagery(); });
  return {applyBase, rings, terminator, clearSearch, isSearching, mgrs, circle, get base() { return st.base; }};
})();
