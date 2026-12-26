// Strategic Monitor — map engine (MapLibre). Draws ontology objects by type; selection, links, time.
"use strict";

const MAP = (() => {
  let map, ready = false, TF = null, BASE_LABELS = [], BASE_ALL = [], comets = [], drawing = null;
  const SRC = {};                      // source id -> last data, to avoid needless setData
  const setData = (id, data) => { const s = map?.getSource(id); if (s) s.setData(data); };
  const OBJ_LAYERS = ["camera", "fire-core", "aircraft", "aircraft-frame", "vessel-icons", "vessel-frame", "facility", "facility-frame", "location", "strike-icons", "threat-icons", "event-dots", "outage", "zone-core", "change-fill", "alert-fill", "country-fill"];

  function init() {
    map = new maplibregl.Map({container: "map", style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json", center: [30, 35], zoom: 2.2,
      attributionControl: {compact: true}, maxZoom: 18, maxPitch: 78, fadeDuration: 0});
    map.addControl(new maplibregl.NavigationControl({showCompass: false}), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({unit: "metric"}), "bottom-left");
    map.on("mousemove", onMove);
    map.on("click", onClick);
    map.on("style.load", setup);
    map.on("moveend", () => BUS.emit("viewport"));
    map.on("pitchend", () => drawAlt3d(objs("aircraft")));
    window.addEventListener("keydown", e => { if (e.key === "Escape" && drawing) cancelDraw(); });
  }

  function setProjection(globe) {
    try {
      map.setProjection({type: globe ? "globe" : "mercator"});
      map.setSky({"sky-color": "#0a1a30", "horizon-color": "#6fa3e8", "fog-color": "#0b1626", "sky-horizon-blend": .55, "horizon-fog-blend": .6, "fog-ground-blend": .15,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 8, .4]});
    } catch (e) { console.warn(e); }
  }

  function addLabels() {
    // country / place labels from the base style were dropped (nolabels) — add our own, quieter
    const fl = map.getStyle().layers.find(l => l.type === "symbol" && Array.isArray(l.layout?.["text-font"]));
    TF = fl ? fl.layout["text-font"] : ["Montserrat Regular"];
    BASE_LABELS = map.getStyle().layers.filter(l => l.type === "symbol").map(l => l.id);
    BASE_ALL = map.getStyle().layers.map(l => ({id: l.id, type: l.type}));
  }

  function setup() {
    addLabels();
    setProjection(localStorage.getItem("sm.globe") !== "0");
    for (const [k, f] of Object.entries(ICONS)) map.addImage(k, iconImage(f), {sdf: true, pixelRatio: 2});
    map.addImage("pulse", pulseImage(), {pixelRatio: 2});
    const W = S.data.world || fc([]);
    const label = (field, extra = {}) => ({"text-field": ["get", field], "text-font": TF, "text-size": 10.5, "text-offset": [0, 1.25], "text-anchor": "top", "text-optional": true, "text-letter-spacing": .04, ...extra});

    // ---- countries: risk choropleth, borders, labels, selection
    map.addSource("world", {type: "geojson", data: W});
    map.addLayer({id: "country-fill", type: "fill", source: "world", paint: {
      "fill-color": ["interpolate", ["linear"], ["coalesce", ["feature-state", "risk"], 0], 0, "rgba(0,0,0,0)", 30, "#1d2a22", 45, "#4a3a17", 60, "#7a3412", 80, "#a3201a"],
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], 2, ["case", ["boolean", ["feature-state", "riskOn"], false], .38, 0], 5, ["case", ["boolean", ["feature-state", "riskOn"], false], .12, 0]]}});
    const grat = [];
    for (let lo = -180; lo <= 180; lo += 15) grat.push({type: "Feature", geometry: {type: "LineString", coordinates: Array.from({length: 33}, (_, i) => [lo, -80 + i * 5])}, properties: {major: lo % 45 === 0}});
    for (let la = -75; la <= 75; la += 15) grat.push({type: "Feature", geometry: {type: "LineString", coordinates: Array.from({length: 73}, (_, i) => [-180 + i * 5, la])}, properties: {major: la === 0}});
    map.addSource("grat", {type: "geojson", data: fc(grat)});
    map.addLayer({id: "grat", type: "line", source: "grat", paint: {"line-color": "#6d8fb8", "line-width": ["case", ["get", "major"], .8, .5], "line-opacity": ["interpolate", ["linear"], ["zoom"], 1, .22, 6, .08]}});
    map.addLayer({id: "country-line", type: "line", source: "world", paint: {"line-color": "#3a4654", "line-width": .6, "line-opacity": .8}});
    map.addLayer({id: "country-sel", type: "line", source: "world", paint: {"line-color": "#3d8bfd", "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 2.2, 0]}});

    // ---- air-raid alert regions
    map.addSource("oblasts", {type: "geojson", data: S.data.oblasts || fc([])});
    map.addLayer({id: "alert-fill", type: "fill", source: "oblasts", filter: ["in", ["get", "iso"], ["literal", []]], paint: {"fill-color": "#ffc93d", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3, .22, 7, .1]}});
    map.addLayer({id: "alert-line", type: "line", source: "oblasts", filter: ["in", ["get", "iso"], ["literal", []]], paint: {"line-color": "#ffc93d", "line-width": 1.2, "line-opacity": .7}});

    // ---- front (overlay) and territory changes (objects)
    map.addSource("front", {type: "geojson", data: fc([])});
    map.addLayer({id: "front-held", type: "fill", source: "front", filter: ["==", ["get", "k"], "held"], paint: {"fill-color": "#b3261e", "fill-opacity": .22}});
    map.addLayer({id: "front-line", type: "line", source: "front", filter: ["==", ["get", "k"], "held"], paint: {"line-color": "#ff5a4e", "line-width": ["interpolate", ["linear"], ["zoom"], 3, .7, 8, 2], "line-opacity": .85}});
    map.addLayer({id: "front-grey", type: "fill", source: "front", filter: ["==", ["get", "k"], "grey"], paint: {"fill-color": "#bcaaa4", "fill-opacity": .25}});
    map.addSource("changes", {type: "geojson", data: fc([])});
    map.addLayer({id: "change-fill", type: "fill", source: "changes", paint: {"fill-color": ["get", "color"], "fill-opacity": .9, "fill-antialias": false}});
    map.addSource("assaults", {type: "geojson", data: fc([])});
    map.addLayer({id: "assaults", type: "symbol", source: "assaults", layout: {"icon-image": "pulse", "icon-size": ["interpolate", ["linear"], ["zoom"], 4, .35, 9, .7], "icon-allow-overlap": true}});

    // ---- conflict zones
    map.addSource("zone", {type: "geojson", data: fc([])});
    map.addLayer({id: "zone-halo", type: "circle", source: "zone", paint: {"circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 14, 5, 60], "circle-color": ["get", "color"], "circle-opacity": .08, "circle-blur": .8}});
    map.addLayer({id: "zone-core", type: "circle", source: "zone", paint: {"circle-radius": 4, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.4}});

    // ---- country links (acts_on) + animated comets
    map.addSource("links", {type: "geojson", data: fc([])});
    map.addLayer({id: "links-base", type: "line", source: "links", layout: {"line-cap": "round"}, paint: {"line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["get", "w"], 3, .6, 30, 2], "line-opacity": .35}});
    map.addSource("comets", {type: "geojson", data: fc([]), lineMetrics: true});
    map.addLayer({id: "comets", type: "line", source: "comets", layout: {"line-cap": "round"}, paint: {"line-width": 2.2, "line-color": ["get", "color"],
      "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(255,255,255,0)", 1, "rgba(255,255,255,.95)"]}});

    // ---- fire / heat detections (FIRMS): global glow + pickable objects in conflict countries
    map.addSource("fire-all", {type: "geojson", data: fc([])});
    map.addLayer({id: "fire-all", type: "circle", source: "fire-all", paint: {"circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 6, 3, 10, 6], "circle-color": "#ff7b1a",
      "circle-opacity": ["interpolate", ["linear"], ["get", "age"], 0, .85, 1, .25], "circle-blur": .4}});
    map.addSource("fire", {type: "geojson", data: fc([])});
    map.addLayer({id: "fire-glow", type: "circle", source: "fire", paint: {"circle-radius": ["interpolate", ["linear"], ["get", "w"], 1, 7, 20, 18], "circle-color": ["get", "color"], "circle-opacity": .22, "circle-blur": 1}});
    map.addLayer({id: "fire-core", type: "circle", source: "fire", paint: {"circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 2.2, 8, 4.5], "circle-color": ["get", "color"], "circle-stroke-color": "rgba(255,240,200,.85)", "circle-stroke-width": .8}});

    // ---- events (GDELT clusters)
    map.addSource("event", {type: "geojson", data: fc([])});
    map.addLayer({id: "event-heat", type: "heatmap", source: "event", maxzoom: 7, filter: ["==", ["get", "kind"], "conflict"], paint: {
      "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 1, .2, 40, 1], "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, .7, 6, 1.8],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 10, 6, 30],
      "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)", .2, "rgba(120,20,10,.45)", .5, "rgba(220,50,30,.7)", 1, "rgba(255,200,160,.9)"],
      "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 0, .7, 7, 0]}});
    map.addLayer({id: "event-dots", type: "circle", source: "event", paint: {
      "circle-radius": ["interpolate", ["linear"], ["get", "w"], 1, 2.5, 5, 4, 20, 7, 80, 12, 300, 18], "circle-color": ["get", "color"],
      "circle-opacity": ["case", ["get", "coarse"], .25, .8], "circle-stroke-color": "rgba(255,255,255,.45)", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 2, 0, 5, .7]}});
    map.addSource("hot", {type: "geojson", data: fc([])});
    map.addLayer({id: "hot", type: "symbol", source: "hot", layout: {"icon-image": "pulse", "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["get", "w"], 5, .6, 100, 1.1]}});

    // ---- outages, strikes, facilities, locations
    map.addSource("outage", {type: "geojson", data: fc([])});
    map.addLayer({id: "outage", type: "circle", source: "outage", paint: {"circle-radius": ["interpolate", ["linear"], ["get", "w"], 1, 7, 100, 18], "circle-color": "rgba(241,91,181,.08)", "circle-stroke-color": "#f15bb5", "circle-stroke-width": 1.5}});
    map.addSource("strike", {type: "geojson", data: fc([])});
    map.addLayer({id: "strike-glow", type: "circle", source: "strike", paint: {"circle-radius": ["interpolate", ["linear"], ["get", "w"], 1, 10, 20, 22], "circle-color": "#ff4d7a", "circle-opacity": .22, "circle-blur": 1}});
    map.addLayer({id: "strike-icons", type: "symbol", source: "strike", layout: {"icon-image": "burst", "icon-size": ["interpolate", ["linear"], ["get", "w"], 1, .38, 20, .75], "icon-allow-overlap": true}, paint: {"icon-color": "#ff4d7a", "icon-halo-color": "#000", "icon-halo-width": 1}});
    // symbol frame (alignment) + white silhouette + callsign tag, used by facilities, vessels, aircraft
    const FRAME = ["match", ["get", "aff"], ...Object.entries(AFF).flatMap(([k, v]) => [k, v[2]]), "f-unknown"];
    const tag = (minzoom, extra = {}) => ({minzoom, layout: {"text-field": ["get", "title"], "text-font": TF, "text-size": 10, "text-anchor": "left", "text-offset": [1.5, 0], "text-optional": true, "text-letter-spacing": .03, ...extra},
      paint: {"text-color": ["get", "color"], "text-halo-color": "rgba(5,8,11,.95)", "text-halo-width": 1.6}});
    // public webcams, clustered so thousands of city cameras stay readable
    map.addSource("camera", {type: "geojson", data: fc([]), cluster: true, clusterRadius: 38, clusterMaxZoom: 12});
    map.addLayer({id: "camera-cluster", type: "circle", source: "camera", filter: ["has", "point_count"], paint: {
      "circle-radius": ["interpolate", ["linear"], ["get", "point_count"], 2, 9, 50, 14, 500, 20], "circle-color": "rgba(126,224,255,.16)", "circle-stroke-color": "#7ee0ff", "circle-stroke-width": 1.2}});
    map.addLayer({id: "camera-count", type: "symbol", source: "camera", filter: ["has", "point_count"], layout: {"text-field": ["get", "point_count_abbreviated"], "text-font": TF, "text-size": 10, "text-allow-overlap": true},
      paint: {"text-color": "#d9f6ff"}});
    map.addLayer({id: "camera", type: "symbol", source: "camera", filter: ["!", ["has", "point_count"]], layout: {"icon-image": "camera", "icon-size": ["interpolate", ["linear"], ["zoom"], 4, .26, 12, .42], "icon-allow-overlap": true},
      paint: {"icon-color": ["coalesce", ["get", "color"], "#7ee0ff"], "icon-halo-color": "#00141c", "icon-halo-width": 1.2}});
    map.addSource("facility", {type: "geojson", data: fc([])});
    map.addLayer({id: "facility-frame", type: "symbol", source: "facility", layout: {"icon-image": FRAME, "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .32, 6, .55], "icon-allow-overlap": true}, paint: {"icon-color": ["get", "color"]}});
    map.addLayer({id: "facility", type: "symbol", source: "facility", layout: {"icon-image": "star", "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .16, 6, .28], "icon-allow-overlap": true}, paint: {"icon-color": "#eef3f8"}});
    map.addLayer({id: "facility-label", type: "symbol", source: "facility", ...tag(4.5)});
    map.addSource("location", {type: "geojson", data: fc([])});
    map.addLayer({id: "location", type: "symbol", source: "location", layout: {"icon-image": "choke", "icon-size": .45, "icon-allow-overlap": true}, paint: {"icon-color": "#ffd84a", "icon-halo-color": "#000", "icon-halo-width": 1.2}});
    map.addLayer({id: "location-label", type: "symbol", source: "location", minzoom: 2.8, layout: label("title"), paint: {"text-color": "#ffe9a0", "text-halo-color": "#000", "text-halo-width": 1.2}});

    // ---- vessels and aircraft (+ trails)
    map.addSource("vessel", {type: "geojson", data: fc([])});
    map.addLayer({id: "vessel-frame", type: "symbol", source: "vessel", layout: {"icon-image": FRAME, "icon-size": ["interpolate", ["linear"], ["zoom"], 2, ["case", ["get", "big"], .55, .38], 7, ["case", ["get", "big"], .85, .62]], "icon-allow-overlap": true}, paint: {"icon-color": ["get", "color"]}});
    map.addLayer({id: "vessel-icons", type: "symbol", source: "vessel", layout: {"icon-image": ["case", ["get", "big"], "carrier", "ship"], "icon-rotate": ["get", "hdg"], "icon-rotation-alignment": "map",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 2, ["case", ["get", "big"], .34, .22], 7, ["case", ["get", "big"], .55, .4]], "icon-allow-overlap": true},
      paint: {"icon-color": "#eef3f8"}});
    map.addLayer({id: "vessel-label", type: "symbol", source: "vessel", ...tag(2.2), filter: ["get", "big"]});
    map.addLayer({id: "vessel-label-all", type: "symbol", source: "vessel", ...tag(6), filter: ["!", ["get", "big"]]});
    map.addSource("air3d", {type: "geojson", data: fc([])});
    map.addLayer({id: "air-stalk", type: "fill-extrusion", source: "air3d", filter: ["==", ["get", "k"], "stalk"], paint: {"fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-opacity": .45}});
    map.addLayer({id: "air-head", type: "fill-extrusion", source: "air3d", filter: ["==", ["get", "k"], "head"], paint: {"fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-opacity": .9}});
    map.addSource("trails", {type: "geojson", data: fc([])});
    map.addLayer({id: "trails", type: "line", source: "trails", layout: {"line-cap": "round"}, paint: {"line-color": ["get", "color"], "line-width": 1.2, "line-opacity": .45, "line-dasharray": [1, 1.4]}});
    map.addSource("aircraft", {type: "geojson", data: fc([])});
    map.addLayer({id: "aircraft-frame", type: "symbol", source: "aircraft", layout: {"icon-image": FRAME, "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .36, 6, .66], "icon-allow-overlap": true}, paint: {"icon-color": ["get", "color"]}});
    map.addLayer({id: "aircraft", type: "symbol", source: "aircraft", layout: {"icon-image": "plane", "icon-size": ["interpolate", ["linear"], ["zoom"], 1, .2, 6, .4], "icon-rotate": ["get", "hdg"], "icon-rotation-alignment": "map", "icon-allow-overlap": true},
      paint: {"icon-color": "#eef3f8"}});
    map.addLayer({id: "aircraft-label", type: "symbol", source: "aircraft", ...tag(3.6)});

    // ---- air threats (animated on the time cursor)
    map.addSource("threat-lines", {type: "geojson", data: fc([])});
    map.addLayer({id: "threat-path", type: "line", source: "threat-lines", filter: ["==", ["get", "k"], "path"], paint: {"line-color": ["get", "color"], "line-width": 1.4, "line-dasharray": [2, 2.5], "line-opacity": ["*", .5, ["get", "o"]]}});
    map.addLayer({id: "threat-trail", type: "line", source: "threat-lines", filter: ["==", ["get", "k"], "trail"], layout: {"line-cap": "round"}, paint: {"line-color": ["get", "color"], "line-width": 2.4, "line-opacity": ["get", "o"]}});
    map.addSource("threat", {type: "geojson", data: fc([])});
    map.addLayer({id: "threat-target", type: "circle", source: "threat", filter: ["==", ["get", "k"], "target"], paint: {"circle-radius": ["get", "r"], "circle-color": ["get", "color"], "circle-opacity": ["*", .08, ["get", "o"]], "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.2, "circle-stroke-opacity": ["*", .7, ["get", "o"]]}});
    map.addLayer({id: "threat-icons", type: "symbol", source: "threat", filter: ["==", ["get", "k"], "icon"], layout: {"icon-image": ["get", "img"], "icon-size": ["interpolate", ["linear"], ["zoom"], 2, .42, 7, .9], "icon-rotate": ["get", "rot"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true},
      paint: {"icon-color": ["get", "color"], "icon-opacity": ["get", "o"], "icon-halo-color": "#000", "icon-halo-width": 1.5}});

    // ---- AOIs (watch areas)
    map.addSource("aoi", {type: "geojson", data: fc([])});
    map.addLayer({id: "aoi-fill", type: "fill", source: "aoi", paint: {"fill-color": "#3d8bfd", "fill-opacity": .06}});
    map.addLayer({id: "aoi-line", type: "line", source: "aoi", paint: {"line-color": "#3d8bfd", "line-width": 1.3, "line-dasharray": [3, 2]}});
    map.addLayer({id: "aoi-label", type: "symbol", source: "aoi", layout: {"text-field": ["get", "name"], "text-font": TF, "text-size": 10, "text-anchor": "top-left", "symbol-placement": "point", "text-letter-spacing": .1}, paint: {"text-color": "#8fbaff", "text-halo-color": "#000", "text-halo-width": 1}});

    // ---- selection: spider lines to linked objects + halo
    map.addSource("spider", {type: "geojson", data: fc([])});
    map.addLayer({id: "spider", type: "line", source: "spider", paint: {"line-color": "#3d8bfd", "line-width": 1.2, "line-opacity": .75, "line-dasharray": [1, 1.5]}});
    map.addLayer({id: "spider-nodes", type: "circle", source: "spider", filter: ["==", ["geometry-type"], "Point"], paint: {"circle-radius": 5, "circle-color": "rgba(61,139,253,.15)", "circle-stroke-color": "#3d8bfd", "circle-stroke-width": 1.2}});
    map.addSource("sel", {type: "geojson", data: fc([])});
    map.addLayer({id: "sel-ring", type: "circle", source: "sel", paint: {"circle-radius": ["get", "r"], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#3d8bfd", "circle-stroke-width": 1.6, "circle-stroke-opacity": ["get", "a"]}});
    map.addLayer({id: "sel-core", type: "circle", source: "sel", paint: {"circle-radius": 13, "circle-color": "rgba(61,139,253,.12)", "circle-stroke-color": "#8fbaff", "circle-stroke-width": 1.4}});
    map.addSource("hover", {type: "geojson", data: fc([])});
    map.addLayer({id: "hover", type: "circle", source: "hover", paint: {"circle-radius": 11, "circle-color": "rgba(255,255,255,.06)", "circle-stroke-color": "rgba(255,255,255,.7)", "circle-stroke-width": 1}});

    ready = true;
    refresh(); drawFront(); drawAois();
    BUS.emit("map-ready");
  }

  function pulseImage(size = 96) {
    return {width: size, height: size, data: new Uint8Array(size * size * 4),
      onAdd() { const c = document.createElement("canvas"); c.width = c.height = size; this.ctx = c.getContext("2d"); },
      render() {
        const t = REDUCED ? .55 : (performance.now() % 2000) / 2000, g = this.ctx, h = size / 2;
        g.clearRect(0, 0, size, size);
        g.beginPath(); g.arc(h, h, h * .22 + h * .7 * t, 0, 7); g.strokeStyle = `rgba(255,77,61,${(1 - t) * .9})`; g.lineWidth = 2.5; g.stroke();
        g.beginPath(); g.arc(h, h, h * .16, 0, 7); g.fillStyle = "#ff4d3d"; g.fill(); g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,.9)"; g.stroke();
        this.data = g.getImageData(0, 0, size, size).data;
        if (!REDUCED) map.triggerRepaint();
        return true;
      }};
  }

  // ---------------------------------------------------------------- data → layers
  const objs = type => S.visible.has(type) ? (S.byType[type] || []).filter(o => o.lat != null && ONT.inTime(o) && facetOk(o)) : [];
  const feat = (o, extra = {}) => pt(o.lon, o.lat, {id: o.id, title: o.title, aff: o.aff || "unknown", color: o.color || TYPES[o.type][2], w: o.weight || 1, hdg: o.hdg || 0, kind: o.kind || "", ...extra});
  // dead reckoning: project an aircraft forward from its last report using ground speed and track (live only, max 90 s)
  function drPos(o) {
    if (o.type !== "aircraft" || S.time.mode !== "live" || !o.raw || o.raw.alt === "ground" || !o.raw.gs) return [o.lon, o.lat];
    const dt = clamp(nowS() - o.t, 0, 90), d = o.raw.gs * 1.852 * dt / 3600 / 6371, b = (o.raw.trk || 0) * D2R, la = o.lat * D2R, lo = o.lon * D2R;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [lo2 * R2D, la2 * R2D];
  }
  const airFeat = o => { const [x, y] = drPos(o); const f = feat(o); f.geometry.coordinates = [x, y]; return f; };
  function drawAircraft() {
    const list = objs("aircraft");
    setData("aircraft", fc(list.map(airFeat)));
    return list;
  }
  function drawTrails(list) {
    const trails = [];
    for (const o of list) { const t = S.trails[o.raw.hex]; if (t?.length > 1 && Math.abs(t[0][0] - o.lon) < 30) trails.push({type: "Feature", geometry: {type: "LineString", coordinates: [...t, drPos(o)]}, properties: {color: o.color}}); }
    setData("trails", fc(trails));
  }
  // 3D altitude: a thin stalk from the ground and a marker block at the reported altitude (exaggerated, see ALT_X)
  const ALT_X = 3;
  function drawAlt3d(list) {
    const on = S.overlays.has("alt3d") && map.getPitch() > 12 && S.visible.has("aircraft");
    if (!on) { setData("air3d", fc([])); return; }
    const z = map.getZoom(), s = clamp(30 * 2 ** (12 - z), 25, 6000), F = [];
    const sq = ([lon, lat], m) => { const dLat = m / 111320, dLon = m / (111320 * Math.cos(lat * D2R)); return [[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]]; };
    for (const o of list) {
      const alt = o.raw.alt === "ground" ? 0 : (+o.raw.alt || 0) * .3048 * ALT_X; if (alt < 50) continue;
      const p = drPos(o), head = s * 2.4;
      F.push({type: "Feature", geometry: {type: "Polygon", coordinates: sq(p, s * .35)}, properties: {k: "stalk", b: 0, h: alt, color: o.color, id: o.id}});
      F.push({type: "Feature", geometry: {type: "Polygon", coordinates: sq(p, head)}, properties: {k: "head", b: Math.max(0, alt - head * 1.2), h: alt + head * 1.2, color: o.color, id: o.id}});
    }
    setData("air3d", fc(F));
  }

  let lastCamKey = "";
  function vis(id, on) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); }

  function refresh() {
    if (!ready) return;
    const air = drawAircraft(); drawTrails(air); drawAlt3d(air);
    setData("vessel", fc(objs("vessel").map(o => feat(o, {big: o.kind === "carrier" || o.kind === "amphib"}))));
    setData("facility", fc(objs("facility").map(o => feat(o))));
    const cams = objs("camera"), camKey = cams.length + "|" + (S.facet?.type === "camera" ? S.facet.value : "");
    if (camKey !== lastCamKey) { lastCamKey = camKey; setData("camera", fc(cams.map(o => pt(o.lon, o.lat, {id: o.id, color: o.color})))); }
    setData("location", fc(objs("location").map(o => feat(o))));
    setData("zone", fc(objs("zone").map(o => feat(o))));
    setData("strike", fc(objs("strike").map(o => feat(o))));
    setData("outage", fc(objs("outage").map(o => feat(o))));
    setData("fire", fc(objs("fire").map(o => feat(o))));
    const fd = S.data.fires?.cells, now = nowS(), T = S.time;
    setData("fire-all", fc(S.visible.has("fire") && fd ? fd.filter(c => T.mode === "live" || (c[4] >= T.t0 && c[4] <= Math.min(T.t1, T.T ?? T.t1))).map(c => pt(c[1], c[0], {age: clamp((now - c[4]) / 86400, 0, 1)})) : []));
    const ev = objs("event");
    setData("event", fc(ev.map(o => feat(o, {coarse: !!o.coarse}))));
    setData("hot", fc(ev.filter(o => o.kind === "conflict" && !o.coarse).sort((a, b) => b.weight - a.weight).slice(0, 8).map(o => feat(o))));
    setData("changes", fc(objs("change").map(o => ({type: "Feature", geometry: {type: "MultiPolygon", coordinates: o.rects}, properties: {id: o.id, color: o.color}}))));
    const al = objs("alert").filter(o => o.iso).map(o => o.iso);
    for (const l of ["alert-fill", "alert-line"]) map.setFilter(l, ["in", ["get", "iso"], ["literal", al]]);
    // country risk
    const riskOn = S.overlays.has("risk");
    for (const c of S.byType.country || []) map.setFeatureState({source: "world", id: c.fid}, {risk: c.risk, riskOn});
    vis("grat", S.overlays.has("grid"));
    for (const l of ["front-held", "front-line", "front-grey", "assaults"]) vis(l, S.overlays.has("front"));
    if (typeof MAPX !== "undefined") MAPX.applyBase();
    vis("event-heat", S.visible.has("event")); vis("hot", S.visible.has("event"));
    for (const l of ["threat-path", "threat-trail", "threat-target", "threat-icons"]) vis(l, S.visible.has("threat"));
    // acts_on links
    const linkOn = S.overlays.has("links");
    const LCOL = {conflict: "#ff4d3d", military: "#4cc3ff", tension: "#c08cff"};
    const arcs = linkOn ? S.L.filter(l => l.rel === "acts_on").sort((a, b) => b.w - a.w).slice(0, 60).map(l => {
      const A = S.O.get(l.a), B = S.O.get(l.b); return A && B ? {type: "Feature", geometry: {type: "LineString", coordinates: arcPath([A.lon, A.lat], [B.lon, B.lat])}, properties: {color: LCOL[l.note] || "#c08cff", w: l.w, a: l.a, b: l.b}} : null;
    }).filter(Boolean) : [];
    setData("links", fc(arcs));
    comets = arcs.slice(0, 24).map((f, i) => ({path: f.geometry.coordinates, color: f.properties.color, period: 3200 + (i % 5) * 300 + 1600 * (1 - Math.min(1, f.properties.w / 30)), phase: (i * .618) % 1}));
    if (!linkOn) setData("comets", fc([]));
    threatFrame();
    drawSelection();
  }

  function drawFront() {
    if (!ready) return;
    const f = S.data.front; if (!f?.latest) return;
    setData("front", fc([{type: "Feature", geometry: f.held, properties: {k: "held"}}, {type: "Feature", geometry: f.grey, properties: {k: "grey"}}]));
    setData("assaults", fc(f.attacks.map(([x, y]) => pt(x, y, {}))));
  }
  function setOblasts(d) { if (ready) setData("oblasts", d); }
  function drawAois() {
    if (!ready) return;
    setData("aoi", fc(S.aois.map(a => ({type: "Feature", geometry: {type: "Polygon", coordinates: [[[a.w, a.s], [a.e, a.s], [a.e, a.n], [a.w, a.n], [a.w, a.s]]]}, properties: {name: a.name.toUpperCase()}}))));
  }

  // ---------------------------------------------------------------- threats on the time cursor
  function threatFrame() {
    if (!ready) return;
    if (!S.visible.has("threat")) { setData("threat", fc([])); setData("threat-lines", fc([])); return; }
    const T = S.time.mode === "live" ? nowS() : S.time.T, fade = S.time.mode === "live" ? 900 : 300;
    const lines = [], points = [], wave = REDUCED ? .5 : (performance.now() % 1600) / 1600;
    for (const e of S.byType.threat || []) {
      if (T < e.t || T > e.end + fade) continue;
      const o = T > e.end ? 1 - (T - e.end) / fade : 1, [bx, by] = e.b, base = {color: e.color, o, id: e.id};
      let x = bx, y = by, rot = 0;
      if (e.a) {
        const [ax, ay] = e.a, q = Math.min(1, (T - e.t) / (e.dur || 600));
        x = ax + (bx - ax) * q; y = ay + (by - ay) * q;
        rot = Math.atan2((bx - ax) * Math.cos((ay + by) / 2 * D2R), by - ay) * R2D;
        if (q < 1) lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [[x, y], e.b]}, properties: {...base, k: "path"}});
        if (q > .01) lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [e.a, [x, y]]}, properties: {...base, k: "trail"}});
      }
      points.push(pt(bx, by, {...base, k: "target", r: (e.area ? 14 : 6) + 9 * wave}));
      points.push(pt(x, y, {...base, k: "icon", img: (THREATS[e.kind] || THREATS.other)[2], rot}));
    }
    setData("threat-lines", fc(lines)); setData("threat", fc(points));
  }

  function cometFrame(now) {
    if (!ready || !S.overlays.has("links") || !comets.length) return;
    const feats = [];
    for (const a of comets) {
      const p = ((now / a.period) + a.phase) % 1, n = a.path.length - 1;
      if (p > .85) continue;
      const head = p / .85 * n, tail = Math.max(0, head - n * .28), seg = [];
      for (let k = Math.floor(tail); k <= Math.floor(head); k++) seg.push(a.path[k]);
      const h0 = a.path[Math.floor(head)], h1 = a.path[Math.min(n, Math.floor(head) + 1)], f = head % 1;
      seg.push([h0[0] + (h1[0] - h0[0]) * f, h0[1] + (h1[1] - h0[1]) * f]);
      if (seg.length > 1) feats.push({type: "Feature", geometry: {type: "LineString", coordinates: seg}, properties: {color: a.color}});
    }
    setData("comets", fc(feats));
  }

  // ---------------------------------------------------------------- selection
  function drawSelection() {
    if (!ready) return;
    const o = S.sel && S.O.get(S.sel);
    for (const c of S.byType.country || []) map.setFeatureState({source: "world", id: c.fid}, {sel: o?.type === "country" && o.id === c.id});
    if (typeof MAPX !== "undefined") MAPX.rings();
    if (!o || o.lat == null) { setData("sel", fc([])); setData("spider", fc([])); return; }
    const sp = [];
    for (const n of ONT.neighbors(o.id).slice(0, 80)) {
      const b = S.O.get(n.other); if (!b || b.lat == null || (b.type === "country" && o.type !== "country" && n.rel === "located_in")) continue;
      sp.push({type: "Feature", geometry: {type: "LineString", coordinates: arcPath([o.lon, o.lat], [b.lon, b.lat], 24)}, properties: {}});
      sp.push(pt(b.lon, b.lat, {}));
    }
    setData("spider", fc(sp));
    selPulse(performance.now());
  }
  function selPulse(now) {
    const o = S.sel && S.O.get(S.sel); if (!ready || !o || o.lat == null) return;
    const q = REDUCED ? .4 : (now % 1800) / 1800;
    const [x, y] = drPos(o);
    setData("sel", fc([pt(x, y, {r: 14 + 22 * q, a: 1 - q})]));
  }
  function setHover(o) { if (ready) setData("hover", fc(o && o.lat != null ? [pt(o.lon, o.lat, {})] : [])); }

  function flyTo(o, zoom) {
    if (!o || o.lat == null) return;
    const z = zoom ?? {camera: 13, country: 4.2, aircraft: 7, vessel: 7, facility: 8, threat: 7.5, alert: 6.5, change: 10, event: 6.5, strike: 8, location: 6, zone: 5.2, outage: 4.5, report: 4}[o.type] ?? 6;
    map.flyTo({center: [o.lon, o.lat], zoom: Math.max(z, Math.min(map.getZoom(), z + 2)), speed: 1.4, curve: 1.5, essential: true});
  }
  function flyBounds(list) {
    const g = list.filter(o => o.lat != null); if (!g.length) return;
    if (g.length === 1) return flyTo(g[0]);
    const b = new maplibregl.LngLatBounds(); g.forEach(o => b.extend([o.lon, o.lat]));
    map.fitBounds(b, {padding: 80, maxZoom: 8, duration: 1400});
  }

  // ---------------------------------------------------------------- interaction
  const pickLayers = () => OBJ_LAYERS.filter(id => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none");
  function pick(point) {
    const fs = map.queryRenderedFeatures([[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], {layers: pickLayers()});
    for (const f of fs) {
      if (f.layer.id === "country-fill") { const iso = f.properties.iso; if (S.O.has("country:" + iso)) return S.O.get("country:" + iso); continue; }
      if (f.layer.id === "alert-fill") { const o = S.O.get("alert:" + f.properties.iso); if (o) return o; continue; }
      const o = S.O.get(f.properties.id); if (o) return o;
    }
    return null;
  }
  function onMove(e) {
    const {lat, lng} = e.lngLat;
    BUS.emit("cursor", {lat, lng, z: map.getZoom()});
    if (drawing) { if (drawing.a) drawBox(drawing.a, e.lngLat); return; }
    const o = pick(e.point), tip = $("#tip");
    map.getCanvas().style.cursor = o && o.type !== "country" ? "pointer" : "";
    const cl = (!o || o.type === "country") && map.queryRenderedFeatures(e.point, {layers: ["camera-cluster"].filter(id => map.getLayer(id))})[0];
    if (cl) { map.getCanvas().style.cursor = "zoom-in"; tip.hidden = true; return; }
    if (o && o.type !== "country") {
      if (S.hover !== o.id || tip.hidden) {
        tip.innerHTML = `<span class="chip" style="--c:${o.color || TYPES[o.type][2]}">${TYPES[o.type][3]}</span><b>${esc(o.title)}</b><small>${esc(o.sub || "")}</small>` +
          (o.type === "camera" ? `<img class="tip-cam" src="/api/camimg?id=${encodeURIComponent(o.views[0])}&t=${Math.floor(Date.now() / 30000)}" alt="">` : "");
      }
      tip.style.transform = `translate(${e.point.x + 14}px, ${e.point.y + 14}px)`; tip.hidden = false;
      if (S.hover !== o.id) { S.hover = o.id; setHover(o); }
    } else { tip.hidden = true; if (S.hover) { S.hover = null; setHover(null); } }
  }
  function onClick(e) {
    if (typeof MAPX !== "undefined" && MAPX.isSearching()) return;
    const cl = !drawing && map.queryRenderedFeatures(e.point, {layers: ["camera-cluster"].filter(id => map.getLayer(id))})[0];
    const under = cl && pick(e.point);
    if (cl && (!under || under.type === "country")) {
      map.getSource("camera").getClusterExpansionZoom(cl.properties.cluster_id).then(z => map.easeTo({center: cl.geometry.coordinates, zoom: Math.min(z + .3, 16), duration: 700})).catch(() => {});
      return;
    }
    if (drawing) {
      if (!drawing.a) { drawing.a = e.lngLat; return; }
      const a = drawing.a, b = e.lngLat, box = {w: Math.min(a.lng, b.lng), e: Math.max(a.lng, b.lng), s: Math.min(a.lat, b.lat), n: Math.max(a.lat, b.lat)};
      const cb = drawing.cb; cancelDraw(); cb(box); return;
    }
    const o = pick(e.point);
    BUS.emit("select", o ? o.id : null);
  }
  function startDraw(cb) { drawing = {cb, a: null}; map.getCanvas().style.cursor = "crosshair"; $("#map").classList.add("drawing"); BUS.emit("toast", {msg: "Click two corners to draw a watch area · Esc to cancel"}); }
  function cancelDraw() { drawing = null; setData("hover", fc([])); $("#map").classList.remove("drawing"); map.getCanvas().style.cursor = ""; drawAois(); }
  function drawBox(a, b) {
    setData("aoi", fc([...S.aois.map(x => ({type: "Feature", geometry: {type: "Polygon", coordinates: [[[x.w, x.s], [x.e, x.s], [x.e, x.n], [x.w, x.n], [x.w, x.s]]]}, properties: {name: x.name.toUpperCase()}})),
      {type: "Feature", geometry: {type: "Polygon", coordinates: [[[a.lng, a.lat], [b.lng, a.lat], [b.lng, b.lat], [a.lng, b.lat], [a.lng, a.lat]]]}, properties: {name: "NEW AREA"}}]));
  }

  // animation loop (~30 fps): comets, selection pulse, threats in live/replay
  let last = 0, lastThreat = 0, lastAir = 0, lastAir3 = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (!ready || document.hidden || now - last < 33) return;
    last = now;
    if (S.time.mode === "live" && S.visible.has("aircraft") && !REDUCED && now - lastAir > 120) {
      lastAir = now; const air = drawAircraft();
      if (now - lastAir3 > 1000) { lastAir3 = now; drawTrails(air); drawAlt3d(air); }
    }
    if (!REDUCED) { cometFrame(now); selPulse(now); }
    if (now - lastThreat > (S.time.playing ? 66 : 250)) { lastThreat = now; threatFrame(); }
  }
  requestAnimationFrame(loop);

  function setPad(p) { if (map) map.setPadding(p); }
  return {drPos, get baseLayers() { return BASE_ALL; }, get textFont() { return TF; }, pick, setPad, init, refresh, drawFront, drawAois, setOblasts, drawSelection, flyTo, flyBounds, setProjection, startDraw, get map() { return map; }, get ready() { return ready; }, setHover};
})();
