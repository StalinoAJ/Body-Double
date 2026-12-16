// Three original characters, modelled in code. Each is a set of rigid parts hung on the solver's joints.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {SIDES, solve} from './kin.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const mat = (color, roughness = 0.6, extra = {}) => new THREE.MeshPhysicalMaterial({color, roughness, envMapIntensity: 0.6, ...extra});
const ball = (r) => new THREE.SphereGeometry(r, 36, 24);
const box = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 5, r);
const ring = (r, t) => new THREE.TorusGeometry(r, t, 14, 48);
const turned = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48);
const tube = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => V(...q))), 32, r, 12);
// a limb segment from the joint down -Y, with round ends that overlap its neighbours
const limb = (r0, r1, len) => {
  const pts = [];
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; pts.push([r1 * Math.sin(a) + 1e-5, -len - r1 * Math.cos(a)]); }
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; pts.push([r0 * Math.cos(a) + 1e-5, r0 * Math.sin(a)]); }
  return turned(pts);
};
class Helix extends THREE.Curve {
  constructor(r, len, turns) { super(); Object.assign(this, {r, len, turns}); }
  getPoint(t, out = V()) { const a = t * this.turns * Math.PI * 2; return out.set(Math.cos(a) * this.r, -t * this.len, Math.sin(a) * this.r); }
}
const spring = (r, len, turns, wire) => new THREE.TubeGeometry(new Helix(r, len, turns), turns * 18, wire, 8);

function put(parent, geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...pos); m.rotation.set(...rot); m.scale.set(...scale);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
const pivot = (parent, pos) => { const g = new THREE.Group(); g.position.set(...pos); parent.add(g); return g; };

// ---- Coil: a workshop robot whose limbs are real springs ----------------------------------------------------------
function coil(r) {
  const shell = mat('#f2b632', 0.38, {clearcoat: 0.6, clearcoatRoughness: 0.3});
  const dark = mat('#2b3138', 0.5);
  const steel = mat('#aab3bb', 0.35, {metalness: 0.7});
  const cream = mat('#f4ead6', 0.55);
  const glow = new THREE.MeshBasicMaterial({color: '#7df3e1'});
  put(r.pelvis, box(0.3, 0.16, 0.22, 0.06), dark);
  put(r.pelvis, spring(0.085, 0.13, 3, 0.014), steel, [0, 0.16, 0]);
  put(r.chest, box(0.46, 0.4, 0.3, 0.1), shell, [0, 0.21, 0]);
  put(r.chest, box(0.32, 0.22, 0.04, 0.02), cream, [0, 0.22, 0.145]);
  put(r.chest, ring(0.07, 0.012), dark, [-0.06, 0.22, 0.168]);
  r.needle = pivot(r.chest, [-0.06, 0.22, 0.176]);
  put(r.needle, box(0.01, 0.06, 0.008, 0.003), mat('#d8452e'), [0, 0.026, 0]);
  for (const y of [0.18, 0.22, 0.26]) put(r.chest, ball(0.014), glow, [0.085, y, 0.168]);
  put(r.chest, box(0.28, 0.26, 0.1, 0.04), dark, [0, 0.22, -0.17]);
  put(r.head, spring(0.05, 0.1, 3, 0.011), steel, [0, 0.06, 0]);
  put(r.head, box(0.42, 0.28, 0.3, 0.11), shell, [0, 0.2, 0]);
  put(r.head, box(0.34, 0.18, 0.06, 0.028), dark, [0, 0.2, 0.135]);
  for (const s of [-1, 1]) {
    r.eyes.push(put(r.head, box(0.05, 0.085, 0.02, 0.009), glow, [s * 0.075, 0.2, 0.166]));
    put(r.head, new THREE.CylinderGeometry(0.06, 0.06, 0.05, 32), dark, [s * 0.215, 0.2, 0], [0, 0, Math.PI / 2]);
  }
  const ant = pivot(r.head, [0.1, 0.33, 0]);
  put(ant, spring(0.016, 0.14, 6, 0.005), steel, [0, 0.14, 0]);
  put(ant, ball(0.032), mat('#d8452e', 0.35), [0, 0.16, 0]);
  r.soft(ant, 1.5);
  const d = r.dims;
  for (const {k, s} of SIDES) {
    const b = r.side[k];
    put(b.up, ball(0.078), dark);
    put(b.up, spring(0.044, d.upArm, 7, 0.011), steel);
    put(b.fore, ball(0.052), shell);
    put(b.fore, spring(0.04, d.foreArm, 6, 0.011), steel);
    put(b.hand, turned([[0.001, 0.02], [0.05, 0.02], [0.066, -0.03], [0.06, -0.05], [0.001, -0.05]]), shell);
    for (const x of [-0.04, 0, 0.04]) put(b.hand, limb(0.02, 0.018, 0.07), dark, [x, -0.05, 0]);
    put(b.hand, limb(0.02, 0.018, 0.05), dark, [0, -0.02, 0.05], [-0.8, 0, 0]);
    put(b.thigh, ball(0.075), dark);
    put(b.thigh, spring(0.05, d.thigh, 7, 0.013), steel);
    put(b.shin, ball(0.06), shell);
    put(b.shin, spring(0.046, d.shin, 7, 0.013), steel);
    put(b.foot, ball(0.06), dark);
    put(b.foot, box(0.15, 0.1, 0.27, 0.045), shell, [0, 0.05 - d.ankle + 0.018, 0.055]);
    put(b.foot, box(0.165, 0.035, 0.285, 0.015), dark, [0, 0.018 - d.ankle, 0.055]);
  }
  r.stretchy = 1;
}

