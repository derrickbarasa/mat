// Matatu Simulator: renderer, fixed-step physics loop, cameras, game rules and menus.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildWorld, ROAD_HALF, LANE, ROUTES } from './world.js';
import { BusPhysics, BUS, IDLE } from './busPhysics.js';
import { BusVisuals, LIVERIES, EYE } from './busVisuals.js';
import { Traffic } from './traffic.js';
import { Passengers } from './passengers.js';
import { GameAudio } from './audio.js';
import { Controls } from './controls.js';
import { Hud } from './hud.js';
import { Shift, SHIFTS, clockText } from './shift.js';
import { Atmosphere, rainPlan, rainAt } from './sky.js';
import { UPGRADES, stockGarage, effects } from './garage.js';
import { clamp, damp, wrapAngle, ksh } from './util.js';

const FIX = 1 / 60;
const SAVE_KEY = 'matatuSim.v1';
const CAMS = ['Chase cam', 'Cockpit', 'Orbit cam'];
const UP = new THREE.Vector3(0, 1, 0);
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, steerAbs: false, handbrake: false, horn: false };

// ---------- renderer, scene, sky and light ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const MAX_PR = Math.min(devicePixelRatio, 1.5);
let pixelRatio = MAX_PR;
renderer.setPixelRatio(pixelRatio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.15, 2500);
const atmos = new Atmosphere(scene, renderer);   // sky, sun, fog, rain

// ---------- physics and game objects ----------
const phys = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
phys.broadphase = new CANNON.SAPBroadphase(phys);
phys.defaultContactMaterial.friction = 0.2;
phys.defaultContactMaterial.restitution = 0.05;

const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; } })();
const world = buildWorld(scene, phys);
world.setRoute(saved.route);
const bus = new BusPhysics(phys, world.spawn);
const look = new BusVisuals(scene, renderer);
const audio = new GameAudio();
const input = new Controls();
const hud = new Hud(world);
const trafficHooks = {
  honk: d => audio.beep(d),
  // rivals only load people while you're driving, and a makanga keeps them for you as you pull in
  rivalBoard(car, i) {
    if (G.mode !== 'drive') return false;
    const st = world.stages[i], p = bus.body.position;
    if (fx.makanga && (p.x - st.x) ** 2 + (p.z - st.z) ** 2 < 45 ** 2) {
      if (G.outshout !== i) { G.outshout = i; hud.say(`Your makanga calls them off the ${car.rival.name} matatu: “Hii ndio inaenda! Wait for us!”`, 'good'); }
      return false;
    }
    return pax.toRival(i, car);
  },
  waiting: i => G.outshout !== i && pax.people.some(q => q.stage === i && q.state === 'wait'),
  rivalLeft(car, i, n) {
    const p = bus.body.position;
    if (n && G.mode === 'drive' && (car.x - p.x) ** 2 + (car.z - p.z) ** 2 < 300 ** 2) {
      hud.say(`The ${car.rival.name} matatu took ${n} passenger${n > 1 ? 's' : ''} at ${world.stages[i].name}`, 'warn');
    }
  },
};
let traffic = new Traffic(scene, phys, world, trafficHooks);
const pax = new Passengers(scene, world, {
  pay(fare, msg, comfort) {
    const amount = Math.round((fare * (1 + 0.3 * G.wet)) / 10) * 10;   // fares go up when it rains
    const tip = comfort > 55 ? Math.round((amount * fx.tip) / 10) * 10 : 0;
    G.cash += amount + tip; G.earned += amount + tip; shift.fares += amount + tip;
    hud.say(`+${ksh(amount)}${amount > fare ? ' rain fare' : ''}${tip ? ` and ${ksh(tip)} tip` : ''}  “${msg}”`, comfort > 55 ? 'good' : 'warn');
    audio.ching(); store();
  },
  boarded(dest) { hud.say(`Passenger to ${dest} boarded`, 'dim'); },
});

function store() { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ cash: G.cash, day: shift.day, shift: shift.kind, route: world.route.key, garage, livery: look.liveryKey === 'custom' ? 'nganya' : look.liveryKey, auto: bus.auto })); } catch { /* private mode */ } }
const shift = new Shift(world.loop, Number.isFinite(saved.day) ? saved.day : 1, saved.shift);
// passengers and the timetable follow the route
function routeRules() {
  const R = world.route;
  pax.crowd = R.crowd; pax.fare = R.fare; pax.reset();
  shift.loop = world.loop; shift.loops = R.loops; shift.reset(shift.day);
}
routeRules();
const garage = { ...stockGarage(), ...saved.garage };
let fx;
function applyGarage() {
  fx = effects(garage);
  if (BUS.key !== fx.vehicle) {
    bus.setVehicle(fx.vehicle); look.build();
    const p = bus.body.position, f = bus.forward();
    traffic.clearArea({ x: p.x, z: p.z, fx: f.x, fz: f.z, front: BUS.front, rear: BUS.rear });
  }
  bus.torqueMul = fx.torque * BUS.torque; bus.brakeMul = fx.brake * BUS.brake;
  shift.target = BUS.target; shift.wage = fx.wage;
  look.setMakanga(fx.makanga); pax.quick = fx.makanga ? 0.6 : 1;
}
applyGarage();
if (LIVERIES[saved.livery]) look.setLivery(saved.livery);
if (saved.auto === false) bus.setAuto(false);

