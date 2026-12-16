// Time of day and weather. The sky, sun, fog and exposure follow the shift clock (Nairobi: sunrise
// about 06:30, sunset about 18:45), and rain comes and goes on some days with streaks round the camera.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';

const C = h => new THREE.Color(h);
const DAY = { zen: C('#3f86d0'), hor: C('#d3e2ea'), sun: C('#fff1d6'), sunI: 2.7, hemi: 1.15, exp: 1.05 };
const DUSK = { zen: C('#34467e'), hor: C('#f0915a'), sun: C('#ffb27a'), sunI: 1.3, hemi: 0.7, exp: 1.0 };
const NIGHT = { zen: C('#04070f'), hor: C('#1c2536'), sun: C('#8ea6ff'), sunI: 0.22, hemi: 0.3, exp: 1.1 };   // a moon and the city's glow
const WET = { zen: C('#56616c'), hor: C('#8a939b'), sun: C('#c9d2da') };
const DROPS = 2600, BOX = 34;

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// 1 in daylight, 0 at night
export const daylight = m => smooth(6 * 60, 7 * 60, m) * (1 - smooth(18 * 60 + 25, 19 * 60 + 15, m));
const duskGlow = m => Math.max(0, 1 - Math.abs(m - (18 * 60 + 45)) / 40);

// Whether and when it rains on a given day: the same for everyone who plays that day number
export function rainPlan(day, start, due) {
  let s = (day * 7919 + 13) % 2147483647;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  r();
  if (day < 2 || r() > 0.4) return null;   // a dry first day, then rain about two days in five
  const from = lerp(start - 30, due - 60, r());
  return { from, to: from + lerp(45, 110, r()), heavy: 0.55 + 0.45 * r() };
}
export function rainAt(plan, m) {
  if (!plan) return 0;
  return plan.heavy * smooth(plan.from, plan.from + 8, m) * (1 - smooth(plan.to - 8, plan.to, m));
}

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    scene.fog = new THREE.Fog('#d3e2ea', 260, 1150);
    scene.background = null;

    const geo = new THREE.SphereGeometry(1800, 32, 16), n = geo.attributes.position.count;
    this.skyT = Float32Array.from({ length: n }, (_, i) => Math.pow(Math.max(0, geo.attributes.position.getY(i) / 1800), 0.55));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    this.sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight('#dceeff', '#6b5a3a', 1.15);
    scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight('#fff1d6', 2.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 450 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    this.sunDir = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();

    // rain: short streaks in a box that follows the camera
    const pos = new Float32Array(DROPS * 6);
    this.drops = Array.from({ length: DROPS }, () => [(Math.random() * 2 - 1) * BOX, Math.random() * 26 - 4, (Math.random() * 2 - 1) * BOX]);   // x, z in the world; y above the camera
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b9c6d2', transparent: true, opacity: 0, depthWrite: false }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);

    this.night = 0; this.wet = 0; this.skyT0 = -1;
    this.zen = new THREE.Color(); this.hor = new THREE.Color(); this.tmp = new THREE.Color();
  }

  // m: game clock in minutes; wet: rain strength 0..1; bus: { x, z, fx, fz, front, rear } so no rain falls inside it
  update(dt, m, wet, cam, focus, bus) {
    const day = daylight(m), dusk = duskGlow(m);
    this.night = 1 - day; this.wet = wet;
    const zen = this.zen.copy(NIGHT.zen).lerp(DAY.zen, day).lerp(DUSK.zen, dusk * 0.6).lerp(WET.zen, wet * (0.3 + 0.6 * day));
    const hor = this.hor.copy(NIGHT.hor).lerp(DAY.hor, day).lerp(DUSK.hor, dusk * 0.7).lerp(WET.hor, wet * (0.3 + 0.6 * day));

    // repaint the sky a few times a second, or straight away when the light jumps
    this.skyTimer = (this.skyTimer || 0) - dt;
    if (this.skyTimer <= 0 || Math.abs(m - this.skyT0) > 20) {
      this.skyTimer = 0.25; this.skyT0 = m;
      const col = this.sky.geometry.attributes.color;
      for (let i = 0; i < this.skyT.length; i++) { this.tmp.copy(hor).lerp(zen, this.skyT[i]); col.setXYZ(i, this.tmp.r, this.tmp.g, this.tmp.b); }
      col.needsUpdate = true;
    }
    this.scene.fog.color.copy(hor);
    this.scene.fog.near = lerp(260, 70, wet) * lerp(1, 0.6, this.night);
    this.scene.fog.far = lerp(1150, 420, wet) * lerp(1, 0.75, this.night);

    const sunI = lerp(NIGHT.sunI, DAY.sunI, day) * (1 - dusk * 0.4) * (1 - wet * 0.65);
    this.sun.intensity = sunI;
    this.sun.color.copy(NIGHT.sun).lerp(DAY.sun, day).lerp(DUSK.sun, dusk).lerp(WET.sun, wet * 0.6);
    this.sun.castShadow = sunI > 0.6;
    this.hemi.intensity = lerp(NIGHT.hemi, DAY.hemi, day) * (1 - dusk * 0.3) * (1 - wet * 0.25);
    this.hemi.color.copy(hor).lerp(C('#dceeff'), 0.5);
    this.renderer.toneMappingExposure = lerp(NIGHT.exp, DAY.exp, day);

    // the sun sinks towards the west in the evening
    const low = smooth(16 * 60, 19 * 60, m);
    this.sunDir.set(-0.45 - 0.4 * low, 0.8 - 0.55 * low, 0.35).normalize();
    this.sky.position.copy(cam);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 220);
    this.sun.target.position.copy(focus);

    // rain streaks fall and slant a little, wrapping round the camera
    this.rain.visible = wet > 0.02;
    if (this.rain.visible) {
      this.rain.material.opacity = 0.25 + 0.35 * wet;
      const p = this.rain.geometry.attributes.position.array, n = Math.floor(DROPS * clamp(wet * 1.2, 0, 1)), fall = 24 * dt;
      for (let i = 0; i < DROPS; i++) {
        const d = this.drops[i];
        d[1] -= fall;
        if (d[1] < -4) d[1] += 26;
        // drops stay put in the world and wrap round the box as the camera moves
        if (d[0] - cam.x > BOX) d[0] -= 2 * BOX; else if (cam.x - d[0] > BOX) d[0] += 2 * BOX;
        if (d[2] - cam.z > BOX) d[2] -= 2 * BOX; else if (cam.z - d[2] > BOX) d[2] += 2 * BOX;
        const o = i * 6, x = d[0], y = cam.y + d[1], z = d[2];
        const bx = x - bus.x, bz = z - bus.z, along = -(bx * bus.fx + bz * bus.fz), side = Math.abs(bx * bus.fz - bz * bus.fx);
        if (i >= n || (along > -bus.front - 0.2 && along < bus.rear + 0.2 && side < 1.4 && y < 3.6)) { p.fill(0, o, o + 6); continue; }
        p[o] = x; p[o + 1] = y; p[o + 2] = z;
        p[o + 3] = x + 0.08; p[o + 4] = y - 0.9; p[o + 5] = z + 0.05;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
  }
}
