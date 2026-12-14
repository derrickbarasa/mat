// Keyboard and touch input. Held controls are read through `state`; one-off actions
// (doors, camera, gears...) queue up and are collected each frame with `take()`.
import { clamp } from './util.js';

const ACTIONS = {
  KeyF: 'doors', KeyC: 'cam', Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', KeyE: 'gearUp', KeyQ: 'gearDown',
  KeyT: 'gearMode', KeyZ: 'indL', KeyX: 'indR', KeyV: 'hazard', KeyL: 'lights', KeyR: 'reset', KeyP: 'pause',
  Escape: 'pause', KeyM: 'mute', KeyK: 'tune', Enter: 'start',
};
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Controls {
  constructor() {
    this.keys = new Set(); this.queue = [];
    this.touch = { gas: 0, brake: 0, steer: 0, wheel: false, hand: false, horn: false };
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (BLOCK.has(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat && ACTIONS[e.code]) this.queue.push(ACTIONS[e.code]);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.bindTouch();
  }

  get state() {
    const k = this.keys, t = this.touch;
    const kSteer = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    return {
      throttle: Math.max(k.has('KeyW') || k.has('ArrowUp') ? 1 : 0, t.gas),
      brake: Math.max(k.has('KeyS') || k.has('ArrowDown') ? 1 : 0, t.brake),
      steer: t.wheel ? t.steer : kSteer,
      steerAbs: t.wheel,
      handbrake: k.has('Space') || t.hand,
      horn: k.has('KeyH') || t.horn,
    };
  }

  take() { const q = this.queue; this.queue = []; return q; }
  push(a) { this.queue.push(a); }

  bindTouch() {
    const wheel = document.getElementById('wheel');
    if (!wheel) return;
    let id = null, start = 0, base = 0;
    const angle = (e) => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
    const show = () => { wheel.firstElementChild.style.transform = `rotate(${this.touch.steer * 135}deg)`; };
    wheel.addEventListener('pointerdown', (e) => { id = e.pointerId; wheel.setPointerCapture(id); start = angle(e); base = this.touch.steer; this.touch.wheel = true; });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      let d = angle(e) - start; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.touch.steer = clamp(base + d / 2.36, -1, 1); show();
    });
    const release = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      const back = () => {   // the wheel spins back to centre
        if (id !== null) return;
        this.touch.steer *= 0.7; show();
        if (Math.abs(this.touch.steer) > 0.02) requestAnimationFrame(back); else { this.touch.steer = 0; this.touch.wheel = false; show(); }
      };
      back();
    };
    wheel.addEventListener('pointerup', release); wheel.addEventListener('pointercancel', release);

    const hold = (el, key) => {
      const on = (e) => { e.preventDefault(); this.touch[key] = key === 'gas' || key === 'brake' ? 1 : true; el.classList.add('on'); };
      const off = () => { this.touch[key] = key === 'gas' || key === 'brake' ? 0 : false; el.classList.remove('on'); };
      el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
    };
    hold(document.getElementById('tGas'), 'gas');
    hold(document.getElementById('tBrake'), 'brake');
    document.querySelectorAll('#touch [data-hold]').forEach(el => hold(el, el.dataset.hold));
    document.querySelectorAll('#touch [data-act]').forEach(el => el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.queue.push(el.dataset.act); }));
  }
}