const G = {
  mode: 'title', cam: 0, door: 0, doorTarget: 0, ind: 0, indTurned: false, lights: false, blink: 0, blinkOn: false,
  cash: Number.isFinite(saved.cash) ? saved.cash : 0, earned: 0, time: 0,
  near: null, overT: 0, fineCD: 0, harshCD: 0, hitCD: 0, prevSpeed: 0, accF: 0, flipT: 0, impacts: [],
  lookYaw: 0, lookPitch: 0, dragging: false, chaseDist: 14, chaseYaw: world.spawn.yaw,
  trans: 1, from: null, orbitOff: new THREE.Vector3(12, 6, 14), docked: -1, next: world.stages[1],
  rainPlan: null, wet: 0, rush: 0, darkT: 0, was: {}, called: -1, outshout: -1, rivalAhead: null, lostT: 0,
};

// a new route before the day starts: its roads, stages, traffic and timetable
function setRoute(key) {
  world.setRoute(key);
  traffic.dispose(); traffic = new Traffic(scene, phys, world, trafficHooks);
  routeRules();
  Object.assign(G, { near: null, next: world.stages[1], called: -1, outshout: -1, rivalAhead: null, lostT: 0 });
}
const planDay = () => { G.rainPlan = rainPlan(shift.day, shift.start, shift.due); };
planDay();

// rush hour, 17:00 to 19:00, with twenty minutes either side to build up and ease off
const rushAt = m => clamp((m - 16 * 60 - 40) / 20, 0, 1) * clamp((19 * 60 + 20 - m) / 20, 0, 1);

// light, weather and crowds follow the clock, in menus too so the showroom matches the shift
function updateConditions(dt) {
  G.wet = rainAt(G.rainPlan, shift.clock);
  G.rush = rushAt(shift.clock);
  const f = bus.forward(), p = bus.body.position;
  atmos.update(dt, shift.clock, G.wet, camera.position, pose.pos, { x: p.x, z: p.z, fx: f.x, fz: f.z, front: BUS.front, rear: BUS.rear });
  world.setAtmos(atmos.night, G.wet);
  traffic.setNight(atmos.night);
  traffic.speedMul = 1 - 0.3 * G.rush;
  pax.rush = 1 + 0.7 * G.rush;
  bus.setGrip(1 - 0.3 * G.wet);
  audio.rain(G.mode === 'drive' ? G.wet : 0);
}

bus.onCollide((e) => {
  if (e.body === world.groundBody || e.body.isBump) return;
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v > 1.2) G.impacts.push({ v, car: e.body.car });
});

// ---------- fixed-step simulation ----------
const prevPos = new CANNON.Vec3().copy(bus.body.position), prevQuat = new CANNON.Quaternion().copy(bus.body.quaternion);
function fixedStep(controls) {
  bus.doorsOpen = G.door > 0.01;
  bus.update(FIX, controls);
  const f = bus.forward();
  traffic.step(FIX, { x: bus.body.position.x, z: bus.body.position.z, fx: f.x, fz: f.z, front: BUS.front, rear: BUS.rear });
  prevPos.copy(bus.body.position); prevQuat.copy(bus.body.quaternion);
  phys.step(FIX);
  for (let i = 0; i < 4; i++) {   // speed bumps, felt once per axle
    const b = bus.wheelState(i).bump, key = i < 2 ? 'hitF' : 'hitR';
    if (!b || G.time - (b[key] ?? -9) < 1.5) continue;
    b[key] = G.time;
    const kmh = Math.abs(bus.speed * 3.6);
    audio.bump(kmh / 5);
    if (i < 2 && kmh > 20 && pax.count) {
      pax.shake((kmh - 20) * 1.3);
      hud.say(`Hit the bump at ${Math.round(kmh)} km/h! Passengers bounced`, 'warn');
    }
  }
}

// ---------- rules, stages and passengers ----------
function fine(n, why) { G.cash -= n; shift.fines += n; hud.say(`Kanjo: ${why}. Fine ${ksh(n)}`, 'bad'); audio.fine(); store(); }

