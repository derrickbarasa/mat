// Small helpers shared by every module.
import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (k, dt) => 1 - Math.exp(-k * dt);   // frame-rate independent smoothing factor
export const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
export const ksh = n => 'KSh ' + Math.round(n).toLocaleString('en-KE');

// Seeded random so the city is the same on every visit
let seed = 20251;
export function reseed(s) { seed = s; }
export function rand(a = 0, b = 1) {
  seed = (seed * 16807) % 2147483647;
  return a + (b - a) * ((seed - 1) / 2147483646);
}
export const pick = arr => arr[Math.floor(rand() * arr.length)];

export function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function noise(ctx, w, h, amount, alpha = 0.08) {
  for (let i = 0; i < amount; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * Math.random()})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}
