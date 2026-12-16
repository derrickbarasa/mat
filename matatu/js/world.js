// The city: a ring road from Kencom out along Thika Road and back, with branch roads to Westlands
// and Eastleigh, junctions, traffic lights, speed bumps, roadside buildings and stages (bus stops).
// Each matatu route is a closed loop over these roads. Kenya drives on the left.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, pick, canvasTex, noise, reseed, lerp } from './util.js';

export const LANE = 3.5;
export const ROAD_HALF = 2 * LANE;          // two lanes each way
export const CROSS_HALF = 4.5;              // side streets: one lane each way
export const PAVE = 3.5;
const STEP = 2;                             // metres between road samples
const CROSS_LEN = 90;                       // side streets and stubs run this far beyond a junction
const CORNER = 14;                          // a route turning at a junction rounds the corner from this far out

// Ring control points [x, z] in metres; north is -z
const LOOP = [[0, 80], [0, -100], [0, -260], [40, -340], [140, -370], [280, -380], [430, -400], [600, -470],
  [800, -490], [980, -420], [1100, -280], [1130, -80], [1080, 110], [940, 230], [740, 270], [520, 270],
  [320, 260], [160, 240], [50, 190], [10, 140]];

// Branch roads leave the ring at one junction and rejoin it at another, crossing it at both ends
// with a stub beyond. They're four lanes wide like the ring.
const BRANCHES = {
  westlands: { from: [0, -20], to: [0, 100], via: [[-180, -40], [-330, -110], [-480, -190], [-640, -200], [-760, -120], [-765, 20], [-640, 110], [-460, 140], [-260, 115]] },
  eastleigh: { from: [230, -378], to: [630, 270], via: [[250, -260], [300, -130], [420, -10], [540, 110], [612, 188]] },
};
const JUNCTIONS = [[0, -190]];   // plain crossroads with a side street
const EXTRA_BUMPS = [[250, 262], [0, -235]];

// stages are on the left of a road in the direction it was drawn
export const STAGES = [
  { name: 'Kencom', at: [0, 30] }, { name: 'Ngara', at: [0, -110] }, { name: 'Pangani', at: [370, -390] },
  { name: 'Muthaiga', at: [880, -472] }, { name: 'Roysambu', at: [1128, -170] }, { name: 'Kasarani', at: [860, 250] },
  { name: 'Githurai', at: [420, 268] },
  { name: 'Museum Hill', road: 'westlands', at: [-150, -36] }, { name: 'Westlands', road: 'westlands', at: [-560, -198] },
  { name: 'Kangemi', road: 'westlands', at: [-768, -50] }, { name: 'Kileleshwa', road: 'westlands', at: [-550, 128] },
  { name: 'Eastleigh 1st Ave', road: 'eastleigh', at: [270, -200] }, { name: 'Eastleigh', road: 'eastleigh', at: [360, -70] },
  { name: 'Juja Road', road: 'eastleigh', at: [480, 50] },
];

// fare and crowd scale what passengers pay and how many wait; loops make the shifts about as long
export const ROUTES = {
  thika: { no: 45, name: 'Thika Road', ends: 'Kencom ⇄ Githurai', call: 'Kencom, Githurai!', loops: 2, rivals: 3, fare: 1, crowd: 1,
    about: 'Long and fast, 80 out on Thika Road. Three rivals.' },
  westlands: { no: 23, name: 'Westlands', branch: 'westlands', ends: 'Kencom ⇄ Kangemi', call: 'Westlands, Kangemi!', loops: 3, rivals: 1, fare: 1.3, crowd: 0.7,
    about: 'Town roads at 50. Fewer people, but office workers pay more. One rival.' },
  eastleigh: { no: 9, name: 'Eastleigh', branch: 'eastleigh', ends: 'Kencom ⇄ Eastleigh', call: 'Eastleigh, Section Three!', loops: 3, rivals: 2, fare: 0.8, crowd: 1.4,
    about: 'Short hops and big crowds on cheap fares. Two rivals.' },
};

// [main light, side street light, seconds]
const PHASES = [['G', 'R', 18], ['Y', 'R', 3], ['R', 'R', 2], ['R', 'G', 11], ['R', 'Y', 3], ['R', 'R', 2]];
const CYCLE = PHASES.reduce((a, p) => a + p[2], 0);
const SHOPS = ['KINYOZI', 'NYAMA CHOMA', 'HARDWARE', 'CHEMIST', 'BUTCHERY', 'CYBER CAFE', 'SALON', 'MOBILE MONEY',
  'HOTEL & LODGING', 'MAMA MBOGA', 'WINES & SPIRITS', 'TAILOR', 'MITUMBA', 'CHIPS & SMOKIES'];
// roadside building plots: city blocks, Eastleigh's packed shops, and low houses and shops out of town
const STYLES = {
  city: { w: [14, 26], d: [12, 22], h: [10, 46], gap: [1, 4], open: 0, back: 0, sign: 0, glass: 0.5 },
  estate: { w: [9, 16], d: [10, 16], h: [6, 20], gap: [0.3, 1.5], open: 0, back: 0, sign: 0.9, glass: 0 },
  out: { w: [8, 15], d: [8, 13], h: [3.5, 8.5], gap: [3, 22], open: 0.25, back: 4, sign: 0.75, glass: 0 },
};