function action(a) {
  switch (a) {
    case 'doors':
      if (G.doorTarget === 0 && Math.abs(bus.speed) > 1.4) { hud.say('Stop the bus before opening the doors', 'warn'); break; }
      G.doorTarget = 1 - G.doorTarget; audio.door(); break;
    case 'cam': setCam((G.cam + 1) % 3); break;
    case 'cam1': setCam(0); break;
    case 'cam2': setCam(1); break;
    case 'cam3': setCam(2); break;
    case 'gearUp': case 'gearDown':
      if (bus.auto) hud.say('Automatic gearbox. Press T for manual gears', 'dim');
      else bus.shift(a === 'gearUp' ? 1 : -1);
      break;
    case 'gearMode': bus.setAuto(!bus.auto); hud.say(bus.auto ? 'Automatic gearbox' : 'Manual gearbox: E up, Q down', 'dim'); syncOptions(); store(); break;
    case 'gearToggle':   // touch D/R button
      if (Math.abs(bus.speed) > 0.6) { hud.say('Stop first to change direction', 'warn'); break; }
      if (bus.auto) { bus.gear = bus.gear === -1 ? 1 : -1; audio.shift(); } else bus.shift(bus.gear === -1 ? 2 : -1 - bus.gear);
      break;
    case 'indL': G.ind = G.ind === -1 ? 0 : -1; G.indTurned = false; break;
    case 'indR': G.ind = G.ind === 1 ? 0 : 1; G.indTurned = false; break;
    case 'hazard': G.ind = G.ind === 2 ? 0 : 2; break;
    case 'lights': G.lights = !G.lights; break;
    case 'reset': resetBus(); break;
    case 'pause': if (G.mode === 'drive') openMenu('pause'); else if (G.mode === 'pause') closeMenu(); break;
    case 'mute': audio.setMuted(!audio.muted); hud.say(audio.muted ? 'Sound off' : 'Sound on', 'dim'); break;
    case 'tune': audio.tune(); break;
    case 'start': if (G.mode === 'summary') $('btnNext').click(); else if (G.mode !== 'drive') closeMenu(); break;
  }
}

function resetBus() {
  const n = world.loop.nearest(bus.body.position.x, bus.body.position.z);
  const s = world.loop.sample(n.u), off = ROAD_HALF - LANE / 2;
  bus.place(s.x + s.lx * off, s.z + s.lz * off, Math.atan2(-s.tx, -s.tz));
  prevPos.copy(bus.body.position); prevQuat.copy(bus.body.quaternion);
  G.doorTarget = G.door = 0; G.chaseYaw = Math.atan2(-s.tx, -s.tz);
  if (G.flipT > 1) { G.cash -= 300; shift.damage += 300; hud.say(`Recovery truck: ${ksh(300)}`, 'bad'); }
  G.flipT = 0; G.near = null;
}