// ---- Moss: a round forest creature with leaf ears and a garden on its back ------------------------------------------
function moss(r) {
  const fur = mat('#5c8f58', 0.95, {sheen: 0.5, sheenColor: new THREE.Color('#b9dc9a'), sheenRoughness: 0.6});
  const deep = mat('#3c6a47', 0.95);
  const belly = mat('#e9dfb4', 0.95);
  const bark = mat('#7a5640', 0.9);
  const black = mat('#1d2420', 0.2, {clearcoat: 1});
  const white = new THREE.MeshBasicMaterial({color: '#ffffff'});
  const cap = mat('#e2694f', 0.6);
  const d = r.dims;
  put(r.pelvis, ball(0.24), fur, [0, 0.04, 0], [0, 0, 0], [1, 0.86, 0.94]);
  put(r.chest, ball(0.24), fur, [0, 0.1, 0], [0, 0, 0], [0.94, 1.12, 0.86]);
  put(r.chest, new THREE.SphereGeometry(0.2, 96, 64), belly, [0, 0.07, 0.1], [0, 0, 0], [0.72, 0.9, 0.62]);
  for (const [x, y, z, q] of [[0.05, 0.22, -0.19, 1], [-0.08, 0.12, -0.21, 0.75], [0.1, 0.07, -0.2, 0.6]]) {
    const g = pivot(r.chest, [x, y, z]);
    g.rotation.x = -0.9; g.scale.setScalar(q);
    put(g, limb(0.018, 0.022, 0.07), belly, [0, 0.07, 0]);
    put(g, turned([[0.001, 0.05], [0.035, 0.042], [0.06, 0.015], [0.066, -0.006], [0.001, 0]]), cap, [0, 0.08, 0]);
  }
  put(r.head, ball(0.25), fur, [0, 0.16, 0], [0, 0, 0], [1.1, 0.9, 0.94]);
  put(r.head, ball(0.13), belly, [0, 0.095, 0.15], [0, 0, 0], [1.15, 0.72, 0.74]);
  put(r.head, ball(0.034), bark, [0, 0.145, 0.246], [0, 0, 0], [1.25, 0.8, 0.8]);
  put(r.head, tube([[-0.045, 0.078, 0.236], [0, 0.06, 0.247], [0.045, 0.078, 0.236]], 0.006), bark);
  for (const s of [-1, 1]) {
    const e = put(r.head, ball(0.042), black, [s * 0.115, 0.205, 0.197]);
    put(e, ball(0.013), white, [0.012, 0.018, 0.032]);
    r.eyes.push(e);
    put(r.head, ball(0.03), mat('#e7a184', 0.95), [s * 0.17, 0.125, 0.175], [0, s * 0.7, 0], [1.1, 0.7, 0.4]);
    // leaf ears: a pointed blade with a vein, loose at the root
    const ear = pivot(r.head, [s * 0.17, 0.3, 0]);
    const blade = new THREE.Shape();
    blade.moveTo(0, 0); blade.bezierCurveTo(0.13, 0.07, 0.11, 0.25, 0, 0.36); blade.bezierCurveTo(-0.11, 0.25, -0.13, 0.07, 0, 0);
    const leaf = pivot(ear, [0, -0.03, 0]);
    leaf.rotation.z = -s * 0.75;
    put(leaf, new THREE.ExtrudeGeometry(blade, {depth: 0.012, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 4, curveSegments: 24}), deep);
    put(leaf, tube([[0, 0.02, 0.028], [0, 0.16, 0.03], [0, 0.31, 0.026]], 0.007), belly);
    r.soft(ear, 1.3);
  }
  const sprout = pivot(r.head, [0, 0.375, 0]);
  put(sprout, tube([[0, 0, 0], [0.01, 0.06, 0], [0, 0.11, 0.01]], 0.01), deep);
  for (const s of [-1, 1]) put(sprout, ball(0.045), mat('#a5cf5f', 0.7), [s * 0.04, 0.125, 0.01], [0, 0, s * 0.5], [1, 0.3, 0.6]);
  r.soft(sprout, 1.6);
  const tail = pivot(r.pelvis, [0, 0.02, -0.2]);
  put(tail, ball(0.09), deep, [0, 0.03, -0.06], [0.5, 0, 0], [0.9, 0.9, 1.3]);
  r.soft(tail, 1);
  for (const {k} of SIDES) {
    const b = r.side[k];
    put(b.up, limb(0.075, 0.06, d.upArm), fur);
    put(b.fore, limb(0.06, 0.066, d.foreArm), fur);
    put(b.hand, ball(0.075), deep, [0, -0.035, 0], [0, 0, 0], [1, 1.05, 0.8]);
    for (const x of [-0.04, 0, 0.04]) put(b.hand, ball(0.028), deep, [x, -0.105, 0.008]);
    put(b.thigh, limb(0.115, 0.085, d.thigh), fur);
    put(b.shin, limb(0.085, 0.08, d.shin), fur);
    put(b.foot, ball(0.1), deep, [0, 0.066 - d.ankle, 0.06], [0, 0, 0], [0.95, 0.66, 1.5]);
    for (const x of [-0.05, 0, 0.05]) put(b.foot, ball(0.026), belly, [x, 0.045 - d.ankle, 0.185 - Math.abs(x) * 0.4]);
  }
}

