// The 3D stage. Python has already drawn the result. A physics simulation works out a
// natural fall, then the model is turned so that Python's result ends up on top.
// The animation therefore never changes the probabilities.
import { THREE, CANNON, RoomEnvironment, EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from './vendor/three-cannon.js';
import { COIN, DIE, FACE, makeCoin, makeDie, normalMap } from './models.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const DT = 1 / 240;

// ---------- physics: one natural fall, recorded frame by frame ----------
// `rain` = { height, gravity } starts it high up, already falling.
function fall(object, rain) {
  const isCoin = object === 'coin';
  for (let attempt = 0; attempt < 30; attempt++) {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -(rain ? rain.gravity : 21), 0) });
    world.solver.iterations = 25;
    world.defaultContactMaterial.friction = isCoin ? .25 : .35;
    world.defaultContactMaterial.restitution = isCoin ? .42 : .38;
    world.defaultContactMaterial.contactEquationStiffness = 1e8;
    const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);
    const body = new CANNON.Body({
      mass: 1, linearDamping: .02, angularDamping: isCoin ? .12 : .08,
      shape: isCoin ? new CANNON.Cylinder(COIN.radius, COIN.radius, COIN.thickness, 32) : new CANNON.Box(new CANNON.Vec3(DIE.half, DIE.half, DIE.half)),
    });
    body.position.set(0, 1.2, 0);
    if (isCoin) {
      body.quaternion.setFromEuler(rand(-.2, .2), rand(0, 6.28), rand(-.2, .2));
      body.velocity.set(rand(-.5, .5), rand(12.5, 14), rand(-.4, .4));
      const a = rand(0, 6.28), w = rand(17, 24);
      body.angularVelocity.set(Math.cos(a) * w, rand(-3, 3), Math.sin(a) * w);
    } else {
      body.quaternion.setFromEuler(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
      body.velocity.set(rand(-1.2, 1.2), rand(10.5, 12), rand(-.8, .8));
      body.angularVelocity.set(rand(-13, 13), rand(-9, 9), rand(-13, 13));
    }
    if (rain) {
      const a = rand(0, 6.28), w = rand(5, 15);
      body.position.y = rain.height * rand(.95, 1.15);
      body.velocity.set(rand(-1, 1), rand(-6, 0), rand(-1, 1));
      body.angularVelocity.set(Math.cos(a) * w, rand(-3, 3), Math.sin(a) * w);
    }
    world.addBody(body);
    const frames = [], impacts = [];
    let still = 0, touching = false, vy = 0;
    for (let step = 0; step < 9 / DT; step++) {
      vy = body.velocity.y;
      world.step(DT);
      const now = world.contacts.length > 0;
      if (now && !touching && vy < -.5) impacts.push({ t: step * DT, speed: -vy, x: body.position.x, z: body.position.z });
      touching = now;
      frames.push({ p: V(body.position.x, body.position.y, body.position.z), q: new THREE.Quaternion(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w) });
      still = body.velocity.length() < .12 && body.angularVelocity.length() < .25 ? still + 1 : 0;
      if (still > 12) break;
    }
    // Which side of the model is up, and is it lying flat?
    const last = frames[frames.length - 1], local = UP.clone().applyQuaternion(last.q.clone().invert());
    const axis = ['x', 'y', 'z'].reduce((a, b) => Math.abs(local[a]) > Math.abs(local[b]) ? a : b);
    const flat = Math.abs(local[axis]) > .985 && (!isCoin || axis === 'y');
    if (!flat || !impacts.length || Math.hypot(last.p.x, last.p.z) > 5) continue;
    const top = V(0, 0, 0); top[axis] = Math.sign(local[axis]);
    // ease the last hair's breadth so it rests exactly flat
    const settled = new THREE.Quaternion().setFromUnitVectors(top.clone().applyQuaternion(last.q), UP).multiply(last.q);
    const restY = isCoin ? COIN.thickness / 2 : DIE.half, from = last.p.clone(), q0 = last.q.clone();
    for (let i = 1; i <= 36; i++) {
      const k = i / 36, e = k * k * (3 - 2 * k);
      frames.push({ p: V(from.x, from.y + (restY - from.y) * e, from.z), q: q0.clone().slerp(settled, e) });
    }
    return { frames, impacts, top };
  }
  throw new Error('The throw did not settle');
}

