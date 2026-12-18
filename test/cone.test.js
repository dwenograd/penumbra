// Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const P = require('../js/core.js');
const C = require('../js/cone.js');

const S = 128;
const base = { enabled: true, blend: 'add', gain: 0, mix: 1, aimV: 0, aimH: 0, roll: 0, squash: 1 };
const doc = (layers, extra = {}) => ({ name: 'test', symmetry: 'none', output: { mode: 'peak', peak: 2000, flux: 800, watts: 10 }, layers, ...extra });
const beam = (id, radius, extra = {}) => ({ id, type: 'beam', ...base, radius, soft: 1, taper: 0, ...extra });
const at = (M, x, y) => C.sampleMask(M, S, x, y);
const disc = (radius, field = 30) => P.compositeMask(doc([beam(1, radius)]), S, field).M;

test('the mask shows a beam as a disc of the right size', () => {
  const M = disc(10);
  const r = Math.tan(10 * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  assert.ok(at(M, 0, 0) > 0.99);
  assert.ok(at(M, r * 0.8, 0) > 0.95 && at(M, 0, r * 0.8) > 0.95);
  assert.ok(at(M, r * 1.25, 0) < 0.02 && at(M, 0, -r * 1.25) < 0.02);
  assert.ok(at(M, 0.95, 0.95) === 0);
});

test('the mask is laid out like the map: C0 left, C90 down', () => {
  const lobe = (aimH) => P.compositeMask(doc([beam(1, 5, { aimV: 15, aimH })]), S, 30).M;
  const r = Math.tan(15 * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  assert.ok(at(lobe(0), -r, 0) > 0.9 && at(lobe(0), r, 0) < 0.01);
  assert.ok(at(lobe(90), 0, -r) > 0.9 && at(lobe(90), 0, r) < 0.01);
});

test('the mask and the profile agree on the same light', () => {
  const d = doc([beam(1, 12, { aimV: 10, aimH: 40, soft: 6 }), { id: 2, type: 'ring', ...base, radius: 20, width: 4, soft: 2 }]);
  const N = P.composite(d).N, mask = P.compositeMask(d, S, 30);
  const reach = Math.tan(30 * Math.PI / 180);
  for (const [x, y] of [[0, 0], [0.3, 0.1], [-0.4, 0.35], [0.1, -0.6]]) {
    const v = Math.atan(Math.hypot(x, y) * reach) * 180 / Math.PI;
    let h = Math.atan2(-y, -x) * 180 / Math.PI;
    if (h < 0) h += 360;
    // The two grids peak at slightly different samples, so compare shapes relative to the centre.
    assert.ok(Math.abs(at(mask.M, x, y) / at(mask.M, 0, 0) - P.sample(N, v, h) / P.sample(N, 0, 0)) < 0.06, `at ${x}, ${y}`);
  }
});

test('mask symmetry mirrors and averages', () => {
  const off = beam(1, 6, { aimV: 14, aimH: 45 });
  const q = P.compositeMask(doc([off], { symmetry: 'quadrant' }), S, 30).M;
  const r = Math.tan(14 * Math.PI / 180) / Math.tan(30 * Math.PI / 180) * Math.SQRT1_2;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) assert.ok(at(q, sx * r, sy * r) > 0.8);
  const a = P.compositeMask(doc([off], { symmetry: 'axial' }), S, 30).M;
  assert.ok(Math.abs(at(a, r * Math.SQRT2, 0) - at(a, 0, r * Math.SQRT2)) < 0.02);
  assert.ok(at(a, r * Math.SQRT2, 0) > 0.05);
});

test('a spot cone can be baked into the mask', () => {
  const wide = doc([beam(1, 60, { soft: 0.1 })]);
  const M = P.compositeMask(wide, S, 40, { inner: 0, outer: 20 }).M;
  const edge = Math.tan(20 * Math.PI / 180) / Math.tan(40 * Math.PI / 180);
  assert.ok(at(M, 0, 0) > 0.99 && at(M, edge * 1.1, 0) === 0 && at(M, edge * 0.5, 0) > 0.3);
});

test('polygon, perforation and vent layers cut the shapes they name', () => {
  const shape = (l) => P.compositeMask(doc([{ id: 1, ...base, ...l }]), S, 30).M;
  const T = (deg) => Math.tan(deg * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  const square = shape({ type: 'poly', sides: 4, radius: 20, star: 0, soft: 0.5 });
  // A corner points at C0, so the corners are on the axes and the diagonals are cut short.
  assert.ok(at(square, T(20) * 0.9, 0) > 0.9 && at(square, T(20) * 0.75, T(20) * 0.75) < 0.01);
  const star = shape({ type: 'poly', sides: 5, radius: 20, star: 0.6, soft: 0.5 });
  let area = (M) => M.reduce((a, b) => a + b, 0);
  assert.ok(area(star) < area(shape({ type: 'poly', sides: 5, radius: 20, star: 0, soft: 0.5 })) * 0.7);
  const holes = shape({ type: 'grid', pitch: 8, open: 0.5, soft: 0.2, shape: 'round', stagger: false });
  assert.ok(at(holes, 0, 0) > 0.95 && at(holes, T(4), T(4)) < 0.01 && at(holes, T(8), 0) > 0.9);
  const vent = shape({ type: 'vent', count: 3, width: 20, slot: 2, gap: 4, round: 0, soft: 0.2, lean: 0 });
  assert.ok(at(vent, 0, 0) > 0.95 && at(vent, 0, T(8)) > 0.9 && at(vent, 0, T(4)) < 0.01 && at(vent, 0, T(16)) < 0.01);
  assert.ok(at(vent, T(18), 0) > 0.9 && at(vent, T(22), 0) < 0.01);
});

test('an image layer lands the right way up and the right way round', () => {
  // Bright only in its top-left quarter.
  const w = 8, h = 8, bytes = new Uint8Array(w * h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) bytes[x + y * w] = 255;
  const l = { id: 1, type: 'image', ...base, size: 20, blur: 0, flip: false, data: { w, h, px: P.toBase64(bytes) } };
  const M = P.compositeMask(doc([l]), S, 30).M;
  const r = Math.tan(20 * Math.PI / 180) / Math.tan(30 * Math.PI / 180) / 2;
  assert.ok(at(M, -r, r) > 0.9, 'top left is lit');
  assert.ok(at(M, r, r) < 0.01 && at(M, -r, -r) < 0.01 && at(M, r, -r) < 0.01);
  const flipped = P.compositeMask(doc([{ ...l, id: 2, flip: true }]), S, 30).M;
  assert.ok(at(flipped, r, r) > 0.9 && at(flipped, -r, r) < 0.01);
});

test('a disc traces to one round loop', () => {
  const loops = C.contours(disc(15), S, { threshold: 0.5, detail: 1 });
  assert.strictEqual(loops.length, 1);
  const r = Math.tan(15 * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  assert.ok(Math.abs(loops[0].area - Math.PI * r * r) < 0.02);
  assert.ok(!loops[0].hole);
  for (const [x, y] of loops[0].pts) assert.ok(Math.abs(Math.hypot(x, y) - r) < 0.02);
});

test('loops run anticlockwise outside and clockwise around holes', () => {
  const ring = P.compositeMask(doc([{ id: 1, type: 'ring', ...base, radius: 15, width: 6, soft: 0.5 }]), S, 30).M;
  const loops = C.contours(ring, S, { threshold: 0.5 });
  assert.strictEqual(loops.length, 2);
  const signed = (pts) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const outer = loops.find((l) => !l.hole), hole = loops.find((l) => l.hole);
  assert.ok(outer && hole);
  assert.ok(signed(outer.pts) > 0 && signed(hole.pts) < 0);
});

test('separate openings trace separately, and merging joins them', () => {
  const vent = P.compositeMask(doc([{ id: 1, type: 'vent', ...base, count: 4, width: 18, slot: 1.5, gap: 3, round: 0.5, soft: 0.3, lean: 0 }]), S, 30).M;
  assert.strictEqual(C.contours(vent, S, { threshold: 0.5, merge: 0 }).length, 4);
  assert.strictEqual(C.contours(vent, S, { threshold: 0.3, merge: 1 }).length, 1);
});

test('a shape that runs off the mask still closes', () => {
  const loops = C.contours(disc(40), S, { threshold: 0.5 });
  assert.strictEqual(loops.length, 1);
  assert.ok(Math.abs(loops[0].area - 4) < 0.15);
});

test('simplifying keeps corners and drops the points between them', () => {
  const pts = [];
  for (let i = 0; i < 40; i++) pts.push([-1 + i / 20, -1]);
  for (let i = 0; i < 40; i++) pts.push([1, -1 + i / 20]);
  for (let i = 0; i < 40; i++) pts.push([1 - i / 20, 1]);
  for (let i = 0; i < 40; i++) pts.push([-1, 1 - i / 20]);
  const out = C.simplifyLoop(pts, 0.01);
  assert.strictEqual(out.length, 4);
});

const settings = (extra = {}) => {
  const lc = C.defaults();
  Object.assign(lc, { field: 30, spreadMode: 'custom', width: 40, spread: 10, length: 200 }, extra);
  return lc;
};

test('the beam widens by its spread', () => {
  const s = C.shape(settings());
  assert.strictEqual(s.W0, 40);
  assert.ok(Math.abs(s.WL - (40 + 2 * 200 * Math.tan(10 * Math.PI / 180))) < 1e-9);
  const matched = C.shape(settings({ spreadMode: 'profile', start: 10 }));
  assert.ok(Math.abs(matched.W0 - 2 * 10 * Math.tan(30 * Math.PI / 180)) < 1e-9);
  assert.ok(Math.abs(matched.widthAt(90) / 2 - 100 * Math.tan(30 * Math.PI / 180)) < 1e-9);
});

test('brightness follows the falloff curve and dims as the beam spreads', () => {
  const flat = [{ a: 0, v: 1, s: 0 }, { a: 1, v: 1, s: 0 }];
  const none = C.intensity(settings({ falloff: flat, dim: 0 }));
  assert.ok(Math.abs(none[0] - 1) < 1e-6 && Math.abs(none[256] - 1) < 1e-6);
  const lc = settings({ falloff: flat, dim: 1 });
  const full = C.intensity(lc), s = C.shape(lc);
  assert.ok(Math.abs(full[256] - s.W0 / s.WL) < 1e-6);
  const fading = C.intensity(settings({ falloff: [{ a: 0, v: 1, s: 0 }, { a: 1, v: 0, s: 0 }], dim: 0 }));
  assert.ok(Math.abs(fading[128] - 0.5) < 0.01 && fading[256] === 0);
});

test('a card shows the beam from the side', () => {
  const lc = settings({ falloff: [{ a: 0, v: 1, s: 0 }, { a: 1, v: 1, s: 0 }], dim: 0 });
  lc.cards = { on: true, count: 1, perCard: true, trim: true, texW: 128, texH: 64 };
  const M = disc(15), I = C.intensity(lc);
  const bake = C.bakeCards(M, S, lc, I);
  const px = (x, y) => bake.tex[x + y * bake.w];
  assert.ok(px(64, 1) > 0.9 && px(64, 62) > 0.9, 'lit down the middle');
  assert.strictEqual(px(1, 1), 0);
  // The lit width on each row matches the beam's width there.
  const s = C.shape(lc), r = Math.tan(15 * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  for (const row of [2, 32, 61]) {
    let lit = 0;
    for (let x = 0; x < bake.w; x++) if (px(x, row) > 0.02) lit++;
    const expected = (r * s.widthAt(((row + 0.5) / bake.h) * s.L)) / (2 * bake.halfX) * bake.w;
    assert.ok(Math.abs(lit - expected) <= 3, `row ${row}: ${lit} against ${expected}`);
  }
});

test('each card sees the mask from its own side', () => {
  // A lobe off to one side shows off centre on the card along it, and centred on the card across it.
  const M = P.compositeMask(doc([beam(1, 5, { aimV: 15, aimH: 0 })]), S, 30).M;
  const centre = (bearing) => {
    const p = C.profile(M, S, bearing, 1);
    let sum = 0, weight = 0;
    for (let i = 0; i < S; i++) { sum += p[i] * (((i + 0.5) / S) * 2 - 1); weight += p[i]; }
    return sum / weight;
  };
  assert.ok(centre(0) < -0.3);
  assert.ok(Math.abs(centre(90)) < 0.02);
  // Depth 0 is the slice down the middle, which this lobe misses when seen from the side.
  assert.ok(P.maxOf(C.profile(M, S, 90, 0)) < 0.01);
});

test('built parts are well formed', () => {
  const lc = settings();
  lc.cards = { on: true, count: 3, perCard: true, trim: true, texW: 96, texH: 64 };
  lc.shell = { on: true, threshold: 0.5, merge: 0, detail: 0.6, holes: false, rings: 6 };
  lc.slices = { on: true, count: 8, gain: 1 };
  const built = C.build(disc(15), S, lc);
  assert.strictEqual(built.parts.length, 3);
  let tris = 0;
  for (const p of built.parts) {
    const n = p.pos.length / 3;
    assert.ok(n > 0 && p.nrm.length === n * 3 && p.uv0.length === n * 2 && p.uv1.length === n * 2 && p.col.length === n);
    assert.ok(p.idx.every((i) => i < n));
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(Math.hypot(p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]) - 1) < 1e-4);
      assert.ok(p.pos[i * 3 + 2] >= -1e-6 && p.pos[i * 3 + 2] <= 200 + 1e-6);
      assert.ok(p.uv0[i * 2] >= -1e-6 && p.uv0[i * 2] <= 1 + 1e-6 && p.uv0[i * 2 + 1] >= 0 && p.uv0[i * 2 + 1] <= 1);
      assert.ok(Number.isFinite(p.col[i]) && p.col[i] >= 0 && p.col[i] <= 1);
    }
    tris += p.idx.length / 3;
  }
  assert.strictEqual(tris, built.tris);
  const cards = built.parts[0], slices = built.parts[2];
  assert.strictEqual(cards.idx.length, 3 * 6);
  assert.strictEqual(slices.idx.length, 8 * 6);
});

test('the shell follows the outline and leans outward', () => {
  const lc = settings();
  lc.shell = { on: true, threshold: 0.5, merge: 0, detail: 1, holes: false, rings: 4 };
  const M = disc(15), loops = C.contours(M, S, lc.shell);
  const shell = C.buildShell(loops, M, S, lc, C.intensity(lc)), s = C.shape(lc);
  const r = Math.tan(15 * Math.PI / 180) / Math.tan(30 * Math.PI / 180);
  for (let i = 0; i < shell.pos.length / 3; i++) {
    const [x, y, z] = shell.pos.subarray(i * 3, i * 3 + 3), [nx, ny, nz] = shell.nrm.subarray(i * 3, i * 3 + 3);
    assert.ok(Math.abs(Math.hypot(x, y) - (r * s.widthAt(z)) / 2) < s.widthAt(z) * 0.02);
    assert.ok(nx * x + ny * y > 0, 'normal points away from the axis');
    assert.ok(nz < 0, 'and back toward the light, since the beam widens');
  }
});

test('noise textures tile and average to half', () => {
  for (const type of ['cloud', 'streak']) {
    const n = 64, T = C.noise(type, n, 3);
    let mean = 0, seam = 0, inner = 0;
    for (let i = 0; i < T.length; i++) { mean += T[i]; assert.ok(T[i] >= 0 && T[i] <= 1); }
    for (let y = 0; y < n; y++) {
      seam += Math.abs(T[y * n] - T[n - 1 + y * n]) + Math.abs(T[y] - T[y + (n - 1) * n]);
      inner += Math.abs(T[20 + y * n] - T[21 + y * n]) + Math.abs(T[y + 20 * n] - T[y + 21 * n]);
    }
    assert.ok(Math.abs(mean / T.length - 0.5) < 0.03, `${type} mean ${mean / T.length}`);
    assert.ok(seam < inner * 2.5 + 0.5, `${type} seam ${seam} against ${inner}`);
  }
  const dust = C.noise('dust', 64, 3);
  assert.ok(P.maxOf(dust) > 0.8);
});

function readPng(bytes) {
  assert.deepStrictEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = {};
  for (let p = 8; p < bytes.length;) {
    const len = v.getUint32(p), type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    assert.strictEqual(v.getUint32(p + 8 + len), zlib.crc32(bytes.subarray(p + 4, p + 8 + len)), `${type} checksum`);
    chunks[type] = bytes.subarray(p + 8, p + 8 + len);
    p += 12 + len;
  }
  return { head: chunks.IHDR, raw: zlib.inflateSync(chunks.IDAT) };
}

test('PNG files read back, at 8 and 16 bits', async () => {
  const tex = new Float32Array([0, 0.25, 0.5, 1, 1, 0.5, 0.25, 0]);
  const eight = readPng(await C.png(4, 2, C.encode(tex, 8)));
  assert.deepStrictEqual([...eight.head], [0, 0, 0, 4, 0, 0, 0, 2, 8, 0, 0, 0, 0]);
  assert.strictEqual(eight.raw.length, 2 * 5);
  assert.deepStrictEqual([...eight.raw.subarray(1, 5)], [0, 137, 188, 255]);
  const sixteen = readPng(await C.png(4, 2, C.encode(tex, 16)));
  assert.strictEqual(sixteen.head[8], 16);
  assert.deepStrictEqual([...sixteen.raw.subarray(1, 9)], [0, 0, 0x40, 0x00, 0x80, 0x00, 0xff, 0xff]);
});

test('noise is written as plain numbers, not display gamma', () => {
  assert.deepStrictEqual([...C.encode(new Float32Array([0, 0.5, 1]), 8, true)], [0, 128, 255]);
  assert.deepStrictEqual([...C.encode(new Float32Array([0, 0.5, 1]), 8)], [0, 188, 255]);
});

test('a PNG still writes without a compressor', async () => {
  const keep = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const big = new Uint8Array(300 * 300).map((_, i) => i & 255);
    const out = readPng(await C.png(300, 300, big));
    assert.strictEqual(out.raw.length, 300 * 301);
    assert.strictEqual(out.raw[1 + 77], 77);
  } finally { globalThis.CompressionStream = keep; }
});

