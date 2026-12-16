// The shift: a timetable of loops to finish by a set time, the owner's daily target, and fuel.
// Fares, fines and crash costs hit the wallet as they happen; fuel and the target are settled at the end.

// game clock times are minutes after midnight
export const SHIFTS = {
  afternoon: { name: 'Afternoon', start: 14 * 60, due: 18 * 60 },
  evening: { name: 'Evening', start: 16 * 60 + 30, due: 20 * 60 + 30 },   // through rush hour and into the dark
};
export const SHIFT = {
  minPerSec: 0.14,                // game minutes per real second: 4 game hours ≈ 29 real minutes
  bonus: 500, fuelPrice: 180,   // the owner's target comes with the bus, and the number of loops with the route
};

export const clockText = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

export class Shift {
  constructor(loop, day = 1, kind = 'afternoon') { this.loop = loop; this.loops = 2; this.target = 0; this.wage = 0; this.kind = SHIFTS[kind] ? kind : 'afternoon'; this.reset(day); }

  get start() { return SHIFTS[this.kind].start; }
  get due() { return SHIFTS[this.kind].due; }

  reset(day) {
    Object.assign(this, { day, clock: this.start, prog: 0, lastU: null, loopsDone: 0, finishedAt: 0, fares: 0, fines: 0, damage: 0, litres: 0 });
  }

  get late() { return this.clock > this.due; }
  get lastLoop() { return this.loopsDone >= this.loops; }   // all loops driven; sign off at Kencom
  get fuelCost() { return Math.round(this.litres * SHIFT.fuelPrice / 10) * 10; }

  // u: where the bus is along the loop. Returns true when a loop has just been completed.
  update(dt, u, gas, rpm, fuelMul = 1) {
    this.clock += dt * SHIFT.minPerSec;
    this.litres += dt * fuelMul * (0.0006 + 0.009 * gas * Math.min(1, rpm / 2700));   // idle, plus load
    if (this.lastU !== null) {
      const d = this.loop.diff(u, this.lastU);
      if (Math.abs(d) < 20) this.prog += d;   // ignore the jump when the bus is put back on the road
    }
    this.lastU = u;
    if (this.loopsDone < this.loops && this.prog >= (this.loopsDone + 1) * this.loop.len - 8) { this.loopsDone++; return true; }
    return false;
  }

  settle() {
    const onTime = this.finishedAt <= this.due;
    const lines = [
      ['Fares', this.fares],
      ['Kanjo fines', -this.fines],
      ['Crash damage', -this.damage],
      [`Fuel (${this.litres.toFixed(1)} L)`, -this.fuelCost],
      ["Owner's target", -this.target],
    ];
    if (this.wage) lines.push(["Makanga's wage", -this.wage]);
    if (onTime) lines.push(['On-time bonus', SHIFT.bonus]);
    return { onTime, lines, target: this.target, takeHome: lines.reduce((a, l) => a + l[1], 0), owed: this.fuelCost + this.target + this.wage - (onTime ? SHIFT.bonus : 0) };
  }
}
