import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {CAST, Character} from './characters.js';
import {createExplainer} from './explain.js';
import {Performer, demoMessage} from './kin.js';

const query = new URLSearchParams(location.search);
const KEYS = Object.keys(CAST);
const app = document.getElementById('app');
document.title = 'Body Double';
app.innerHTML = `
  <canvas id="stage" aria-label="3D characters copying your movement"></canvas>
  <header><h1>Body Double</h1><p id="state" role="status"></p></header>
  <figure id="cam" hidden><img alt="Your camera with the detected skeleton">
    <div id="pick-cam" hidden><label for="cams">Camera</label><select id="cams"></select></div></figure>
  <dl id="read" hidden><div><dt>Position</dt><dd id="r-pos"></dd></div><div><dt>Posture</dt><dd id="r-posture"></dd></div>
  <div><dt>Hands</dt><dd id="r-hands"></dd></div><div><dt>Tracking</dt><dd id="r-fps"></dd></div></dl>
  <nav aria-label="Character">${[...KEYS.map((k) => [k, CAST[k].name]), ['all', 'All three']]
    .map(([k, n], i) => `<button data-c="${k}"><kbd>${i + 1}</kbd>${n}</button>`).join('')}</nav>
  <aside id="how" aria-label="How it works" hidden></aside>
  <button id="how-tab" aria-expanded="false" aria-controls="how">How it works</button>`;
const $ = (s) => app.querySelector(s);

const explainer = createExplainer($('#how'));
let showHow = false;
function toggleHow(on = !showHow) {
  showHow = on;
  $('#how').hidden = !on;
  $('#how-tab').setAttribute('aria-expanded', on);
  $('#how-tab').textContent = on ? 'Close' : 'How it works';
  app.toggleAttribute('data-how', on);
  resize();
}
$('#how-tab').addEventListener('click', () => toggleHow());

// ---- stage
const renderer = new THREE.WebGLRenderer({canvas: $('#stage'), antialias: true, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const sun = new THREE.DirectionalLight('#fff4e2', 2.4);
sun.position.set(-2.2, 4.6, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {left: -3.4, right: 3.4, top: 3.2, bottom: -2, near: 0.5, far: 12});
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 5;
const rim = new THREE.DirectionalLight('#dfe8ff', 1.1);
rim.position.set(3, 2.5, -3);
scene.add(sun, rim, new THREE.HemisphereLight('#ffffff', '#d9c9b8', 0.9));
const backdrop = new THREE.Color('#8ccfc6');
const wanted = backdrop.clone();
scene.background = backdrop;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({color: '#1c2430', opacity: 0.26}));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
const look = new THREE.Vector3(0, 0.8, 0);
const orbit = {yaw: 0, pitch: 0.07};

const cast = KEYS.map((k) => new Character(k));
cast.forEach((c) => scene.add(c.root));
let pick;
function choose(k) {
  pick = app.dataset.pick = k;
  cast.forEach((c) => { c.root.visible = k === 'all' || c.key === k; });
  wanted.set(k === 'all' ? '#f3cf7a' : CAST[k].floor);
  app.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === k));
}
choose(KEYS.includes(query.get('c')) || query.get('c') === 'all' ? query.get('c') : 'coil');
backdrop.copy(wanted);