// ---- Juno: an astronaut whose pack fires when you jump --------------------------------------------------------------
function juno(r) {
  const suit = mat('#eceaf4', 0.75);
  const plum = mat('#6a4bb3', 0.6);
  const coral = mat('#ff7d5c', 0.55);
  const navy = mat('#2a2f52', 0.6);
  const skin = mat('#8d5a3b', 0.7);
  const hair = mat('#2a1a1c', 0.95);
  const white = mat('#ffffff', 0.4);
  const d = r.dims;
  put(r.pelvis, ball(0.165), suit, [0, 0, 0], [0, 0, 0], [1.05, 0.85, 0.84]);
  put(r.pelvis, ring(0.14, 0.024), plum, [0, 0.1, 0], [Math.PI / 2, 0, 0], [1.08, 0.88, 1]);
  put(r.chest, turned([[0.001, -0.06], [0.13, -0.05], [0.15, 0.05], [0.185, 0.2], [0.185, 0.3], [0.15, 0.375], [0.08, 0.41], [0.001, 0.415]]), suit, [0, 0, 0], [0, 0, 0], [1.1, 1, 0.8]);
  put(r.chest, box(0.17, 0.11, 0.05, 0.02), navy, [0, 0.2, 0.145]);
  put(r.chest, ball(0.017), coral, [-0.045, 0.2, 0.17]);
  put(r.chest, box(0.065, 0.014, 0.012, 0.005), white, [0.03, 0.215, 0.17]);
  put(r.chest, box(0.045, 0.014, 0.012, 0.005), white, [0.02, 0.185, 0.17]);
  put(r.chest, box(0.3, 0.36, 0.14, 0.05), plum, [0, 0.21, -0.2]);
  const flame = new THREE.MeshBasicMaterial({color: '#ffb14a', transparent: true, opacity: 0.85});
  for (const s of [-1, 1]) {
    put(r.chest, turned([[0.001, 0.05], [0.03, 0.05], [0.05, -0.04], [0.04, -0.04], [0.001, 0.02]]), navy, [s * 0.085, 0.01, -0.2]);
    const f = put(r.chest, turned([[0.001, 0], [0.036, -0.02], [0.03, -0.09], [0.001, -0.26]]), flame, [s * 0.085, -0.02, -0.2]);
    f.castShadow = false;
    r.flames.push(f);
  }
  put(r.chest, ring(0.12, 0.025), plum, [0, 0.41, 0], [Math.PI / 2, 0, 0]);
  put(r.head, ball(0.135), skin, [0, 0.145, 0], [0, 0, 0], [0.95, 1.08, 0.95]);
  for (let i = 0; i < 46; i++) { // curls: a golden-angle spiral over the crown and back
    const y = 1 - (i / 45) * 1.25;
    const a = i * 2.39996;
    const q = Math.sqrt(Math.max(0, 1 - y * y));
    const n = V(Math.cos(a) * q, y, Math.sin(a) * q);
    if (n.z > 0.3 && n.y < 0.72) continue;
    put(r.head, ball(0.042 + (i % 3) * 0.005), hair, [n.x * 0.132, 0.165 + n.y * 0.135, n.z * 0.13 - 0.012]);
  }
  for (const s of [-1, 1]) {
    const e = put(r.head, ball(0.023), white, [s * 0.048, 0.155, 0.11], [0, 0, 0], [0.9, 1.15, 0.6]);
    put(e, ball(0.014), hair, [0, 0, 0.015]);
    r.eyes.push(e);
    put(r.head, tube([[s * 0.026, 0.2, 0.121], [s * 0.05, 0.208, 0.116], [s * 0.072, 0.2, 0.102]], 0.0055), hair);
  }
  put(r.head, ball(0.017), skin, [0, 0.128, 0.131]);
  put(r.head, tube([[-0.032, 0.092, 0.115], [0, 0.08, 0.124], [0.032, 0.092, 0.115]], 0.006), mat('#5b2a26'));
  const glass = new THREE.MeshPhysicalMaterial({color: '#dfeaff', transparent: true, opacity: 0.16, roughness: 0.05, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false});
  put(r.head, ball(0.225), glass, [0, 0.16, 0]).castShadow = false;
  for (const {k} of SIDES) {
    const b = r.side[k];
    put(b.up, limb(0.076, 0.058, d.upArm), suit);
    put(b.up, ring(0.066, 0.014), coral, [0, -d.upArm * 0.45, 0], [Math.PI / 2, 0, 0]);
    put(b.fore, limb(0.058, 0.05, d.foreArm), suit);
    put(b.fore, ring(0.05, 0.016), plum, [0, -d.foreArm * 0.9, 0], [Math.PI / 2, 0, 0]);
    put(b.hand, ball(0.052), plum, [0, -0.04, 0], [0, 0, 0], [1, 1.15, 0.7]);
    [-0.036, -0.012, 0.012, 0.036].forEach((x) => put(b.hand, limb(0.0145, 0.013, 0.045), plum, [x, -0.075, 0]));
    put(b.hand, limb(0.016, 0.014, 0.04), plum, [0, -0.035, 0.034], [-0.6, 0, 0]);
    put(b.thigh, limb(0.095, 0.072, d.thigh), suit);
    put(b.shin, limb(0.072, 0.062, d.shin), suit);
    put(b.shin, box(0.1, 0.12, 0.05, 0.022), coral, [0, -0.005, 0.055]);
    put(b.shin, ring(0.066, 0.016), plum, [0, -d.shin * 0.72, 0], [Math.PI / 2, 0, 0]);
    put(b.foot, ball(0.068), plum);
    put(b.foot, box(0.13, 0.1, 0.27, 0.046), plum, [0, 0.06 - d.ankle, 0.055]);
    put(b.foot, box(0.14, 0.032, 0.285, 0.014), navy, [0, 0.016 - d.ankle, 0.055]);
  }
}