const tmpV = new THREE.Vector3();
function drive(dt) {
  for (const a of input.take()) action(a);
  if (G.mode !== 'drive') return;
  const s = input.state;
  G.door += clamp(G.doorTarget - G.door, -dt / 1.1, dt / 1.1);

  // indicators blink, tick, and cancel themselves after the turn
  G.blink = (G.blink + dt) % 0.8;
  const on = G.blink < 0.4;
  if (on !== G.blinkOn && G.ind) audio.tick(on);
  G.blinkOn = on;
  if (G.ind === 1 || G.ind === -1) {
    if (bus.steer * G.ind > 0.35) G.indTurned = true;
    else if (G.indTurned && Math.abs(bus.steer) < 0.08) { G.ind = 0; G.indTurned = false; }
  }
  for (const e of bus.events.splice(0)) { if (e === 'shift') audio.shift(); if (e === 'hiss') audio.hiss(1); }
  audio.horn(s.horn);
  audio.engine(bus.rpm, bus.gas);

  const p = bus.body.position, f = bus.forward(), loop = world.loop;
  G.near = loop.nearest(p.x, p.z, G.near ? G.near.i : -1);
  const kmh = bus.speed * 3.6, limit = world.limitAt(G.near.u), onRoad = Math.abs(G.near.lat) < ROAD_HALF + 2;

  // the timetable
  const wasLate = shift.late;
  if (shift.update(dt, G.near.u, bus.gas, bus.rpm, fx.fuel * BUS.fuel)) {
    hud.say(shift.lastLoop ? `Loop ${shift.loopsDone} done at ${clockText(shift.clock)}. Sign off at ${world.stages[0].name}` : `Loop ${shift.loopsDone} of ${shift.loops} done at ${clockText(shift.clock)}`, 'good');
  }
  if (shift.late && !wasLate) hud.say(`It's ${clockText(shift.due)}. You're late, so no on-time bonus today`, 'bad');

  // weather, rush hour and dark: say when they change, and fine driving in the dark without headlights
  const now = { wet: G.wet > 0.15, rush: G.rush > 0.5, dark: atmos.night > 0.6 || G.wet > 0.5 };
  if (now.wet && !G.was.wet) hud.say('Mvua! Rain: the road is slippery, and fares go up by 30%', 'warn');
  if (!now.wet && G.was.wet) hud.say('The rain has stopped', 'dim');
  if (now.rush && !G.was.rush) hud.say('Rush hour: bigger crowds at the stages, slower traffic', 'warn');
  if (now.dark && !G.was.dark) hud.say(atmos.night > 0.6 ? "It's dark. Headlights on (L)" : 'Heavy rain. Headlights on (L)', 'warn');
  G.was = now;
  G.darkT = now.dark && !G.lights && Math.abs(bus.speed) > 2 ? G.darkT + dt : Math.min(G.darkT, 0);   // only while driving
  if (G.darkT > 15) { fine(500, 'driving without headlights'); G.darkT = -25; }

  // speed cameras
  G.fineCD -= dt;
  if (onRoad && Math.abs(kmh) > limit + 8) G.overT += dt; else G.overT = Math.max(0, G.overT - dt);
  if (G.overT > 2.5 && G.fineCD <= 0) { fine(500, `speeding, ${Math.round(Math.abs(kmh))} in a ${limit} zone`); G.fineCD = 20; G.overT = 0; }

  // red lights on the route, judged at the front bumper crossing the stop line
  const fn = loop.nearest(p.x + f.x * 4.6, p.z + f.z * 4.6, G.near.i, 12);
  const t = loop.t[fn.i], along = f.x * t.x + f.z * t.z;
  for (const sl of loop.stops) {
    const du = loop.diff(fn.u, sl.u) * sl.dir, prev = sl.prevDu;
    sl.prevDu = du;
    if (prev === undefined || Math.abs(du - prev) > 5 || Math.abs(fn.lat) > ROAD_HALF + 1 || sl.j.state(sl.group) !== 'R') continue;
    if (fn.lat * sl.dir > 0 && along * sl.dir > 0.5 && prev < 0 && du >= 0) fine(1000, 'ran a red light');
  }

  // crashes
  G.hitCD -= dt;
  for (const hit of G.impacts.splice(0)) {
    if (G.hitCD > 0) continue;
    G.hitCD = 0.8;
    audio.thud(hit.v);
    pax.shake(hit.v * 6);
    if (hit.car) { const cost = Math.round(Math.min(5000, 300 * hit.v) / 50) * 50; G.cash -= cost; shift.damage += cost; hud.say(`Crash! You pay the other driver ${ksh(cost)}`, 'bad'); }
    else if (hit.v > 2.5) hud.say('Crunch! Passengers are shaken', 'bad');
  }

  // rough driving upsets passengers
  const accel = (bus.speed - G.prevSpeed) / dt;
  G.prevSpeed = bus.speed;
  G.accF += (accel - G.accF) * damp(6, dt);
  const lat = Math.abs(bus.speed * bus.body.angularVelocity.y);
  G.harshCD -= dt;
  if (pax.count) {
    if (G.accF < -5 - fx.calm) { pax.shake(dt * 14); if (G.harshCD <= 0) { hud.say('Passengers thrown forward! Brake earlier', 'warn'); G.harshCD = 6; } }
    if (lat > 3.6) { pax.shake(dt * 12); if (G.harshCD <= 0) { hud.say('Hold on! Take corners slower', 'warn'); G.harshCD = 6; } }
  }

  // stages
  let docked = -1, inZone = -1;
  for (const st of world.stages) {
    const dx = p.x - st.x, dz = p.z - st.z;
    const a = dx * st.tx + dz * st.tz, l = dx * st.lx + dz * st.lz, head = f.x * st.tx + f.z * st.tz;
    if (Math.abs(a) < 6 && Math.abs(l) < 1.6 && head > 0.9) { inZone = st.i; if (Math.abs(bus.speed) < 0.6) docked = st.i; }
    const du = loop.diff(G.near.u, st.u);
    if (st.prevDu !== undefined && st.prevDu < 12 && du >= 12 && du - st.prevDu < 5 && G.near.lat > 0 && !st.served) {
      const n = pax.passed(st.i);
      if (n) hud.say(`“Dere, nilikuambia ${st.name}!” ${n} missed their stop`, 'bad');
    }
    if (Math.abs(du) > 80) st.served = false;
    st.prevDu = du;
    st.glow.state = docked === st.i ? (G.door > 0.9 ? 3 : 2) : inZone === st.i ? 1 : 0;
  }
  if (docked >= 0 && G.door > 0.95) world.stages[docked].served = true;
  if (shift.lastLoop && docked === 0 && G.door > 0.95 && !pax.alightingAt(0)) { endShift(); return; }
  G.docked = docked;

  const L = loop.len;
  let best = Infinity;
  for (const st of world.stages) {
    let d = (((st.u - G.near.u) % L) + L) % L;
    if (d > L - 12) d -= L;
    if (d < best) { best = d; G.next = st; }
  }
  G.nextDist = Math.max(0, best);

  // the makanga calls out the next stop: who's getting off, or the route to the people waiting
  const free = BUS.capacity - pax.count;
  if (G.next.i !== G.called && G.nextDist < 150 && G.nextDist > 20) {
    G.called = G.next.i;
    if (G.next.i !== G.outshout) G.outshout = -1;
    const off = pax.alightingAt(G.next.i), name = G.next.name;
    if (fx.makanga && (off || free)) hud.say(off ? `Makanga: “${name}! Shukisha ${off} ${name}!”` : `Makanga: “${world.route.call} ${free > 9 ? 'Kumi kumi! ' : ''}Panda tuende!”`, 'dim');
  }
  // a rival between you and the next stage, racing you for its passengers
  G.rivalAhead = traffic.rivals.find(c => { const d = loop.diff(c.u, G.near.u); return c.dwell < 0 && d > 5 && d < Math.min(250, G.nextDist - 3); }) || null;
  const rivalLoading = traffic.rivals.some(c => c.dwell >= 0 && c.stage === G.next.i);
  // where the route turns at the lights, and wandering off it
  let turn = null;
  for (const tn of world.route.turns) { const d = loop.diff(tn.u, G.near.u); if (d > 12 && d < 170) turn = tn; }
  G.lostT = G.near.d > ROAD_HALF + 10 ? G.lostT + dt : 0;

  look.doorPoint(tmpV);
  const tout = fx.makanga && docked >= 0 && G.door > 0.95 && free > 0 && !(shift.lastLoop && docked === 0);
  pax.update(dt, { docked, doorOpen: G.door > 0.95, door: { x: tmpV.x, z: tmpV.z }, camX: camera.position.x, camZ: camera.position.z, tout });
  look.setRiders(pax.count);

  // rolled over?
  const upY = bus.body.quaternion.vmult(new CANNON.Vec3(0, 1, 0)).y;
  G.flipT = upY < 0.5 ? G.flipT + dt : 0;

  let hint = '';
  if (G.flipT > 1.5) hint = 'Press R to call the recovery truck';
  else if (G.lostT > 2) hint = `You're off route ${world.route.no}. Turn back to the bright road on the map`;
  else if (shift.lastLoop && docked === 0 && G.door > 0.95) hint = 'Signing off…';
  else if (shift.lastLoop && docked === 0) hint = 'Open the doors (F) to sign off';
  else if (docked >= 0 && G.door < 0.05) hint = 'Press F to open the doors';
  else if (docked >= 0 && G.door > 0.95) {
    const off = pax.alightingAt(docked), wait = pax.waitingAt(docked);
    hint = off ? `${off} getting off…` : wait && pax.count < BUS.capacity ? `Boarding… ${wait} waiting`
      : tout ? 'Your makanga is calling people over. Wait for more, or close the doors (F) and go' : 'All aboard. Close the doors (F) and go';
  } else if (G.door > 0.05 && G.doorTarget === 1) hint = 'Close the doors (F) to drive';
  else if (inZone >= 0) hint = 'Stop inside the box';
  else if (G.darkT > 3) hint = 'Headlights on (L) before the kanjo sees you';
  else if (bus.gear === -1 && bus.auto) hint = 'Reverse. Tap W from a stop to drive forward';
  else if (turn) hint = `Turn ${turn.side} at the lights for ${turn.onto}`;
  else if (rivalLoading && G.nextDist < 200) hint = `A rival is loading at ${G.next.name}. Wait behind it, or pass and take the next stage`;
  else if (G.rivalAhead && G.nextDist > 40) hint = `The ${G.rivalAhead.rival.name} matatu is racing you to ${G.next.name}`;
  else if (G.nextDist < 120 && G.nextDist > 15) hint = `${G.next.name} stage ahead. Slow down`;

  hud.update(dt, {
    cash: G.cash, pax: pax.count,
    cond: [G.rush > 0.5 && 'Rush hour', G.wet > 0.15 && 'Rain', atmos.night > 0.6 && 'Night'].filter(Boolean).join(', ') || 'Clear',
    shift: { clock: clockText(shift.clock), due: clockText(shift.due), late: shift.late, loop: Math.min(shift.loopsDone + 1, shift.loops), loops: shift.loops, fares: shift.fares, target: shift.target, fuel: shift.fuelCost }, capacity: BUS.capacity, comfort: pax.comfort(),
    next: { i: G.next.i, name: G.next.name, dist: G.nextDist, off: pax.alightingAt(G.next.i), waiting: pax.waitingAt(G.next.i), rival: rivalLoading },
    rivals: traffic.rivals,
    kmh, gear: bus.gear, auto: bus.auto, rpm: bus.rpm, indL: G.ind === -1 || G.ind === 2, indR: G.ind === 1 || G.ind === 2, blinkOn: G.blinkOn,
    door: G.door, handbrake: s.handbrake, lights: G.lights, limit, over: Math.abs(kmh) > limit + 3, hint,
    x: p.x, z: p.z, yaw: Math.atan2(-f.x, -f.z),
  });
}

