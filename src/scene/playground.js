// Plac zabaw w skali 1:1 (metry): huśtawka, zjeżdżalnia, karuzela, kopuła do wspinaczki, piaskownica.
import * as THREE from 'three';
import { patchMaterial, revealDepthMaterial } from './shaders.js';

export function buildPlayground() {
  const group = new THREE.Group();
  const metal = patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0xe2e4e8, metalness: 1, roughness: 0.18, clearcoat: 1 }), { sweep: 0.6 });
  const dark = patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x2a2b2f, metalness: 0.6, roughness: 0.4 }), { sweep: 0.3 });
  const depth = revealDepthMaterial();
  const add = (geo, mat = metal, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.customDepthMaterial = depth;
    parent.add(m);
    return m;
  };
  const tube = (a, b, r = 0.06, mat = metal, parent = group) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    const m = add(g, mat, parent);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
  };

  // nawierzchnia placu (bezpieczna, gumowa)
  const base = add(new THREE.BoxGeometry(22, 0.12, 16), dark);
  base.position.y = 0.06;
  // obrzeże
  const rim = new THREE.Shape();
  rim.moveTo(-11, -8); rim.lineTo(11, -8); rim.lineTo(11, 8); rim.lineTo(-11, 8); rim.lineTo(-11, -8);
  const hole = new THREE.Path();
  hole.moveTo(-10.8, -7.8); hole.lineTo(-10.8, 7.8); hole.lineTo(10.8, 7.8); hole.lineTo(10.8, -7.8); hole.lineTo(-10.8, -7.8);
  rim.holes.push(hole);
  const rimGeo = new THREE.ExtrudeGeometry(rim, { depth: 0.35, bevelEnabled: false });
  rimGeo.rotateX(-Math.PI / 2);
  add(rimGeo);

  // Huśtawka podwójna
  const swing = new THREE.Group();
  swing.position.set(-6, 0, -3.5);
  group.add(swing);
  const H = 2.4;
  for (const x of [-1.8, 1.8]) {
    tube([x, 0, -0.9], [x, H, 0], 0.07, metal, swing);
    tube([x, 0, 0.9], [x, H, 0], 0.07, metal, swing);
  }
  tube([-1.9, H, 0], [1.9, H, 0], 0.08, metal, swing);
  const seats = [];
  for (const x of [-0.8, 0.8]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, H, 0);
    swing.add(pivot);
    tube([-0.22, 0, 0], [-0.22, -1.8, 0], 0.015, metal, pivot);
    tube([0.22, 0, 0], [0.22, -1.8, 0], 0.015, metal, pivot);
    const seat = add(new THREE.BoxGeometry(0.5, 0.05, 0.22), dark, pivot);
    seat.position.y = -1.82;
    seats.push(pivot);
  }

  // Zjeżdżalnia z wieżą
  const slide = new THREE.Group();
  slide.position.set(4.5, 0, -3);
  group.add(slide);
  for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) tube([x, 0, z], [x, 2.9, z], 0.07, metal, slide);
  const deck = add(new THREE.BoxGeometry(1.8, 0.1, 1.8), dark, slide);
  deck.position.y = 1.5;
  const roof = add(new THREE.ConeGeometry(1.45, 0.9, 4), metal, slide);
  roof.position.y = 3.3;
  roof.rotation.y = Math.PI / 4;
  const chute = add(new THREE.BoxGeometry(0.7, 0.06, 3.4), metal, slide);
  chute.position.set(0, 0.8, 2.45);
  chute.rotation.x = Math.atan2(1.4, 3.1);
  for (let i = 0; i < 5; i++) tube([-0.35, 0.3 * i, -0.9 - 0.25 * i], [0.35, 0.3 * i, -0.9 - 0.25 * i], 0.03, metal, slide);
  tube([-0.35, 0, -0.9], [-0.35, 1.5, -2.1], 0.04, metal, slide);
  tube([0.35, 0, -0.9], [0.35, 1.5, -2.1], 0.04, metal, slide);

  // Karuzela
  const carousel = new THREE.Group();
  carousel.position.set(-5.5, 0, 4);
  group.add(carousel);
  const disc = add(new THREE.CylinderGeometry(1.4, 1.4, 0.12, 32), metal, carousel);
  disc.position.y = 0.35;
  const spin = new THREE.Group();
  carousel.add(spin);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    tube([Math.cos(a) * 1.25, 0.4, Math.sin(a) * 1.25], [Math.cos(a) * 0.2, 1.1, Math.sin(a) * 0.2], 0.035, metal, spin);
  }
  tube([0, 0.4, 0], [0, 1.15, 0], 0.06, metal, spin);
  spin.add(disc);

  // Kopuła do wspinaczki (siatka geodezyjna)
  const domeGeo = new THREE.IcosahedronGeometry(1.9, 1);
  const domeEdges = new THREE.EdgesGeometry(domeGeo);
  const pos = domeEdges.attributes.position;
  const dome = new THREE.Group();
  dome.position.set(3.5, 0, 4.2);
  group.add(dome);
  for (let i = 0; i < pos.count; i += 2) {
    const a = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const b = [pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)];
    if (a[1] < -0.05 || b[1] < -0.05) continue;
    tube(a, b, 0.035, metal, dome);
  }

  // Piaskownica
  const sandRim = add(new THREE.BoxGeometry(3.2, 0.3, 3.2), metal);
  sandRim.position.set(0, 0.15, 1.5);
  const sand = add(new THREE.BoxGeometry(2.9, 0.32, 2.9), dark);
  sand.position.set(0, 0.17, 1.5);

  // Ławki
  for (const [x, z, r] of [[-9.5, 0, Math.PI / 2], [9.5, 0, -Math.PI / 2]]) {
    const bench = add(new THREE.BoxGeometry(1.8, 0.08, 0.45), metal);
    bench.position.set(x, 0.45, z);
    bench.rotation.y = r;
    const back = add(new THREE.BoxGeometry(1.8, 0.4, 0.06), metal);
    back.position.set(x + (r > 0 ? -0.22 : 0.22), 0.75, z);
    back.rotation.y = r;
  }

  return {
    group,
    update(t) {
      seats[0].rotation.x = Math.sin(t * 1.6) * 0.55;
      seats[1].rotation.x = Math.sin(t * 1.6 + 1.9) * 0.4;
      spin.rotation.y = t * 0.5;
    },
  };
}
