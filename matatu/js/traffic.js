// AI traffic: saloons, 14-seater vans, pickups, lorries and boda bodas. They keep left,
// follow the car ahead, stop at red lights, queue behind the bus and pass it when it's parked.
// Rival matatus work your route: they speed to each stage and load the people waiting there.
// Roads off your route have their own traffic. Where your route turns at a junction, cars from the
// other roads go straight on to join it, and some of the cars on it go straight on and leave.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE } from './world.js';
import { rand, pick, clamp, wrapAngle } from './util.js';

const TYPES = {
  saloon: { len: 4.5, w: 1.8, h: 1.45, v: [0.85, 1.05] },
  van: { len: 5.0, w: 1.9, h: 2.1, v: [0.95, 1.15] },
  pickup: { len: 5.2, w: 1.85, h: 1.8, v: [0.8, 1.0] },
  lorry: { len: 8.5, w: 2.5, h: 3.3, v: [0.6, 0.75] },
  boda: { len: 2.0, w: 0.8, h: 1.7, v: [0.9, 1.2] },
  rival: { len: 9.4, w: 2.4, h: 3.0, v: [1.08, 1.16] },   // they don't keep to the limit
};
export const RIVALS = [
  { name: 'purple', body: '#4a148c', band: '#ffd400', top: '#f2f2f2' },
  { name: 'black', body: '#161616', band: '#e53935', top: '#2e7d32' },
  { name: 'blue', body: '#0d47a1', band: '#ffffff', top: '#29b6f6' },
];
const KERB = 1.5 * LANE;   // the kerb lane, where the stages are
const PER_STOP = [3, 7];   // how many a rival loads at one stage
const HIDE = 70;           // cars only appear or vanish at the end of a road this far from the bus
const MIX = ['saloon', 'saloon', 'saloon', 'van', 'van', 'pickup', 'lorry', 'boda'];
const PAINT = ['#f2f2f2', '#c0c4c8', '#1c1c1c', '#9b1c1c', '#1d3f8f', '#e0e0e0', '#5d6d7e', '#7a5c3c'];

const geoCache = {};
const G = (key, make) => geoCache[key] || (geoCache[key] = make());
const matCache = {};
const mat = (c, extra = {}) => { const k = c + JSON.stringify(extra); return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...extra })); };

function part(parent, geo, m, x, y, z) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; }

// Bake a group of coloured parts into one vertex-coloured mesh with two materials: the body, and
// the lamps, which are unlit so they can glow at night. Two draw calls per vehicle.
const flatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
lampMat.color.setScalar(0.7);
function flatten(group) {
  group.updateMatrixWorld(true);
  const body = [], lamps = [];
  group.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const c = o.material.color.clone(), lamp = o.material.emissive.getHex() !== 0;   // only lamps glow
    if (lamp) c.lerp(o.material.emissive, 0.7);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    (lamp ? lamps : body).push(g);
  });
  const parts = [mergeGeometries(body)];
  if (lamps.length) parts.push(mergeGeometries(lamps));
  const m = new THREE.Mesh(mergeGeometries(parts, true), [flatMat, lampMat]);
  m.castShadow = true;
  return m;
}

function makeCar(type, livery) { return flatten(buildCar(type, livery)); }