// ---------- cameras ----------
const orbit = new OrbitControls(camera, canvas);
orbit.enabled = false; orbit.enableDamping = true; orbit.enablePan = false;
orbit.minDistance = 7; orbit.maxDistance = 45; orbit.maxPolarAngle = Math.PI * 0.48;
const desiredPos = new THREE.Vector3(), desiredQuat = new THREE.Quaternion(), lookM = new THREE.Matrix4(), target = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ'), qLook = new THREE.Quaternion();

function setCam(n) {
  if (n === G.cam) return;
  G.from = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
  G.trans = 0; G.cam = n; G.lookYaw = G.lookPitch = 0;
  orbit.enabled = false;
  if (n === 2) G.orbitOff.set(Math.sin(G.chaseYaw + 0.8) * 16, 7, Math.cos(G.chaseYaw + 0.8) * 16);
  hud.camera(CAMS[n]);
}

function updateCamera(dt, pose) {
  const fwd = tmpV.set(0, 0, -1).applyQuaternion(pose.quat);
  const busYaw = Math.atan2(-fwd.x, -fwd.z);
  if (!G.dragging) { G.lookYaw *= 1 - damp(G.cam === 1 ? 1.5 : 2.5, dt); G.lookPitch *= 1 - damp(2.5, dt); }

  if (G.mode === 'title') {   // slow showroom orbit
    const a = performance.now() / 9000;
    camera.position.set(pose.pos.x + Math.sin(a) * 15, pose.pos.y + 4.5, pose.pos.z + Math.cos(a) * 15);
    camera.lookAt(pose.pos.x, pose.pos.y + 1, pose.pos.z);
    G.chaseYaw = busYaw;
    return;
  }
  if (G.cam === 0) {
    G.chaseYaw += wrapAngle(busYaw - G.chaseYaw) * damp(3.2, dt);
    const yaw = G.chaseYaw + G.lookYaw, d = G.chaseDist + BUS.rear - BUS.front;   // further back for a longer bus
    desiredPos.set(pose.pos.x + Math.sin(yaw) * d, pose.pos.y + 2.6 + d * 0.17, pose.pos.z + Math.cos(yaw) * d);
    target.set(pose.pos.x - Math.sin(yaw) * 5, pose.pos.y + 1.4, pose.pos.z - Math.cos(yaw) * 5);
    lookM.lookAt(desiredPos, target, UP); desiredQuat.setFromRotationMatrix(lookM);
    if (G.trans >= 1) { camera.position.lerp(desiredPos, damp(12, dt)); camera.quaternion.copy(desiredQuat); }
  } else if (G.cam === 1) {
    desiredPos.set(EYE.x, EYE.y - BUS.rideY, EYE.z).applyQuaternion(pose.quat).add(pose.pos);
    euler.set(G.lookPitch - 0.16, G.lookYaw, 0); qLook.setFromEuler(euler);   // tilted down to show the wheel and gauges
    desiredQuat.copy(pose.quat).multiply(qLook);
    if (G.trans >= 1) { camera.position.copy(desiredPos); camera.quaternion.copy(desiredQuat); }
  } else {
    target.set(pose.pos.x, pose.pos.y + 1, pose.pos.z);
    if (G.trans >= 1) {
      orbit.enabled = true;
      orbit.target.copy(target);
      camera.position.copy(target).add(G.orbitOff);
      orbit.update();
      G.orbitOff.copy(camera.position).sub(target);
    } else {
      desiredPos.copy(target).add(G.orbitOff);
      lookM.lookAt(desiredPos, target, UP); desiredQuat.setFromRotationMatrix(lookM);
    }
  }
  if (G.trans < 1) {   // glide between cameras
    G.trans = Math.min(1, G.trans + dt / 0.7);
    const e = G.trans * G.trans * (3 - 2 * G.trans);
    camera.position.lerpVectors(G.from.pos, desiredPos, e);
    camera.quaternion.slerpQuaternions(G.from.quat, desiredQuat, e);
  }
}

