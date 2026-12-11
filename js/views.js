// Canvas views: top-down polar map, slice curve editor and the light cone's length chart.
(function () {
  const WARM = '#f0b35a', COOL = '#7db8ff', GRID = 'rgba(255,255,255,0.14)', LABEL = '#b4b4af';
  const FONT = '11px "Segoe UI", system-ui, sans-serif';
  // Stops scale range below peak. Everything dimmer than this draws as black.
  const STOPS = P.STOPS;
  const FALSE_BANDS = [[20, 20, 90], [30, 70, 190], [20, 150, 170], [40, 180, 80], [190, 200, 50], [240, 140, 40], [230, 50, 50], [255, 255, 255]];

  function fit(canvas) {
    const r = canvas.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; return true; }
    return false;
  }

  function shade(n, mode) {
    if (mode === 'false') {
      if (n <= 0) return [0, 0, 0];
      const stop = Math.floor(-Math.log2(n));
      return stop >= 8 ? [0, 0, 0] : FALSE_BANDS[7 - stop];
    }
    const g = mode === 'stops' ? Math.max(0, 1 + Math.log2(Math.max(n, 1e-6)) / STOPS) : Math.pow(n, 1 / 2.2);
    const c = g * 255;
    return [c, c, c];
  }

  P.Map = function (canvas, app) {
    const ctx = canvas.getContext('2d');
    let img = null, lut = null, lutU = null, lutV = null, W = 0, H = 0, cx = 0, cy = 0, R = 0, ext = 0, drag = null, centred = false, shadedN = null, shadedKey = '';
    // Light cone mode shows the opening mask: the same light on a flat plane in front of it.
    let flat = false, maskCanvas = null, maskShaded = null, maskKey = '';
    // Screen radius, in CSS pixels, inside which a dragged handle catches on the middle of the map.
    const CENTRE_SNAP = 10;
    const RADIANS = Math.PI / 180;
    const coneMode = () => app.view.mode === 'cone';
    const extent = () => (coneMode() ? app.doc.lc.field : app.view.mapExtent);
    const bearingNow = () => (coneMode() ? app.doc.lc.bearing : app.view.bearing);
    // The profile map spaces angles evenly. The flat mask spaces them by their tangent, so a
    // straight edge in front of the light stays straight.
    const radiusOf = (v) => (flat ? (Math.tan(Math.min(v, 89.5) * RADIANS) / Math.tan(ext * RADIANS)) * R : (v / ext) * R);
    const angleOf = (r) => (flat ? Math.atan((r / R) * Math.tan(ext * RADIANS)) / RADIANS : (r / R) * ext);

    const toScreen = (v, h) => {
      const a = (h * Math.PI) / 180, r = radiusOf(v);
      return [cx - r * Math.cos(a), cy + r * Math.sin(a)];
    };
    const fromScreen = (x, y) => {
      const dx = x - cx, dy = y - cy;
      let h = (Math.atan2(dy, -dx) * 180) / Math.PI;
      if (h < 0) h += 360;
      return [angleOf(Math.hypot(dx, dy)), h];
    };

    function rebuild() {
      W = canvas.width; H = canvas.height; ext = extent(); flat = coneMode();
      cx = W / 2; cy = H / 2; R = Math.min(W, H) / 2 - 24 * (window.devicePixelRatio || 1);
      img = ctx.createImageData(W, H);
      shadedN = null;
      if (flat) { lut = null; return; }
      lut = new Int32Array(W * H).fill(-1);
      lutU = new Float32Array(W * H);
      lutV = new Float32Array(W * H);
      // Bilinear lookup with clamped edges, reading texels at their centres, as a GPU sampler would.
      for (let y = 0, i = 0; y < H; y++) {
        for (let x = 0; x < W; x++, i++) {
          const [v, h] = fromScreen(x + 0.5, y + 0.5);
          if (v > ext) continue;
          const u = Math.max(0, Math.min(255, (v / 180) * 256 - 0.5));
          const t = Math.max(0, Math.min(255, (h / 360) * 256 - 0.5));
          const x0 = Math.floor(u), y0 = Math.floor(t);
          lut[i] = x0 + y0 * 256;
          lutU[i] = u - x0;
          lutV[i] = t - y0;
        }
      }
    }

    // A picture laid over the map to trace against. It is only ever drawn here: it never feeds
    // the profile, so no image data ends up in the saved candela values.
    let traceCanvas = null, traceKey = '';
    function traceLayer() {
      const t = app.view.trace;
      if (!t || !t.pixels || !t.show) return null;
      const key = [W, H, ext, t.version, t.span, t.rot, t.offX, t.offY, t.projection, t.flip].join();
      if (key === traceKey) return traceCanvas;
      traceKey = key;
      if (!traceCanvas) traceCanvas = document.createElement('canvas');
      traceCanvas.width = W; traceCanvas.height = H;
      const tctx = traceCanvas.getContext('2d');
      const out = tctx.createImageData(W, H), o = out.data;
      const src = t.pixels.data, iw = t.pixels.width, ih = t.pixels.height;
      const half = Math.max(t.span, 1) / 2, RADIANS = Math.PI / 180;
      const flat = t.projection === 'flat';
      const reach = flat ? Math.tan(Math.min(half, 89) * RADIANS) : half;
      const cr = Math.cos(-t.rot * RADIANS), sr = Math.sin(-t.rot * RADIANS);
      for (let y = 0, i = 0; y < H; y++) {
        for (let x = 0; x < W; x++, i++) {
          if (lut[i] < 0) continue;
          // Degrees right and down of the image's centre, as drawn on the map.
          const px = ((x + 0.5 - cx) / R) * ext - t.offX, py = ((y + 0.5 - cy) / R) * ext - t.offY;
          const deg = Math.hypot(px, py);
          if (flat && deg >= 89) continue;
          // A photo of a flat wall spreads angles by their tangent. The map spaces them evenly.
          const k = deg < 1e-6 ? 0 : (flat ? Math.tan(deg * RADIANS) : deg) / reach / deg;
          let ux = (px * cr - py * sr) * k;
          const uy = (px * sr + py * cr) * k;
          if (t.flip) ux = -ux;
          const fx = (iw / 2) * (1 + ux) - 0.5, fy = ih / 2 + (iw / 2) * uy - 0.5;
          if (fx < 0 || fy < 0 || fx > iw - 1 || fy > ih - 1) continue;
          const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(x0 + 1, iw - 1), y1 = Math.min(y0 + 1, ih - 1);
          const tx = fx - x0, ty = fy - y0, p = i * 4;
          const a = (x0 + y0 * iw) * 4, b = (x1 + y0 * iw) * 4, c = (x0 + y1 * iw) * 4, d = (x1 + y1 * iw) * 4;
          for (let ch = 0; ch < 3; ch++) {
            const top = src[a + ch] + (src[b + ch] - src[a + ch]) * tx;
            const low = src[c + ch] + (src[d + ch] - src[c + ch]) * tx;
            o[p + ch] = top + (low - top) * ty;
          }
          o[p + 3] = 255;
        }
      }
      tctx.putImageData(out, 0, 0);
      return traceCanvas;
    }

    function handles() {
      const l = app.activeLayer();
      if (!l) return [];
      const out = [];
      const aimable = !['sliders', 'imported', 'noise'].includes(l.type) && !P.isAdjustment(l);
      if (aimable && l.type !== 'cutoff') out.push({ id: 'aim', at: P.layerToGrid(l, 0, 0) });
      if (l.type === 'beam' || l.type === 'ring' || l.type === 'poly') out.push({ id: 'radius', at: P.layerToGrid(l, l.radius, 180) });
      if (l.type === 'image') out.push({ id: 'size', at: P.layerToGrid(l, l.size, 180) });
      if (l.type === 'repeat') out.push({ id: 'outer', at: P.layerToGrid(l, l.outer, l.phase) });
      if (l.type === 'rect') {
        const T = (deg) => Math.tan((deg * Math.PI) / 180);
        out.push({ id: 'rectWidth', at: P.layerToGrid(l, ...P.rectToLayer(l, T(l.width), 0)) });
        out.push({ id: 'rectHeight', at: P.layerToGrid(l, ...P.rectToLayer(l, 0, T(l.height))) });
      }
      if (l.type === 'cutoff') out.push({ id: 'edge', at: P.layerToGrid(l, Math.max(l.edge, 0), l.bearing) });
      return out;
    }

    function outline(l) {
      const circle = (t) => {
        ctx.beginPath();
        for (let i = 0; i <= 72; i++) {
          const [v, h] = P.layerToGrid(l, t, i * 5);
          const [x, y] = toScreen(v, h);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      };
      ctx.strokeStyle = WARM;
      ctx.lineWidth = window.devicePixelRatio || 1;
      if (l.type === 'beam') circle(l.radius);
      if (l.type === 'ring') { circle(l.radius - l.width / 2); circle(l.radius + l.width / 2); }
      if (l.type === 'repeat') { circle(l.inner); circle(l.outer); }
      if (l.type === 'rect') {
        // Walks the edges on the flat plane in front of the light, so they bend on the map as they would in angle.
        const T = (deg) => Math.tan((deg * Math.PI) / 180);
        const W = T(l.width), H = T(l.height);
        const edges = [[], [], [], []];
        for (let i = 0; i <= 24; i++) {
          const k = -1 + (2 * i) / 24;
          edges[0].push([W, H * k]); edges[1].push([W * -k, H]); edges[2].push([-W, H * -k]); edges[3].push([W * k, -H]);
        }
        ctx.beginPath();
        edges.flat().forEach(([x, y], i) => {
          const [v, h] = P.layerToGrid(l, ...P.rectToLayer(l, x, y));
          const [px, py] = toScreen(v, h);
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.stroke();
      }
      // Walks a closed path given on the flat plane in front of the light.
      const onPlane = (pts) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => {
          const [v, h] = P.layerToGrid(l, (Math.atan(Math.hypot(x, y)) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI);
          const [px, py] = toScreen(v, h);
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.stroke();
      };
      if (l.type === 'poly') {
        const n = Math.max(3, Math.min(24, Math.round(l.sides || 6))), step = Math.PI / n;
        const outer = Math.tan((Math.min(l.radius, 85) * Math.PI) / 180), inner = outer * Math.cos(step) * (1 - Math.max(0, Math.min(0.95, l.star || 0)));
        const pts = [];
        for (let i = 0; i < 2 * n; i++) { const r = i % 2 ? inner : outer; pts.push([r * Math.cos(i * step), r * Math.sin(i * step)]); }
        onPlane(pts);
      }
      if (l.type === 'image' && l.data) {
        const w = Math.tan((Math.min(l.size, 85) * Math.PI) / 180), h = (w * l.data.h) / l.data.w;
        const pts = [];
        for (let i = 0; i <= 12; i++) pts.push([w * (1 - i / 6), h]);
        for (let i = 0; i <= 12; i++) pts.push([-w, h * (1 - i / 6)]);
        for (let i = 0; i <= 12; i++) pts.push([-w * (1 - i / 6), -h]);
        for (let i = 0; i <= 12; i++) pts.push([w, -h * (1 - i / 6)]);
        onPlane(pts);
      }
      if (l.type === 'cutoff') {
        const a = (l.bearing * Math.PI) / 180, r = Math.sign(l.edge) * radiusOf(Math.abs(l.edge));
        const px = cx - r * Math.cos(a), py = cy + r * Math.sin(a);
        const tx = Math.sin(a) * R * 2, ty = Math.cos(a) * R * 2;
        ctx.save();
        ctx.beginPath(); if (flat) ctx.rect(cx - R, cy - R, 2 * R, 2 * R); else ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
        ctx.beginPath(); ctx.moveTo(px - tx, py - ty); ctx.lineTo(px + tx, py + ty); ctx.stroke();
        ctx.restore();
      }
    }

    function draw() {
      const resized = fit(canvas);
      if (resized || !img || ext !== extent() || flat !== coneMode()) rebuild();
      const N = app.comp.N, mode = app.view.mapDisplay;
      if (flat) drawMask(mode);
      // Shading every pixel is the slow part, so it only reruns when the light, the cone or the
      // display mode changes. Camera moves and other preview-only redraws reuse the last image.
      const spotCone = app.view.applyCone && app.doc.lightType === 'spot';
      const key = mode + (spotCone ? `|${app.doc.cone.inner}|${app.doc.cone.outer}` : '|off');
      if (!flat && (N !== shadedN || key !== shadedKey)) {
        shadedN = N; shadedKey = key;
        const table = app.mapTable(mode, shade);
        const cone = new Float32Array(256);
        for (let x = 0; x < 256; x++) cone[x] = app.coneAt((x * 180) / 256);
        // One 32-bit write per pixel. The table's red, green, blue order matches the canvas's bytes.
        const d = new Uint32Array(img.data.buffer);
        for (let i = 0; i < lut.length; i++) {
          const k = lut[i];
          if (k < 0) { d[i] = 0; continue; }
          const x0 = k & 255, y0 = k >> 8;
          const x1 = x0 < 255 ? x0 + 1 : x0, y1 = y0 < 255 ? y0 + 1 : y0;
          const u = lutU[i], w = lutV[i];
          const top = N[k] + (N[x1 + y0 * 256] - N[k]) * u;
          const low = N[x0 + y1 * 256] + (N[x1 + y1 * 256] - N[x0 + y1 * 256]) * u;
          const shaped = (top + (low - top) * w) * (cone[x0] + (cone[x1] - cone[x0]) * u);
          d[i] = table[Math.min(65535, (shaped * 65535) | 0)] | 0xff000000;
        }
      }
      if (!flat) ctx.putImageData(img, 0, 0);
      const dpr = window.devicePixelRatio || 1;
      const trace = flat ? null : traceLayer();
      if (trace) {
        ctx.save();
        ctx.globalAlpha = app.view.trace.opacity;
        ctx.drawImage(trace, 0, 0);
        ctx.restore();
      }
      ctx.font = FONT.replace('11px', 11 * dpr + 'px');
      ctx.lineWidth = dpr;
      ctx.strokeStyle = GRID;
      const ringStep = flat ? (ext <= 12 ? 2 : ext <= 25 ? 5 : ext <= 50 ? 10 : 15) : ext > 90 ? 30 : 15;
      for (let v = ringStep; v <= ext; v += ringStep) {
        ctx.beginPath(); ctx.arc(cx, cy, radiusOf(v), 0, Math.PI * 2); ctx.stroke();
      }
      if (flat) ctx.strokeRect(cx - R, cy - R, 2 * R, 2 * R);
      for (let h = 0; h < 360; h += 45) {
        const [x, y] = toScreen(ext, h);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      }
      // What the spot actually projects: everything past the outer cone is dimmed out, and the
      // inner ring marks where the cone's own falloff starts.
      const coneLabels = [];
      if (app.doc.lightType === 'spot') {
        const cone = app.doc.cone;
        const ring = (deg, dash, name, turn) => {
          const r = radiusOf(deg);
          ctx.save();
          ctx.setLineDash(dash.map((n) => n * dpr));
          ctx.strokeStyle = LABEL;
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
          coneLabels.push([`${name} ${+deg.toFixed(1)}°`, cx + r * Math.cos(turn), cy + r * Math.sin(turn)]);
        };
        if (cone.outer < ext) {
          // The mask already has the cone baked in when Apply cone is on, so only the profile map shades it.
          if (!flat) {
            ctx.save();
            ctx.fillStyle = 'rgba(8,8,9,0.72)';
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.arc(cx, cy, (cone.outer / ext) * R, 0, Math.PI * 2, true);
            ctx.fill();
            ctx.restore();
          }
          ring(cone.outer, [4, 4], 'Outer cone', -Math.PI / 3);
        }
        if (cone.inner > 0 && cone.inner < ext) ring(cone.inner, [1, 3], 'Inner cone', Math.PI / 3);
      }
      ctx.fillStyle = LABEL;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [h, s] of [[0, 'C0'], [90, 'C90'], [180, 'C180'], [270, 'C270']]) {
        const a = (h * Math.PI) / 180, r = R + 12 * dpr;
        ctx.fillText(s, cx - r * Math.cos(a) + (h === 0 ? 2 * dpr : h === 180 ? -2 * dpr : 0), cy + r * Math.sin(a));
      }
      ctx.textAlign = 'left';
      ctx.fillText(`${+(+ext).toFixed(1)}°`, cx + 3 * dpr, cy - R + 8 * dpr);

      // The outlines a shell is built from, so the mesh can be judged against the mask.
      if (flat && app.built && app.doc.lc.shell.on) {
        ctx.save();
        ctx.strokeStyle = COOL;
        ctx.lineWidth = 1.25 * dpr;
        for (const loop of app.built.loops) {
          if (loop.hole && !app.doc.lc.shell.holes) continue;
          ctx.setLineDash(loop.hole ? [3 * dpr, 3 * dpr] : []);
          ctx.beginPath();
          loop.pts.forEach(([x, y], i) => { if (i) ctx.lineTo(cx + x * R, cy - y * R); else ctx.moveTo(cx + x * R, cy - y * R); });
          ctx.closePath();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Slice plane through the centre. In Light cone mode it is the first card, and the rest follow it.
      const b = bearingNow();
      const cardTags = [];
      // Lines get a dark outline under the colour, so they read on a bright mask as well as a dark one.
      const halo = (path, width, color, dash) => {
        ctx.save();
        ctx.setLineDash(dash ? dash.map((n) => n * dpr) : []);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = (width + 2.5) * dpr; path(); ctx.stroke();
        ctx.strokeStyle = color; ctx.lineWidth = width * dpr; path(); ctx.stroke();
        ctx.restore();
      };
      const seg = (ax, ay, bx, by) => () => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); };
      if (flat && app.doc.lc.cards.on) {
        const lc = app.doc.lc;
        const count = Math.max(1, Math.min(8, Math.round(lc.cards.count)));
        // A card is not a slice: it looks through the beam across its line and sums everything in a
        // band as wide as Look-through. What it doesn't see is dimmed, and arrows show the way it looks.
        const [ax, ay] = toScreen(ext, b), [bx, by] = toScreen(ext, b + 180);
        const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        const hw = Math.max(0, Math.min(1, lc.depth)) * R;
        if (hw < R * 0.99) {
          ctx.save();
          ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.beginPath();
          ctx.rect(cx - R - 2, cy - R - 2, 2 * R + 4, 2 * R + 4);
          const far = R * 1.5;
          ctx.moveTo(cx - ux * far + nx * hw, cy - uy * far + ny * hw); ctx.lineTo(cx - ux * far - nx * hw, cy - uy * far - ny * hw);
          ctx.lineTo(cx + ux * far - nx * hw, cy + uy * far - ny * hw); ctx.lineTo(cx + ux * far + nx * hw, cy + uy * far + ny * hw);
          ctx.closePath();
          ctx.fill('evenodd');
          ctx.restore();
          if (hw >= 1) {
            for (const sgn of [1, -1]) {
              const ox = nx * hw * sgn, oy = ny * hw * sgn, reach = Math.sqrt(Math.max(R * R - hw * hw, 0));
              halo(seg(cx + ox - ux * reach, cy + oy - uy * reach, cx + ox + ux * reach, cy + oy + uy * reach), 1.25, WARM, [4, 4]);
            }
          }
        }
        // Arrows across the band: the way the card looks through the beam.
        if (hw >= 1) {
          for (const off of [-0.55, 0.55]) {
            const px = cx + ux * R * off, py = cy + uy * R * off, tip = Math.min(hw, R * 0.5) * 0.8, head = 7 * dpr;
            const tx = px + nx * tip, ty = py + ny * tip;
            halo(() => {
              ctx.beginPath(); ctx.moveTo(px - nx * tip, py - ny * tip); ctx.lineTo(tx, ty);
              ctx.moveTo(tx, ty); ctx.lineTo(tx - nx * head + ux * head * 0.6, ty - ny * head + uy * head * 0.6);
              ctx.moveTo(tx, ty); ctx.lineTo(tx - nx * head - ux * head * 0.6, ty - ny * head - uy * head * 0.6);
            }, 1.5, WARM);
          }
        }
        for (let c = 1; c < count; c++) {
          const h = b + (c * 180) / count;
          const [px, py] = toScreen(ext, h), [qx, qy] = toScreen(ext, h + 180);
          halo(seg(px, py, qx, qy), 1.5, WARM, [7, 5]);
          cardTags.push([lc.cards.perCard ? `Card ${c + 1}` : `Card ${c + 1}, same picture`, px, py]);
        }
      }
      const [x0, y0] = toScreen(ext, b), [x1, y1] = toScreen(ext, b + 180);
      const [x2, y2] = toScreen(ext, b + 90), [x3, y3] = toScreen(ext, b + 270);
      if (app.view.showPerp && !flat) halo(seg(x2, y2, x3, y3), 1, COOL, [3, 4]);
      halo(seg(x0, y0, x1, y1), flat ? 2 : 1.25, WARM);
      ctx.strokeStyle = WARM; ctx.lineWidth = dpr;
      for (const [hx, hy] of [[x0, y0], [x1, y1]]) {
        ctx.beginPath(); ctx.arc(hx, hy, 5 * dpr, 0, Math.PI * 2);
        if (app.view.bearingLock) { ctx.fillStyle = '#09090a'; ctx.fill(); ctx.stroke(); } else { ctx.fillStyle = WARM; ctx.fill(); }
      }
      // Names the two lines, since the chart below them plots what they cross.
      const tag = (text, x, y, color) => {
        const w = ctx.measureText(text).width + 8 * dpr, h = 15 * dpr, edge = 4 * dpr;
        // Far enough in from the rim that the whole name sits inside the circle.
        const d = Math.hypot(cx - x, cy - y) || 1, inward = Math.max(44 * dpr, w / 2 + 14 * dpr);
        // Kept inside the view, so a long name near the rim isn't cut off.
        const tx = Math.min(Math.max(x + ((cx - x) / d) * inward, w / 2 + edge), ctx.canvas.width - w / 2 - edge);
        const ty = Math.min(Math.max(y + ((cy - y) / d) * inward, h / 2 + edge), ctx.canvas.height - h / 2 - edge);
        ctx.fillStyle = 'rgba(9,9,10,0.82)';
        ctx.fillRect(tx - w / 2, ty - h / 2, w, h);
        ctx.fillStyle = color;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, tx, ty);
      };
      const cname = (h) => `C${Math.round(((h % 360) + 360) % 360)}`;
      if (!flat) tag(`Slice ${cname(b)} to ${cname(b + 180)}`, x0, y0, WARM);
      else {
        const lc = app.doc.lc, one = Math.round(lc.cards.count) <= 1;
        const sees = lc.depth <= 0.001 ? 'a slice down the middle' : lc.depth >= 0.99 ? 'sees through the whole beam' : 'sees through the shaded band';
        tag(!lc.cards.on ? 'Side view' : one && lc.cards.billboard ? `Card, faces camera: ${sees}` : `Card 1: ${sees}`, x0, y0, WARM);
        for (const [text, x, y] of cardTags) tag(text, x, y, WARM);
      }
      if (app.view.showPerp && !flat) tag('Across', x2, y2, COOL);
      for (const [text, lx, ly] of coneLabels) {
        const w = ctx.measureText(text).width + 8 * dpr, h = 15 * dpr;
        ctx.fillStyle = 'rgba(9,9,10,0.82)';
        ctx.fillRect(lx - w / 2, ly - h / 2, w, h);
        ctx.fillStyle = LABEL;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, lx, ly);
      }

      const l = app.activeLayer();
      if (l) outline(l);
      if (drag === 'aim' || drag === 'edge') {
        // Shows where the middle is while something is being moved, and lights up once it has caught.
        ctx.strokeStyle = centred ? WARM : LABEL;
        ctx.lineWidth = (centred ? 2 : 1) * dpr;
        ctx.beginPath(); ctx.arc(cx, cy, CENTRE_SNAP * dpr, 0, Math.PI * 2); ctx.stroke();
      }
      for (const hd of handles()) {
        const [x, y] = toScreen(hd.at[0], hd.at[1]);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000';
        ctx.beginPath(); ctx.rect(x - 4 * dpr, y - 4 * dpr, 8 * dpr, 8 * dpr); ctx.fill(); ctx.stroke();
      }
    }

    // The opening mask, shaded like the map and scaled into the square.
    function drawMask(mode) {
      ctx.clearRect(0, 0, W, H);
      const mask = app.mask;
      if (!mask) return;
      if (mask.M !== maskShaded || mode !== maskKey) {
        maskShaded = mask.M; maskKey = mode;
        if (!maskCanvas) maskCanvas = document.createElement('canvas');
        maskCanvas.width = maskCanvas.height = mask.size;
        const mctx = maskCanvas.getContext('2d');
        const out = mctx.createImageData(mask.size, mask.size), d = new Uint32Array(out.data.buffer), table = app.mapTable(mode, shade);
        for (let i = 0; i < d.length; i++) d[i] = table[Math.min(65535, (mask.M[i] * 65535) | 0)] | 0xff000000;
        mctx.putImageData(out, 0, 0);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(maskCanvas, cx - R, cy - R, 2 * R, 2 * R);
    }

    const pos = (e) => {
      const r = canvas.getBoundingClientRect(), s = canvas.width / r.width;
      return [(e.clientX - r.left) * s, (e.clientY - r.top) * s];
    };

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = pos(e), dpr = window.devicePixelRatio || 1;
      const near = (a, b) => Math.hypot(a - x, b - y) < 9 * dpr;
      // The slice only moves from its own handles, so a stray click on the map can't rotate it.
      drag = null;
      if (!app.view.bearingLock) {
        const [ax, ay] = toScreen(ext, bearingNow()), [bx, by] = toScreen(ext, bearingNow() + 180);
        if (near(ax, ay)) drag = 'bearing';
        else if (near(bx, by)) drag = 'bearing-opposite';
      }
      for (const hd of handles()) {
        const [hx, hy] = toScreen(hd.at[0], hd.at[1]);
        if (near(hx, hy)) drag = hd.id;
      }
      if (drag) move(e);
    });

    function move(e) {
      const [x, y] = pos(e);
      const [v, h] = fromScreen(x, y);
      const within = flat ? Math.abs(x - cx) <= R && Math.abs(y - cy) <= R : v <= ext;
      app.setMapReadout(within ? v : null, h, flat ? [(x - cx) / R, (cy - y) / R] : null);
      if (!drag) return;
      const l = app.activeLayer();
      const vc = flat ? Math.min(v, 89) : Math.min(v, ext);
      if (drag === 'bearing') { app.dragBearing(h, e.shiftKey); return; }
      if (drag === 'bearing-opposite') { app.dragBearing(h + 180, e.shiftKey); return; }
      const round = (n) => Math.round(n * 10) / 10;
      // Close to the middle means the middle. Shift places it freely, as it does for the slice.
      centred = (drag === 'aim' || drag === 'edge') && !e.shiftKey && Math.hypot(x - cx, y - cy) < CENTRE_SNAP * (window.devicePixelRatio || 1);
      if (drag === 'aim') { l.aimV = centred ? 0 : round(vc); l.aimH = centred ? 0 : round(h); }
      if (drag === 'radius') l.radius = round(P.gridToLayer(l, vc, h)[0]);
      if (drag === 'size') l.size = Math.max(0.5, Math.min(85, round(P.gridToLayer(l, vc, h)[0])));
      if (drag === 'outer') l.outer = round(P.gridToLayer(l, vc, h)[0]);
      if (drag === 'rectWidth' || drag === 'rectHeight') {
        const [x, y] = P.layerToRect(l, ...P.gridToLayer(l, vc, h));
        const along = Math.abs(drag === 'rectWidth' ? x : y);
        l[drag === 'rectWidth' ? 'width' : 'height'] = Math.max(0.5, Math.min(85, round((Math.atan(along) * 180) / Math.PI)));
      }
      if (drag === 'edge') {
        if (centred) l.edge = 0; else { l.bearing = round(h); l.edge = round(vc); }
      }
      app.changed(true);
    }

    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', () => {
      // The slice is a view setting. A card's bearing is part of the cone, so it is an undo step.
      if (drag && (!drag.startsWith('bearing') || coneMode())) app.commit();
      drag = null;
      if (centred) { centred = false; app.requestDraw(); }
    });
    canvas.addEventListener('pointerleave', () => app.setMapReadout(null));
    return { draw, invalidate() { img = null; traceKey = ''; maskShaded = null; } };
  };

  // The light cone from the side, opening on the left, with its brightness along the length drawn
  // over it. The white curve is the falloff being edited. The warm one is what comes out once the
  // beam's spreading has dimmed it.
  P.Length = function (canvas, app) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, drag = -1, shown = null, beam = null;
    const pad = () => ({ l: 44 * dpr, r: 14 * dpr, t: 12 * dpr, b: 22 * dpr });
    const xOf = (a) => { const p = pad(); return p.l + a * (W - p.l - p.r); };
    const yOf = (v) => { const p = pad(); return p.t + (1 - Math.min(v, 1.05) / 1.05) * (H - p.t - p.b); };
    const fromX = (x) => { const p = pad(); return Math.max(0, Math.min(1, (x - p.l) / (W - p.l - p.r))); };
    const fromY = (y) => { const p = pad(); return Math.max(0, Math.min(1, (1 - (y - p.t) / (H - p.t - p.b)) * 1.05)); };
    const points = () => app.doc.lc.falloff;

    function draw() {
      fit(canvas);
      dpr = window.devicePixelRatio || 1; W = canvas.width; H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (!app.built) return;
      const p = pad(), lc = app.doc.lc, shape = app.built.shape;
      const side = app.side;
      if (side) {
        if (side.tex !== shown) {
          // Turned a quarter, so the card's top, where the opening is, lands on the left.
          shown = side.tex;
          if (!beam) beam = document.createElement('canvas');
          beam.width = side.h; beam.height = side.cw;
          const bctx = beam.getContext('2d');
          const out = bctx.createImageData(side.h, side.cw), d = out.data;
          for (let y = 0, o = 0; y < side.cw; y++) {
            for (let x = 0; x < side.h; x++, o += 4) {
              d[o] = d[o + 1] = d[o + 2] = Math.pow(Math.min(1, side.tex[y + x * side.w]), 1 / 2.2) * 255;
              d[o + 3] = 255;
            }
          }
          bctx.putImageData(out, 0, 0);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(beam, p.l, p.t, W - p.l - p.r, H - p.t - p.b);
      }
      ctx.font = FONT.replace('11px', 11 * dpr + 'px');
      ctx.lineWidth = dpr; ctx.strokeStyle = GRID; ctx.fillStyle = LABEL;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((n) => shape.L / n <= 12) || 2000;
      for (let cm = 0; cm <= shape.L + 1e-6; cm += step) {
        const x = xOf(cm / shape.L);
        ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, H - p.b); ctx.stroke();
        ctx.fillText(`${cm} cm`, x, H - p.b + 5 * dpr);
      }
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const y = yOf(t);
        ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(W - p.r, y); ctx.stroke();
        ctx.fillText(`${t * 100}%`, p.l - 6 * dpr, y);
      }
      const I = app.built.I;
      ctx.strokeStyle = WARM; ctx.lineWidth = 1.75 * dpr;
      ctx.beginPath();
      for (let i = 0; i <= 256; i++) { const x = xOf(i / 256), y = yOf(I[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
      const pts = points();
      const T = P.curveTable(pts.map((q) => ({ a: q.a * 180, v: q.v, s: q.s || 0 })), false);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = dpr;
      ctx.beginPath();
      for (let i = 0; i <= 512; i++) { const x = xOf(i / 512), y = yOf(Math.min(1, T[Math.round((i / 512) * 1800)])); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
      pts.forEach((q, i) => {
        ctx.fillStyle = i === drag ? WARM : '#fff'; ctx.strokeStyle = '#000';
        ctx.beginPath(); ctx.arc(xOf(q.a), yOf(q.v), 4.5 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.fillStyle = LABEL; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText('Opening', p.l + 5 * dpr, p.t + 3 * dpr);
      ctx.textAlign = 'right';
      ctx.fillText(lc.cards.on ? 'Card 1 as exported: the shaded band on the mask, seen from the side' : 'Side view of the beam', W - p.r - 5 * dpr, p.t + 3 * dpr);
    }

    const pos = (e) => {
      const r = canvas.getBoundingClientRect(), s = canvas.width / r.width;
      return [(e.clientX - r.left) * s, (e.clientY - r.top) * s];
    };
    const hit = (x, y) => points().findIndex((q) => Math.hypot(xOf(q.a) - x, yOf(q.v) - y) < 9 * dpr);
    const round = (n) => Math.round(n * 1000) / 1000;

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = pos(e), i = hit(x, y), pts = points();
      if (i < 0) return;
      // The two ends stay, so the curve always covers the whole length.
      if (e.button === 2) {
        if (i > 0 && i < pts.length - 1) { pts.splice(i, 1); app.changed(); app.commit(); }
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      drag = i;
      app.requestDraw();
    });
    canvas.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e), pts = points();
      canvas.style.cursor = hit(x, y) >= 0 ? 'grab' : 'crosshair';
      if (drag < 0) return;
      const q = pts[drag];
      if (drag > 0 && drag < pts.length - 1) q.a = round(Math.max(pts[drag - 1].a + 0.005, Math.min(pts[drag + 1].a - 0.005, fromX(x))));
      q.v = round(Math.min(1, fromY(y)));
      app.changed(true);
    });
    const release = () => { if (drag >= 0) { drag = -1; app.commit(); app.requestDraw(); } };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('dblclick', (e) => {
      const [x, y] = pos(e), pts = points();
      if (hit(x, y) >= 0) return;
      const a = round(fromX(x));
      if (pts.some((q) => Math.abs(q.a - a) < 0.005)) return;
      pts.push({ a, v: round(Math.min(1, fromY(y))), s: 0 });
      pts.sort((m, n) => m.a - n.a);
      app.changed();
      app.commit();
    });
    return { draw };
  };

  P.Curve = function (canvas, app) {
    const ctx = canvas.getContext('2d');
    let drag = null, W = 0, H = 0, dpr = 1;
    const pad = () => ({ l: 44 * dpr, r: 14 * dpr, t: 10 * dpr, b: 22 * dpr });

    const xOf = (v) => { const p = pad(); return p.l + (v / app.view.mapExtent) * (W - p.l - p.r); };
    const yOf = (n) => {
      const p = pad(), h = H - p.t - p.b;
      const t = app.view.curveScale === 'stops' ? Math.max(0, 1 + Math.log2(Math.max(n, 1e-6)) / STOPS) : Math.min(n, 1.05) / 1.05;
      return p.t + (1 - t) * h;
    };
    const fromX = (x) => { const p = pad(); return Math.max(0, Math.min(app.view.mapExtent, ((x - p.l) / (W - p.l - p.r)) * app.view.mapExtent)); };
    const fromY = (y) => {
      const p = pad(), h = H - p.t - p.b;
      const t = Math.max(0, Math.min(1, 1 - (y - p.t) / h));
      return app.view.curveScale === 'stops' ? (t <= 0 ? 0 : Math.pow(2, (t - 1) * STOPS)) : t * 1.05;
    };

    function plot(N, bearing, color, dash, width) {
      if (!N) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = (width || 1.5) * dpr;
      ctx.setLineDash(dash ? dash.map((d) => d * dpr) : []);
      ctx.beginPath();
      const ext = app.view.mapExtent;
      for (let i = 0; i <= 512; i++) {
        const v = (i / 512) * ext;
        const x = xOf(v), y = yOf(P.sample(N, v, bearing) * app.coneAt(v));
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function points() {
      const l = app.activeLayer();
      if (!l) return [];
      if (l.type === 'curve') return l.points.map((p, i) => ({ i, v: p.a, n: p.v, kind: 'curve' }));
      if (l.type === 'sliders') {
        const arr = app.view.sliderPlane === 'c90' && l.c90 ? l.c90 : l.c0;
        return arr.map((n, i) => ({ i, v: i * (l.step || 10), n, kind: 'slider' }));
      }
      return [];
    }

    function draw() {
      fit(canvas);
      dpr = window.devicePixelRatio || 1; W = canvas.width; H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      ctx.font = FONT.replace('11px', 11 * dpr + 'px');
      const p = pad(), ext = app.view.mapExtent;
      ctx.lineWidth = dpr; ctx.strokeStyle = GRID; ctx.fillStyle = LABEL;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let v = 0; v <= ext; v += ext > 90 ? 20 : 10) {
        const x = xOf(v);
        ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, H - p.b); ctx.stroke();
        ctx.fillText(`${v}°`, x, H - p.b + 5 * dpr);
      }
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const ticks = app.view.curveScale === 'stops'
        ? [0, -3, -6, -9, -12].map((s) => [Math.pow(2, s), s === 0 ? '0 EV' : `${s}`])
        : [0, 0.25, 0.5, 0.75, 1].map((t) => [t, `${t * 100}%`]);
      for (const [n, s] of ticks) {
        const y = yOf(n);
        ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(W - p.r, y); ctx.stroke();
        ctx.fillText(s, p.l - 6 * dpr, y);
      }
      if (app.doc.lightType === 'spot') {
        const cone = app.doc.cone;
        const mark = (deg, dash, name, side) => {
          const x = xOf(deg);
          ctx.save();
          ctx.setLineDash(dash.map((n) => n * dpr));
          ctx.strokeStyle = LABEL;
          ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, H - p.b); ctx.stroke();
          ctx.restore();
          ctx.fillStyle = LABEL;
          ctx.textAlign = side; ctx.textBaseline = 'top';
          ctx.fillText(name, x + (side === 'left' ? 4 : -4) * dpr, p.t + 2 * dpr);
        };
        if (cone.outer < ext) {
          const x = xOf(cone.outer);
          ctx.fillStyle = 'rgba(8,8,9,0.6)';
          ctx.fillRect(x, p.t, W - p.r - x, H - p.t - p.b);
          mark(cone.outer, [4, 4], 'Outer cone', 'left');
        }
        if (cone.inner > 0 && cone.inner < ext) mark(cone.inner, [1, 3], 'Inner cone', 'right');
      }
      const b = app.view.bearing;
      if (app.ref) plot(app.ref.N, b, '#b8b8b4', [2, 3], 1.25);
      if (app.view.showPerp) {
        plot(app.comp.N, b + 90, COOL, [5, 3], 1.25);
        plot(app.comp.N, b + 270, COOL, [1, 3], 1.25);
      }
      plot(app.comp.N, b + 180, WARM, [1, 3], 1.25);
      plot(app.comp.N, b, WARM, null, 1.75);

      // Says which planes of the profile the lines are, to match the Slice line on the map. A line down,
        // so it clears the cone labels along the top.
      {
        const c = (h) => `C${Math.round(((h % 360) + 360) % 360)}`;
        const items = [[`${c(b)} solid`, WARM], [`${c(b + 180)} dotted`, WARM]];
        if (app.view.showPerp) items.push([`${c(b + 90)} and ${c(b + 270)} across`, COOL]);
        ctx.textAlign = 'right'; ctx.textBaseline = 'top';
        let x = W - p.r - 6 * dpr;
        for (let i = items.length - 1; i >= 0; i--) {
          ctx.fillStyle = items[i][1]; ctx.fillText(items[i][0], x, p.t + 18 * dpr);
          x -= ctx.measureText(items[i][0]).width + 12 * dpr;
        }
        ctx.fillStyle = LABEL; ctx.fillText('Slice through the profile:', x, p.t + 18 * dpr);
      }

      const l = app.activeLayer();
      if (l && (l.type === 'curve' || l.type === 'sliders')) {
        const pts = points();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = dpr;
        ctx.beginPath();
        if (l.type === 'curve') {
          const T = P.curveTable([...l.points].sort((a, c) => a.a - c.a), false);
          for (let i = 0; i <= 512; i++) {
            const v = (i / 512) * ext, x = xOf(v), y = yOf(T[Math.round(v * 10)]);
            if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          }
        } else {
          pts.forEach((q, i) => { if (i) ctx.lineTo(xOf(q.v), yOf(q.n)); else ctx.moveTo(xOf(q.v), yOf(q.n)); });
        }
        ctx.stroke();
        for (const q of pts) {
          if (q.v > ext) continue;
          const sel = l.type === 'curve' && app.view.selectedPoint === q.i;
          ctx.fillStyle = sel ? WARM : '#fff'; ctx.strokeStyle = '#000';
          ctx.beginPath(); ctx.arc(xOf(q.v), yOf(q.n), 4.5 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    }

    const pos = (e) => {
      const r = canvas.getBoundingClientRect(), s = canvas.width / r.width;
      return [(e.clientX - r.left) * s, (e.clientY - r.top) * s];
    };
    const hit = (x, y) => points().find((q) => q.v <= app.view.mapExtent && Math.hypot(xOf(q.v) - x, yOf(q.n) - y) < 9 * dpr);

    canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = pos(e);
      const q = hit(x, y);
      if (!q) {
        // Nothing under the cursor: a drag from here draws, once it has moved far enough to not be a click.
        if (e.button === 0) { canvas.setPointerCapture(e.pointerId); drag = { kind: 'pending', x, y }; }
        return;
      }
      if (e.button === 2 && q.kind === 'curve') { app.removePoint(q.i); return; }
      canvas.setPointerCapture(e.pointerId);
      drag = q;
      if (q.kind === 'curve') { app.view.selectedPoint = q.i; app.syncInspector(true); }
      app.requestDraw();
    });
    canvas.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e);
      canvas.style.cursor = hit(x, y) ? 'grab' : 'crosshair';
      if (!drag) return;
      if (drag.kind === 'pending') {
        if (Math.hypot(x - drag.x, y - drag.y) < 4 * dpr) return;
        const target = app.beginStroke();
        drag = { kind: 'stroke', l: target, base: target.points ? target.points.map((p) => ({ ...p })) : null, bins: new Map(), last: [fromX(drag.x), Math.min(1, fromY(drag.y))] };
      }
      const l = drag.kind === 'stroke' ? drag.l : app.activeLayer();
      const n = Math.min(1, fromY(y));
      if (drag.kind === 'stroke') {
        paintStroke(fromX(x), n);
        app.changed(true);
        return;
      }
      if (drag.kind === 'curve') {
        const pt = l.points[drag.i];
        const prev = l.points[drag.i - 1], next = l.points[drag.i + 1];
        let a = fromX(x);
        if (prev) a = Math.max(a, prev.a + 0.1);
        if (next) a = Math.min(a, next.a - 0.1);
        pt.a = Math.round(a * 10) / 10; pt.v = Math.round(n * 1000) / 1000;
      } else {
        app.sliderArray(l)[drag.i] = Math.round(n * 1000) / 1000;
      }
      app.changed(true);
    });
    canvas.addEventListener('pointerup', () => {
      if (drag && drag.kind === 'stroke') {
        if (drag.base) {
          drag.l.points = P.applyStroke(drag.base, P.simplifyCurve(strokePoints(), 0.006));
          app.view.selectedPoint = 0;
          app.syncInspector(true);
        }
        app.changed();
        app.commit();
      } else if (drag && drag.kind !== 'pending') {
        app.commit();
      }
      drag = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const strokePoints = () => [...drag.bins.entries()].sort((p, q) => p[0] - q[0]).map(([k, v]) => ({ a: k / 2, v, s: 0 }));

    // Fills every half degree between pointer events, so a fast drag leaves no gaps.
    function paintStroke(a, n) {
      const [a0, n0] = drag.last;
      const steps = Math.max(1, Math.ceil(Math.abs(a - a0) * 2));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const at = a0 + (a - a0) * t, value = Math.round((n0 + (n - n0) * t) * 1000) / 1000;
        if (drag.base) {
          drag.bins.set(Math.round(at * 2), value);
        } else {
          const arr = app.sliderArray(drag.l);
          const index = Math.round(at / (drag.l.step || 10));
          if (index >= 0 && index < arr.length) arr[index] = value;
        }
      }
      drag.last = [a, n];
      if (drag.base) drag.l.points = P.applyStroke(drag.base, strokePoints());
    }
    canvas.addEventListener('dblclick', (e) => {
      const l = app.activeLayer();
      if (!l || l.type !== 'curve') return;
      const [x, y] = pos(e);
      if (hit(x, y)) return;
      const a = Math.round(fromX(x) * 10) / 10;
      l.points.push({ a, v: Math.round(Math.min(1, fromY(y)) * 1000) / 1000, s: 0 });
      l.points.sort((p, q) => p.a - q.a);
      app.view.selectedPoint = l.points.findIndex((p) => p.a === a);
      app.syncInspector(true);
      app.changed();
      app.commit();
    });
    return { draw };
  };
})();
