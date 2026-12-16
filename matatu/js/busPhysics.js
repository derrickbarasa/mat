// Heavy bus physics: a cannon-es RaycastVehicle with soft springs for body roll, a diesel
// engine, a 6-speed gearbox (automatic or manual), air brakes, handbrake and speed-sensitive steering.
// The bus faces -Z in its own frame, +X is its right side.
import * as CANNON from 'cannon-es';
import { clamp } from './util.js';

// The buses you can drive. The front (cab, door, front axle) is the same on both; a longer bus grows backwards.
// torque, brake and fuel scale the stock engine, brakes and fuel burn; target is the owner's daily target.
export const VEHICLES = {
  matatu: { key: 'matatu', mass: 6500, rear: 4.7, axleR: 2.0, rows: 7, capacity: 33, torque: 1, brake: 1, fuel: 1, target: 4000 },
  coach: { key: 'coach', mass: 10500, rear: 8.1, axleR: 5.2, rows: 11, capacity: 51, torque: 1.45, brake: 1.55, fuel: 1.45, target: 6500 },
};
// BUS always holds the bus being driven
export const BUS = {
  front: 4.7,                  // body origin to the front bumper; VEHICLES give the rear
  halfW: 1.22, halfH: 1.25,    // chassis box
  boxY: 0.85,                  // box centre above the body origin, which keeps the centre of mass low
  rideY: 0.85,                 // body origin above the road when parked
  wheelR: 0.5,
  axleF: -2.9,
  track: 1.02,
  ...VEHICLES.matatu,
};
const GEARS = [0, 6.4, 3.9, 2.5, 1.65, 1.2, 0.86];
const REVERSE = 5.8, FINAL = 4.3, EFF = 0.85;
export const IDLE = 650, REDLINE = 2700;
const TORQUE = [[0, 300], [700, 380], [1000, 470], [1400, 540], [1800, 530], [2200, 480], [2600, 400], [2700, 0]];   // N·m
const BRAKE_N = 46000, HAND_N = 30000, DRAG = 3.3, ROLL_N = 750;

function torque(rpm) {
  for (let i = 1; i < TORQUE.length; i++) {
    const [r1, t1] = TORQUE[i];
    if (rpm <= r1) { const [r0, t0] = TORQUE[i - 1]; return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0); }
  }
  return 0;
}

export class BusPhysics {
  constructor(phys, spawn) {
    this.phys = phys; this.listeners = [];
    this.grip = 1;   // below 1 on a wet road
    this.build();
    this.torqueMul = 1; this.brakeMul = 1;   // garage upgrades
    this.gear = 1; this.auto = true; this.rpm = IDLE; this.steer = 0;
    this.shiftT = 0; this.speed = 0; this.gas = 0; this.brake = 0; this.doorsOpen = false;
    this.events = [];
    this.brakeHeld = 0; this.lastBrakeKey = 0; this.lastGasKey = 0; this.pressStopped = { gas: false, brake: false };
    this.place(spawn.x, spawn.z, spawn.yaw);
  }

  build() {
    if (this.vehicle) this.vehicle.removeFromWorld(this.phys);
    const body = new CANNON.Body({ mass: BUS.mass, angularDamping: 0.35, linearDamping: 0.01 });
    const halfL = (BUS.front + BUS.rear) / 2;
    body.addShape(new CANNON.Box(new CANNON.Vec3(BUS.halfW, BUS.halfH, halfL)), new CANNON.Vec3(0, BUS.boxY, BUS.rear - halfL));
    for (const fn of this.listeners) body.addEventListener('collide', fn);
    this.body = body;
    const v = new CANNON.RaycastVehicle({ chassisBody: body, indexRightAxis: 0, indexUpAxis: 1, indexForwardAxis: 2 });
    const wheel = {
      radius: BUS.wheelR, directionLocal: new CANNON.Vec3(0, -1, 0), axleLocal: new CANNON.Vec3(1, 0, 0),
      suspensionStiffness: 26, suspensionRestLength: 0.45, maxSuspensionTravel: 0.3, maxSuspensionForce: 1e6,
      dampingCompression: 2.6, dampingRelaxation: 3.4, frictionSlip: 1.7, rollInfluence: 0.18,
      useCustomSlidingRotationalSpeed: true, customSlidingRotationalSpeed: -30,
    };
    for (const [x, z] of [[-BUS.track, BUS.axleF], [BUS.track, BUS.axleF], [-BUS.track, BUS.axleR], [BUS.track, BUS.axleR]]) {
      v.addWheel({ ...wheel, chassisConnectionPointLocal: new CANNON.Vec3(x, 0, z) });
    }
    v.addToWorld(this.phys);
    this.vehicle = v;
    this.setGrip(this.grip);
  }

  setGrip(k) { this.grip = k; for (const w of this.vehicle.wheelInfos) w.frictionSlip = 1.7 * k; }

  onCollide(fn) { this.listeners.push(fn); this.body.addEventListener('collide', fn); }

  // swap to another bus from VEHICLES where this one is parked
  setVehicle(key) {
    if (BUS.key === key) return;
    const p = this.body.position, f = this.forward();
    const x = p.x, z = p.z, yaw = Math.atan2(-f.x, -f.z);
    Object.assign(BUS, VEHICLES[key]);
    this.build();
    this.place(x, z, yaw);
  }

  place(x, z, yaw) {
    const b = this.body;
    b.position.set(x, BUS.rideY + 0.15, z);
    b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    b.velocity.setZero(); b.angularVelocity.setZero();
    this.speed = 0; this.rpm = IDLE; this.gear = this.auto ? 1 : 0;
  }