// ---- input: the tracker when it is running, the built-in motion when nobody is there
const perf = new Performer();
let live = null;
let last = null; // latest message, live or demo
let connected = false;
let lastSeen = -1e9;
let lastPush = 0;
let mode = '';
let problem = '';
async function listCameras() {
  const c = await (await fetch('cameras')).json();
  $('#pick-cam').hidden = c.fixed;
  $('#cams').replaceChildren(...c.cameras.map((k, i) => {
    const twin = c.cameras.filter((o) => o.name === k.name).length > 1;
    return new Option(twin ? `${k.name} (${i + 1})` : k.name, k.id, false, k.id === c.current);
  }));
  if (!c.cameras.length) $('#cams').append(new Option('No camera found', ''));
}
$('#cams').addEventListener('change', async (e) => {
  await fetch('select', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: e.target.value})});
  e.target.blur();
});
// plugging a camera in or out refreshes the list
navigator.mediaDevices?.addEventListener('devicechange', () => connected && setTimeout(listCameras, 800));
let shown = '';
function setMode(m) {
  if (m === mode && problem === shown) return;
  shown = problem;
  const who = (s) => s === 'live';
  if (mode && who(m) !== who(mode)) perf.reset();
  mode = m;
  $('#state').textContent = {live: 'Live: copying you', wait: 'Demo motion. Step into view of the camera to take over', off: 'Demo motion. Start the app to use your camera'}[m];
  if (m === 'wait' && problem) $('#state').textContent = `${problem}. Check it is plugged in and not used by another app, or choose another one`;
  $('#read').hidden = m !== 'live';
  app.dataset.mode = m;
}
if (location.protocol.startsWith('http')) {
  const es = new EventSource('pose');
  es.onopen = () => { connected = true; listCameras(); $('#cam img').src = 'camera?' + Date.now(); $('#cam').hidden = false; };
  es.onerror = () => { connected = false; $('#cam').hidden = true; };
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    problem = m.problem || '';
    $('#cam img').hidden = !!problem;
    if (!m.person) return;
    const now = performance.now();
    lastSeen = now;
    setMode('live');
    perf.push(m, Math.min(0.2, Math.max(0.005, (now - lastPush) / 1000)));
    lastPush = now;
    live = last = m;
    $('#r-pos').textContent = m.position;
    $('#r-posture').textContent = m.posture;
    $('#r-hands').textContent = m.hands ? 'Joined' : 'Apart';
    $('#r-fps').textContent = `${Math.round(m.fps)} fps`;
  };
}

// ---- view
function resize() {
  const w = innerWidth - (showHow && innerWidth > 1000 ? 420 : 0); // the open tab sits beside the stage
  const h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
let dist = 0;
function aim(dt) {
  const half = Math.tan((camera.fov / 2) * Math.PI / 180);
  const width = pick === 'all' ? 5.1 : 2.3; // metres that must stay in frame
  const want = Math.max(1.4 / half, width / 2 / half / camera.aspect);
  dist += (want - dist) * (dist ? 1 - Math.exp(-dt * 5) : 1);
  camera.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch), Math.sin(orbit.pitch), Math.cos(orbit.yaw) * Math.cos(orbit.pitch)).multiplyScalar(dist).add(look);
  camera.lookAt(look);
}
const canvas = $('#stage');
canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  orbit.yaw -= e.movementX * 0.006;
  orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.004, 0.01, 1.1);
});
canvas.addEventListener('dblclick', () => Object.assign(orbit, {yaw: 0, pitch: 0.07}));
app.querySelector('nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) choose(b.dataset.c); });
addEventListener('keydown', (e) => {
  const k = [...KEYS, 'all'][+e.key - 1];
  if (e.target.matches?.('select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (k) choose(k);
  if (e.key === 'i') toggleHow();
  if (e.key === 'h') app.classList.toggle('clean');
  if (e.key === 'f') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
});

function pose(dt, t) {
  cast.forEach((c, i) => { if (c.root.visible) c.update(perf, dt, t, pick === 'all' ? (i - 1) * 1.45 : 0); });
}
let demoT = 0;
function tick(dt, t) {
  if (performance.now() - lastSeen > 1500) {
    setMode(connected ? 'wait' : 'off');
    demoT += dt;
    last = demoMessage(demoT);
    perf.push(last, Math.max(dt, 0.005));
  }
  perf.step(dt);
  // three abreast share the floor, so each one drifts less
  const x = perf.x;
  if (pick === 'all') perf.x *= 0.3;
  pose(dt, t);
  perf.x = x;
  backdrop.lerp(wanted, 1 - Math.exp(-dt * 6));
  aim(dt);
  renderer.render(scene, camera);
  if (showHow) explainer.update(perf, last, pick, t);
}
// for checks: advance the page by hand and read back the numbers the models are posed from
window.bodyDouble = {demoMessage, cast, perf, orbit, choose, tick, toggleHow, get live() { return live; }, get mode() { return mode; }};
if (query.has('t')) {
  for (let i = 0; i < query.get('t') * 60; i++) { demoT = i / 60; perf.push(demoMessage(demoT), 1 / 60); perf.step(1 / 60); pose(1 / 60, demoT); }
  orbit.yaw = +(query.get('yaw') || 0);
  setMode('off'); aim(1); renderer.render(scene, camera);
  window.ready = true;
} else {
  let prev = performance.now();
  renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000)); prev = now; tick(dt, now / 1000); });
}