canvas.addEventListener('pointerdown', (e) => { if (G.cam !== 2 && G.mode === 'drive') { G.dragging = true; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => {
  if (!G.dragging) return;
  G.lookYaw = clamp(G.lookYaw - e.movementX * 0.005, -2.8, 2.8);
  if (G.cam === 1) G.lookPitch = clamp(G.lookPitch - e.movementY * 0.004, -0.7, 0.5);
});
const endDrag = () => { G.dragging = false; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => { if (G.cam === 0) G.chaseDist = clamp(G.chaseDist + e.deltaY * 0.01, 8, 30); }, { passive: true });

// ---------- menus ----------
const $ = id => document.getElementById(id);
const menu = $('menu');
const timetable = () => `${SHIFTS[shift.kind].name} shift from ${clockText(shift.start)}: drive ${shift.loops} loops and sign off at Kencom by ${clockText(shift.due)}. The owner's target is ${ksh(shift.target)}, and you pay for your fuel.`;
const forecast = () => !G.rainPlan ? 'Forecast: dry.'
  : G.rainPlan.from <= shift.start ? 'Forecast: raining when you set off.' : `Forecast: rain from about ${clockText(Math.round(G.rainPlan.from / 10) * 10)}.`;
function openMenu(kind) {
  G.mode = kind === 'pause' ? 'pause' : 'title';
  $('btnGo').textContent = kind === 'pause' ? 'Resume' : `Start day ${shift.day}`;
  $('menuSub').textContent = kind === 'pause'
    ? `Paused at ${clockText(shift.clock)}, loop ${Math.min(shift.loopsDone + 1, shift.loops)} of ${shift.loops}. Fares so far ${ksh(shift.fares)}. Wallet ${ksh(G.cash)}.`
    : `Route ${world.route.no}, ${world.route.ends}. ${world.route.about} ${timetable()} ${forecast()} Wallet ${ksh(G.cash)}.`;
  $('shiftPick').hidden = $('routePick').hidden = kind === 'pause';
  $('optShift').value = shift.kind; $('optRoute').value = world.route.key;
  buildUpgrades();
  menu.hidden = false; $('hud').hidden = true; $('touch').hidden = true;
  audio.horn(false);
  if (audio.ctx) audio.engine(IDLE, 0);
}
function closeMenu() {
  audio.start();
  if (G.mode === 'title') { G.trans = 0; G.from = { pos: camera.position.clone(), quat: camera.quaternion.clone() }; hud.camera(CAMS[G.cam]); traffic.startDay(); }
  G.mode = 'drive';
  menu.hidden = true; $('hud').hidden = false; $('touch').hidden = !input.isTouch;
  last = performance.now();
}
$('btnGo').addEventListener('click', closeMenu);

// ---------- end of shift ----------
function endShift() {
  shift.finishedAt = shift.clock;
  const r = shift.settle();
  G.cash -= r.owed;
  G.mode = 'summary';
  $('sumTitle').textContent = `Day ${shift.day} done`;
  $('sumSub').textContent = r.onTime
    ? `Signed off at ${clockText(shift.finishedAt)}, on time.`
    : `Signed off at ${clockText(shift.finishedAt)}, ${Math.round(shift.finishedAt - shift.due)} minutes late. No bonus.`;
  const rows = r.lines.map(([k, v]) => `<tr><td>${k}</td><td class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${v < 0 ? '−' : v > 0 ? '+' : ''}${ksh(Math.abs(v))}</td></tr>`);
  rows.push(`<tr class="total"><td>Take-home</td><td class="${r.takeHome < 0 ? 'neg' : 'pos'}">${r.takeHome < 0 ? '−' : ''}${ksh(Math.abs(r.takeHome))}</td></tr>`);
  $('sumTable').innerHTML = rows.join('');
  $('sumWallet').textContent = `Wallet ${ksh(G.cash)}` + (shift.fares < r.target ? `. Fares fell short of the owner's target, so the difference came out of your pocket.` : '.');
  shift.reset(shift.day + 1);
  planDay();
  store();
  $('summary').hidden = false; $('hud').hidden = true; $('touch').hidden = true;
  audio.horn(false);
  if (audio.ctx) audio.engine(IDLE, 0);
}
$('btnNext').addEventListener('click', () => { $('summary').hidden = true; openMenu('title'); });
$('optShift').addEventListener('change', (e) => {   // only offered before the day starts
  shift.kind = e.target.value; shift.reset(shift.day); planDay(); store(); openMenu('title');
});
for (const [key, R] of Object.entries(ROUTES)) $('optRoute').add(new Option(`${R.no} ${R.name}, ${R.ends}`, key));
$('optRoute').addEventListener('change', (e) => { setRoute(e.target.value); planDay(); store(); openMenu('title'); });

// ---------- garage upgrades ----------
const up = $('upgrades');
function buildUpgrades() {
  up.replaceChildren();
  for (const [key, u] of Object.entries(UPGRADES)) {
    const lvl = garage[key], next = u.levels[lvl + 1];
    const row = document.createElement('div');
    row.className = 'upg';
    row.innerHTML = `<div><b>${u.name}</b> <span class="lvl">${'●'.repeat(lvl)}${'○'.repeat(u.levels.length - 1 - lvl)}</span>`
      + `<small>${u.levels[lvl].label}</small>${next ? `<small class="nx">Next: ${next.label}</small>` : ''}</div>`;
    const b = document.createElement('button');
    b.className = 'btn' + (next ? '' : ' ghost');
    b.textContent = next ? ksh(next.price) : 'Maxed';
    b.disabled = !next || G.cash < next.price;
    b.addEventListener('click', () => {
      if (!next || G.cash < next.price) return;
      G.cash -= next.price; garage[key]++;
      applyGarage(); store(); audio.ching();
      openMenu(G.mode);   // refreshes the wallet and the buttons
    });
    row.appendChild(b);
    up.appendChild(row);
  }
}

const lv = $('liveries');
for (const [key, L] of Object.entries(LIVERIES)) {
  const b = document.createElement('button');
  b.className = 'btn ghost swatch'; b.textContent = L.name; b.dataset.key = key;
  b.addEventListener('click', () => { look.setLivery(key); syncOptions(); store(); });
  lv.appendChild(b);
}
$('fileLivery').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await look.loadLiveryFile(f); syncOptions(); } catch { alert('That image could not be loaded.'); }
  e.target.value = '';
});
$('fileGlb').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await look.loadGLB(f); } catch (err) { console.error(err); alert('That model could not be loaded. Use a binary .glb file.'); }
  e.target.value = ''; syncOptions();
});
$('btnTurn').addEventListener('click', () => look.turnGLB());
$('btnBuiltIn').addEventListener('click', () => { look.clearGLB(); syncOptions(); });
$('optGear').addEventListener('change', (e) => { bus.setAuto(e.target.value === 'auto'); store(); });
function syncOptions() {
  for (const b of lv.children) b.classList.toggle('on', b.dataset.key === look.liveryKey);
  $('btnTurn').hidden = $('btnBuiltIn').hidden = !look.glb;
  $('optGear').value = bus.auto ? 'auto' : 'manual';
}
syncOptions();

