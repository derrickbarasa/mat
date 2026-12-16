// Heads-up display: dashboard, money and passengers, next stage, speed limit, GPS minimap and messages.
import { ksh } from './util.js';

const $ = id => document.getElementById(id);

export class Hud {
  constructor(world) {
    this.world = world;
    this.el = {};
    for (const id of ['hud', 'cash', 'pax', 'comfort', 'nextName', 'nextDist', 'nextInfo', 'kmh', 'gear', 'gearMode', 'rpm', 'indL', 'indR', 'lpDoor', 'lpPark', 'lpLights', 'limit', 'limitNum', 'hint', 'toasts', 'camLabel', 'map', 'clock', 'cond', 'loop', 'target', 'fuel']) this.el[id] = $(id);
    this.ctx = this.el.map.getContext('2d');
    this.mapT = 0; this.last = {};
  }

  set(id, v) { if (this.last[id] !== v) { this.last[id] = v; this.el[id].textContent = v; } }
  toggle(id, cls, on) { this.el[id].classList.toggle(cls, !!on); }

  say(text, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind; d.textContent = text;
    this.el.toasts.prepend(d);
    while (this.el.toasts.children.length > 4) this.el.toasts.lastChild.remove();
    setTimeout(() => d.classList.add('out'), 3200);
    setTimeout(() => d.remove(), 3800);
  }

  camera(name) {
    const el = this.el.camLabel;
    el.textContent = name; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  update(dt, s) {
    this.set('cash', ksh(s.cash));
    this.set('pax', `${s.pax}/${s.capacity}`);
    this.el.comfort.style.width = Math.round(s.comfort) + '%';
    this.el.comfort.style.background = s.comfort > 75 ? '#3dff7a' : s.comfort > 50 ? '#ffd23f' : '#ff4d4d';
    const sh = s.shift;
    this.set('clock', `${sh.clock} / ${sh.due}`);
    this.toggle('clock', 'late', sh.late);
    this.set('cond', s.cond);
    this.set('loop', `${sh.loop}/${sh.loops}`);
    this.el.target.style.width = Math.min(100, (sh.fares / sh.target) * 100) + '%';
    this.el.target.style.background = sh.fares >= sh.target ? '#3dff7a' : '#22e1ff';
    this.set('fuel', ksh(sh.fuel));
    this.set('nextName', s.next.name);
    this.set('nextDist', s.next.dist < 15 ? 'here' : Math.round(s.next.dist / 10) * 10 + ' m');
    this.set('nextInfo', `${s.next.off} off · ${s.next.waiting} waiting${s.next.rival ? ' · rival loading' : ''}`);
    this.set('kmh', String(Math.round(Math.abs(s.kmh))));
    this.set('gear', s.gear === -1 ? 'R' : s.gear === 0 ? 'N' : (s.auto ? 'D' : '') + s.gear);
    this.set('gearMode', s.auto ? 'AUTO' : 'MANUAL');
    this.el.rpm.style.width = Math.min(100, (s.rpm / 2700) * 100) + '%';
    this.toggle('rpm', 'red', s.rpm > 2400);
    this.toggle('indL', 'on', s.blinkOn && s.indL);
    this.toggle('indR', 'on', s.blinkOn && s.indR);
    this.toggle('lpDoor', 'on', s.door > 0.02);
    this.toggle('lpPark', 'on', s.handbrake);
    this.toggle('lpLights', 'on', s.lights);
    this.set('limitNum', String(s.limit));
    this.toggle('limit', 'over', s.over);
    this.set('hint', s.hint || '');
    this.toggle('hint', 'show', !!s.hint);
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 1 / 30; this.drawMap(s); }
  }

  drawMap(s) {
    const g = this.ctx, W = this.el.map.width, c = W / 2, k = 0.42, loop = this.world.loop;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(); g.arc(c, c, c - 2, 0, 7); g.clip();
    g.fillStyle = 'rgba(16,22,18,0.82)'; g.fillRect(0, 0, W, W);
    g.translate(c, c + 28); g.rotate(s.yaw); g.scale(k, k); g.translate(-s.x, -s.z);   // heading-up, like a GPS
    g.lineCap = g.lineJoin = 'round';
    const line = (p) => {
      g.beginPath();
      for (let i = 0; i < p.n; i += 3) { const q = p.p[i]; i ? g.lineTo(q.x, q.z) : g.moveTo(q.x, q.z); }
      const e = p.p[p.n - 1]; g.lineTo(e.x, e.z);
      if (p.closed) g.closePath();
      g.stroke();
    };
    g.strokeStyle = '#5b6470'; g.lineWidth = 9 / k * 0.45;
    for (const r of this.world.roads) line(r.path);   // every road, then your route bright over them
    g.strokeStyle = '#c9ced6'; g.lineWidth = 14 / k * 0.5;
    line(loop);
    for (const j of this.world.junctions) {
      g.fillStyle = { R: '#ff3b3b', Y: '#ffc21a', G: '#3dff7a' }[j.state('main')];
      g.beginPath(); g.arc(j.x, j.z, 5 / k, 0, 7); g.fill();
    }
    for (const st of this.world.stages) {
      const next = st.i === s.next.i;
      g.fillStyle = next ? '#3dff7a' : '#22d3ee';
      g.beginPath(); g.arc(st.x, st.z, (next ? 8 : 5) / k, 0, 7); g.fill();
      if (next) { g.strokeStyle = '#3dff7a'; g.lineWidth = 2 / k; g.beginPath(); g.arc(st.x, st.z, 14 / k, 0, 7); g.stroke(); }
    }
    for (const r of s.rivals) {   // rival matatus in their colours
      g.fillStyle = r.rival.band; g.strokeStyle = '#000'; g.lineWidth = 1.5 / k;
      g.beginPath(); g.arc(r.x, r.z, 6 / k, 0, 7); g.fill(); g.stroke();
    }
    g.restore();
    // the bus, always pointing up
    g.save(); g.translate(c, c + 28);
    g.fillStyle = '#ffe600'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3; g.beginPath(); g.arc(c, c, c - 2, 0, 7); g.stroke();
  }
}