function buildCar(type, livery) {
  const t = TYPES[type], g = new THREE.Group(), paint = mat(type === 'van' ? '#f4f4f0' : pick(PAINT));
  const glass = mat('#1a2633', { metalness: 0.5, roughness: 0.15 }), dark = mat('#161616');
  const wheel = G('wheel', () => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12).rotateZ(Math.PI / 2));
  if (type === 'rival') {   // a full-size nganya in its sacco's colours, with a lit route board
    const L = t.len, W = t.w;
    part(g, G('rvLow', () => new THREE.BoxGeometry(W, 1.15, L)), mat(livery.body), 0, 1.02, 0);
    part(g, G('rvBand', () => new THREE.BoxGeometry(W + 0.02, 0.22, L - 0.4)), mat(livery.band), 0, 1.2, 0);
    part(g, G('rvWin', () => new THREE.BoxGeometry(W - 0.04, 0.85, L - 0.9)), glass, 0, 2.02, 0.25);
    part(g, G('rvWs', () => new THREE.BoxGeometry(W - 0.2, 0.85, 0.05)), glass, 0, 2.02, -L / 2 - 0.01);
    part(g, G('rvTop', () => new THREE.BoxGeometry(W, 0.5, L)), mat(livery.top), 0, 2.69, 0);
    part(g, G('rvBoard', () => new THREE.BoxGeometry(W - 0.7, 0.28, 0.05)), mat('#ffb300', { emissive: '#ff8f00', emissiveIntensity: 0.6 }), 0, 2.69, -L / 2 - 0.02);
    const big = G('rvWheel', () => new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14).rotateZ(Math.PI / 2));
    for (const s of [-1, 1]) for (const z of [-L / 2 + 1.7, L / 2 - 2.1]) part(g, big, dark, s * (W / 2 - 0.12), 0.5, z);
    for (const s of [-1, 1]) {
      part(g, G('lamp', () => new THREE.BoxGeometry(0.3, 0.14, 0.04)), mat('#fff8e1', { emissive: '#fff3c4', emissiveIntensity: 0.4 }), s * (W / 2 - 0.3), 0.8, -L / 2 - 0.01);
      part(g, G('lamp', () => null), mat('#7a0b0b', { emissive: '#ff1a1a', emissiveIntensity: 0.5 }), s * (W / 2 - 0.3), 0.85, L / 2 + 0.01);
    }
    return g;
  }
  if (type === 'boda') {
    part(g, G('bodaBody', () => new THREE.BoxGeometry(0.3, 0.45, 1.5)), mat(pick(['#b71c1c', '#1565c0', '#212121'])), 0, 0.7, 0);
    for (const z of [-0.65, 0.65]) part(g, G('bodaWheel', () => new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12).rotateZ(Math.PI / 2)), dark, 0, 0.3, z);
    part(g, G('rider', () => new THREE.BoxGeometry(0.42, 0.65, 0.3)), mat(pick(['#ff9800', '#c6ff00', '#e53935'])), 0, 1.3, 0.1);   // reflector vest
    part(g, G('helmet', () => new THREE.SphereGeometry(0.16, 8, 6)), dark, 0, 1.75, 0.05);
    if (rand() < 0.6) { part(g, G('rider', () => null), mat(pick(['#3949ab', '#6d4c41', '#00897b'])), 0, 1.25, 0.5); part(g, G('head', () => new THREE.SphereGeometry(0.13, 8, 6)), mat('#5a3a22'), 0, 1.7, 0.5); }
    return g;
  }
  const L = t.len, W = t.w;
  if (type === 'lorry') {
    part(g, G('lorryCab', () => new THREE.BoxGeometry(W, 2.3, 2.2)), mat(pick(['#1565c0', '#c62828', '#f9a825', '#2e7d32'])), 0, 1.65, -L / 2 + 1.1);
    part(g, G('lorryWin', () => new THREE.BoxGeometry(W - 0.2, 0.8, 0.05)), glass, 0, 2.2, -L / 2 - 0.01);
    part(g, G('lorryBox', () => new THREE.BoxGeometry(W, 2.6, L - 2.5)), mat(pick(['#d7ccc8', '#90a4ae', '#ffffff'])), 0, 2.0, 1.15);
  } else if (type === 'pickup') {
    part(g, G('pkLow', () => new THREE.BoxGeometry(W, 0.6, L)), paint, 0, 0.75, 0);
    part(g, G('pkCab', () => new THREE.BoxGeometry(W - 0.1, 0.7, 1.7)), paint, 0, 1.4, -0.6);
    part(g, G('pkWin', () => new THREE.BoxGeometry(W - 0.2, 0.5, 0.05)), glass, 0, 1.45, -1.46);
  } else {
    const hb = type === 'van' ? 1.7 : 0.62;
    part(g, G(type + 'Low', () => new THREE.BoxGeometry(W, 0.62, L)), paint, 0, 0.66, 0);
    const cabin = part(g, G(type + 'Cab', () => new THREE.BoxGeometry(W - 0.12, t.h - 0.97, type === 'van' ? L - 0.7 : 2.4)), type === 'van' ? paint : glass, 0, 0.97 + (t.h - 0.97) / 2, type === 'van' ? 0.25 : 0.2);
    if (type === 'van') {   // rival matatu: white with a coloured band and dark windows
      part(g, G('vanBand', () => new THREE.BoxGeometry(W + 0.01, 0.16, L - 0.2)), mat(pick(['#f5c400', '#e53935', '#8e24aa', '#00acc1'])), 0, 1.0, 0);
      part(g, G('vanWin', () => new THREE.BoxGeometry(W - 0.08, 0.5, L - 1.2)), glass, 0, 1.6, 0.35);
      part(g, G('vanWs', () => new THREE.BoxGeometry(W - 0.25, 0.55, 0.05)), glass, 0, 1.55, -L / 2 + 0.32);
    } else cabin.scale.y = hb / (t.h - 0.97);
  }
  for (const s of [-1, 1]) for (const z of [-L / 2 + 0.85, L / 2 - 0.85]) part(g, wheel, dark, s * (W / 2 - 0.1), 0.34, z);
  for (const s of [-1, 1]) {
    part(g, G('lamp', () => new THREE.BoxGeometry(0.3, 0.14, 0.04)), mat('#fff8e1', { emissive: '#fff3c4', emissiveIntensity: 0.4 }), s * (W / 2 - 0.3), 0.8, -L / 2 - 0.01);
    part(g, G('lamp', () => null), mat('#7a0b0b', { emissive: '#ff1a1a', emissiveIntensity: 0.5 }), s * (W / 2 - 0.3), 0.85, L / 2 + 0.01);
  }
  return g;
}