export class Path {
  constructor(points, closed) {
    this.closed = closed;
    this.p = points; this.n = points.length;
    const segs = closed ? this.n : this.n - 1;
    let len = 0;
    for (let i = 0; i < segs; i++) len += points[i].distanceTo(points[(i + 1) % this.n]);
    this.len = len; this.step = len / segs;
    this.t = []; this.l = [];
    for (let i = 0; i < this.n; i++) {
      const a = points[closed ? (i - 1 + this.n) % this.n : Math.max(0, i - 1)];
      const b = points[closed ? (i + 1) % this.n : Math.min(this.n - 1, i + 1)];
      const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      this.t.push(t); this.l.push(new THREE.Vector3(t.z, 0, -t.x));   // left = up × tangent
    }
    this.stops = [];
  }
  wrap(u) { return this.closed ? ((u % this.len) + this.len) % this.len : Math.min(Math.max(u, 0), this.len); }
  diff(a, b) {   // signed a - b along the path, shortest way round on a loop
    let d = a - b;
    if (this.closed) { d = ((d % this.len) + this.len) % this.len; if (d > this.len / 2) d -= this.len; }
    return d;
  }
  sample(u) {
    u = this.wrap(u);
    let i = Math.floor(u / this.step), a = u / this.step - i;
    if (!this.closed && i >= this.n - 1) { i = this.n - 2; a = 1; }
    i %= this.n;
    const j = this.closed ? (i + 1) % this.n : i + 1;
    const P = this.p, T = this.t;
    let tx = T[i].x + (T[j].x - T[i].x) * a, tz = T[i].z + (T[j].z - T[i].z) * a;
    const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
    return { x: P[i].x + (P[j].x - P[i].x) * a, z: P[i].z + (P[j].z - P[i].z) * a, tx, tz, lx: tz, lz: -tx };
  }
  nearest(x, z, hint = -1, win = 40) {
    let best = -1, bd = Infinity, bk = 0;
    const test = (i, k) => { const p = this.p[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; bk = k; } };
    if (hint >= 0) {
      for (let k = -win; k <= win; k++) {
        const i = this.closed ? (((hint + k) % this.n) + this.n) % this.n : hint + k;
        if (i >= 0 && i < this.n) test(i, k);
      }
    }
    if (hint < 0 || Math.abs(bk) === win) { bd = Infinity; for (let i = 0; i < this.n; i++) test(i, 0); }
    const P = this.p[best], t = this.t[best], l = this.l[best];
    const along = (x - P.x) * t.x + (z - P.z) * t.z;
    return { i: best, u: this.wrap(best * this.step + along), lat: (x - P.x) * l.x + (z - P.z) * l.z, d: Math.sqrt(bd) };
  }
}

// ---------- textures ----------
function roadTex(widthM, lanes) {
  const W = 256, H = 512, px = m => (m * W) / widthM;
  return canvasTex(W, H, (g) => {
    g.fillStyle = '#3a3c3f'; g.fillRect(0, 0, W, H);
    noise(g, W, H, 5000, 0.12);
    g.fillStyle = '#e8e8e2';
    g.fillRect(px(0.3), 0, px(0.15), H); g.fillRect(px(widthM - 0.45), 0, px(0.15), H);
    if (lanes === 4) {
      for (const m of [LANE, widthM - LANE]) for (let y = 0; y < H; y += 256) g.fillRect(px(m - 0.07), y, px(0.14), 128);
      g.fillRect(px(widthM / 2 - 0.25), 0, px(0.12), H); g.fillRect(px(widthM / 2 + 0.13), 0, px(0.12), H);
    } else {
      for (let y = 0; y < H; y += 256) g.fillRect(px(widthM / 2 - 0.07), y, px(0.14), 128);
    }
  }, true);
}

function buildingTex() {
  return canvasTex(64, 64, (g) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
    noise(g, 64, 64, 300, 0.1);
    g.fillStyle = '#3d4b5c'; g.fillRect(12, 14, 40, 30);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(12, 14, 40, 6);
    g.fillStyle = '#8a8a8a'; g.fillRect(10, 44, 44, 3);
  }, true);
}

// lit windows for the night: a 4 x 4 block of the window tile with some rooms on
function windowsTex() {
  const t = canvasTex(256, 256, (g) => {
    g.fillStyle = '#000000'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      if (Math.random() > 0.45) continue;   // not the seeded rand, so the city layout stays the same
      g.fillStyle = ['#ffd58a', '#ffe9b8', '#cfe3ff', '#ffc070'][Math.floor(Math.random() * 4)];
      g.fillRect(i * 64 + 12, j * 64 + 14, 40, 30);
    }
  }, true);
  t.repeat.set(0.25, 0.25);
  return t;
}

function signTex(text, bg, fg) {
  return canvasTex(512, 96, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg; g.font = 'bold 54px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3, w - 30);
  });
}