  forward(out = new CANNON.Vec3()) { return this.body.quaternion.vmult(new CANNON.Vec3(0, 0, -1), out); }

  shift(d) {
    if (this.auto) return;
    const g = clamp(this.gear + d, -1, 6);
    if (g === this.gear) return;
    if (g === -1 && this.speed > 1) return;   // the gearbox refuses reverse while rolling forwards
    this.gear = g; this.shiftT = g > 0 ? 0.3 : 0; this.events.push('shift');
  }

  setAuto(on) { this.auto = on; if (on && this.gear === 0) this.gear = 1; }

  update(dt, input) {
    const b = this.body, v = this.vehicle;
    const fwd = this.forward();
    const speed = (this.speed = b.velocity.dot(fwd));
    const still = Math.abs(speed) < 0.5;

    // a fresh press while stopped is what flips between drive and reverse in automatic
    if (input.throttle > 0.05 && !this.lastGasKey) this.pressStopped.gas = still;
    if (input.brake > 0.05 && !this.lastBrakeKey) this.pressStopped.brake = still;
    this.lastGasKey = input.throttle > 0.05; this.lastBrakeKey = input.brake > 0.05;

    let gas = input.throttle, brk = input.brake;
    // holding W in reverse brakes to a stop, then drives off forwards
    this.gasStillT = this.gear === -1 && still && gas > 0.05 ? (this.gasStillT || 0) + dt : 0;
    if (this.auto) {
      if (this.gear >= 1 && still && brk > 0.05 && this.pressStopped.brake && !gas) { this.gear = -1; this.events.push('shift'); this.pressStopped.brake = false; }
      else if (this.gear === -1 && still && gas > 0.05 && (this.pressStopped.gas || this.gasStillT > 0.4)) { this.gear = 1; this.events.push('shift'); this.pressStopped.gas = false; }
      if (this.gear === -1) [gas, brk] = [brk, gas];
    }
    if (this.doorsOpen) gas = 0;   // door brake, as on a real bus

    // engine and gearbox
    const ratio = this.gear === -1 ? REVERSE : GEARS[Math.max(0, this.gear)];
    const wheelRpm = (Math.abs(speed) / BUS.wheelR) * (60 / (2 * Math.PI)) * ratio * FINAL;
    let target;
    if (this.gear === 0) target = IDLE + gas * (REDLINE - 200 - IDLE);
    else target = Math.max(wheelRpm, IDLE + (wheelRpm < 1300 ? gas * 750 : 0));   // clutch slips when pulling away
    this.rpm += (Math.min(target, REDLINE) - this.rpm) * Math.min(1, dt * 10);
    if (this.shiftT > 0) this.shiftT -= dt;
    if (this.auto && this.gear >= 1 && this.shiftT <= 0) {
      const up = gas > 0.85 ? 2450 : 2150;
      if (this.rpm > up && this.gear < 6) { this.gear++; this.shiftT = 0.35; this.events.push('shift'); }
      else if (this.rpm < 1000 && this.gear > 1) { this.gear--; this.shiftT = 0.2; this.events.push('shift'); }
    }
    let force = 0;
    if (this.gear !== 0 && this.shiftT <= 0) force = (gas * torque(this.rpm) * this.torqueMul * ratio * FINAL * EFF) / BUS.wheelR;
    if (this.gear === -1) force = speed < -4.2 ? 0 : -force;
    this.gas = gas; this.brake = brk;
    v.applyEngineForce(0, 0); v.applyEngineForce(0, 1);
    v.applyEngineForce(force / 2, 2); v.applyEngineForce(force / 2, 3);

    // brakes: air brakes, rolling resistance, engine braking and a hold when parked
    let n = brk * BRAKE_N * this.brakeMul + ROLL_N;
    if (gas < 0.05 && this.gear !== 0) n += 1500 * Math.min(1, this.rpm / 1500);
    if (gas < 0.05 && Math.abs(speed) < 0.4) n += 30000;
    for (let i = 0; i < 4; i++) v.setBrake((n / 4) * dt + (input.handbrake && i > 1 ? (HAND_N / 2) * dt : 0), i);
    if (brk > 0.3) this.brakeHeld += dt;
    else { if (this.brakeHeld > 0.6 && Math.abs(speed) < 3) this.events.push('hiss'); this.brakeHeld = 0; }

    // steering gets lighter on lock as speed rises
    const kmh = Math.abs(speed) * 3.6;
    const maxSteer = 0.62 / (1 + Math.pow(kmh / 38, 1.6));
    if (input.steerAbs) this.steer = input.steer;
    else {
      const rate = input.steer === 0 ? 2.6 : Math.sign(input.steer) !== Math.sign(this.steer) ? 3.2 : 1.6;
      this.steer += clamp(input.steer - this.steer, -rate * dt, rate * dt);
    }
    v.setSteeringValue(-this.steer * maxSteer, 0); v.setSteeringValue(-this.steer * maxSteer, 1);

    // air drag
    const vel = b.velocity, sp = vel.length();
    if (sp > 0.1) b.applyForce(new CANNON.Vec3(-vel.x * sp * DRAG, 0, -vel.z * sp * DRAG));
  }

  wheelState(i) {
    const w = this.vehicle.wheelInfos[i];
    return { y: -w.suspensionLength, steer: w.steering, bump: w.raycastResult.body && w.raycastResult.body.isBump ? w.raycastResult.body : null };
  }
}
