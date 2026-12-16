// The bus you see: a procedural nganya (33 seats, or a 51-seat coach stretched behind the front axle) with rotating wheels, a sliding passenger door,
// working lights, a cab with a steering wheel and seated passengers, plus runtime livery (PNG)
// and .glb model loading. Built in road coordinates (y up from the road, front at -Z, right at +X).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUS } from './busPhysics.js';
import { canvasTex, rand, pick } from './util.js';

const HL = BUS.front, HW = 1.22, T = 0.06;         // front overhang from the body origin, half width, wall thickness
let RL = BUS.rear;                                  // rear end, set from the bus being built
const Y0 = 0.45, BELT = 1.55, WTOP = 2.55, ROOF = 2.95, ARCH = 1.15;
const DOOR0 = -4.58, DOOR1 = -3.62;                 // passenger door on the left, ahead of the front wheels
export const EYE = new THREE.Vector3(0.62, 1.9, -3.45);   // driver's eye, right-hand drive

// ---------- liveries ----------
function graffitiText(g, text, x, y, size, fill, stroke, glow) {
  g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.shadowColor = glow; g.shadowBlur = 18;
  g.strokeStyle = stroke; g.lineWidth = size / 7; g.strokeText(text, x, y);
  g.shadowBlur = 0; g.fillStyle = fill; g.fillText(text, x, y);
}

export const LIVERIES = {
  nganya: {
    name: 'Nganya neon', paint: '#1a1030',
    draw(g, w, h) {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#4b0f6b'); gr.addColorStop(0.55, '#14081f'); gr.addColorStop(1, '#06243a');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        g.fillStyle = pick(['#ff2bd6', '#22e1ff', '#ffe600', '#39ff14', '#ff6a00']) + '55';
        g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 22, 0, 7); g.fill();
      }
      g.lineCap = 'round';
      for (const [c, y] of [['#ff2bd6', 200], ['#22e1ff', 230], ['#ffe600', 258]]) {
        g.strokeStyle = c; g.lineWidth = 9; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y - 60, w * 0.6, y + 40, w, y - 30); g.stroke();
      }
      graffitiText(g, 'NAIROBI NIGHTS', w / 2, 205, 84, '#ffe600', '#120018', '#ff2bd6');
      graffitiText(g, 'ROUTE 45 · GITHURAI · KENCOM', w / 2, 22, 28, '#ffffff', '#120018', '#22e1ff');
    },
  },
  sacco: {
    name: 'Sacco classic', paint: '#f4f1ea',
    draw(g, w, h) {
      g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#7a1424'; g.fillRect(0, 222, w, h - 222);
      g.fillStyle = '#f5c400'; g.fillRect(0, 152, w, 22);   // the yellow line every matatu carries
      g.fillStyle = '#7a1424'; g.font = '900 52px "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TUKO PAMOJA SACCO', w / 2, 198);
      g.fillStyle = '#ffffff'; g.font = 'bold 26px Arial, sans-serif'; g.fillText(`FLEET 045 · ${BUS.capacity} SEATER`, w / 2, 247);
      g.fillStyle = '#7a1424'; g.fillText('KENCOM ⇄ GITHURAI', w / 2, 22);
    },
  },
  flag: {
    name: 'Harambee', paint: '#141414',
    draw(g, w, h) {
      const bands = [['#141414', 0, 120], ['#ffffff', 120, 10], ['#b0122b', 130, 70], ['#ffffff', 200, 10], ['#14713a', 210, 62]];
      for (const [c, y, hh] of bands) { g.fillStyle = c; g.fillRect(0, y, w, hh); }
      graffitiText(g, 'HARAMBEE', w * 0.62, 168, 70, '#ffffff', '#141414', '#000000');
      g.fillStyle = '#ffffff'; g.font = 'bold 26px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('ROUTE 45', w / 2, 22);
    },
  },
};

function plateTex(text, bg) {
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#111'; g.font = 'bold 42px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  });
}