// ---------- geometry helpers ----------
// A strip along a path. prof lists cross-section points [offset, y, u] from left to right.
function ribbon(path, i0, i1, prof, vLen) {
  const pos = [], uv = [], idx = [], m = prof.length;
  for (let k = i0; k <= i1; k++) {
    const i = path.closed ? k % path.n : k, P = path.p[i], L = path.l[i];
    for (const [o, y, u] of prof) { pos.push(P.x + L.x * o, y, P.z + L.z * o); uv.push(u, (k * path.step) / vLen); }
  }
  for (let k = 0; k < i1 - i0; k++) for (let j = 0; j < m - 1; j++) {
    const a0 = k * m + j, a1 = a0 + 1, b0 = a0 + m, b1 = b0 + 1;
    idx.push(a0, a1, b1, a0, b1, b0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Index spans of a path that avoid the given [u0, u1] cuts
function spans(path, cuts) {
  const c = cuts.map(([a, b]) => [a / path.step, b / path.step]).sort((p, q) => p[0] - q[0]);
  const out = [];
  if (!path.closed) {
    let s = 0;
    for (const [a, b] of c) { out.push([s, Math.floor(a)]); s = Math.ceil(b); }
    out.push([s, path.n - 1]);
  } else if (!c.length) out.push([0, path.n]);
  else for (let k = 0; k < c.length; k++) {
    const s = Math.ceil(c[k][1]); let e = Math.floor(c[(k + 1) % c.length][0]);
    if (e <= s) e += path.n;
    out.push([s, e]);
  }
  return out.filter(([a, b]) => b > a);
}

const yawOf = (tx, tz) => Math.atan2(tx, tz);   // rotation.y that points local +Z along (tx, tz)

function flat(w, len, mat, x, y, z, tx, tz) {   // a decal lying on the road, w across, len along
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2), mat);
  m.position.set(x, y, z); m.rotation.y = yawOf(tx, tz); m.receiveShadow = true;
  return m;
}

function staticBox(phys, hx, hy, hz, x, y, z, yaw) {
  const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });
  b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
  b.position.set(x, y, z);
  b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  phys.addBody(b);
  return b;
}