export const CAST = {
  coil: {name: 'Coil', build: coil, floor: '#8ccfc6', dims: {hipW: 0.1, hipY: 0.17, spine: 0.43, shW: 0.275, shY: 0.31, neck: 0, upArm: 0.28, foreArm: 0.26, thigh: 0.35, shin: 0.35, ankle: 0.09, foot: 0.26}},
  moss: {name: 'Moss', build: moss, floor: '#f0b98a', dims: {hipW: 0.12, hipY: 0.16, spine: 0.31, shW: 0.2, shY: 0.2, neck: 0, upArm: 0.22, foreArm: 0.2, thigh: 0.21, shin: 0.2, ankle: 0.08, foot: 0.26}},
  juno: {name: 'Juno', build: juno, floor: '#b9abe6', dims: {hipW: 0.095, hipY: 0.12, spine: 0.42, shW: 0.205, shY: 0.315, neck: 0, upArm: 0.27, foreArm: 0.24, thigh: 0.4, shin: 0.39, ankle: 0.09, foot: 0.26}},
};

export class Character {
  constructor(key) {
    const c = CAST[key];
    Object.assign(this, {key, name: c.name, dims: c.dims, root: new THREE.Group(), side: {}, eyes: [], flames: [], springs: [], stretchy: 0});
    for (const n of ['pelvis', 'chest', 'head']) { this[n] = new THREE.Group(); this.root.add(this[n]); }
    for (const {k, s} of SIDES) {
      const b = (this.side[k] = {joints: {}, stretch: 0});
      for (const n of ['up', 'fore', 'hand', 'thigh', 'shin', 'foot']) {
        const g = (b.joints[n] = new THREE.Group());
        this.root.add(g);
        b[n] = new THREE.Group();
        if (n === 'up' || n === 'fore' || n === 'hand') b[n].rotation.z = s * Math.PI / 2; // arms rest straight out
        g.add(b[n]);
      }
    }
    c.build(this);
  }

