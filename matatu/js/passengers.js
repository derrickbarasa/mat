// Passengers: they wait at stages, walk to the open door, board, ride, and pay when they get off.
// What they pay depends on how smoothly you drove while they were on board. Rival matatus load
// them too, and a makanga (conductor) shouts more of them over while you wait.
import * as THREE from 'three';
import { BUS } from './busPhysics.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKIN, SHIRTS, partGeo } from './busVisuals.js';
import { rand, pick } from './util.js';

const WALK = 1.7;
// crowds scale with the bus, so a coach has more people to carry
const maxWaiting = rush => Math.round((9 * BUS.capacity * rush) / 33);
const personMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

const HAPPY = ['Asante dere!', 'Safi sana, dere.', 'Smooth ride, thank you!', 'Poa sana!'];
const OK = ['Sawa.', 'Thank you.', 'Asante.'];
const ANGRY = ['Polepole dere!', 'Uko na haraka gani?', 'You drive like a boda!', 'Nimeumia! Drive slowly!'];

// One vertex-coloured mesh per person; walking is a bob and a sway rather than swinging limbs
export function makePerson() {
  const shirt = pick(SHIRTS), pants = pick(['#1f2a44', '#2b2b2b', '#4e3b2a', '#37474f', '#5d4037']), skin = pick(SKIN);
  const parts = [
    partGeo(new THREE.BoxGeometry(0.15, 0.84, 0.17), pants, -0.11, 0.44, 0),
    partGeo(new THREE.BoxGeometry(0.15, 0.84, 0.17), pants, 0.11, 0.44, 0),
    partGeo(new THREE.BoxGeometry(0.44, 0.62, 0.25), shirt, 0, 1.17, 0),
    partGeo(new THREE.BoxGeometry(0.11, 0.6, 0.13), shirt, -0.28, 1.14, 0),
    partGeo(new THREE.BoxGeometry(0.11, 0.6, 0.13), shirt, 0.28, 1.14, 0),
    partGeo(new THREE.SphereGeometry(0.14, 10, 8), skin, 0, 1.64, 0),
  ];
  if (rand() < 0.4) parts.push(partGeo(new THREE.BoxGeometry(0.3, 0.35, 0.14), pick(['#3e2723', '#212121', '#880e4f']), 0, 1.2, -0.2));
  const m = new THREE.Mesh(mergeGeometries(parts), personMat);
  m.castShadow = true;
  return m;
}

export class Passengers {
  constructor(scene, world, hooks) {
    this.scene = scene; this.world = world; this.hooks = hooks;
    this.people = []; this.onboard = [];
    this.rush = 1;   // more people about in rush hour
    this.crowd = 1;  // and on busier routes
    this.fare = 1;   // what the route's passengers pay, against Thika Road
    this.quick = 1;  // below 1 with a makanga hurrying people on and off
    this.reset();
  }

  // an empty bus and fresh crowds at the stages of the current route
  reset() {
    for (const p of this.people) this.scene.remove(p.mesh);
    this.people = []; this.onboard = []; this.timer = 0;
    const st = this.world.stages;
    this.spawnT = st.map(() => rand(2, 8));
    st.forEach((s, i) => { for (let k = 0, n = Math.round((i === 0 ? 6 : 2 + Math.floor(rand(0, 5))) * this.crowd); k < n; k++) this.spawn(i); });
  }

  get count() { return this.onboard.length; }
  waitingAt(i) { return this.people.filter(p => p.stage === i && (p.state === 'wait' || p.state === 'board' || p.state === 'back')).length; }
  alightingAt(i) { return this.onboard.filter(p => p.dest === i).length; }
  comfort() { return this.onboard.length ? this.onboard.reduce((a, p) => a + p.comfort, 0) / this.onboard.length : 100; }