// ---------- the world ----------
export function buildWorld(scene, phys) {
  reseed(20251);
  const V = (x, z) => new THREE.Vector3(x, 0, z);
  const smooth = (pts, closed) => {   // a Catmull-Rom curve through [x, z] points, sampled every STEP metres
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => V(x, z)), closed, 'centripetal');
    const N = Math.round(curve.getLength() / STEP);
    return new Path(closed ? curve.getSpacedPoints(N).slice(0, N) : curve.getSpacedPoints(N), closed);
  };
  const ring = smooth(LOOP, true);
  // roads: { path, half, limit for traffic off your route, style of the plots beside it }
  const W = { ring, junctions: [], allStages: [], bumps: [], roads: [], branches: {}, occ: [] };
  W.roads.push({ path: ring, half: ROAD_HALF, style: s => (s.x < 330 ? 'city' : 'out') });

  // ground and sky-facing physics plane
  const ground = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });
  ground.addShape(new CANNON.Plane());
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  phys.addBody(ground);
  W.groundBody = ground;

  const grassTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6f8a3f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = Math.random() < 0.35 ? 'rgba(150,80,45,0.35)' : 'rgba(80,110,40,0.35)';
      g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 6 + Math.random() * 26, 0, 7); g.fill();
    }
    noise(g, w, h, 4000, 0.15);
  }, true);
  grassTex.repeat.set(160, 160);
  const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
  groundMesh.position.set(300, 0, -100); groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // junctions on the ring: its lights are the 'main' group, the road crossing it is 'cross'
  const addJunction = ([x, z], half) => {
    const n = ring.nearest(x, z), s = ring.sample(n.u);
    const j = {
      u: n.u, x: s.x, z: s.z, tx: s.tx, tz: s.tz, lx: s.lx, lz: s.lz, half, stop: { main: half + 5, cross: ROAD_HALF + 4 },
      clock: rand(0, CYCLE), lamps: {},
      state(group) {
        let t = this.clock % CYCLE;
        for (const p of PHASES) { if (t < p[2]) return group === 'main' ? p[0] : p[1]; t -= p[2]; }
        return 'R';
      },
    };
    W.junctions.push(j);
    return j;
  };
  for (const at of JUNCTIONS) {
    const j = addJunction(at, CROSS_HALF), pts = [];
    for (let k = 0; k <= (2 * CROSS_LEN) / STEP; k++) pts.push(V(j.x + j.lx * (k * STEP - CROSS_LEN), j.z + j.lz * (k * STEP - CROSS_LEN)));
    W.roads.push({ path: new Path(pts, false), half: CROSS_HALF, limit: 40 });
  }
  const STYLE_OF = { westlands: s => (s.z < 0 ? 'city' : 'out'), eastleigh: () => 'estate' };
  for (const [key, b] of Object.entries(BRANCHES)) {
    const ja = addJunction(b.from, ROAD_HALF), jb = addJunction(b.to, ROAD_HALF);
    // square across the ring at both ends, towards the side the branch goes
    const side = (j, [x, z]) => Math.sign((x - j.x) * j.lx + (z - j.z) * j.lz);
    const sa = side(ja, b.via[0]), sb = side(jb, b.via[b.via.length - 1]);
    const out = (j, s, d) => [j.x + j.lx * s * d, j.z + j.lz * s * d];
    const path = smooth([out(ja, sa, -CROSS_LEN), [ja.x, ja.z], out(ja, sa, 40), ...b.via, out(jb, sb, 40), [jb.x, jb.z], out(jb, sb, -CROSS_LEN)], false);
    W.branches[key] = { path, ja, jb, ua: path.nearest(ja.x, ja.z).u, ub: path.nearest(jb.x, jb.z).u };
    W.roads.push({ path, half: ROAD_HALF, limit: 50, style: STYLE_OF[key] });
  }

  // stop lines where a path crosses or turns at a junction, for traffic each way
  W.addStops = (path) => {
    path.stops = [];
    for (const j of W.junctions) {
      const n = path.nearest(j.x, j.z);
      if (n.d > 6) continue;
      const a = path.sample(n.u - 25), b = path.sample(n.u + 25);   // the arms it arrives and leaves by
      const arm = s => (Math.abs(s.tx * j.tx + s.tz * j.tz) > 0.7 ? 'main' : 'cross');
      const gIn = arm(a), gOut = arm(b), dIn = j.stop[gIn], dOut = j.stop[gOut];
      const pIn = path.nearest(j.x - a.tx * dIn, j.z - a.tz * dIn, n.i, 30), pOut = path.nearest(j.x + b.tx * dOut, j.z + b.tz * dOut, n.i, 30);
      path.stops.push({ u: pIn.u, dir: 1, j, group: gIn }, { u: pOut.u, dir: -1, j, group: gOut });
    }
  };
  for (const r of W.roads) { r.path.limit = r.limit; r.path.wide = r.half === ROAD_HALF; W.addStops(r.path); }

  // roads
  const mainMat = new THREE.MeshStandardMaterial({ map: roadTex(2 * ROAD_HALF, 4), roughness: 0.92 });
  const branchMat = mainMat.clone();   // drawn under the ring where they cross
  Object.assign(branchMat, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const crossMat = new THREE.MeshStandardMaterial({ map: roadTex(2 * CROSS_HALF, 2), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const paveMat = new THREE.MeshStandardMaterial({
    map: canvasTex(64, 64, (g) => { g.fillStyle = '#b3ada2'; g.fillRect(0, 0, 64, 64); noise(g, 64, 64, 400, 0.2); g.strokeStyle = '#8f897f'; g.strokeRect(0, 0, 64, 64); }, true),
    roughness: 1,
  });
  const kerbMat = new THREE.MeshStandardMaterial({
    map: canvasTex(4, 64, (g) => { g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 4, 32); g.fillStyle = '#1d1d1d'; g.fillRect(0, 32, 4, 32); }, true),
    side: THREE.DoubleSide, roughness: 0.9,
  });
  const addMesh = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = shadow; scene.add(m); return m; };
  const kerbs = (path, i0, i1, half) => {
    addMesh(ribbon(path, i0, i1, [[half + PAVE, 0.14, 0], [half, 0.14, 1]], PAVE), paveMat);
    addMesh(ribbon(path, i0, i1, [[-half, 0.14, 0], [-half - PAVE, 0.14, 1]], PAVE), paveMat);
    addMesh(ribbon(path, i0, i1, [[half, 0.14, 0], [half, 0.02, 1]], 2), kerbMat);
    addMesh(ribbon(path, i0, i1, [[-half, 0.02, 0], [-half, 0.14, 1]], 2), kerbMat);
  };
  for (const r of W.roads) {
    const p = r.path, isRing = p === ring;
    if (isRing) addMesh(ribbon(p, 0, p.n, [[ROAD_HALF, 0.03, 0], [-ROAD_HALF, 0.03, 1]], 16), mainMat);
    else addMesh(ribbon(p, 0, p.n - 1, [[r.half, 0.02, 0], [-r.half, 0.02, 1]], 16), r.half === ROAD_HALF ? branchMat : crossMat);
    // no kerbs across the junctions: the width of the other road
    const cuts = [];
    for (const j of W.junctions) {
      const n = p.nearest(j.x, j.z), h = isRing ? j.half : ROAD_HALF;
      if (n.d < 6) cuts.push([n.u - h - 0.5, n.u + h + 0.5]);
    }
    for (const [i0, i1] of spans(p, cuts)) kerbs(p, i0, i1, r.half);
  }

  // zebra crossings, stop lines and traffic lights
  const zebraMat = new THREE.MeshStandardMaterial({
    map: canvasTex(256, 16, (g) => { for (let x = 0; x < 256; x += 32) { g.fillStyle = '#eeeeea'; g.fillRect(x + 4, 0, 18, 16); } }),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  zebraMat.map.colorSpace = THREE.SRGBColorSpace;
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#eeeeea', polygonOffset: true, polygonOffsetFactor: -2 });
  const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.6 });
  const housingGeo = new THREE.BoxGeometry(0.38, 1.05, 0.3), poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 3.6, 8);
  const lampGeo = new THREE.SphereGeometry(0.12, 10, 8);
  for (const j of W.junctions) {
    for (const k of [-1, 1]) {
      const d = j.half + 2.2, sm = j.stop.main;
      scene.add(flat(2 * ROAD_HALF - 1, 3, zebraMat, j.x + j.tx * d * k, 0.04, j.z + j.tz * d * k, j.tx, j.tz));
      scene.add(flat(ROAD_HALF - 0.4, 0.45, whiteMat, j.x - k * j.tx * sm + k * j.lx * ROAD_HALF / 2, 0.04,
        j.z - k * j.tz * sm + k * j.lz * ROAD_HALF / 2, j.tx, j.tz));
    }
    for (const group of ['main', 'cross']) {
      const mats = { R: new THREE.MeshBasicMaterial({ color: '#3a0d0d' }), Y: new THREE.MeshBasicMaterial({ color: '#3a300d' }), G: new THREE.MeshBasicMaterial({ color: '#0d3a17' }) };
      j.lamps[group] = mats;
      const [hx, hz, D, half] = group === 'main' ? [j.tx, j.tz, j.stop.main, ROAD_HALF] : [j.lx, j.lz, j.stop.cross, j.half];
      for (const s of [1, -1]) {
        const dx = hx * s, dz = hz * s, lx = dz, lz = -dx;   // approach heading and its left
        const px = j.x - dx * D + lx * (half + 1.1), pz = j.z - dz * D + lz * (half + 1.1);
        const g = new THREE.Group();
        const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.y = 1.8; pole.castShadow = true; g.add(pole);
        const box = new THREE.Mesh(housingGeo, poleMat); box.position.y = 3.3; box.castShadow = true; g.add(box);
        [['R', 3.62], ['Y', 3.3], ['G', 2.98]].forEach(([c, y]) => { const l = new THREE.Mesh(lampGeo, mats[c]); l.position.set(0, y, 0.15); g.add(l); });
        g.position.set(px, 0.14, pz); g.rotation.y = yawOf(-dx, -dz);
        scene.add(g);
      }
    }
  }

  // speed bumps
  const bumpMat = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 16, (g) => { for (let x = 0; x < 128; x += 16) { g.fillStyle = (x / 16) % 2 ? '#1c1c1c' : '#f0c419'; g.fillRect(x, 0, 16, 16); } }, true),
  });
  bumpMat.map.repeat.set(4, 1);
  const addBump = (path, u) => {
    const s = path.sample(u), yaw = yawOf(s.tx, s.tz);
    const m = new THREE.Mesh(new THREE.BoxGeometry(2 * ROAD_HALF, 0.14, 0.7), bumpMat);
    m.position.set(s.x, 0.0, s.z); m.rotation.y = yaw; m.receiveShadow = true; scene.add(m);
    const b = staticBox(phys, ROAD_HALF, 0.07, 0.35, s.x, 0, s.z, yaw);
    b.isBump = true;
    W.bumps.push({ body: b });
  };

  // stages
  const shelterMat = new THREE.MeshStandardMaterial({ color: '#2f6b3a', roughness: 0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#d9d9d2', metalness: 0.3, roughness: 0.4 });
  const grad = (col) => canvasTex(4, 64, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, col);
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  });
  for (const def of STAGES) {
    const road = def.road ? W.branches[def.road].path : ring;
    const n = road.nearest(def.at[0], def.at[1]);
    const s = road.sample(n.u), yaw = yawOf(s.tx, s.tz), off = ROAD_HALF - LANE / 2;
    // i and u are set along the route when it's chosen
    const st = { i: -1, name: def.name, u: n.u, x: s.x + s.lx * off, z: s.z + s.lz * off, tx: s.tx, tz: s.tz, lx: s.lx, lz: s.lz, served: true };
    st.spot = (k) => {   // where the k-th waiting passenger stands on the pavement
      const q = road.sample(n.u - 4 + (k % 5) * 1.3);
      const o = ROAD_HALF + 1.2 + Math.floor(k / 5) * 1.0;
      return { x: q.x + q.lx * o, z: q.z + q.lz * o, face: Math.atan2(-q.lx, -q.lz) };
    };
    // shelter
    const g = new THREE.Group();
    g.position.set(s.x + s.lx * (ROAD_HALF + 2.4), 0.14, s.z + s.lz * (ROAD_HALF + 2.4)); g.rotation.y = yaw;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 6.5), roofMat); roof.position.y = 2.6; roof.castShadow = true; g.add(roof);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 6.2), shelterMat); back.position.set(0.95, 1.5, 0); g.add(back);
    for (const z of [-3, 3]) for (const x of [-0.9, 0.9]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), shelterMat); p.position.set(x, 1.3, z); g.add(p); }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 5), roofMat); bench.position.set(0.6, 0.5, 0); g.add(bench);
    scene.add(g);
    // name board facing traffic coming towards the stage
    const sign = new THREE.Group();
    const q = road.sample(n.u - 9);
    sign.position.set(q.x + q.lx * (ROAD_HALF + 0.6), 0.14, q.z + q.lz * (ROAD_HALF + 0.6));
    sign.rotation.y = yawOf(-q.tx, -q.tz);
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3), poleMat); sp.position.y = 1.5; sign.add(sp);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), new THREE.MeshStandardMaterial({ map: signTex('STAGE · ' + def.name.toUpperCase(), '#1f5d2e', '#ffffff') }));
    board.position.set(0, 3.0, 0.06); sign.add(board);
    const board2 = board.clone(); board2.rotation.y = Math.PI; board2.position.z = -0.06; sign.add(board2);
    scene.add(sign);
    // glowing stop box on the kerb lane, shown for the stages on your route
    const zone = new THREE.Group();
    zone.position.set(st.x, 0.05, st.z); zone.rotation.y = yaw;
    const floorMat = new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending });
    zone.add(new THREE.Mesh(new THREE.PlaneGeometry(3.2, 14).rotateX(-Math.PI / 2), floorMat));
    const wallMat = new THREE.MeshBasicMaterial({ map: grad('rgba(255,255,255,0.9)'), color: '#22d3ee', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const hide = new THREE.MeshBasicMaterial({ visible: false });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 14), [wallMat, wallMat, hide, hide, wallMat, wallMat]);
    wall.position.y = 0.7; zone.add(wall);
    scene.add(zone);
    st.glow = { floorMat, wallMat, state: 0 }; st.zone = zone;
    W.allStages.push(st);
    addBump(road, n.u - 32);
    W.occ.push({ x: g.position.x, z: g.position.z, r: 5 });
  }
  for (const [x, z] of EXTRA_BUMPS) addBump(ring, ring.nearest(x, z).u);

  // street lamps on alternate sides of the main roads, with a pool of light under each that shows at night
  const lampSpots = [];
  for (const r of W.roads) {
    if (r.half !== ROAD_HALF) continue;
    for (let k = 0, u = 8; u < r.path.len - 8; k++, u += 30) {
      const s = r.path.sample(u), near = (o, d) => (o.x - s.x) ** 2 + (o.z - s.z) ** 2 < d * d;
      if (W.junctions.some(j => near(j, 16)) || W.allStages.some(st => near(st, 13))) continue;
      lampSpots.push([s, k % 2 ? 1 : -1]);
    }
  }
  const lampHead = new THREE.MeshStandardMaterial({ color: '#fff6dd', emissive: '#ffd28a', emissiveIntensity: 0 });
  const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.11, 7.6, 6).translate(0, 3.8, 0);
  const armGeo = new THREE.BoxGeometry(0.08, 0.08, 1.7).translate(0, 7.5, 0.8);
  const headGeo = new THREE.BoxGeometry(0.34, 0.12, 0.6).translate(0, 7.42, 1.55);
  const poolTex = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: '#ffcf8a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const lampParts = [[lampPoleGeo, poleMat], [armGeo, poleMat], [headGeo, lampHead], [new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), poolMat]]
    .map(([g, m]) => new THREE.InstancedMesh(g, m, lampSpots.length));
  const tmpL = new THREE.Object3D();
  lampSpots.forEach(([s, side], i) => {
    const off = side * (ROAD_HALF + 0.7);
    tmpL.position.set(s.x + s.lx * off, 0, s.z + s.lz * off);
    tmpL.rotation.set(0, Math.atan2(-s.lx * side, -s.lz * side), 0);   // arm reaches over the road
    tmpL.updateMatrix();
    for (const part of lampParts.slice(0, 3)) part.setMatrixAt(i, tmpL.matrix);
    const po = side * (ROAD_HALF - 1.6);
    tmpL.position.set(s.x + s.lx * po, 0.16, s.z + s.lz * po); tmpL.rotation.set(0, 0, 0); tmpL.updateMatrix();
    lampParts[3].setMatrixAt(i, tmpL.matrix);
  });
  lampParts.forEach((m, k) => { m.castShadow = k < 3; m.frustumCulled = false; scene.add(m); });
  lampParts[3].renderOrder = 1;

  // night: lit windows, lamps and their pools of light; rain: a dark, shiny road
  W.setAtmos = (night, wet) => {
    for (const m of W.windowMats) m.emissiveIntensity = night * 0.8;
    lampHead.emissiveIntensity = night * 3;
    poolMat.opacity = night * 0.5;
    lampParts[3].visible = night > 0.02;
    for (const m of [mainMat, branchMat, crossMat]) { m.roughness = lerp(0.92, 0.3, wet); m.color.setScalar(1 - 0.4 * wet); }
    paveMat.color.setScalar(1 - 0.3 * wet);
  };

  // landmarks first so buildings keep clear of them
  addLandmarks(scene, phys, W);
  addBuildings(scene, phys, W);
  addTrees(scene, phys, W);
  addHills(scene);

  const startStage = W.allStages[0];
  W.spawn = { x: startStage.x, z: startStage.z, yaw: Math.atan2(-startStage.tx, -startStage.tz) };

  // ---------- routes ----------
  // part of a road as an open path, for the traffic that isn't on your route. join: [start, end] run on
  // across a junction onto the route, where cars swap between the two
  const EXT = CORNER + 3;
  const piece = (p, u0, u1, limit, join) => {
    const pts = [];
    for (let u = u0; u <= u1 + 0.01; u += STEP) { const s = p.sample(u); pts.push(V(s.x, s.z)); }
    const q = new Path(pts, false);
    q.limit = limit; q.wide = true; q.join = join; W.addStops(q);
    return q;
  };
  function buildRoute(key) {
    const R = ROUTES[key], b = W.branches[R.branch];
    // roads that aren't on the route keep their own traffic, ending at the stop lines where they meet it
    let path, side = W.roads.filter(r => r.path !== ring && r.path !== b?.path).map(r => r.path);
    const turns = [];
    if (!b) path = ring;
    else {   // round the ring from where the branch rejoins it to where it leaves, then out along the branch
      const { ja, jb, ua, ub } = b, bp = b.path, pts = [];
      const run = (p, u0, u1) => { for (let u = u0; u < u1; u += STEP) { const s = p.sample(u); pts.push([s.x, s.z]); } };
      const corner = (p, j, q) => {   // a curve across the junction box
        for (let k = 0; k < 11; k++) {
          const t = k / 11, a = (1 - t) ** 2, m = 2 * (1 - t) * t, c = t * t;
          pts.push([a * p.x + m * j.x + c * q.x, a * p.z + m * j.z + c * q.z]);
        }
      };
      const span = ring.wrap(ja.u - jb.u);
      run(ring, jb.u + CORNER, jb.u + span - CORNER);
      corner(ring.sample(ja.u - CORNER), ja, bp.sample(ua + CORNER));
      run(bp, ua + CORNER, ub - CORNER);
      corner(bp.sample(ub - CORNER), jb, ring.sample(jb.u + CORNER));
      path = smooth(pts, true); path.wide = true;
      W.addStops(path);
      const rest = ring.wrap(jb.u - ja.u);
      side.push(piece(ring, ja.u - EXT, ja.u + rest + EXT, 70, [true, true]),
        piece(bp, 0, ua + EXT, 50, [false, true]), piece(bp, ub - EXT, bp.len, 50, [true, false]));
      for (const [j, onto] of [[ja, R.name], [jb, 'Kencom']]) {
        const n = path.nearest(j.x, j.z), a = path.sample(n.u - 25), c = path.sample(n.u + 25);
        turns.push({ u: n.u, side: c.tx * a.lx + c.tz * a.lz > 0 ? 'left' : 'right', onto });
      }
    }
    // 80 out on Thika Road, 50 everywhere else
    const limit = path.p.map(p => (p.x >= 330 && ring.nearest(p.x, p.z).d < 3 ? 80 : 50));
    // the stages beside it, in order from Kencom
    const along = st => path.nearest(st.x, st.z);
    const stages = W.allStages.filter(st => {
      const n = along(st), s = path.sample(n.u);
      return n.d < 7 && n.lat > 0 && s.tx * st.tx + s.tz * st.tz > 0.8;
    });
    const u0 = along(W.allStages[0]).u;
    stages.sort((a, c) => path.wrap(along(a).u - u0) - path.wrap(along(c).u - u0));
    return { key, ...R, path, side, turns, limit, stages };
  }
  const routes = {};
  W.setRoute = (key) => {
    if (!ROUTES[key]) key = 'thika';
    const r = routes[key] || (routes[key] = buildRoute(key));
    Object.assign(W, { route: r, loop: r.path, stages: r.stages, side: r.side });
    r.stages.forEach((st, i) => Object.assign(st, { i, u: r.path.nearest(st.x, st.z).u, served: true, prevDu: undefined }));
    for (const st of W.allStages) st.zone.visible = r.stages.includes(st);
  };
  W.limitAt = u => W.route.limit[Math.floor(W.loop.wrap(u) / W.loop.step) % W.loop.n];
  W.setRoute('thika');

  const colors = { R: '#ff2a2a', Y: '#ffc21a', G: '#22ff66' }, dim = { R: '#3a0d0d', Y: '#3a300d', G: '#0d3a17' };
  W.update = (dt, time) => {
    for (const j of W.junctions) {
      j.clock += dt;
      for (const group of ['main', 'cross']) {
        const on = j.state(group);
        for (const c of ['R', 'Y', 'G']) j.lamps[group][c].color.set(c === on ? colors[c] : dim[c]);
      }
    }
    for (const st of W.stages) {
      const s = st.glow.state;
      const col = ['#22d3ee', '#ffd23f', '#3dff7a', '#3dff7a'][s];
      const pulse = s === 3 ? 1 : 0.65 + 0.35 * Math.sin(time * (s ? 6 : 2.5));
      st.glow.floorMat.color.set(col); st.glow.wallMat.color.set(col);
      st.glow.floorMat.opacity = 0.18 + 0.2 * pulse; st.glow.wallMat.opacity = 0.35 + 0.4 * pulse;
    }
  };
  return W;
}