test('the glb is valid and carries every attribute', async () => {
  const lc = settings();
  lc.cards = { on: true, count: 2, perCard: true, trim: true, texW: 64, texH: 64 };
  lc.shell = { on: true, threshold: 0.5, merge: 0, detail: 0.6, holes: false, rings: 4 };
  lc.slices = { on: true, count: 4, gain: 1 };
  const built = C.build(disc(15), S, lc);
  const image = await C.png(64, 64, C.encode(built.bake.tex, 8));
  const bytes = C.glb(built.parts, { axis: 'down', images: { card: image }, extras: { penumbra: 'abc' } });
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.strictEqual(v.getUint32(0, true), 0x46546c67);
  assert.strictEqual(v.getUint32(8, true), bytes.length);
  assert.strictEqual(bytes.length % 4, 0);
  const json = C.readGlb(bytes);
  assert.strictEqual(json.asset.extras.penumbra, 'abc');
  assert.strictEqual(json.meshes.length, 3);
  assert.strictEqual(json.materials.length, 3);
  assert.strictEqual(json.images.length, 1);
  const binStart = 20 + v.getUint32(12, true) + 8, binLength = v.getUint32(20 + v.getUint32(12, true), true);
  assert.strictEqual(binStart + binLength, bytes.length);
  assert.strictEqual(json.buffers[0].byteLength, binLength);
  for (const view of json.bufferViews) assert.ok(view.byteOffset % 4 === 0 && view.byteOffset + view.byteLength <= binLength);
  const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, widths = { 5126: 4, 5123: 2, 5125: 4 };
  for (const a of json.accessors) assert.ok(a.count * sizes[a.type] * widths[a.componentType] <= json.bufferViews[a.bufferView].byteLength);
  json.meshes.forEach((m, i) => {
    const prim = m.primitives[0], part = built.parts[i];
    for (const key of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0']) assert.strictEqual(json.accessors[prim.attributes[key]].count, part.pos.length / 3);
    assert.strictEqual(json.accessors[prim.indices].count, part.idx.length);
  });
  // Pointing down: the far end is 2 m below the opening, and nothing rises above it.
  const pos = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
  assert.ok(Math.abs(pos.min[1] + 2) < 1e-5 && Math.abs(pos.max[1]) < 1e-5);
  // The embedded image is the PNG that went in.
  const iv = json.bufferViews[json.images[0].bufferView];
  assert.deepStrictEqual([...bytes.subarray(binStart + iv.byteOffset, binStart + iv.byteOffset + 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('mirroring flips the mesh and its winding', () => {
  const lc = settings();
  lc.cards = { on: true, count: 1, perCard: true, trim: false, texW: 32, texH: 32 };
  const built = C.build(P.compositeMask(doc([beam(1, 5, { aimV: 15, aimH: 0 })]), S, 30).M, S, lc);
  const read = (mirror) => C.obj(built.parts, { axis: 'forward', mirror }).split('\n');
  const plain = read(false), mirrored = read(true);
  const firstV = (lines) => lines.find((l) => l.startsWith('v ')).split(' ').map(Number);
  assert.strictEqual(firstV(plain)[1], -firstV(mirrored)[1]);
  assert.notStrictEqual(plain.find((l) => l.startsWith('f ')), mirrored.find((l) => l.startsWith('f ')));
});

test('the obj lists every vertex and face', () => {
  const lc = settings();
  lc.slices = { on: true, count: 5, gain: 1 };
  lc.cards.on = false;
  const built = C.build(disc(15), S, lc), lines = C.obj(built.parts, {}).split('\n');
  assert.strictEqual(lines.filter((l) => l.startsWith('v ')).length, built.verts);
  assert.strictEqual(lines.filter((l) => l.startsWith('vt ')).length, built.verts);
  assert.strictEqual(lines.filter((l) => l.startsWith('f ')).length, built.tris);
});

test('the zip holds its files intact', () => {
  const files = [{ name: 'a.txt', data: 'hello' }, { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3, 4]) }];
  const bytes = C.zip(files, new Date(2026, 0, 2, 3, 4, 6));
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.strictEqual(v.getUint32(end, true), 0x06054b50);
  assert.strictEqual(v.getUint16(end + 10, true), 2);
  let at = v.getUint32(end + 16, true);
  for (const f of files) {
    assert.strictEqual(v.getUint32(at, true), 0x02014b50);
    const nameLength = v.getUint16(at + 28, true), offset = v.getUint32(at + 42, true), size = v.getUint32(at + 24, true);
    assert.strictEqual(Buffer.from(bytes.subarray(at + 46, at + 46 + nameLength)).toString(), f.name);
    assert.strictEqual(v.getUint32(offset, true), 0x04034b50);
    const body = bytes.subarray(offset + 30 + nameLength, offset + 30 + nameLength + size);
    assert.strictEqual(v.getUint32(at + 16, true), zlib.crc32(body));
    assert.deepStrictEqual([...body], [...(typeof f.data === 'string' ? Buffer.from(f.data) : f.data)]);
    at += 46 + nameLength;
  }
});

test('settings from an older file are filled in, and kept where they are valid', () => {
  const lc = C.complete({ length: 120, cards: { count: 4 }, falloff: 'broken' });
  assert.strictEqual(lc.length, 120);
  assert.strictEqual(lc.cards.count, 4);
  assert.strictEqual(lc.cards.texH, C.defaults().cards.texH);
  assert.ok(Array.isArray(lc.falloff) && lc.falloff.length >= 2);
  assert.strictEqual(lc.motion.a.tileU, 1);
});

test('the recipe names the parts that were built', () => {
  const lc = settings();
  lc.slices.on = true;
  const built = C.build(disc(15), S, lc);
  const text = C.recipe({ name: 'Test', lc, built, files: [{ name: 'Test.glb', note: 'mesh' }], tint: [1, 1, 1] });
  assert.ok(text.includes('M_LightCone_Card') && text.includes('M_LightCone_Slice') && !text.includes('**M_LightCone_Shell**'));
  assert.ok(text.includes('Length 200 cm'));
});

test('edge fade rounds the opening and eases it out toward the rim', () => {
  const M = disc(60); // wider than the field, so the mask is full to its square edge
  const F = C.fadeEdges(M, S, 0.25);
  assert.ok(Math.abs(at(F, 0, 0) - at(M, 0, 0)) < 1e-6, 'middle untouched');
  assert.ok(at(F, 0.95, 0.95) === 0 && at(M, 0.95, 0.95) > 0.5, 'corners outside the round cone are gone');
  const row = [];
  for (let k = 0; k <= 40; k++) row.push(at(F, 0.7 + k * 0.0075, 0));
  for (let k = 1; k < row.length; k++) assert.ok(row[k] <= row[k - 1] + 1e-6, 'falls steadily toward the rim');
  assert.ok(row[0] > 0.95 && row[row.length - 1] < 0.02, 'from full to nothing');
  assert.ok(Math.abs(at(F, 0.875, 0) - 0.5) < 0.05, 'half way across the fade is half bright');
  assert.strictEqual(C.fadeEdges(M, S, 0), M, '0 leaves the mask alone');
  // The cards then have no hard step at the beam's side.
  const lc = C.complete({ ...C.defaults(), field: 30 });
  const hard = C.bakeCards(M, S, lc, C.intensity(lc)), soft = C.bakeCards(F, S, lc, C.intensity(lc));
  const jump = (b) => { const r = Math.floor(b.h / 2) * b.w; let m = 0; for (let i = 1; i < b.w; i++) m = Math.max(m, Math.abs(b.tex[r + i] - b.tex[r + i - 1])); return m; };
  assert.ok(jump(soft) < 0.3 * jump(hard), `card edge softened (${jump(soft).toFixed(3)} vs ${jump(hard).toFixed(3)})`);
});

test('the material recipe lists the view fade', () => {
  const lc = C.complete(C.defaults());
  assert.ok(lc.viewFade === 15 && lc.viewSoft === 30 && lc.edgeFade === 0.25, 'defaults');
  assert.ok(C.complete({ facing: 2 }).viewFade === 15, 'older recipes get the defaults');
  const text = C.recipe({ name: 'Test', lc, built: C.build(disc(15), S, lc), files: [{ name: 'Test.glb', note: 'mesh' }], tint: [1, 1, 1] });
  assert.ok(/ViewFadeAngle \| 15/.test(text) && /UseViewFade/.test(text) && /BeamAxis/.test(text), 'recipe has the view fade');
});

test('the light function texture is the same profile as the IES', () => {
  const d = doc([beam(1, 12, { soft: 4, aimV: 8, aimH: 30 })], { lightType: 'spot', cone: { inner: 0, outer: 40 } });
  const comp = P.composite(d);
  const lf = C.lightFunction(d, comp, 256);
  assert.strictEqual(lf.kind, 'gobo');
  assert.ok(lf.angle > 12 && lf.angle <= 40, `reaches past the light and no further than the outer cone (${lf.angle})`);
  // A pixel's direction, worked out on its own, reads the same value the profile has there.
  const T = Math.tan((lf.angle * Math.PI) / 180);
  for (const [i, j] of [[128, 128], [150, 100], [90, 170], [200, 128]]) {
    const x = ((i + 0.5) / 256 * 2 - 1) * T, y = -(((j + 0.5) / 256 * 2 - 1) * T);
    const len = Math.hypot(1, x, y);
    const v = Math.acos(1 / len) * 180 / Math.PI;
    let h = Math.atan2(-(y / len), -(x / len)) * 180 / Math.PI; if (h < 0) h += 360;
    assert.ok(Math.abs(lf.tex[i + j * 256] - P.sample(comp.N, v, h)) < 1e-6, `pixel ${i},${j}`);
  }
  assert.strictEqual(lf.tex[0], 0, 'corners outside the circle are dark');
  let peak = 0; for (const t of lf.tex) peak = Math.max(peak, t);
  assert.ok(Math.abs(peak - 1) < 0.02, 'white is the peak');
  // A point light gets the grid itself, H across and V down.
  const p = { ...d, lightType: 'point' };
  const ll = C.lightFunction(p, comp);
  assert.strictEqual(ll.kind, 'latlong');
  for (const [x, y] of [[0, 0], [20, 31], [100, 200], [255, 7]]) assert.strictEqual(ll.tex[y + x * 256], comp.N[x + y * 256]);
});

test('the recipe explains the light function', () => {
  const lc = C.complete(C.defaults());
  const d = doc([beam(1, 15)], { lightType: 'spot', cone: { inner: 0, outer: 50 } });
  const comp = P.composite(d);
  const lightFn = { ...C.lightFunction(d, comp, 64), name: 'T_Test_LightFunction.png', peak: 2000 };
  const text = C.recipe({ name: 'Test', lc, built: C.build(disc(15), S, lc), files: [], tint: [1, 1, 1], lightFn });
  assert.ok(/## Light function \(instead of the IES\)/.test(text) && /T_Test_LightFunction\.png/.test(text) && /2000 cd/.test(text) && /L\.y \/ L\.x/.test(text));
});

test('an automatic field takes in all of the light', () => {
  const lc = C.complete(C.defaults());
  assert.strictEqual(lc.autoField, true, 'on by default');
  const wide = doc([beam(1, 45, { soft: 6 })], { lightType: 'spot', cone: { inner: 0, outer: 88.9 } });
  const comp = P.composite(wide);
  const field = C.autoField(wide, comp, 0.25);
  // Out to where the light is under 1%, and the edge fade only starts past that.
  let reach = 0;
  for (let v = 0; v < 90; v += 0.25) if (Math.max(...[0, 90, 180, 270].map((h) => P.sample(comp.N, v, h))) >= 0.01) reach = v;
  assert.ok(Math.tan(field * Math.PI / 180) * 0.8125 >= Math.tan(reach * Math.PI / 180) - 1e-6, `field ${field} leaves room for the fade past ${reach}`);
  assert.ok(field <= 80);
  // The spot's cone trims it, the way the light does.
  const trimmed = C.autoField({ ...wide, cone: { inner: 0, outer: 20 } }, comp, 0.25);
  assert.ok(trimmed < field && trimmed < 30, `outer cone trims it (${trimmed})`);
  // A narrow light gets a narrow field.
  const narrow = doc([beam(1, 6, { soft: 2 })], { lightType: 'spot', cone: { inner: 0, outer: 88.9 } });
  assert.ok(C.autoField(narrow, P.composite(narrow), 0.25) < 15);
});

test('motion moves along the beam unless told to hang in the world', () => {
  const lc = C.complete({ motion: { on: true, type: 'dust' } });
  assert.equal(lc.motion.space, 'beam');
  assert.deepEqual(lc.motion.world, { tile: 150, fall: 4, sway: 1, motes: 6 });
});

test('the recipe gives world dust its own settings and code', () => {
  const lc = C.complete({ motion: { on: true, type: 'dust', space: 'world', world: { tile: 150, fall: 5, sway: 2, motes: 3 } } });
  const recipe = (l) => C.recipe({ name: 'Test', lc: l, built: C.build(disc(15), S, l), files: [], tint: [1, 1, 1] });
  const text = recipe(lc);
  assert.ok(/\| DustTile \| 150(\.0)? cm/.test(text) && /\| DustFall \| 5(\.0+)? cm\/s/.test(text) && /\| DustSway \| 2(\.0+)? cm\/s/.test(text));
  assert.ok(/## World dust/.test(text) && /float WorldDust\(/.test(text) && /\| DustMotes \| 3/.test(text) && /\| UseMotes \| 1 on cards/.test(text) && /\+ Motes/.test(text));
  assert.ok(!/NoiseA tiling/.test(text));
  const beamText = recipe(C.complete({ motion: { on: true } }));
  assert.ok(/NoiseA tiling/.test(beamText) && !/World dust/.test(beamText));
});