// ---------- main loop ----------
const pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const wheels = [0, 1, 2, 3];
let last = performance.now(), acc = 0;

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// dynamic resolution keeps integrated graphics near 50+ fps
const perf = { t: 0, n: 0 };
function adaptResolution(raw) {
  if (raw > 0.2) return;   // a background tab, not a slow GPU
  perf.t += raw; perf.n++;
  if (perf.t < 2) return;
  const avg = perf.t / perf.n;
  perf.t = perf.n = 0;
  const next = avg > 1 / 40 ? Math.max(0.6, pixelRatio - 0.15) : avg < 1 / 56 ? Math.min(MAX_PR, pixelRatio + 0.1) : pixelRatio;
  if (Math.abs(next - pixelRatio) > 0.01) { pixelRatio = next; renderer.setPixelRatio(pixelRatio); resize(); }
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
  last = now;
  adaptResolution(raw);
  if (G.mode !== 'pause') {
    G.time += dt;
    acc += dt;
    let n = 0;
    while (acc >= FIX && n < 5) { fixedStep(G.mode === 'drive' ? input.state : NO_INPUT); acc -= FIX; n++; }
    if (n === 5) acc = 0;
    world.update(dt, G.time);
  }
  drive(G.mode === 'pause' ? 0 : dt);

  const alpha = acc / FIX, b = bus.body;
  pose.pos.set(prevPos.x + (b.position.x - prevPos.x) * alpha, prevPos.y + (b.position.y - prevPos.y) * alpha, prevPos.z + (b.position.z - prevPos.z) * alpha);
  qa.set(prevQuat.x, prevQuat.y, prevQuat.z, prevQuat.w); qb.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
  pose.quat.slerpQuaternions(qa, qb, alpha);
  look.update(dt, {
    pos: pose.pos, quat: pose.quat, wheels: wheels.map(i => bus.wheelState(i)), speed: G.mode === 'pause' ? 0 : bus.speed,
    steer: bus.steer, rpm: bus.rpm, kmh: bus.speed * 3.6, door: G.door, braking: bus.brake > 0.05, reversing: bus.gear === -1,
    lights: G.lights, indL: G.ind === -1 || G.ind === 2, indR: G.ind === 1 || G.ind === 2, blinkOn: G.blinkOn,
    cockpit: G.cam === 1 && G.trans >= 1 && G.mode === 'drive',
    latAcc: G.mode === 'drive' ? bus.speed * b.angularVelocity.y : 0, accel: G.mode === 'drive' ? G.accF : 0,
  });
  traffic.render(alpha, camera.position.x, camera.position.z);
  updateCamera(dt, pose);
  updateConditions(G.mode === 'pause' ? 0 : dt);
  renderer.render(scene, camera);
}

openMenu('title');
document.body.classList.add('ready');
window.__simReady = true;
// handy from the console; tick() runs the game without waiting for frames
window.__sim = {
  G, shift, garage, atmos, bus, world, pax, look, input, camera, renderer, scene, setRoute,
  get traffic() { return traffic; },
  tick(seconds, controls = {}) {
    const c = { ...NO_INPUT, ...controls };
    for (let t = 0; t < seconds; t += FIX) { fixedStep(c); world.update(FIX, G.time); G.time += FIX; drive(FIX); }
  },
};
requestAnimationFrame(frame);
