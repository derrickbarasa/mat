// AI traffic: saloons, rival matatus, pickups, lorries and boda bodas. They keep left,
// follow the car ahead, stop at red lights, queue behind the bus and pass it when it's parked.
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
};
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

function makeCar(type) { return flatten(buildCar(type)); }

function buildCar(type) {
  const t = TYPES[type], g = new THREE.Group(), paint = mat(type === 'van' ? '#f4f4f0' : pick(PAINT));
  const glass = mat('#1a2633', { metalness: 0.5, roughness: 0.15 }), dark = mat('#161616');
  const wheel = G('wheel', () => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12).rotateZ(Math.PI / 2));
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
    this.world = world; this.hooks = hooks; this.cars = [];
    this.speedMul = 1;   // below 1 in rush hour
    const loop = world.loop;
    const add = (path, dir, off, u, type) => {
      const t = TYPES[type], mesh = makeCar(type);
      scene.add(mesh);
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
      body.addShape(new CANNON.Box(new CANNON.Vec3(t.w / 2, t.h / 2, t.len / 2)), new CANNON.Vec3(0, t.h / 2 + 0.25, 0));
      phys.addBody(body);
      const c = { path, dir, off, offTarget: off, u, v: 0, type, len: t.len, mesh, body, vMax: rand(...t.v), blockT: 0, hornT: 0, wait: false, px: 0, pz: 0, pyaw: 0, x: 0, z: 0, yaw: 0 };
      body.car = c;
      this.pose(c); this.cars.push(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw;
      body.position.set(c.x, 0, c.z);
      return c;
    };
    const spawnU = world.stages[0].u;
    for (let k = 0; k < 44; k++) {
      const dir = k % 2 ? 1 : -1;
      const type = pick(['saloon', 'saloon', 'saloon', 'van', 'van', 'pickup', 'lorry', 'boda']);
      const kerb = type === 'boda' || type === 'lorry' ? true : rand() < 0.5;
      let u = 0;
      for (let tries = 0; tries < 20; tries++) {   // keep clear of the bus and of each other
        u = rand(0, loop.len);
        if (Math.abs(loop.diff(u, spawnU)) > 60 && this.cars.every(o => o.path !== loop || o.dir !== dir || Math.abs(loop.diff(o.u, u)) > 25)) break;
      }
      add(loop, dir, dir * (kerb ? 1.5 * LANE : 0.5 * LANE), u, type);
    }
    for (const p of world.cross) for (const dir of [1, -1]) for (let k = 0; k < 2; k++) {
      add(p, dir, dir * 2.1, dir > 0 ? 10 + k * 40 : p.len - 10 - k * 40, pick(['saloon', 'saloon', 'pickup', 'van', 'boda']));
    }
  }

  pose(c) {
    const s = c.path.sample(c.u);
    c.x = s.x + s.lx * c.off; c.z = s.z + s.lz * c.off;
    c.yaw = Math.atan2(-s.tx * c.dir, -s.tz * c.dir);   // models face -Z
  }

  setNight(k) { lampMat.color.setScalar(0.7 + 1.1 * k); }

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
      if (c.wait) {   // side-street cars wait off-map until the start is clear
        const start = c.dir > 0 ? 0 : path.len, s = path.sample(start);
        const clear = this.cars.every(o => o === c || o.wait || o.path !== path || o.dir !== c.dir || Math.abs(o.u - start) > 15)
          && (bus.x - s.x) ** 2 + (bus.z - s.z) ** 2 > 400;
        if (clear) { c.wait = false; c.u = start; c.v = 6; c.mesh.visible = true; this.pose(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.body.position.set(c.x, 0, c.z); }
        continue;
      }
      const limit = path.closed ? this.world.limitAt(c.u) / 3.6 : 40 / 3.6;
      const vMax = limit * c.vMax * this.speedMul;
      let gap = 200, byBus = false;
      for (const o of this.cars) {
        if (o === c || o.wait || o.path !== path || o.dir !== c.dir || Math.abs(o.off - c.off) > 1.8) continue;
        const d = this.ahead(c, o);
        if (d < gap + o.len) gap = Math.min(gap, d - (o.len + c.len) / 2);
      }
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
      // the player's bus, sampled at four points from nose to tail
      const hx = -Math.sin(c.yaw), hz = -Math.cos(c.yaw);
      for (let k = 0; k < 4; k++) {
        const o = bus.front - 0.4 - (k * (bus.front + bus.rear - 0.8)) / 3;
        const bx = bus.x + bus.fx * o - c.x, bz = bus.z + bus.fz * o - c.z;
        const ah = bx * hx + bz * hz, side = Math.abs(bx * hz - bz * hx);
        if (ah > 0 && ah < 45 && side < 2.7) { const g = ah - c.len / 2 - 1.5; if (g < gap) { gap = g; byBus = true; } }
      }
      // intelligent driver model
      const v = c.v, sStar = 2.5 + v * 1.3;
      let acc = 1.6 * (1 - Math.pow(v / Math.max(vMax, 0.1), 4) - Math.pow(sStar / Math.max(gap, 0.2), 2));
      acc = clamp(acc, -9, 1.6);
      c.v = Math.max(0, v + acc * dt);
      if (gap < 0.3) c.v = 0;
      c.u += c.v * c.dir * dt;

      // stuck behind the parked bus: hoot, then pull into the other lane if it's free
      if (byBus && c.v < 0.5) c.blockT += dt; else c.blockT = Math.max(0, c.blockT - dt);
      c.hornT -= dt;
      if (c.blockT > 2.5 && c.hornT <= 0) { c.hornT = rand(5, 9); this.hooks.honk(Math.hypot(bus.x - c.x, bus.z - c.z)); }
      if (path.closed && c.blockT > 3) {
        const other = c.dir * (Math.abs(c.offTarget) > LANE ? 0.5 * LANE : 1.5 * LANE);
        const free = this.cars.every(o => o === c || o.path !== path || o.dir !== c.dir || Math.abs(o.offTarget - other) > 1 || Math.abs(path.diff(o.u, c.u)) > 14);
        if (free) { c.offTarget = other; c.blockT = 0; }
      }
      c.off += clamp(c.offTarget - c.off, -1.4 * dt, 1.4 * dt);

      if (!path.closed && (c.u > path.len || c.u < 0)) {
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
