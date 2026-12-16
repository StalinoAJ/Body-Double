// Motion math: MediaPipe landmarks in, a pose for any skeleton out. Nothing is keyframed. The performer supplies joint
// directions, the character supplies bone lengths, so a short creature and a tall astronaut copy the same movement.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TORSO_M = 0.5; // shoulder line to hip line of an adult, the ruler that turns image distance into metres

export const SIDES = [
  {k: 'L', s: 1, sh: 11, el: 13, wr: 15, pk: 17, ix: 19, hip: 23, kn: 25, an: 27, he: 29, toe: 31},
  {k: 'R', s: -1, sh: 12, el: 14, wr: 16, pk: 18, ix: 20, hip: 24, kn: 26, an: 28, he: 30, toe: 32},
];

// One Euro filter: steady when the body is still, quick when it moves.
class OneEuro {
  constructor(minCut = 1.6, beta = 1.2) { Object.assign(this, {minCut, beta, x: null, dx: 0}); }
  next(x, dt) {
    if (this.x === null) return (this.x = x);
    const a = (cut) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    this.dx += ((x - this.x) / dt - this.dx) * a(1);
    this.x += (x - this.x) * a(this.minCut + this.beta * Math.abs(this.dx));
    return this.x;
  }
}

export class Performer {
  constructor() { this.reset(); }
  reset() {
    this.filters = Array.from({length: 33}, () => [new OneEuro(), new OneEuro(), new OneEuro(1, 0.8)]);
    this.move = [new OneEuro(2, 2), new OneEuro(4, 4)];
    this.target = Array.from({length: 33}, () => V());
    this.p = null;
    this.vis = new Float32Array(33);
    this.x = this.rise = this.tx = this.tr = 0;
  }

  // one message from the tracker. y and z flip because MediaPipe points them down and away from the viewer
  push(msg, dt) {
    msg.world.forEach((w, i) => {
      const f = this.filters[i];
      this.target[i].set(f[0].next(w[0], dt), f[1].next(-w[1], dt), f[2].next(-w[2], dt));
      this.vis[i] += (w[3] - this.vis[i]) * 0.25;
    });
    const im = msg.image;
    const c = msg.calib;
    if (c) {
      const metres = TORSO_M / c.torso;
      let rise = (c.midY - (im[11][1] + im[12][1]) / 2) * metres;
      // feet in view: it is only a jump when the feet leave the floor as well
      if (rise > 0 && this.legs() > 0.5) rise = Math.min(rise, Math.max(0, (c.ankleY - Math.max(im[27][1], im[28][1])) * metres));
      this.tr = this.move[1].next(clamp(rise, -0.7, 0.8), dt);
      this.tx = this.move[0].next(clamp(((im[11][0] + im[12][0]) / 2 - 0.5) * msg.aspect * metres, -1.6, 1.6), dt);
    }
    if (!this.p) {
      this.p = this.target.map((t) => t.clone());
      msg.world.forEach((w, i) => { this.vis[i] = w[3]; });
    }
  }

  legs() { return ramp(0.45, 0.75, Math.min(...[25, 26, 27, 28].map((i) => this.vis[i]))); }

  // the display runs faster than the camera: glide between tracker frames
  step(dt) {
    const k = 1 - Math.exp(-dt * 24);
    this.p?.forEach((p, i) => p.lerp(this.target[i], k));
    this.x += (this.tx - this.x) * k;
    this.rise += (this.tr - this.rise) * k;
  }
}

const basis = (x, yHint) => {
  const z = x.clone().cross(yHint).normalize();
  const y = z.clone().cross(x).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
};
const between = (a, b) => new THREE.Quaternion().setFromUnitVectors(a, b);
const dir = (p, a, b) => p[b].clone().sub(p[a]).normalize();
const mid = (p, a, b) => p[a].clone().add(p[b]).multiplyScalar(0.5);
const mixDir = (a, b, t) => { const v = a.clone().lerp(b, t); return v.lengthSq() < 1e-4 ? b.clone() : v.normalize(); };

