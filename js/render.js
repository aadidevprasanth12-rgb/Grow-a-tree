/* =========================================================
   Grow a Tree — canvas renderer
   ========================================================= */
window.Renderer = (function () {
  "use strict";

  const R = {
    cv: null, ctx: null, dpr: 1, w: 0, h: 0,
    clouds: [], animals: [], particles: [], planes: [], pollen: [],
    starField: [], flash: 0, motes: [], planetKey: "__none__",
    cloudCover: 0.5, cloudCoverT: Math.random() * 10, nextPlaneAt: 20,
    pointer: { sx: -100, sy: -100, wx: 0, wy: 0, visible: false, tiltT: 0, vx: 0, vy: 0 },
    /* active water pour: set by sprayWater, drives the bucket tilt + stream */
    pour: { t: 0, max: 0.5, wx: 0, wy: 0, bx: 0, by: 0 },
    /* screen-space bloom: bright things (sun, moon, fireflies, golden leaf,
       glowing fruit, lightning) are stamped into a tiny additive canvas and
       composited back softly — a cheap glow that sells the lighting. */
    glow: null, glowScale: 0.25, glowAlpha: 0.9,
  };

  function glowCtx() {
    if (!R.glow) {
      R.glow = document.createElement("canvas");
    }
    const gs = R.glowScale;
    const gw = Math.max(2, Math.round(R.w * gs));
    const gh = Math.max(2, Math.round(R.h * gs));
    if (R.glow.width !== gw || R.glow.height !== gh) {
      R.glow.width = gw;
      R.glow.height = gh;
    }
    return R.glow.getContext("2d");
  }

  /* Stamp a soft radial glow (screen coords) into the bloom buffer. */
  function stampGlow(sx, sy, r, color, alpha) {
    const g = glowCtx();
    const gs = R.glowScale;
    const x = sx * gs, y = sy * gs, gr = Math.max(1.5, r * gs);
    const grad = g.createRadialGradient(x, y, 0, x, y, gr);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = alpha == null ? 1 : alpha;
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, gr, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }

  /* Composite the bloom buffer back onto the main canvas, blurred by the
     upscale — soft halos around every light source. */
  function compositeGlow() {
    if (!R.glow) return;
    const g = R.glow, ctx = R.ctx;
    const gs = R.glowScale;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = R.glowAlpha;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g, 0, 0, g.width, g.height, 0, 0, R.w, R.h);
    ctx.restore();
    g.getContext("2d").clearRect(0, 0, g.width, g.height);
  }

  /* Ambient pollen/light motes that always drift around the tree — makes the
     world feel alive and luminous. Re-spawned when the tree regenerates. */
  function ensurePollen(G) {
    const low = quality() === "low";
    const target = low ? 14 : 26;
    if (R.pollen.length >= target && R.pollenKey === (G.tree && G.tree.genKey)) return;
    R.pollenKey = G.tree && G.tree.genKey;
    R.pollen = [];
    const W = (G.tree && G.tree.W) || 20;
    const H = Math.max(G.state.height, 5);
    for (let i = 0; i < target; i++) {
      R.pollen.push({
        x: (Math.random() - 0.5) * W * 2.6,
        y: Math.random() * H,
        r: 0.6 + Math.random() * 1.5,
        sp: 0.5 + Math.random() * 1.6,
        ph: Math.random() * Math.PI * 2,
        col: Math.random() < 0.5 ? "#ffe28a" : "#b8f0c0",
      });
    }
  }

  function updatePollen(dt, G) {
    const H = Math.max(G.state.height, 5);
    const W = (G.tree && G.tree.W) || 20;
    for (const p of R.pollen) {
      p.y -= p.sp * 0.12 * dt;         // slow upward drift
      p.x += Math.sin(p.ph + p.y * 0.01) * 0.6 * dt;
      p.ph += dt * 0.6;
      if (p.y < -2) p.y = H + 2;
      if (Math.abs(p.x) > W * 1.6) p.x = -Math.sign(p.x) * W * 1.5;
    }
  }

  function drawPollen(G) {
    const ctx = R.ctx;
    const t = G.time;
    for (const p of R.pollen) {
      const [sx, sy] = worldToScreen(p.x, p.y);
      if (sy < -20 || sy > R.h + 20) continue;
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.5 + p.ph * 2));
      ctx.globalAlpha = tw * 0.5;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(sx, sy, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* Soft sun god-rays streaming down over the tree on bright days. */
  function drawGodRays(G) {
    const ctx = R.ctx;
    const day = dayCurve(G.timeOfDay);
    if (day < 0.25 || activePlanet()) return;
    const cy = R.h * 0.16 - G.cam.y * 0.004;
    const half = R.w * 0.5;
    const ang = ((G.timeOfDay - 6) / 12) * Math.PI;
    const sx = R.w / 2 + Math.cos(ang) * half * 0.9;
    const sy = cy - Math.sin(ang) * R.h * 0.72;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.5 * day * (1 - R.cloudCover * 0.55);
    for (let i = 0; i < 4; i++) {
      const spread = -0.5 + i * 0.33 + Math.sin(i * 2.3) * 0.08;
      const w = 26 + i * 14;
      const g = ctx.createLinearGradient(sx, sy, sx + spread * R.h * 0.9, sy + R.h * 0.95);
      g.addColorStop(0, "rgba(255,240,190,0.20)");
      g.addColorStop(1, "rgba(255,240,190,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx - w / 2, sy);
      ctx.lineTo(sx + w / 2, sy);
      ctx.lineTo(sx + w / 2 + spread * R.h, sy + R.h);
      ctx.lineTo(sx - w / 2 + spread * R.h, sy + R.h);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function activePlanet() {
    const st = window.G && window.G.state && window.G.state.planets;
    if (!st || !st.active) return null;
    return (window.CONFIG.PLANETS || []).find((p) => p.id === st.active) || null;
  }

  function ensureMotes(pl) {
    const key = pl ? pl.id : "__none__";
    if (R.planetKey === key) return;
    R.planetKey = key;
    R.motes = [];
    const n = quality() === "low" ? 14 : 30;
    for (let i = 0; i < n; i++) {
      R.motes.push({
        x: Math.random(), y: Math.random(),
        r: 0.6 + Math.random() * 1.7,
        sp: 2 + Math.random() * 7,
        ph: Math.random() * Math.PI * 2,
      });
    }
  }

  R.setPointer = function (sx, sy, over) {
    const p = R.pointer;
    const now = performance.now();
    if (p.lastT != null && now - p.lastT > 0) {
      const dt = Math.min(0.1, (now - p.lastT) / 1000);
      p.vx = p.vx * 0.7 + ((sx - p.sx) / dt) * 0.3;
      p.vy = p.vy * 0.7 + ((sy - p.sy) / dt) * 0.3;
    }
    p.sx = sx; p.sy = sy; p.visible = over;
    p.lastT = now;
    const cam = window.G && window.G.cam;
    if (cam) {
      p.wx = (sx - R.w / 2) / cam.zoom;
      p.wy = cam.y - (sy - R.h / 2) / cam.zoom;
    }
  };
  R.setPointerVisible = function (v) { R.pointer.visible = v; };

  /* ---------------- utils ---------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function parseColor(h) {
    if (typeof h === "string" && h.startsWith("rgb")) {
      const m = h.match(/rgba?\(([^)]+)\)/);
      if (m) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2]]; }
    }
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mix(c1, c2, t) {
    const a = parseColor(c1), b = parseColor(c2);
    return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
  }
  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function init(canvas) {
    R.cv = canvas;
    R.ctx = canvas.getContext("2d");
    resize();
    window.addEventListener("resize", resize);
    // mobile browser chrome (URL bar) collapses/expands without firing `resize`
    // on some iOS versions — track the visual viewport so the game always fills
    // the visible screen.
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", resize);
      window.visualViewport.addEventListener("scroll", resize);
    }
    // pre-generate stars (screen-space, wrapped)
    R.starField = [];
    for (let i = 0; i < 160; i++) {
      R.starField.push({
        x: Math.random(), y: Math.random() * 0.7,
        r: 0.4 + Math.random() * 1.1,
        tw: Math.random() * Math.PI * 2,
        sp: 0.5 + Math.random() * 2,
      });
    }
  }

  function quality() {
    const st = window.G && window.G.state && window.G.state.settings;
    return (st && st.quality === "low") ? "low" : "high";
  }

  function resize() {
    if (!R.cv) return;
    const low = quality() === "low";
    const dprCap = low ? 1 : (window.innerWidth < 600 ? 1.5 : 2);
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = window.innerWidth;
    const h = window.innerHeight;
    R.glowScale = low ? 0.14 : 0.25;
    R.glowAlpha = low ? 0.65 : 0.9;
    // skip identical sizes — visualViewport fires constantly during URL-bar
    // animations, and re-setting canvas.width would clear the frame each time
    if (w === R.w && h === R.h && dpr === R.dpr) return;
    R.dpr = dpr;
    R.w = w;
    R.h = h;
    R.cv.width = Math.round(w * dpr);
    R.cv.height = Math.round(h * dpr);
    R.cv.style.width = w + "px";
    R.cv.style.height = h + "px";
  }

  function worldToScreen(x, y) {
    const cam = window.G.cam;
    return [
      R.w / 2 + x * cam.zoom,
      R.h / 2 + (cam.y - y) * cam.zoom,
    ];
  }

  /* =========================================================
     TREE GENERATION  (unit coordinates 0..1, scaled by height)
     ========================================================= */
  function genTree(G) {
    const s = G.state;
    const sp = G.species;
    const stage = G.stage;
    const rnd = mulberry32(s.seed + sp.id.length * 1013 + (stage.id.length % 7));
    const H = Math.max(s.height, 0.4);
    const detail = Math.min(14, 3 + Math.floor(Math.log10(H + 1) * 7));
    const tiers = Math.max(2, detail);
    const stageIdx = window.CONFIG.STAGES.indexOf(stage);
    const maxDepth = 2 + (stageIdx >= 2 ? 1 : 0) + (stageIdx >= 4 ? 1 : 0) + (stageIdx >= 6 ? 1 : 0);

    // visiting a planet grows a weird alien version of your tree
    const plT = activePlanet() && activePlanet().tree ? activePlanet().tree : null;
    const effSp = plT ? Object.assign({}, sp, {
      leaf: Object.assign({}, sp.leaf, { colors: plT.leaf, shape: plT.shape }),
      trunk: { c1: plT.trunk[0], c2: plT.trunk[1] },
    }) : null;

    // ---- slim, columnar silhouette ----------------------------------
    // The tree is narrow relative to its height and stays centered at x=0.
    // A touch wider than the original slim build so it reads as a full tree.
    const trunkT = stage.trunk * 1.48;                 // trunk half-width at base (world m)
    const W = Math.max(0.9, Math.min(H * 0.19, 26));   // canopy half-width (world m)

    const tree = {
      limbs: [], tips: [], twigs: [], branchEnds: [],
      flowers: [], fruit: [], anchors: [], roots: [],
      canopy: [], canopyFront: [], knots: [], moss: [], lichen: [], vines: [],
      W, trunkT,
      genKey: treeKeyOf(sp, stage, detail),
    };

    /* ---------- trunk: tapered, gently curved spine (world meters) ---------- */
    const segs = 12;
    const trunkPts = [{ x: 0, y: 0, w: trunkT }];
    let px = 0, py = 0;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const x = Math.sin(t * 2.6 + (s.seed % 5)) * trunkT * 0.55 * t;   // curve grows with height
      const y = t * H;
      const w = trunkT * (1 - t * 0.55);                                // taper
      const wob = (rnd() - 0.5) * trunkT * 0.05;
      tree.limbs.push({
        x1: px, y1: py, x2: x, y2: y,
        cx: (px + x) / 2 + wob, cy: (py + y) / 2 + trunkT * 0.1,
        t1: w + (i === 1 ? trunkT * 0.3 : 0), t2: w, depth: 0, trunk: true,
      });
      trunkPts.push({ x, y, w });
      px = x; py = y;
    }
    tree.trunkPts = trunkPts;

    /* ---------- buttress roots (wide flare at the base) ---------- */
    const rootN = 9 + stageIdx;
    for (let i = 0; i < rootN; i++) {
      const a = -Math.PI / 2 + (i / (rootN - 1) - 0.5) * 1.75 + (rnd() - 0.5) * 0.2;
      const len = trunkT * (1.3 + rnd() * 2.2) * (1 + stageIdx * 0.06);
      const x1 = Math.cos(a) * trunkT * 0.5;
      tree.roots.push({
        x1, y1: 0,
        x2: Math.cos(a) * len, y2: -Math.abs(Math.sin(a)) * len * 0.3,
        cx: (x1 + Math.cos(a) * len) / 2, cy: -Math.abs(Math.sin(a)) * len * 0.12,
        t1: trunkT * 0.6 * (1 - Math.abs(i / (rootN - 1) - 0.5) * 0.7), t2: trunkT * 0.06,
      });
    }

    /* ---------- branches: fan upward, stay slim ---------- */
    function branch(x, y, ang, len, th, depth) {
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      const mx = (x + ex) / 2, my = (y + ey) / 2;
      const perpX = -Math.sin(ang), perpY = Math.cos(ang);
      const curv = (rnd() - 0.5) * len * 0.4;
      tree.limbs.push({ x1: x, y1: y, x2: ex, y2: ey, cx: mx + perpX * curv, cy: my + perpY * curv + len * 0.05, t1: th, t2: th * 0.42, depth });
      if (depth < maxDepth && len > 0.25) {
        const n = 1 + (rnd() < 0.55 ? 1 : 0) + (depth >= 2 && rnd() < 0.3 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const spread = 0.34 + rnd() * 0.5;
          const na = ang + (i === 0 ? spread : -spread) * (0.6 + rnd() * 0.5);
          branch(ex, ey, na, len * (0.5 + rnd() * 0.3), th * 0.55, depth + 1);
        }
      } else {
        tree.branchEnds.push({ x: ex, y: ey, ang, len });
        // fine twigs splaying from the tip
        const twigN = 2 + Math.floor(rnd() * 2);
        for (let k = 0; k < twigN; k++) {
          const ta = ang + (rnd() - 0.5) * 1.5;
          const tl = len * (0.16 + rnd() * 0.14);
          tree.twigs.push({ x: ex, y: ey, ang: ta, len: tl, th: th * 0.32 });
        }
      }
    }

    for (let i = 1; i < tiers; i++) {
      const t = i / tiers;
      const y = H * (0.2 + 0.75 * Math.pow(t, 1.12));
      const len = lerp(W * 0.92, W * 0.42, t) * sp.branchSpread;
      const side = i % 2 === 0 ? 1 : -1;
      const ang = Math.PI / 2 + side * (0.3 + rnd() * 0.26) + (rnd() - 0.5) * 0.14;
      const th = trunkT * 0.62 * (1 - t * 0.5);
      const wx = Math.sin(t * 2.2) * trunkT * 0.45;
      branch(wx, y, ang, len, th, 1);
      branch(wx, y, Math.PI - ang, len * (0.8 + rnd() * 0.2), th * 0.9, 1);
      if (stageIdx >= 2 && rnd() < 0.5) branch(wx, y, Math.PI / 2 + (rnd() - 0.5) * 0.35, len * 0.5, th * 0.55, 1);
    }

    /* ---------- canopy volume: deep shadow layer + bright front layer ---------- */
    const colors = plT ? plT.leaf : sp.leaf.colors;
    for (let i = 0; i < 9 + stageIdx * 5; i++) {
      const t = 0.35 + rnd() * 0.62;
      tree.canopy.push({
        x: (rnd() - 0.5) * W * 1.25,
        y: H * t,
        r: (0.9 + rnd() * 1.7) * (1 + stageIdx * 0.1),
        c: colors[Math.floor(rnd() * colors.length)],
      });
    }
    for (let i = 0; i < 4 + stageIdx * 3; i++) {
      const t = 0.4 + rnd() * 0.55;
      tree.canopyFront.push({
        x: (rnd() - 0.5) * W * 0.85,
        y: H * t,
        r: (0.7 + rnd() * 1.1) * (1 + stageIdx * 0.08),
        c: colors[Math.floor(rnd() * colors.length)],
      });
    }

    /* ---------- volumetric leaf clusters: dense puffs with depth ----------
       Each cluster is a small blob mass that layers into a full, fluffy,
       sun-lit canopy. Back clusters are darker/deeper, front ones catch the
       light. Silhouette tufts break the outer rim so it reads as leaves. */
    const lowQ = quality() === "low";
    const clusterN = lowQ ? 26 : 42 + stageIdx * 8;
    tree.clusters = [];
    tree.clustersBack = [];
    tree.clustersFront = [];
    for (let i = 0; i < clusterN; i++) {
      const t = 0.3 + rnd() * 0.66;
      const rr = Math.sqrt(rnd()) * W * 1.02 * lerp(1.18, 0.55, t);
      const a = rnd() * Math.PI * 2;
      const cl = {
        x: Math.cos(a) * rr,
        y: H * t,
        r: (0.55 + rnd() * 1.1) * (1 + stageIdx * 0.12),
        c: colors[Math.floor(rnd() * colors.length)],
        depth: rnd(),           // 0 = deepest/back, 1 = frontmost
        seed: rnd() * 100,
      };
      tree.clusters.push(cl);
      (cl.depth < 0.5 ? tree.clustersBack : tree.clustersFront).push(cl);
    }
    const tuftN = lowQ ? 22 : 38 + stageIdx * 5;
    tree.tufts = [];
    for (let i = 0; i < tuftN; i++) {
      const t = 0.42 + rnd() * 0.5;
      const a = rnd() * Math.PI * 2;
      const rr = W * (0.92 + rnd() * 0.3) * lerp(1.12, 0.55, t);
      tree.tufts.push({
        x: Math.cos(a) * rr,
        y: H * t,
        r: (0.32 + rnd() * 0.5) * (1 + stageIdx * 0.1),
        c: colors[Math.floor(rnd() * colors.length)],
        ang: rnd() * Math.PI * 2,
      });
    }

    /* ---------- leaves: interior tufts + tip clusters + twig tips + dense fill ---------- */
    const low = quality() === "low";
    const leafR = clamp(H * 0.042, 0.032, 2.8) * sp.leaf.size;
    const maxLeaves = Math.min(3400, Math.round(1000 * sp.leaf.density * (1 + stageIdx * 0.2) * (low ? 0.45 : 1)));
    function addLeaf(x, y, r, bright) {
      if (tree.tips.length >= maxLeaves) return;
      tree.tips.push({
        x: x + (rnd() - 0.5) * r * 0.5, y: y + (rnd() - 0.5) * r * 0.5,
        r, color: colors[Math.floor(rnd() * colors.length)],
        light: (bright ? 0.75 : 0.45) + rnd() * 0.9, rot: rnd() * Math.PI * 2,
      });
    }
    for (const limb of tree.limbs) {
      if (limb.trunk) continue;
      const n = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const t2 = 0.1 + rnd() * 0.5;
        addLeaf(limb.x1 + (limb.x2 - limb.x1) * t2, limb.y1 + (limb.y2 - limb.y1) * t2, leafR * (0.45 + rnd() * 0.55), false);
      }
    }
    for (const end of tree.branchEnds) {
      if (tree.tips.length >= maxLeaves) break;
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) addLeaf(end.x, end.y, leafR * (0.55 + rnd() * 0.7), true);
      if (sp.id === "cherry" && rnd() < 0.55) tree.flowers.push({ x: end.x, y: end.y, color: "#ffc7dd" });
      // fruits: acorns, samaras, cones, berries, catkins, gems, orbs — or alien fruit
      const fruitSpec = plT ? { color: plT.fruit, glow: true } : {
        oak: { color: "#c98a4a" }, maple: { color: "#ff9a3c" }, pine: { color: "#8a6a45" },
        cherry: { color: "#e05070" }, willow: { color: "#d9c98a" }, crystal: { color: "#b3e6ff" },
        world: { color: "#a8f0b0", glow: true },
      }[sp.id];
      if (fruitSpec && rnd() < (sp.id === "cherry" ? 0.5 : 0.32)) {
        tree.fruit.push({ x: end.x, y: end.y, r: leafR * (sp.id === "pine" ? 0.4 : 0.5), color: fruitSpec.color, glow: fruitSpec.glow || false });
        if (sp.id === "pine" && rnd() < 0.6) {
          tree.fruit.push({ x: end.x - leafR * 0.3, y: end.y + leafR * 0.45, r: leafR * 0.3, color: "#5c4630", glow: false });
        }
      }
    }
    for (const tw of tree.twigs) {
      if (tree.tips.length >= maxLeaves) break;
      if (rnd() < 0.7) addLeaf(tw.x + Math.cos(tw.ang) * tw.len, tw.y + Math.sin(tw.ang) * tw.len, leafR * (0.4 + rnd() * 0.4), true);
    }
    // dense interior filler — a fluffy, full canopy column
    let guard = 0;
    while (tree.tips.length < maxLeaves && guard++ < 5000) {
      const t = 0.28 + rnd() * 0.68;
      const rr = Math.sqrt(rnd()) * W * 0.95 * lerp(1.2, 0.55, t);
      const a = rnd() * Math.PI * 2;
      addLeaf(Math.cos(a) * rr, H * t, leafR * (0.4 + rnd() * 0.55), rnd() < 0.35);
    }

    /* ---------- trunk dressing: knots, moss, lichen, vines ---------- */
    const knotN = 3 + stageIdx * 2;
    for (let i = 0; i < knotN; i++) {
      const t = 0.1 + rnd() * 0.85;
      const tp = trunkPts[Math.round(t * (trunkPts.length - 1))];
      tree.knots.push({ x: tp.x + (rnd() - 0.5) * tp.w * 0.7, y: tp.y, w: tp.w, r: 0.22 + rnd() * 0.5, hole: stageIdx >= 3 && rnd() < 0.45 });
    }
    if (stageIdx >= 2) {
      const mossN = 5 + stageIdx * 3;
      for (let i = 0; i < mossN; i++) {
        const t = 0.03 + rnd() * 0.9;
        const tp = trunkPts[Math.round(t * (trunkPts.length - 1))];
        tree.moss.push({ x: tp.x + (rnd() - 0.5) * tp.w * 1.5, y: tp.y, w: tp.w, r: 0.3 + rnd() * 0.8, s: rnd() });
      }
    }
    const lichenN = stageIdx >= 1 ? 6 + stageIdx * 2 : 0;
    for (let i = 0; i < lichenN; i++) {
      const t = 0.08 + rnd() * 0.85;
      const tp = trunkPts[Math.round(t * (trunkPts.length - 1))];
      tree.lichen.push({ x: tp.x + (rnd() - 0.5) * tp.w * 1.2, y: tp.y, w: tp.w, r: 0.15 + rnd() * 0.35, s: rnd() });
    }
    if (stageIdx >= 3) {
      const vineN = 2 + stageIdx;
      const vineAnchors = tree.branchEnds.filter(() => rnd() < 0.4).slice(0, vineN);
      for (const va of vineAnchors) {
        tree.vines.push({ x: va.x, y: va.y, len: 1.5 + rnd() * 3.5, ph: rnd() * 6.28, th: 0.12 + rnd() * 0.15 });
      }
      // a few vines on the trunk too
      for (let i = 0; i < Math.min(3, vineN); i++) {
        const t = 0.25 + rnd() * 0.6;
        const tp = trunkPts[Math.round(t * (trunkPts.length - 1))];
        tree.vines.push({ x: tp.x, y: tp.y, len: 2 + rnd() * 4, ph: rnd() * 6.28, th: 0.12 + rnd() * 0.15 });
      }
    }

    /* ---------- decoration anchors (world meters) ---------- */
    tree.anchors = [];
    for (let i = 0; i < 24; i++) {
      const t = 0.25 + rnd() * 0.7;
      tree.anchors.push({ x: (rnd() - 0.5) * W * 1.1 * lerp(0.9, 0.4, t), y: H * t });
    }

    tree.effSp = effSp;
    G.tree = tree;
    G.tree.genKey = tree.genKey;
  }

  /* Shared regeneration key: species + stage + detail + current planet + quality.
     The engine compares against this every frame so the tree only rebuilds when
     something actually changed (species, stage, planet travel, quality). */
  function treeKeyOf(sp, stage, detail) {
    const st = window.G && window.G.state;
    const planet = st && st.planets && st.planets.active ? st.planets.active : "";
    return sp.id + ":" + stage.id + ":" + detail + ":" + planet + ":" + quality();
  }
  function genKey(G) {
    const H = Math.max(G.state.height, 0.4);
    const detail = Math.min(14, 3 + Math.floor(Math.log10(H + 1) * 7));
    return treeKeyOf(G.species, G.stage, detail);
  }

  function pickTipAt(yWorld, H) {
    const tree = window.G.tree;
    if (!tree || !tree.branchEnds.length) return { x: 0, y: yWorld };
    let best = tree.branchEnds[0], bd = Infinity;
    for (const t of tree.branchEnds) {
      const d = Math.abs(t.y - yWorld);
      if (d < bd) { bd = d; best = t; }
    }
    return { x: best.x, y: best.y };
  }

  /* =========================================================
     CLOUDS
     ========================================================= */
  function ensureClouds(G) {
    const H = Math.max(G.state.height, 60);
    const low = quality() === "low";
    const cover = R.cloudCover;
    const target = low
      ? Math.round((16 + Math.floor(H / 900)) * (0.5 + cover * 0.7))
      : Math.round((24 + Math.floor(H / 900)) * (0.5 + cover * 0.7));
    if (R.clouds.length >= target) return;
    const rnd = Math.random;
    while (R.clouds.length < target) {
      const cirrus = rnd() < 0.22;
      R.clouds.push({
        x: (rnd() - 0.5) * 2200,
        y: cirrus ? H * (0.75 + rnd() * 0.5) : rnd() * Math.max(H * 1.4, 400),
        w: cirrus ? 90 + rnd() * 150 : 34 + rnd() * 150,
        h: cirrus ? 6 + rnd() * 8 : 14 + rnd() * 46,
        speed: (cirrus ? 12 + rnd() * 16 : 2 + rnd() * 8) * (rnd() < 0.5 ? 1 : -1),
        op: 0.3 + rnd() * 0.4,
        baseOp: 1,
        layer: rnd() < 0.3 ? "front" : "back",
        kind: cirrus ? "cirrus" : "cumulus",
      });
    }
    // cap total
    if (R.clouds.length > 90) R.clouds.splice(0, R.clouds.length - 90);
  }

  /* Cumulus with a flat base + shaded underside, or high wispy cirrus. */
  function drawCloud(c, dark) {
    const ctx = R.ctx;
    const [sx, sy] = worldToScreen(c.x, c.y);
    const w = c.w, h = c.h;
    const op = c.op * (dark ? 0.4 : 1) * (activePlanet() ? 0.45 : 1);
    ctx.save();
    if (c.kind === "cirrus") {
      ctx.globalAlpha = op * 0.8;
      ctx.strokeStyle = dark ? "#9aa8c4" : "#ffffff";
      ctx.lineWidth = 1.6; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(sx - w / 2, sy);
      ctx.quadraticCurveTo(sx - w * 0.12, sy - h * 1.4, sx + w * 0.3, sy - h * 0.6);
      ctx.quadraticCurveTo(sx + w * 0.55, sy - h * 1.1, sx + w / 2, sy - h * 0.35);
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.globalAlpha = op;
    const baseY = sy + h * 0.32;
    // flat shaded underside
    ctx.fillStyle = dark ? "#5a6880" : "#c2d2e6";
    ctx.beginPath(); ctx.ellipse(sx, baseY + h * 0.05, w * 0.56, h * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    // puffy sunlit top
    const puffs = Math.max(3, Math.round(w / 24));
    for (let i = 0; i < puffs; i++) {
      const px = sx - w / 2 + (i / (puffs - 1)) * w + (i % 2) * 8;
      const py = baseY - Math.sin((i / (puffs - 1)) * Math.PI * 0.92) * h * 0.8;
      const r = h * (0.48 + 0.3 * Math.sin(i * 1.7 + 0.8));
      const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.35, r * 0.15, px, py, r);
      g.addColorStop(0, dark ? "#c3cde0" : "#ffffff");
      g.addColorStop(0.7, dark ? "#97a5c0" : "#e6f1ff");
      g.addColorStop(1, dark ? "#7a89a8" : "#bfd3ec");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- occasional airplanes with fading contrails ---------- */
  function spawnPlane(G) {
    const fromLeft = Math.random() < 0.5;
    R.planes.push({
      x: fromLeft ? -420 : R.w + 420,
      y: R.h * (0.08 + Math.random() * 0.2),
      speed: (150 + Math.random() * 150) * (fromLeft ? 1 : -1),
      tilt: (Math.random() - 0.5) * 0.14,
      scale: 0.8 + Math.random() * 0.7,
      contrail: [], life: 60,
    });
  }

  function drawPlanes(G) {
    const ctx = R.ctx;
    for (const p of R.planes) {
      // fading contrail
      for (let i = 1; i < p.contrail.length; i++) {
        const a = p.contrail[i - 1], b = p.contrail[i];
        const fade = Math.max(0, 1 - b.t / 7);
        ctx.strokeStyle = `rgba(255,255,255,${fade * 0.4})`;
        ctx.lineWidth = 1.1 + fade * 1.8;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      // plane
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.speed > 0 ? -p.tilt : Math.PI + p.tilt);
      const s = p.scale;
      ctx.fillStyle = "#e9edf3";
      ctx.beginPath(); ctx.ellipse(0, 0, 26 * s, 4.5 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(110,135,165,0.75)";
      ctx.beginPath(); ctx.ellipse(-12 * s, 0, 9 * s, 3.8 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#d3dae4";
      ctx.beginPath(); ctx.moveTo(-2 * s, 0); ctx.lineTo(-9 * s, -15 * s); ctx.lineTo(-15 * s, -15 * s); ctx.lineTo(-5 * s, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-2 * s, 0); ctx.lineTo(-9 * s, 15 * s); ctx.lineTo(-15 * s, 15 * s); ctx.lineTo(-5 * s, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-24 * s, 0); ctx.lineTo(-33 * s, -9 * s); ctx.lineTo(-31 * s, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  /* =========================================================
     ANIMALS
     ========================================================= */
  function spawnAnimal(type, G) {
    const cap = quality() === "low" ? 20 : 42;
    if (R.animals.length > cap) return;
    const H = Math.max(G.state.height, 5);
    const y = lerp(type.min, Math.min(type.max, H * 1.2), Math.random());
    const W = (G.tree && G.tree.W) || Math.min(H * 0.19, 26);
    const spread = Math.min(46, (1 - clamp(y / H, 0, 1)) * W * 1.6 + 5);
    const x = (Math.random() - 0.5) * spread * 2;
    const a = {
      type, kind: type.kind, x, y,
      vx: 0, vy: 0, phase: Math.random() * Math.PI * 2,
      t: 0, life: 20 + Math.random() * 40,
      tx: x, ty: y, state: 0, flip: Math.random() < 0.5, dir: Math.random() < 0.5 ? -1 : 1,
    };
    if (type.kind === "bird" || type.kind === "phoenix") {
      a.tx = x + (Math.random() - 0.5) * 90; a.ty = y + (Math.random() - 0.5) * 70;
    } else if (type.kind === "owl" || type.kind === "pecker") {
      const tip = pickTipAt(y, H);
      a.x = tip.x; a.y = tip.y; a.tx = a.x; a.ty = a.y;
    } else if (type.kind === "fish") {
      const pond = window.G.pond;
      a.x = pond.x + (Math.random() - 0.5) * pond.rx * 1.6;
      a.y = pond.y;
      a.tx = a.x; a.ty = a.y;
    }
    R.animals.push(a);
    // discovery
    if (!G.state.animalsDiscovered[type.id]) {
      G.state.animalsDiscovered[type.id] = true;
      if (window.Engine && window.Engine.onAnimalFound) window.Engine.onAnimalFound();
      if (window.UI) window.UI.onAnimalDiscovered(type);
    }
  }

  function updateAnimals(dt, G) {
    const H = Math.max(G.state.height, 5);
    const night = G.dayFactor < 0.5;
    for (let i = R.animals.length - 1; i >= 0; i--) {
      const a = R.animals[i];
      a.phase += dt * 4;
      a.t += dt;
      a.life -= dt;
      const k = a.kind;

      if (k === "bird" || k === "phoenix") {
        const dx = a.tx - a.x, dy = a.ty - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 20 || a.state > 4) {
          a.state = 0;
          a.tx = a.x + (Math.random() - 0.5) * 90;
          a.ty = clamp(a.y + (Math.random() - 0.5) * 70, 2, H * 1.3);
        }
        a.state += dt;
        const sp = k === "phoenix" ? 90 : 55;
        a.vx = (dx / (d || 1)) * sp; a.vy = (dy / (d || 1)) * sp;
        a.x += a.vx * dt; a.y += a.vy * dt;
        a.flip = a.vx < 0;
      } else if (k === "flutter") {
        const Wf = (G.tree && G.tree.W) ? G.tree.W * 1.5 : 40;
        a.x += Math.sin(a.phase) * 18 * dt;
        a.y += Math.cos(a.phase * 0.7) * 14 * dt;
        a.x = clamp(a.x, -Wf, Wf); a.y = clamp(a.y, 0.5, H * 1.2);
      } else if (k === "ground") {
        a.x += (a.flip ? -1 : 1) * (a.type.id === "rabbit" ? 14 : 8) * dt;
        if (Math.random() < dt * 0.5) a.flip = !a.flip;
        if (Math.abs(a.x) > 120) a.flip = a.x > 0;
        a.y = Math.abs(Math.sin(a.phase)) * (a.type.id === "rabbit" ? 2.2 : 0.8);
        a.x = clamp(a.x, -140, 140);
      } else if (k === "climber") {
        const target = a.state > 8 ? -1 : 1;
        a.y += target * 9 * dt;
        a.state += dt;
        if (a.y > H * 0.95 || a.y < 0.5) a.state = a.y > H * 0.9 ? 100 : 0;
        a.x = Math.sin(a.phase * 0.5) * 0.6;
      } else if (k === "pecker") {
        a.state += dt;
        if (a.state > 4 + Math.random() * 4) a.state = 0;
        a.y = clamp(a.y, 1, H * 0.9);
      } else if (k === "owl") {
        a.state += dt;
      } else if (k === "glower") {
        const Wg = (G.tree && G.tree.W) ? G.tree.W * 1.5 : 40;
        a.x += Math.sin(a.phase * 1.3) * 22 * dt;
        a.y += Math.cos(a.phase) * 18 * dt;
        a.x = clamp(a.x, -Wg, Wg); a.y = clamp(a.y, 0.5, H * 1.1);
      } else if (k === "alien") {
        // alien fauna drift lazily through the foreign canopy
        const Wa = (G.tree && G.tree.W) ? G.tree.W * 1.7 : 42;
        a.x += Math.sin(a.phase * 1.1) * 20 * dt;
        a.y += Math.cos(a.phase * 0.75) * 15 * dt;
        a.x = clamp(a.x, -Wa, Wa); a.y = clamp(a.y, 0.5, H * 1.2);
      } else if (k === "fish") {
        const pond = window.G.pond;
        a.state += dt;
        if (a.state > 3 + Math.random() * 4) { a.state = 0; a.dir = Math.random() < 0.5 ? -1 : 1; }
        a.x += a.dir * 7 * dt;
        if (a.x > pond.x + pond.rx - 1.5) a.dir = -1;
        if (a.x < pond.x - pond.rx + 1.5) a.dir = 1;
        a.flip = a.dir < 0;
        a.y = pond.y + Math.sin(a.phase * 0.8) * 0.5;
      }

      // despawn far away / expired
      const cam = G.cam;
      if (a.life <= 0 || Math.abs(a.y - cam.y) > G.viewH * 3) {
        R.animals.splice(i, 1);
      }
    }
  }

  function drawAnimals(G) {
    const ctx = R.ctx;
    const night = G.dayFactor < 0.5;
    for (const a of R.animals) {
      const [sx, sy] = worldToScreen(a.x, a.y);
      if (sx < -120 || sx > R.w + 120 || sy < -120 || sy > R.h + 120) continue;
      // real-world size (meters) scaled by zoom, with a visibility floor
      const s = (a.type.sizeM || 0.3) * clamp(G.cam.zoom, 10, 55) * 0.11;
      if (s < 0.25) continue;
      ctx.save();
      ctx.translate(sx, sy);
      const wing = Math.sin(a.phase * 3);
      switch (a.kind) {
        case "bird": case "phoenix": {
          const big = a.kind === "phoenix";
          const body = big ? "#ff8c3c" : (a.type.id === "eagle" ? "#6b4a2a" : "#e8a33c");
          const belly = big ? "#ffe0b0" : (a.type.id === "eagle" ? "#d9c2a0" : "#ffe3b0");
          const wingCol = big ? "#e05a1e" : (a.type.id === "eagle" ? "#4a3120" : "#c9882e");
          if (a.flip) ctx.scale(-1, 1);
          // tail feathers
          ctx.fillStyle = wingCol;
          ctx.beginPath(); ctx.moveTo(-4.6 * s, -0.4 * s); ctx.lineTo(-9 * s, -2.6 * s); ctx.lineTo(-9 * s, 2.6 * s); ctx.closePath(); ctx.fill();
          // far wing
          const flap = wing * (big ? 9 : 6);
          ctx.fillStyle = wingCol;
          ctx.beginPath(); ctx.ellipse(-1 * s, -flap, 6 * s, 3.2 * s, -0.5, 0, Math.PI * 2); ctx.fill();
          // body
          const bg = ctx.createLinearGradient(0, -2.5 * s, 0, 2.5 * s);
          bg.addColorStop(0, body); bg.addColorStop(1, wingCol);
          ctx.fillStyle = bg;
          ctx.beginPath(); ctx.ellipse(0, 0, 4.6 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
          // belly
          ctx.fillStyle = belly;
          ctx.beginPath(); ctx.ellipse(0.7 * s, 1.4 * s, 2.6 * s, 1.4 * s, 0, 0, Math.PI * 2); ctx.fill();
          // near wing
          ctx.fillStyle = wingCol;
          ctx.beginPath(); ctx.ellipse(-1 * s, flap, 6 * s, 3.2 * s, 0.5, 0, Math.PI * 2); ctx.fill();
          // head, eye, beak
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.arc(4.4 * s, -0.8 * s, 2 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#222";
          ctx.beginPath(); ctx.arc(5.2 * s, -1 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = big ? "#ffd166" : "#ffb35c";
          ctx.beginPath(); ctx.moveTo(6 * s, -0.7 * s); ctx.lineTo(7.6 * s, -0.4 * s); ctx.lineTo(6 * s, -0.1 * s); ctx.closePath(); ctx.fill();
          if (big) {
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = "#ff7b3c";
            ctx.beginPath(); ctx.arc(-7 * s, 0, 3 * s + Math.sin(a.phase * 2) * 1.2 * s, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1;
          }
          break;
        }
        case "flutter": {
          const isBee = a.type.id === "bee";
          const wingCol = isBee ? "#cfe8ff" : "#8f6cff";
          const bodyCol = isBee ? "#2b2b2b" : "#6b4a9e";
          const w = wing * 6 * s;
          ctx.globalAlpha = 0.75;
          ctx.fillStyle = wingCol;
          ctx.beginPath(); ctx.ellipse(-1.5 * s, -w, 4 * s, 2.4 * s, -0.4, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(-1.5 * s, w, 4 * s, 2.4 * s, 0.4, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = bodyCol;
          ctx.beginPath(); ctx.ellipse(0, 0, 2 * s, 3.6 * s, 0, 0, Math.PI * 2); ctx.fill();
          if (isBee) {
            ctx.fillStyle = "#ffd23c";
            ctx.beginPath(); ctx.arc(0, -2 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.fillStyle = "#e6d9ff";
            ctx.beginPath(); ctx.arc(-0.8 * s, -0.9 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.beginPath(); ctx.arc(-1.2 * s, -1.1 * s, 0.3 * s, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case "ground": {
          const t = a.type.id;
          const body = t === "fox" ? "#e07b3c" : t === "deer" ? "#b98a5a" : "#c9c2b0";
          const dark = t === "fox" ? "#c95f2a" : t === "deer" ? "#8f6a42" : "#a8a08e";
          if (a.flip) ctx.scale(-1, 1);
          ctx.translate(0, -3 * s);
          // shadow
          ctx.fillStyle = "rgba(0,0,0,0.18)";
          ctx.beginPath(); ctx.ellipse(0, 5.5 * s, 8 * s, 1.6 * s, 0, 0, Math.PI * 2); ctx.fill();
          // legs
          ctx.strokeStyle = dark; ctx.lineWidth = 1.6 * s; ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-3 * s, 2 * s); ctx.lineTo(-3 * s, 7.5 * s);
          ctx.moveTo(3 * s, 2 * s); ctx.lineTo(3 * s, 7.5 * s);
          ctx.moveTo(-0.5 * s, 2 * s); ctx.lineTo(-0.5 * s, 7.5 * s);
          ctx.moveTo(6 * s, 2 * s); ctx.lineTo(6 * s, 7.5 * s);
          ctx.stroke();
          // tail
          ctx.fillStyle = body;
          if (t === "fox") {
            ctx.beginPath(); ctx.moveTo(-7 * s, 0); ctx.quadraticCurveTo(-10 * s, -2 * s, -8 * s, -5 * s); ctx.lineTo(-6 * s, -1 * s); ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.beginPath(); ctx.arc(-7.8 * s, -4 * s, 1.2 * s, 0, Math.PI * 2); ctx.fill();
          } else if (t === "deer") {
            ctx.beginPath(); ctx.arc(-7 * s, -1 * s, 1.4 * s, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.beginPath(); ctx.arc(-8 * s, -1.5 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
          }
          // body
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.ellipse(0, 0, 7 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.25)";
          ctx.beginPath(); ctx.ellipse(0.5 * s, 1.8 * s, 5 * s, 1.6 * s, 0, 0, Math.PI * 2); ctx.fill();
          // head
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.arc(6.6 * s, -2.8 * s, 2.6 * s, 0, Math.PI * 2); ctx.fill();
          // ears / antlers
          if (t === "rabbit") {
            ctx.fillStyle = dark;
            ctx.fillRect(-1.2 * s, -6.8 * s, 1.6 * s, 4.5 * s);
            ctx.fillRect(1.8 * s, -6.8 * s, 1.6 * s, 4.5 * s);
            ctx.fillStyle = "#f4c8d8";
            ctx.fillRect(-1.0 * s, -6.4 * s, 0.7 * s, 3.4 * s);
            ctx.fillRect(2.0 * s, -6.4 * s, 0.7 * s, 3.4 * s);
          } else if (t === "deer") {
            ctx.fillStyle = dark;
            ctx.fillRect(-0.6 * s, -6.4 * s, 1.2 * s, 2.6 * s);
            ctx.fillRect(1.8 * s, -6.4 * s, 1.2 * s, 2.6 * s);
            ctx.strokeStyle = "#6b4a2a"; ctx.lineWidth = 0.8 * s;
            ctx.beginPath();
            ctx.moveTo(-0.2 * s, -6.2 * s); ctx.lineTo(-1.6 * s, -9 * s);
            ctx.moveTo(-1.6 * s, -9 * s); ctx.lineTo(-0.6 * s, -9.2 * s);
            ctx.moveTo(1.4 * s, -6.2 * s); ctx.lineTo(2.6 * s, -9 * s);
            ctx.moveTo(2.6 * s, -9 * s); ctx.lineTo(1.6 * s, -9.2 * s);
            ctx.stroke();
          } else {
            ctx.fillStyle = dark;
            ctx.beginPath(); ctx.moveTo(5.4 * s, -5 * s); ctx.lineTo(4.4 * s, -7 * s); ctx.lineTo(6.4 * s, -6 * s); ctx.closePath(); ctx.fill();
            ctx.beginPath(); ctx.moveTo(7.8 * s, -5 * s); ctx.lineTo(8.8 * s, -7 * s); ctx.lineTo(8.6 * s, -5.2 * s); ctx.closePath(); ctx.fill();
          }
          // eye + nose
          ctx.fillStyle = "#222";
          ctx.beginPath(); ctx.arc(7.4 * s, -3 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(8.4 * s, -1.6 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "climber": {
          const isSq = a.type.id === "squirrel";
          const body = isSq ? "#b5733a" : "#d8d2c0";
          const dark = isSq ? "#8a5426" : "#b8b09a";
          if (isSq) {
            ctx.fillStyle = "#d9a05a";
            ctx.beginPath(); ctx.moveTo(-3 * s, -2 * s); ctx.quadraticCurveTo(-7 * s, -6 * s, -4 * s, -9 * s); ctx.quadraticCurveTo(-1.5 * s, -10.5 * s, -0.5 * s, -8 * s); ctx.closePath(); ctx.fill();
          }
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.ellipse(0, 0, 3.6 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.3)";
          ctx.beginPath(); ctx.ellipse(0.8 * s, 1 * s, 1.8 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.arc(0, -5.6 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = dark;
          ctx.beginPath(); ctx.arc(-1.2 * s, -7.4 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(1.2 * s, -7.4 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#222";
          ctx.beginPath(); ctx.arc(0.9 * s, -5.8 * s, 0.45 * s, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "pecker": {
          const body = "#e8e2d0", dark = "#b8b09a";
          ctx.fillStyle = dark;
          ctx.beginPath(); ctx.moveTo(-2 * s, 3 * s); ctx.lineTo(-4.5 * s, 5.5 * s); ctx.lineTo(-1 * s, 5 * s); ctx.closePath(); ctx.fill();
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.ellipse(0, 0, 3.4 * s, 4.6 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#3a3a3a";
          ctx.beginPath(); ctx.ellipse(-1 * s, 0.5 * s, 1.6 * s, 3 * s, 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#d93c2a";
          ctx.beginPath(); ctx.arc(0.4 * s, -5.4 * s, 1.9 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#8a8a8a";
          const bob = Math.sin(a.state * 10) * (a.state < 1 ? 1.2 : 0);
          ctx.fillRect(2 * s, -5.6 * s + bob, 2.4 * s, 0.8 * s);
          ctx.fillStyle = "#222";
          ctx.beginPath(); ctx.arc(1.1 * s, -5.8 * s, 0.4 * s, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "owl": {
          const body = "#9a7b52", dark = "#6e5536";
          ctx.fillStyle = "#d9a05a";
          ctx.fillRect(-1.4 * s, 5.4 * s, 1.2 * s, 1.4 * s);
          ctx.fillRect(0.6 * s, 5.4 * s, 1.2 * s, 1.4 * s);
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.ellipse(0, 0, 5 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = dark; ctx.lineWidth = 0.6 * s;
          for (let i = 0; i < 3; i++) {
            ctx.beginPath(); ctx.arc(0, 2 * s + i * 1.4 * s, 2.2 * s - i * 0.6 * s, 0.1, Math.PI - 0.1); ctx.stroke();
          }
          ctx.fillStyle = dark;
          ctx.beginPath(); ctx.ellipse(-4.4 * s, 0.5 * s, 1.6 * s, 3.6 * s, 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(4.4 * s, 0.5 * s, 1.6 * s, 3.6 * s, -0.3, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.moveTo(-2.6 * s, -5.4 * s); ctx.lineTo(-3.4 * s, -7.6 * s); ctx.lineTo(-1.4 * s, -6.2 * s); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(2.6 * s, -5.4 * s); ctx.lineTo(3.4 * s, -7.6 * s); ctx.lineTo(1.4 * s, -6.2 * s); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#d9c2a0";
          ctx.beginPath(); ctx.ellipse(-2 * s, -1.6 * s, 2.4 * s, 2.8 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(2 * s, -1.6 * s, 2.4 * s, 2.8 * s, 0, 0, Math.PI * 2); ctx.fill();
          const blink = Math.floor(a.state) % 4 === 3 ? 0.35 : 1;
          ctx.fillStyle = "#fff";
          ctx.beginPath(); ctx.ellipse(-2 * s, -1.6 * s, 1.7 * s, 1.9 * s * blink, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(2 * s, -1.6 * s, 1.7 * s, 1.9 * s * blink, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#1c120a";
          ctx.beginPath(); ctx.arc(-2 * s, -1.6 * s, 0.95 * s * blink, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(2 * s, -1.6 * s, 0.95 * s * blink, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#fff";
          ctx.beginPath(); ctx.arc(-2.4 * s, -2 * s, 0.35 * s * blink, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(1.6 * s, -2 * s, 0.35 * s * blink, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#e0a03c";
          ctx.beginPath(); ctx.moveTo(0, -0.4 * s); ctx.lineTo(-0.9 * s, 1.2 * s); ctx.lineTo(0.9 * s, 1.2 * s); ctx.closePath(); ctx.fill();
          break;
        }
        case "glower": {
          ctx.fillStyle = "#2b2b2b";
          ctx.beginPath(); ctx.ellipse(-1 * s, 0, 1.4 * s, 0.8 * s, 0, 0, Math.PI * 2); ctx.fill();
          const pulse = 0.6 + Math.sin(a.phase * 2) * 0.4;
          ctx.globalAlpha = pulse;
          ctx.fillStyle = "#eaff6b";
          ctx.shadowColor = "#eaff6b"; ctx.shadowBlur = 8 * s;
          ctx.beginPath(); ctx.arc(1 * s, 0, 1.8 * s, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0; ctx.globalAlpha = 1;
          break;
        }
        case "fish": {
          const koi = a.type.id === "koi";
          const body = koi ? "#ff9a3c" : "#ffb84d";
          const dark = koi ? "#e05a1e" : "#e08c2e";
          if (a.flip) ctx.scale(-1, 1);
          const wig = Math.sin(a.phase * 3) * 0.6;
          ctx.fillStyle = dark;
          ctx.beginPath(); ctx.moveTo(-3.4 * s, 0); ctx.lineTo(-6 * s, -2.4 * s + wig * 2 * s); ctx.lineTo(-6 * s, 2.4 * s + wig * 2 * s); ctx.closePath(); ctx.fill();
          ctx.fillStyle = body;
          ctx.beginPath(); ctx.ellipse(0, 0, 4.4 * s, 2.1 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = dark;
          ctx.beginPath(); ctx.moveTo(-0.5 * s, -1.8 * s); ctx.lineTo(0.5 * s, -3.6 * s); ctx.lineTo(1.6 * s, -1.6 * s); ctx.closePath(); ctx.fill();
          if (koi) {
            ctx.fillStyle = "#fff";
            ctx.beginPath(); ctx.arc(-1.5 * s, 0, 1 * s, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(1.5 * s, 0.6 * s, 0.8 * s, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = "#222";
          ctx.beginPath(); ctx.arc(3.4 * s, -0.6 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "alien": {
          // glowing alien critter: pulsing halo, body, antennae and big eyes
          const pulse = 1 + Math.sin(a.phase * 2) * 0.18;
          const r = s * pulse;
          const col = a.type.color || "#7dffe4";
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.2;
          ctx.beginPath(); ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.85;
          ctx.shadowColor = col; ctx.shadowBlur = 6 * r;
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = mix(col, "#ffffff", 0.45);
          ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.35, r * 0.4, 0, Math.PI * 2); ctx.fill();
          // antennae
          ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.4, r * 0.09); ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.7); ctx.quadraticCurveTo(-r * 0.8, -r * 1.5, -r * 1.05, -r * 1.6); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(r * 0.45, -r * 0.7); ctx.quadraticCurveTo(r * 0.8, -r * 1.5, r * 1.05, -r * 1.6); ctx.stroke();
          // eyes
          ctx.fillStyle = "#0a0a16";
          ctx.beginPath(); ctx.arc(-r * 0.22, -r * 0.05, r * 0.17, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(r * 0.24, -r * 0.05, r * 0.17, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
      }
      ctx.restore();
    }
  }

  /* =========================================================
     PARTICLES
     ========================================================= */
  function addParticle(p) {
    const cap = quality() === "low" ? 320 : 900;
    if (R.particles.length > cap) R.particles.shift();
    p.life = p.life || 2; p.max = p.life; p.grav = p.grav || 0;
    R.particles.push(p);
  }

  function updateParticles(dt, G) {
    for (let i = R.particles.length - 1; i >= 0; i--) {
      const p = R.particles[i];
      p.life -= dt;
      if (p.life <= 0) { R.particles.splice(i, 1); continue; }
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
      p.vy -= (p.grav || 0) * dt;
      if (p.drag) { p.vx *= (1 - p.drag * dt); p.vy *= (1 - p.drag * dt); }
      p.rot = (p.rot || 0) + (p.spin || 0) * dt;
    }
  }

  /* =========================================================
     WATER BUCKET CURSOR
     ========================================================= */
  function sprayWater(wx, wy) {
    R.pointer.tiltT = 0.6;
    R.pour.t = R.pour.max;
    R.pour.wx = wx; R.pour.wy = wy;
    R.pour.level = Math.max(R.pour.level || 1, 0.9);
    // splash crown: droplets arcing out and up from the impact point
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const sp = 2.5 + Math.random() * 5.5;
      addParticle({
        type: "drop",
        x: wx + (Math.random() - 0.5) * 0.8,
        y: wy + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        grav: 11, life: 0.4 + Math.random() * 0.45,
        color: "#9fe0ff", size: 1.2 + Math.random() * 0.8,
      });
    }
    // heavy falling droplets down the middle
    for (let i = 0; i < 12; i++) {
      addParticle({
        type: "drop",
        x: wx + (Math.random() - 0.5) * 1.6,
        y: wy + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * 2.4,
        vy: 4 + Math.random() * 5,
        grav: 11, life: 0.35 + Math.random() * 0.4,
        color: "#7fd4ff", size: 1.1 + Math.random() * 0.9,
      });
    }
    // expanding ripple ring + inner bright ring
    addParticle({ type: "splash", x: wx, y: wy, life: 0.55, size: 2.6 });
    addParticle({ type: "splash", x: wx, y: wy, life: 0.4, size: 1.6, color: "#d8f4ff" });
    // soft mist puff that rises off the splash
    addParticle({ type: "mist", x: wx, y: wy, life: 0.7, size: 3.4, vx: 0, vy: -0.6, grav: -0.8 });
    addParticle({ type: "mist", x: wx + 0.8, y: wy + 0.3, life: 0.55, size: 2.4, vx: 0.4, vy: -0.8, grav: -0.6 });
    // sparkle glints on the leaves where the water landed
    for (let i = 0; i < 6; i++) {
      addParticle({
        type: "sparkle",
        x: wx + (Math.random() - 0.5) * 3,
        y: wy + (Math.random() - 0.5) * 1.5,
        vx: (Math.random() - 0.5) * 2,
        vy: -0.8 - Math.random() * 1.6,
        life: 0.7, color: "#d8f4ff", size: 1.2 + Math.random() * 1.2,
      });
    }
  }

  function drawBucket(G) {
    const p = R.pointer;
    if (!p.visible) return;
    const ctx = R.ctx;
    const bob = Math.sin(G.time * 2.4) * 3;
    const bx = p.sx, by = p.sy + bob - 8;
    const s = clamp(Math.min(R.w, R.h) * 0.028, 16, 30);
    const wTop = s * 0.82, wBot = s * 0.5, hgt = s * 0.82;

    /* water level in the bucket: drains while pouring, refills after */
    if (R.pour.t > 0) R.pour.level = Math.max(0.32, (R.pour.level || 1) - (1 / R.pour.max) * 0.42 * 0.016);
    else R.pour.level = Math.min(1, (R.pour.level || 1) + 0.09 * 0.016 * 60);

    /* springy pour tilt toward where the water is aimed */
    let pourAng = 0;
    if (R.pour.t > 0) {
      const [tx, ty] = worldToScreen(R.pour.wx, R.pour.wy);
      pourAng = Math.atan2(ty - by, tx - bx);
    }
    const pourAmt = R.pour.t > 0 ? Math.min(1, (R.pour.max - R.pour.t) * 14) : 0;
    const tilt = pourAmt * 1.05 * (Math.cos(pourAng) > 0 ? 1 : -1) * 0.62
      + (p.tiltT > 0 ? Math.sin((1 - p.tiltT / 0.6) * Math.PI) * 0.55 : 0);
    const slosh = clamp(p.vx / 260, -1, 1) * 0.5;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(tilt);
    ctx.scale(1, 1 + Math.abs(tilt) * 0.06);

    // soft ground shadow under the bucket
    ctx.fillStyle = "rgba(6,18,10,0.25)";
    ctx.beginPath(); ctx.ellipse(0, hgt * 0.62, wTop * 0.78, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();

    // handle
    ctx.strokeStyle = "#b8bdc4"; ctx.lineWidth = s * 0.09; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, -s * 0.66, s * 0.56, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = s * 0.025;
    ctx.beginPath(); ctx.arc(0, -s * 0.66, s * 0.56, Math.PI * 1.15, Math.PI * 1.75); ctx.stroke();

    // wooden body with a warm gradient + plank seams
    const grad = ctx.createLinearGradient(-wTop / 2, 0, wTop / 2, 0);
    grad.addColorStop(0, "#7c4e2e"); grad.addColorStop(0.3, "#c98a5b"); grad.addColorStop(0.68, "#bd7a41"); grad.addColorStop(1, "#6e4226");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-wTop / 2, -hgt / 2);
    ctx.lineTo(wTop / 2, -hgt / 2);
    ctx.lineTo(wBot / 2, hgt / 2);
    ctx.lineTo(-wBot / 2, hgt / 2);
    ctx.closePath(); ctx.fill();
    // plank seams
    ctx.strokeStyle = "rgba(60,30,10,0.4)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-wTop * 0.32, -hgt / 2 + 2); ctx.lineTo(-wBot * 0.32, hgt / 2 - 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wTop * 0.34, -hgt / 2 + 2); ctx.lineTo(wBot * 0.36, hgt / 2 - 2); ctx.stroke();
    // wood grain streaks
    ctx.strokeStyle = "rgba(70,36,14,0.28)"; ctx.lineWidth = 0.8;
    for (let i = 0; i < 4; i++) {
      const fy = -hgt * 0.3 + i * hgt * 0.2;
      ctx.beginPath(); ctx.moveTo(-wTop * 0.42, fy); ctx.quadraticCurveTo(0, fy - 2, wTop * 0.42, fy + 1); ctx.stroke();
    }

    // two metal bands with rivets
    for (const bandY of [-hgt * 0.08, hgt * 0.26]) {
      const bw = wTop + (wBot - wTop) * ((bandY + hgt / 2) / hgt) * 2;
      ctx.fillStyle = "#c9cdd4";
      ctx.fillRect(-bw / 2, bandY - s * 0.055, bw, s * 0.11);
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(-bw / 2, bandY - s * 0.055, bw, s * 0.035);
      ctx.fillStyle = "rgba(30,30,35,0.5)";
      ctx.fillRect(-bw / 2, bandY + s * 0.045, bw, s * 0.018);
      ctx.fillStyle = "#6a6e74";
      for (const rx of [-bw * 0.34, 0, bw * 0.34]) {
        ctx.beginPath(); ctx.arc(rx, bandY, s * 0.045, 0, Math.PI * 2); ctx.fill();
      }
    }

    /* water inside: sloshes with cursor velocity, drains while pouring */
    const wl = R.pour.level || 1;
    const wCy = -hgt / 2 + s * (0.1 + (1 - wl) * 0.3);
    const wR = wTop * (0.36 + (1 - wl) * 0.08);
    const wGrad = ctx.createLinearGradient(0, wCy - s * 0.1, 0, wCy + s * 0.12);
    wGrad.addColorStop(0, "#bfeaff"); wGrad.addColorStop(1, "#4a9fd8");
    ctx.fillStyle = wGrad;
    ctx.beginPath();
    ctx.ellipse(slosh * s * 0.12, wCy, wR, s * (0.075 + (1 - wl) * 0.05) + Math.sin(G.time * 3) * s * 0.008, slosh * 0.8, 0, Math.PI * 2);
    ctx.fill();
    // water surface glints + a little wave
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath(); ctx.arc(-wR * 0.25 + slosh * s * 0.1, wCy - s * 0.02, s * 0.04, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(slosh * s * 0.12 + wR * 0.2, wCy, wR * 0.45, s * 0.03, slosh * 0.8, 0, Math.PI * 2); ctx.stroke();

    // rim + rivets
    ctx.strokeStyle = "#57341d"; ctx.lineWidth = s * 0.07;
    ctx.beginPath(); ctx.moveTo(-wTop / 2, -hgt / 2); ctx.lineTo(wTop / 2, -hgt / 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = s * 0.02;
    ctx.beginPath(); ctx.moveTo(-wTop / 2, -hgt / 2 + s * 0.03); ctx.lineTo(wTop / 2 - 1, -hgt / 2 + s * 0.03); ctx.stroke();

    ctx.restore();

    /* ---- pouring stream: a curved arc from the tilted lip to the target ---- */
    if (R.pour.t > 0) {
      const [tx, ty] = worldToScreen(R.pour.wx, R.pour.wy);
      // lip of the bucket (screen space), on the side it tilts toward
      const lipSign = Math.cos(pourAng) > 0 ? 1 : -1;
      const lipX = bx + lipSign * wTop * 0.46 * Math.cos(tilt) - Math.sin(tilt) * hgt * 0.2;
      const lipY = by - hgt * 0.42 - Math.abs(tilt) * hgt * 0.18;
      // curved stream: control point sags below the midpoint
      const mx = (lipX + tx) / 2 + Math.sin(G.time * 9) * 2;
      const my = (lipY + ty) / 2 + Math.abs(tx - lipX) * 0.22 + 6;
      ctx.strokeStyle = "rgba(150,215,255,0.85)";
      ctx.lineWidth = s * 0.16; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(lipX, lipY); ctx.quadraticCurveTo(mx, my, tx, ty); ctx.stroke();
      // brighter core
      ctx.strokeStyle = "rgba(225,245,255,0.9)";
      ctx.lineWidth = s * 0.07;
      ctx.beginPath(); ctx.moveTo(lipX, lipY); ctx.quadraticCurveTo(mx, my, tx, ty); ctx.stroke();
      // droplets sliding down the stream
      for (let i = 0; i < 5; i++) {
        const t = (G.time * 1.4 + i * 0.21) % 1;
        const qx = (1 - t) * (1 - t) * lipX + 2 * (1 - t) * t * mx + t * t * tx;
        const qy = (1 - t) * (1 - t) * lipY + 2 * (1 - t) * t * my + t * t * ty;
        ctx.fillStyle = "rgba(190,230,255,0.95)";
        ctx.beginPath(); ctx.arc(qx, qy, s * (0.05 + t * 0.05), 0, Math.PI * 2); ctx.fill();
      }
      // lingering drips from the lip
      for (let i = 0; i < 3; i++) {
        const t = (G.time * 2.2 + i * 0.37) % 1;
        const dxp = lipX + lipSign * t * 3;
        const dyp = lipY + 2 + t * 9;
        ctx.fillStyle = "rgba(140,205,245,0.8)";
        ctx.beginPath(); ctx.ellipse(dxp, dyp, s * 0.045, s * 0.09, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if ((p.tiltT > 0.1) && R.pour.level < 1) {
      // a couple of last drips right after pouring stops
      ctx.fillStyle = "rgba(140,205,245,0.7)";
      for (let i = 0; i < 2; i++) {
        const t = (G.time * 3 + i * 0.5) % 1;
        ctx.beginPath(); ctx.ellipse(bx + Math.sin(t) * 3, by + hgt * 0.35 + t * 8, s * 0.04, s * 0.08, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawParticles(G) {
    const ctx = R.ctx;
    for (const p of R.particles) {
      const [sx, sy] = worldToScreen(p.x, p.y);
      if (sx < -20 || sx > R.w + 20 || sy < -20 || sy > R.h + 20) continue;
      const t = p.life / p.max;
      ctx.save();
      ctx.globalAlpha = p.alpha != null ? p.alpha * clamp(t * 1.6, 0, 1) : clamp(t * 1.6, 0, 1);
      switch (p.type) {
        case "leaf": {
          ctx.fillStyle = p.color;
          ctx.translate(sx, sy);
          ctx.rotate((p.rot || 0) + p.life * (p.spin || 0));
          ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "drop": {
          // teardrop: rounded head + glossy streak trailing behind
          const d = p.size || 1.4;
          const vx = p.vx || 0, vy = p.vy || 0;
          const ang = Math.atan2(vy, vx);
          ctx.strokeStyle = p.color || "#7fd4ff";
          ctx.lineWidth = d * 0.55; ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - Math.cos(ang) * d * 4, sy - Math.sin(ang) * d * 4);
          ctx.stroke();
          ctx.fillStyle = p.color || "#7fd4ff";
          ctx.beginPath(); ctx.arc(sx, sy, d * 0.62, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.75)";
          ctx.beginPath(); ctx.arc(sx - d * 0.18, sy - d * 0.18, d * 0.2, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "mist": {
          // soft translucent puff that fades and grows
          const pr = 1 - t;
          ctx.fillStyle = p.color || "#d8f2ff";
          ctx.globalAlpha = ctx.globalAlpha * pr * 0.5;
          ctx.beginPath(); ctx.arc(sx, sy, (p.size || 3) * (1 + pr * 1.6), 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = p.alpha != null ? p.alpha * clamp(t * 1.6, 0, 1) : clamp(t * 1.6, 0, 1);
          break;
        }
        case "sparkle": {
          ctx.fillStyle = p.color || "#fff";
          ctx.beginPath(); ctx.arc(sx, sy, p.size * t, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "firefly": {
          const fr = p.size * (0.6 + Math.sin(p.life * 6) * 0.4);
          stampGlow(sx, sy, fr * 9, "rgba(255,240,120,0.5)", 0.7);
          ctx.fillStyle = "#eaff6b"; ctx.shadowColor = "#eaff6b"; ctx.shadowBlur = 8;
          ctx.beginPath(); ctx.arc(sx, sy, fr, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          break;
        }
        case "shooting": {
          stampGlow(sx, sy, (p.size || 1.5) * 10, "rgba(255,255,255,0.5)", 0.8);
          ctx.strokeStyle = "#fff"; ctx.lineWidth = p.size || 1.5;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - (p.vx || 0) * 0.08, sy - (p.vy || 0) * 0.08); ctx.stroke();
          break;
        }
        case "golden": {
          stampGlow(sx, sy, p.size * 8, "rgba(255,209,102,0.6)", 0.8);
          ctx.fillStyle = "#ffd166"; ctx.shadowColor = "#ffd166"; ctx.shadowBlur = 14;
          ctx.translate(sx, sy); ctx.rotate(p.life * 3);
          ctx.beginPath(); ctx.moveTo(0, -p.size); ctx.lineTo(p.size * 0.6, 0); ctx.lineTo(0, p.size); ctx.lineTo(-p.size * 0.6, 0); ctx.closePath(); ctx.fill();
          ctx.shadowBlur = 0;
          break;
        }
        case "confetti": {
          // falling celebration confetti
          ctx.fillStyle = p.color;
          ctx.translate(sx, sy);
          ctx.rotate(p.rot || 0);
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          break;
        }
        case "ring": {
          // expanding celebration ring
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1, (p.size || 3) * t);
          ctx.globalAlpha = t;
          ctx.beginPath();
          ctx.arc(sx, sy, (p.radius || 2) + (1 - t) * (p.grow || 26), 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case "splash": {
          const pr = 1 - p.life / p.max;
          const ringCol = p.color || "rgba(190,235,255,0.85)";
          ctx.strokeStyle = ringCol;
          ctx.lineWidth = 2.4 * (1 - pr) + 0.4;
          ctx.beginPath(); ctx.arc(sx, sy, (2 + pr * 15) * p.size, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.55)";
          ctx.lineWidth = 1 * (1 - pr) + 0.3;
          ctx.beginPath(); ctx.arc(sx, sy, (2 + pr * 9) * p.size, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "rgba(190,235,255,0.30)";
          ctx.beginPath(); ctx.arc(sx, sy, (1 + pr * 6) * p.size, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "snow": {
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          ctx.shadowColor = "#fff"; ctx.shadowBlur = 3;
          ctx.beginPath(); ctx.arc(sx, sy, p.size, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          break;
        }
        case "bug": {
          ctx.fillStyle = "#3f6b28";
          ctx.beginPath(); ctx.arc(sx, sy, p.size, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(0,0,0,0.35)";
          ctx.beginPath(); ctx.arc(sx - p.size * 0.5, sy, p.size * 0.4, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "flame": {
          ctx.fillStyle = p.color || "#ff9a3c";
          ctx.beginPath(); ctx.arc(sx, sy, p.size * t, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "petal": {
          ctx.fillStyle = p.color || "#f6b8d1";
          ctx.translate(sx, sy); ctx.rotate(p.life * 2);
          ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.6, 0, 0, Math.PI * 2); ctx.fill();
          break;
        }
        default: {
          ctx.fillStyle = p.color || "#fff";
          ctx.beginPath(); ctx.arc(sx, sy, p.size, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  /* =========================================================
     SKY
     ========================================================= */
  function dayCurve(t) {
    const rise = 5.6, set = 18.4, half = 1.6;
    if (t < rise - half || t > set + half) return 0;
    if (t < rise + half) return smoothstep(rise - half, rise + half, t);
    if (t < set - half) return 1;
    return 1 - smoothstep(set - half, set + half, t);
  }

  /* Screen-space sun / moon centers (shared by god rays, glow stamps). */
  function sunScreenPos(G) {
    const cy = R.h * 0.16 - G.cam.y * 0.004;
    const half = R.w * 0.5;
    const ang = ((G.timeOfDay - 6) / 12) * Math.PI;
    return [R.w / 2 + Math.cos(ang) * half * 0.9, cy - Math.sin(ang) * R.h * 0.72];
  }
  function moonScreenPos(G) {
    const cy = R.h * 0.16 - G.cam.y * 0.004;
    const half = R.w * 0.5;
    const moonT = (G.timeOfDay + 12) % 24;
    const ang = ((moonT - 6) / 12) * Math.PI;
    return [R.w / 2 + Math.cos(ang) * half * 0.85, cy - Math.sin(ang) * R.h * 0.68];
  }

  function drawSky(G) {
    const ctx = R.ctx;
    const t = G.timeOfDay;
    const day = dayCurve(t);
    const altF = clamp((G.cam.y - 80000) / 60000, 0, 1); // Earth's blue sky persists until ~80km
    const horizonWarm = smoothstep(5.4, 7.0, t) * (1 - smoothstep(7.0, 9.0, t)) + smoothstep(16.4, 18.0, t) * (1 - smoothstep(18.0, 20.0, t));

    // active planet reshapes the sky
    const pl = activePlanet();
    ensureMotes(pl);

    // top (zenith) and bottom (horizon) colors — vivid blue days, deep blue nights
    let top = mix("#0a1635", "#3f8fe0", day);
    top = mix(top, "#0a1230", altF);
    let bottom = mix("#16224d", "#a8dcf5", day);
    bottom = mix(bottom, "#ff9a5c", horizonWarm * 0.55);
    bottom = mix(bottom, "#0a1230", altF * 0.7);
    if (pl) {
      top = mix(top, pl.top, 0.78);
      bottom = mix(bottom, pl.bottom, 0.72);
    }

    const g = ctx.createLinearGradient(0, 0, 0, R.h);
    g.addColorStop(0, top);
    g.addColorStop(0.3, mix(top, mix(top, bottom, 0.3), 0.4));
    g.addColorStop(0.55, mix(top, bottom, 0.52));
    g.addColorStop(0.78, mix(top, bottom, 0.78));
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, R.w, R.h);
    // soft atmospheric haze band just above the horizon
    if (day > 0.05) {
      const hz = ctx.createLinearGradient(0, R.h * 0.42, 0, R.h);
      hz.addColorStop(0, "rgba(255,255,255,0)");
      hz.addColorStop(0.6, `rgba(255,250,235,${0.05 + day * 0.06})`);
      hz.addColorStop(1, `rgba(255,244,220,${0.10 + day * 0.10})`);
      ctx.fillStyle = hz;
      ctx.fillRect(0, 0, R.w, R.h);
    }

    // stars (denser and tinted on foreign worlds)
    const starA = (1 - day) * (0.35 + altF * 0.65) * (pl ? pl.stars : 1);
    if (starA > 0.02) {
      ctx.fillStyle = pl ? pl.star : "#dfe8ff";
      for (const s of R.starField) {
        const sx = s.x * R.w, sy = s.y * R.h;
        const a = starA * (0.5 + 0.5 * Math.sin(G.time * s.sp + s.tw));
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.beginPath(); ctx.arc(sx, sy, s.r, 0, Math.PI * 2); ctx.fill();
        // a few stars twinkle with a soft cross flare
        if (s.r > 1.0) {
          ctx.strokeStyle = pl ? pl.star : "#dfe8ff";
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(sx - s.r * 3.2, sy); ctx.lineTo(sx + s.r * 3.2, sy);
          ctx.moveTo(sx, sy - s.r * 3.2); ctx.lineTo(sx, sy + s.r * 3.2);
          ctx.stroke();
          stampGlow(sx, sy, 14, (pl ? pl.star : "#dfe8ff") + "", 0.5 * a);
        }
      }
      ctx.globalAlpha = 1;
    }

    // sun / moon
    drawSunMoon(G, t, day);

    // distant planet + its drifting motes
    if (pl) {
      drawPlanetDisc(pl);
      const mx = R.w, my = R.h;
      for (const m of R.motes) {
        const tw = 0.22 + 0.35 * (0.5 + 0.5 * Math.sin(G.time * 1.6 + m.ph));
        ctx.globalAlpha = clamp(tw, 0, 1);
        ctx.fillStyle = pl.motes;
        ctx.beginPath(); ctx.arc(m.x * mx, m.y * my, m.r, 0, Math.PI * 2); ctx.fill();
        stampGlow(m.x * mx, m.y * my, m.r * 8, pl.motes, 0.35 * tw);
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawPlanetDisc(pl) {
    const ctx = R.ctx;
    const cy = R.h * 0.16 - (window.G ? window.G.cam.y * 0.004 : 0);
    const px = R.w * 0.8, py = cy + R.h * 0.02;
    const rad = Math.min(R.w, R.h) * 0.075;
    // halo
    const halo = ctx.createRadialGradient(px, py, rad * 0.4, px, py, rad * 3.4);
    halo.addColorStop(0, pl.glow);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(px, py, rad * 3.4, 0, Math.PI * 2); ctx.fill();
    stampGlow(px, py, rad * 3.2, pl.glow, 0.8);
    // body with soft shading
    const body = ctx.createRadialGradient(px - rad * 0.35, py - rad * 0.35, rad * 0.1, px, py, rad);
    body.addColorStop(0, mix(pl.bottom, "#ffffff", 0.4));
    body.addColorStop(0.62, pl.bottom);
    body.addColorStop(1, mix(pl.bottom, "#000000", 0.5));
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
    if (pl.ringed) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-0.32);
      ctx.strokeStyle = "rgba(255,240,205,0.65)";
      ctx.lineWidth = rad * 0.14;
      ctx.beginPath(); ctx.ellipse(0, 0, rad * 1.9, rad * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(245,208,138,0.4)";
      ctx.lineWidth = rad * 0.07;
      ctx.beginPath(); ctx.ellipse(0, 0, rad * 2.25, rad * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawSunMoon(G, t, day) {
    const ctx = R.ctx;
    const cy = R.h * 0.16 - G.cam.y * 0.004;
    const half = R.w * 0.5;
    // sun arc across sky (6..18)
    if (day > 0.01) {
      const ang = ((t - 6) / 12) * Math.PI;
      const sx = R.w / 2 + Math.cos(ang) * half * 0.9;
      const sy = cy - Math.sin(ang) * R.h * 0.72;
      const alpha = day * (1 - R.cloudCover * 0.4);
      if (alpha > 0.02) stampGlow(sx, sy, 150, "rgba(255,214,120,0.55)", alpha);
      ctx.save();
      ctx.globalAlpha = alpha;
      const grd = ctx.createRadialGradient(sx, sy, 4, sx, sy, 90);
      grd.addColorStop(0, "rgba(255,240,180,0.9)");
      grd.addColorStop(0.25, "rgba(255,214,120,0.5)");
      grd.addColorStop(1, "rgba(255,214,120,0)");
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(sx, sy, 90, 0, Math.PI * 2); ctx.fill();
      // hot white core + inner limb
      const core = ctx.createRadialGradient(sx, sy, 2, sx, sy, 30);
      core.addColorStop(0, "#fffdf4");
      core.addColorStop(0.55, "#fff2c0");
      core.addColorStop(1, "rgba(255,226,140,0)");
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(sx, sy, 30, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // moon (0..24 arc mirrored)
    const moonT = (t + 12) % 24;
    const night = 1 - day;
    if (night > 0.02) {
      const ang = ((moonT - 6) / 12) * Math.PI;
      const mx = R.w / 2 + Math.cos(ang) * half * 0.85;
      const my = cy - Math.sin(ang) * R.h * 0.68;
      stampGlow(mx, my, 130, "rgba(220,230,255,0.35)", night * 0.8);
      ctx.save();
      ctx.globalAlpha = night;
      ctx.fillStyle = "#eef2ff";
      ctx.beginPath(); ctx.arc(mx, my, 22, 0, Math.PI * 2); ctx.fill();
      // moon craters
      ctx.fillStyle = "rgba(180,195,230,0.5)";
      ctx.beginPath(); ctx.arc(mx - 7, my - 5, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(mx + 5, my + 6, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(mx + 9, my - 3, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = mix("#05060f", "#3b7fd4", day);
      ctx.beginPath(); ctx.arc(mx - 8, my - 4, 17, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawRainbow(G) {
    const ctx = R.ctx;
    const cx = R.w / 2, baseY = R.h * 0.72;
    const colors = ["#ff6b6b", "#ffb35c", "#ffe066", "#7ee08a", "#6bc7ff", "#b39dff"];
    ctx.save();
    ctx.globalAlpha = 0.35;
    colors.forEach((c, i) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, baseY, R.h * 0.5 - i * 9, Math.PI, 0);
      ctx.stroke();
    });
    ctx.restore();
  }

  /* =========================================================
     GROUND
     ========================================================= */
  function drawGround(G) {
    const ctx = R.ctx;
    const [gx, gy] = worldToScreen(0, 0);
    if (gy < -R.h * 0.3 || gy > R.h * 1.4) return;
    // alien worlds get their own terrain palette (dirt / grass / water)
    const pl = activePlanet();
    const grd = pl && pl.ground ? pl.ground : null;
    const dirtA = grd ? grd.dirt[0] : "#6b4a2b";
    const dirtB = grd ? grd.dirt[1] : "#3d2815";
    const grassA = grd ? grd.grass[0] : "#3f7a2f";
    const grassB = grd ? grd.grass[1] : "#5caf4a";
    // dirt with vertical gradient
    const g = ctx.createLinearGradient(0, gy, 0, R.h);
    g.addColorStop(0, dirtA);
    g.addColorStop(0.15, grd ? grd.dirt[0] : "#5a3d24");
    g.addColorStop(1, dirtB);
    ctx.fillStyle = g;
    ctx.fillRect(0, gy, R.w, R.h - gy);
    // dirt speckles
    ctx.fillStyle = "rgba(0,0,0,0.10)";
    for (let i = 0; i < 70; i++) {
      const sx = ((i * 97.3) % R.w) + Math.sin(i) * 8;
      const sy = gy + 8 + (i % 9) * 5;
      ctx.beginPath(); ctx.arc(sx, sy, 1 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
    // pebbles
    ctx.fillStyle = "rgba(200,190,170,0.55)";
    for (let i = 0; i < 14; i++) {
      const sx = (i * 61.7) % R.w;
      const sy = gy + 6 + (i % 6) * 7;
      ctx.beginPath(); ctx.ellipse(sx, sy, 2.5 + (i % 3), 1.6, 0, 0, Math.PI * 2); ctx.fill();
    }
    // layered grass: dark base band then two passes of curved blades
    ctx.fillStyle = grassA;
    ctx.fillRect(0, gy - 4, R.w, 6);
    const blade = (bx, hgt, lean, w, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, gy - 2);
      ctx.quadraticCurveTo(bx + lean * 0.3, gy - 2 - hgt * 0.6, bx + lean, gy - 2 - hgt);
      ctx.stroke();
    };
    // back blades (darker, taller)
    for (let i = 0; i < R.w; i += 4) {
      const sway = Math.sin(i * 0.23 + G.time * 1.2) * 2.2;
      blade(i, 4 + Math.abs(Math.sin(i * 0.17 + G.time * 0.9)) * 7, sway + Math.sin(i) * 1.5, 1.8, mix(grassA, grassB, 0.55));
    }
    // front blades (brighter, with gradient-ish tips)
    for (let i = 2; i < R.w; i += 6) {
      const sway = Math.sin(i * 0.31 + G.time * 1.5) * 3;
      const hgt = 5 + Math.abs(Math.cos(i * 0.13 + G.time * 0.7)) * 8;
      blade(i, hgt, sway + Math.cos(i * 1.3) * 2, 2.0, mix(grassB, "#ffffff", 0.16));
      // lighter tip accent
      blade(i, hgt, sway + Math.cos(i * 1.3) * 2, 0.8, mix(grassB, "#d8f5c0", 0.5));
    }
    // a few thick tufts of grass for texture
    ctx.fillStyle = grd ? mix(grassB, "#ffffff", 0.22) : "#6fbf55";
    for (let i = 3; i < R.w; i += 53) {
      const bx = i + Math.sin(i * 7.3) * 4;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(bx, gy - 2);
        ctx.quadraticCurveTo(bx + k * 2, gy - 8 - Math.sin(i + k) * 3, bx + k * 3.5, gy - 11 - Math.sin(i + k * 2) * 3);
        ctx.lineTo(bx, gy - 2);
        ctx.fill();
      }
    }
    // meadow flowers with stems (petals + center + stem)
    for (let i = 0; i < 22; i++) {
      const fx = ((i * 137.5) % R.w) + Math.sin(i * 3) * 14;
      const fy = gy + 6 + (i % 4) * 7;
      const fr = 2.2 + (i % 3);
      const stem = 3 + (i % 4) * 1.5;
      ctx.strokeStyle = "#4a8a34"; ctx.lineWidth = 0.9; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(fx, gy + 1); ctx.quadraticCurveTo(fx + 1, gy - stem * 0.6, fx + Math.sin(i * 2) * 2, gy - stem); ctx.stroke();
      ctx.fillStyle = i % 3 === 0 ? "#ffd9e6" : i % 3 === 1 ? "#fff2b0" : "#e0b4ff";
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + i;
        ctx.beginPath(); ctx.arc(fx + Math.cos(a) * fr, fy - stem + Math.sin(a) * fr, fr * 0.72, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#ff9d4d";
      ctx.beginPath(); ctx.arc(fx, fy - stem, fr * 0.55, 0, Math.PI * 2); ctx.fill();
    }
    // scattered rocks with a shaded facet
    for (let i = 0; i < 9; i++) {
      const rx = (i * 173.1) % R.w;
      const ry = gy + 10 + (i % 5) * 5;
      const rr = 2 + (i % 3) * 1.1;
      ctx.fillStyle = i % 2 ? "#9a8c7a" : "#7d705f";
      ctx.beginPath(); ctx.ellipse(rx, ry, rr, rr * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath(); ctx.ellipse(rx - rr * 0.3, ry - rr * 0.2, rr * 0.42, rr * 0.22, -0.4, 0, Math.PI * 2); ctx.fill();
    }
    // meadow pond (fish swim here — they never leave the water)
    drawPond(G, gy, grd ? grd.water : null);
  }

  function drawPond(G, gy, waterCols) {
    const ctx = R.ctx;
    const pond = G.pond;
    const [px, py] = worldToScreen(pond.x, pond.y);
    const rx = pond.rx * G.cam.zoom, ry = pond.ry * G.cam.zoom;
    // dirt bank
    ctx.fillStyle = waterCols ? mix(waterCols[0], "#2a2010", 0.5) : "#4a3120";
    ctx.beginPath(); ctx.ellipse(px, py + 3, rx + 3, ry + 2, 0, 0, Math.PI * 2); ctx.fill();
    // water gradient
    const wg = ctx.createLinearGradient(0, py - ry, 0, py + ry);
    wg.addColorStop(0, waterCols ? waterCols[0] : "#5fb3dd");
    wg.addColorStop(0.5, waterCols ? mix(waterCols[0], waterCols[1], 0.55) : "#2e6f9e");
    wg.addColorStop(1, waterCols ? waterCols[1] : "#1e4a6e");
    ctx.fillStyle = wg;
    ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    // moving ripples
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const t = G.time * 0.6 + i * 1.3;
      const offX = Math.sin(t) * rx * 0.3;
      const offY = Math.abs(Math.cos(t)) * ry * 0.4;
      ctx.beginPath(); ctx.ellipse(px + offX, py, offY + 1.5, offY, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // reeds
    ctx.strokeStyle = "#4f7a35"; ctx.lineWidth = 1.4; ctx.lineCap = "round";
    for (let i = 0; i < 5; i++) {
      const rx2 = (i / 4 - 0.5) * rx * 1.7;
      ctx.beginPath();
      ctx.moveTo(px + rx2, py + ry * 0.4);
      ctx.quadraticCurveTo(px + rx2 + Math.sin(i * 2) * 3, py - ry * 0.3, px + rx2 + Math.sin(i * 2.5) * 3, py - ry * 1.1);
      ctx.stroke();
    }
  }

  function drawRoots(G) {
    const ctx = R.ctx;
    const zoom = G.cam.zoom;
    if (!G.tree) return;
    // soft shadow cast by the whole tree — an organic, irregular canopy blotch
    // (never a perfect circle) with dappled light holes where the sun pierces through
    const [sx, sy] = worldToScreen(0, -0.5);
    const shW = Math.max(6, G.tree.W * 0.9) * zoom;
    const seed = (G.state && G.state.seed) || 7;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const rj = shW * (0.74 + 0.26 * (0.5 + 0.5 * Math.sin(seed * 3.1 + a * 5 + Math.sin(a * 2.7 + seed) * 1.9)));
      const px = sx + Math.cos(a) * rj;
      const py = sy + Math.sin(a) * rj * 0.34;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const sh = ctx.createRadialGradient(sx, sy, shW * 0.1, sx, sy, shW * 1.05);
    sh.addColorStop(0, "rgba(8,18,7,0.42)");
    sh.addColorStop(0.68, "rgba(8,18,7,0.22)");
    sh.addColorStop(1, "rgba(8,18,7,0)");
    ctx.fillStyle = sh;
    ctx.fill();
    // dappled sunlight poking through the canopy
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + seed * 0.7;
      const rr = shW * 0.55 * (0.5 + 0.5 * Math.sin(i * 2.7 + seed));
      const px = sx + Math.cos(a) * rr;
      const py = sy + Math.sin(a) * rr * 0.34;
      ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.arc(px, py, shW * (0.08 + (i % 3) * 0.035), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.restore();
    // mound of earth at the base (two overlapping organic lumps)
    const [bx, by] = worldToScreen(0, -0.6);
    const mg = ctx.createLinearGradient(0, by, 0, by + 1.4 * zoom);
    mg.addColorStop(0, "#5a3d24"); mg.addColorStop(1, "#3d2815");
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.ellipse(bx, by, 4.4 * zoom, 1.15 * zoom, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(bx + 1.6 * zoom, by + 0.5 * zoom, 2.6 * zoom, 0.8 * zoom, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(bx + Math.cos(a) * (3.4 * zoom), by + Math.sin(a) * (0.7 * zoom), 1.2 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
    // buttress roots, curved with taper and bark shading
    for (const r of G.tree.roots) {
      const [x1, y1] = worldToScreen(r.x1, r.y1);
      const [cx, cy] = worldToScreen(r.cx, r.cy);
      const [x2, y2] = worldToScreen(r.x2, r.y2);
      limbPath(x1, y1, cx, cy, x2, y2, Math.max(0.6, r.t1 * zoom), Math.max(0.3, r.t2 * zoom), G.species.trunk.c1);
      const [hx, hy] = worldToScreen(r.x1 * 0.4, -0.25);
      limbPath(x1, y1, cx, cy, hx, hy, Math.max(0.4, r.t1 * zoom * 0.5), Math.max(0.2, r.t2 * zoom), mix(G.species.trunk.c1, "#2c1a0c", 0.35));
    }
  }

  /* =========================================================
     TREE DRAW
     ========================================================= */
  /* Tapered curved limb: quadratic bezier body offset by half-width normals.
     x1,y1 = base · cx,cy = control · x2,y2 = tip · t1,t2 = half-widths. */
  function limbPath(x1, y1, cx, cy, x2, y2, t1, t2, fill) {
    const ctx = R.ctx;
    if (cx == null) { cx = (x1 + x2) / 2; cy = (y1 + y2) / 2; }
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const d1x = cx - x1, d1y = cy - y1;
    const l1 = Math.hypot(d1x, d1y) || 1;
    const n1x = -d1y / l1, n1y = d1x / l1;
    const d2x = x2 - cx, d2y = y2 - cy;
    const l2 = Math.hypot(d2x, d2y) || 1;
    const n2x = -d2y / l2, n2y = d2x / l2;
    const tavg = (t1 + t2) / 2;
    ctx.beginPath();
    ctx.moveTo(x1 + n1x * t1, y1 + n1y * t1);
    ctx.quadraticCurveTo(cx + nx * tavg, cy + ny * tavg, x2 + n2x * t2, y2 + n2y * t2);
    ctx.quadraticCurveTo(cx - nx * tavg, cy - ny * tavg, x2 - n2x * t2, y2 - n2y * t2);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /* One leaf: teardrop broadleaf, needle fan, willow strand, crystal facet or
     glowing mega-blob — with a gradient, midrib and light/shade. */
  function drawLeafShape(sx, sy, r, color, light, rot, sp) {
    const ctx = R.ctx;
    if (sp.leaf.shape === "needle") {
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(rot);
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.4, r * 0.15); ctx.lineCap = "round";
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath(); ctx.moveTo(-r * 0.3, 0);
        ctx.quadraticCurveTo(r * 0.2, -r * (0.75 + Math.abs(k) * 0.25) * (k === 0 ? 1.12 : 1), r * 0.75, k * r * 0.42);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (sp.leaf.shape === "drape") {
      const dy = r * 2.7;
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.5, r * 0.1); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + Math.sin(rot * 3) * r * 0.5, sy + dy * 0.5, sx + Math.sin(rot * 4) * r * 0.6, sy + dy);
      ctx.stroke();
      ctx.fillStyle = mix(color, "#eaffd0", 0.2);
      ctx.beginPath(); ctx.ellipse(sx + Math.sin(rot * 4) * r * 0.6, sy + dy, r * 0.45, r * 0.22, rot, 0, Math.PI * 2); ctx.fill();
      return;
    }
    if (sp.leaf.shape === "crystal") {
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(rot);
      ctx.fillStyle = color;
      ctx.shadowColor = color; ctx.shadowBlur = 5 * r;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.62, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.62, 0); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = Math.max(0.3, r * 0.07);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.6); ctx.lineTo(0, r * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.3); ctx.lineTo(r * 0.45, r * 0.3); ctx.stroke();
      ctx.restore();
      return;
    }
    if (sp.leaf.shape === "mega") {
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(rot);
      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 10 * r;
      ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }
    // broadleaf teardrop with a lit crescent, midrib and specular shine
    const sh = clamp(light, 0.2, 1.4);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    ctx.fillStyle = mix(color, "#0e2612", 0.45 / sh);
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, 0);
    ctx.quadraticCurveTo(r * 0.12, -r * 0.58, r, 0);
    ctx.quadraticCurveTo(r * 0.12, r * 0.58, -r * 0.92, 0);
    ctx.fill();
    ctx.fillStyle = mix(color, "#eaffd0", 0.3 * sh);
    ctx.beginPath();
    ctx.moveTo(r * 0.12, 0);
    ctx.quadraticCurveTo(r * 0.55, -r * 0.32, r * 0.92, -r * 0.04);
    ctx.quadraticCurveTo(r * 0.55, r * 0.22, r * 0.12, 0);
    ctx.fill();
    // midrib vein — only worth it when the leaf is big on screen
    if (r > 2.4) {
      ctx.strokeStyle = "rgba(255,255,255,0.30)";
      ctx.lineWidth = Math.max(0.35, r * 0.05);
      ctx.beginPath(); ctx.moveTo(-r * 0.7, 0); ctx.quadraticCurveTo(0, r * 0.02, r * 0.8, 0); ctx.stroke();
      // specular glint on the lit flank
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.beginPath(); ctx.arc(r * 0.45, -r * 0.28, r * 0.12, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* Bark: dark edge shading, wandering ridge lines, sunlit highlight. */
  function drawBark(G, t) {
    const ctx = R.ctx;
    const pts = t.trunkPts;
    if (!pts || pts.length < 2) return;
    const zoom = G.cam.zoom;
    const sp = pts.map((p) => worldToScreen(p.x, p.y));
    const ws = pts.map((p) => Math.max(0.4, p.w * zoom));
    // wandering ridge lines following the spine (soft, low contrast)
    for (let r = 0; r < 6; r++) {
      const frac = (r - 2.5) / 3.4;
      ctx.strokeStyle = r % 2 === 0 ? "rgba(20,9,3,0.16)" : "rgba(150,110,70,0.20)";
      ctx.lineWidth = Math.max(0.4, ws[0] * (0.05 + 0.05 * Math.abs(frac)));
      ctx.beginPath();
      for (let i = 0; i < sp.length; i++) {
        const prev = sp[Math.max(0, i - 1)], next = sp[Math.min(sp.length - 1, i + 1)];
        const dx = next[0] - prev[0], dy = next[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        const jit = Math.sin(i * 1.7 + r * 2.3 + G.time * 0.25) * ws[i] * 0.14;
        const ox = sp[i][0] + nx * (frac * ws[i] * 0.8 + jit);
        const oy = sp[i][1] + ny * (frac * ws[i] * 0.8 + jit);
        if (i === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
      }
      ctx.stroke();
    }
    // warm sunlit highlight along the lit flank
    ctx.strokeStyle = "rgba(255,238,190,0.12)";
    ctx.lineWidth = Math.max(0.6, ws[0] * 0.11);
    ctx.beginPath();
    for (let i = 0; i < sp.length; i++) {
      const prev = sp[Math.max(0, i - 1)], next = sp[Math.min(sp.length - 1, i + 1)];
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const ox = sp[i][0] - nx * ws[i] * 0.5, oy = sp[i][1] - ny * ws[i] * 0.5;
      if (i === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
    }
    ctx.stroke();
    // horizontal bark fissures — short dark ticks across the trunk
    const tickN = Math.min(14, Math.max(3, Math.floor(ws[0] * 0.7)));
    ctx.strokeStyle = "rgba(15,7,2,0.30)";
    ctx.lineWidth = Math.max(0.4, ws[0] * 0.05);
    for (let i = 0; i < tickN; i++) {
      const ti = Math.floor((i / tickN) * (sp.length - 1));
      const prev = sp[Math.max(0, ti - 1)], next = sp[Math.min(sp.length - 1, ti + 1)];
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const off = (i % 3) - 1;
      const ax = sp[ti][0] + nx * ws[ti] * 0.55 * off, ay = sp[ti][1] + ny * ws[ti] * 0.55 * off;
      ctx.beginPath();
      ctx.moveTo(ax - nx * ws[ti] * 0.14, ay - ny * ws[ti] * 0.14);
      ctx.lineTo(ax + nx * ws[ti] * 0.14, ay + ny * ws[ti] * 0.14);
      ctx.stroke();
    }
  }

  /* Organic irregular blob path — wobbled radius, never a perfect circle. */
  function blobPath(cx, cy, r, seed) {
    const ctx = R.ctx;
    ctx.beginPath();
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const wob = 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(seed * 7.3 + a * 4.7 + Math.sin(a * 2.3 + seed) * 1.8));
      const px = cx + Math.cos(a) * r * wob;
      const py = cy + Math.sin(a) * r * wob * 0.94;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /* Light direction (screen space, normalized) from the sun at day or the
     moon at night — used to shade canopy clusters so the lit side glows. */
  function lightDir(G) {
    const day = dayCurve(G.timeOfDay);
    const [lx, ly] = day > 0.05 ? sunScreenPos(G) : moonScreenPos(G);
    const [tx, ty] = worldToScreen(0, (G.state && G.state.height || 5) * 0.55);
    const dx = lx - tx, dy = ly - ty;
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  }

  /* One volumetric leaf cluster: a soft radial puff lit from the light side,
     with inner leaf-speckles for texture. Back clusters are pushed darker. */
  function drawCluster(c, G, ldx, ldy, back) {
    const ctx = R.ctx;
    const swayX = Math.sin(G.time * 1.5 + c.y * 0.008) * G.windSway * 2.2;
    const [sx, sy] = worldToScreen(c.x + swayX, c.y);
    const r = c.r * G.cam.zoom;
    if (r < 1.2) return;
    const litAmt = back ? 0.18 : 0.55;
    const lit = mix(c.c, "#fff3c4", litAmt * (0.6 + 0.4 * Math.sin(G.time * 2 + c.seed)));
    const dark = mix(c.c, back ? "#04120a" : "#0c2410", back ? 0.62 : 0.42);
    // gradient center pulled toward the light for a sun-facing glow
    const ox = sx + ldx * r * 0.34, oy = sy + ldy * r * 0.34;
    const grd = ctx.createRadialGradient(ox, oy, r * 0.08, sx, sy, r);
    grd.addColorStop(0, lit);
    grd.addColorStop(0.55, mix(c.c, "#0a1c0d", back ? 0.34 : 0.18));
    grd.addColorStop(1, dark);
    ctx.globalAlpha = back ? 0.72 : 0.9;
    ctx.fillStyle = grd;
    blobPath(sx, sy, r, c.seed);
    ctx.fill();
    // inner leaf speckles — darker voids + lit flecks so it's foliage, not a ball
    const speckN = G.cam.zoom > 2.2 ? (r > 10 ? 5 : 2) : (r > 10 ? 3 : 1);
    for (let k = 0; k < speckN; k++) {
      const a = c.seed * 9.7 + k * 2.4;
      const pr = (0.25 + ((c.seed * 13.3 + k * 7.1) % 1) * 0.6) * r;
      const px = sx + Math.cos(a) * pr, py = sy + Math.sin(a) * pr;
      ctx.fillStyle = k % 2 ? mix(c.c, "#0a1a0b", 0.7) : mix(c.c, "#fff0b8", 0.5);
      ctx.beginPath(); ctx.arc(px, py, Math.max(0.8, r * (0.10 + ((c.seed + k * 3.3) % 1) * 0.12)), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* Rim tufts: small leaf fans that break the canopy silhouette. */
  function drawTuft(u, G, ldx, ldy) {
    const ctx = R.ctx;
    const [sx, sy] = worldToScreen(u.x, u.y);
    const r = u.r * G.cam.zoom;
    if (r < 0.8) return;
    const lit = mix(u.c, "#fff3c4", 0.4);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(u.ang + Math.sin(G.time * 2 + u.x) * 0.15);
    ctx.fillStyle = lit;
    for (let k = -1; k <= 1; k++) {
      ctx.save();
      ctx.rotate(k * 0.55);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.7, -r * 0.5, r * 1.25, -r * 0.15);
      ctx.quadraticCurveTo(r * 0.7, r * 0.3, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = mix(u.c, "#12300f", 0.5);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(r * 0.55, r * 0.35, r * 1.0, r * 0.1);
    ctx.quadraticCurveTo(r * 0.55, -r * 0.2, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  function drawTree(G) {
    const ctx = R.ctx;
    const H = Math.max(G.state.height, 0.4);
    const t = G.tree;
    if (!t) return;
    const sp = t.effSp || G.species;
    const sway = G.windSway;
    const wind = G.windStrength || 0;
    const zoom = G.cam.zoom;
    ctx.lineCap = "round";
    const [ldx, ldy] = lightDir(G);

    /* ---- 0 · radiant halo behind the whole canopy (soft light) ---- */
    {
      const hx = 0, hy = H * 0.5;
      const [bx, by] = worldToScreen(hx, hy);
      const br = Math.max(t.W || 0, H * 0.22) * zoom * 1.25;
      const halo = ctx.createRadialGradient(bx, by, br * 0.1, bx, by, br);
      const leafC = (t.canopy[0] && t.canopy[0].c) || sp.leaf.colors[0] || "#57b04b";
      const [hr, hg, hb] = parseColor(leafC);
      halo.addColorStop(0, `rgba(${Math.min(255, hr + 70)},${Math.min(255, hg + 70)},${Math.min(255, hb + 70)},0.16)`);
      halo.addColorStop(0.55, `rgba(${hr},${hg},${hb},0.08)`);
      halo.addColorStop(1, `rgba(${hr},${hg},${hb},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    /* ---- 1 · deep shadow canopy mass (behind everything) ---- */
    for (const c of t.canopy) {
      const swayX = Math.sin(G.time * 1.5 + c.y * 0.008) * sway * 2.2;
      const [sx, sy] = worldToScreen(c.x + swayX, c.y);
      const r = c.r * zoom;
      if (r < 1) continue;
      const grd = ctx.createRadialGradient(sx, sy, r * 0.15, sx, sy, r);
      grd.addColorStop(0, mix(c.c, "#0e2711", 0.42));
      grd.addColorStop(1, mix(c.c, "#091f0c", 0.75));
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = grd;
      blobPath(sx, sy, r, c.y * 0.013 + c.x);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    /* ---- 1b · volumetric canopy clusters, back layer (dark, deep) ---- */
    for (const c of t.clustersBack || []) drawCluster(c, G, ldx, ldy, true);

    /* ---- 2 · branches (deepest first) with taper + subtle bark ---- */
    const branchLimbs = t.limbs.filter((l) => !l.trunk);
    for (const l of branchLimbs) {
      const swy = Math.sin(G.time * 2 + l.y1 * 0.008) * sway * 5 * clamp(l.y1 / H, 0, 1);
      const [x1, y1] = worldToScreen(l.x1, l.y1);
      const [cx, cy] = worldToScreen(l.cx, l.cy);
      const [x2, y2] = worldToScreen(l.x2, l.y2 + swy);
      const c = mix(sp.trunk.c1, sp.trunk.c2, clamp(l.depth / 5, 0, 1));
      limbPath(x1, y1, cx, cy, x2, y2, Math.max(0.3, l.t1 * zoom), Math.max(0.15, l.t2 * zoom), c);
      if (l.depth <= 1 && l.t1 * zoom > 2.5) {
        ctx.strokeStyle = "rgba(28,14,5,0.22)";
        ctx.lineWidth = Math.max(0.5, l.t1 * zoom * 0.07);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = "rgba(255,236,190,0.12)";
        ctx.lineWidth = Math.max(0.4, l.t1 * zoom * 0.05);
        ctx.beginPath(); ctx.moveTo(x1 - l.t1 * zoom * 0.2, y1); ctx.lineTo(x2 - l.t2 * zoom * 0.2, y2); ctx.stroke();
      }
    }

    /* ---- 3 · trunk: one smooth tapered silhouette + real bark ---- */
    const pts = t.trunkPts;
    if (pts && pts.length > 1) {
      const scr = pts.map((p) => {
        const [x, y] = worldToScreen(p.x, p.y);
        return [x, y, Math.max(0.5, p.w * zoom)];
      });
      const norm = (i) => {
        const prev = scr[Math.max(0, i - 1)], next = scr[Math.min(scr.length - 1, i + 1)];
        const dx = next[0] - prev[0], dy = next[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        return [-dy / len, dx / len];
      };
      // base fill with horizontal bark shading + vertical light falloff
      ctx.beginPath();
      for (let i = 0; i < scr.length; i++) {
        const [nx, ny] = norm(i);
        const px = scr[i][0] - nx * scr[i][2], py = scr[i][1] - ny * scr[i][2];
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = scr.length - 1; i >= 0; i--) {
        const [nx, ny] = norm(i);
        ctx.lineTo(scr[i][0] + nx * scr[i][2], scr[i][1] + ny * scr[i][2]);
      }
      ctx.closePath();
      const bg = ctx.createLinearGradient(scr[0][0] - scr[0][2], 0, scr[0][0] + scr[0][2], 0);
      bg.addColorStop(0, mix(sp.trunk.c2, "#170b03", 0.5));
      bg.addColorStop(0.45, sp.trunk.c1);
      bg.addColorStop(1, mix(sp.trunk.c2, "#170b03", 0.5));
      ctx.fillStyle = bg;
      ctx.fill();
      const vg = ctx.createLinearGradient(0, scr[0][1], 0, scr[scr.length - 1][1]);
      vg.addColorStop(0, "rgba(15,7,2,0.30)");
      vg.addColorStop(1, "rgba(255,240,210,0.05)");
      ctx.fillStyle = vg;
      ctx.fill();
    }
    drawBark(G, t);

    /* ---- 4 · twigs ---- */
    for (const tw of t.twigs) {
      const [x1, y1] = worldToScreen(tw.x, tw.y);
      const [x2, y2] = worldToScreen(tw.x + Math.cos(tw.ang) * tw.len, tw.y + Math.sin(tw.ang) * tw.len);
      ctx.strokeStyle = mix(sp.trunk.c1, sp.trunk.c2, 0.65);
      ctx.lineWidth = Math.max(0.3, tw.th * zoom);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    /* ---- 5b · front leaf clusters (sun-lit volume under the leaves) ---- */
    for (const c of t.clustersFront || []) drawCluster(c, G, ldx, ldy, false);

    /* ---- 5 · leaves, back to front with individual shapes ---- */
    const leaves = t.tips.slice().sort((a, b) => a.y - b.y);
    for (const lf of leaves) {
      const swayX = Math.sin(G.time * 2.4 + lf.x * 1.6 + lf.y * 0.01) * sway * 2.6;
      const [sx, sy] = worldToScreen(lf.x + swayX, lf.y);
      const r = lf.r * zoom;
      if (r < 0.5) continue;
      drawLeafShape(sx, sy, r, lf.color, lf.light, lf.rot + Math.sin(G.time * 1.1 + lf.x) * 0.22, sp);
    }

    /* rim tufts break the silhouette on top (skipped when tiny on screen) */
    if (zoom > 0.9) for (const u of t.tufts || []) drawTuft(u, G, ldx, ldy);

    /* ---- 6 · bright front canopy wash (sunlit depth) ---- */
    for (const c of t.canopyFront) {
      const swayX = Math.sin(G.time * 1.8 + c.y * 0.009) * sway * 2;
      const [sx, sy] = worldToScreen(c.x + swayX, c.y);
      const r = c.r * zoom;
      if (r < 1) continue;
      const grd = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r);
      grd.addColorStop(0, mix(c.c, "#eaffd0", 0.3));
      grd.addColorStop(1, mix(c.c, "#eaffd0", 0.12));
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = grd;
      blobPath(sx, sy, r, c.y * 0.017 + c.x + 5);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    /* ---- 7 · flowers & fruit ---- */
    for (const f of t.flowers) {
      const [sx, sy] = worldToScreen(f.x, f.y);
      const r = Math.max(1.2, H * 0.004 * zoom);
      ctx.fillStyle = f.color;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(sx + Math.cos(a) * r, sy + Math.sin(a) * r, r * 0.72, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#fff2b0";
      ctx.beginPath(); ctx.arc(sx, sy, r * 0.58, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.beginPath(); ctx.arc(sx - r * 0.35, sy - r * 0.35, r * 0.22, 0, Math.PI * 2); ctx.fill();
    }
    for (const f of t.fruit) {
      const [sx, sy] = worldToScreen(f.x, f.y);
      const r = Math.max(1.4, f.r * zoom);
      // stem
      ctx.strokeStyle = "#5a3d24"; ctx.lineWidth = Math.max(0.5, r * 0.14);
      ctx.beginPath(); ctx.moveTo(sx, sy - r * 0.9); ctx.lineTo(sx + r * 0.25, sy - r * 1.35); ctx.stroke();
      // body with vertical shading (+ glow for alien / world-tree fruit)
      if (f.glow) {
        ctx.shadowColor = f.color; ctx.shadowBlur = r * 3;
        stampGlow(sx, sy, r * 4, f.color, 0.7);
      }
      const grad = ctx.createLinearGradient(sx - r, sy, sx + r, sy);
      grad.addColorStop(0, mix(f.color, "#1c0f06", 0.45));
      grad.addColorStop(0.5, f.color);
      grad.addColorStop(1, mix(f.color, "#ffefd0", 0.4));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath(); ctx.arc(sx - r * 0.32, sy - r * 0.34, r * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(20,10,2,0.25)";
      ctx.beginPath(); ctx.ellipse(sx + r * 0.35, sy + r * 0.55, r * 0.5, r * 0.22, 0.4, 0, Math.PI * 2); ctx.fill();
    }

    /* ---- 8 · trunk dressing: knots, moss, lichen ---- */
    for (const k of t.knots) {
      const [sx, sy] = worldToScreen(k.x, k.y);
      const r = Math.max(1.1, k.r * Math.max(0.5, k.w * zoom));
      ctx.fillStyle = "rgba(26,13,4,0.35)";
      ctx.beginPath(); ctx.ellipse(sx, sy, r, r * 0.82, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(16,8,2,0.55)"; ctx.lineWidth = Math.max(0.5, r * 0.14);
      ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.78, r * 0.64, 0.3, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(120,84,52,0.5)"; ctx.lineWidth = Math.max(0.4, r * 0.1);
      ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.15, r * 0.95, 0.3, 0, Math.PI * 2); ctx.stroke();
      if (k.hole) {
        ctx.fillStyle = "#0d0701";
        ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.42, r * 0.34, 0.3, 0, Math.PI * 2); ctx.fill();
      }
    }
    for (const m of t.moss || []) {
      const [sx, sy] = worldToScreen(m.x, m.y);
      const r = Math.max(1.3, m.r * Math.max(0.5, m.w * zoom) * 0.85);
      ctx.fillStyle = "rgba(58,104,40,0.9)";
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(120,180,88,0.9)";
      ctx.beginPath(); ctx.arc(sx + r * 0.5, sy - r * 0.35, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(36,74,26,0.75)";
      ctx.beginPath(); ctx.arc(sx - r * 0.42, sy + r * 0.3, r * 0.4, 0, Math.PI * 2); ctx.fill();
    }
    for (const lc of t.lichen || []) {
      const [sx, sy] = worldToScreen(lc.x, lc.y);
      const r = Math.max(0.8, lc.r * Math.max(0.4, lc.w * zoom) * 0.9);
      ctx.fillStyle = "rgba(196,214,150,0.6)";
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(226,236,190,0.55)";
      ctx.beginPath(); ctx.arc(sx + r * 0.4, sy - r * 0.3, r * 0.5, 0, Math.PI * 2); ctx.fill();
    }

    /* ---- 9 · hanging vines (in front) ---- */
    for (const v of t.vines || []) {
      const [sx, sy] = worldToScreen(v.x, v.y);
      const len = v.len * zoom;
      const sw2 = Math.sin(G.time * 1.5 + v.ph) * (0.4 + wind * 2.2) * 3 + Math.sin(G.time * 2.3 + v.ph * 2) * 1.2;
      ctx.strokeStyle = "#4f7a35";
      ctx.lineWidth = Math.max(0.5, v.th * zoom);
      ctx.beginPath(); ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + sw2 * 0.5, sy + len * 0.55, sx + sw2 * 1.4, sy + len);
      ctx.stroke();
      ctx.fillStyle = "#6fae4a";
      ctx.beginPath(); ctx.ellipse(sx + sw2 * 1.4, sy + len, Math.max(0.5, v.th * zoom * 2.6), Math.max(0.3, v.th * zoom * 1.4), 0.4, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawDecorations(G) {
    const ctx = R.ctx;
    const placed = G.state.decorationsPlaced || [];
    const byId = {};
    for (const id of placed) byId[id] = (byId[id] || 0) + 1;
    const t = G.tree;
    if (!t) return;
    let idx = 0;
    for (const id of Object.keys(byId)) {
      const deco = window.CONFIG.DECORATIONS.find((d) => d.id === id);
      if (!deco) continue;
      const count = byId[id];
      for (let n = 0; n < count; n++) {
        const anchor = t.anchors[(idx++) % t.anchors.length];
        const [sx, sy] = worldToScreen(anchor.x, anchor.y);
        const s = G.cam.zoom;
        switch (deco.kind) {
          case "ball": {
            ctx.fillStyle = deco.color;
            ctx.beginPath(); ctx.arc(sx, sy + 6 * s, 3.4 * s, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,0.5)";
            ctx.beginPath(); ctx.arc(sx - 1 * s, sy + 5 * s, 1 * s, 0, Math.PI * 2); ctx.fill();
            break;
          }
          case "lights": {
            ctx.fillStyle = deco.color; ctx.shadowColor = deco.color; ctx.shadowBlur = 6 * s;
            const glow = 0.6 + Math.sin(G.time * 3 + idx) * 0.4;
            ctx.globalAlpha = glow;
            for (let k = 0; k < 3; k++) {
              ctx.beginPath(); ctx.arc(sx + (k - 1) * 5 * s, sy + Math.sin(G.time * 2 + k) * 2 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
            }
            ctx.shadowBlur = 0; ctx.globalAlpha = 1;
            break;
          }
          case "lantern": {
            ctx.fillStyle = deco.color; ctx.shadowColor = deco.color; ctx.shadowBlur = 8 * s;
            ctx.beginPath(); ctx.arc(sx, sy + 5 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = "#5a3d24"; ctx.lineWidth = 0.8 * s;
            ctx.beginPath(); ctx.moveTo(sx, sy - 2 * s); ctx.lineTo(sx, sy + 2 * s); ctx.stroke();
            break;
          }
          case "ribbon": {
            ctx.strokeStyle = deco.color; ctx.lineWidth = 2 * s; ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(sx + 4 * s, sy + 6 * s, sx - 1 * s, sy + 10 * s);
            ctx.stroke();
            break;
          }
          case "star": {
            ctx.fillStyle = deco.color; ctx.shadowColor = deco.color; ctx.shadowBlur = 10 * s;
            ctx.save(); ctx.translate(sx, sy); ctx.rotate(G.time * 0.4);
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
              const rr = k % 2 === 0 ? 7 * s : 3 * s;
              const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
              ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
            }
            ctx.closePath(); ctx.fill(); ctx.restore(); ctx.shadowBlur = 0;
            break;
          }
          case "house": {
            ctx.font = `${Math.max(10, 14 * s)}px serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(deco.id === "birdhouse" ? "🏠" : "🛖", sx, sy);
            break;
          }
          case "swing": {
            ctx.strokeStyle = "#c9a05a"; ctx.lineWidth = 1 * s;
            ctx.beginPath(); ctx.moveTo(sx - 6 * s, sy - 4 * s); ctx.lineTo(sx - 6 * s, sy + 4 * s);
            ctx.moveTo(sx + 6 * s, sy - 4 * s); ctx.lineTo(sx + 6 * s, sy + 4 * s); ctx.stroke();
            ctx.fillStyle = deco.color;
            ctx.fillRect(sx - 6 * s, sy + 4 * s, 12 * s, 1.6 * s);
            break;
          }
          case "cloud": {
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.beginPath(); ctx.arc(sx, sy, 5 * s, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(sx + 4 * s, sy - 1 * s, 3.4 * s, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(sx - 4 * s, sy - 1 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
            break;
          }
        }
      }
    }
  }

  /* =========================================================
     GOLDEN LEAF COLLECTIBLE
     ========================================================= */
  function drawGoldenLeaf(G) {
    if (!G.goldenLeaf) return;
    const [sx, sy] = worldToScreen(G.goldenLeaf.x, G.goldenLeaf.y);
    const ctx = R.ctx;
    const pulse = 1 + Math.sin(G.time * 5) * 0.15;
    stampGlow(sx, sy, 46, "rgba(255,209,102,0.55)", 0.85);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(G.time * 1.2);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = "#ffd166";
    ctx.shadowColor = "#ffd166"; ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.quadraticCurveTo(12, -4, 0, 14); ctx.quadraticCurveTo(-12, -4, 0, -16);
    ctx.fill();
    ctx.restore();
  }

  /* =========================================================
     MAIN UPDATE / DRAW
     ========================================================= */
  function update(dt, G) {
    // cloud cover breathes over time — the sky slowly changes
    R.cloudCoverT += dt / 160;
    R.cloudCover = 0.3 + 0.55 * (0.5 + 0.5 * Math.sin(R.cloudCoverT * Math.PI * 2));
    for (const c of R.clouds) {
      c.x += c.speed * dt;
      if (c.x > 1400) c.x = -1400;
      if (c.x < -1400) c.x = 1400;
      // clouds brighten/dim with the cover
      const targetOp = (c.kind === "cirrus" ? 0.3 + R.cloudCover * 0.4 : 0.4 + R.cloudCover * 0.6) * (c.baseOp || 1);
      c.op += (targetOp - c.op) * Math.min(1, dt * 0.6);
    }
    // occasional airplane crossing the sky (Earth only, daytime)
    if (!activePlanet()) {
      R.nextPlaneAt -= dt;
      if (R.nextPlaneAt <= 0 && (G.dayFactor || 1) > 0.4) { spawnPlane(G); R.nextPlaneAt = 30 + Math.random() * 60; }
    }
    for (const p of R.planes) {
      p.x += p.speed * dt;
      p.life -= dt;
      if (p.life > 0 && Math.random() < 0.5) p.contrail.push({ x: p.x - p.speed * 0.06, y: p.y, t: 0 });
      for (const seg of p.contrail) seg.t += dt;
      p.contrail = p.contrail.filter((s) => s.t < 7);
    }
    R.planes = R.planes.filter((p) => p.life > 0 && p.x > -700 && p.x < R.w + 700);
    updateAnimals(dt, G);
    updateParticles(dt, G);
    updatePollen(dt, G);
    if (R.flash > 0) R.flash -= dt;
    if (R.pointer.tiltT > 0) R.pointer.tiltT -= dt;
    // pointer velocity relaxes when the cursor stops
    R.pointer.vx *= Math.exp(-dt * 6);
    R.pointer.vy *= Math.exp(-dt * 6);
    if (R.pour.t > 0) R.pour.t -= dt;
    // planet motes drift slowly downward
    for (const m of R.motes) {
      m.y += (m.sp * dt) / R.h;
      if (m.y > 1.05) m.y = -0.05;
    }
  }

  /* Disaster overlays: warning pulse, frost/heat tints, danger vignette. */
  function drawDisasterFx(G) {
    const ctx = R.ctx;
    if (G.disasterWarn) {
      const a = 0.07 + Math.sin(G.time * 6) * 0.04;
      ctx.fillStyle = `rgba(255,180,60,${Math.max(0.02, a)})`;
      ctx.fillRect(0, 0, R.w, R.h);
      return;
    }
    if (!G.disaster) return;
    const d = window.CONFIG.DISASTERS.find((x) => x.id === G.disaster.id);
    if (!d) return;
    if (d.id === "blizzard" || d.id === "frost") {
      ctx.fillStyle = "rgba(150,205,255,0.10)";
      ctx.fillRect(0, 0, R.w, R.h);
      const vg = ctx.createRadialGradient(R.w / 2, R.h / 2, Math.min(R.w, R.h) * 0.3, R.w / 2, R.h / 2, Math.max(R.w, R.h) * 0.7);
      vg.addColorStop(0, "rgba(190,225,255,0)");
      vg.addColorStop(1, "rgba(200,230,255,0.20)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, R.w, R.h);
    } else if (d.id === "drought") {
      ctx.fillStyle = "rgba(255,200,90,0.08)";
      ctx.fillRect(0, 0, R.w, R.h);
    } else {
      const a = 0.12 + Math.sin(G.time * 4) * 0.05;
      const vg = ctx.createRadialGradient(R.w / 2, R.h / 2, Math.min(R.w, R.h) * 0.35, R.w / 2, R.h / 2, Math.max(R.w, R.h) * 0.72);
      vg.addColorStop(0, "rgba(255,90,70,0)");
      vg.addColorStop(1, `rgba(255,80,60,${Math.max(0.02, a)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, R.w, R.h);
    }
  }

  function draw(G) {
    const ctx = R.ctx;
    if (!ctx) return;
    ensureClouds(G);
    ensurePollen(G);
    ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    if (G.disasterShake > 0) {
      const s = G.disasterShake * 9;
      ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
    ctx.clearRect(0, 0, R.w, R.h);

    drawSky(G);
    drawGodRays(G);
    if (G.activeEvents.rainbow) drawRainbow(G);

    // far clouds (behind tree)
    const dark = G.dayFactor < 0.35;
    for (const c of R.clouds) if (c.layer === "back") drawCloud(c, dark);
    drawGround(G);
    drawRoots(G);
    drawTree(G);
    drawDecorations(G);
    drawAnimals(G);
    drawGoldenLeaf(G);
    drawParticles(G);
    drawPollen(G);
    for (const c of R.clouds) if (c.layer === "front") drawCloud(c, dark);

    // airplanes cruise across the sky
    drawPlanes(G);

    // cursor water bucket (topmost)
    drawBucket(G);

    // disaster tints (warning pulse / frost / heat / danger vignette)
    drawDisasterFx(G);

    // lightning flash
    if (R.flash > 0) {
      stampGlow(R.w / 2, R.h * 0.3, R.h * 0.7, "rgba(220,235,255,0.6)", R.flash);
      ctx.fillStyle = `rgba(255,255,255,${R.flash * 0.6})`;
      ctx.fillRect(0, 0, R.w, R.h);
    }

    // screen-space bloom: soften every stamped light source
    compositeGlow();

    // altitude haze (starts far above the blue sky)
    const altF = clamp((G.cam.y - 80000) / 60000, 0, 1);
    if (altF > 0.3) {
      ctx.fillStyle = `rgba(10,14,30,${(altF - 0.3) * 0.35})`;
      ctx.fillRect(0, 0, R.w, R.h);
    }
    // night dim overlay handled by sky; gentle ground shadow
    if (G.dayFactor < 0.5) {
      ctx.fillStyle = `rgba(6,10,28,${(0.5 - G.dayFactor) * 0.35})`;
      ctx.fillRect(0, 0, R.w, R.h);
    }
  }

  return {
    init, resize, update, draw, genTree, genKey, pickTipAt,
    ensureClouds, spawnAnimal, addParticle, sprayWater,
    stampGlow, compositeGlow,
    setPointer: R.setPointer, setPointerVisible: R.setPointerVisible,
    worldToScreen,
    get h() { return R.h; },
    get w() { return R.w; },
    setFlash(v) { R.flash = Math.max(R.flash, v); },
    get clouds() { return R.clouds; },
    get animals() { return R.animals; },
    get particles() { return R.particles; },
    get planes() { return R.planes; },
    get cloudCover() { return R.cloudCover; },
    get pollen() { return R.pollen; },
    get pointer() { return R.pointer; },
  };
})();
