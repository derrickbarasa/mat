// Upgrades bought with take-home pay. Each level lists every effect, so level 0 holds the stock values.
export const UPGRADES = {
  engine: {
    name: 'Engine',
    levels: [
      { label: 'Stock diesel', torque: 1, fuel: 1 },
      { label: 'Turbo tune: 15% more power, 8% more fuel', price: 6000, torque: 1.15, fuel: 1.08 },
      { label: 'Big turbo: 30% more power, 16% more fuel', price: 14000, torque: 1.3, fuel: 1.16 },
    ],
  },
  brakes: {
    name: 'Brakes',
    levels: [
      { label: 'Stock drums', brake: 1, calm: 0 },
      { label: 'Discs: stop shorter, passengers jolt less', price: 5000, brake: 1.2, calm: 0.8 },
      { label: 'Discs with ABS: shortest, smoothest stops', price: 11000, brake: 1.4, calm: 1.6 },
    ],
  },
  bus: {
    name: 'Bus',
    levels: [
      { label: '33-seater nganya', vehicle: 'matatu' },
      { label: "51-seater coach: 18 more seats, but heavier, thirstier and the owner's target is KSh 6,500", price: 45000, vehicle: 'coach' },
    ],
  },
  crew: {
    name: 'Makanga',
    levels: [
      { label: 'No makanga: you drive and collect', makanga: false, wage: 0 },
      { label: 'Hire a makanga: faster boarding, calls your stops, shouts people over while you wait and outshouts rivals. Wage KSh 600 a shift', price: 2500, makanga: true, wage: 600 },
    ],
  },
  sound: {
    name: 'Sound system',
    levels: [
      { label: 'Factory radio', tip: 0 },
      { label: 'Woofers and screens: happy riders tip 5%', price: 7000, tip: 0.05 },
      { label: 'Full nganya rig: happy riders tip 10%', price: 15000, tip: 0.1 },
    ],
  },
};

export const stockGarage = () => Object.fromEntries(Object.keys(UPGRADES).map(k => [k, 0]));

// merged effects of the levels owned
export function effects(owned) {
  const out = {};
  for (const [k, u] of Object.entries(UPGRADES)) {
    const { label, price, ...fx } = u.levels[Math.min(owned[k] || 0, u.levels.length - 1)];
    Object.assign(out, fx);
  }
  return out;
}