// dims: hipW, hipY, spine, shW, shY, neck, upArm, foreArm, thigh, shin, ankle, foot (metres)
export function solve(perf, dims) {
  const p = perf.p;
  const o = {side: {}};
  const up = V(0, 1, 0);
  // trunk: pelvis and chest turn separately, so a twist at the waist survives
  const spine = mid(p, 11, 12).sub(mid(p, 23, 24));
  spine.z *= 0.7; // depth is the least certain axis
  spine.normalize();
  const hipX = dir(p, 24, 23);
  const shX = dir(p, 12, 11);
  o.pelvis = basis(hipX, mixDir(up, spine, 0.5));
  o.chest = basis(shX, spine);
  // head: ear line and nose
  const ears = dir(p, 8, 7);
  const nose = p[0].clone().sub(mid(p, 7, 8)).normalize();
  const headY = nose.clone().cross(ears).normalize();
  // the nose sits below the ear line, so a level head reads as tipped forward: take that out
  o.head = basis(ears, headY).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.3));
  o.head.slerp(o.chest, 0.15);

  o.hips = V();
  o.chestPos = V(0, dims.hipY, 0).applyQuaternion(o.pelvis);
  o.neckPos = o.chestPos.clone().add(V(0, dims.spine, 0).applyQuaternion(o.chest));

  const legs = perf.legs();
  const stand = dims.thigh + dims.shin;
  const sink = clamp(-perf.rise - 0.05, 0, 0.6) * (stand / 0.85);
  const bodyFwd = V(0, 0, 1).applyQuaternion(o.pelvis);
  for (const S of SIDES) {
    const a = (o.side[S.k] = {});
    const rest = V(S.s, 0, 0).applyQuaternion(o.chest);
    // arms: a joint out of frame relaxes to the side instead of flailing
    const hang = V(S.s * 0.22, -1, 0.05).normalize().applyQuaternion(o.chest);
    const seenE = ramp(0.2, 0.5, perf.vis[S.el]);
    const seenW = ramp(0.2, 0.5, perf.vis[S.wr]);
    a.upDir = mixDir(hang, dir(p, S.sh, S.el), seenE);
    a.foreDir = mixDir(a.upDir, dir(p, S.el, S.wr), seenE * seenW);
    const palm = mid(p, S.pk, S.ix).sub(p[S.wr]).normalize();
    a.handDir = mixDir(a.foreDir, palm, 0.6 * seenW);
    a.shoulder = o.chestPos.clone().add(V(S.s * dims.shW, dims.shY, 0).applyQuaternion(o.chest));
    a.upQ = between(rest, a.upDir).multiply(o.chest);
    a.foreQ = between(a.upDir, a.foreDir).multiply(a.upQ);
    a.handQ = between(a.foreDir, a.handDir).multiply(a.foreQ);

    // legs: copied when the camera sees them, otherwise planted feet with the knees bending as the shoulders drop
    a.hip = V(S.s * dims.hipW, 0, 0).applyQuaternion(o.pelvis);
    const h = clamp(stand * 0.992 - sink, stand * 0.45, stand);
    const reach = Math.min(stand * 0.998, Math.hypot(h, 0.05));
    const bend = Math.acos(clamp((dims.thigh ** 2 + reach ** 2 - dims.shin ** 2) / (2 * dims.thigh * reach), -1, 1));
    const ankle = V(S.s * 0.05, -h, 0).normalize();
    const side = ankle.clone().cross(bodyFwd).normalize();
    const ikThigh = ankle.clone().applyAxisAngle(side, bend);
    const ikShin = ankle.clone().multiplyScalar(reach).addScaledVector(ikThigh, -dims.thigh).normalize();
    a.thighDir = mixDir(ikThigh, dir(p, S.hip, S.kn), legs);
    a.shinDir = mixDir(ikShin, dir(p, S.kn, S.an), legs);
    const flat = V(S.s * 0.2, 0, 1).applyQuaternion(o.pelvis).setY(0).normalize();
    const seenFoot = dir(p, S.he, S.toe);
    seenFoot.y = seenFoot.y * 0.8 + 0.08;
    a.toeDir = mixDir(flat, seenFoot.normalize(), legs * ramp(0.4, 0.7, perf.vis[S.toe]));
    const down = V(0, -1, 0).applyQuaternion(o.pelvis);
    a.thighQ = between(down, a.thighDir).multiply(o.pelvis);
    a.shinQ = between(a.thighDir, a.shinDir).multiply(a.thighQ);
    a.knee = a.hip.clone().addScaledVector(a.thighDir, dims.thigh);
    a.ankle = a.knee.clone().addScaledVector(a.shinDir, dims.shin);
    const toeX = up.clone().cross(a.toeDir).normalize();
    a.footQ = basis(toeX, a.toeDir.clone().cross(toeX));
  }
  // stand the lowest sole (heel or toe) on the floor, then add the jump
  let low = Infinity;
  for (const {k} of SIDES) {
    for (const z of [-dims.foot * 0.3, dims.foot * 0.7]) {
      const sole = V(0, -dims.ankle, z).applyQuaternion(o.side[k].footQ).add(o.side[k].ankle);
      low = Math.min(low, sole.y);
    }
  }
  o.jump = Math.max(0, perf.rise - 0.06) * 1.15;
  o.root = V(perf.x, o.jump - low, 0);
  return o;
}

