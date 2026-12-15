// Realistyczny plac zabaw między blokami a garażami w czarno-srebrnej estetyce:
// ogrodzenie szczebelkowe z furtką, bezpieczna nawierzchnia, wieża ze zjeżdżalnią i drabinką,
// huśtawka podwójna, huśtawka ważka, karuzela, kopuła wspinaczkowa, piaskownica i ławki.
import * as THREE from 'three';
import { patchMaterial, revealDepthMaterial } from './shaders.js';

export function buildPlayground() {
  const group = new THREE.Group();
  const metal = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xe6eaf0, metalness: 0.96, roughness: 0.16, clearcoat: 0.95 }),
    { sweep: 0.7 }
  );
  const satin = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x9aa0aa, metalness: 0.85, roughness: 0.34, clearcoat: 0.4 }),
    { sweep: 0.45 }
  );
  const dark = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x22252c, metalness: 0.55, roughness: 0.58 }),
    { mode: 'concrete', sweep: 0.24 }
  );
  const depth = revealDepthMaterial();

  const add = (geo, mat = metal, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.customDepthMaterial = depth;
    parent.add(m);
    return m;
  };
  const tube = (a, b, r = 0.055, mat = metal, parent = group) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    const m = add(g, mat, parent);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
  };

  // Bezpieczna nawierzchnia + obrzeże
  const base = add(new THREE.BoxGeometry(22.4, 0.14, 16.4), dark);
  base.position.y = 0.07;

  // Ogrodzenie szczebelkowe wokół placu zabaw (z furtką wejściową od północy)
  const fenceH = 1.05;
  const hw = 11.1, hd = 8.1;
  // Górna i dolna poręcz ogrodzenia (z przerwą 2.4 m na wejście)
  const rails = [
    [-hw, -hd, -1.2, -hd],
    [1.2, -hd, hw, -hd],
    [-hw, hd, hw, hd],
    [-hw, -hd, -hw, hd],
    [hw, -hd, hw, hd],
  ];
  for (const [x1, z1, x2, z2] of rails) {
    tube([x1, fenceH, z1], [x2, fenceH, z2], 0.032, metal);
    tube([x1, 0.22, z1], [x2, 0.22, z2], 0.025, satin);
    const len = Math.hypot(x2 - x1, z2 - z1);
    const posts = Math.max(2, Math.round(len / 1.45));
    for (let i = 0; i <= posts; i++) {
      const f = i / posts;
      const px = x1 + (x2 - x1) * f;
      const pz = z1 + (z2 - z1) * f;
      const thick = i === 0 || i === posts ? 0.045 : 0.02;
      tube([px, 0.12, pz], [px, fenceH + (thick > 0.03 ? 0.06 : 0), pz], thick, thick > 0.03 ? metal : satin);
    }
  }

  // Huśtawka podwójna (z łańcuchami i profilowanymi siedziskami)
  const swing = new THREE.Group();
  swing.position.set(-6.2, 0.12, -3.4);
  group.add(swing);
  const H = 2.55;
  for (const x of [-1.95, 1.95]) {
    tube([x, 0, -1.0], [x, H, 0], 0.068, metal, swing);
    tube([x, 0, 1.0], [x, H, 0], 0.068, metal, swing);
    tube([x, 1.15, -0.56], [x, 1.15, 0.56], 0.04, satin, swing);
  }
  tube([-2.1, H, 0], [2.1, H, 0], 0.075, metal, swing);
  const seats = [];
  for (const x of [-0.85, 0.85]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, H, 0);
    swing.add(pivot);
    tube([-0.24, 0, 0], [-0.24, -1.9, 0], 0.014, metal, pivot);
    tube([0.24, 0, 0], [0.24, -1.9, 0], 0.014, metal, pivot);
    const seat = add(new THREE.BoxGeometry(0.56, 0.06, 0.24), dark, pivot);
    seat.position.y = -1.92;
    seats.push(pivot);
  }

  // Rozbudowana wieża wspinaczkowa ze zjeżdżalnią, barierkami i drabinką
  const slide = new THREE.Group();
  slide.position.set(4.8, 0.12, -2.8);
  group.add(slide);
  for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
    tube([x, 0, z], [x, 3.1, z], 0.068, metal, slide);
  }
  const deck = add(new THREE.BoxGeometry(2.0, 0.12, 2.0), dark, slide);
  deck.position.y = 1.6;
  // Barierki na podeście wieży
  for (const [a, b] of [
    [[-0.9, 2.35, -0.9], [-0.9, 2.35, 0.9]],
    [[0.9, 2.35, -0.9], [0.9, 2.35, 0.9]],
    [[-0.9, 2.35, -0.9], [-0.35, 2.35, -0.9]],
    [[0.35, 2.35, -0.9], [0.9, 2.35, -0.9]],
  ]) {
    tube(a, b, 0.035, metal, slide);
  }
  const roof = add(new THREE.ConeGeometry(1.62, 0.95, 4), satin, slide);
  roof.position.y = 3.55;
  roof.rotation.y = Math.PI / 4;
  // Ślizg z burtami bocznymi
  const chuteAngle = Math.atan2(1.5, 3.2);
  const chute = add(new THREE.BoxGeometry(0.72, 0.06, 3.55), metal, slide);
  chute.position.set(0, 0.85, 2.55);
  chute.rotation.x = chuteAngle;
  for (const side of [-0.38, 0.38]) {
    const rail = add(new THREE.BoxGeometry(0.06, 0.22, 3.55), satin, slide);
    rail.position.set(side, 0.94, 2.55);
    rail.rotation.x = chuteAngle;
  }
  // Drabinka wejściowa
  for (let i = 0; i < 6; i++) {
    tube([-0.38, 0.26 * i + 0.15, -0.95 - 0.22 * i], [0.38, 0.26 * i + 0.15, -0.95 - 0.22 * i], 0.028, metal, slide);
  }
  tube([-0.38, 0, -2.15], [-0.38, 1.65, -0.9], 0.04, metal, slide);
  tube([0.38, 0, -2.15], [0.38, 1.65, -0.9], 0.04, metal, slide);

  // Huśtawka ważka (bujana)
  const seesawBase = new THREE.Group();
  seesawBase.position.set(-0.4, 0.12, -3.8);
  group.add(seesawBase);
  tube([0, 0, -0.25], [0, 0.58, 0], 0.055, metal, seesawBase);
  tube([0, 0, 0.25], [0, 0.58, 0], 0.055, metal, seesawBase);
  const seesawBeam = new THREE.Group();
  seesawBeam.position.y = 0.58;
  seesawBase.add(seesawBeam);
  add(new THREE.BoxGeometry(3.4, 0.1, 0.22), metal, seesawBeam);
  for (const sx of [-1.45, 1.45]) {
    const sSeat = add(new THREE.BoxGeometry(0.42, 0.08, 0.28), dark, seesawBeam);
    sSeat.position.set(sx, 0.08, 0);
    tube([sx * 0.78, 0.05, 0], [sx * 0.78, 0.36, 0], 0.025, metal, seesawBeam);
    tube([sx * 0.78, 0.36, -0.16], [sx * 0.78, 0.36, 0.16], 0.022, metal, seesawBeam);
  }

  // Karuzela z poręczami
  const carousel = new THREE.Group();
  carousel.position.set(-5.8, 0.12, 3.8);
  group.add(carousel);
  const spin = new THREE.Group();
  carousel.add(spin);
  const disc = add(new THREE.CylinderGeometry(1.5, 1.5, 0.12, 32), satin, spin);
  disc.position.y = 0.32;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    tube([Math.cos(a) * 1.32, 0.36, Math.sin(a) * 1.32], [Math.cos(a) * 1.32, 1.05, Math.sin(a) * 1.32], 0.032, metal, spin);
    tube([Math.cos(a) * 1.32, 1.05, Math.sin(a) * 1.32], [Math.cos(a) * 0.25, 1.05, Math.sin(a) * 0.25], 0.032, metal, spin);
  }
  tube([0, 0.36, 0], [0, 1.12, 0], 0.065, metal, spin);
  const wheel = add(new THREE.TorusGeometry(0.32, 0.03, 8, 20), metal, spin);
  wheel.rotation.x = Math.PI / 2;
  wheel.position.y = 1.12;

  // Kopuła geodezyjna do wspinaczki
  const domeGeo = new THREE.IcosahedronGeometry(1.95, 1);
  const domeEdges = new THREE.EdgesGeometry(domeGeo);
  const pos = domeEdges.attributes.position;
  const dome = new THREE.Group();
  dome.position.set(4.2, 0.12, 3.9);
  group.add(dome);
  for (let i = 0; i < pos.count; i += 2) {
    const a = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const b = [pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)];
    if (a[1] < -0.05 || b[1] < -0.05) continue;
    tube(a, b, 0.034, metal, dome);
  }

  // Piaskownica z narożnymi siedziskami
  const sandRim = add(new THREE.BoxGeometry(3.4, 0.34, 3.4), satin);
  sandRim.position.set(-0.6, 0.27, 2.2);
  const sand = add(new THREE.BoxGeometry(3.0, 0.36, 3.0), dark);
  sand.position.set(-0.6, 0.29, 2.2);
  for (const [cx, cz] of [[-1.55, 0.65], [1.55, 0.65], [-1.55, 3.75], [1.55, 3.75]]) {
    const corner = add(new THREE.BoxGeometry(0.6, 0.08, 0.6), metal);
    corner.position.set(-0.6 + cx * 0.85, 0.48, cz);
  }

  // Ławki parkowe z podłokietnikami i koszem
  for (const [x, z, r] of [[-9.4, 0.2, Math.PI / 2], [9.4, 0.2, -Math.PI / 2]]) {
    const bench = new THREE.Group();
    bench.position.set(x, 0.12, z);
    bench.rotation.y = r;
    group.add(bench);
    const seat = add(new THREE.BoxGeometry(1.9, 0.07, 0.48), metal, bench);
    seat.position.y = 0.46;
    const back = add(new THREE.BoxGeometry(1.9, 0.38, 0.06), satin, bench);
    back.position.set(0, 0.78, -0.22);
    for (const lx of [-0.82, 0.82]) {
      const leg = add(new THREE.BoxGeometry(0.08, 0.62, 0.44), dark, bench);
      leg.position.set(lx, 0.31, 0);
    }
  }

  return {
    group,
    update(t) {
      seats[0].rotation.x = Math.sin(t * 1.55) * 0.52;
      seats[1].rotation.x = Math.sin(t * 1.55 + 1.9) * 0.38;
      seesawBeam.rotation.z = Math.sin(t * 1.25) * 0.19;
      spin.rotation.y = t * 0.45;
    },
  };
}