  // loose parts (ears, antenna, tail) trail behind the motion of their root on a damped spring
  soft(group, gain) { this.springs.push({group, gain, rest: group.quaternion.clone(), at: null, vel: V(), bend: V(), bendV: V()}); }

  update(perf, dt, time, offset = 0) {
    const o = solve(perf, this.dims);
    this.pose = o;
    this.root.position.copy(o.root).setX(o.root.x + offset);
    this.pelvis.quaternion.copy(o.pelvis);
    this.chest.position.copy(o.chestPos); this.chest.quaternion.copy(o.chest);
    this.head.position.copy(o.neckPos); this.head.quaternion.copy(o.head);
    for (const {k} of SIDES) {
      const a = o.side[k];
      const b = this.side[k];
      const j = b.joints;
      // Coil only: a fast hand pulls the springs longer, then they snap back
      const tip = a.upDir.clone().multiplyScalar(this.dims.upArm).addScaledVector(a.foreDir, this.dims.foreArm);
      if (this.stretchy && b.tip && dt > 0) {
        const speed = tip.distanceTo(b.tip) / dt;
        b.stretch += (THREE.MathUtils.clamp((speed - 1.2) * 0.22, 0, 0.55) * this.stretchy - b.stretch) * (1 - Math.exp(-dt * 9));
      }
      b.tip = tip;
      const q = 1 + b.stretch;
      j.up.position.copy(a.shoulder); j.up.quaternion.copy(a.upQ);
      j.fore.position.copy(a.shoulder).addScaledVector(a.upDir, this.dims.upArm * q); j.fore.quaternion.copy(a.foreQ);
      j.hand.position.copy(j.fore.position).addScaledVector(a.foreDir, this.dims.foreArm * q); j.hand.quaternion.copy(a.handQ);
      b.up.scale.y = b.fore.scale.y = q;
      j.thigh.position.copy(a.hip); j.thigh.quaternion.copy(a.thighQ);
      j.shin.position.copy(a.knee); j.shin.quaternion.copy(a.shinQ);
      j.foot.position.copy(a.ankle); j.foot.quaternion.copy(a.footQ);
    }
    const blink = time % 3.7 < 0.13 ? 0.12 : 1;
    for (const e of this.eyes) e.scale.y = blink * (this.key === 'juno' ? 1.15 : 1);
    const thrust = Math.min(1, o.jump * 6);
    for (const f of this.flames) { f.visible = thrust > 0.02; f.scale.set(1, thrust * (1 + Math.sin(time * 70) * 0.12), 1); }
    if (this.needle) this.needle.rotation.z = 1.1 - Math.min(2.2, (this.side.L.stretch + this.side.R.stretch) * 4 + o.jump * 4);
    this.root.updateMatrixWorld(true);
    if (dt > 0) this.trail(Math.min(dt, 0.04), time);
  }

  trail(dt, time) {
    for (const s of this.springs) {
      const now = s.group.getWorldPosition(V());
      const vel = s.at ? now.clone().sub(s.at).divideScalar(dt).clampLength(0, 4) : V();
      s.at = now;
      const inv = s.group.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      const local = vel.applyQuaternion(inv);
      const want = V(-local.z, 0, local.x).multiplyScalar(0.35 * s.gain);
      want.z += Math.sin(time * 1.7) * 0.03;
      s.bendV.addScaledVector(want.sub(s.bend), 130 * dt).multiplyScalar(Math.exp(-9 * dt));
      s.bend.addScaledVector(s.bendV, dt).clampLength(0, 0.9);
      s.group.quaternion.setFromEuler(new THREE.Euler(s.bend.x, 0, s.bend.z)).multiply(s.rest);
    }
  }
}
