// The coin and the die: geometry, engraved textures and materials.
import { THREE, RoundedBoxGeometry } from './vendor/three-cannon.js';

export const COIN = { radius: 1, thickness: 0.15 };
export const DIE = { half: 0.7 };
// Which way each result points on the untouched model. Opposite die faces add to 7.
export const FACE = {
  H: [0, 1, 0], T: [0, -1, 0],
  1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0],
};

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function texture(c, colour) {
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Turns a greyscale height picture into a normal map, so light catches the engraving.
export function normalMap(source, strength) {
  const s = source.width, h = source.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, g] = canvas(s), out = g.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i] = (dx / l * .5 + .5) * 255;
    out.data[i + 1] = (dy / l * .5 + .5) * 255;
    out.data[i + 2] = (1 / l * .5 + .5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return texture(c);
}

function ringText(g, text, radius, centre, size, flip) {
  g.font = `800 ${size}px Archivo, sans-serif`;
  const gap = size * .16, widths = [...text].map(ch => g.measureText(ch).width + gap);
  let a = centre - (flip ? -1 : 1) * widths.reduce((x, y) => x + y, 0) / radius / 2;
  [...text].forEach((ch, i) => {
    const step = widths[i] / radius * (flip ? -1 : 1);
    a += step / 2;
    g.save();
    g.rotate(a);
    g.translate(0, -radius);
    if (flip) g.rotate(Math.PI);
    g.fillText(ch, 0, 0);
    g.restore();
    a += step / 2;
  });
}

// An original rupee-style design, not a copy of an issued coin.
function coinFace(side) {
  const S = 1024, [c, g] = canvas(S);
  g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.strokeStyle = '#ddd'; g.lineWidth = 9;
  g.beginPath(); g.arc(0, 0, 352, 0, 7); g.stroke();
  g.fillStyle = '#ddd';
  for (let i = 0; i < 90; i++) {
    const a = i / 90 * Math.PI * 2;
    g.beginPath(); g.arc(Math.cos(a) * 490, Math.sin(a) * 490, 7, 0, 7); g.fill();
  }
  g.fillStyle = '#fff';
  ringText(g, side === 'H' ? 'HEADS' : 'TAILS', 420, 0, 92);
  ringText(g, side === 'H' ? 'PROBABILITY' : 'STATISTICS', 420, Math.PI, 58, true);
  if (side === 'H') {
    g.save(); g.rotate(-.62);
    const [m, k] = canvas(700);
    k.fillStyle = '#fff'; k.beginPath(); k.arc(350, 350, 240, 0, 7); k.fill();
    k.globalCompositeOperation = 'destination-out';
    k.beginPath(); k.arc(430, 350, 200, 0, 7); k.fill();
    g.drawImage(m, -350, -350);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 38 : 98, a = i * Math.PI / 5 + Math.PI;
      g.lineTo(108 + Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill(); g.restore();
  } else {
    g.font = '900 400px Archivo, sans-serif'; g.fillText('1', 0, -36);
    g.font = '800 84px Archivo, sans-serif'; g.fillText('RUPEE', 0, 206);
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {            // wheat ears
      const a = Math.PI / 2 - s * (.75 + i * .17);
      for (const lean of [-.5, .5]) {
        g.save();
        g.translate(Math.cos(a) * (278 + lean * 34), Math.sin(a) * (278 + lean * 34));
        g.rotate(a + s * -Math.PI / 2 + lean * 1.1);
        g.beginPath(); g.ellipse(0, 0, 30, 11, 0, 0, 7); g.fill(); g.restore();
      }
    }
  }
  // soften edges so the relief looks struck, not cut out
  const [soft, sg] = canvas(S);
  sg.filter = 'blur(2.5px)'; sg.drawImage(c, 0, 0);
  // colour: steel centre in a brass ring, darker in the recesses
  const [col, p] = canvas(S);
  p.fillStyle = '#d9a441'; p.fillRect(0, 0, S, S);
  p.fillStyle = '#d5d8d6'; p.beginPath(); p.arc(S / 2, S / 2, 352, 0, 7); p.fill();
  p.globalCompositeOperation = 'multiply';
  p.filter = 'brightness(1.15)'; p.drawImage(soft, 0, 0);
  return { map: texture(col, true), normalMap: normalMap(soft, 5) };
}

export function makeCoin() {
  const coin = new THREE.Group(), { radius: R, thickness: T } = COIN, h = T / 2;
  const profile = [[.925, -h + .022], [.94, -h], [.985, -h], [1, -h + .018], [1, h - .018], [.985, h], [.94, h], [.925, h - .022]]
    .map(([x, y]) => new THREE.Vector2(x * R, y));
  const rim = new THREE.LatheGeometry(profile, 280), pos = rim.attributes.position;
  for (let i = 0; i < pos.count; i++) {                               // reeded edge
    const band = i % profile.length, seg = Math.floor(i / profile.length);
    if ((band === 3 || band === 4) && seg % 2) { pos.setX(i, pos.getX(i) * .985); pos.setZ(i, pos.getZ(i) * .985); }
  }
  rim.computeVertexNormals();
  coin.add(new THREE.Mesh(rim, new THREE.MeshStandardMaterial({ color: '#c9943a', metalness: 1, roughness: .3, side: THREE.DoubleSide })));
  for (const side of ['H', 'T']) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(.93 * R, 96),
      new THREE.MeshStandardMaterial({ ...coinFace(side), metalness: 1, roughness: .34 }));
    const s = side === 'H' ? 1 : -1;
    face.rotation.x = -s * Math.PI / 2;
    face.position.y = s * (h - .02);
    coin.add(face);
  }
  coin.traverse(o => { o.castShadow = o.receiveShadow = true; });
  return coin;
}

export function makeDie() {
  const spots = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]],
    5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
  const materials = [3, 4, 1, 6, 2, 5].map(n => {                     // +x -x +y -y +z -z
    const S = 512, [col, p] = canvas(S), [hgt, g] = canvas(S);
    p.fillStyle = '#8c0a14'; p.fillRect(0, 0, S, S);
    g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
    for (const [x, y] of spots[n]) {
      const cx = S / 2 + x * 122, cy = S / 2 + y * 122, r = n === 1 ? 62 : 46;
      p.fillStyle = '#fff6e6'; p.beginPath(); p.arc(cx, cy, r, 0, 7); p.fill();
      const bowl = g.createRadialGradient(cx, cy, 0, cx, cy, r + 5);
      bowl.addColorStop(0, '#000'); bowl.addColorStop(.6, '#444'); bowl.addColorStop(1, '#fff');
      g.fillStyle = bowl; g.beginPath(); g.arc(cx, cy, r + 5, 0, 7); g.fill();
    }
    return new THREE.MeshPhysicalMaterial({ map: texture(col, true), normalMap: normalMap(hgt, 9), roughness: .32, clearcoat: .5, clearcoatRoughness: .2 });
  });
  const s = DIE.half * 2;
  const die = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 6, .15), materials);
  die.castShadow = die.receiveShadow = true;
  return die;
}
