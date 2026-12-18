// Light cone engine: turns the opening mask into card textures and meshes, and writes the files.
// No DOM, so Node tests can load it. Lengths are in centimetres. The cone's own frame has X to the
// light's right, Y up and Z along the beam, with the opening at Z = 0. Mask coordinates run -1 to 1,
// with x to the right and y up, so they match that frame.
(function (root) {
  const P = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.P;
  const C = {};
  const RAD = Math.PI / 180;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  // Working size of the opening mask. Contours and card projections are read from it.
  C.MASK = 512;

  C.defaults = () => ({
    field: 30, autoField: true, spreadMode: 'profile', start: 6, width: 60, spread: 6, length: 300, dim: 0.35,
    falloff: [{ a: 0, v: 0, s: 0 }, { a: 0.04, v: 1, s: 0 }, { a: 0.55, v: 0.42, s: 0 }, { a: 1, v: 0, s: 0 }],
    depth: 1, bearing: 0, intensity: 1, facing: 2, depthFade: 30, nearFade: 40, edgeFade: 0.25, viewFade: 15, viewSoft: 30,
    cards: { on: true, count: 1, gain: 1, perCard: true, trim: true, billboard: true, texW: 1024, texH: 1024 },
    shell: { on: false, gain: 0.5, threshold: 0.2, merge: 0, detail: 0.75, holes: false, rings: 10 },
    slices: { on: false, count: 16, gain: 1 },
    motion: { on: true, type: 'cloud', seed: 1, strength: 0.45, a: { tileU: 1, tileV: 1, u: 0.01, v: -0.04 }, b: { tileU: 2, tileV: 1, u: -0.015, v: -0.025 }, flicker: 0, flickerSpeed: 6, spin: 0, size: 256, space: 'beam', world: { tile: 150, fall: 4, sway: 1, motes: 6 } },
    export: { axis: 'down', bits: 8, mirror: false, embed: true },
  });

  // Fills in anything a saved recipe is missing, so older files and hand edits still open.
  C.complete = function (lc) {
    const fill = (into, from) => {
      for (const k of Object.keys(from)) {
        const v = from[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          if (!into[k] || typeof into[k] !== 'object' || Array.isArray(into[k])) into[k] = {};
          fill(into[k], v);
        } else if (typeof into[k] !== typeof v || (Array.isArray(v) && (!Array.isArray(into[k]) || into[k].length < 2))) {
          into[k] = v;
        }
      }
      return into;
    };
    return fill(lc && typeof lc === 'object' ? lc : {}, C.defaults());
  };

  // The beam's outline along its length. Match profile puts the apex at the light, so the mask
  // edge leaves at the field angle. Custom sets the opening and the spread directly: zero spread
  // is a parallel shaft, like sun through a window.
  C.shape = function (lc) {
    const L = Math.max(lc.length, 1);
    let W0, tanS;
    if (lc.spreadMode === 'custom') {
      W0 = Math.max(lc.width, 0.1);
      tanS = Math.tan(clamp(lc.spread, 0, 85) * RAD);
    } else {
      tanS = Math.tan(clamp(lc.field, 1, 85) * RAD);
      W0 = 2 * Math.max(lc.start, 0.1) * tanS;
    }
    const widthAt = (z) => W0 + 2 * z * tanS;
    return { L, W0, tanS, widthAt, WL: widthAt(L) };
  };

  // Brightness along the length, 0 at the opening to 1 at the far end, in 257 steps. The drawn
  // falloff curve times the dimming a spreading beam gets from covering more area.
  C.intensity = function (lc) {
    const s = C.shape(lc);
    const pts = [...lc.falloff].sort((a, b) => a.a - b.a).map((p) => ({ a: clamp(p.a, 0, 1) * 180, v: p.v, s: p.s || 0 }));
    const T = P.curveTable(pts, false);
    const I = new Float32Array(257);
    for (let i = 0; i <= 256; i++) {
      const t = i / 256;
      const grow = s.widthAt(t * s.L) / s.W0;
      I[i] = Math.min(1, T[Math.round(t * 1800)]) / Math.pow(grow, clamp(lc.dim, 0, 1));
    }
    return I;
  };
  const along = (I, t) => {
    const f = clamp(t, 0, 1) * 256, i = Math.min(255, Math.floor(f));
    return I[i] + (I[i + 1] - I[i]) * (f - i);
  };
  C.along = along;

  const sampleMask = (M, size, x, y) => {
    // x and y in mask coordinates, y up. Outside the mask is dark.
    const fx = ((x + 1) / 2) * size - 0.5, fy = ((1 - y) / 2) * size - 0.5;
    if (fx < -1 || fy < -1 || fx > size || fy > size) return 0;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const at = (a, b) => (a < 0 || b < 0 || a >= size || b >= size ? 0 : M[a + b * size]);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (low - top) * ty;
  };
  C.sampleMask = sampleMask;

  // Which way a card at this bearing runs across the mask. Bearing 0 is the map's C0 to C180 line,
  // and the card's left edge is on the bearing's own side.
  const across = (bearing) => [Math.cos(bearing * RAD), Math.sin(bearing * RAD)];

  // What a card at this bearing sees: the mask summed along the line of sight, for each position
  // across the beam. Depth 1 looks through the whole beam; 0 takes only the slice down the middle.
  C.profile = function (M, size, bearing, depth) {
    const [ax, ay] = across(bearing);
    const steps = Math.max(1, Math.round(clamp(depth, 0, 1) * size * 0.5)) * 2 + 1;
    const reach = clamp(depth, 0, 1);
    const out = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const u = ((i + 0.5) / size) * 2 - 1;
      let sum = 0;
      for (let k = 0; k < steps; k++) {
        const w = steps === 1 ? 0 : ((k / (steps - 1)) * 2 - 1) * reach;
        sum += sampleMask(M, size, u * ax - w * ay, u * ay + w * ax);
      }
      out[i] = sum / steps;
    }
    return out;
  };

  // Card textures, as the beam looks from the side: opening at the top, far end at the bottom.
  // With one projection per card they sit side by side in one image.
  C.bakeCards = function (M, size, lc, I) {
    const s = C.shape(lc), cards = lc.cards;
    const count = clamp(Math.round(cards.count), 1, 8);
    const bearings = [];
    for (let c = 0; c < count; c++) bearings.push(lc.bearing + (c * 180) / count);
    const cols = cards.perCard ? count : 1;
    const profiles = [];
    for (let c = 0; c < cols; c++) profiles.push(C.profile(M, size, bearings[c], lc.depth));
    let peak = 0;
    for (const p of profiles) peak = Math.max(peak, P.maxOf(p));
    if (peak <= 0) peak = 1;
    // How far out each card's light reaches, as a share of the mask's half width.
    const reach = profiles.map((p) => {
      let far = 0;
      for (let i = 0; i < size; i++) if (p[i] > peak * 0.004) far = Math.max(far, Math.abs(((i + 0.5) / size) * 2 - 1) + 1 / size);
      return Math.min(1, Math.max(far, 0.02));
    });
    const widest = Math.max(...reach);
    const halfX = (widest * s.WL) / 2 * 1.03;
    const w = Math.max(8, Math.round(cards.texW)), h = Math.max(8, Math.round(cards.texH));
    const cw = Math.floor(w / cols);
    const tex = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
      const t = (j + 0.5) / h;
      const half = s.widthAt(t * s.L) / 2, gain = along(I, t) / peak;
      for (let c = 0; c < cols; c++) {
        const p = profiles[c];
        for (let i = 0; i < cw; i++) {
          const u = ((((i + 0.5) / cw) * 2 - 1) * halfX) / half;
          if (u <= -1 || u >= 1) continue;
          const f = ((u + 1) / 2) * size - 0.5, i0 = clamp(Math.floor(f), 0, size - 1), i1 = Math.min(i0 + 1, size - 1);
          tex[c * cw + i + j * w] = (p[i0] + (p[i1] - p[i0]) * clamp(f - i0, 0, 1)) * gain;
        }
      }
    }
    return { tex, w, h, cols, cw, count, bearings, reach, halfX, peak };
  };

  // Outlines of the lit parts of the mask, as closed loops. Marching squares with the crossing
  // placed between samples, so edges are smoother than the grid. Loops that sit inside an odd
  // number of others are holes.
  C.contours = function (M, size, options) {
    const o = { threshold: 0.2, merge: 0, detail: 0.75, minArea: 0.002, maxLoops: 48, ...options };
    let F = M;
    const radius = Math.round(clamp(o.merge, 0, 1) * size * 0.06);
    if (radius > 0) F = P.boxBlur(P.boxBlur(M, size, size, radius), size, size, radius);
    const thr = clamp(o.threshold, 0.005, 0.995) * Math.max(P.maxOf(F), 1e-9);
    // A dark border one sample wide closes any shape that runs off the mask.
    const W = size + 2;
    const val = (x, y) => (x < 1 || y < 1 || x > size || y > size ? 0 : F[x - 1 + (y - 1) * size]);
    const hKey = (x, y) => (y * W + x) * 2, vKey = (x, y) => (y * W + x) * 2 + 1;
    const segs = [], byKey = new Map();
    const point = new Map();
    const cross = (key, x, y, horizontal) => {
      if (point.has(key)) return;
      const a = val(x, y), b = horizontal ? val(x + 1, y) : val(x, y + 1);
      const t = clamp((thr - a) / (b - a || 1e-9), 0, 1);
      point.set(key, horizontal ? [x + t, y] : [x, y + t]);
    };
    const add = (k1, k2) => {
      const i = segs.length;
      segs.push([k1, k2]);
      for (const k of [k1, k2]) { const list = byKey.get(k); if (list) list.push(i); else byKey.set(k, [i]); }
    };
    for (let y = 0; y < W - 1; y++) {
      for (let x = 0; x < W - 1; x++) {
        const tl = val(x, y) >= thr, tr = val(x + 1, y) >= thr, br = val(x + 1, y + 1) >= thr, bl = val(x, y + 1) >= thr;
        const code = (tl ? 1 : 0) | (tr ? 2 : 0) | (br ? 4 : 0) | (bl ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const T = hKey(x, y), B = hKey(x, y + 1), Lk = vKey(x, y), R = vKey(x + 1, y);
        if (tl !== tr) cross(T, x, y, true);
        if (bl !== br) cross(B, x, y + 1, true);
        if (tl !== bl) cross(Lk, x, y, false);
        if (tr !== br) cross(R, x + 1, y, false);
        const mid = (val(x, y) + val(x + 1, y) + val(x + 1, y + 1) + val(x, y + 1)) / 4 >= thr;
        switch (code) {
          case 1: case 14: add(Lk, T); break;
          case 2: case 13: add(T, R); break;
          case 3: case 12: add(Lk, R); break;
          case 4: case 11: add(R, B); break;
          case 6: case 9: add(T, B); break;
          case 7: case 8: add(Lk, B); break;
          case 5: if (mid) { add(T, R); add(Lk, B); } else { add(Lk, T); add(R, B); } break;
          case 10: if (mid) { add(Lk, T); add(R, B); } else { add(T, R); add(Lk, B); } break;
        }
      }
    }
    const used = new Uint8Array(segs.length);
    const toMask = ([gx, gy]) => [((gx - 0.5) / size) * 2 - 1, 1 - ((gy - 0.5) / size) * 2];
    let loops = [];
    for (let start = 0; start < segs.length; start++) {
      if (used[start]) continue;
      const pts = [];
      let seg = start, key = segs[start][0];
      for (let guard = 0; guard <= segs.length; guard++) {
        used[seg] = 1;
        pts.push(toMask(point.get(key)));
        key = segs[seg][0] === key ? segs[seg][1] : segs[seg][0];
        const next = (byKey.get(key) || []).find((i) => !used[i]);
        if (next === undefined) break;
        seg = next;
      }
      if (pts.length >= 3) loops.push(pts);
    }
    const area = (pts) => {
      let a = 0;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
      return a / 2;
    };
    loops = loops.map((pts) => ({ pts, area: area(pts) })).filter((l) => Math.abs(l.area) >= o.minArea)
      .sort((a, b) => Math.abs(b.area) - Math.abs(a.area)).slice(0, o.maxLoops);
    const inside = (p, pts) => {
      let hit = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], b = pts[j];
        if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
      }
      return hit;
    };
    const tolerance = 0.0008 + (1 - clamp(o.detail, 0, 1)) ** 2 * 0.03;
    return loops.map((l, i) => {
      let depth = 0;
      for (let j = 0; j < i; j++) if (inside(l.pts[0], loops[j].pts)) depth++;
      const hole = depth % 2 === 1;
      // Lit side on the left of travel: outer loops run anticlockwise and holes clockwise.
      let pts = (l.area > 0) === !hole ? l.pts : [...l.pts].reverse();
      pts = C.simplifyLoop(pts, tolerance);
      return { pts, area: Math.abs(l.area), hole };
    }).filter((l) => l.pts.length >= 3);
  };

  // Drops points that sit within tolerance of the line between their neighbours, on a closed loop.
  C.simplifyLoop = function (pts, tolerance) {
    const n = pts.length;
    if (n <= 8) return pts;
    // Split at the two points furthest apart, so neither half is a degenerate line.
    let a = 0, b = 0, far = -1;
    for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > far) { far = d; b = i; } }
    far = -1;
    for (let i = 0; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[b][0], pts[i][1] - pts[b][1]); if (d > far) { far = d; a = i; } }
    const keep = new Uint8Array(n);
    keep[a] = keep[b] = 1;
    const run = (from, to) => {
      const stack = [[from, to]];
      while (stack.length) {
        const [i, j] = stack.pop();
        const len = ((j - i) % n + n) % n;
        if (len < 2) continue;
        const p = pts[i], q = pts[j];
        const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1e-9;
        let worst = -1, most = tolerance;
        for (let s = 1; s < len; s++) {
          const k = (i + s) % n;
          const off = Math.abs((pts[k][0] - p[0]) * dy - (pts[k][1] - p[1]) * dx) / d;
          if (off > most) { most = off; worst = k; }
        }
        if (worst >= 0) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
      }
    };
    run(a, b); run(b, a);
    const out = pts.filter((_, i) => keep[i]);
    return out.length >= 3 ? out : pts;
  };

  const part = (name, material) => ({ name, material, pos: [], nrm: [], uv0: [], uv1: [], col: [], idx: [] });
  const seal = (p) => ({
    name: p.name, material: p.material, gain: p.gain === undefined ? 1 : p.gain,
    pos: new Float32Array(p.pos), nrm: new Float32Array(p.nrm), uv0: new Float32Array(p.uv0), uv1: new Float32Array(p.uv1),
    col: new Float32Array(p.col), idx: new Uint32Array(p.idx),
  });

  // A hollow skin that follows the mask's outline and widens with the beam. Its brightness fades
  // along the length, and around the outline it follows how bright the mask is just inside the
  // edge, so detail in the mask streaks down the skin.
  C.buildShell = function (loops, M, size, lc, I) {
    const s = C.shape(lc), o = lc.shell, out = part('LightCone_Shell', 'shell');
    const rings = clamp(Math.round(o.rings), 1, 64);
    let brightest = 1e-6;
    const lit = [];
    for (const loop of loops) {
      if (loop.hole && !o.holes) { lit.push(null); continue; }
      const n = loop.pts.length, e = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = loop.pts[i], a = loop.pts[(i + n - 1) % n], b = loop.pts[(i + 1) % n];
        const tx = b[0] - a[0], ty = b[1] - a[1], len = Math.hypot(tx, ty) || 1;
        e[i] = sampleMask(M, size, p[0] - (ty / len) * 0.05, p[1] + (tx / len) * 0.05);
        brightest = Math.max(brightest, e[i]);
      }
      lit.push(e);
    }
    loops.forEach((loop, li) => {
      const e = lit[li];
      if (!e) return;
      const n = loop.pts.length, base = out.pos.length / 3;
      const arc = [0];
      for (let i = 0; i < n; i++) { const p = loop.pts[i], q = loop.pts[(i + 1) % n]; arc.push(arc[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
      const around = arc[n] || 1;
      // Whole repeats around the outline keep a tiling texture seamless where the loop closes.
      const repeat = Math.max(1, Math.round((around * s.widthAt(s.L / 2)) / 2 / s.L));
      for (let k = 0; k <= rings; k++) {
        // More rings near the opening, where brightness changes fastest.
        const t = Math.pow(k / rings, 1.5), z = t * s.L, half = s.widthAt(z) / 2, fade = along(I, t);
        for (let i = 0; i <= n; i++) {
          const p = loop.pts[i % n], a = loop.pts[(i + n - 1) % n], b = loop.pts[(i + 1) % n];
          const tx = b[0] - a[0], ty = b[1] - a[1];
          const nx = ty, ny = -tx, nz = tx * p[1] * s.tanS - ty * p[0] * s.tanS;
          const len = Math.hypot(nx, ny, nz) || 1;
          out.pos.push(p[0] * half, p[1] * half, z);
          out.nrm.push(nx / len, ny / len, nz / len);
          out.uv0.push(arc[i] / around, t);
          out.uv1.push((arc[i] / around) * repeat, t);
          out.col.push(fade * (0.3 + 0.7 * (e[i % n] / brightest)));
        }
      }
      const row = n + 1;
      for (let k = 0; k < rings; k++) {
        for (let i = 0; i < n; i++) {
          const a = base + k * row + i, b = a + 1, c = a + row, d = c + 1;
          out.idx.push(a, c, b, b, c, d);
        }
      }
    });
    out.gain = o.gain === undefined ? 1 : o.gain;
    return seal(out);
  };

  // Flat cards through the beam's axis. Each is trimmed to the beam so it overdraws less.
  C.buildCards = function (bake, lc) {
    const s = C.shape(lc), out = part('LightCone_Cards', 'card');
    for (let c = 0; c < bake.count; c++) {
      const [ax, ay] = across(bake.bearings[c]);
      const col = bake.cols > 1 ? c : 0;
      const reach = bake.reach[col] * 1.03;
      const base = out.pos.length / 3;
      for (const t of [0, 1]) {
        const z = t * s.L;
        const half = lc.cards.trim ? Math.min(bake.halfX, (reach * s.widthAt(z)) / 2 + bake.halfX * 0.01) : bake.halfX;
        for (const side of [-1, 1]) {
          const x = side * half, u = (x / bake.halfX + 1) / 2;
          out.pos.push(x * ax, x * ay, z);
          out.nrm.push(-ay, ax, 0);
          out.uv0.push((col * bake.cw + u * bake.cw) / bake.w, t);
          out.uv1.push(u + c * 0.37, t);
          out.col.push(1);
        }
      }
      out.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    out.gain = lc.cards.gain === undefined ? 1 : lc.cards.gain;
    return seal(out);
  };

  // Planes across the beam, each showing the mask. They carry the look when the camera is
  // looking along the beam, where a shell and cards are edge on and fade away.
  C.buildSlices = function (M, size, lc, I) {
    const s = C.shape(lc), out = part('LightCone_Slices', 'slice');
    const count = clamp(Math.round(lc.slices.count), 1, 128);
    let x0 = size, x1 = -1, y0 = size, y1 = -1;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (M[i + j * size] <= 0.004) continue;
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
    }
    if (x1 < 0) { x0 = y0 = 0; x1 = y1 = size - 1; }
    const u0 = Math.max(0, (x0 - 1) / size), u1 = Math.min(1, (x1 + 2) / size), v0 = Math.max(0, (y0 - 1) / size), v1 = Math.min(1, (y1 + 2) / size);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count, z = t * s.L, half = s.widthAt(z) / 2, fade = along(I, t);
      const base = out.pos.length / 3;
      for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
        out.pos.push((u * 2 - 1) * half, (1 - v * 2) * half, z);
        out.nrm.push(0, 0, -1);
        out.uv0.push(u, v);
        out.uv1.push(u + k * 0.37, v + k * 0.61);
        out.col.push(fade);
      }
      out.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    out.gain = (lc.slices.gain * 2) / count;
    return seal(out);
  };

  // The field that takes in all of the light: out to where it falls under 1% of its peak, with the
  // spot's own cone applied, the way the light in the engine does. It leaves room for the edge fade,
  // so that only fades what lies past the light. Front half only, and no wider than 80 degrees.
  C.autoField = function (doc, comp, edge) {
    const N = comp.N, S = P.SIZE, half = S / 2;
    const terms = doc.lightType === 'spot' && doc.cone ? P.coneTerms(doc.cone) : null;
    const col = new Float64Array(half + 1);
    let peak = 0;
    for (let x = 0; x <= half; x++) {
      let m = 0;
      for (let y = 0; y < S; y++) m = Math.max(m, N[x + y * S]);
      if (terms) m *= P.coneFactor(terms, (x * 180) / S);
      col[x] = m; peak = Math.max(peak, m);
    }
    let reach = 3;
    for (let x = half; x >= 0; x--) if (peak > 0 && col[x] >= peak * 0.01) { reach = Math.min(89, ((x + 1.5) * 180) / S); break; }
    // The edge fade is still above 85% three quarters of the way into it.
    const room = 1 - 0.75 * clamp(edge || 0, 0, 0.9);
    const field = (Math.atan(Math.tan(reach * RAD) / room) * 180) / Math.PI;
    return clamp(Math.ceil(field * 2) / 2, 3, 80);
  };

  // Rounds the opening off and fades it out toward its rim, so the cone has no hard outline down
  // its sides. Edge is the share of the radius that fades. 0 leaves the mask as it is.
  C.fadeEdges = function (M, size, edge) {
    if (!(edge > 0)) return M;
    const out = new Float32Array(M.length), e = Math.min(edge, 1);
    for (let j = 0; j < size; j++) {
      const y = 1 - ((j + 0.5) / size) * 2;
      for (let i = 0; i < size; i++) {
        const x = ((i + 0.5) / size) * 2 - 1;
        const k = clamp((1 - Math.hypot(x, y)) / e, 0, 1);
        out[i + j * size] = M[i + j * size] * k * k * (3 - 2 * k);
      }
    }
    return out;
  };

  // The profile as a texture for a light function, for when the IES itself can't be used: a cone's
  // material can't read one. It comes from the same 256 x 256 grid the .ies is written from and holds
  // no spot falloff, edge fade or field crop, so it is the light as the profile describes it.
  // A spot gets a flat projection seen along the beam, out to where its light ends; a point light
  // gets the whole sphere, with H across and V down, a straight copy of the grid.
  C.lightFunction = function (doc, comp, size) {
    const N = comp.N, S = P.SIZE;
    if (doc.lightType !== 'spot') {
      const tex = new Float32Array(S * S);
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) tex[i + j * S] = N[j + i * S];
      return { kind: 'latlong', tex, w: S, h: S, angle: 180 };
    }
    // How far out any light reaches, to the nearest grid step past the last value 16 bits can hold.
    let last = 0;
    for (let x = 0; x < S; x++) for (let y = 0; y < S; y++) if (N[x + y * S] > 0.5 / 65535) { last = Math.max(last, x); break; }
    const outer = doc.cone ? doc.cone.outer : 80;
    const angle = clamp(Math.min(((last + 2) * 180) / S, outer, 80), 1, 80);
    const n = Math.max(16, Math.round(size || 1024)), reach = Math.tan(angle * RAD), tex = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      const y = -(((j + 0.5) / n) * 2 - 1) * reach;
      for (let i = 0; i < n; i++) {
        const x = (((i + 0.5) / n) * 2 - 1) * reach;
        const len = Math.sqrt(1 + x * x + y * y), f = 1 / len, r = x / len, u = y / len;
        const v = (Math.acos(clamp(f, -1, 1)) * 180) / Math.PI;
        let h = (Math.atan2(-u, -r) * 180) / Math.PI;
        if (h < 0) h += 360;
        // Square corners lie outside the circle the angle sets, where the light function would never reach.
        tex[i + j * n] = Math.hypot(x, y) > reach ? 0 : Math.max(0, P.sample(N, v, h));
      }
    }
    return { kind: 'gobo', tex, w: n, h: n, angle };
  };

  // Everything a light cone is made of, from the mask and settings.
  C.build = function (M, size, lc) {
    const I = C.intensity(lc);
    const parts = [];
    let bake = null, loops = [];
    if (lc.cards.on) { bake = C.bakeCards(M, size, lc, I); parts.push(C.buildCards(bake, lc)); }
    if (lc.shell.on) { loops = C.contours(M, size, lc.shell); parts.push(C.buildShell(loops, M, size, lc, I)); }
    if (lc.slices.on) parts.push(C.buildSlices(M, size, lc, I));
    let tris = 0, verts = 0;
    for (const p of parts) { tris += p.idx.length / 3; verts += p.pos.length / 3; }
    return { parts, bake, loops, I, shape: C.shape(lc), tris, verts };
  };

  // A tiling texture to pan across the cone. Cloud is soft and even, Streak runs along the beam,
  // and Dust is cloud with bright specks.
  const hash2 = (x, y, seed) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const periodic = (x, y, px, py, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const g = (a, b) => hash2(((a % px) + px) % px, ((b % py) + py) % py, seed);
    const top = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * u;
    const low = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * u;
    return top + (low - top) * v;
  };
  C.noise = function (type, size, seed) {
    const out = new Float32Array(size * size);
    const streak = type === 'streak';
    let lo = Infinity, hi = -Infinity;
    for (let y = 0, i = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i++) {
        let sum = 0, amp = 0.5;
        for (let o = 0; o < 5; o++) {
          const fx = (streak ? 8 : 4) << o, fy = streak ? 1 << o : 4 << o;
          sum += amp * periodic((x / size) * fx, (y / size) * fy, fx, fy, seed * 7 + o);
          amp *= streak ? 0.6 : 0.5;
        }
        out[i] = sum;
        if (sum < lo) lo = sum; if (sum > hi) hi = sum;
      }
    }
    let mean = 0;
    for (let i = 0; i < out.length; i++) { out[i] = clamp((out[i] - lo) / (hi - lo || 1), 0, 1); mean += out[i]; }
    mean /= out.length;
    // Centres the average on half, so two layers multiplied and doubled twice average to no change.
    const power = Math.log(0.5) / Math.log(clamp(mean, 0.05, 0.95));
    for (let i = 0; i < out.length; i++) out[i] = Math.pow(out[i], power);
    if (type === 'dust') {
      for (let i = 0; i < out.length; i++) out[i] = 0.3 + out[i] * 0.3;
      const specks = Math.round((size * size) / 900);
      for (let n = 0; n < specks; n++) {
        const cx = hash2(n, 1, seed) * size, cy = hash2(n, 2, seed) * size;
        const r = 0.8 + hash2(n, 3, seed) * 1.8, bright = 0.4 + hash2(n, 4, seed) * 0.6;
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
          const x = ((Math.floor(cx) + dx) % size + size) % size, y = ((Math.floor(cy) + dy) % size + size) % size;
          const d2 = (Math.floor(cx) + dx + 0.5 - cx) ** 2 + (Math.floor(cy) + dy + 0.5 - cy) ** 2;
          out[x + y * size] = Math.min(1, out[x + y * size] + bright * Math.exp(-d2 / (r * r)));
        }
      }
    }
    return out;
  };

  // 8-bit files hold display gamma, which engines read as sRGB. 16-bit files hold linear values.
  // The noise texture is the exception: its values are plain numbers to multiply by, so it stays linear.
  C.encode = function (tex, bits, linear) {
    if (linear) {
      const out = new Uint8Array(tex.length);
      for (let i = 0; i < tex.length; i++) out[i] = Math.round(clamp(tex[i], 0, 1) * 255);
      return out;
    }
    if (bits === 16) {
      const out = new Uint16Array(tex.length);
      for (let i = 0; i < tex.length; i++) out[i] = Math.round(clamp(tex[i], 0, 1) * 65535);
      return out;
    }
    const out = new Uint8Array(tex.length);
    for (let i = 0; i < tex.length; i++) {
      const v = clamp(tex[i], 0, 1);
      out[i] = Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
    }
    return out;
  };

  let crcTable = null;
  const crc32 = (bytes, start = 0, end = bytes.length) => {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  C.crc32 = crc32;

  // A zlib stream. Uses the browser's compressor when there is one, and stored blocks otherwise.
  async function zlib(bytes) {
    if (typeof CompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function') {
      try {
        return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
      } catch (e) { /* Falls through to stored blocks. */ }
    }
    const blocks = Math.max(1, Math.ceil(bytes.length / 65535));
    const out = new Uint8Array(2 + bytes.length + blocks * 5 + 4);
    out[0] = 0x78; out[1] = 0x01;
    let p = 2, a = 1, b = 0;
    for (let i = 0; i < blocks; i++) {
      const from = i * 65535, len = Math.min(65535, bytes.length - from);
      out[p++] = i === blocks - 1 ? 1 : 0;
      out[p++] = len & 255; out[p++] = len >>> 8; out[p++] = ~len & 255; out[p++] = (~len >>> 8) & 255;
      out.set(bytes.subarray(from, from + len), p);
      p += len;
    }
    for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 65521; b = (b + a) % 65521; }
    out[p++] = b >>> 8; out[p++] = b & 255; out[p++] = a >>> 8; out[p++] = a & 255;
    return out;
  }

  // A greyscale PNG from 8-bit or 16-bit samples.
  C.png = async function (w, h, samples) {
    const wide = samples instanceof Uint16Array;
    const stride = w * (wide ? 2 : 1) + 1;
    const raw = new Uint8Array(stride * h);
    for (let y = 0; y < h; y++) {
      let p = y * stride + 1;
      for (let x = 0; x < w; x++) {
        const v = samples[x + y * w];
        if (wide) { raw[p++] = v >>> 8; raw[p++] = v & 255; } else raw[p++] = v;
      }
    }
    const data = await zlib(raw);
    const chunk = (type, body) => {
      const out = new Uint8Array(12 + body.length), view = new DataView(out.buffer);
      view.setUint32(0, body.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(body, 8);
      view.setUint32(8 + body.length, crc32(out, 4, 8 + body.length));
      return out;
    };
    const head = new Uint8Array(13), hv = new DataView(head.buffer);
    hv.setUint32(0, w); hv.setUint32(4, h);
    head[8] = wide ? 16 : 8;
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', data), chunk('IEND', new Uint8Array(0))];
    return C.join(parts);
  };

  C.join = function (parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };

  const utf8 = (s) => (typeof TextEncoder === 'function' ? new TextEncoder().encode(s) : new Uint8Array(Buffer.from(s, 'utf8')));
  C.utf8 = utf8;

  // An uncompressed zip, so one download carries the mesh, its textures and the recipe.
  C.zip = function (files, when) {
    const d = when || new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const local = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = utf8(f.name), body = typeof f.data === 'string' ? utf8(f.data) : f.data, crc = crc32(body);
      const head = new Uint8Array(30 + name.length), hv = new DataView(head.buffer);
      hv.setUint32(0, 0x04034b50, true); hv.setUint16(4, 20, true); hv.setUint16(6, 0x0800, true);
      hv.setUint16(10, time, true); hv.setUint16(12, date, true); hv.setUint32(14, crc, true);
      hv.setUint32(18, body.length, true); hv.setUint32(22, body.length, true); hv.setUint16(26, name.length, true);
      head.set(name, 30);
      const entry = new Uint8Array(46 + name.length), ev = new DataView(entry.buffer);
      ev.setUint32(0, 0x02014b50, true); ev.setUint16(4, 20, true); ev.setUint16(6, 20, true); ev.setUint16(8, 0x0800, true);
      ev.setUint16(12, time, true); ev.setUint16(14, date, true); ev.setUint32(16, crc, true);
      ev.setUint32(20, body.length, true); ev.setUint32(24, body.length, true); ev.setUint16(28, name.length, true);
      ev.setUint32(42, offset, true);
      entry.set(name, 46);
      local.push(head, body);
      central.push(entry);
      offset += head.length + body.length;
    }
    let size = 0;
    for (const c of central) size += c.length;
    const end = new Uint8Array(22), nv = new DataView(end.buffer);
    nv.setUint32(0, 0x06054b50, true); nv.setUint16(8, files.length, true); nv.setUint16(10, files.length, true);
    nv.setUint32(12, size, true); nv.setUint32(16, offset, true);
    return C.join([...local, ...central, end]);
  };

  // Turns the cone's frame into the file's. Down points the beam along -Y in a Y-up file, which
  // lands pointing down in a Z-up engine, the way a freshly placed spot light points.
  const AXES = {
    down: (x, y, z) => [x, -z, y],
    forward: (x, y, z) => [x, y, z],
    x: (x, y, z) => [z, y, -x],
  };
  const placed = (p, options, scale) => {
    const turn = AXES[options.axis] || AXES.down, flip = options.mirror ? -1 : 1;
    const n = p.pos.length / 3, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = turn(p.pos[i * 3] * flip * scale, p.pos[i * 3 + 1] * scale, p.pos[i * 3 + 2] * scale);
      const b = turn(p.nrm[i * 3] * flip, p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]);
      pos.set(a, i * 3); nrm.set(b, i * 3);
    }
    let idx = p.idx;
    if (options.mirror) {
      idx = new Uint32Array(p.idx.length);
      for (let i = 0; i < idx.length; i += 3) { idx[i] = p.idx[i]; idx[i + 1] = p.idx[i + 2]; idx[i + 2] = p.idx[i + 1]; }
    }
    return { pos, nrm, idx };
  };

  const MATERIAL_NAME = { card: 'M_LightCone_Card', shell: 'M_LightCone_Shell', slice: 'M_LightCone_Slice' };
  C.MATERIAL_NAME = MATERIAL_NAME;

  // A binary glTF, in metres. Vertex colour carries the fade along the length. images, when
  // given, are PNG bytes keyed by material kind, and ride inside the file as each material's emissive map.
  C.glb = function (parts, options) {
    const o = { axis: 'down', mirror: false, images: {}, extras: null, ...options };
    const chunks = [], views = [], accessors = [];
    let length = 0;
    const view = (bytes, target) => {
      const pad = (4 - (length % 4)) % 4;
      if (pad) { chunks.push(new Uint8Array(pad)); length += pad; }
      views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
      chunks.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      length += bytes.byteLength;
      return views.length - 1;
    };
    const accessor = (array, type, componentType, target, bounds) => {
      const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
      const a = { bufferView: view(array, target), componentType, count: array.length / size, type };
      if (bounds) {
        a.min = new Array(size).fill(Infinity); a.max = new Array(size).fill(-Infinity);
        for (let i = 0; i < array.length; i++) { const k = i % size; if (array[i] < a.min[k]) a.min[k] = array[i]; if (array[i] > a.max[k]) a.max[k] = array[i]; }
      }
      accessors.push(a);
      return accessors.length - 1;
    };
    const json = {
      asset: { version: '2.0', generator: 'Penumbra', ...(o.extras ? { extras: o.extras } : {}) },
      scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [],
    };
    const materials = new Map();
    const images = [];
    for (const p of parts) {
      if (!p.idx.length) continue;
      const t = placed(p, o, 0.01);
      const n = p.pos.length / 3;
      const colour = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { colour[i * 4] = colour[i * 4 + 1] = colour[i * 4 + 2] = p.col[i]; colour[i * 4 + 3] = 1; }
      if (!materials.has(p.material)) {
        const m = { name: MATERIAL_NAME[p.material] || 'M_LightCone', doubleSided: true, alphaMode: 'BLEND', emissiveFactor: [1, 1, 1], pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1], metallicFactor: 0, roughnessFactor: 1 } };
        if (o.images[p.material]) {
          images.push(o.images[p.material]);
          m.emissiveTexture = { index: images.length - 1 };
        }
        materials.set(p.material, json.materials.length);
        json.materials.push(m);
      }
      const small = n < 65535;
      const attributes = {
        POSITION: accessor(t.pos, 'VEC3', 5126, 34962, true),
        NORMAL: accessor(t.nrm, 'VEC3', 5126, 34962),
        TEXCOORD_0: accessor(p.uv0, 'VEC2', 5126, 34962),
        TEXCOORD_1: accessor(p.uv1, 'VEC2', 5126, 34962),
        COLOR_0: accessor(colour, 'VEC4', 5126, 34962),
      };
      const indices = accessor(small ? new Uint16Array(t.idx) : t.idx, 'SCALAR', small ? 5123 : 5125, 34963);
      json.meshes.push({ name: p.name, primitives: [{ attributes, indices, material: materials.get(p.material), mode: 4 }] });
      json.nodes.push({ name: p.name, mesh: json.meshes.length - 1 });
      json.scenes[0].nodes.push(json.nodes.length - 1);
    }
    if (images.length) {
      json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }];
      json.images = images.map((bytes) => ({ bufferView: view(bytes), mimeType: 'image/png' }));
      json.textures = images.map((_, i) => ({ sampler: 0, source: i }));
    }
    json.accessors = accessors;
    json.bufferViews = views;
    const tail = (4 - (length % 4)) % 4;
    if (tail) { chunks.push(new Uint8Array(tail)); length += tail; }
    json.buffers = [{ byteLength: length }];
    let text = utf8(JSON.stringify(json));
    if (text.length % 4) { const padded = new Uint8Array(text.length + 4 - (text.length % 4)).fill(32); padded.set(text); text = padded; }
    const head = new Uint8Array(20), hv = new DataView(head.buffer);
    hv.setUint32(0, 0x46546c67, true); hv.setUint32(4, 2, true); hv.setUint32(8, 28 + text.length + length, true);
    hv.setUint32(12, text.length, true); hv.setUint32(16, 0x4e4f534a, true);
    const bin = new Uint8Array(8), bv = new DataView(bin.buffer);
    bv.setUint32(0, length, true); bv.setUint32(4, 0x004e4942, true);
    return C.join([head, text, bin, ...chunks]);
  };

  // Reads the JSON part of a binary glTF, to get a saved recipe back out of an exported cone.
  C.readGlb = function (bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 20 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(16, true) !== 0x4e4f534a) return null;
    const text = bytes.subarray(20, 20 + v.getUint32(12, true));
    try {
      return JSON.parse(typeof TextDecoder === 'function' ? new TextDecoder().decode(text) : Buffer.from(text).toString('utf8'));
    } catch (e) { return null; }
  };

  // A Wavefront OBJ in centimetres, for tools that don't read glTF. Colour rides after each
  // position, which Blender and ZBrush read and others skip.
  C.obj = function (parts, options) {
    const o = { axis: 'down', mirror: false, ...options };
    const lines = ['# Light cone from Penumbra. Units are centimetres.'];
    const f = (n) => +n.toFixed(5);
    let offset = 1;
    for (const p of parts) {
      if (!p.idx.length) continue;
      const t = placed(p, o, 1), n = p.pos.length / 3;
      lines.push(`o ${p.name}`, `usemtl ${MATERIAL_NAME[p.material] || 'M_LightCone'}`);
      for (let i = 0; i < n; i++) { const c = f(p.col[i]); lines.push(`v ${f(t.pos[i * 3])} ${f(t.pos[i * 3 + 1])} ${f(t.pos[i * 3 + 2])} ${c} ${c} ${c}`); }
      for (let i = 0; i < n; i++) lines.push(`vt ${f(p.uv0[i * 2])} ${f(1 - p.uv0[i * 2 + 1])}`);
      for (let i = 0; i < n; i++) lines.push(`vn ${f(t.nrm[i * 3])} ${f(t.nrm[i * 3 + 1])} ${f(t.nrm[i * 3 + 2])}`);
      for (let i = 0; i < t.idx.length; i += 3) {
        const [a, b, c] = [t.idx[i] + offset, t.idx[i + 1] + offset, t.idx[i + 2] + offset];
        lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
      }
      offset += n;
    }
    return lines.join('\n') + '\n';
  };

  // The material, written out: what the preview draws, as settings and as shader code to rebuild
  // in an engine.
  C.recipe = function (info) {
    const { name, lc, built, files, tint, lightFn } = info;
    const s = built.shape, m = lc.motion, f = (n, d = 2) => +(+n).toFixed(d);
    const has = (kind) => built.parts.some((p) => p.material === kind && p.idx.length);
    const lines = [];
    lines.push(`# ${name}: light cone`, '', 'Made in Penumbra. This sheet lists what was exported and how to build the material that the preview shows.', '');
    lines.push('## Files', '');
    for (const file of files) lines.push(`- \`${file.name}\`: ${file.note}`);
    lines.push('', '## Shape', '',
      `- Length ${f(s.L, 1)} cm. Width ${f(s.W0, 1)} cm at the opening and ${f(s.WL, 1)} cm at the far end.`,
      `- ${built.tris} triangles and ${built.verts} vertices.`,
      `- The opening sits at the origin. ${{ down: 'The beam points down, along -Y in the glTF file, the way a spot light starts out pointing in most engines.', forward: 'The beam points along +Z in the glTF file.', x: 'The beam points along +X in the glTF file.' }[lc.export.axis] || ''}`,
      '- If the cone comes in mirrored against the light\'s IES profile, turn on Mirror in Penumbra and export again.', '');
    lines.push('## Import', '',
      '- Mesh: import the .glb. Keep vertex colours. Turn off collision and shadow casting on the component.',
      lc.export.bits === 16
        ? '- Textures are 16-bit and linear. Import as greyscale (G16) with sRGB off.'
        : '- Textures are 8-bit with display gamma. Import as greyscale (G8) or a single channel, with sRGB on.',
      '- Card and mask textures: set X and Y tiling to Clamp. The noise texture tiles: leave it on Wrap.', '');
    if (lightFn) {
      const a = f(lightFn.angle, 3);
      lines.push('## Light function (instead of the IES)', '',
        `${lightFn.name} is the same profile as the .ies, as a 16-bit linear PNG: no compression, so nothing is lost. Use it when you want the light's pattern in a light function rather than as an IES profile, or anywhere a material needs to read the profile, since materials can't read an IES.`, '',
        '- Use one or the other on the light. With both, the pattern applies twice.',
        `- With the light function, give the light no IES profile and set its intensity to the profile's peak, ${f(lightFn.peak, 1)} cd. White in the texture is that peak.`,
        '- Import it as 16-bit greyscale with sRGB off and no compression. Set tiling to Clamp.',
        '- The spot\'s own inner and outer cone still apply on top, the same as with the IES.', '');
      if (lightFn.kind === 'gobo') {
        lines.push(`It is a flat projection seen along the beam, reaching ${a}° from the axis at the middle of each edge. Up in the texture is the light's up, and the middle is the beam's axis. In the light function, with L the direction from the light to the shaded point in the light's own space (X forward along the beam, Y right, Z up):`, '',
          '```hlsl',
          `float2 uv = 0.5 + 0.5 * float2(L.y / L.x, -L.z / L.x) / ${f(Math.tan(lightFn.angle * Math.PI / 180), 6)}; // tan(${a}°)`,
          'float lit = L.x > 0.0 ? Texture.SampleLevel(Sampler, uv, 0).r : 0.0;',
          '```', '',
          'If the pattern comes out mirrored against the IES on the same light, flip U (1 - uv.x).', '');
      } else {
        lines.push('It covers the whole sphere: H from 0 to 360° across, V from 0 to 180° down, one pixel per step of the 256 x 256 grid the engine bakes an IES into. With L as above:', '',
          '```hlsl',
          'float v = acos(clamp(L.x, -1.0, 1.0)) / 3.14159265;',
          'float h = atan2(-L.z, -L.y) / 6.28318531; h = h < 0.0 ? h + 1.0 : h;',
          'float lit = Texture.SampleLevel(Sampler, float2(h + 0.5 / 256.0, v + 0.5 / 256.0), 0).r;',
          '```', '', 'Wrap U and clamp V for this one.', '');
      }
    }
    lines.push('## Material', '',
      'One material covers every part. Make instances for the card, shell and slice meshes and change only what the table lists per part.', '',
      '- Shading model Unlit, blend mode Additive, two sided.',
      '- No depth write. Additive materials never write depth, so nothing else is needed.',
      '- Emissive is the only output used.', '',
      '| Parameter | Value | Notes |', '| --- | --- | --- |',
      `| Intensity | ${f(lc.intensity)} | Emissive multiplier. Raise to taste against scene exposure. |`,
      `| Tint | ${tint.map((c) => f(c, 3)).join(', ')} | Linear RGB, from the preview's colour temperature. |`,
      `| FacingPower | ${f(lc.facing)} | Fades surfaces seen edge on. |`,
      `| DepthFade | ${f(lc.depthFade, 1)} cm | Softens where the cone meets walls and floor. |`,
      `| CameraFade | ${f(lc.nearFade, 1)} cm | Fades the cone as the camera gets close or passes through. |`,
      `| ViewFadeAngle | ${f(lc.viewFade, 1)}° | Looking within this angle of the beam's axis, cards and shell are gone. |`,
      `| ViewFadeSoftness | ${f(lc.viewSoft, 1)}° | They fade back in over this many degrees past it. |`,
      `| UseViewFade | 1 on cards and shell, 0 on slices | Slices carry the look along the beam, so they stay. |`,
      `| NoiseStrength | ${m.on ? f(m.strength) : 0} | 0 turns the panning noise off. |`,
      ...(m.on && m.space === 'world' ? [
        `| DustTile | ${f(m.world.tile, 1)} cm | World size of one repeat of the noise. The noise is read from world position, so it stays put in the air while the cone or camera moves. |`,
        `| DustFall | ${f(m.world.fall, 2)} cm/s | How fast it sinks, straight down in the world whichever way the beam points. |`,
        `| DustSway | ${f(m.world.sway, 2)} cm/s | Sideways drift. |`,
        `| DustMotes | ${m.type === 'dust' ? f(m.world.motes, 2) : 0} | How much brighter than the haze the specks glint. 0 leaves them out. |`,
        `| UseMotes | 1 on cards, 0 on shell and slices | Shell walls and slices are stacked sheets. A speck would show once on each, as a dotted line. |`,
      ] : [
        `| NoiseA tiling | ${f(m.a.tileU)}, ${f(m.a.tileV)} | U runs across or around the beam, V along it. |`,
        `| NoiseA speed | ${f(m.a.u, 3)}, ${f(m.a.v, 3)} | UV units per second. Negative V drifts away from the light. |`,
        `| NoiseB tiling | ${f(m.b.tileU)}, ${f(m.b.tileV)} | |`,
        `| NoiseB speed | ${f(m.b.u, 3)}, ${f(m.b.v, 3)} | |`,
      ]),
      `| Flicker | ${f(m.flicker)} at ${f(m.flickerSpeed, 1)} | Share of brightness that wavers, and how fast. |`, '');
    lines.push('Per part:', '');
    const gain = (kind) => f(built.parts.find((p) => p.material === kind).gain, 4);
    if (has('card')) lines.push(`- **${MATERIAL_NAME.card}** on LightCone_Cards: Shape texture is the card texture. PartGain ${gain('card')}.`);
    if (has('shell')) lines.push(`- **${MATERIAL_NAME.shell}** on LightCone_Shell: no Shape texture, so use white. PartGain ${gain('shell')}.`);
    if (has('slice')) lines.push(`- **${MATERIAL_NAME.slice}** on LightCone_Slices: Shape texture is the mask texture. PartGain ${gain('slice')}.`);
    lines.push('', '## Node graph', '',
      '1. `Shape` = TextureSample(Shape texture, UV0).r, or 1 for the shell.',
      '2. `Fade` = VertexColor.r. It holds the falloff along the length.',
      m.space === 'world'
        ? '3. `NoiseA` and `NoiseB` read the noise texture from world position, not UVs, and `Motes` is added to `Noise` in step 4. See World dust below.'
        : '3. `NoiseA` = TextureSample(Noise, UV1 * TilingA + Time * SpeedA).r, and the same for `NoiseB`.',
      '4. `Noise` = lerp(1, saturate(NoiseA * NoiseB * 4 * 0.5) * 2, NoiseStrength)' + (m.on && m.space === 'world' ? ' + Motes.' : '.'),
      '5. `Facing` = pow(abs(dot(PixelNormalWS, CameraVector)), FacingPower).',
      '6. `Soft` = DepthFade(DepthFade distance) * saturate(PixelDepth / CameraFade) * View, where',
      '   `View` = lerp(1, smoothstep(ViewFadeAngle, ViewFadeAngle + ViewFadeSoftness, degrees(acos(abs(dot(CameraVector, BeamAxis))))), UseViewFade).',
      '   BeamAxis is the mesh\'s beam direction in world space (TransformVector, local to world).',
      '7. `Flick` = 1 - Flicker * (0.5 + 0.25 * sin(Time * FlickerSpeed) + 0.25 * sin(Time * FlickerSpeed * 2.7 + 1.3)).',
      '8. Emissive = Tint * Intensity * PartGain * Shape * Fade * Noise * Facing * Soft * Flick.', '',
      'UV0 is the texture channel and UV1 is the noise channel. On the shell, UV1 repeats a whole number of times around the outline, so keep the noise U tiling a whole number to hide the seam.', '');
    lines.push('## The same thing as a Custom node (HLSL)', '', '```hlsl',
      '// Inputs: Shape, Fade, NoiseA, NoiseB, NoiseStrength, Facing, FacingPower,',
      '// Soft, Time, Flicker, FlickerSpeed, Intensity, PartGain, Tint (float3),',
      '// CameraVector, BeamAxis (float3), ViewFadeAngle, ViewFadeSoftness, UseViewFade',
      'float off = degrees(acos(saturate(abs(dot(CameraVector, BeamAxis)))));',
      'Soft *= lerp(1.0, smoothstep(ViewFadeAngle, ViewFadeAngle + max(ViewFadeSoftness, 0.001), off), UseViewFade);',
      'float n = lerp(1.0, saturate(NoiseA * NoiseB * 2.0) * 2.0, NoiseStrength)' + (m.on && m.space === 'world' ? ' + Motes; // Motes: see World dust below' : ';'),
      'float face = pow(abs(Facing), FacingPower);',
      'float flick = 1.0 - Flicker * (0.5 + 0.25 * sin(Time * FlickerSpeed) + 0.25 * sin(Time * FlickerSpeed * 2.7 + 1.3));',
      'return Tint * (Intensity * PartGain * Shape * Fade * n * face * Soft * flick);', '```', '');
    if (m.on && m.space === 'world') {
      lines.push('## World dust', '',
        'The two noise layers are read from world position, so the dust hangs in the air and sinks straight down, whichever way the beam points and however the cone or camera moves. Each layer is a world-aligned (triplanar) read: the texture is projected from three sides and blended by which way the surface faces, so no card, shell wall or slice smears it. Most material editors have a world-aligned texture node that does the blend; the code below is the same thing by hand.', '',
        '```hlsl',
        '// P: absolute world position in cm. N: the surface\'s world normal. Written for Z up; if your',
        '// engine has Y up, swap the Y and Z of both. DustTile in cm, DustFall and DustSway in cm/s.',
        '// Set the noise texture to wrap.',
        'float WorldDust(float3 P, float3 N, float Tile, float2 Drift, float Offset)',
        '{',
        '    float3 q = P / Tile;',
        '    float s = Time * Drift.x / Tile, f = Time * Drift.y / Tile;',
        '    float3 w = abs(normalize(N)); w *= w; w *= w; w /= (w.x + w.y + w.z);',
        '    float a = NoiseTex.Sample(NoiseSampler, float2(q.y + s, q.z + f) + Offset).r;',
        '    float b = NoiseTex.Sample(NoiseSampler, float2(q.x + s, q.z + f) + Offset + 0.5).r;',
        '    // Seen from above, height slides the pattern sideways, so falling dust still changes a level plane.',
        '    float c = NoiseTex.Sample(NoiseSampler, float2(q.x + s, q.y) + (q.z + f) * float2(0.37, 0.61) + Offset + 0.25).r;',
        '    return a * w.x + b * w.y + c * w.z;',
        '}',
        'float NoiseA = WorldDust(P, N, DustTile, float2(DustSway, DustFall), 0.0);',
        'float NoiseB = WorldDust(P, N, DustTile * 0.61, float2(-0.7 * DustSway, 1.3 * DustFall), 0.37);',
        ...(m.type === 'dust' ? [
          '// In the dust texture everything above 0.6 is a speck. They come out of the haze and glint on cards only.',
          'float Motes = DustMotes * UseMotes * NoiseStrength * (smoothstep(0.65, 1.0, NoiseA) + smoothstep(0.65, 1.0, NoiseB));',
          'NoiseA = min(NoiseA, 0.6); NoiseB = min(NoiseB, 0.6);',
        ] : ['float Motes = 0.0; // Only the dust texture has specks.']),
        '// Then Noise = lerp(1, saturate(NoiseA * NoiseB * 2) * 2, NoiseStrength) + Motes.',
        '```', '',
        'The specks are small in the texture, so keep its mips on and expect them to fade into plain haze with distance, as real dust does.', '');
    }
    if (m.on && m.spin) {
      lines.push('## Spin', '',
        `The preview turns the whole light about its beam at ${f(m.spin, 1)} turns a minute. In the engine, parent the light and the cone meshes to one object and rotate that at ${f(m.spin * 6, 1)} degrees a second about the beam. The IES profile turns with the light, so the pattern on the floor follows the cone.`, '');
    }
    if (has('card') && lc.cards.billboard && built.bake && built.bake.count === 1) {
      lines.push('## Card that faces the camera', '',
        'The single card turns about the beam to face the camera, so it never shows edge on. Drive World Position Offset with this:', '',
        '```hlsl',
        '// Axis: the beam direction in world space (TransformVector, local to world, of the mesh\'s beam axis).',
        '// Pivot: ObjectPositionWS. P: AbsoluteWorldPosition (excluding material offsets).',
        `// HalfWidth: ${f(built.bake.halfX, 2)} cm, the card texture's half width.`,
        'float3 onAxis = Pivot + Axis * dot(P - Pivot, Axis);',
        'float3 side = normalize(cross(Axis, CameraPositionWS - onAxis));',
        'float across = (UV1.x * 2.0 - 1.0) * HalfWidth;',
        'return onAxis + side * across - P;', '```', '',
        'Use the vertex normal for Facing as before. It still fades the card when the camera looks straight down the beam. If the texture comes out mirrored, negate `across`.', '');
    }
    lines.push('## How the parts work together', '',
      '- Cards carry the look from the side. With more than one, each fades as it turns edge on, so there is no flat-card moment.',
      '- The shell gives the beam a body from any side and follows the mask\'s outline.',
      '- Slices carry the look when the camera looks along the beam, where cards and shell are edge on and fade out.', '');
    return lines.join('\n');
  };

  P.cone = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
