// The "How it works" tab. Every number in it is read from the same landmarks and pose that move the characters.
import {CAST} from './characters.js';

const JOINTS = { // name: [from, joint, to] as MediaPipe landmark numbers
  'Left elbow': [11, 13, 15], 'Right elbow': [12, 14, 16],
  'Left shoulder': [13, 11, 23], 'Right shoulder': [14, 12, 24],
  'Left knee': [23, 25, 27], 'Right knee': [24, 26, 28],
};
const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [15, 19], [16, 20],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], [7, 8], [0, 7], [0, 8]];
const UP = 0.2, DOWN = -0.35; // the same limits as tracking.py, in torso lengths
const f2 = (n) => (n <= -0.005 ? '−' : '') + Math.abs(n).toFixed(2);
const vec = (v) => `(${f2(v.x)}, ${f2(v.y)}, ${f2(v.z)})`;

export function createExplainer(host) {
  host.innerHTML = `
    <h2>How it works</h2>
    <p>The computer only sees pixels. Five steps turn them into movement, many times a second. Move and watch the numbers.</p>
    <section><h3><b>1</b>Find the body</h3>
      <p>MediaPipe Pose, a neural network trained on many pictures of people, finds <strong>33 points</strong> on the body in each camera frame.</p>
      <canvas width="720" height="520" role="img" aria-label="Live skeleton with the chosen joint highlighted"></canvas></section>
    <section><h3><b>2</b>Read each point in 3D</h3>
      <p>Each point has x (sideways), y (up) and z (towards you), in metres from the hips. Depth is a guess from one camera, so z is the least exact.</p>
      <table><tbody></tbody></table></section>
    <section><h3><b>3</b>Work out the angle</h3>
      <label>Joint <select>${Object.keys(JOINTS).map((j) => `<option>${j}</option>`).join('')}</select></label>
      <p>Three points make two arrows, <i>a</i> and <i>b</i>, that start at the joint. The dot product gives the angle between them.</p>
      <pre></pre></section>
    <section><h3><b>4</b>Recognise a gesture</h3>
      <p>Shoulder height is compared with your standing height, measured in torso lengths so distance from the camera matters less.</p>
      <div class="meter"><i></i><span style="bottom:78%">Jump, above +0.20</span><span style="bottom:8%">Crouch, below −0.35</span></div>
      <p class="verdict"></p></section>
    <section><h3><b>5</b>Move the character</h3>
      <p>The character copies the <strong>direction</strong> of your bones and keeps its own bone <strong>lengths</strong>. That is why short Moss and tall Juno can make the same pose.</p>
      <p class="bones"></p>
      <p>A filter removes camera shake: strong when you are still, light when you move fast.</p></section>
    <p>The pose network is the AI here. Steps 3 to 5 are ordinary maths.</p>`;
  const $ = (s) => host.querySelector(s);
  const g = $('canvas').getContext('2d');
  let due = 0;

  function skeleton(p, trio) {
    const X = (i) => 360 + p[i].x * 290;
    const Y = (i) => 258 - p[i].y * 270;
    g.clearRect(0, 0, 720, 520);
    g.lineCap = 'round';
    const line = (a, b, color, w) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(X(a), Y(a)); g.lineTo(X(b), Y(b)); g.stroke(); };
    for (const [a, b] of BONES) line(a, b, '#8d97a5', 5);
    line(trio[1], trio[0], '#ffb14a', 10);
    line(trio[1], trio[2], '#7df3e1', 10);
    for (let i = 0; i < 33; i++) {
      const on = trio.includes(i);
      g.fillStyle = on ? '#ffffff' : '#c9d0d9';
      g.beginPath(); g.arc(X(i), Y(i), on ? 11 : 5, 0, 7); g.fill();
    }
    g.font = '600 24px Inter, sans-serif';
    g.textAlign = 'center';
    for (const i of trio) g.fillText(i, X(i) + (p[i].x < 0 ? -30 : 30), Y(i) + 34);
  }

  return {
    update(perf, msg, character, now) {
      if (!perf.p || !msg || now < due) return;
      due = now + 0.1; // ten times a second: fast enough to feel live, slow enough to read
      const p = perf.p;
      const trio = JOINTS[$('select').value];
      skeleton(p, trio);
      const role = ['start', 'joint', 'end'];
      $('tbody').innerHTML = '<tr><th>Point</th><th>x</th><th>y</th><th>z</th></tr>'
        + trio.map((i, n) => `<tr><td>${i} (${role[n]})</td><td>${f2(p[i].x)}</td><td>${f2(p[i].y)}</td><td>${f2(p[i].z)}</td></tr>`).join('');
      const a = p[trio[0]].clone().sub(p[trio[1]]);
      const b = p[trio[2]].clone().sub(p[trio[1]]);
      const cos = Math.max(-1, Math.min(1, a.dot(b) / (a.length() * b.length() || 1)));
      $('pre').innerHTML = `<em>a</em> = ${vec(a)}\n<u>b</u> = ${vec(b)}\n\ncos θ = a·b / (|a| × |b|)\n      = ${f2(a.dot(b))} / (${f2(a.length())} × ${f2(b.length())})\n      = ${f2(cos)}\n\n<strong>θ = ${Math.round(Math.acos(cos) * 57.2958)}°</strong>`;
      const c = msg.calib;
      const rise = c ? (c.midY - (msg.image[11][1] + msg.image[12][1]) / 2) / c.torso : 0;
      $('.meter i').style.bottom = `${Math.max(2, Math.min(96, 50 + rise * 70))}%`;
      $('.verdict').innerHTML = c ? `Shoulders ${rise >= 0.005 ? '+' : ''}${f2(rise)} torso lengths: <strong>${rise > UP ? 'Jumping' : rise < DOWN ? 'Crouching' : 'Standing'}</strong>` : 'Stand upright for a moment to calibrate.';
      const you = p[11].distanceTo(p[13]);
      const who = character === 'all' ? Object.values(CAST) : [CAST[character]];
      $('.bones').innerHTML = `Left upper arm: you ${Math.round(you * 100)} cm, ` + who.map((k) => `${k.name} ${Math.round(k.dims.upArm * 100)} cm`).join(', ') + '.';
    },
  };
}
