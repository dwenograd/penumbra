// App state, inspector and layer stack.
(function () {
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== false && v !== undefined) n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids) if (c !== null && c !== undefined) n.append(c);
    return n;
  };
  const icon = (id) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', '#i-' + id);
    s.append(u);
    return s;
  };

  let nextId = 1;
  const SHARED = { enabled: true, solo: false, clip: false, blend: 'add', gain: 0, mix: 1, aimV: 0, aimH: 0, roll: 0, squash: 1 };
  const mk = (type, name, props) => ({ id: nextId++, type, name, ...SHARED, ...props });

  const sliders = (c0, props) => mk('sliders', 'Sliders', { blend: 'normal', c0, c90: null, step: 10, spikes: 0, seed: 7, ...props });
  const FACTORY = {
    beam: () => mk('beam', 'Beam', { radius: 15, soft: 5, taper: 0 }),
    ring: () => mk('ring', 'Ring', { radius: 22, width: 4, soft: 2 }),
    lobe: () => mk('beam', 'Lobe', { radius: 10, soft: 8, taper: 0.5, aimV: 28, aimH: 225, gain: -1 }),
    cutoff: () => mk('cutoff', 'Cutoff', { blend: 'multiply', bearing: 270, edge: 30, soft: 4 }),
    rect: () => mk('rect', 'Rectangle', { width: 30, height: 8, soft: 2, round: 0, skewX: 0, skewY: 0, fade: 0, fadeCurve: 1, fadeReverse: false }),
    blinds: () => mk('blinds', 'Blinds', { blend: 'multiply', period: 6, open: 0.5, soft: 0.6, phase: 0 }),
    poly: () => mk('poly', 'Polygon', { sides: 6, radius: 18, star: 0, soft: 1 }),
    vent: () => mk('vent', 'Vent', { count: 5, width: 20, slot: 1.5, gap: 3, round: 0.6, lean: 0, soft: 0.4 }),
    grid: () => mk('grid', 'Perforation', { blend: 'multiply', pitch: 5, open: 0.6, soft: 0.3, shape: 'round', stagger: true }),
    repeat: () => mk('repeat', 'Repeat', { blend: 'multiply', count: 8, sharp: 0.1, inner: 5, outer: 60, fade: 4, phase: 0, mix: 0.5 }),
    curve: () => mk('curve', 'Free curve', { points: [{ a: 0, v: 1, s: 0 }, { a: 15, v: 0.8, s: 0 }, { a: 30, v: 0, s: 0.4 }, { a: 180, v: 0, s: 0 }] }),
    noise: () => mk('noise', 'Imperfection', { blend: 'multiply', scale: 6, contrast: 0.2, seed: 3 }),
    tonecurve: () => mk('tonecurve', 'Curves', { points: [{ a: 0, v: 0 }, { a: 1, v: 1 }] }),
    levels: () => mk('levels', 'Levels', { inBlack: 0, inWhite: 1, gamma: 1, outBlack: 0, outWhite: 1 }),
    contrast: () => mk('contrast', 'Contrast', { amount: 0, pivot: 0.18 }),
  };

  const docBase = (name, layers, extra = {}) => ({
    name, maker: '', symmetry: 'none', lightType: 'spot', cone: { inner: 0, outer: 88.9 },
    output: { mode: 'free', peak: 6000, flux: 800, count: 1, watts: 10, height: 220, ...extra.output },
    layers, ...extra.doc,
    // Light cone settings ride along with every profile, so one file describes both.
    lc: P.cone.defaults(),
  });
  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) merge(into[k], v); else into[k] = v;
    }
    return into;
  };
  // A profile that starts out as a light cone: the layers are its opening mask.
  const coneDoc = (name, layers, lc, extra) => { const d = docBase(name, layers, extra); merge(d.lc, lc); return d; };
  const SOFT_ENDS = [{ a: 0, v: 0, s: 0 }, { a: 0.05, v: 1, s: 0 }, { a: 0.6, v: 0.7, s: 0 }, { a: 1, v: 0, s: 0 }];

  const PRESETS = {
    flashlight: () => docBase('Flashlight', [
      sliders([0.5, 0.42, 0.24, 0.17, 0.1, 0.05, 0.015, 0.003, 0, 0]),
      mk('beam', 'Hot core', { radius: 7, soft: 7, taper: 0.45, gain: 0.5 }),
      mk('ring', 'Reflector ring', { radius: 15, width: 3, soft: 2.5, gain: -1.2 }),
      mk('ring', 'Dark band', { radius: 20, width: 2.5, soft: 2, blend: 'subtract', gain: -2.4 }),
      mk('noise', 'Lens grime', { blend: 'multiply', scale: 5, contrast: 0.2, seed: 5 }),
    ], { output: { peak: 5000 } }),
    downlight: () => docBase('Downlight', [
      sliders([1, 0.98, 0.9, 0.62, 0.2, 0.03, 0, 0, 0, 0]),
    ], { doc: { symmetry: 'axial' } }),
    washer: () => docBase('Wall washer', [
      sliders([0.2, 0.25, 0.3, 0.35, 0.3, 0.2, 0.1, 0.03, 0, 0]),
      mk('beam', 'Throw', { radius: 42, soft: 28, taper: 0.5, aimV: 38, aimH: 270 }),
      mk('cutoff', 'Rear shield', { blend: 'multiply', bearing: 90, edge: 8, soft: 12 }),
    ], { output: { peak: 2500 } }),
    blank: () => docBase('Untitled', [sliders([1, 0.9, 0.7, 0.5, 0.3, 0.15, 0.05, 0.01, 0, 0])]),
    'cone-spot': () => coneDoc('Spot cone', [
      mk('beam', 'Beam', { blend: 'normal', radius: 16, soft: 12, taper: 0.35 }),
      mk('beam', 'Hot core', { radius: 5, soft: 6, taper: 0.4, gain: 0.6 }),
      mk('noise', 'Dust', { blend: 'multiply', scale: 3, contrast: 0.25, seed: 4 }),
    ], { field: 26, start: 6, length: 320, shell: { on: true, threshold: 0.18 }, motion: { strength: 0.4 } }, { output: { peak: 4000 } }),
    'cone-stage': () => coneDoc('Stage beam', [
      mk('beam', 'Beam', { blend: 'normal', radius: 5, soft: 1.5, taper: 0.1 }),
      mk('noise', 'Rays', { blend: 'multiply', scale: 1.2, contrast: 0.55, seed: 9 }),
    ], { field: 8, start: 12, length: 900, dim: 0.3, depth: 0.35, intensity: 1.6, cards: { count: 3 }, shell: { on: true, threshold: 0.3 },
      motion: { type: 'streak', strength: 0.6, a: { tileU: 2, tileV: 1, u: 0.02, v: -0.08 }, b: { tileU: 3, tileV: 1, u: -0.03, v: -0.05 } } }, { output: { peak: 60000 } }),
    'cone-window': () => coneDoc('Window shaft', [
      mk('rect', 'Window', { blend: 'normal', width: 22, height: 15, soft: 0.8, round: 0, skewX: 0, skewY: 0, fade: 0, fadeCurve: 1, fadeReverse: false }),
      mk('rect', 'Mullion', { blend: 'subtract', gain: 2, width: 0.9, height: 16, soft: 0.5, round: 0, skewX: 0, skewY: 0, fade: 0, fadeCurve: 1, fadeReverse: false }),
      mk('rect', 'Transom', { blend: 'subtract', gain: 2, width: 23, height: 0.9, soft: 0.5, round: 0, skewX: 0, skewY: 0, fade: 0, fadeCurve: 1, fadeReverse: false }),
      mk('noise', 'Dirty glass', { blend: 'multiply', scale: 8, contrast: 0.2, seed: 2 }),
    ], { field: 28, spreadMode: 'custom', width: 150, spread: 2, length: 420, dim: 0.2, intensity: 0.45, falloff: SOFT_ENDS,
      shell: { on: true, threshold: 0.4, rings: 6 }, slices: { on: true, count: 20 },
      motion: { type: 'dust', strength: 0.5, space: 'world', world: { tile: 150, fall: 4, sway: 1, motes: 6 }, a: { tileU: 2, tileV: 2, u: 0.01, v: -0.01 }, b: { tileU: 3, tileV: 3, u: -0.008, v: -0.015 } } }),
    'cone-vent': () => coneDoc('Vent slats', [
      mk('vent', 'Vent', { blend: 'normal', count: 6, width: 22, slot: 1.4, gap: 2.6, round: 0.6, lean: 0, soft: 0.4 }),
    ], { field: 28, spreadMode: 'custom', width: 70, spread: 5, length: 240, bearing: 90, intensity: 0.6, falloff: SOFT_ENDS,
      cards: { count: 1 }, shell: { on: true, threshold: 0.4, rings: 6 }, slices: { on: true, count: 12 }, motion: { strength: 0.35 } }),
    'cone-grate': () => coneDoc('Ceiling grate', [
      mk('rect', 'Opening', { blend: 'normal', width: 20, height: 20, soft: 0.6, round: 0, skewX: 0, skewY: 0, fade: 0, fadeCurve: 1, fadeReverse: false }),
      mk('grid', 'Grate', { blend: 'multiply', pitch: 5, open: 0.62, soft: 0.3, shape: 'square', stagger: false }),
    ], { field: 26, spreadMode: 'custom', width: 90, spread: 4, length: 280, intensity: 0.6, falloff: SOFT_ENDS, slices: { on: true, count: 24 },
      motion: { type: 'dust', strength: 0.45 } }),
    'cone-fan': () => coneDoc('Fan guard', [
      mk('beam', 'Opening', { blend: 'normal', radius: 18, soft: 1.5, taper: 0.15 }),
      mk('repeat', 'Blades', { blend: 'multiply', count: 5, sharp: 0.2, inner: 0, outer: 60, fade: 4, phase: 0, mix: 0.92 }),
      mk('beam', 'Hub', { blend: 'subtract', gain: 2, radius: 4, soft: 1, taper: 0 }),
    ], { field: 24, start: 15, length: 300, shell: { on: true, threshold: 0.25 }, slices: { on: true, count: 16 }, motion: { strength: 0.35, spin: 12 } }),
  };

  const FREE_VIEW = { camX: -2.6, camY: 1.6, camZ: 0.7, camYaw: 0.72, camPitch: 0.1, lightX: 0, lightY: 2.2, lightZ: 3, lightPitch: -90, lightYaw: 0, lightRoll: 0 };

  const app = {
    doc: PRESETS.flashlight(),
    comp: null,
    ref: null,
    showRef: false,
    // Light cone state, rebuilt whenever the profile or its cone settings change.
    mask: null, built: null, side: null, noise: null,
    view: {
      // 'ies' authors the profile. 'cone' authors a light cone from the same layers.
      mode: 'ies', play: true, coneSeen: false,
      active: null, sideTab: 'layer', bearing: 0, bearingSnap: 15, bearingLock: false, showPerp: false, applyCone: true, mapExtent: 90, mapDisplay: 'stops', curveScale: 'linear', sliderPlane: 'c0', selectedPoint: 0,
      preview: { mode: 'first', gizmo: 'move', room: 'grey', shadows: true, sourceRadius: 0, material: 'matte', roughness: 0.3, haze: 0.03, ev: 4, fov: 80, yaw: 0, pitch: -0.06, eye: 1.7, offR: 0.18, offU: -0.2, throw: 2.2, roomW: 7, roomH: 3.2, roomD: 8, radius: 16, ambient: 0.4, kelvin: 6500, count: 1, spacing: 1.5, roomLight: true, ...FREE_VIEW },
      trace: null,
    },
    activeLayer() { return app.doc.layers.find((l) => l.id === app.view.active) || null; },
    coneAt(v) {
      if (!app.view.applyCone || app.doc.lightType !== 'spot') return 1;
      return P.coneFactor(P.coneTerms(app.doc.cone), v);
    },
    sliderArray(l) { return app.view.sliderPlane === 'c90' && l.c90 ? l.c90 : l.c0; },
    setBearing(h) {
      const b = Math.round(((h % 360) + 360) % 360 * 10) / 10;
      // In Light cone mode the same handles turn the cards, which changes what gets exported.
      if (app.view.mode === 'cone') { app.doc.lc.bearing = b; $('bearing').value = b; app.changed(); return; }
      app.view.bearing = b; $('bearing').value = b; app.requestDraw(); updateStats();
    },
    dragBearing(h, free) {
      const step = free ? 0 : app.view.bearingSnap;
      app.setBearing(step ? Math.round(h / step) * step : h);
    },
    syncPreviewControls() { previewSyncs.forEach((f) => f()); },
    setGizmo(mode) { app.view.preview.gizmo = mode; renderPreviewControls(); app.requestDraw(); },
    // The preview says when it can't draw the cone as intended, once per reason.
    coneProblem(text) {
      if (!text || text === app.coneNote) return;
      app.coneNote = text;
      // Called while drawing, so the controls are rebuilt afterwards.
      setTimeout(renderPreviewControls, 0);
    },
    setMapReadout(v, h, at) {
      const r = $('map-readout');
      if (v === null || v === undefined) { r.textContent = ''; return; }
      if (app.view.mode === 'cone') {
        if (!app.mask || !app.built || !at) { r.textContent = ''; return; }
        const share = P.cone.sampleMask(app.mask.M, app.mask.size, at[0], at[1]), half = app.built.shape.W0 / 2;
        r.innerHTML = `V <b>${v.toFixed(1)}°</b> H <b>${h.toFixed(1)}°</b> <b>${(share * 100).toFixed(1)}%</b> <b>${(at[0] * half).toFixed(1)}, ${(at[1] * half).toFixed(1)} cm</b> at the opening`;
        return;
      }
      const n = P.sample(app.comp.N, v, h) * app.coneAt(v);
      const cd = n * app.comp.peak, d = app.doc.output.height / 100;
      r.innerHTML = `V <b>${v.toFixed(1)}°</b> H <b>${h.toFixed(1)}°</b> <b>${(n * 100).toFixed(1)}%</b> <b>${fmt(cd)} cd</b> <b>${fmt(cd / (d * d))} lux</b> at ${+d.toFixed(2)} m`;
    },
    changed(fromCanvas) { dirty = true; app.requestDraw(); if (fromCanvas) syncs.forEach((f) => f()); },
    commit() { pushUndo(); renderLayers(); },
    syncInspector(rebuild) { if (rebuild) renderInspector(); else syncs.forEach((f) => f()); },
    requestDraw() { if (!raf) raf = requestAnimationFrame(frame); },
    // The layer a drawn stroke goes on. Other layer types get a new curve seeded from the current slice.
    beginStroke() {
      const active = app.activeLayer();
      if (active && (active.type === 'curve' || active.type === 'sliders')) return active;
      const c = app.comp, seed = [];
      for (let a = 0; a <= 180; a += 1) seed.push({ a, v: P.sample(c.N, a, app.view.bearing), s: 0 });
      const l = mk('curve', 'Drawn curve', { blend: 'normal', gain: c.raw > 0 ? Math.log2(c.raw) : 0, points: P.simplifyCurve(seed, 0.012) });
      app.doc.layers.push(l);
      app.view.active = l.id;
      app.view.sideTab = 'layer';
      updateSegs();
      renderLayers();
      renderInspector();
      status('Added a Drawn curve layer on top, from the current slice. It is the same at every bearing, so mute it to get the stack back.');
      return l;
    },
    removePoint(i) {
      const l = app.activeLayer();
      if (!l || l.points.length <= 2) return;
      l.points.splice(i, 1);
      app.view.selectedPoint = Math.min(i, l.points.length - 1);
      renderInspector(); app.changed(); app.commit();
    },
    mapTable(mode, shade) {
      if (tableMode !== mode) {
        tableMode = mode;
        // 16-bit lookup, so the dim end of the stops scale doesn't band.
        table = new Uint32Array(65536);
        for (let i = 0; i < 65536; i++) {
          const c = shade(i / 65535, mode);
          table[i] = (c[0] & 255) | ((c[1] & 255) << 8) | ((c[2] & 255) << 16);
        }
      }
      return table;
    },
  };
  let previewSyncs = [];
  let raf = 0, dirty = true, syncs = [], tableMode = null, table = null;
  // Each loaded profile gets a session number, and a save location belongs to one session. So
  // undoing back past an Open can't write the old profile over the file that was just opened.
  let sessions = 0;
  const fileHandles = new Map();

  const fmt = (n) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : n >= 10 ? n.toFixed(1) : n.toFixed(2));
  const planeLabel = (symmetry) => ({ axial: '1 plane (radially symmetric)', quadrant: '65 planes (quadrant symmetric)', bilateral: '129 planes (bilateral)', none: '257 planes (asymmetric)' }[symmetry]);
  const fmtLm = (n) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : String(+n.toFixed(2)));

  function status(msg, error) {
    const s = $('status');
    s.textContent = msg;
    s.classList.toggle('error', !!error);
    s.title = msg;
  }

  const undo = [], redo = [];
  // An imported file's candela table and a mask picture never change, so snapshots hold a key to them, not a copy.
  const blobs = new Map(), blobKeys = new WeakMap();
  let nextBlob = 1;
  const snapshot = () => JSON.stringify(app.doc, (k, v) => {
    if (k !== 'data' || !v || (!v.cd && !v.px)) return v;
    if (!blobKeys.has(v)) { blobKeys.set(v, 'b' + nextBlob++); blobs.set(blobKeys.get(v), v); }
    return { key: blobKeys.get(v) };
  });
  let lastSnap = null;

  // Session storage. Everything here is optional: private windows and full disks just skip it.
  const STORE_DOC = 'penumbra.doc', STORE_VIEW = 'penumbra.view';
  const VIEW_KEYS = ['applyCone', 'mapExtent', 'mapDisplay', 'curveScale', 'bearingSnap', 'showPerp', 'mode', 'play', 'coneSeen'];
  let saveTimer = 0;
  function saveSession() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      const view = { preview: app.view.preview };
      for (const k of VIEW_KEYS) view[k] = app.view[k];
      localStorage.setItem(STORE_VIEW, JSON.stringify(view));
      localStorage.setItem(STORE_DOC, JSON.stringify({ ...app.doc, session: undefined }));
    } catch (e) { /* Storage is unavailable or full. */ }
  }
  const queueSave = () => { if (!saveTimer) saveTimer = setTimeout(saveSession, 600); };
  function restoreView() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_VIEW) || 'null');
      if (!saved) return;
      const take = (into, from, keys) => { for (const k of keys) if (typeof from[k] === typeof into[k]) into[k] = from[k]; };
      take(app.view, saved, VIEW_KEYS);
      if (saved.preview) take(app.view.preview, saved.preview, Object.keys(app.view.preview));
    } catch (e) { /* Ignore a damaged entry. */ }
  }
  function savedDoc() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_DOC) || 'null');
      return P.validDoc(d) ? d : null;
    } catch (e) { return null; }
  }
  function pushUndo() {
    const s = snapshot();
    if (s === lastSnap) return;
    if (lastSnap) undo.push(lastSnap);
    if (undo.length > 100) undo.shift();
    redo.length = 0;
    lastSnap = s;
    updateUndo();
    queueSave();
  }
  function restore(s) {
    app.doc = JSON.parse(s, (k, v) => (k === 'data' && v && v.key && !v.cd && !v.px ? blobs.get(v.key) : v));
    app.doc.lc = P.cone.complete(app.doc.lc);
    if (app.view.mode === 'cone') $('bearing').value = app.doc.lc.bearing;
    lastSnap = s;
    if (!app.activeLayer()) app.view.active = app.doc.layers[0].id;
    dirty = true;
    renderAll();
    updateUndo();
    queueSave();
  }
  function updateUndo() {
    $('btn-undo').disabled = !undo.length;
    $('btn-redo').disabled = !redo.length;
  }
  function doUndo() { if (undo.length) { redo.push(lastSnap); restore(undo.pop()); } }
  function doRedo() { if (redo.length) { undo.push(lastSnap); restore(redo.pop()); } }

  // The mask, the meshes and their textures. Fast enough to run on every edit.
  function buildCone() {
    const C = P.cone, lc = app.doc.lc;
    // The light in the engine always applies its spot cone, so the cone always does too. Apply cone
    // only changes what the profile map shows.
    const spot = app.doc.lightType === 'spot' ? app.doc.cone : null;
    // Matching the profile, the cone takes in all of the light, however wide it reaches.
    if (lc.autoField && lc.spreadMode !== 'custom') lc.field = C.autoField(app.doc, app.comp, lc.edgeFade);
    app.mask = P.compositeMask(app.doc, C.MASK, lc.field, spot);
    app.mask.M = C.fadeEdges(app.mask.M, C.MASK, lc.edgeFade);
    app.built = C.build(app.mask.M, C.MASK, lc);
    // The Length chart shows the first card. With cards off it still needs a side view to draw.
    app.side = app.built.bake || C.bakeCards(app.mask.M, C.MASK, { ...lc, cards: { on: true, count: 1, perCard: true, trim: true, texW: 256, texH: 512 } }, app.built.I);
    const m = lc.motion, key = `${m.type}:${m.seed}:${m.size}`;
    if (!app.noise || app.noise.key !== key) app.noise = { key, size: m.size, tex: C.noise(m.type, m.size, m.seed) };
  }

  // Panning noise and flicker need a redraw every frame, but only of the preview.
  let animRaf = 0;
  const animating = () => {
    const m = app.doc.lc.motion;
    return app.view.mode === 'cone' && app.view.play && m.on && (m.strength > 0 || m.flicker > 0 || m.spin !== 0) && app.view.preview.mode !== 'side' && document.visibilityState === 'visible';
  };
  function animate() {
    animRaf = 0;
    if (!preview || !animating()) return;
    if (!raf && !dirty) preview.draw();
    animRaf = requestAnimationFrame(animate);
  }

  function frame() {
    raf = 0;
    const cone = app.view.mode === 'cone';
    if (dirty) {
      app.comp = P.composite(app.doc);
      if (cone) buildCone();
      dirty = false; updateStats(); updateThumb(); updateSliderReadouts();
    }
    map.draw();
    if (cone) length.draw(); else curve.draw();
    if (preview) preview.draw();
    if (!animRaf && animating()) animRaf = requestAnimationFrame(animate);
  }

  function updateStats() {
    if (!app.comp) return;
    if (app.view.mode === 'cone') {
      const b = app.built;
      if (!b) return;
      const s = b.shape, card = b.bake ? ` Card <b>${b.bake.w} × ${b.bake.h}</b>` : '';
      $('stats').innerHTML = `Length <b>${fmt(s.L)} cm</b> Width <b>${fmt(s.W0)} to ${fmt(s.WL)} cm</b> Triangles <b>${b.tris}</b>${card}`;
      $('stats').title = 'What Export cone writes.';
      return;
    }
    const b = app.view.bearing, c = app.comp;
    const beam = P.spread(c.N, b, 0.5), field = P.spread(c.N, b, 0.1);
    const use = app.doc.lightType === 'spot' ? ' on spot cone' : '';
    $('stats').innerHTML = `Beam <b>${beam.toFixed(1)}°</b> Field <b>${field.toFixed(1)}°</b> Peak <b>${fmt(c.peak)} cd</b> Flux <b>${fmt(c.flux)} lm</b>`;
    $('stats').title = `Flux integrates the whole profile, before any crop${use}.`;
  }

  function thumb(canvas, l) {
    const S = 34 * 2;
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext('2d');
    if (P.isAdjustment(l)) {
      // Adjustments have no light of their own, so their thumbnail is their response curve.
      canvas.classList.add('adjust');
      const fn = P.adjustment(l);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= S; x += 2) {
        const y = S - Math.min(Math.pow(fn(Math.pow(x / S, 2.2)), 1 / 2.2), 1) * S;
        if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      return;
    }
    const img = ctx.createImageData(S, S);
    const F = P.layerField(l);
    let max = 0;
    for (let i = 0; i < F.length; i += 3) if (F[i] > max) max = F[i];
    if (max <= 0) max = 1;
    for (let y = 0, p = 0; y < S; y++) {
      for (let x = 0; x < S; x++, p += 4) {
        const dx = x + 0.5 - S / 2, dy = y + 0.5 - S / 2;
        const r = Math.hypot(dx, dy) / (S / 2);
        if (r > 1) continue;
        let h = Math.atan2(dy, -dx) * 180 / Math.PI;
        if (h < 0) h += 360;
        const n = F[Math.min(255, Math.round(r * 128)) + (Math.round((h / 360) * 256) % 256) * 256] / max;
        const c = Math.pow(Math.max(n, 0), 1 / 2.2) * 255;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = c;
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  function updateThumb() {
    const l = app.activeLayer();
    const c = l && document.querySelector(`.layer[data-id="${l.id}"] canvas`);
    if (c) thumb(c, l);
  }

  const BLEND = { normal: 'Normal', add: 'Add', screen: 'Screen', max: 'Max', multiply: 'Multiply', subtract: 'Subtract' };
  const TYPE_LABEL = { sliders: 'Sliders', imported: 'Imported', beam: 'Beam', ring: 'Ring', cutoff: 'Cutoff', rect: 'Rectangle', blinds: 'Blinds', poly: 'Polygon', vent: 'Vent', grid: 'Perforation', image: 'Mask image', repeat: 'Repeat', curve: 'Curve', noise: 'Imperfection', tonecurve: 'Curves', levels: 'Levels', contrast: 'Contrast' };

  function renderLayers() {
    const list = $('layer-list');
    list.replaceChildren();
    app.doc.layers.forEach((l, i) => {
      const iconBtn = (name, label, on, cls) => el('button', { class: 'icon ' + (cls || ''), title: label, 'aria-label': label, type: 'button', onclick: (e) => { e.stopPropagation(); on(); } }, name === 'S' ? 'S' : icon(name));
      const eye = iconBtn('eye', l.enabled ? 'Hide layer' : 'Show layer', () => { l.enabled = !l.enabled; app.changed(); app.commit(); });
      eye.classList.toggle('on', l.enabled);
      const solo = iconBtn('S', 'Solo layer', () => { l.solo = !l.solo; app.changed(); app.commit(); }, 'solo');
      solo.classList.toggle('on', l.solo);
      const up = iconBtn('up', 'Move up', () => moveLayer(i, 1));
      const down = iconBtn('down', 'Move down', () => moveLayer(i, -1));
      const dup = iconBtn('copy', 'Duplicate (Ctrl+D)', () => duplicateLayer(l));
      const del = iconBtn('x', 'Delete (Del)', () => deleteLayer(l));
      up.disabled = i === app.doc.layers.length - 1;
      down.disabled = i === 0;
      del.disabled = app.doc.layers.length === 1;
      const name = el('input', { class: 'layer-name', value: l.name, readonly: true, 'aria-label': 'Layer name. Double-click or press Enter to rename.', spellcheck: 'false',
        onchange: (e) => { l.name = e.target.value; pushUndo(); renderInspector(); },
        onblur: (e) => { e.target.readOnly = true; },
        onkeydown: (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (e.target.readOnly) { e.target.readOnly = false; e.target.select(); } else { e.target.blur(); }
        } });
      const meta = P.isAdjustment(l) ? `Adjustment · ${TYPE_LABEL[l.type]}` : `${TYPE_LABEL[l.type]} · ${BLEND[l.blend || 'normal']}${l.gain ? ` ${l.gain > 0 ? '+' : ''}${(+l.gain).toFixed(1)} EV` : ''}${l.invert ? ' · inverted' : ''}${l.clip ? ' · clipped' : ''}`;
      const cv = el('canvas', { 'aria-hidden': 'true' });
      const li = el('li', { class: 'layer' + (l.id === app.view.active ? ' active' : '') + (l.enabled ? '' : ' muted'), 'data-id': l.id, onclick: () => selectLayer(l.id), ondblclick: (e) => {
        if (e.target.closest('button')) return;
        name.readOnly = false;
        name.focus();
        name.select();
      } },
        eye, cv, el('div', { class: 'layer-text' }, name, el('div', { class: 'layer-meta' }, meta)),
        el('div', { class: 'layer-actions' }, P.isAdjustment(l) ? el('span', { class: 'icon' }) : solo, up, down, dup, del));
      list.append(li);
      thumb(cv, l);
    });
  }

  // Drag a row to reorder. The list shows the top of the stack first, so its rows run opposite to the array.
  function wireLayerDragging() {
    const list = $('layer-list');
    const marker = el('div', { class: 'layer-drop-marker' });
    let drag = null;

    const finish = (commit) => {
      if (!drag) return;
      const { row, moving, slot, id } = drag;
      drag = null;
      row.classList.remove('dragging');
      marker.remove();
      list.classList.remove('reordering');
      if (!moving || !commit || slot === null) return;
      const layers = app.doc.layers;
      const rest = layers.filter((l) => l.id !== id).reverse();
      rest.splice(slot, 0, layers.find((l) => l.id === id));
      const order = rest.reverse();
      if (order.every((l, i) => l === layers[i])) return;
      app.doc.layers = order;
      app.changed();
      app.commit();
    };

    list.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const row = e.target.closest('.layer');
      if (!row || e.target.closest('button') || (e.target.matches('input') && !e.target.readOnly)) return;
      drag = { row, id: +row.dataset.id, x: e.clientX, y: e.clientY, pointer: e.pointerId, moving: false, slot: null };
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      if (!drag.moving) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
        drag.moving = true;
        drag.row.classList.add('dragging');
        list.classList.add('reordering');
        list.append(marker);
      }
      const bounds = list.getBoundingClientRect();
      if (e.clientY < bounds.top + 16) list.scrollTop -= 8;
      if (e.clientY > bounds.bottom - 16) list.scrollTop += 8;
      const rows = [...list.querySelectorAll('.layer')].filter((r) => r !== drag.row).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      drag.slot = rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < e.clientY; }).length;
      const next = rows[drag.slot], last = rows[rows.length - 1];
      const edge = next ? next.getBoundingClientRect().top - 1 : last ? last.getBoundingClientRect().bottom + 1 : bounds.top;
      marker.style.top = `${edge - bounds.top + list.scrollTop}px`;
    });
    window.addEventListener('pointerup', () => finish(true));
    window.addEventListener('pointercancel', () => finish(false));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
  }

  function selectLayer(id) {
    if (app.view.sideTab !== 'layer') { app.view.sideTab = 'layer'; updateSegs(); renderInspector(); }
    if (app.view.active === id) return;
    app.view.active = id;
    app.view.selectedPoint = 0;
    // Toggle in place so a click on the name field keeps its focus for renaming.
    document.querySelectorAll('.layer').forEach((n) => n.classList.toggle('active', +n.dataset.id === id));
    renderInspector(); app.requestDraw();
  }
  function moveLayer(i, d) {
    const a = app.doc.layers;
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    app.changed(); app.commit();
  }
  function duplicateLayer(l) {
    const c = JSON.parse(JSON.stringify(l));
    c.id = nextId++;
    if (l.data) c.data = l.data;
    c.name = l.name + ' copy';
    app.doc.layers.splice(app.doc.layers.indexOf(l) + 1, 0, c);
    app.view.active = c.id;
    app.changed(); app.commit(); renderInspector();
  }
  function deleteLayer(l) {
    if (app.doc.layers.length === 1) return;
    const i = app.doc.layers.indexOf(l);
    app.doc.layers.splice(i, 1);
    app.view.active = app.doc.layers[Math.max(0, i - 1)].id;
    app.changed(); app.commit(); renderInspector();
  }

  // A labelled slider with a typed value. Range edits go live; commit happens on release.
  // soft is for settings that change how the result is drawn but not what gets built.
  function row(parent, label, obj, key, min, max, step, onInput, soft) {
    const scale = 1;
    const range = el('input', { type: 'range', min, max, step, 'aria-label': label });
    const num = el('input', { type: 'number', class: 'num', min, max, step: 'any', 'aria-label': label + ' value' });
    const sync = () => { const v = obj[key] * scale; range.value = v; if (document.activeElement !== num) num.value = +(+v).toFixed(3); };
    const set = (v) => { obj[key] = v; if (onInput) onInput(v); if (soft) app.requestDraw(); else app.changed(); };
    range.addEventListener('input', () => { set(+range.value); num.value = +(+range.value).toFixed(3); });
    range.addEventListener('change', () => app.commit());
    num.addEventListener('input', () => { if (num.value !== '' && Number.isFinite(+num.value)) { set(+num.value); range.value = num.value; } });
    num.addEventListener('change', () => { if (num.value === '') sync(); app.commit(); });
    sync();
    syncs.push(sync);
    parent.append(el('div', { class: 'row' }, el('label', {}, label), range, num));
  }

  function selectRow(parent, label, value, options, onChange) {
    const s = el('select', { 'aria-label': label, onchange: (e) => onChange(e.target.value) },
      ...Object.entries(options).map(([k, v]) => el('option', { value: k, selected: k === value }, v)));
    parent.append(el('div', { class: 'row simple' }, el('label', {}, label), s));
  }

  function checkRow(parent, label, value, onChange) {
    parent.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: value, onchange: (e) => onChange(e.target.checked) }), label));
  }

  let sliderReadouts = [];
  function updateSliderReadouts() {
    sliderReadouts.forEach((f) => f());
  }

  function renderSliders(box, l) {
    const planeSeg = el('div', { class: 'seg plane-tabs' });
    for (const [k, s] of [['c0', 'C0-180'], ['c90', 'C90-270']]) {
      planeSeg.append(el('button', { class: app.view.sliderPlane === k ? 'on' : '', type: 'button', onclick: () => { app.view.sliderPlane = k; renderInspector(); app.requestDraw(); } }, s));
    }
    box.append(planeSeg);
    if (app.view.sliderPlane === 'c90' && !l.c90) {
      box.append(el('p', { class: 'hint' }, 'C90-270 is blank, so this plane follows C0-180 and the light stays symmetric.'));
      box.append(el('div', { class: 'btn-row' }, el('button', { type: 'button', onclick: () => { l.c90 = [...l.c0]; app.changed(); app.commit(); renderInspector(); } }, 'Start from C0-180')));
    } else {
      const arr = app.view.sliderPlane === 'c90' ? l.c90 : l.c0;
      arr.forEach((_, i) => {
        const a = i * (l.step || 10);
        const range = el('input', { type: 'range', min: 0, max: 100, step: 0.1, 'aria-label': `${a} degrees percent` });
        const num = el('input', { type: 'number', class: 'num', min: 0, step: 'any', 'aria-label': `${a} degrees candela` });
        const vals = el('div', { class: 'slider-values' });
        const refresh = () => {
          const pct = arr[i] * 100;
          range.value = pct;
          const peak = app.comp ? app.comp.peak : 0, raw = app.comp ? app.comp.raw || 1 : 1;
          const cd = (arr[i] / raw) * peak;
          if (document.activeElement !== num) num.value = +cd.toFixed(1);
          const h = app.doc.output.height / 100;
          // Says when the spot cone is removing this angle's light, which is otherwise a silent no-op.
          const keep = app.doc.lightType === 'spot' ? P.coneFactor(P.coneTerms(app.doc.cone), a) : 1;
          vals.replaceChildren(el('span', {}, `${pct.toFixed(1)} %`),
            keep < 0.995 ? el('span', { class: 'cone-warn' }, keep <= 0 ? 'past cone' : `cone ${Math.round(keep * 100)}%`) : '',
            el('span', {}, `${fmt(cd / (h * h))} lux`));
        };
        range.addEventListener('input', () => { arr[i] = +range.value / 100; refresh(); app.changed(); });
        range.addEventListener('change', () => app.commit());
        num.addEventListener('input', () => {
          if (num.value === '' || !Number.isFinite(+num.value) || !app.comp) return;
          arr[i] = Math.min(1, Math.max(0, ((+num.value / app.comp.peak) * (app.comp.raw || 1))));
          refresh(); app.changed();
        });
        num.addEventListener('change', () => app.commit());
        refresh();
        sliderReadouts.push(refresh);
        syncs.push(refresh);
        box.append(el('div', { class: 'slider-row' }, el('span', { class: 'deg' }, `${a}°`), range, num, el('span'), vals));
      });
      if (app.view.sliderPlane === 'c90') {
        box.append(el('div', { class: 'btn-row' }, el('button', { type: 'button', onclick: () => { l.c90 = null; app.changed(); app.commit(); renderInspector(); } }, 'Clear C90-270')));
      }
    }
    row(box, 'Spikes', l, 'spikes', 0, 1, 0.01);
    box.append(el('div', { class: 'btn-row' },
      el('button', { type: 'button', onclick: () => { const reset = (a) => a.map((_, i) => Math.max(0, 1 - i / (a.length - 1))); l.c0 = reset(l.c0); if (l.c90) l.c90 = reset(l.c90); l.spikes = 0; app.changed(); app.commit(); renderInspector(); } }, 'Reset'),
      el('button', { type: 'button', onclick: () => surprise(l) }, 'Surprise me')));
    const extended = l.c0.length > 10;
    checkRow(box, 'Sliders to 180°, for point lights', extended, (on) => {
      const resize = (a) => (on ? [...a, ...new Array(9).fill(0)] : a.slice(0, 10));
      l.c0 = resize(l.c0);
      if (l.c90) l.c90 = resize(l.c90);
      if (on) { app.view.mapExtent = 180; updateSegs(); }
      app.changed(); app.commit(); renderInspector();
    });
  }

  function surprise(l) {
    const roll = (a) => a.map((_, i) => {
      const fall = Math.max(0, 1 - i / (a.length - 1));
      return Math.round(Math.min(1, Math.random() * Math.random() + fall * 0.35) * fall * 1000) / 1000;
    });
    l.c0 = roll(l.c0);
    if (l.c90) l.c90 = roll(l.c90);
    l.seed = Math.floor(Math.random() * 1000);
    app.changed(); app.commit(); renderInspector();
  }

  function renderCurve(box, l) {
    box.append(el('p', { class: 'hint' }, 'Drag on the slice to draw. Drag a point to move it, double-click to add one and right-click to remove it. Sharp sets how hard the edge after a point is.'));
    const tb = el('tbody');
    l.points.forEach((p, i) => {
      const cell = (key, min, max) => {
        const n = el('input', { type: 'number', class: 'num', min, max, step: 'any', value: +(p[key] || 0).toFixed(3), 'aria-label': `Point ${i + 1} ${key}` });
        n.addEventListener('focus', () => { app.view.selectedPoint = i; tb.querySelectorAll('tr').forEach((t, j) => t.classList.toggle('sel', j === i)); app.requestDraw(); });
        n.addEventListener('input', () => {
          if (n.value === '' || !Number.isFinite(+n.value)) return;
          p[key] = Math.max(min, Math.min(max, +n.value));
          app.changed();
        });
        n.addEventListener('change', () => { l.points.sort((a, b) => a.a - b.a); renderInspector(); app.commit(); });
        // Keeps the table in step while a point is dragged on the slice.
        syncs.push(() => { if (document.activeElement !== n) n.value = +(p[key] || 0).toFixed(3); });
        return el('td', {}, n);
      };
      tb.append(el('tr', { class: app.view.selectedPoint === i ? 'sel' : '' }, cell('a', 0, 180), cell('v', 0, 1), cell('s', 0, 1),
        el('td', {}, el('button', { class: 'icon', type: 'button', title: 'Remove point', 'aria-label': `Remove point ${i + 1}`, disabled: l.points.length <= 2, onclick: () => app.removePoint(i) }, icon('x')))));
    });
    box.append(el('table', { class: 'points' }, el('thead', {}, el('tr', {}, el('th', {}, 'Angle °'), el('th', {}, 'Value'), el('th', {}, 'Sharp'), el('th'))), tb));
  }

  const FIELDS = {
    beam: [['Edge angle', 'radius', 0.5, 180, 0.1], ['Softness', 'soft', 0, 60, 0.1], ['Taper', 'taper', 0, 1, 0.01]],
    ring: [['Radius', 'radius', 0, 180, 0.1], ['Width', 'width', 0, 60, 0.1], ['Softness', 'soft', 0, 30, 0.1]],
    cutoff: [['Bearing', 'bearing', 0, 360, 0.5], ['Edge', 'edge', -90, 180, 0.1], ['Softness', 'soft', 0, 60, 0.1]],
    rect: [['Half width', 'width', 0.5, 85, 0.1], ['Half height', 'height', 0.5, 85, 0.1], ['Softness', 'soft', 0, 30, 0.1], ['Corner round', 'round', 0, 1, 0.01],
      ['Skew X', 'skewX', -60, 60, 0.5], ['Skew Y', 'skewY', -60, 60, 0.5], ['Fade (°)', 'fade', 0, 60, 0.1], ['Fade curve', 'fadeCurve', 0.2, 5, 0.01]],
    blinds: [['Spacing', 'period', 0.5, 45, 0.1], ['Open', 'open', 0, 1, 0.01], ['Softness', 'soft', 0, 10, 0.05], ['Phase', 'phase', 0, 1, 0.01]],
    poly: [['Sides', 'sides', 3, 12, 1], ['Corner angle', 'radius', 0.5, 85, 0.1], ['Star', 'star', 0, 0.95, 0.01], ['Softness', 'soft', 0, 30, 0.1]],
    vent: [['Slots', 'count', 1, 24, 1], ['Half width', 'width', 0.5, 85, 0.1], ['Slot half height', 'slot', 0.1, 20, 0.05], ['Gap', 'gap', 0, 30, 0.05], ['Corner round', 'round', 0, 1, 0.01], ['Lean', 'lean', -60, 60, 0.5], ['Softness', 'soft', 0, 10, 0.05]],
    grid: [['Spacing', 'pitch', 0.5, 45, 0.1], ['Open', 'open', 0.02, 1, 0.01], ['Softness', 'soft', 0, 10, 0.05]],
    image: [['Half width', 'size', 0.5, 85, 0.1], ['Cut', 'cut', 0, 0.95, 0.005], ['Tidy (px)', 'tidy', 0, 40, 1], ['Smooth (px)', 'smooth', 0, 12, 1], ['Blur', 'blur', 0, 40, 1]],
    repeat: [['Count', 'count', 1, 48, 1], ['Sharpness', 'sharp', 0, 1, 0.01], ['Inner', 'inner', 0, 180, 0.5], ['Outer', 'outer', 0, 180, 0.5], ['Outer fade', 'fade', 0, 40, 0.5], ['Phase', 'phase', 0, 360, 0.5]],
    noise: [['Scale', 'scale', 0.5, 45, 0.1], ['Contrast', 'contrast', 0, 1, 0.01], ['Seed', 'seed', 1, 999, 1]],
    levels: [['In black', 'inBlack', 0, 1, 0.005], ['In white', 'inWhite', 0, 1, 0.005], ['Gamma', 'gamma', 0.1, 5, 0.01], ['Out black', 'outBlack', 0, 1, 0.005], ['Out white', 'outWhite', 0, 1, 0.005]],
    contrast: [['Amount', 'amount', -1, 1, 0.01], ['Pivot', 'pivot', 0.01, 1, 0.01]],
  };

  // Input to output graph for a Curves layer. Click to add a point, drag to move, right-click to remove.
  function renderToneCurve(box, l) {
    const canvas = el('canvas', { class: 'tone-curve', 'aria-label': 'Input to output curve. Click to add a point and drag to move it.' });
    box.append(canvas, el('p', { class: 'hint' }, 'Click to add a point, drag to move it and right-click to remove it. Both axes are in display gamma, relative to the peak of the layers below.'));
    const PAD = 6;
    const dpr = () => window.devicePixelRatio || 1;
    let drag = -1;
    const draw = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      const d = dpr();
      canvas.width = Math.round(r.width * d);
      canvas.height = Math.round(r.height * d);
      const ctx = canvas.getContext('2d');
      const W = canvas.width, H = canvas.height, p = PAD * d;
      const sx = (a) => p + a * (W - 2 * p), sy = (v) => H - p - v * (H - 2 * p);
      ctx.fillStyle = '#09090a';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = d;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        ctx.moveTo(sx(i / 4), sy(0)); ctx.lineTo(sx(i / 4), sy(1));
        ctx.moveTo(sx(0), sy(i / 4)); ctx.lineTo(sx(1), sy(i / 4));
      }
      ctx.moveTo(sx(0), sy(0)); ctx.lineTo(sx(1), sy(1));
      ctx.stroke();
      const T = P.curveTable(l.points.map((q) => ({ a: q.a * 180, v: q.v, s: 0 })), false);
      ctx.strokeStyle = '#f0b35a';
      ctx.lineWidth = 1.5 * d;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const a = i / 200, y = sy(Math.min(T[Math.round(a * 1800)], 1));
        if (i) ctx.lineTo(sx(a), y); else ctx.moveTo(sx(a), y);
      }
      ctx.stroke();
      l.points.forEach((q, i) => {
        ctx.fillStyle = i === drag ? '#f0b35a' : '#fff';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = d;
        ctx.beginPath(); ctx.arc(sx(q.a), sy(q.v), 4.5 * d, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    };
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      const clamp01 = (n) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
      return [clamp01((e.clientX - r.left - PAD) / (r.width - 2 * PAD)), clamp01(1 - (e.clientY - r.top - PAD) / (r.height - 2 * PAD))];
    };
    const nearest = (e) => {
      const r = canvas.getBoundingClientRect();
      return l.points.findIndex((q) => Math.hypot(PAD + q.a * (r.width - 2 * PAD) - (e.clientX - r.left), r.height - PAD - q.v * (r.height - 2 * PAD) - (e.clientY - r.top)) < 9);
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      const hit = nearest(e);
      if (e.button === 2) {
        if (hit >= 0 && l.points.length > 2) { l.points.splice(hit, 1); app.changed(); app.commit(); draw(); }
        return;
      }
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      if (hit >= 0) {
        drag = hit;
      } else {
        const [a, v] = at(e);
        l.points.push({ a, v });
        l.points.sort((p, q) => p.a - q.a);
        drag = l.points.findIndex((q) => q.a === a && q.v === v);
        app.changed();
      }
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag < 0) return;
      const [a, v] = at(e);
      const before = l.points[drag - 1], after = l.points[drag + 1];
      let next = a;
      if (before) next = Math.max(next, before.a + 0.002);
      if (after) next = Math.min(next, after.a - 0.002);
      l.points[drag].a = next;
      l.points[drag].v = v;
      app.changed();
      draw();
    });
    const release = () => { if (drag >= 0) { drag = -1; app.commit(); draw(); } };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    requestAnimationFrame(draw);
    syncs.push(draw);
    const preset = (label, kind, title) => el('button', { type: 'button', title, onclick: () => {
      l.points = P.viewCurve(kind);
      app.changed(); app.commit(); renderInspector();
    } }, label);
    box.append(el('h3', { class: 'subhead' }, 'Match a map view'),
      el('div', { class: 'btn-row' },
        preset('Stops look in Linear', 'stops-in-linear', 'Makes the Linear view look the way the Stops view looks now'),
        preset('Linear look in Stops', 'linear-in-stops', 'Makes the Stops view look the way the Linear view looks now')),
      el('p', { class: 'hint' }, 'Keep this layer on top of the stack. Turn off Apply cone for an exact match, because the cone is drawn over both views.'));
  }

  function resetAdjustment(l) {
    const fresh = FACTORY[l.type]();
    const { id, name, enabled, solo, mix, ...settings } = fresh;
    Object.assign(l, settings);
    app.changed();
    app.commit();
    renderInspector();
  }

  function renderInspector() {
    syncs = [];
    sliderReadouts = [];
    const box = $('inspector');
    box.replaceChildren();
    if (app.view.sideTab === 'output') {
      $('inspector-title').textContent = '';
      renderOutput(box);
      return;
    }
    if (CONE_TABS[app.view.sideTab]) {
      $('inspector-title').textContent = '';
      CONE_TABS[app.view.sideTab](box);
      return;
    }
    const l = app.activeLayer();
    if (!l) return;
    $('inspector-title').textContent = l.name;

    if (P.isAdjustment(l)) {
      if (l.type === 'tonecurve') renderToneCurve(box, l);
      for (const [label, key, a, b, c] of FIELDS[l.type] || []) row(box, label, l, key, a, b, c);
      if (l.type === 'levels') box.append(el('p', { class: 'hint' }, 'In and out values are in display gamma, relative to the peak of the layers below.'));
      if (l.type === 'contrast') box.append(el('p', { class: 'hint' }, 'Spreads light in stops around the pivot, which is a share of the peak of the layers below.'));
      row(box, 'Mix', l, 'mix', 0, 1, 0.01);
      box.append(el('div', { class: 'btn-row' }, el('button', { type: 'button', onclick: () => resetAdjustment(l) }, 'Reset')));
      return;
    }

    if (l.type === 'sliders') renderSliders(box, l);
    if (l.type === 'curve') renderCurve(box, l);
    if (l.type === 'imported') box.append(el('p', { class: 'hint' }, `${l.data.h.length} horizontal and ${l.data.v.length} vertical angles, from ${l.source || 'an IES file'}. Add layers above it to rework it non-destructively.`));
    for (const [label, key, a, b, c] of FIELDS[l.type] || []) row(box, label, l, key, a, b, c);
    if (l.type === 'image') {
      checkRow(box, 'Flip left to right', !!l.flip, (v) => { l.flip = v; app.changed(); app.commit(); });
      box.append(el('div', { class: 'btn-row' },
        el('button', { type: 'button', title: 'Find the grey level that best splits this picture into open and blocked', onclick: () => {
          l.cut = P.autoCut(P.maskBytes(l.data)); if (!l.tidy) l.tidy = 8; if (!l.smooth) l.smooth = 2;
          app.changed(); app.commit(); renderInspector();
        } }, 'Clean up automatically'),
        el('button', { type: 'button', title: 'Use the picture\'s own greys, untouched', onclick: () => { l.cut = 0; app.changed(); app.commit(); renderInspector(); } }, 'Keep greys')));
      box.append(el('p', { class: 'hint' }, `${l.source || 'A picture'}, ${l.data.w} × ${l.data.h}. White lets light through and black blocks it. Half width is the angle from its middle to its side edge. Cut turns a photo into a clean opening: brighter than Cut is open, darker is blocked, and 0 keeps the picture's greys. Tidy drops bright specks and slivers and fills dark specks smaller than that many pixels. Smooth rounds the outline, and Blur softens it.`));
    }
    if (l.type === 'grid') {
      selectRow(box, 'Holes', l.shape || 'round', { round: 'Round', square: 'Square', diamond: 'Diamond' }, (v) => { l.shape = v; app.changed(); app.commit(); });
      checkRow(box, 'Stagger every other row', !!l.stagger, (v) => { l.stagger = v; app.changed(); app.commit(); });
    }
    if (l.type === 'poly') box.append(el('p', { class: 'hint' }, 'Corner angle is how far off axis the corners sit. Star pulls the middle of each side inward.'));
    if (l.type === 'vent') box.append(el('p', { class: 'hint' }, 'A bank of slots stacked across the layer. Lean slides each slot into a parallelogram. Roll turns the whole bank.'));
    if (l.type === 'rect') {
      checkRow(box, 'Fade the other way: bright edges, darker middle', !!l.fadeReverse, (v) => { l.fadeReverse = v; app.changed(); app.commit(); });
      box.append(el('p', { class: 'hint' }, 'Fade eases the light in from the edges over that many degrees, rounding off into the corners. Fade curve shapes it: below 1 rises fast, above 1 holds back longer.'));
    }

    box.append(el('h3', { class: 'subhead' }, 'Compositing'));
    selectRow(box, 'Blend', l.blend || 'normal', BLEND, (v) => { l.blend = v; app.changed(); app.commit(); renderInspector(); });
    row(box, 'Gain (EV)', l, 'gain', -8, 4, 0.1);
    row(box, 'Mix', l, 'mix', 0, 1, 0.01);
    if (l.blend === 'multiply') {
      if (l.depth === undefined) l.depth = P.FULL_DEPTH;
      row(box, 'Depth (EV)', l, 'depth', 0.5, P.FULL_DEPTH, 0.1);
      box.append(el('p', { class: 'hint' }, `How many stops the darkest part of this layer takes away, with soft edges easing off in stops. ${P.FULL_DEPTH} is a plain multiply, all the way to black.`));
    }
    checkRow(box, 'Invert: dark where the layer is bright', !!l.invert, (v) => { l.invert = v; app.changed(); app.commit(); });
    if (app.doc.layers.indexOf(l) > 0) {
      checkRow(box, 'Clip to the layer below', l.clip, (v) => { l.clip = v; app.changed(); app.commit(); });
    }
    if (l.type !== 'noise') {
      box.append(el('h3', { class: 'subhead' }, 'Placement'));
      row(box, 'Aim V', l, 'aimV', 0, 180, 0.1);
      row(box, 'Aim H', l, 'aimH', 0, 360, 0.5);
      row(box, 'Roll', l, 'roll', -180, 180, 0.5);
      row(box, 'Squash', l, 'squash', 0.1, 3, 0.01);
    }
  }

  const FALLOFFS = {
    'Ease out': [{ a: 0, v: 0, s: 0 }, { a: 0.04, v: 1, s: 0 }, { a: 0.55, v: 0.42, s: 0 }, { a: 1, v: 0, s: 0 }],
    'Soft ends': SOFT_ENDS,
    Linear: [{ a: 0, v: 1, s: 0 }, { a: 1, v: 0, s: 0 }],
    'Hot start': [{ a: 0, v: 1, s: 0 }, { a: 0.15, v: 0.35, s: 0 }, { a: 0.5, v: 0.12, s: 0 }, { a: 1, v: 0, s: 0 }],
    Hold: [{ a: 0, v: 0, s: 0 }, { a: 0.03, v: 1, s: 0 }, { a: 0.75, v: 0.9, s: 0 }, { a: 1, v: 0, s: 0 }],
  };
  const sub = (box, text) => box.append(el('h3', { class: 'subhead' }, text));
  const hint = (box, text) => box.append(el('p', { class: 'hint' }, text));
  // A setting whose change alters which other settings show.
  const rebuilt = () => { app.changed(); app.commit(); renderInspector(); };

  function renderBeam(box) {
    const lc = app.doc.lc, C = P.cone;
    sub(box, 'Shape');
    selectRow(box, 'Spread', lc.spreadMode, { profile: 'Match the profile', custom: 'Custom' }, (v) => {
      // Carries the current outline across, so switching doesn't jump.
      const s = C.shape(lc);
      if (v === 'custom') { lc.width = +s.W0.toFixed(1); lc.spread = +((Math.atan(s.tanS) * 180) / Math.PI).toFixed(1); }
      lc.spreadMode = v;
      rebuilt();
    });
    if (lc.spreadMode !== 'custom') {
      checkRow(box, 'Field follows the light, out to where it fades to 1%', lc.autoField, (v) => { lc.autoField = v; app.changed(); app.commit(); renderInspector(); });
    }
    // Setting the field by hand stops it following the light.
    row(box, 'Field (°)', lc, 'field', 3, 80, 0.5, () => { if (lc.autoField && lc.spreadMode !== 'custom') { lc.autoField = false; renderInspector(); } });
    if (lc.spreadMode === 'custom') {
      row(box, 'Width (cm)', lc, 'width', 1, 1000, 1);
      row(box, 'Spread (°)', lc, 'spread', 0, 60, 0.1);
    } else {
      row(box, 'Start (cm)', lc, 'start', 0.5, 200, 0.5);
    }
    row(box, 'Length (cm)', lc, 'length', 10, 2000, 1);
    const size = el('p', { class: 'stat' });
    const showSize = () => { const s = C.shape(lc); size.innerHTML = `Opening <b>${fmt(s.W0)} cm</b> wide, far end <b>${fmt(s.WL)} cm</b>.`; };
    showSize(); syncs.push(showSize);
    box.append(size);
    hint(box, lc.spreadMode === 'custom'
      ? 'Field sets how much of the light the mask square covers. Width is that square at the opening, and Spread is how fast it grows. Zero spread is a parallel shaft, like sun through a window.'
      : 'The cone leaves the light at the angles the profile has, so it matches the light it sits on. Field is the angle at the mask\'s edge: while it follows the light, it takes in everything the light reaches. Start is how far from the light the cone begins.');

    sub(box, 'Brightness');
    row(box, 'Dimming', lc, 'dim', 0, 1, 0.01);
    row(box, 'Look-through', lc, 'depth', 0, 1, 0.01);
    box.append(el('div', { class: 'btn-row' }, ...Object.entries(FALLOFFS).map(([name, pts]) => el('button', { type: 'button', onclick: () => {
      lc.falloff = pts.map((q) => ({ ...q }));
      app.changed(); app.commit();
    } }, name))));
    hint(box, 'The buttons set the falloff along the length, which you can also drag on the Length chart. Dimming is how much a widening beam thins out: 1 is what real haze does. Look-through is how much of the beam a card sees through: 1 is the whole beam, 0 only the slice down its middle, which keeps streaks crisp.');

    sub(box, 'Material');
    row(box, 'Intensity', lc, 'intensity', 0, 8, 0.01, null, true);
    row(box, 'Facing fade', lc, 'facing', 0, 8, 0.05, null, true);
    row(box, 'Depth fade', lc, 'depthFade', 0, 200, 1, null, true);
    row(box, 'Camera fade', lc, 'nearFade', 0, 400, 1, null, true);
    hint(box, 'These go into the material recipe and drive the preview. Facing fade hides surfaces seen edge on. Depth fade softens where the cone meets the room, and Camera fade lets the camera pass through it. Both are in centimetres.');
    row(box, 'View fade (°)', lc, 'viewFade', 0, 89, 0.5, null, true);
    row(box, 'View softness (°)', lc, 'viewSoft', 0, 90, 0.5, null, true);
    hint(box, 'Looking along the beam, from behind the light or up into it, cards and shell stack into a bright blob. They are gone within View fade of the beam\'s axis and come back over View softness past it. Slices are left alone, since they carry the look from there.');
    row(box, 'Edge fade', lc, 'edgeFade', 0, 1, 0.01);
    hint(box, 'Rounds the opening and fades it toward its rim, as a share of the radius, so the cone has no hard outline down its sides. It goes into the textures. 0 turns it off.');
  }

  function renderMotion(box) {
    const m = app.doc.lc.motion;
    checkRow(box, 'Play in the preview', app.view.play, (v) => { app.view.play = v; renderPreviewControls(); app.requestDraw(); });
    checkRow(box, 'Panning noise and flicker', m.on, (v) => { m.on = v; rebuilt(); });
    if (!m.on) { hint(box, 'The cone is still. Turn this on to pan a tiling texture across it and to make it waver.'); return; }
    selectRow(box, 'Texture', m.type, { cloud: 'Cloud', streak: 'Streaks along the beam', dust: 'Dust specks' }, (v) => { m.type = v; rebuilt(); });
    const thumb = el('canvas', { class: 'noise-thumb', 'aria-hidden': 'true' });
    box.append(thumb);
    const paint = () => {
      const n = app.noise;
      if (!n || thumb.dataset.key === n.key) return;
      thumb.dataset.key = n.key;
      thumb.width = n.size * 2; thumb.height = n.size / 2;
      const ctx = thumb.getContext('2d'), img = ctx.createImageData(thumb.width, thumb.height);
      for (let y = 0, o = 0; y < thumb.height; y++) for (let x = 0; x < thumb.width; x++, o += 4) {
        img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.pow(n.tex[(x % n.size) + y * n.size], 1 / 2.2) * 255;
        img.data[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    };
    paint(); syncs.push(paint); sliderReadouts.push(paint);
    row(box, 'Seed', m, 'seed', 1, 99, 1);
    selectRow(box, 'Size', String(m.size), { 128: '128 × 128', 256: '256 × 256', 512: '512 × 512' }, (v) => { m.size = +v; rebuilt(); });
    row(box, 'Strength', m, 'strength', 0, 1, 0.01, null, true);
    selectRow(box, 'Moves', m.space, { beam: 'Along the beam', world: 'In the world: dust sinking through it' }, (v) => {
      m.space = v;
      // Specks read as dust. Cloud and streaks read as haze, so the switch picks the texture that fits.
      if (v === 'world' && m.type !== 'dust') m.type = 'dust';
      rebuilt();
    });
    if (m.space === 'world') {
      sub(box, 'Dust in the air');
      row(box, 'Tile size (cm)', m.world, 'tile', 10, 600, 1, null, true);
      row(box, 'Fall (cm/s)', m.world, 'fall', -30, 30, 0.1, null, true);
      row(box, 'Sway (cm/s)', m.world, 'sway', -15, 15, 0.1, null, true);
      if (m.type === 'dust') row(box, 'Mote glint', m.world, 'motes', 0, 20, 0.1, null, true);
      hint(box, 'The noise is read from where the cone is in the world, not from its UVs. The dust hangs in the air and sinks straight down whichever way the beam points, and it stays put when the cone or the camera moves. Tile size is how big one repeat is. A negative Fall rises, like heat or embers. Mote glint is how much brighter than the haze the specks are. They are small, so they show close up and melt into haze from across the room.');
    } else {
      for (const [key, name] of [['a', 'Layer A'], ['b', 'Layer B']]) {
        sub(box, name);
        row(box, 'Tile across', m[key], 'tileU', 1, 8, 1, null, true);
        row(box, 'Tile along', m[key], 'tileV', 0.25, 8, 0.25, null, true);
        row(box, 'Drift across', m[key], 'u', -0.5, 0.5, 0.005, null, true);
        row(box, 'Drift along', m[key], 'v', -0.5, 0.5, 0.005, null, true);
      }
    }
    sub(box, 'Flicker');
    row(box, 'Amount', m, 'flicker', 0, 1, 0.01, null, true);
    row(box, 'Speed', m, 'flickerSpeed', 0.5, 40, 0.5, null, true);
    sub(box, 'Spin');
    row(box, 'Turns a minute', m, 'spin', -120, 120, 0.5, null, true);
    hint(box, 'Turns the whole light about its beam: fan blades, a rotating beacon, a gobo wheel. The profile turns too, so the pattern on the floor follows the cone.');
    if (m.space !== 'world') hint(box, 'The two layers read the same texture at different sizes and speeds, and multiply. That breaks up the repeat, so it reads as drifting haze. Drift is in tiles per second, and a negative Drift along moves away from the light. Keep Tile across whole so a shell has no seam.');
  }

  function renderBuild(box) {
    const lc = app.doc.lc;
    sub(box, 'Cards');
    checkRow(box, 'Flat cards through the beam', lc.cards.on, (v) => { lc.cards.on = v; rebuilt(); });
    if (lc.cards.on) {
      row(box, 'Cards', lc.cards, 'count', 1, 8, 1);
      row(box, 'Gain', lc.cards, 'gain', 0, 4, 0.01);
      checkRow(box, 'With one card, turn it to face the camera', lc.cards.billboard, (v) => { lc.cards.billboard = v; app.requestDraw(); app.commit(); });
      checkRow(box, 'Each card shows its own side of the beam', lc.cards.perCard, (v) => { lc.cards.perCard = v; app.changed(); app.commit(); });
      checkRow(box, 'Trim cards to the beam', lc.cards.trim, (v) => { lc.cards.trim = v; app.changed(); app.commit(); });
      selectRow(box, 'Texture', `${lc.cards.texW}x${lc.cards.texH}`, { '256x512': '256 × 512', '512x512': '512 × 512', '512x1024': '512 × 1024', '1024x1024': '1024 × 1024', '1024x2048': '1024 × 2048', '2048x2048': '2048 × 2048' }, (v) => {
        [lc.cards.texW, lc.cards.texH] = v.split('x').map(Number);
        app.changed(); app.commit();
      });
      hint(box, 'Turn the cards with the Card handles on the mask. With one projection per card, the texture holds them side by side, so an uneven beam reads right from every side.');
    }
    sub(box, 'Shell');
    checkRow(box, 'A skin around the mask\'s outline', lc.shell.on, (v) => { lc.shell.on = v; rebuilt(); });
    if (lc.shell.on) {
      row(box, 'Gain', lc.shell, 'gain', 0, 4, 0.01);
      row(box, 'Outline at', lc.shell, 'threshold', 0.02, 0.95, 0.01);
      row(box, 'Merge', lc.shell, 'merge', 0, 1, 0.01);
      row(box, 'Detail', lc.shell, 'detail', 0, 1, 0.01);
      row(box, 'Rings', lc.shell, 'rings', 1, 32, 1);
      checkRow(box, 'Walls inside holes too', lc.shell.holes, (v) => { lc.shell.holes = v; app.changed(); app.commit(); });
      const loops = el('p', { class: 'stat' });
      const count = () => {
        const all = app.built ? app.built.loops : [];
        const used = all.filter((l) => lc.shell.holes || !l.hole).length;
        loops.innerHTML = `<b>${used}</b> ${used === 1 ? 'outline' : 'outlines'}, drawn in blue on the mask.${all.length >= 48 ? ' That is the most a shell takes: raise Merge or use slices.' : ''}`;
      };
      count(); syncs.push(count); sliderReadouts.push(count);
      box.append(loops);
      hint(box, 'Outline at is the brightness the skin follows, as a share of the peak. At zero merge, every opening in the mask gets its own shaft. Raise Merge to wrap neighbours in one skin.');
    }
    sub(box, 'Slices');
    checkRow(box, 'Planes across the beam', lc.slices.on, (v) => { lc.slices.on = v; rebuilt(); });
    if (lc.slices.on) {
      row(box, 'Slices', lc.slices, 'count', 2, 64, 1);
      row(box, 'Gain', lc.slices, 'gain', 0, 4, 0.01);
      hint(box, 'Each slice shows the mask. They carry the look when the camera looks along the beam, where cards and a shell are edge on.');
    }
    sub(box, 'Files');
    selectRow(box, 'Beam points', lc.export.axis, { down: 'Down (−Y in glTF)', forward: 'Along +Z', x: 'Along +X' }, (v) => { lc.export.axis = v; app.commit(); });
    selectRow(box, 'Textures', String(lc.export.bits), { 8: '8-bit, display gamma', 16: '16-bit, linear' }, (v) => { lc.export.bits = +v; app.commit(); });
    checkRow(box, 'Mirror left to right', lc.export.mirror, (v) => { lc.export.mirror = v; app.commit(); });
    checkRow(box, 'Put the textures inside the .glb as well', lc.export.embed, (v) => { lc.export.embed = v; app.commit(); });
    const stat = el('p', { class: 'stat' });
    const tally = () => {
      const b = app.built;
      if (!b) return;
      stat.innerHTML = b.parts.length ? `<b>${b.tris}</b> triangles and <b>${b.verts}</b> vertices in ${b.parts.length} ${b.parts.length === 1 ? 'mesh' : 'meshes'}.` : 'Nothing is turned on, so there is no mesh to export.';
    };
    tally(); syncs.push(tally); sliderReadouts.push(tally);
    box.append(stat);
    const one = (label, kind, title) => el('button', { type: 'button', title, onclick: () => exportCone(kind) }, label);
    box.append(el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'primary', title: 'Everything below in one zip, with the matching .ies (Ctrl+E)', onclick: () => exportCone('zip') }, 'Export all (.zip)'),
      one('.glb', 'glb', 'The meshes, with vertex colours and two UV sets'), one('.obj', 'obj', 'The same meshes for tools that do not read glTF, in centimetres'),
      one('Card', 'card', 'The card texture'), one('Mask', 'mask', 'The opening mask, which the slices use'), one('Noise', 'noise', 'The tiling noise texture'),
      one('Light function', 'lightfn', 'The same profile as the .ies, as a lossless 16-bit texture for a light function'),
      one('Recipe', 'recipe', 'The material, written out with its values')));
    hint(box, 'The .glb also holds this whole setup, so opening it here brings the layers back. Save .ies does the same and gives you the matching profile. Light function is that same profile as a lossless 16-bit texture, for when you would rather drive the light with a light function than an IES, or need the pattern in a material: the zip always includes it, and the recipe says how to use it.');
  }
  const CONE_TABS = { beam: renderBeam, motion: renderMotion, export: renderBuild };

  function renderOutput(box) {
    const o = app.doc.output;
    const refs = P.REFERENCES;
    const totalOf = (r) => r.lumens * r.count;
    const MIN = 10, MAX = totalOf(refs[refs.length - 1]);
    const toRuler = (lm) => (Math.log(Math.max(lm, MIN) / MIN) / Math.log(MAX / MIN)) * 1000;
    const fromRuler = (t) => MIN * Math.pow(MAX / MIN, t / 1000);
    const round = (lm) => +lm.toPrecision(lm < 100 ? 4 : 3);

    const ruler = el('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': 'Total output in lumens, logarithmic' });
    const rulerBox = el('div', { class: 'ruler' }, ruler);
    for (const r of refs) {
      const tick = el('i', { title: r.name });
      tick.style.left = `calc(5px + (100% - 10px) * ${toRuler(totalOf(r)) / 1000})`;
      rulerBox.append(tick);
    }
    // Sets the output once. Only an explicit lumen lock keeps holding it through later edits.
    const setTotal = (lm) => {
      const c = app.comp;
      if (!c) return;
      if (o.mode === 'flux') { o.flux = lm / (o.count || 1); return; }
      if (c.raw > 0 && c.integral > 0) { o.scale = lm / (c.raw * c.integral); o.mode = 'free'; }
    };
    ruler.addEventListener('input', () => {
      setTotal(round(fromRuler(+ruler.value)));
      syncFields();
      app.changed();
    });
    ruler.addEventListener('change', () => { app.commit(); renderInspector(); });
    box.append(rulerBox, el('div', { class: 'ruler-ends' }, el('span', {}, 'Candle'), el('span', {}, 'Stadium pole')));

    const total = el('div', { class: 'output-total' });
    box.append(total);

    const grid = el('div', { class: 'ref-grid' });
    const cards = refs.map((r) => {
      const label = r.count > 1 ? `${r.count} × ${fmtLm(r.lumens)} lm` : `${fmtLm(r.lumens)} lm`;
      const b = el('button', { class: 'ref-card', type: 'button', title: r.source, onclick: () => {
        o.count = r.count;
        setTotal(totalOf(r));
        app.changed(); app.commit(); renderInspector();
      } }, r.name, el('small', {}, label));
      grid.append(b);
      return b;
    });
    box.append(grid);

    const note = el('div', { class: 'ref-note' });
    box.append(note);

    box.append(el('h3', { class: 'subhead' }, 'Values'));
    selectRow(box, 'Lock', o.mode, { free: 'Off', flux: 'Total lumens', peak: 'Peak candela' }, (v) => {
      const c = app.comp;
      if (c) {
        o.peak = Math.round(c.peak);
        o.flux = c.flux / (o.count || 1);
        if (c.raw > 0) o.scale = c.peak / c.raw;
      }
      o.mode = v; app.changed(); app.commit(); renderInspector();
    });
    box.append(el('p', { class: 'hint' }, {
      free: 'Edits only change the angles they touch. Total lumens and peak follow along.',
      flux: 'Total lumens stay fixed, so adding light anywhere dims everything else. Good for keeping a real fixture’s output.',
      peak: 'The brightest point stays fixed, so raising it above the rest dims everything else.',
    }[o.mode]));
    const fields = [];
    const numRow = (label, get, set, min) => {
      const n = el('input', { type: 'number', class: 'num', min, step: 'any', 'aria-label': label });
      n.addEventListener('input', () => {
        if (n.value === '' || !Number.isFinite(+n.value) || +n.value < min) return;
        set(+n.value);
        app.changed();
      });
      n.addEventListener('change', () => app.commit());
      fields.push(() => { if (document.activeElement !== n) n.value = +(+get()).toFixed(2); });
      box.append(el('div', { class: 'row simple' }, el('label', {}, label), n));
    };
    const count = () => o.count || 1;
    const compFlux = () => (app.comp ? app.comp.flux : 0);
    if (o.mode === 'peak') {
      numRow('Peak (cd)', () => o.peak, (v) => { o.peak = v; }, 0.01);
    } else if (o.mode === 'flux') {
      numRow('Per source (lm)', () => o.flux, (v) => { o.flux = v; }, 0.01);
      numRow('Sources', count, (v) => { o.count = v; }, 1);
    } else {
      numRow('Peak (cd)', () => (app.comp ? app.comp.peak : 0), (v) => { if (app.comp && app.comp.raw > 0) o.scale = v / app.comp.raw; }, 0.01);
      numRow('Per source (lm)', () => compFlux() / count(), (v) => setTotal(v * count()), 0.01);
      numRow('Sources', count, (v) => { const each = compFlux() / count(); o.count = v; setTotal(each * v); }, 1);
    }
    numRow('Power (W)', () => o.watts ?? 0, (v) => { o.watts = v; }, 0);
    numRow('Height (cm)', () => o.height, (v) => { o.height = v; updateSliderReadouts(); }, 1);

    const guide = el('p', { class: 'output-guide' });
    const assetNote = el('p', { class: 'output-guide' });
    box.append(guide, assetNote);

    function syncFields() { fields.forEach((f) => f()); }
    function refresh() {
      syncFields();
      if (!app.comp) return;
      const lm = app.comp.flux, cd = app.comp.peak;
      if (document.activeElement !== ruler) ruler.value = toRuler(lm);
      total.innerHTML = `<b>${fmtLm(lm)} lm</b> total, ${fmt(cd)} cd peak`;
      const match = refs.find((r) => Math.abs(totalOf(r) - lm) <= totalOf(r) * 0.005);
      cards.forEach((c, i) => c.classList.toggle('on', refs[i] === match));
      if (match) {
        note.replaceChildren(el('strong', {}, match.name), el('p', {}, match.description), el('p', { class: 'cite' }, match.source));
      } else {
        const below = [...refs].reverse().find((r) => totalOf(r) < lm);
        const above = refs.find((r) => totalOf(r) > lm);
        const text = !below ? `Dimmer than a ${above.name.toLowerCase()}.` : !above ? `Brighter than a ${below.name.toLowerCase()}.`
          : `Between ${below.name} (${fmtLm(totalOf(below))} lm) and ${above.name} (${fmtLm(totalOf(above))} lm).`;
        note.replaceChildren(el('strong', {}, 'Custom output'), el('p', {}, text));
      }
      guide.innerHTML = `Peak is <b>${fmt(cd)} cd</b>. Lumens here cover the whole profile, before any spot cone crop.`;
      const symmetry = P.detectSymmetry(app.comp.N);
      assetNote.innerHTML = `Saves with <b>${planeLabel(symmetry)}</b>.`;
    }
    sliderReadouts.push(refresh);
    syncs.push(refresh);
    refresh();
  }

  function setSeg(id, value, on) {
    const seg = $(id);
    seg.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === String(value));
      b.setAttribute('aria-pressed', b.dataset.v === String(value));
      b.onclick = () => on(b.dataset.v);
    });
  }

  function setMode(mode) {
    app.view.mode = mode === 'cone' ? 'cone' : 'ies';
    const cone = app.view.mode === 'cone';
    document.body.dataset.mode = app.view.mode;
    if (cone && app.view.sideTab === 'output') app.view.sideTab = 'beam';
    if (!cone && CONE_TABS[app.view.sideTab]) app.view.sideTab = 'layer';
    // The first visit moves to a view that shows the cone from outside. After that the choice is the user's.
    if (cone && !app.view.coneSeen) {
      app.view.coneSeen = true;
      if (app.view.preview.mode === 'first' || app.view.preview.mode === 'side') app.view.preview.mode = 'free';
    }
    $('map-title').textContent = cone ? 'Opening mask' : 'Top-down map';
    $('curve-title').textContent = cone ? 'Length' : 'Slice';
    $('bearing-label').textContent = cone ? 'Card bearing' : 'Bearing';
    $('bearing').value = cone ? app.doc.lc.bearing : app.view.bearing;
    $('bearing-lock').title = cone ? 'Stop the cards from being turned' : 'Stop the slice from being moved';
    // A light cone always carries the spot's falloff, so the toggle only belongs to the profile view.
    $('btn-cone').hidden = cone;
    $('btn-cone').title = 'Show the spot\'s cone falloff on the map and slice. It is never saved into the file.';
    map.invalidate();
    dirty = true;
    renderAll();
  }

  function updateSegs() {
    setSeg('mode', app.view.mode, (v) => { setMode(v); status(v === 'cone' ? 'Light cone: the layers are the opening the light shines through. Build picks what to make, and Export cone writes it.' : 'IES profile.'); });
    setSeg('side-tab', app.view.sideTab, (v) => { app.view.sideTab = v; updateSegs(); renderInspector(); });
    setSeg('map-extent', app.view.mapExtent, (v) => { app.view.mapExtent = +v; map.invalidate(); updateSegs(); app.requestDraw(); });
    setSeg('map-display', app.view.mapDisplay, (v) => { app.view.mapDisplay = v; updateSegs(); app.requestDraw(); });
    setSeg('curve-scale', app.view.curveScale, (v) => { app.view.curveScale = v; updateSegs(); app.requestDraw(); });
    setSeg('preview-view', app.view.preview.mode, (v) => { app.view.preview.mode = v; updateSegs(); renderPreviewControls(); app.requestDraw(); });
  }

  function renderPreviewControls() {
    const box = $('preview-controls');
    box.replaceChildren();
    previewSyncs = [];
    const v = app.view.preview;
    const ctl = (label, key, min, max, step) => {
      const range = el('input', { type: 'range', min, max, step, value: v[key], 'aria-label': label });
      const num = el('input', { type: 'number', class: 'num', min, max, step: 'any', value: v[key], 'aria-label': label + ' value' });
      range.addEventListener('input', () => { v[key] = +range.value; num.value = v[key]; app.requestDraw(); });
      num.addEventListener('input', () => { if (num.value !== '' && Number.isFinite(+num.value)) { v[key] = +num.value; range.value = v[key]; app.requestDraw(); } });
      previewSyncs.push(() => { range.value = v[key]; if (document.activeElement !== num) num.value = v[key]; });
      box.append(el('label', { class: 'field' }, label, range, num));
    };
    const choice = (label, key, options) => {
      const seg = el('div', { class: 'seg', role: 'group', 'aria-label': label });
      for (const [k, s] of options) {
        seg.append(el('button', { type: 'button', class: v[key] === k ? 'on' : '', 'aria-pressed': v[key] === k ? 'true' : 'false', onclick: () => { v[key] = k; renderPreviewControls(); app.requestDraw(); } }, s));
      }
      box.append(el('div', { class: 'field' }, label, seg));
    };
    const cone = app.view.mode === 'cone';
    if (cone && v.mode !== 'side') {
      box.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: app.view.play, onchange: (e) => { app.view.play = e.target.checked; if (app.view.sideTab === 'motion') renderInspector(); app.requestDraw(); } }), 'Play motion'));
      box.append(el('label', { class: 'check', title: 'Turn the light itself off to judge the cone alone' }, el('input', { type: 'checkbox', checked: v.roomLight !== false, onchange: (e) => { v.roomLight = e.target.checked; app.requestDraw(); } }), 'Light the room'));
    }
    if (v.mode !== 'side') {
      choice('Room', 'room', [['grey', 'Grey 18%'], ['checker', 'Checker']]);
      choice('Material', 'material', [['matte', 'Matte'], ['ball', 'Metal ball'], ['all', 'All metal']]);
      if (v.material !== 'matte') ctl('Roughness', 'roughness', 0.04, 1, 0.01);
      // Wall and Floor put the camera at the light, where a shadow is always hidden behind the ball.
      if (v.mode === 'first' || v.mode === 'free') box.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: v.shadows, onchange: (e) => { v.shadows = e.target.checked; app.requestDraw(); } }), 'Shadows'));
    }
    if (v.mode === 'first' || v.mode === 'free') ctl('Source radius (m)', 'sourceRadius', 0, 0.5, 0.005);
    ctl('EV100', 'ev', -4, 16, 0.1);
    ctl('Colour temp (K)', 'kelvin', 1500, 12000, 50);
    if (v.mode === 'wall' || v.mode === 'floor' || v.mode === 'free') {
      ctl('Lights in row', 'count', 1, 12, 1);
      ctl('Spacing (m)', 'spacing', 0.1, 5, 0.05);
    }
    if (v.mode === 'first') {
      ctl('FOV', 'fov', 30, 120, 1);
      ctl('Light right', 'offR', -0.6, 0.6, 0.01);
      ctl('Light up', 'offU', -0.6, 0.6, 0.01);
    } else if (v.mode === 'free') {
      choice('Gizmo', 'gizmo', [['move', 'Move (W)'], ['rotate', 'Rotate (E)']]);
      ctl('FOV', 'fov', 30, 120, 1);
      ctl('Light X', 'lightX', -v.roomW / 2 + 0.1, v.roomW / 2 - 0.1, 0.01);
      ctl('Light Y', 'lightY', 0.1, v.roomH - 0.1, 0.01);
      ctl('Light Z', 'lightZ', 0.1, v.roomD - 0.1, 0.01);
      ctl('Pitch', 'lightPitch', -90, 90, 0.5);
      ctl('Yaw', 'lightYaw', -180, 180, 0.5);
      ctl('Roll', 'lightRoll', -180, 180, 0.5);
      box.append(el('button', { type: 'button', onclick: () => { Object.assign(v, FREE_VIEW); renderPreviewControls(); app.requestDraw(); } }, 'Reset view'));
    } else {
      ctl(v.mode === 'floor' ? 'Height m' : 'Distance m', 'throw', 0.2, 9, 0.05);
      if (v.mode !== 'side') ctl('FOV', 'fov', 30, 120, 1);
    }
    if (v.mode !== 'side') ctl('Ambient', 'ambient', 0, 5, 0.05);
    else ctl('Haze', 'haze', 0, 1, 0.005);
    if (v.mode === 'free') box.append(el('div', { class: 'note' }, 'Hold right-click to look and fly with W A S D, Q and E, and Shift goes faster. Scroll moves forward. Otherwise, W and E switch the gizmo. Hold Ctrl while dragging it to snap.'));
    if (cone && app.coneNote && v.mode !== 'side') box.append(el('div', { class: 'note warn' }, app.coneNote));
    if (cone) box.append(el('div', { class: 'note' }, v.mode === 'side'
      ? 'Side view shows what real haze would do with this profile, to judge a card against. The cone itself shows in the other views.'
      : 'The cone is drawn with the material from the recipe, over the room the profile lights. Its brightness comes from Intensity, not from EV100. Free view lets you walk around and through it.'));
    box.append(el('div', { class: 'note' }, v.mode === 'side'
      ? (app.doc.lightType === 'point'
        ? 'Side view of a point light: no cone, so the whole 0–180° profile shows. Forward (V=0) is down and V=180 is up. C0 is left at bearing 0. Brightness is illustrative and scales with Haze.'
        : 'Side view of a spot light at the current bearing, with cone and inverse-square falloff. Anything past the cone is cut off. Brightness is illustrative and scales with Haze.')
      : 'Profile sampled through a 256×256 bilinear lookup, with spot cone and inverse-square. Metal uses GGX with a point source. Only the ball casts shadows, and Source radius softens them with an approximation. Tonemap is an ACES approximation. No GI or reflections. Colour temp tints the preview only and keeps brightness equal; 6500 K is neutral. A row repeats the light along its own right axis.'));
  }

  function syncCone() {
    for (const key of ['inner', 'outer']) {
      const value = app.doc.cone[key];
      $(`${key}-cone-range`).value = value;
      if (document.activeElement !== $(`${key}-cone`)) $(`${key}-cone`).value = value;
    }
  }

  // Inner never passes outer, and each one pushes the other out of the way.
  function setCone(key, value) {
    const cone = app.doc.cone;
    if (key === 'inner') {
      cone.inner = Math.min(Math.max(value, 0), 88.9);
      cone.outer = Math.max(cone.outer, cone.inner);
    } else {
      cone.outer = Math.min(Math.max(value, 1), 88.9);
      cone.inner = Math.min(cone.inner, cone.outer);
    }
    syncCone();
    updateSliderReadouts();
    // The light cone bakes the spot's falloff into its mask, so it has to rebuild as the cone moves.
    if (app.view.mode === 'cone') app.changed(); else app.requestDraw();
  }

  function renderAll() {
    document.body.dataset.mode = app.view.mode;
    $('doc-name').value = app.doc.name;
    $('light-type').value = app.doc.lightType;
    syncCone();
    $('symmetry').value = app.doc.symmetry;
    const isSpot = app.doc.lightType === 'spot';
    document.querySelectorAll('.cone-field').forEach((n) => { n.style.display = isSpot ? '' : 'none'; });
    $('btn-cone').disabled = !isSpot;
    $('btn-cone').classList.toggle('toggle-on', app.view.applyCone && isSpot);
    $('btn-cone').setAttribute('aria-pressed', app.view.applyCone && isSpot ? 'true' : 'false');
    updateSegs();
    renderLayers();
    renderInspector();
    renderPreviewControls();
    app.requestDraw();
  }

  // Loading is an undo step unless fresh is set, so a stray drop or preset pick can be taken back.
  function loadDoc(doc, fresh) {
    if (!P.validDoc(doc)) throw new Error('Its saved layers are damaged.');
    doc.session = ++sessions;
    const maxId = Math.max(0, ...doc.layers.map((l) => l.id));
    nextId = Math.max(nextId, maxId + 1);
    app.doc = doc;
    doc.lc = P.cone.complete(doc.lc);
    if (app.view.mode === 'cone') $('bearing').value = doc.lc.bearing;
    if (doc.output.mode === 'free' && doc.output.scale === undefined) {
      const c = P.composite(doc);
      doc.output.scale = c.raw > 0 ? doc.output.peak / c.raw : 1;
    }
    app.view.active = doc.layers[doc.layers.length - 1].id;
    if (doc.layers[0].type === 'sliders' && doc.layers.length === 1) app.view.active = doc.layers[0].id;
    app.view.selectedPoint = 0;
    dirty = true;
    if (fresh) { undo.length = redo.length = 0; lastSnap = snapshot(); updateUndo(); } else pushUndo();
    renderAll();
  }

  const importedLayer = (parsed, file, props) => mk('imported', file.name.replace(/\.ies$/i, ''), { blend: 'normal', data: { v: parsed.v, h: parsed.h, cd: parsed.cd }, source: file.name, ...props });

  // mode 'doc' replaces the profile, 'layer' adds the file on top, and 'ref' loads it for comparison.
  async function openFile(file, handle, mode = 'doc') {
    try {
      if (/\.glb$/i.test(file.name)) {
        // A cone exported from here carries its layers, so it opens like a saved profile.
        const json = P.cone.readGlb(new Uint8Array(await file.arrayBuffer()));
        const packed = json && json.asset && json.asset.extras && json.asset.extras.penumbra;
        const doc = packed ? P.unpackDoc(packed) : null;
        if (!doc) throw new Error('It was not exported from Penumbra, so it has no layers to open.');
        loadDoc(doc);
        setMode('cone');
        status(`Opened ${file.name} with its layers and cone settings.`);
        return;
      }
      const parsed = P.parseIES(await file.text());
      const stem = file.name.replace(/\.ies$/i, '');
      const notes = parsed.type !== 1 ? ` Photometric type ${parsed.type}: only type C is fully supported.` : '';
      if (mode === 'ref') {
        app.ref = P.bakeIES(parsed);
        $('btn-compare').disabled = false;
        status(`${file.name} is the reference. It shows on the slice, and in the preview when compared.${notes}`);
        app.requestDraw();
        return;
      }
      if (mode === 'layer') {
        const l = importedLayer(parsed, file, { blend: 'add' });
        app.doc.layers.push(l);
        app.view.active = l.id;
        if (Math.max(...parsed.v) > 90 && app.view.mapExtent !== 180) { app.view.mapExtent = 180; map.invalidate(); updateSegs(); }
        app.changed(); app.commit(); renderInspector();
        status(`Added ${file.name} as a layer, at its own peak. Use Gain to balance it against the rest.${notes}`);
        return;
      }
      if (parsed.doc) {
        loadDoc(parsed.doc);
        // Only a file this editor wrote is safe to save back over.
        if (handle) fileHandles.set(app.doc.session, handle);
        status(`Opened ${file.name} with its editable layers.`);
        return;
      }
      const d = docBase(stem, [importedLayer(parsed, file)], { output: { peak: Math.round(parsed.peak), flux: Math.max(1, Math.round(parsed.lumens > 0 ? parsed.lumens : 800)), watts: parsed.watts } });
      d.maker = parsed.keywords.MANUFAC || '';
      loadDoc(d);
      const reach = Math.max(...parsed.v);
      if (reach > 90) { app.view.mapExtent = 180; map.invalidate(); updateSegs(); }
      status(`Imported ${file.name} as the base layer.${notes}`);
    } catch (e) {
      status(`Could not open ${file.name}. ${e.message}`, true);
    }
  }

  const IES_TYPES = [{ description: 'IES profile', accept: { 'text/plain': ['.ies'] } }];
  const OPEN_TYPES = [{ description: 'IES profile or Penumbra light cone', accept: { 'text/plain': ['.ies'], 'model/gltf-binary': ['.glb'] } }];
  let fileMode = 'doc';
  function pickFile(mode) {
    fileMode = mode;
    $('file-input').click();
  }
  // The picker keeps a handle, so saving can go straight back to the opened file.
  async function pickOpen() {
    if (!window.showOpenFilePicker) { pickFile('doc'); return; }
    try {
      const [handle] = await window.showOpenFilePicker({ types: OPEN_TYPES });
      const file = await handle.getFile();
      // Only an .ies can be saved back over. A .glb is an export, not the working file.
      openFile(file, /\.ies$/i.test(file.name) ? handle : null);
    } catch (e) {
      if (e.name !== 'AbortError') pickFile('doc');
    }
  }

  function download(blob, name) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    // Firefox reads the blob after click returns, so it can't be revoked straight away.
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const fileStem = () => (app.doc.name || 'profile').replace(/[\\/:*?"<>|]+/g, '_');

  function savePNG(canvas, suffix) {
    const flat = el('canvas');
    flat.width = canvas.width; flat.height = canvas.height;
    const ctx = flat.getContext('2d');
    ctx.fillStyle = '#09090a';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    flat.toBlob((blob) => {
      if (!blob) { status('Could not make the image.', true); return; }
      download(blob, `${fileStem()}-${suffix}.png`);
      status(`Saved ${fileStem()}-${suffix}.png to your downloads folder.`);
    }, 'image/png');
  }

  // A link that carries the layers, compressed, in the part of the address that never leaves the browser.
  const SHARE_HOME = 'https://dwenograd.github.io/penumbra/';
  const SHARE_LIMIT = 30000;
  async function squeeze(input, Stream) {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'))).arrayBuffer());
  }
  async function shareLink() {
    if (!window.CompressionStream) { status('This browser cannot make share links.', true); return; }
    const bytes = await squeeze(JSON.stringify({ ...app.doc, session: undefined }), CompressionStream);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const code = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (code.length > SHARE_LIMIT) {
      status(app.doc.layers.some((l) => l.type === 'imported' || l.type === 'image')
        ? 'Too large for a link, because an imported file or picture is part of this profile. Send the .ies instead.'
        : 'Too large for a link. Send the .ies instead.', true);
      return;
    }
    const base = location.protocol.startsWith('http') ? location.origin + location.pathname : SHARE_HOME;
    const link = `${base}#p=${code}`;
    try {
      await navigator.clipboard.writeText(link);
      status('Link copied. It opens this profile with its layers.');
    } catch (e) {
      location.hash = `p=${code}`;
      status('Could not reach the clipboard, so the link is in the address bar.');
    }
  }
  async function openSharedLink() {
    const m = /^#p=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m || !window.DecompressionStream) return;
    try {
      const binary = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      loadDoc(JSON.parse(new TextDecoder().decode(await squeeze(bytes, DecompressionStream))));
      status('Opened a shared profile. Undo returns to what you had before.');
    } catch (e) {
      status('That link could not be read.', true);
    }
    history.replaceState(null, '', location.pathname + location.search);
  }

  // Tracing image for the map. Kept out of the profile and out of saved files.
  let traceVersion = 0;
  async function loadTrace(file) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
      const c = el('canvas');
      c.width = Math.max(1, Math.round(bitmap.width * scale));
      c.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      const keep = app.view.trace || { show: true, opacity: 0.5, span: 60, rot: 0, offX: 0, offY: 0, projection: 'flat', flip: false };
      app.view.trace = { ...keep, show: true, name: file.name, pixels: ctx.getImageData(0, 0, c.width, c.height), version: ++traceVersion };
      renderTraceControls();
      app.requestDraw();
      status(`Tracing ${file.name} on the map. It is a guide only and is never saved into the profile.`);
    } catch (e) {
      status(`Could not read ${file.name} as an image.`, true);
    }
  }

  function renderTraceControls() {
    const box = $('trace-controls');
    box.replaceChildren();
    const t = app.view.trace;
    box.hidden = !t;
    if (!t) { app.requestDraw(); return; }
    const ctl = (label, key, min, max, step) => {
      const range = el('input', { type: 'range', min, max, step, value: t[key], 'aria-label': label });
      const num = el('input', { type: 'number', class: 'num', min, max, step: 'any', value: t[key], 'aria-label': label + ' value' });
      range.addEventListener('input', () => { t[key] = +range.value; num.value = t[key]; app.requestDraw(); });
      num.addEventListener('input', () => { if (num.value !== '' && Number.isFinite(+num.value)) { t[key] = Math.min(max, Math.max(min, +num.value)); range.value = t[key]; app.requestDraw(); } });
      box.append(el('label', { class: 'field' }, label, range, num));
    };
    const check = (label, key) => box.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t[key], onchange: (e) => { t[key] = e.target.checked; app.requestDraw(); } }), label));
    check('Show trace', 'show');
    ctl('Opacity', 'opacity', 0, 1, 0.01);
    ctl('Width °', 'span', 5, 170, 0.5);
    ctl('Rotate', 'rot', -180, 180, 0.5);
    ctl('Right °', 'offX', -90, 90, 0.5);
    ctl('Down °', 'offY', -90, 90, 0.5);
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Trace projection' });
    for (const [k, label, title] of [['flat', 'Wall photo', 'A photo of the beam on a flat wall, taken square on. Angles spread toward the edges, and this undoes it.'], ['even', 'Even angles', 'The image is already spaced evenly in angle, like this map.']]) {
      seg.append(el('button', { type: 'button', title, class: t.projection === k ? 'on' : '', 'aria-pressed': t.projection === k ? 'true' : 'false', onclick: () => { t.projection = k; renderTraceControls(); } }, label));
    }
    box.append(el('div', { class: 'field' }, 'Projection', seg));
    check('Flip', 'flip');
    box.append(el('button', { type: 'button', onclick: () => { app.view.trace = null; renderTraceControls(); } }, 'Remove'),
      el('div', { class: 'note' }, `${t.name}: a guide to trace against, drawn over the map only. Width is the angle the image spans from the light, edge to edge. It never becomes part of the profile.`));
    app.requestDraw();
  }

  // A picture as a mask layer. Unlike the trace image, this one is part of the light.
  async function addMaskImage(file) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
      const c = el('canvas');
      c.width = Math.max(1, Math.round(bitmap.width * scale));
      c.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      // Transparent parts block light, the same as black.
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      const rgba = ctx.getImageData(0, 0, c.width, c.height).data, grey = new Uint8Array(c.width * c.height);
      for (let i = 0; i < grey.length; i++) grey[i] = Math.round(0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]);
      const cone = app.view.mode === 'cone';
      const l = mk('image', file.name.replace(/\.[^.]+$/, ''), { blend: 'multiply', size: cone ? Math.max(1, Math.round(app.doc.lc.field * 0.8)) : 30, cut: P.autoCut(grey), tidy: 8, smooth: 2, blur: 0, flip: false, source: file.name, data: { w: c.width, h: c.height, px: P.toBase64(grey) } });
      app.doc.layers.push(l);
      app.view.active = l.id;
      app.view.sideTab = 'layer';
      updateSegs();
      app.changed(); app.commit(); renderInspector();
      status(`Added ${file.name} as a mask layer and cleaned it up: brighter than ${Math.round(l.cut * 100)}% grey is open. Adjust Cut, Tidy and Smooth on the layer.${scale < 1 ? ' It was scaled down to 512 pixels.' : ''}`);
    } catch (e) {
      status(`Could not read ${file.name} as an image.`, true);
    }
  }

  // The files a light cone is made of. Each has a note, which the recipe lists.
  async function coneFiles(only) {
    const C = P.cone, lc = app.doc.lc, built = app.built, stem = fileStem(), bits = lc.export.bits;
    const want = (kind) => !only || only === kind;
    const files = [];
    const texture = async (tex, w, h, depth, linear) => C.png(w, h, C.encode(tex, depth, linear));
    const size = app.mask.size;
    const cardName = `T_${stem}_Card.png`, maskName = `T_${stem}_Mask.png`, noiseName = `T_${stem}_Noise.png`;
    const hasMesh = built.parts.some((p) => p.idx.length);
    if ((want('glb') || want('zip')) && hasMesh) {
      const images = {};
      // Files that embed pictures expect 8-bit ones, whatever the loose textures use.
      if (lc.export.embed) {
        if (built.bake) images.card = await texture(built.bake.tex, built.bake.w, built.bake.h, 8);
        if (lc.slices.on) images.slice = await texture(app.mask.M, size, size, 8);
      }
      const glb = C.glb(built.parts, { axis: lc.export.axis, mirror: lc.export.mirror, images, extras: { penumbra: P.packDoc({ ...app.doc, session: undefined }) } });
      files.push({ kind: 'glb', name: `${stem}.glb`, data: glb, note: 'the meshes, in metres, with vertex colours and two UV sets. It also holds the layers, so Penumbra can open it again.' });
    }
    if ((want('obj') || want('zip')) && hasMesh) files.push({ kind: 'obj', name: `${stem}.obj`, data: C.obj(built.parts, { axis: lc.export.axis, mirror: lc.export.mirror }), note: 'the same meshes in centimetres, for tools that do not read glTF.' });
    if ((want('card') || want('zip')) && built.bake) {
      files.push({ kind: 'card', name: cardName, data: await texture(built.bake.tex, built.bake.w, built.bake.h, bits), note: `the card texture, ${built.bake.w} × ${built.bake.h}${built.bake.cols > 1 ? `, with ${built.bake.cols} cards side by side` : ''}. The opening is at the top.` });
    }
    if (want('mask') || (want('zip') && lc.slices.on)) files.push({ kind: 'mask', name: maskName, data: await texture(app.mask.M, size, size, bits), note: `the opening mask, ${size} × ${size}, which the slices use.` });
    if (want('noise') || (want('zip') && lc.motion.on)) files.push({ kind: 'noise', name: noiseName, data: await texture(app.noise.tex, app.noise.size, app.noise.size, 8, true), note: `the tiling noise, ${app.noise.size} × ${app.noise.size}. It is 8-bit and linear: import it with sRGB off.` });
    if (want('zip')) files.push({ kind: 'ies', name: `${stem}.ies`, data: P.writeIES({ ...app.doc, session: undefined }, app.comp), note: 'the matching IES profile for the light itself. It also holds the layers.' });
    let lightFn = null;
    if (want('lightfn') || want('zip') || want('recipe')) {
      lightFn = { ...C.lightFunction(app.doc, app.comp, 1024), name: `T_${stem}_LightFunction.png`, peak: app.comp.peak };
      if (only !== 'recipe') {
        files.push({ kind: 'lightfn', name: lightFn.name, data: await texture(lightFn.tex, lightFn.w, lightFn.h, 16), note: lightFn.kind === 'gobo'
          ? `the same profile as the .ies, for a light function, ${lightFn.w} × ${lightFn.h}, 16-bit and lossless. A flat projection along the beam, out to ${+lightFn.angle.toFixed(2)}°.`
          : `the same profile as the .ies, for a light function, ${lightFn.w} × ${lightFn.h}, 16-bit and lossless. The whole sphere: H across, V down.` });
      }
    }
    if (want('recipe') || want('zip')) {
      const listed = only === 'recipe' ? (await coneFiles('zip')).filter((f) => f.kind !== 'recipe') : files;
      files.push({ kind: 'recipe', name: `${stem}-material.md`, data: C.recipe({ name: app.doc.name || 'Light cone', lc, built, files: listed, tint: P.kelvinRGB(app.view.preview.kelvin), lightFn }), note: 'this sheet.' });
    }
    return files;
  }

  async function exportCone(kind) {
    if (app.view.mode !== 'cone' || !app.built) return;
    if (dirty) frame();
    try {
      const files = await coneFiles(kind);
      if (kind === 'zip') {
        if (!files.some((f) => f.kind === 'glb' || f.kind === 'card')) { status('Nothing to export yet. Turn on cards, a shell or slices under Build.', true); return; }
        const name = `${fileStem()}-lightcone.zip`;
        download(new Blob([P.cone.zip(files)], { type: 'application/zip' }), name);
        status(`Saved ${name} to your downloads folder: ${files.length} files, ${app.built.tris} triangles.`);
        return;
      }
      const file = files.find((f) => f.kind === kind);
      if (!file) { status({ glb: 'No mesh to export. Turn on cards, a shell or slices under Build.', obj: 'No mesh to export. Turn on cards, a shell or slices under Build.', card: 'Cards are off, so there is no card texture.' }[kind] || 'Nothing to export.', true); return; }
      download(new Blob([file.data]), file.name);
      status(`Saved ${file.name} to your downloads folder.`);
    } catch (e) {
      status(`Could not export. ${e.message}`, true);
    }
  }

  // Sets the field so the lit part of the beam fills the mask, with a little room around it.
  function fitField() {
    const N = app.comp.N;
    let reach = 5;
    for (let x = 126; x >= 0; x--) {
      let peak = 0;
      for (let y = 0; y < P.SIZE; y++) peak = Math.max(peak, N[x + y * P.SIZE]);
      if (peak * app.coneAt((x * 180) / P.SIZE) >= 0.02) { reach = ((x + 1) * 180) / P.SIZE; break; }
    }
    const lc = app.doc.lc;
    if (lc.spreadMode !== 'custom') {
      lc.autoField = true;
      lc.field = P.cone.autoField(app.doc, app.comp, lc.edgeFade);
      app.changed(); app.commit(); renderInspector();
      status(`Field follows the light again: ${lc.field}°, out to where it fades to 1% of its peak.`);
      return;
    }
    lc.field = Math.max(3, Math.min(80, Math.ceil(reach * 1.08)));
    app.changed(); app.commit(); renderInspector();
    status(`Field set to ${lc.field}°, where the beam falls to 2% of its peak.`);
  }

  async function save() {
    const session = app.doc.session;
    const text = P.writeIES({ ...app.doc, session: undefined }, app.comp);
    const name = `${fileStem()}.ies`;
    try {
      if (window.showSaveFilePicker) {
        let fileHandle = fileHandles.get(session);
        if (!fileHandle) { fileHandle = await window.showSaveFilePicker({ suggestedName: name, types: IES_TYPES }); fileHandles.set(session, fileHandle); }
        const w = await fileHandle.createWritable();
        await w.write(text);
        await w.close();
        status(`Saved ${fileHandle.name} with ${planeLabel(P.detectSymmetry(app.comp.N))}.`);
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      fileHandles.delete(session);
    }
    download(new Blob([text], { type: 'text/plain' }), name);
    status(`Saved ${name} to your downloads folder.`);
  }

  // Wire up.
  restoreView();
  const map = P.Map($('map'), app);
  const curve = P.Curve($('curve'), app);
  const length = P.Length($('length'), app);
  let preview = null;
  try {
    preview = P.Preview($('preview'), app, $('preview-overlay'));
    if (!preview) status('WebGL2 is not available, so the preview is off. Map and curve still work.', true);
  } catch (e) {
    status(`Preview shader failed to start. ${e.message}`, true);
  }

  $('btn-open').onclick = pickOpen;
  $('file-input').onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0], null, fileMode); e.target.value = ''; };
  $('btn-share').onclick = shareLink;
  $('btn-export').onclick = () => exportCone('zip');
  $('btn-fit').onclick = fitField;
  $('btn-mask').onclick = () => $('mask-input').click();
  $('mask-input').onchange = (e) => { if (e.target.files[0]) addMaskImage(e.target.files[0]); e.target.value = ''; };
  $('btn-map-png').onclick = () => savePNG($('map'), 'map');
  $('btn-preview-png').onclick = () => { if (preview) preview.draw(); savePNG($('preview'), 'preview'); };
  $('btn-ref-file').onclick = () => pickFile('ref');
  $('btn-trace').onclick = () => $('trace-input').click();
  $('trace-input').onchange = (e) => { if (e.target.files[0]) loadTrace(e.target.files[0]); e.target.value = ''; };
  $('btn-save').onclick = save;
  $('btn-undo').onclick = doUndo;
  $('btn-redo').onclick = doRedo;
  $('doc-name').onchange = (e) => { app.doc.name = e.target.value; pushUndo(); };
  $('preset').onchange = (e) => {
    const key = e.target.value;
    if (key) {
      loadDoc(PRESETS[key]());
      // A light cone preset is only worth seeing as a light cone.
      if (key.startsWith('cone-') && app.view.mode !== 'cone') setMode('cone');
      status(`Started from ${e.target.selectedOptions[0].text}.`);
    }
    e.target.value = '';
  };
  $('light-type').onchange = (e) => {
    app.doc.lightType = e.target.value;
    if (e.target.value === 'point') {
      app.view.mapExtent = 180;
      app.view.preview.mode = 'side';
      map.invalidate();
      // A point light can use the whole sphere, so give the sliders somewhere to put back light.
      for (const l of app.doc.layers) {
        if (l.type !== 'sliders' || l.c0.length > 10) continue;
        l.c0 = [...l.c0, ...new Array(9).fill(0)];
        if (l.c90) l.c90 = [...l.c90, ...new Array(9).fill(0)];
      }
      const N = P.composite(app.doc).N;
      let back = 0;
      for (let y = 0; y < P.SIZE; y++) for (let x = 135; x < P.SIZE; x++) back = Math.max(back, N[x + y * P.SIZE]);
      if (back < 0.001) status('Nothing past 95° yet, so behind the light stays dark. Raise the sliders past 90° to add back light.');
      else status('Point light: this profile has light past 95°, so it shows behind the light.');
    }
    dirty = true;
    renderAll(); app.commit();
    updateSegs();
  };
  for (const key of ['inner', 'outer']) {
    const range = $(`${key}-cone-range`), num = $(`${key}-cone`);
    range.oninput = () => setCone(key, +range.value);
    range.onchange = () => app.commit();
    num.oninput = () => { if (num.value !== '' && Number.isFinite(+num.value)) setCone(key, +num.value); };
    num.onchange = () => { num.value = app.doc.cone[key]; app.commit(); };
  }
  $('btn-cone').onclick = () => { app.view.applyCone = !app.view.applyCone; dirty = true; renderAll(); };
  $('symmetry').onchange = (e) => { app.doc.symmetry = e.target.value; app.changed(); app.commit(); };
  $('bearing').oninput = (e) => { if (e.target.value !== '') app.setBearing(+e.target.value); };
  $('bearing').onchange = () => { if (app.view.mode === 'cone') app.commit(); };
  $('bearing-snap').value = app.view.bearingSnap;
  $('bearing-snap').onchange = (e) => { app.view.bearingSnap = +e.target.value; };
  $('bearing-reset').onclick = () => app.setBearing(0);
  $('bearing-lock').onclick = () => {
    const locked = !app.view.bearingLock;
    app.view.bearingLock = locked;
    $('bearing-lock').textContent = locked ? 'Locked' : 'Lock';
    $('bearing-lock').classList.toggle('toggle-on', locked);
    $('bearing-lock').setAttribute('aria-pressed', locked ? 'true' : 'false');
    $('bearing').disabled = locked;
    $('bearing-reset').disabled = locked;
    app.requestDraw();
  };
  // The cut at 90 degrees to the slice is off until asked for, so the map starts with one line.
  const syncPerp = () => {
    const on = app.view.showPerp;
    $('btn-perp').classList.toggle('toggle-on', on);
    $('btn-perp').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('legend-perp').hidden = !on;
  };
  $('btn-perp').onclick = () => { app.view.showPerp = !app.view.showPerp; syncPerp(); app.requestDraw(); };
  syncPerp();
  $('add-layer').onchange = (e) => {
    if (!e.target.value) return;
    if (e.target.value === 'ies') { e.target.value = ''; pickFile('layer'); return; }
    if (e.target.value === 'image') { e.target.value = ''; $('mask-input').click(); return; }
    const l = FACTORY[e.target.value]();
    app.doc.layers.push(l);
    app.view.active = l.id;
    e.target.value = '';
    app.changed(); app.commit(); renderInspector();
  };
  $('btn-ref').onclick = () => {
    app.ref = { N: app.comp.N.slice(), peak: app.comp.peak };
    $('btn-compare').disabled = false;
    status('Reference stored. It shows on the slice, and in the preview when compared.');
    app.requestDraw();
  };
  $('btn-compare').onclick = () => {
    app.showRef = !app.showRef;
    $('btn-compare').textContent = app.showRef ? 'Show current' : 'Show reference';
    app.requestDraw();
  };
  window.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'o') { e.preventDefault(); pickOpen(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'e' && app.view.mode === 'cone') { e.preventDefault(); exportCone('zip'); return; }
    if (typing) return;
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); }
    if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); if (app.activeLayer()) duplicateLayer(app.activeLayer()); }
    if (k === 'delete' && app.activeLayer()) deleteLayer(app.activeLayer());
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file) return;
    // A picture is a guide to trace in IES mode, and a mask layer in Light cone mode.
    if (file.type.startsWith('image/')) { if (app.view.mode === 'cone') addMaskImage(file); else loadTrace(file); return; }
    // Has to be asked for before the event ends. Only some browsers offer it.
    const item = e.dataTransfer.items && e.dataTransfer.items[0];
    const asked = item && item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : null;
    openFile(file, asked ? await asked : null);
  });
  window.addEventListener('pagehide', saveSession);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSession(); else app.requestDraw(); });
  wireLayerDragging();
  new ResizeObserver(() => app.requestDraw()).observe(document.querySelector('.workspace'));

  $('bearing').value = app.view.bearing;
  document.body.dataset.mode = app.view.mode;
  window.penumbra = app;
  renderTraceControls();
  const last = savedDoc();
  if (last) {
    loadDoc(last, true);
    status('Picked up where you left off. Start from gives you a fresh profile.');
  } else {
    loadDoc(app.doc, true);
    status('Started from the flashlight example.');
  }
  setMode(app.view.mode);
  openSharedLink();
})();