// The turn, inside the model's own symmetry, that puts `result` on the side that ended on top.
function turnFor(result, top) {
  const want = V(...FACE[result]);
  return want.dot(top) < -.99
    ? new THREE.Quaternion().setFromAxisAngle(Math.abs(top.x) > .9 ? UP : V(1, 0, 0), Math.PI)
    : new THREE.Quaternion().setFromUnitVectors(want, top);
}
// Which side is really facing up
function topOf(object, q) {
  const height = side => V(...FACE[side]).applyQuaternion(q).y;
  return (object === 'coin' ? ['H', 'T'] : ['1', '2', '3', '4', '5', '6']).reduce((a, b) => height(a) > height(b) ? a : b);
}
// Direction from which the lettering of a coin reads upright
function readingAngle(q) {
  const text = V(0, 0, -1).applyQuaternion(q);
  return Math.atan2(-text.x, -text.z);
}
// Scattered landing places that do not overlap
function landingPlaces(n) {
  const R = Math.sqrt(n / .5), gap = 2.12;
  const pts = Array.from({ length: n }, () => { const a = rand(0, 6.28), r = R * Math.sqrt(Math.random()); return V(Math.cos(a) * r, 0, Math.sin(a) * r); });
  for (let round = 0; round < 400; round++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = pts[j].clone().sub(pts[i]), l = d.length() || .01;
      if (l < gap) { d.multiplyScalar((gap - l) / l * .52); pts[j].add(d); pts[i].sub(d); moved = true; }
    }
    if (!moved) break;
  }
  return { pts, reach: Math.max(...pts.map(p => p.length())) + 1 };
}

// ---------- sound, made in the browser ----------
let audio;
function clink(object, strength) {
  if (!audio) return;
  const t = audio.currentTime, out = audio.createGain();
  out.gain.value = Math.min(1, strength) * .32;
  out.connect(audio.destination);
  if (object === 'coin') {
    [2380, 3910, 5270, 7460, 9120].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f * rand(.99, 1.01);
      g.gain.setValueAtTime(.5 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(.0001, t + 1.1 / (i * .5 + 1));
      o.connect(g).connect(out); o.start(t); o.stop(t + 1.2);
    });
  }
  const n = audio.createBufferSource(), b = audio.createBuffer(1, 4800, audio.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (object === 'coin' ? 220 : 620));
  const f = audio.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = object === 'coin' ? 3200 : 620; f.Q.value = .8;
  n.buffer = b; n.connect(f).connect(out); n.start(t);
}