// Livery UVs are projected onto the side of the bus so the image reads correctly on both sides
function projectUV(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    uv.setXY(i, n.getX(i) > 0.5 ? (RL - z) / (HL + RL) : (z + HL) / (HL + RL), (p.getY(i) - Y0) / (ROOF - Y0));
  }
}

function box(x0, x1, y0, y1, z0, z1, mat, livery = false) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  if (livery) projectUV(g);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// One mesh per seated person, coloured with vertex colours to keep draw calls down
export function partGeo(geo, color, x, y, z) {
  geo.translate(x, y, z);
  const c = new THREE.Color(color), n = geo.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
export const SKIN = ['#5a3a22', '#6b4429', '#7d5232', '#3f2817', '#8a5a3a'];
export const SHIRTS = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#ef6c00', '#00838f', '#eeeeee', '#263238', '#ad1457'];
export function seatedGeo(shirt, skin, pants) {
  return mergeGeometries([
    partGeo(new THREE.BoxGeometry(0.4, 0.58, 0.24), shirt, 0, 1.38, 0.06),
    partGeo(new THREE.SphereGeometry(0.13, 10, 8), skin, 0, 1.82, 0.04),
    partGeo(new THREE.BoxGeometry(0.36, 0.15, 0.46), pants, 0, 1.12, -0.16),
    partGeo(new THREE.BoxGeometry(0.3, 0.46, 0.14), pants, 0, 0.85, -0.36),
    partGeo(new THREE.BoxGeometry(0.5, 0.12, 0.14), shirt, 0, 1.3, -0.12),
  ]);
}

// Merge a group's static child meshes into one mesh per material (multi-material boxes are split
// by face group first). Cuts the bus from ~130 draw calls to about 20.
function mergeByMaterial(group, keep) {
  const byMat = new Map();
  for (const o of [...group.children]) {
    if (!o.isMesh || o.isInstancedMesh || o.children.length || keep.has(o)) continue;
    o.updateMatrix();
    const mats = [].concat(o.material);
    const groups = Array.isArray(o.material) ? o.geometry.groups : [{ start: 0, count: o.geometry.index.count, materialIndex: 0 }];
    for (const g of groups) {
      const geo = o.geometry.clone();
      geo.setIndex(Array.from(o.geometry.index.array.slice(g.start, g.start + g.count)));
      geo.clearGroups(); geo.applyMatrix4(o.matrix);
      const m = mats[g.materialIndex];
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m).push(geo);
    }
    group.remove(o);
  }
  for (const [m, geos] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), m);
    mesh.castShadow = !m.transparent && !m.isMeshBasicMaterial;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export class BusVisuals {
  constructor(scene, renderer) {
    this.scene = scene;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.door = 0; this.blink = 0; this.glb = null; this.hasMakanga = false; this.wave = 0;

    const M = this.mats = {
      livery: new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 }),
      paint: new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 }),
      inner: new THREE.MeshStandardMaterial({ color: '#cfcac0', roughness: 0.9 }),
      ceiling: new THREE.MeshStandardMaterial({ color: '#e8e4dc', roughness: 0.9 }),
      floor: new THREE.MeshStandardMaterial({ color: '#3b3b3b', roughness: 1 }),
      glass: new THREE.MeshStandardMaterial({ color: '#12202c', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.6, depthWrite: false }),
      screen: new THREE.MeshStandardMaterial({ color: '#9fc4d8', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.5, depthWrite: false }),
      black: new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.7 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#d8d8d8', roughness: 0.2, metalness: 0.9 }),
      tyre: new THREE.MeshStandardMaterial({ color: '#1b1b1b', roughness: 0.95 }),
      rim: new THREE.MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.3, metalness: 0.8 }),
      seat: new THREE.MeshStandardMaterial({ color: '#7b1f2e', roughness: 0.8 }),
      head: new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff3c4', emissiveIntensity: 0.2 }),
      tail: new THREE.MeshStandardMaterial({ color: '#7a0b0b', emissive: '#ff1a1a', emissiveIntensity: 0.25 }),
      reverse: new THREE.MeshStandardMaterial({ color: '#dddddd', emissive: '#ffffff', emissiveIntensity: 0 }),
      indL: new THREE.MeshStandardMaterial({ color: '#7a4a00', emissive: '#ffa000', emissiveIntensity: 0 }),
      indR: new THREE.MeshStandardMaterial({ color: '#7a4a00', emissive: '#ffa000', emissiveIntensity: 0 }),
      neon: new THREE.MeshBasicMaterial({ color: '#ff2bd6' }),
      neon2: new THREE.MeshBasicMaterial({ color: '#22e1ff' }),
      people: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    };
    this.setLivery('nganya');
    this.build();
  }

  // (re)build the bus for whatever BUS currently holds, keeping materials, livery and any loaded model
  build() {
    RL = BUS.rear;
    if (this.root) {
      if (this.glbWrap) this.shell.remove(this.glbWrap);   // before disposing, so a loaded model survives
      this.scene.remove(this.root);
      this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
    this.root = new THREE.Group();
    this.shell = new THREE.Group();
    this.shell.position.y = -BUS.rideY;
    this.root.add(this.shell);
    this.scene.add(this.root);
    this.exterior = new THREE.Group(); this.interior = new THREE.Group();
    this.shell.add(this.exterior, this.interior);
    if (this.liveryKey && this.liveryKey !== 'custom') this.setLivery(this.liveryKey);   // the seat count is painted on
    this.buildBody();
    this.buildInterior();
    this.buildWheels();
    this.buildLights();
    const keep = new Set([...this.riders, this.driver, this.makanga]);
    mergeByMaterial(this.exterior, keep);
    mergeByMaterial(this.interior, keep);
    if (this.glbWrap) this.showGLB();
  }

  buildBody() {
    const E = this.exterior, M = this.mats, add = (m) => { E.add(m); return m; };
    const LV = [M.livery, M.livery, M.livery, M.livery, M.livery, M.livery];
    const left = [M.inner, ...LV.slice(1)], right = [M.livery, M.inner, ...LV.slice(2)];
    const xl = [-HW, -HW + T], xr = [HW - T, HW];
    const archF = [-3.62, -2.18], archR = [BUS.axleR - 0.7, BUS.axleR + 0.7];
    // left wall
    for (const [z0, z1] of [[archF[1], archR[0]], [archR[1], RL]]) add(box(...xl, Y0, ARCH, z0, z1, left, true));
    add(box(...xl, ARCH, BELT, DOOR1, RL, left, true));
    add(box(...xl, WTOP, ROOF, DOOR1, RL, left, true));
    add(box(...xl, Y0, ROOF, -HL, DOOR0, left, true));
    add(box(...xl, 2.75, ROOF, DOOR0, DOOR1, left, true));
    // right wall
    for (const [z0, z1] of [[-HL, archF[0]], [archF[1], archR[0]], [archR[1], RL]]) add(box(...xr, Y0, ARCH, z0, z1, right, true));
    add(box(...xr, ARCH, BELT, -HL, RL, right, true));
    add(box(...xr, WTOP, ROOF, -HL, RL, right, true));
    // window pillars and glass
    for (let z = -3.5; z < RL; z += 1.15) {
      const zz = RL - z < 0.3 ? RL - 0.1 : z;   // the last pillar sits on the rear corner
      add(box(...xl, BELT, WTOP, zz - 0.06, Math.min(zz + 0.06, RL), left, true));
      add(box(...xr, BELT, WTOP, zz - 0.06, Math.min(zz + 0.06, RL), right, true));
    }
    add(box(...xr, BELT, WTOP, -HL, -4.55, right, true));
    add(box(-HW + 0.02, -HW + 0.04, BELT, WTOP, DOOR1, RL, M.glass));
    add(box(HW - 0.04, HW - 0.02, BELT, WTOP, -4.55, RL, M.glass));
    // front: panel, windscreen, pillars, header
    const front = [M.paint, M.paint, M.paint, M.paint, M.inner, M.paint];
    add(box(-HW, HW, Y0, 1.35, -HL, -HL + T, front));
    add(box(-HW, -1.1, 1.35, 2.75, -HL, -HL + T, front)); add(box(1.1, HW, 1.35, 2.75, -HL, -HL + T, front));
    add(box(-HW, HW, 2.75, ROOF, -HL, -HL + T, front));
    add(box(-1.1, 1.1, 1.35, 2.75, -HL + 0.02, -HL + 0.04, M.screen));
    // rear
    const rear = [M.paint, M.paint, M.paint, M.paint, M.paint, M.inner];
    add(box(-HW, HW, Y0, 1.65, RL - T, RL, rear));
    add(box(-HW, -1.0, 1.65, 2.5, RL - T, RL, rear)); add(box(1.0, HW, 1.65, 2.5, RL - T, RL, rear));
    add(box(-HW, HW, 2.5, ROOF, RL - T, RL, rear));
    add(box(-1.0, 1.0, 1.65, 2.5, RL - 0.04, RL - 0.02, M.glass));
    // roof with a light ceiling inside, spoiler and hatch
    add(box(-HW, HW, ROOF, ROOF + 0.1, -HL, RL, [M.paint, M.paint, M.paint, M.ceiling, M.paint, M.paint]));
    add(box(-0.45, 0.45, ROOF + 0.1, ROOF + 0.2, -1.2, -0.3, M.black));
    add(box(-1.1, 1.1, ROOF + 0.32, ROOF + 0.4, RL - 0.5, RL + 0.08, M.paint));
    for (const x of [-0.9, 0.9]) add(box(x - 0.04, x + 0.04, ROOF + 0.1, ROOF + 0.33, RL - 0.3, RL - 0.2, M.chrome));
    // underside skirt and bumpers
    add(box(-HW + 0.1, HW - 0.1, Y0 - 0.05, Y0 + 0.02, -HL, RL, M.black));
    add(box(-1.25, 1.25, 0.42, 0.72, -HL - 0.1, -HL + 0.02, M.black));
    add(box(-1.25, 1.25, 0.42, 0.72, RL - 0.02, RL + 0.1, M.black));
    add(box(-0.62, 0.62, 0.78, 1.18, -HL - 0.015, -HL, M.black));
    // mirrors on stalks, bus style
    for (const s of [-1, 1]) {
      add(box(s > 0 ? HW : -HW - 0.32, s > 0 ? HW + 0.32 : -HW, 2.62, 2.66, -HL - 0.05, -HL + 0.05, M.black));
      add(box(s > 0 ? HW + 0.28 : -HW - 0.36, s > 0 ? HW + 0.36 : -HW - 0.28, 2.1, 2.66, -HL - 0.2, -HL - 0.05, M.black));
    }
    // neon strips along the cant rail
    add(box(-HW - 0.012, -HW, WTOP + 0.05, WTOP + 0.09, DOOR1, RL - 0.1, M.neon));
    add(box(HW, HW + 0.012, WTOP + 0.05, WTOP + 0.09, -HL + 0.1, RL - 0.1, M.neon));
    // destination board and plates
    const dest = canvasTex(512, 48, (g, w, h) => {
      g.fillStyle = '#120800'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffae00'; g.font = 'bold 34px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('45  GITHURAI - KENCOM', w / 2, h / 2 + 2);
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.17), new THREE.MeshBasicMaterial({ map: dest }));
    board.position.set(0, 2.85, -HL - 0.003); board.rotation.y = Math.PI; E.add(board);
    const pf = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.13), new THREE.MeshStandardMaterial({ map: plateTex('KDK 254M', '#ffffff') }));
    pf.position.set(0, 0.57, -HL - 0.105); pf.rotation.y = Math.PI; E.add(pf);
    const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.13), new THREE.MeshStandardMaterial({ map: plateTex('KDK 254M', '#ffd400') }));
    pr.position.set(0, 0.86, RL + 0.003); E.add(pr);

    // sliding door: steps out, then slides back along the body like a matatu door
    const door = this.doorGroup = new THREE.Group();
    door.add(box(-0.05, 0, Y0 + 0.03, BELT, 0, DOOR1 - DOOR0, M.paint));
    door.add(box(-0.05, 0, BELT, 2.72, 0, 0.06, M.black));
    door.add(box(-0.05, 0, BELT, 2.72, DOOR1 - DOOR0 - 0.06, DOOR1 - DOOR0, M.black));
    door.add(box(-0.05, 0, 2.66, 2.72, 0, DOOR1 - DOOR0, M.black));
    door.add(box(-0.035, -0.015, BELT, 2.66, 0.06, DOOR1 - DOOR0 - 0.06, M.glass));
    door.add(box(-0.07, -0.05, 1.3, 1.34, 0.2, 0.75, M.chrome));
    door.position.set(-HW + 0.03, 0, DOOR0);
    E.add(door);
  }

  buildInterior() {
    const I = this.interior, M = this.mats;
    I.add(box(-HW + T, HW - T, Y0, 0.6, -HL + T, RL - T, M.floor));
    // seats: rows of 2 + 2 with an aisle and a bench of five at the back; a coach adds a pair beside the driver
    this.seats = [];
    for (let r = 0; r < BUS.rows; r++) for (const x of [-0.98, -0.52, 0.52, 0.98]) this.seats.push([x, -2.55 + r * 0.85]);
    for (const x of [-0.98, -0.5, 0, 0.5, 0.98]) this.seats.push([x, RL - 0.75]);
    for (let k = this.seats.length; k < BUS.capacity; k++) this.seats.push([k % 2 ? -0.52 : -0.98, -3.38]);
    const seatGeo = mergeGeometries([new THREE.BoxGeometry(0.44, 0.1, 0.42).translate(0, 1.0, 0), new THREE.BoxGeometry(0.44, 0.62, 0.08).translate(0, 1.36, 0.22)]);
    const seats = new THREE.InstancedMesh(seatGeo, M.seat, this.seats.length);
    const mtx = new THREE.Matrix4();
    this.seats.forEach(([x, z], i) => seats.setMatrixAt(i, mtx.makeTranslation(x, 0, z)));
    I.add(seats);
    // people in the seats, shown as passengers board
    const order = this.seats.map((_, i) => i).sort(() => rand() - 0.5);
    this.riders = order.map(i => {
      const [x, z] = this.seats[i];
      const m = new THREE.Mesh(seatedGeo(pick(SHIRTS), pick(SKIN), pick(['#1f2a44', '#2b2b2b', '#4e3b2a', '#37474f'])), M.people);
      m.position.set(x, 0, z); m.visible = false; m.castShadow = true;
      I.add(m);
      return m;
    });
    // driver's cab
    I.add(box(-HW + T, HW - T, 0.6, 1.35, -HL + T, -4.2, M.black));
    I.add(box(0.28, 0.98, 1.35, 1.5, -4.45, -4.18, M.black));
    I.add(box(0.36, 0.88, 0.6, 1.0, -3.55, -3.05, M.seat));
    I.add(box(0.36, 0.88, 1.0, 1.85, -3.05, -2.95, M.seat));
    this.driver = new THREE.Mesh(seatedGeo('#ffffff', '#5a3a22', '#1f2a44'), M.people);
    this.driver.position.set(0.62, -0.02, -3.3); I.add(this.driver);
    // the makanga rides in the doorway, and steps out to call people over at stages
    const coat = '#7b1f2e', trousers = '#1f2a44';
    this.makanga = new THREE.Mesh(mergeGeometries([
      partGeo(new THREE.BoxGeometry(0.15, 0.84, 0.17), trousers, -0.11, 0.44, 0),
      partGeo(new THREE.BoxGeometry(0.15, 0.84, 0.17), trousers, 0.11, 0.44, 0),
      partGeo(new THREE.BoxGeometry(0.46, 0.66, 0.27), coat, 0, 1.17, 0),
      partGeo(new THREE.BoxGeometry(0.11, 0.6, 0.13), coat, -0.29, 1.14, 0),
      partGeo(new THREE.BoxGeometry(0.11, 0.62, 0.13), coat, 0.3, 1.72, 0),   // arm up: on the rail, or waving
      partGeo(new THREE.SphereGeometry(0.14, 10, 8), '#5a3a22', 0, 1.64, 0),
      partGeo(new THREE.BoxGeometry(0.3, 0.07, 0.34), '#111111', 0, 1.79, 0.04),   // cap
    ]), M.people);
    this.makanga.visible = false; this.makanga.castShadow = true;
    I.add(this.makanga);
    const sw = this.steerWheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 8, 24), M.black);
    sw.add(rim);
    for (const a of [0, 2.1, 4.2]) { const sp = box(-0.012, 0.012, 0, 0.22, -0.01, 0.01, M.black); sp.rotation.z = a; sw.add(sp); }
    const swPivot = new THREE.Group();
    swPivot.position.set(0.62, 1.48, -3.85); swPivot.rotation.x = -0.95;
    swPivot.add(sw); I.add(swPivot);
    // gauges with live needles
    const dial = canvasTex(256, 64, (g, w, h) => {
      g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, w, h);
      for (const cx of [64, 192]) {
        g.strokeStyle = '#ddd'; g.lineWidth = 2; g.beginPath(); g.arc(cx, 34, 26, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
        for (let k = 0; k <= 8; k++) { const a = Math.PI * 0.75 + (k / 8) * Math.PI * 1.5; g.beginPath(); g.moveTo(cx + Math.cos(a) * 20, 34 + Math.sin(a) * 20); g.lineTo(cx + Math.cos(a) * 26, 34 + Math.sin(a) * 26); g.stroke(); }
      }
      g.fillStyle = '#aaa'; g.font = '10px Arial'; g.textAlign = 'center'; g.fillText('RPM', 64, 52); g.fillText('km/h', 192, 52);
    });
    const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.16), new THREE.MeshBasicMaterial({ map: dial }));
    gauge.position.set(0.63, 1.43, -4.175); gauge.rotation.x = -0.35;
    this.needles = [-0.16, 0.16].map(x => {
      const p = new THREE.Group(); p.position.set(x, 0.01, 0.002);
      const n = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.05).translate(0, 0.025, 0), new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
      p.add(n); gauge.add(p); return p;
    });
    I.add(gauge);
    // nganya touches: ceiling neon, a screen up front and grab rails
    I.add(box(-0.7, -0.66, ROOF - 0.04, ROOF - 0.01, -3.6, RL - 0.3, M.neon2));
    I.add(box(0.66, 0.7, ROOF - 0.04, ROOF - 0.01, -3.6, RL - 0.3, M.neon));
    const tv = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.4), new THREE.MeshBasicMaterial({
      map: canvasTex(128, 72, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(1, '#22e1ff');
        g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 16px Arial'; g.textAlign = 'center'; g.fillText('♪ GENGETONE ♪', w / 2, h / 2 + 5);
      }),
    }));
    tv.position.set(-0.3, 2.6, -3.0); I.add(tv);
    for (const x of [-0.3, 0.3]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, RL + 2.9, 6).rotateX(Math.PI / 2), M.chrome);
      rail.position.set(x, 2.7, (RL - 3.2) / 2); I.add(rail);
    }
  }

  buildWheels() {
    const M = this.mats;
    const tyre = new THREE.CylinderGeometry(BUS.wheelR, BUS.wheelR, 0.3, 22).rotateZ(Math.PI / 2);
    const rimG = new THREE.CylinderGeometry(0.3, 0.3, 0.32, 14).rotateZ(Math.PI / 2);
    const bar = new THREE.BoxGeometry(0.03, 0.46, 0.07);   // a hub bar so you can see the wheel turn
    this.wheels = [];
    const spots = [[-BUS.track, BUS.axleF, false], [BUS.track, BUS.axleF, false], [-BUS.track, BUS.axleR, true], [BUS.track, BUS.axleR, true]];
    for (const [x, z, dual] of spots) {
      const g = new THREE.Group(), spin = new THREE.Group(), s = Math.sign(x);
      g.position.set(x, -BUS.rideY + BUS.wheelR, z);
      for (const o of dual ? [-0.15, 0.15] : [0]) {
        const t = new THREE.Mesh(tyre, M.tyre); t.position.x = o * s; t.castShadow = true; spin.add(t);
        const r = new THREE.Mesh(rimG, M.rim); r.position.x = o * s; spin.add(r);
      }
      for (const a of [0, Math.PI / 2]) { const b = new THREE.Mesh(bar, M.black); b.rotation.x = a; b.position.x = ((dual ? 0.15 : 0) + 0.17) * s; spin.add(b); }
      g.add(spin); this.root.add(g);
      this.wheels.push({ g, spin });
    }
  }

  buildLights() {
    const E = this.exterior, M = this.mats;
    for (const s of [-1, 1]) {
      E.add(box(s * 0.62 - 0.22, s * 0.62 + 0.22, 0.86, 1.06, -HL - 0.02, -HL, M.head));
      E.add(box(s * 1.08 - 0.07, s * 1.08 + 0.07, 0.86, 1.06, -HL - 0.02, -HL, s < 0 ? M.indL : M.indR));
      E.add(box(s * 1.05 - 0.08, s * 1.05 + 0.08, 0.75, 1.35, RL, RL + 0.02, M.tail));
      E.add(box(s * 1.05 - 0.08, s * 1.05 + 0.08, 1.4, 1.55, RL, RL + 0.02, s < 0 ? M.indL : M.indR));
      E.add(box(s * 0.7 - 0.08, s * 0.7 + 0.08, 0.76, 0.86, RL, RL + 0.02, M.reverse));
      E.add(box(s * HW - 0.01, s * HW + 0.01, 1.2, 1.3, -2.0, -1.8, s < 0 ? M.indL : M.indR));
    }
    const spot = this.headlight = new THREE.SpotLight('#fff4d6', 0, 70, 0.55, 0.6, 1.2);
    spot.position.set(0, 1.0, -HL - 0.1);
    spot.target.position.set(0, 0, -HL - 25);
    this.shell.add(spot, spot.target);
  }

  setLivery(key) {
    const L = LIVERIES[key]; if (!L) return;
    const tex = canvasTex(1024, 272, (g, w, h) => L.draw(g, w, h));
    tex.anisotropy = this.maxAniso;
    this.applyLiveryTexture(tex, L.paint);
    this.liveryKey = key;
  }

  applyLiveryTexture(tex, paint) {
    const M = this.mats;
    if (M.livery.map && M.livery.map !== tex) M.livery.map.dispose();
    M.livery.map = tex; M.livery.color.set('#ffffff'); M.livery.needsUpdate = true;
    if (paint) M.paint.color.set(paint);
    if (this.glb) this.paintGLB(tex);
  }

  loadLiveryFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      new THREE.TextureLoader().load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.maxAniso;
        this.applyLiveryTexture(tex, null); this.liveryKey = 'custom';
        URL.revokeObjectURL(url); resolve();
      }, undefined, (e) => { URL.revokeObjectURL(url); reject(e); });
    });
  }

  async loadGLB(file) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const buf = await file.arrayBuffer();
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    this.clearGLB();
    const model = gltf.scene, holder = new THREE.Group();
    holder.add(model);
    let bb = new THREE.Box3().setFromObject(model), size = bb.getSize(new THREE.Vector3());
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    bb = new THREE.Box3().setFromObject(holder); size = bb.getSize(new THREE.Vector3());
    const k = (HL + RL) / Math.max(size.x, size.z);
    holder.scale.setScalar(k);
    bb = new THREE.Box3().setFromObject(holder);
    const c = bb.getCenter(new THREE.Vector3());
    holder.position.set(-c.x, -bb.min.y, -c.z + (RL - HL) / 2);
    let wheels = false;
    model.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } if (/wheel|tyre|tire/i.test(o.name)) wheels = true; });
    this.glb = holder; this.glbWrap = new THREE.Group(); this.glbWrap.add(holder);
    this.glbWheels = wheels;
    this.showGLB();
    if (this.liveryKey === 'custom') this.paintGLB(this.mats.livery.map);
  }

  showGLB() {
    this.shell.add(this.glbWrap);
    this.exterior.visible = false; this.interior.visible = false;
    for (const w of this.wheels) w.g.visible = !this.glbWheels;
  }

  turnGLB() { if (this.glbWrap) this.glbWrap.rotation.y += Math.PI; }

  paintGLB(tex) {
    const meshes = [];
    this.glb.traverse(o => { if (o.isMesh) meshes.push(o); });
    let hits = meshes.filter(m => [].concat(m.material).some(mt => /livery|body|paint/i.test(mt.name || '')));
    if (!hits.length) hits = meshes.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count).slice(0, 1);
    for (const m of hits) for (const mt of [].concat(m.material)) { mt.map = tex; mt.needsUpdate = true; }
  }

  clearGLB() {
    if (!this.glbWrap) return;
    this.shell.remove(this.glbWrap);
    this.glb = this.glbWrap = null;
    this.exterior.visible = this.interior.visible = true;
    for (const w of this.wheels) w.g.visible = true;
  }

  setRiders(n) { this.riders.forEach((m, i) => { m.visible = i < n; }); }
  setMakanga(on) { this.hasMakanga = on; }

  doorPoint(out) {   // where passengers walk to, on the road beside the door
    return out.set(-HW - 0.7, -BUS.rideY, (DOOR0 + DOOR1) / 2).applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  update(dt, s) {
    this.root.position.copy(s.pos); this.root.quaternion.copy(s.quat);
    this.wheels.forEach((w, i) => {
      w.g.position.y = s.wheels[i].y;
      w.g.rotation.y = s.wheels[i].steer;
      w.spin.rotation.x -= (s.speed / BUS.wheelR) * dt;
    });
    // body leans out of corners and dips under braking on top of the physics roll
    const k = 1 - Math.exp(-5 * dt);
    this.shell.rotation.z += (Math.max(-0.07, Math.min(0.07, -s.latAcc * 0.013)) - this.shell.rotation.z) * k;
    this.shell.rotation.x += (Math.max(-0.035, Math.min(0.035, s.accel * 0.005)) - this.shell.rotation.x) * k;
    this.steerWheel.rotation.z = -s.steer * 2.6;
    this.needles[0].rotation.z = 2.35 - (s.rpm / 3000) * 4.7;
    this.needles[1].rotation.z = 2.35 - (Math.abs(s.kmh) / 120) * 4.7;
    // door: step out, then slide back
    const d = this.door = s.door;
    this.doorGroup.position.x = -HW + 0.03 - 0.12 * Math.min(1, d / 0.3);
    this.doorGroup.position.z = DOOR0 + 1.0 * Math.max(0, (d - 0.3) / 0.7);
    const M = this.mats;
    M.tail.emissiveIntensity = s.braking ? 3 : s.lights ? 1 : 0.25;
    M.head.emissiveIntensity = s.lights ? 3 : 0.2;
    M.reverse.emissiveIntensity = s.reversing ? 2.5 : 0;
    this.headlight.intensity = s.lights ? 60 : 0;
    const on = s.blinkOn;
    M.indL.emissiveIntensity = on && s.indL ? 3 : 0;
    M.indR.emissiveIntensity = on && s.indR ? 3 : 0;
    this.driver.visible = !s.cockpit;
    const mk = this.makanga;
    mk.visible = this.hasMakanga;
    if (mk.visible) {   // out on the road while the door is open, waving people over
      const out = d > 0.6;
      this.wave += dt;
      mk.position.set(out ? -HW - 0.55 : -HW + 0.45, out ? 0 : 0.6, (DOOR0 + DOOR1) / 2 + (out ? 0.4 : 0));
      mk.rotation.set(0, -Math.PI / 2, out ? Math.sin(this.wave * 5) * 0.08 : 0);
    }
  }
}