// far: keep at least this far from any road's centre too
function clearOfRoads(W, x, z, margin, far = 0) {
  for (const r of W.roads) if (r.path.nearest(x, z).d < Math.max(r.half + PAVE + margin, far)) return false;
  for (const o of W.occ) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + margin) ** 2) return false;
  return true;
}


function addLandmarks(scene, phys, W) {
  // KICC tower by the city centre
  const kx = -62, kz = -70;
  const stripes = canvasTex(256, 64, (g) => {
    g.fillStyle = '#c98a5b'; g.fillRect(0, 0, 256, 64);
    for (let x = 0; x < 256; x += 8) { g.fillStyle = '#7a4a2c'; g.fillRect(x, 0, 3, 64); }
  }, true);
  stripes.repeat.set(3, 10);
  const mat = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.7 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 92, 24), mat);
  tower.position.set(kx, 46, kz); tower.castShadow = true; scene.add(tower);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(14, 10, 5, 24), new THREE.MeshStandardMaterial({ color: '#b5743e' }));
  top.position.set(kx, 94, kz); top.castShadow = true; scene.add(top);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 14), new THREE.MeshStandardMaterial({ color: '#888' }));
  mast.position.set(kx, 103, kz); scene.add(mast);
  const podium = new THREE.Mesh(new THREE.BoxGeometry(34, 8, 34), new THREE.MeshStandardMaterial({ color: '#c7b49a' }));
  podium.position.set(kx, 4, kz); podium.castShadow = podium.receiveShadow = true; scene.add(podium);
  staticBox(phys, 17, 4, 17, kx, 4, kz, 0);
  W.occ.push({ x: kx, z: kz, r: 26 });
}

