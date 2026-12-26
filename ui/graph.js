// Strategic Monitor — link graph: force-directed exploration of the ontology.
"use strict";

const GRAPH = (() => {
  let cv, g, W = 0, H = 0, dpr = 1;
  const N = new Map();          // id -> node {id, x, y, vx, vy, fixed}
  let E = [];                   // {a, b, rel, w}
  const cam = {x: 0, y: 0, k: 1};
  let drag = null, hoverN = null, hoverE = null, alpha = 0, active = false, autoFit = true;

  function init(canvas) {
    cv = canvas; g = cv.getContext("2d");
    new ResizeObserver(resize).observe(cv.parentElement); resize();
    cv.addEventListener("mousedown", down); window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
    cv.addEventListener("wheel", wheel, {passive: false});
    cv.addEventListener("dblclick", e => { const n = nodeAt(e); if (n) expand(n.id); });
    requestAnimationFrame(tick);
  }
  function resize() { const pe = cv.parentElement; dpr = devicePixelRatio || 1; W = pe.clientWidth; H = pe.clientHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; }
  function setActive(v) { active = v; if (v) { resize(); alpha = Math.max(alpha, .3); } }

  function addNode(id, near, i = 0, cnt = 1) {
    if (N.has(id) || !S.O.has(id)) return N.get(id);
    const a = near ? (i / cnt) * Math.PI * 2 + Math.atan2(near.y, near.x) + (Math.random() - .5) * .2 : 0, r = near ? 150 + cnt * 4 + (i % 2) * 40 : 0;
    const n = {id, x: (near?.x || 0) + Math.cos(a) * r, y: (near?.y || 0) + Math.sin(a) * r, vx: 0, vy: 0};
    N.set(id, n); return n;
  }
  function addEdgesFor(id) {
    const have = new Set(E.map(e => e.a + "|" + e.rel + "|" + e.b));
    for (const nb of ONT.neighbors(id)) {
      if (!N.has(nb.other)) continue;
      const [a, b] = nb.dir > 0 ? [id, nb.other] : [nb.other, id], k = a + "|" + nb.rel + "|" + b;
      if (!have.has(k)) { have.add(k); E.push({a, b, rel: nb.rel, w: nb.w}); }
    }
  }
  function expand(id, limit = 24) {
    const c = addNode(id);
    if (!c) return;
    // strongest / most connected neighbours first; skip the very common "located_in country" when the root is a country
    const nbs = [...ONT.neighbors(id)].sort((x, y) => (y.w || 1) - (x.w || 1) || (S.O.get(y.other)?.deg || 0) - (S.O.get(x.other)?.deg || 0));
    const fresh = []; for (const nb of nbs) { if (fresh.length >= limit) break; if (!N.has(nb.other) && !fresh.includes(nb.other)) fresh.push(nb.other); }
    fresh.forEach((oid, i) => addNode(oid, c, i, fresh.length));
    for (const n of N.keys()) addEdgesFor(n);
    alpha = 1; autoFit = true;
    BUS.emit("graph-change");
  }
  function load(id) { N.clear(); E = []; cam.x = 0; cam.y = 0; cam.k = 1; autoFit = true; if (id) expand(id); }
  function remove(id) { N.delete(id); E = E.filter(e => e.a !== id && e.b !== id); alpha = .5; BUS.emit("graph-change"); }
  function clear() { N.clear(); E = []; BUS.emit("graph-change"); }
  function fitTarget() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of N.values()) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    return {k: clamp(Math.min(W / (x1 - x0 + 220), (H - 50) / (y1 - y0 + 200)), .25, 1.6), x: -(x0 + x1) / 2, y: -(y0 + y1) / 2 + 12};
  }
  function fit() { if (N.size) autoFit = true; }
  function easeCam() {
    if (!autoFit || !N.size) return;
    const t = fitTarget(), e = .12;
    cam.k += (t.k - cam.k) * e; cam.x += (t.x - cam.x) * e; cam.y += (t.y - cam.y) * e;
    if (alpha < .01 && Math.abs(t.k - cam.k) < .002) autoFit = false;
  }

  // ---------------------------------------------------------------- physics
  function step() {
    const ns = [...N.values()], k = 130;
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j]; let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy || .01;
      if (d2 > 640000) continue;
      const f = k * k / d2 * alpha, d = Math.sqrt(d2); dx /= d; dy /= d;
      a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
    }
    for (const e of E) {
      const a = N.get(e.a), b = N.get(e.b); if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01, f = (d - 150) * .03 * alpha;
      a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
    }
    for (const n of ns) {
      n.vx -= n.x * .0015 * alpha; n.vy -= n.y * .0015 * alpha;
      if (n === drag?.n) { n.vx = n.vy = 0; continue; }
      n.vx *= .82; n.vy *= .82; n.x += clamp(n.vx, -30, 30); n.y += clamp(n.vy, -30, 30);
    }
    alpha = Math.max(0, alpha * .985 - .0005);
  }

  // ---------------------------------------------------------------- render
  const toScreen = n => [(n.x + cam.x) * cam.k + W / 2, (n.y + cam.y) * cam.k + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.k - cam.x, (sy - H / 2) / cam.k - cam.y];
  const radius = o => 9 + Math.min(9, Math.sqrt(o.deg || 1) * 1.3);
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // grid
    g.strokeStyle = "rgba(120,140,160,.06)"; g.lineWidth = 1;
    const step = 40 * cam.k, ox = ((cam.x * cam.k + W / 2) % step + step) % step, oy = ((cam.y * cam.k + H / 2) % step + step) % step;
    g.beginPath(); for (let x = ox; x < W; x += step) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = oy; y < H; y += step) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
    const sel = S.sel, selNb = new Set(sel ? E.filter(e => e.a === sel || e.b === sel).flatMap(e => [e.a, e.b]) : []);
    // edges
    for (const e of E) {
      const a = N.get(e.a), b = N.get(e.b); if (!a || !b) continue;
      const [ax, ay] = toScreen(a), [bx, by] = toScreen(b), hot = e === hoverE || (sel && (e.a === sel || e.b === sel)), lab = e === hoverE || (hoverN && (e.a === hoverN.id || e.b === hoverN.id));
      g.strokeStyle = hot ? "rgba(61,139,253,.9)" : "rgba(140,160,185,.28)"; g.lineWidth = hot ? 1.6 : 1;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      // arrowhead at target edge
      const ang = Math.atan2(by - ay, bx - ax), rb = radius(S.O.get(e.b) || {}) * clamp(cam.k, .75, 1.2) + 3;
      const hx = bx - Math.cos(ang) * rb, hy = by - Math.sin(ang) * rb;
      g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx - Math.cos(ang - .4) * 7, hy - Math.sin(ang - .4) * 7); g.lineTo(hx - Math.cos(ang + .4) * 7, hy - Math.sin(ang + .4) * 7); g.fill();
      if (lab) {
        const mx = (ax + bx) / 2, my = (ay + by) / 2, t = RELS[e.rel][0].toUpperCase();
        g.font = "600 9px Inter, sans-serif"; const w = g.measureText(t).width + 10;
        g.fillStyle = "rgba(14,18,22,.92)"; g.fillRect(mx - w / 2, my - 8, w, 16); g.strokeStyle = "rgba(61,139,253,.6)"; g.strokeRect(mx - w / 2 + .5, my - 7.5, w - 1, 15);
        g.fillStyle = "#8fbaff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, mx, my + .5);
      }
    }
    // nodes
    for (const n of N.values()) {
      const o = S.O.get(n.id); if (!o) continue;
      const [x, y] = toScreen(n), r = radius(o) * clamp(cam.k, .75, 1.2), c = o.color || TYPES[o.type][2], isSel = n.id === sel, dim = sel && !isSel && !selNb.has(n.id);
      g.globalAlpha = dim ? .45 : 1;
      if (isSel) { g.beginPath(); g.arc(x, y, r + 7, 0, 7); g.fillStyle = "rgba(61,139,253,.14)"; g.fill(); g.strokeStyle = "#3d8bfd"; g.lineWidth = 1.5; g.stroke(); }
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = "#121820"; g.fill(); g.lineWidth = n === hoverN ? 2.4 : 1.6; g.strokeStyle = c; g.stroke();
      g.beginPath(); g.arc(x, y, r - 3.5, 0, 7); g.fillStyle = c + "26"; g.fill();
      if (r >= 9) { g.fillStyle = c; g.font = `700 ${r >= 13 ? 8.5 : 7}px Inter, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(TYPES[o.type][3], x, y + .5); }
      if (isSel || n === hoverN || (cam.k > .9 && !dim) || (N.size < 14) || (o.type === "country" && !dim)) {
        const t = o.title.length > 34 ? o.title.slice(0, 33) + "…" : o.title;
        g.font = `${isSel ? 600 : 500} 11px Inter, sans-serif`; g.textBaseline = "top";
        g.fillStyle = "rgba(10,13,17,.75)"; const w = g.measureText(t).width; g.fillRect(x - w / 2 - 3, y + r + 4, w + 6, 15);
        g.fillStyle = isSel ? "#fff" : "#c9d3dd"; g.fillText(t, x, y + r + 5.5);
      }
      g.globalAlpha = 1;
    }
    if (!N.size) {
      g.fillStyle = "#6b7b8c"; g.font = "500 13px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("Select an object and choose “Explore links” to start a graph.", W / 2, H / 2);
      g.font = "11px Inter, sans-serif"; g.fillText("Double-click a node to expand it · drag to move · scroll to zoom", W / 2, H / 2 + 22);
    }
  }
  function tick() {
    requestAnimationFrame(tick);
    if (!active) return;
    if (alpha > .002) step();
    easeCam();
    draw();
  }

  // ---------------------------------------------------------------- input
  function nodeAt(e) {
    const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    let best = null, bd = Infinity;
    for (const n of N.values()) { const o = S.O.get(n.id); if (!o) continue; const [x, y] = toScreen(n), d = Math.hypot(x - sx, y - sy); if (d < radius(o) * clamp(cam.k, .75, 1.2) + 4 && d < bd) { bd = d; best = n; } }
    return best;
  }
  function edgeAt(e) {
    const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    for (const ed of E) {
      const a = N.get(ed.a), b = N.get(ed.b); if (!a || !b) continue;
      const [ax, ay] = toScreen(a), [bx, by] = toScreen(b), L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = clamp(((sx - ax) * (bx - ax) + (sy - ay) * (by - ay)) / L2, 0, 1), d = Math.hypot(sx - (ax + t * (bx - ax)), sy - (ay + t * (by - ay)));
      if (d < 5) return ed;
    }
    return null;
  }
  function down(e) {
    const n = nodeAt(e);
    drag = n ? {n, moved: false} : {pan: true, x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false};
  }
  function move(e) {
    if (!active) return;
    if (drag) {
      drag.moved = true;
      if (drag.n) { const r = cv.getBoundingClientRect(); [drag.n.x, drag.n.y] = toWorld(e.clientX - r.left, e.clientY - r.top); alpha = Math.max(alpha, .25); }
      else { autoFit = false; cam.x = drag.cx + (e.clientX - drag.x) / cam.k; cam.y = drag.cy + (e.clientY - drag.y) / cam.k; }
      return;
    }
    if (e.target !== cv) return;
    hoverN = nodeAt(e); hoverE = hoverN ? null : edgeAt(e);
    cv.style.cursor = hoverN ? "pointer" : hoverE ? "help" : "grab";
    const tip = $("#gtip");
    if (hoverE) { const a = S.O.get(hoverE.a), b = S.O.get(hoverE.b); tip.innerHTML = `<b>${esc(a.title)}</b> <span class="rel">${RELS[hoverE.rel][0]}</span> <b>${esc(b.title)}</b>${hoverE.w > 1 ? ` <small>weight ${fmt(hoverE.w)}</small>` : ""}`; tip.style.transform = `translate(${e.offsetX + 14}px, ${e.offsetY + 14}px)`; tip.hidden = false; }
    else tip.hidden = true;
  }
  function up(e) {
    if (drag && !drag.moved && e.target === cv) BUS.emit("select", drag.n ? drag.n.id : null);
    drag = null;
  }
  function wheel(e) {
    e.preventDefault(); autoFit = false;
    const r = cv.getBoundingClientRect(), [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
    cam.k = clamp(cam.k * Math.exp(-e.deltaY * .0015), .15, 3);
    const [nx, ny] = toWorld(e.clientX - r.left, e.clientY - r.top); cam.x += nx - wx; cam.y += ny - wy;
  }
  return {init, load, expand, remove, clear, fit, setActive, has: id => N.has(id), get size() { return N.size; }, get edges() { return E.length; }, nodes: () => [...N.keys()]};
})();