// ---------- the scene ----------
export async function createStage(host, onInspect) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.append(renderer.domElement);

  const scene = new THREE.Scene(), night = new THREE.Color('#04100c');
  scene.background = night;
  scene.fog = new THREE.Fog(night, 9, 24);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .42;
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 80);

  // floor: dark worn stone
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random() * 255 | 0, r = Math.random() ** 3 * 9 + .5;
    g.fillStyle = `rgba(${v},${v},${v},.16)`;
    g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, r, 0, 7); g.fill();
  }
  const bumps = normalMap(c, .4), rough = new THREE.CanvasTexture(c);
  for (const t of [bumps, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); }
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64),
    new THREE.MeshStandardMaterial({ color: '#16291f', normalMap: bumps, roughnessMap: rough, roughness: 1, metalness: .15 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);

  const rig = new THREE.Group();                                       // the lights turn with the camera, so no angle glares
  scene.add(rig);
  const key = new THREE.SpotLight('#ffe2b0', 440, 40, .36, .75, 2);
  key.position.set(-3.5, 12, 3.5); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .02;
  key.shadow.camera.near = 3; key.shadow.camera.far = 22;
  rig.add(key, key.target);
  const rim = new THREE.SpotLight('#4fe0a8', 260, 40, .5, 1, 2);
  rim.position.set(5, 5, -8); rig.add(rim, rim.target);
  const flash = new THREE.PointLight('#ffd58a', 0, 9, 2);
  scene.add(flash);

  // visible beam of light
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.5, 4.2, 13, 64, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float h; varying float f; void main(){ h=uv.y; vec4 p=modelViewMatrix*vec4(position,1.); f=abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz))); gl_Position=projectionMatrix*p; }',
    fragmentShader: 'varying float h; varying float f; void main(){ gl_FragColor=vec4(1.,.86,.62, pow(f,2.5)*.055*smoothstep(0.,.35,h)); }',
  }));
  beam.position.set(-1.75, 6, 1.75); beam.lookAt(-3.5, 12, 3.5); beam.rotateX(Math.PI / 2);
  rig.add(beam);

  // particles: floating motes, and dust or sparks thrown up by an impact
  function cloud(count, size, colour, additive) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3).fill(-50), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const d = document.createElement('canvas'); d.width = d.height = 64;
    const k = d.getContext('2d'), grad = k.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#fff'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    k.fillStyle = grad; k.fillRect(0, 0, 64, 64);
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: new THREE.CanvasTexture(d), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    points.frustumCulled = false; scene.add(points);
    return { geo, colour: new THREE.Color(colour), parts: [], count, next: 0 };
  }
  const motes = cloud(160, .045, '#ffe9c4'), dust = cloud(420, .34, '#7d8f83'), sparks = cloud(160, .06, '#ffc65c');
  for (let i = 0; i < motes.count; i++) {
    motes.geo.attributes.position.setXYZ(i, rand(-5, 5), rand(.1, 6), rand(-5, 4));
    const b = rand(.1, .55); motes.geo.attributes.color.setXYZ(i, b, b * .9, b * .7);
  }
  function burst(set, amount, make) {
    for (let i = 0; i < amount; i++) { set.parts[set.next] = make(); set.next = (set.next + 1) % set.count; }
  }
  function moveParts(set, dt, bright) {
    const pos = set.geo.attributes.position, col = set.geo.attributes.color;
    set.parts.forEach((p, i) => {
      if (!p) return;
      p.age += dt;
      const k = Math.max(0, 1 - p.age / p.life);
      p.v.multiplyScalar(Math.exp(-p.drag * dt)); p.v.y -= p.g * dt;
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < .02) { p.p.y = .02; p.v.y *= -.4; }
      pos.setXYZ(i, p.p.x, p.p.y, p.p.z);
      const b = k * k * bright; col.setXYZ(i, set.colour.r * b, set.colour.g * b, set.colour.b * b);
      if (!k) set.parts[i] = null;
    });
    pos.needsUpdate = col.needsUpdate = true;
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(.975, 1, 128), new THREE.MeshBasicMaterial({ color: '#ffd89a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .012; scene.add(ring);
  let ringAge = 9, shake = 0;

  const models = { coin: await makeCoin(), die: makeDie() };
  for (const m of Object.values(models)) { m.visible = false; scene.add(m); }
  // Many copies of each model for the rain, drawn together
  const MOST = 100, swarm = {};
  for (const [k, m] of Object.entries(models)) {
    swarm[k] = m.children.map(c => {
      const copy = new THREE.InstancedMesh(c.geometry, c.material, MOST);
      copy.castShadow = copy.receiveShadow = true; copy.frustumCulled = false; copy.visible = false;
      scene.add(copy);
      return copy;
    });
  }

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .38, .6, .88);
  composer.addPass(bloom); composer.addPass(new OutputPass());

  let wide = 1;
  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
    camera.aspect = w / h; wide = Math.max(1, 1.15 / camera.aspect); camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host); resize();

  // ---------- state ----------
  let current = 'coin', play = null, mode = 'hover', clock = 0;
  let drops = [], spin = V(0, 0, 0);
  const cam = { a: 0, r: 7.2, h: 2.1, look: V(0, 1.2, 0) };          // angle, distance, height
  let goal = { a: 0, r: 7.2, h: 2.1, look: V(0, 1.2, 0), speed: 2.5 };

  function hit(impact, first, cinematic, share = 1) {
    const s = Math.min(1, impact.speed / 12), at = V(impact.x, .05, impact.z);
    clink(current, s * Math.max(.3, share));
    if (!cinematic) return;
    burst(dust, Math.round(150 * s * share), () => {
      const a = rand(0, 6.28), v = rand(.6, 3.4) * s;
      return { p: at.clone().add(V(Math.cos(a) * .7, 0, Math.sin(a) * .7)), v: V(Math.cos(a) * v, rand(.1, 1.3) * s, Math.sin(a) * v), age: 0, life: rand(.7, 2), drag: 2.2, g: .25 };
    });
    if (current === 'coin') burst(sparks, Math.round(60 * s * share), () => {
      const a = rand(0, 6.28), v = rand(1.5, 6) * s;
      return { p: at.clone(), v: V(Math.cos(a) * v, rand(1, 5) * s, Math.sin(a) * v), age: 0, life: rand(.25, .8), drag: .6, g: 11 };
    });
    shake = Math.max(shake, .2 * s * share);
    flash.position.set(impact.x, .7, impact.z); flash.intensity = 11 * s * share;
    if (first) { ringAge = 0; ring.position.x = impact.x; ring.position.z = impact.z; }
  }

  function placeDrops(t) {
    const m = new THREE.Matrix4(), size = V(1, 1, 1);
    drops.forEach((d, n) => {
      const x = Math.max(0, Math.min((t - d.delay) / DT, d.frames.length - 1)), i = Math.floor(x), j = Math.min(i + 1, d.frames.length - 1);
      const p = d.frames[i].p.clone().lerp(d.frames[j].p, x - i).applyQuaternion(d.yaw).multiplyScalar(d.scale).add(d.offset);
      d.q = d.yaw.clone().multiply(d.frames[i].q.clone().slerp(d.frames[j].q, x - i)).multiply(d.turn);
      m.compose(p, d.q, size.setScalar(t < d.delay ? 0 : d.scale));
      for (const mesh of swarm[current]) mesh.setMatrixAt(n, m);
    });
    for (const mesh of swarm[current]) mesh.instanceMatrix.needsUpdate = true;
  }

  function advanceRain(dt) {
    const { cinematic, first, end, reach } = play;
    const slow = cinematic ? THREE.MathUtils.smoothstep(play.t, first - .15, first) * (1 - THREE.MathUtils.smoothstep(play.t, first + .25, first + .6)) : 0;
    const rate = cinematic ? 1 - slow * .6 : 2;
    play.t += dt * rate;
    placeDrops(play.t);
    for (const d of drops) {
      if (d.landed || play.t < d.delay + d.hit) continue;
      d.landed = true;
      hit({ speed: 5 + 5 * d.scale, x: d.place.x, z: d.place.z }, false, cinematic, 1 / Math.sqrt(drops.length));
    }
    if (play.t >= end) {
      mode = 'rest';
      const far = reach / .335;
      goal = { a: cam.a, r: far * .42, h: far * .9, look: V(Math.sin(cam.a) * reach * .16, 0, Math.cos(cam.a) * reach * .16), speed: cinematic ? 2.2 : 6 };
      play.done();
    }
    return dt * rate;
  }

  function advance(dt) {
    const m = models[current];
    if (mode === 'inspect') {                                          // held up, turned by the mouse
      m.position.lerp(V(0, 1.45, 0), 1 - Math.exp(-6 * dt));
      if (!dragging) { rotate(spin.x * dt, spin.y * dt); spin.multiplyScalar(Math.exp(-2.2 * dt)); }
      return dt;
    }
    if (mode === 'throw' && play.rain) return advanceRain(dt);
    if (mode === 'hover') {
      m.position.lerp(V(0, 1.25 + Math.sin(clock * 1.3) * .06, 0), 1 - Math.exp(-4 * dt));
      const spin = current === 'coin'
        ? new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - .12, 0, Math.sin(clock * .5) * -.7))
        : new THREE.Quaternion().setFromEuler(new THREE.Euler(.5, clock * .45, .2));
      m.quaternion.slerp(spin, 1 - Math.exp(-4 * dt));
      return dt;
    }
    if (mode !== 'throw') return dt;
    const { frames, impacts, cinematic } = play;
    if (play.wind < 1) {                                               // a small dip before release
      play.wind = Math.min(1, play.wind + dt / (cinematic ? .38 : .12));
      const e = play.wind * play.wind * (3 - 2 * play.wind);
      m.position.lerpVectors(play.p0, frames[0].p, e); m.position.y -= Math.sin(play.wind * Math.PI) * .45;
      m.quaternion.copy(play.q0).slerp(frames[0].q, e);
      return dt;
    }
    let rate = cinematic ? 1 : 2.2;
    if (cinematic) {                                                   // slow motion around the first impact
      const d = play.t - impacts[0].t;
      const slow = Math.min(THREE.MathUtils.smoothstep(d, -.26, -.12), 1 - THREE.MathUtils.smoothstep(d, .1, .3));
      rate = 1 - slow * .87;
    }
    play.t += dt * rate;
    while (play.hits < impacts.length && impacts[play.hits].t <= play.t) { hit(impacts[play.hits], play.hits === 0, cinematic); play.hits++; }
    const x = Math.min(play.t / DT, frames.length - 1), i = Math.floor(x), j = Math.min(i + 1, frames.length - 1);
    m.position.lerpVectors(frames[i].p, frames[j].p, x - i);
    m.quaternion.copy(frames[i].q).slerp(frames[j].q, x - i);
    if (cinematic) {
      const near = play.t > impacts[0].t - .3;
      goal = { a: play.a0 + (near ? .35 : 0), r: near ? 4.6 : 7.4, h: near ? .42 : .8, look: V(m.position.x, Math.max(.35, m.position.y * (near ? .8 : .92)), m.position.z), speed: near ? 5 : 6 };
    } else goal = { a: play.a0, r: 7.5, h: 3, look: V(m.position.x, Math.min(1.6, m.position.y * .6), m.position.z), speed: 6 };
    if (x >= frames.length - 1) {
      mode = 'rest';
      const a = current === 'coin' ? readingAngle(m.quaternion) : cam.a;   // stand where the lettering reads upright
      goal = { a, r: current === 'coin' ? 2.5 : 3.4, h: current === 'coin' ? 4.1 : 5, look: V(m.position.x + Math.sin(a) * .45, .1, m.position.z + Math.cos(a) * .45), speed: cinematic ? 2.6 : 7 };
      play.done();
    }
    return dt * rate;
  }

  function step(dt) {
    clock += dt;
    const simDt = advance(dt), k = 1 - Math.exp(-goal.speed * dt);
    cam.a += Math.atan2(Math.sin(goal.a - cam.a), Math.cos(goal.a - cam.a)) * k;
    cam.r += (goal.r - cam.r) * k; cam.h += (goal.h - cam.h) * k; cam.look.lerp(goal.look, k);
    camera.position.set(cam.look.x + Math.sin(cam.a) * cam.r * wide, cam.h * (mode === 'rest' ? wide : 1), cam.look.z + Math.cos(cam.a) * cam.r * wide);
    rig.rotation.y = cam.a;
    key.angle += ((drops.length ? .56 : .36) - key.angle) * (1 - Math.exp(-3 * dt));
    scene.fog.near = 9 + Math.max(0, Math.hypot(cam.r, cam.h) * wide - 8); scene.fog.far = scene.fog.near + 15;
    rim.intensity += ((mode === 'rest' || mode === 'inspect' ? 25 : 240) - rim.intensity) * (1 - Math.exp(-3 * dt));
    shake *= Math.exp(-5 * dt);
    camera.position.x += rand(-1, 1) * shake; camera.position.y = Math.max(.2, camera.position.y + rand(-1, 1) * shake);
    camera.lookAt(cam.look);
    moveParts(dust, simDt, .34); moveParts(sparks, simDt, 2.4);
    flash.intensity *= Math.exp(-7 * simDt);
    ringAge += simDt;
    ring.scale.setScalar(1 + ringAge * 9); ring.material.opacity = Math.max(0, .4 - ringAge * 1.3);
    const mp = motes.geo.attributes.position;
    for (let i = 0; i < motes.count; i++) mp.setY(i, (mp.getY(i) + simDt * .07) % 6);
    mp.needsUpdate = true;
    composer.render(dt);
  }
  // ---------- turning the coin or die with the mouse, finger or arrow keys ----------
  let dragging = false, px = 0, py = 0, moved = 0;
  function rotate(x, y) {                                              // around the screen's own axes
    const right = V(1, 0, 0).applyQuaternion(camera.quaternion), up = V(0, 1, 0).applyQuaternion(camera.quaternion);
    const q = new THREE.Quaternion().setFromAxisAngle(up, x).multiply(new THREE.Quaternion().setFromAxisAngle(right, y));
    models[current].quaternion.premultiply(q).normalize();
  }
  function turnBy(x, y) {
    if (drops.length) {                                                // after a rain: walk around the whole field
      const d = Math.hypot(goal.r, goal.h), e = Math.min(1.45, Math.max(.12, Math.atan2(goal.h, goal.r) + y * .6));
      goal = { ...goal, a: goal.a - x * .7, r: Math.cos(e) * d, h: Math.sin(e) * d, speed: 9 };
      return;
    }
    if (mode !== 'inspect') {
      mode = 'inspect'; spin.set(0, 0, 0);
      goal = { a: cam.a, r: 5, h: 1.9, look: V(0, 1.4, 0), speed: 4 };
      onInspect?.();
    }
    rotate(x, y);
  }
  host.addEventListener('pointerdown', e => {
    if (mode === 'throw' || e.button) return;
    dragging = true; px = e.clientX; py = e.clientY; moved = e.timeStamp; spin.set(0, 0, 0);
    host.setPointerCapture(e.pointerId); host.classList.add('dragging');
  });
  host.addEventListener('pointermove', e => {
    if (!dragging || mode === 'throw') return;
    const x = (e.clientX - px) * .009, y = (e.clientY - py) * .009, dt = Math.max(.008, (e.timeStamp - moved) / 1000);
    if (!x && !y) return;
    px = e.clientX; py = e.clientY; moved = e.timeStamp;
    turnBy(x, y);
    spin.lerp(V(x / dt, y / dt, 0).clampLength(0, 9), .5);
  });
  const release = e => { if (!dragging) return; dragging = false; host.classList.remove('dragging'); if (e.timeStamp - moved > 80) spin.set(0, 0, 0); };
  host.addEventListener('pointerup', release); host.addEventListener('pointercancel', release);
  host.addEventListener('wheel', e => {
    e.preventDefault();
    if (mode === 'throw') return;
    const d = Math.hypot(goal.r, goal.h), k = Math.min(24, Math.max(3.1, d * Math.exp(e.deltaY * .0012))) / d;
    goal = { ...goal, r: goal.r * k, h: goal.h * k, speed: 7 };
  }, { passive: false });
  host.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-.2, 0], ArrowRight: [.2, 0], ArrowUp: [0, -.2], ArrowDown: [0, .2] }[e.key];
    if (step && mode !== 'throw') { e.preventDefault(); turnBy(...step); }
  });

  function clearRain() {
    if (!drops.length) return;
    drops = [];
    for (const mesh of [...swarm.coin, ...swarm.die]) mesh.visible = false;
    models[current].visible = true; models[current].position.set(0, 1.4, 0);
  }

  let last = performance.now();
  renderer.setAnimationLoop(now => { const dt = Math.min(.05, (now - last) / 1000); last = now; if (dt > 0) step(dt); });

  return {
    models,
    show(object) {
      if (mode === 'throw') return;
      clearRain(); current = object;
      for (const [k, m] of Object.entries(models)) m.visible = k === object;
      models[object].position.set(0, 1.9, 0);
      mode = 'hover'; goal = { a: 0, r: 7.2, h: 2.1, look: V(0, 1.2, 0), speed: 2.5 };
    },
    throwTo(result, cinematic) {
      clearRain();
      const { frames, impacts, top } = fall(current), m = models[current];
      const turn = turnFor(result, top);
      for (const f of frames) f.q.multiply(turn);
      return new Promise(done => {
        play = { frames, impacts, cinematic, result, t: 0, hits: 0, wind: 0, p0: m.position.clone(), q0: m.quaternion.clone(), a0: cam.a, done };
        mode = 'throw';
      });
    },
    // Many at once. Every one has its own fall, landing place, start time and result.
    rain(results, cinematic) {
      clearRain();
      const n = results.length, { pts, reach } = landingPlaces(n), scale = Math.min(.85, 5.2 / reach);
      const kinds = Array.from({ length: Math.min(n, 18) }, () => fall(current, { height: 10 / scale, gravity: 21 / scale }));
      const spread = Math.min(2.2, .7 + n * .05);                      // seconds between the first and the last
      drops = [...results].map((result, i) => {
        const { frames, impacts, top } = kinds[i % kinds.length], last = frames[frames.length - 1], turn = turnFor(result, top);
        const angle = current === 'coin' ? rand(-.8, .8) - readingAngle(last.q.clone().multiply(turn)) : rand(0, 6.28);
        const yaw = new THREE.Quaternion().setFromAxisAngle(UP, angle), place = pts[i].clone().multiplyScalar(scale);
        const offset = place.clone().sub(V(last.p.x, 0, last.p.z).applyQuaternion(yaw).multiplyScalar(scale));
        return { result, frames, turn, yaw, scale, place, offset, delay: i ? Math.random() * spread : 0, hit: impacts[0].t };
      });
      models[current].visible = false;
      for (const mesh of swarm[current]) { mesh.count = n; mesh.visible = true; }
      const size = reach * scale;
      goal = { a: 0, r: 5 + size * 1.25, h: 1.6 + size * .45, look: V(0, 1.5, 0), speed: 4 };
      return new Promise(done => {
        play = { rain: true, cinematic, t: 0, reach: size, done, first: Math.min(...drops.map(d => d.delay + d.hit)), end: Math.max(...drops.map(d => d.delay + d.frames.length * DT)) };
        mode = 'throw';
        placeDrops(0);
      });
    },
    topSide: () => topOf(current, models[current].quaternion),
    rainTops: () => drops.map(d => topOf(current, d.q)).join(''),
    sound(on) { audio = on ? (audio || new AudioContext()) : null; audio?.resume(); },
    fall,
  };
}