function addBuildings(scene, phys, W) {
  const tex = buildingTex();
  const tints = ['#e2d9c6', '#c9ab8b', '#9fb6c9', '#e6d6a8', '#b8c1c9', '#d5a17e', '#f0ebe0', '#a8c3a0', '#c7b0d0'];
  const lit = windowsTex(), night = { emissiveMap: lit, emissive: '#ffffff', emissiveIntensity: 0 };
  const walls = tints.map(c => new THREE.MeshStandardMaterial({ map: tex, color: c, roughness: 0.85, ...night }));
  const glass = new THREE.MeshStandardMaterial({ map: tex, color: '#7fa6c9', roughness: 0.25, metalness: 0.5, ...night });
  W.windowMats = [...walls, glass];
  const signs = SHOPS.map((s, i) => new THREE.MeshStandardMaterial({ map: signTex(s, ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a'][i % 5], '#ffffff') }));
  // everything is merged into one mesh per material: hundreds of buildings, a handful of draw calls
  const batches = new Map();
  const batch = (mat, geo, obj) => {
    obj.updateMatrix(); geo.applyMatrix4(obj.matrix); geo.clearGroups();
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(geo);
  };
  const tmp = new THREE.Object3D();

  for (const road of W.roads) {
    if (!road.style) continue;
    const path = road.path;
    for (const side of [1, -1]) {
      let u = rand(0, 8);
      while (u < path.len) {
        const S = STYLES[road.style(path.sample(u))];
        const w = rand(...S.w), d = rand(...S.d), h = rand(...S.h);
        const uc = u + w / 2;
        u += w + rand(...S.gap);
        if (rand() < S.open) continue;   // open plots along Thika Road
        const s = path.sample(uc);
        const off = ROAD_HALF + PAVE + 1.2 + d / 2 + rand(0, S.back);
        const cx = s.x + s.lx * off * side, cz = s.z + s.lz * off * side, yaw = yawOf(s.tx, s.tz);
        // keep every corner off the roads
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        let ok = true;
        for (const [a, b] of [[-d / 2, -w / 2], [d / 2, -w / 2], [-d / 2, w / 2], [d / 2, w / 2], [0, 0]]) {
          if (!clearOfRoads(W, cx + a * c + b * sn, cz - a * sn + b * c, 0.8)) { ok = false; break; }
        }
        if (!ok) continue;
        const geo = new THREE.BoxGeometry(d, h, w);
        const uvA = geo.attributes.uv;
        for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
          const i = f * 4 + k;
          if (f === 2 || f === 3) { uvA.setXY(i, 0.02, 0.02); continue; }   // roofs take the plain wall colour
          const across = f < 2 ? w : d;
          uvA.setXY(i, uvA.getX(i) * Math.max(1, Math.round(across / 4)), uvA.getY(i) * Math.max(1, Math.round(h / 3.4)));
        }
        tmp.position.set(cx, h / 2, cz); tmp.rotation.set(0, yaw, 0); tmp.scale.set(1, 1, 1);
        batch(h > 28 && rand() < S.glass ? glass : pick(walls), geo, tmp);
        staticBox(phys, d / 2, h / 2, w / 2, cx, h / 2, cz, yaw);
        W.occ.push({ x: cx, z: cz, r: Math.max(w, d) / 2 });
        if (rand() < S.sign) {   // painted shop sign facing the road
          const sw = Math.min(w * 0.8, 6), nx = -s.lx * side, nz = -s.lz * side;
          tmp.position.set(cx + nx * (d / 2 + 0.03), Math.min(h - 0.6, 2.9), cz + nz * (d / 2 + 0.03));
          tmp.rotation.set(0, Math.atan2(nx, nz), 0); tmp.scale.set(sw, sw / 5.3, 1);
          batch(pick(signs), new THREE.PlaneGeometry(1, 1), tmp);
        }
      }
    }
  }
  for (const [mat, geos] of batches) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = m.receiveShadow = !mat.map || mat.map === tex;
    scene.add(m);
  }
}

function addTrees(scene, phys, W) {
  const spots = [];
  for (const road of W.roads) {   // roadside trees out of town
    if (!road.style) continue;
    for (const side of [1, -1]) {
      for (let u = rand(0, 20); u < road.path.len; u += rand(14, 30)) {
        const s = road.path.sample(u);
        if (road.style(s) !== 'out') continue;
        const off = ROAD_HALF + PAVE + rand(1.5, 4);
        const x = s.x + s.lx * off * side, z = s.z + s.lz * off * side;
        if (clearOfRoads(W, x, z, 0.5)) { spots.push([x, z, true]); W.occ.push({ x, z, r: 1.5 }); }
      }
    }
  }
  for (let k = 0; k < 1100; k++) {   // scattered bush and gardens
    const x = rand(-950, 1550), z = rand(-900, 650);
    if (clearOfRoads(W, x, z, 6, 45)) spots.push([x, z, false]);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.4, 0).translate(0, 4.4, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#5a4030' }), spots.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  spots.forEach(([x, z, road], i) => {
    const sc = rand(0.8, 1.5);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6.28));
    m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sc, sc * rand(0.85, 1.25), sc));
    trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m);
    col.set(rand() < 0.15 ? '#8e6cc9' : pick(['#3f7a35', '#4d8a3a', '#2f6a30', '#5c8f3c']));   // the odd jacaranda
    crowns.setColorAt(i, col);
    if (road) { const b = new CANNON.Body({ mass: 0 }); b.addShape(new CANNON.Cylinder(0.3, 0.3, 3, 6)); b.position.set(x, 1.5, z); phys.addBody(b); }
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);
}

function addHills(scene) {
  // Ngong Hills on the south-west horizon, beyond Westlands
  const mat = new THREE.MeshStandardMaterial({ color: '#6f8f86', flatShading: true, fog: false, roughness: 1 });
  [[-1300, 800, 420, 150], [-1550, 450, 380, 190], [-1650, 100, 420, 160], [-1550, -300, 300, 120], [1900, -1200, 700, 110], [600, -1700, 600, 90]].forEach(([x, z, r, h]) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), mat);
    m.scale.set(r, h, r * 0.7); m.position.set(x, -h * 0.15, z);
    scene.add(m);
  });
}