export class Traffic {
  constructor(scene, phys, world, hooks) {
    this.scene = scene; this.phys = phys; this.world = world; this.hooks = hooks; this.cars = [];
    this.speedMul = 1;   // below 1 in rush hour
    const loop = world.loop, R = world.route, home = world.spawn;
    for (const p of [loop, ...world.side]) p.cars = [];
    const add = (path, dir, off, u, type, livery) => {
      const t = TYPES[type], mesh = makeCar(type, livery);
      scene.add(mesh);
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
      body.addShape(new CANNON.Box(new CANNON.Vec3(t.w / 2, t.h / 2, t.len / 2)), new CANNON.Vec3(0, t.h / 2 + 0.25, 0));
      phys.addBody(body);
      const c = { path, dir, off, offTarget: off, u, v: 0, type, len: t.len, mesh, body, vMax: rand(...t.v), blockT: 0, hornT: 0, wait: false, px: 0, pz: 0, pyaw: 0, x: 0, z: 0, yaw: 0 };
      body.car = c;
      this.pose(c); this.cars.push(c); path.cars.push(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw;
      body.position.set(c.x, 0, c.z);
      return c;
    };
    const spawnU = world.stages[0].u;
    this.rivals = RIVALS.slice(0, R.rivals).map((r, k) => Object.assign(add(loop, 1, KERB, loop.wrap(spawnU + 300 + (k * loop.len) / R.rivals), 'rival', r),
      { rival: r, walking: 0, dwell: -1, stage: -1, lastStage: -1, took: 0, want: 0, callT: 0, doorX: 0, doorZ: 0 }));
    const scatter = (path, n, types) => {
      for (let k = 0; k < n; k++) {
        const dir = k % 2 ? 1 : -1, type = pick(types);
        const kerb = type === 'boda' || type === 'lorry' ? true : rand() < 0.5;
        let u = 0;
        for (let tries = 0; tries < 20; tries++) {   // keep clear of the bus and of each other
          u = rand(0, path.len);
          const s = path.sample(u);
          if ((s.x - home.x) ** 2 + (s.z - home.z) ** 2 > 60 ** 2 && path.cars.every(o => o.dir !== dir || Math.abs(path.diff(o.u, u)) > 25)) break;
        }
        add(path, dir, path.wide ? dir * (kerb ? 1.5 * LANE : 0.5 * LANE) : dir * 2.1, u, type);
      }
    };
    scatter(loop, Math.round((44 * loop.len) / 3220), MIX);   // as busy per kilometre on every route
    for (const p of world.side) scatter(p, p.wide ? 2 * Math.max(1, Math.round(p.len / 150)) : 4, p.wide ? MIX : ['saloon', 'saloon', 'pickup', 'van', 'boda']);
    // the joins: where cars arriving at the end of a side road carry on along the route (p.onto), and
    // where cars on the route can carry on into a side road (exits)
    this.exits = []; this.joins = [];
    for (const p of world.side) {
      if (!p.join) continue;
      p.onto = [null, null];
      [0, 1].forEach(k => {
        if (!p.join[k]) return;
        const u = k ? p.len : 0, s = p.sample(u), n = loop.nearest(s.x, s.z), t = loop.sample(n.u);
        const along = Math.sign(t.tx * s.tx + t.tz * s.tz);
        p.onto[k] = { u: n.u, dir: k ? along : -along };   // arriving at this end
        this.joins.push({ x: s.x, z: s.z });
        this.exits.push({ u: n.u, dir: k ? -along : along, path: p, pdir: k ? -1 : 1, pu: u });   // leaving from it
      });
    }
  }

  // room for c in its lane at u on path p, going dir: clear ahead, and nobody right alongside behind
  room(c, p, dir, u) {
    const off = dir * Math.abs(c.offTarget);
    return p.cars.every(o => {
      if (o === c || o.wait || o.dir !== dir || Math.abs(o.off - off) > 1.8) return true;
      const d = p.diff(o.u, u) * dir, len = (o.len + c.len) / 2;
      return d > len + 3 || d < -len - 0.5;
    });
  }

  move(c, p, dir, u) {   // over from one road to another where they meet
    c.path.cars.splice(c.path.cars.indexOf(c), 1); p.cars.push(c);
    c.path = p; c.dir = dir; c.u = u;
    c.off = c.offTarget = dir * Math.abs(c.offTarget);
  }

  // take every car out of the scene and the physics, before traffic is made for another route
  dispose() {
    for (const c of this.cars) { this.scene.remove(c.mesh); c.mesh.geometry.dispose(); this.phys.removeBody(c.body); }
    this.cars = []; this.rivals = [];
  }

  pose(c) {
    const s = c.path.sample(c.u);
    c.x = s.x + s.lx * c.off; c.z = s.z + s.lz * c.off;
    c.yaw = Math.atan2(-s.tx * c.dir, -s.tz * c.dir);   // models face -Z
  }

  setNight(k) { lampMat.color.setScalar(0.7 + 1.1 * k); }

  // at the start of a day, one rival sets off just behind you, so there's a race to the first stages
  startDay() {
    const loop = this.world.loop, u0 = this.world.stages[0].u, n = this.rivals.length;
    this.rivals.forEach((c, k) => {
      Object.assign(c, { u: loop.wrap(u0 + (k ? 300 + (k * loop.len) / n : -70)), off: k ? KERB : 0.5 * LANE, offTarget: k ? KERB : 0.5 * LANE, v: k ? c.v : 8, dwell: -1, lastStage: k ? -1 : 0 });
      this.pose(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.body.position.set(c.x, 0, c.z);
    });
  }

  // a rival working the stages: pull into the kerb lane, stop in the stage box, load, move on
  rivalStages(c, dt, bus, gap) {
    const loop = this.world.loop;
    c.approach = false;
    if (c.dwell >= 0) {
      c.dwell += dt; c.callT -= dt;
      if (c.callT <= 0 && c.took < c.want) { c.callT = 0.7; if (this.hooks.rivalBoard(c, c.stage)) c.took++; }
      if (c.dwell > 14 || (c.dwell > 4 && !c.walking && (c.took >= c.want || !this.hooks.waiting(c.stage)))) {
        this.hooks.rivalLeft(c, c.stage, c.took);
        c.dwell = -1; c.lastStage = c.stage;
      }
      return -1;   // stay put
    }
    for (const st of this.world.stages) {
      if (st.i === c.lastStage) continue;
      const d = loop.diff(st.u, c.u);
      if (d < -2.5 || d > 160) continue;
      // your bus in the stage box, or beside us: drive on
      const bx = bus.x - st.x, bz = bus.z - st.z;
      const inBox = Math.abs(bx * st.tx + bz * st.tz) < 10 && Math.abs(bx * st.lx + bz * st.lz) < 2.5;
      if (inBox) { if (d < 12) c.lastStage = st.i; continue; }
      if (d < 90 && Math.abs(c.offTarget - KERB) > 0.1 && this.laneFree(c, KERB, bus, d + 10)) c.offTarget = KERB;
      if (Math.abs(c.off - KERB) > 0.4) { if (d < 15) c.lastStage = st.i; continue; }   // couldn't get in
      c.approach = true;   // in the kerb lane and going for the stop: no overtaking now
      gap = Math.min(gap, d + 2.5);
      c.v = Math.min(c.v, Math.sqrt(4.4 * Math.max(d, 0)) + 0.3);   // brake steadily to stop in the box
      if (Math.abs(d) < 2.5 && c.v < 0.6) {
        Object.assign(c, { dwell: 0, stage: st.i, took: 0, callT: 1.2, want: Math.floor(rand(PER_STOP[0], PER_STOP[1] + 1)) });
        return -1;
      }
      break;
    }
    return gap;
  }

  // nothing beside or just ahead in that lane, the player's bus included
  laneFree(c, off, bus, ahead = 18) {
    const path = c.path;
    const s = path.sample(c.u), bx = bus.x - s.x, bz = bus.z - s.z;
    const along = (bx * s.tx + bz * s.tz) * c.dir, lat = bx * s.lx + bz * s.lz;
    if (Math.abs(lat - off) < 2.8 && along > -bus.front - bus.rear - 4 && along < ahead) return false;
    return path.cars.every(o => o === c || o.wait || o.dir !== c.dir || Math.abs(o.offTarget - off) > 1 || Math.abs(path.diff(o.u, c.u)) > 14);
  }

  // move cars out of the space a bus has just appeared in, e.g. a coach bought while parked in traffic
  clearArea(bus) {
    for (const c of this.cars) {
      if (c.wait) continue;
      const dx = c.x - bus.x, dz = c.z - bus.z;
      const along = dx * bus.fx + dz * bus.fz, side = Math.abs(dx * bus.fz - dz * bus.fx);
      if (along > -bus.rear - c.len / 2 - 2 && along < bus.front + c.len / 2 + 2 && side < 3) {
        c.u = c.path.wrap(c.u + c.dir * (bus.front + bus.rear + c.len + 8)); c.v = 0;
        this.pose(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.body.position.set(c.x, 0, c.z);
      }
    }
  }

  ahead(c, o) {   // distance from c forward to o along the path, or Infinity
    let d = (o.u - c.u) * c.dir;
    if (c.path.closed) d = ((d % c.path.len) + c.path.len) % c.path.len;
    return d >= 0 ? d : Infinity;
  }

  step(dt, bus) {
    for (const c of this.cars) {
      c.px = c.x; c.pz = c.z; c.pyaw = c.yaw;
      const path = c.path;
      if (c.wait) {   // cars off your route wait off-map until the start of their road is clear and out of sight
        if (path.join?.[c.dir > 0 ? 0 : 1]) { c.dir = -c.dir; c.off = c.offTarget = -c.offTarget; }   // cars only appear at the far end
        const start = c.dir > 0 ? 0 : path.len, s = path.sample(start);
        const clear = path.cars.every(o => o === c || o.wait || o.dir !== c.dir || Math.abs(o.u - start) > 15)
          && (bus.x - s.x) ** 2 + (bus.z - s.z) ** 2 > HIDE * HIDE;
        if (clear) { c.wait = false; c.u = start; c.v = 6; c.mesh.visible = true; this.pose(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.body.position.set(c.x, 0, c.z); }
        continue;
      }
      const limit = (path.closed ? this.world.limitAt(c.u) : path.limit || 40) / 3.6;
      const vMax = limit * c.vMax * this.speedMul;
      let gap = 200, byBus = false, slow = null, player = false;
      for (const o of path.cars) {
        if (o === c || o.wait || o.dir !== c.dir || Math.abs(o.off - c.off) > 1.8) continue;
        const d = this.ahead(c, o), g = d - (o.len + c.len) / 2;
        if (d < gap + o.len && g < gap) { gap = g; slow = o; }
      }
      if (this.joins.some(j => (c.x - j.x) ** 2 + (c.z - j.z) ** 2 < 45 * 45)) {   // where roads join, follow the cars on the other road too
        const hx = -Math.sin(c.yaw), hz = -Math.cos(c.yaw);
        for (const o of this.cars) {
          if (o.path === path || o.wait || Math.cos(o.yaw - c.yaw) < 0.5) continue;
          const bx = o.x - c.x, bz = o.z - c.z, ah = bx * hx + bz * hz;
          if (ah <= 0 || ah > 40 || Math.abs(bx * hz - bz * hx) > 1.8) continue;
          const g = ah - (o.len + c.len) / 2;
          if (g < gap) { gap = g; slow = o; }
        }
      }
      // pull round a rival loading at a stage like a parked bus; rivals also pass slow traffic
      byBus = slow && gap < 25 && ((slow.dwell >= 0) || (c.rival && slow.v < 0.6 * limit * c.vMax));
      for (const st of path.stops) {
        if (st.dir !== c.dir) continue;
        let d = (st.u - c.u) * c.dir;
        if (path.closed) d = ((d % path.len) + path.len) % path.len;
        const front = d - c.len / 2;
        if (front > -1 && front < 80) {
          const light = st.j.state(st.group);
          if (light === 'R' || (light === 'Y' && front > 9)) gap = Math.min(gap, Math.max(front, 0));
        }
      }
      if (!path.closed) {
        const k = c.dir > 0 ? 1 : 0, left = c.dir > 0 ? path.len - c.u : c.u, onto = path.onto?.[k];
        if (onto) {   // joining your route: wait at the end for a gap in the lane
          if (left < 25 && !this.room(c, this.world.loop, onto.dir, onto.u)) gap = Math.min(gap, Math.max(0, left));
        } else {   // the end of the road: wait there while the bus is near enough to see us vanish
          const e = path.p[k ? path.n - 1 : 0];
          if ((bus.x - e.x) ** 2 + (bus.z - e.z) ** 2 < HIDE * HIDE) gap = Math.min(gap, Math.max(0, left - c.len / 2));
        }
      }
      // the player's bus, sampled at four points from nose to tail
      const hx = -Math.sin(c.yaw), hz = -Math.cos(c.yaw);
      for (let k = 0; k < 4; k++) {
        const o = bus.front - 0.4 - (k * (bus.front + bus.rear - 0.8)) / 3;
        const bx = bus.x + bus.fx * o - c.x, bz = bus.z + bus.fz * o - c.z;
        const ah = bx * hx + bz * hz, side = Math.abs(bx * hz - bz * hx);
        if (ah > 0 && ah < 45 && side < 2.7) { const g = ah - c.len / 2 - 1.5; if (g < gap) { gap = g; byBus = player = true; } }
      }
      if (c.rival) {
        const s = path.sample(c.u), side = TYPES.rival.w / 2 + 0.6, fwd = c.len / 2 - 1.2;   // the door, kerb side at the front
        c.doorX = c.x + s.lx * side + s.tx * fwd; c.doorZ = c.z + s.lz * side + s.tz * fwd;
        gap = this.rivalStages(c, dt, bus, gap);
        if (gap < 0) { c.v = 0; c.blockT = 0; this.pose(c); c.body.velocity.setZero(); continue; }
      }
      // intelligent driver model
      const v = c.v, sStar = 2.5 + v * 1.3;
      let acc = 1.6 * (1 - Math.pow(v / Math.max(vMax, 0.1), 4) - Math.pow(sStar / Math.max(gap, 0.2), 2));
      acc = clamp(acc, -9, 1.6);
      c.v = Math.max(0, v + acc * dt);
      if (gap < 0.3) c.v = 0;
      const u0 = c.u;
      c.u += c.v * c.dir * dt;
      if (path.closed && !c.rival) {   // straight on at a junction where your route turns, now and then
        for (const x of this.exits) {
          if (x.dir !== c.dir || path.diff(x.u, u0) * c.dir <= 0 || path.diff(x.u, c.u) * c.dir > 0) continue;
          if (rand() < 0.7 && this.room(c, x.path, x.pdir, x.pu)) this.move(c, x.path, x.pdir, x.pu);
          break;
        }
      }

      // stuck behind the parked bus: hoot, then pull into the other lane if it's free
      if (byBus && c.v < 0.5) c.blockT += dt; else c.blockT = Math.max(0, c.blockT - dt);
      c.hornT -= dt;
      if (c.blockT > 2.5 && c.hornT <= 0) { c.hornT = rand(5, 9); this.hooks.honk(Math.hypot(bus.x - c.x, bus.z - c.z)); }
      if (path.wide && c.blockT > (c.rival ? 1.5 : 3) && (!c.approach || player)) {   // a rival heading for a stop only pulls round your bus
        const other = c.dir * (Math.abs(c.offTarget) > LANE ? 0.5 * LANE : 1.5 * LANE);
        if (this.laneFree(c, other, bus)) { c.offTarget = other; c.blockT = 0; }
      }
      c.off += clamp(c.offTarget - c.off, -1.4 * dt, 1.4 * dt);

      const onto = !c.path.closed && c.path.onto?.[c.dir > 0 ? 1 : 0];
      if (onto && (c.u > c.path.len || c.u < 0)) this.move(c, this.world.loop, onto.dir, onto.u);
      else if (!c.path.closed && (c.u > c.path.len || c.u < 0)) {
        c.wait = true; c.mesh.visible = false; c.body.position.set(0, -50, 0); c.body.velocity.setZero();
        continue;
      }
      this.pose(c);
      c.body.velocity.set((c.x - c.body.position.x) / dt, 0, (c.z - c.body.position.z) / dt);
      c.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), c.yaw);
    }
  }

  render(alpha, camX, camZ) {
    for (const c of this.cars) {
      if (c.wait) continue;
      const x = c.px + (c.x - c.px) * alpha, z = c.pz + (c.z - c.pz) * alpha;
      c.mesh.visible = (x - camX) ** 2 + (z - camZ) ** 2 < 450 * 450;
      c.mesh.position.set(x, 0, z);
      c.mesh.rotation.y = c.pyaw + wrapAngle(c.yaw - c.pyaw) * alpha;
    }
  }
}