// Built-in motion for when nobody is in front of the camera. It writes the same message the tracker sends, so it goes
// through exactly the same filter and solver.
export function demoMessage(t) {
  const T = t % 14;
  const on = (a, b) => ramp(a, a + 0.45, T) * (1 - ramp(b - 0.45, b, T));
  const wave = on(0.4, 3.6);
  const star = on(3.8, 6.2);
  const squat = on(6.4, 8.4);
  const hop = T > 8.9 && T < 9.6 ? Math.sin(((T - 8.9) / 0.7) * Math.PI) : 0;
  const march = on(9.9, 13.6);
  const w = Array.from({length: 33}, () => V());
  const sway = Math.sin(t * 1.3) * 0.03;
  const lean = sway + star * Math.sin(t * 3) * 0.1;
  const at = (i, x, y, z) => w[i].set(x, y, z);
  const base = V(lean * 0.5, 0.5, squat * 0.16);
  at(0, base.x, 0.69, base.z + 0.15);
  at(7, base.x + 0.075, 0.72 + sway * 0.4, base.z + 0.03);
  at(8, base.x - 0.075, 0.72 - sway * 0.4, base.z + 0.03);
  const polar = (a, f) => V(Math.sin(a) * Math.cos(f), -Math.cos(a) * Math.cos(f), Math.sin(f)); // a: out from hanging, f: forward
  for (const S of SIDES) {
    const right = S.s < 0 ? 1 : 0;
    const beat = Math.sin(t * 5.2 + right * Math.PI);
    const sh = V(base.x + S.s * 0.18, 0.5 + S.s * lean * 0.5, base.z);
    const a1 = 0.2 + wave * right * 1.35 + star * 2.1;
    const a2 = 0.28 + wave * right * (2.5 + Math.sin(t * 8) * 0.4) + star * 2.5;
    const f1 = squat * 1.25 + march * beat * 0.6;
    const f2 = 0.12 + squat * 1.35 + march * (0.9 + beat * 0.45);
    const limb = (from, v, l) => from.clone().addScaledVector(v, l);
    const mir = (v) => v.setX(v.x * S.s);
    const el = limb(sh, mir(polar(a1, f1)), 0.28);
    const wr = limb(el, mir(polar(a2, f2)), 0.25);
    const ha = limb(wr, mir(polar(a2, f2)), 0.08);
    const lift = march * Math.max(0, -beat);
    const hip = V(S.s * 0.1, 0, 0);
    const kn = limb(hip, mir(polar(0.08 + star * 0.35, squat * 1.15 + lift * 1.2)), 0.42);
    const an = limb(kn, mir(polar(0.04 + star * 0.3, -squat * 0.75 - lift * 0.35)), 0.42);
    w[S.sh].copy(sh); w[S.el].copy(el); w[S.wr].copy(wr); w[S.ix].copy(ha); w[S.pk].copy(ha);
    w[S.hip].copy(hip); w[S.kn].copy(kn); w[S.an].copy(an);
    at(S.he, an.x, an.y - 0.06, an.z - 0.04);
    at(S.toe, an.x + S.s * 0.03, an.y - 0.07, an.z + 0.15);
  }
  const rise = hop * 0.42 - squat * 0.3;
  const x = Math.sin(t * 0.45) * 0.25;
  const image = w.map((q) => [0.5 + (x + q.x) * 0.5, 0.6 - q.y * 0.5 - rise * 0.5]);
  image[11][1] = image[12][1] = 0.35 - rise * 0.5;
  image[27][1] = image[28][1] = 1.02 - hop * 0.21;
  return {
    person: true, aspect: 1, image, world: w.map((q) => [q.x, -q.y, -q.z, 1]),
    calib: {midY: 0.35, ankleY: 1.02, torso: 0.25},
  };
}