  spawn(i, walkIn = false) {   // walkIn: they come along the pavement, called over by a makanga
    const used = new Set(this.people.filter(p => p.stage === i && p.state !== 'leave').map(p => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    const st = this.world.stages[i], spot = st.spot(slot), mesh = makePerson(), from = walkIn ? rand(12, 20) * (rand() < 0.5 ? -1 : 1) : 0;
    mesh.position.set(spot.x + st.tx * from, 0.14, spot.z + st.tz * from); mesh.rotation.y = spot.face;
    this.scene.add(mesh);
    const n = this.world.stages.length, hops = 1 + Math.floor(rand(0, 4));
    this.people.push({ mesh, stage: i, slot, dest: (i + hops) % n, hops, state: walkIn ? 'back' : 'wait', phase: rand(0, 6), route: null });
  }

  // a rival loading at stage i calls the nearest person over; false if nobody is waiting
  toRival(i, car) {
    const p = this.people.filter(q => q.stage === i && q.state === 'wait')
      .sort((a, b) => (a.mesh.position.x - car.doorX) ** 2 + (a.mesh.position.z - car.doorZ) ** 2 - (b.mesh.position.x - car.doorX) ** 2 - (b.mesh.position.z - car.doorZ) ** 2)[0];
    if (!p) return false;
    p.state = 'rival'; p.rival = car; car.walking++;
    return true;
  }

  shake(amount) { for (const p of this.onboard) p.comfort = Math.max(0, p.comfort - amount); }

  passed(i) {   // drove past a stage where people wanted to get off
    let n = 0;
    for (const p of this.onboard) if (p.dest === i) { p.dest = (i + 1) % this.world.stages.length; p.comfort = Math.max(0, p.comfort - 30); p.hops++; n++; }
    return n;
  }

  alight(si, door) {
    const k = this.onboard.findIndex(p => p.dest === si);
    const p = this.onboard.splice(k, 1)[0];
    const fare = (40 + 30 * p.hops) * this.fare;
    const pay = Math.round((fare * (0.4 + (0.6 * p.comfort) / 100)) / 10) * 10;
    const st = this.world.stages[si];
    const mesh = makePerson();
    mesh.position.set(door.x, 0.1, door.z);
    this.scene.add(mesh);
    const kx = door.x + st.lx * 3.2, kz = door.z + st.lz * 3.2, away = rand() < 0.5 ? -1 : 1;
    this.people.push({ mesh, stage: -1, state: 'leave', phase: 0, route: [[kx, kz], [kx + st.tx * 18 * away, kz + st.tz * 18 * away]] });
    const msg = p.comfort > 85 ? pick(HAPPY) : p.comfort > 55 ? pick(OK) : pick(ANGRY);
    this.hooks.pay(pay, msg, p.comfort);
  }

  board(p) {
    this.scene.remove(p.mesh);
    this.people.splice(this.people.indexOf(p), 1);
    this.onboard.push({ dest: p.dest, hops: p.hops, comfort: 100 });
    this.hooks.boarded(this.world.stages[p.dest].name);
  }

  // ctx: { docked: stage index or -1, doorOpen, door: {x, z}, camX, camZ, tout: a makanga is calling people over }
  update(dt, ctx) {
    this.spawnT.forEach((t, i) => {
      this.spawnT[i] = t - dt;
      if (this.spawnT[i] > 0) return;
      const touting = ctx.tout && i === ctx.docked;
      const busy = this.rush * this.crowd;
      this.spawnT[i] = touting ? rand(3, 6) : rand(6, 15) * 33 / BUS.capacity / busy;
      if (this.waitingAt(i) < maxWaiting(busy) && (i !== ctx.docked || touting)) this.spawn(i, touting);
    });

    if (ctx.docked >= 0 && ctx.doorOpen) {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.alightingAt(ctx.docked)) { this.alight(ctx.docked, ctx.door); this.timer = 0.8 * this.quick; }
        else {
          const walking = this.people.filter(p => p.state === 'board').length;
          if (this.onboard.length + walking < BUS.capacity) {
            const next = this.people.filter(p => p.stage === ctx.docked && p.state === 'wait')
              .sort((a, b) => (a.mesh.position.x - ctx.door.x) ** 2 + (a.mesh.position.z - ctx.door.z) ** 2 - (b.mesh.position.x - ctx.door.x) ** 2 - (b.mesh.position.z - ctx.door.z) ** 2)[0];
            if (next) { next.state = 'board'; this.timer = 0.55 * this.quick; }
          }
        }
      }
    } else this.timer = 0.4;

    for (const p of [...this.people]) {
      const m = p.mesh, pos = m.position;
      let tx = null, tz = null;
      if (p.state === 'board') {
        if (ctx.docked !== p.stage || !ctx.doorOpen) p.state = 'back';
        else { tx = ctx.door.x; tz = ctx.door.z; }
      }
      if (p.state === 'rival') {   // walking to a rival's door; back to the stage if it pulls away first
        if (p.rival.dwell < 0) { p.state = 'back'; p.rival.walking--; }
        else { tx = p.rival.doorX; tz = p.rival.doorZ; }
      }
      if (p.state === 'back') { const s = this.world.stages[p.stage].spot(p.slot); tx = s.x; tz = s.z; }
      if (p.state === 'leave') { [tx, tz] = p.route[0]; }
      if (tx === null) {   // waiting: a gentle shift of weight
        p.phase += dt;
        m.rotation.z = Math.sin(p.phase * 0.9) * 0.02;
        pos.y = 0.14;
        m.visible = (pos.x - ctx.camX) ** 2 + (pos.z - ctx.camZ) ** 2 < 260 * 260;
        continue;
      }
      const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz);
      if (d < 0.25) {
        if (p.state === 'board') { this.board(p); continue; }
        if (p.state === 'rival') { p.rival.walking--; this.scene.remove(m); this.people.splice(this.people.indexOf(p), 1); continue; }
        if (p.state === 'back') { p.state = 'wait'; m.rotation.y = this.world.stages[p.stage].spot(p.slot).face; continue; }
        if (p.state === 'leave') { p.route.shift(); if (!p.route.length) { this.scene.remove(m); this.people.splice(this.people.indexOf(p), 1); } continue; }
      }
      const step = Math.min(d, WALK * dt);
      pos.x += (dx / d) * step; pos.z += (dz / d) * step;
      m.rotation.y = Math.atan2(dx, dz);
      p.phase += dt * 9;
      pos.y = 0.1 + Math.abs(Math.sin(p.phase)) * 0.06;
      m.rotation.z = Math.sin(p.phase) * 0.06;
      m.visible = true;
    }
  }
}
