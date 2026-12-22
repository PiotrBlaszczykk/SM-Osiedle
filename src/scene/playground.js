// Prawdziwy otwarty trawiasty plac zabaw i skwer osiedlowy w Lasowicach Wielkich
// (odtworzony 1:1 wg Ortofotomapy GUGiK grid_orto_pg.png oraz Google Street View sv_gap_dc.png):
// - BRAK sztucznej prostokątnej maty gumowej i sztucznego prostokątnego płotka;
// - Urządzenia rozmieszczone bezpośrednio na otwartym trawniku między alejkami w kształcie litery V a 5-odcinkowym żywopłotem:
//   1. Kwadratowa piaskownica [26.8, 42.5] z obrzeżem, narożnymi siedziskami i usypanym jasnym piaskiem;
//   2. Podwójna huśtawka na stalowym stelażu A [15.8, 38.2] pod wierzbami płaczącymi (widoczna w prześwicie na Street View!);
//   3. Zestaw zabawowy z wieżą, daszkiem dwuspadowym, drabinką i stalowym ślizgiem [19.8, 36.8] (widoczny obok huśtawki!);
//   4. Huśtawka ważka [31.8, 46.8] na płd.-wsch. od piaskownicy + bujak sprężynowy [23.2, 44.2];
//   5. Klasyczna 4-ramienna karuzela tarczowa [-11.5, 34.5] oraz drabinka łukowa [-7.8, 42.2] w części środkowo-zachodniej;
//   6. Klasyczny osiedlowy trzepak stalowy [-29.2, 36.2] i suszarki na pranie [-33.4, 34.8] w części zachodniej;
//   7. Ławki parkowe z listewkami oraz kwadratowe kosze na śmieci wzdłuż alejek.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, revealDepthMaterial } from './shaders.js';

export function buildPlayground() {
  const group = new THREE.Group();
  const depth = revealDepthMaterial();

  const chrome = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xe8ecf4, metalness: 0.95, roughness: 0.17, clearcoat: 0.92 }),
    { sweep: 0.72 }
  );
  const satin = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xa0a7b4, metalness: 0.84, roughness: 0.34, clearcoat: 0.4 }),
    { sweep: 0.46 }
  );
  const timber = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x505560, metalness: 0.48, roughness: 0.66 }),
    { sweep: 0.30, aoHeight: 0.6 }
  );
  const dark = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x20232a, metalness: 0.58, roughness: 0.56 }),
    { sweep: 0.24 }
  );
  const sandMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: 0x8f959f, roughness: 0.92, metalness: 0.14 }),
    { mode: 'sand', sweep: 0.22, rim: 0.6 }
  );

  const add = (geo, mat = chrome, parent = group, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    if (cast) m.customDepthMaterial = depth;
    parent.add(m);
    return m;
  };

  const tube = (a, b, r = 0.048, mat = chrome, parent = group) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    const m = add(g, mat, parent);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
  };

  const ROT = -0.188; // kąt osi osiedla (~10.8 st.)

  // ---------- 1. KWADRATOWA PIASKOWNICA NA WSCHODNIM TRAWNIKU [26.8, 42.5] ----------
  {
    const sb = new THREE.Group();
    sb.position.set(26.8, 0.10, 42.5);
    sb.rotation.y = ROT;
    group.add(sb);

    const W = 3.85;
    const bT = 0.18, bH = 0.30;
    // 4 drewniano-betonowe belki obrzeża
    for (const sgn of [-1, 1]) {
      const h1 = add(new THREE.BoxGeometry(W, bH, bT), timber, sb);
      h1.position.set(0, bH / 2, sgn * (W / 2 - bT / 2));
      const h2 = add(new THREE.BoxGeometry(bT, bH, W - bT * 2), timber, sb);
      h2.position.set(sgn * (W / 2 - bT / 2), bH / 2, 0);
    }
    // Jasny piasek z delikatnym kopczykiem pośrodku (wyraźny jasny kwadrat na grid_orto_pg.png!)
    const sandBox = add(new THREE.BoxGeometry(W - bT * 2, 0.22, W - bT * 2), sandMat, sb, false);
    sandBox.position.y = 0.11;
    const mound = add(new THREE.CylinderGeometry(0.55, 1.35, 0.14, 16), sandMat, sb, false);
    mound.position.set(0.25, 0.23, -0.15);

    // Narożne deski do siedzenia
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const seat = add(new THREE.BoxGeometry(0.68, 0.05, 0.68), satin, sb);
      seat.position.set(sx * (W / 2 - 0.32), bH + 0.025, sz * (W / 2 - 0.32));
    }
  }

  // ---------- 2. PODWÓJNA HUŚTAWKA NA STELAŻU 'A' POD WIERZBAMI [15.8, 38.2] (sv_gap_dc.png!) ----------
  const swingSeats = [];
  {
    const sw = new THREE.Group();
    sw.position.set(15.8, 0.10, 38.2);
    sw.rotation.y = ROT + 0.08;
    group.add(sw);

    // Wydeptany owal ziemi/piasku pod huśtawką (widoczny na Ortofotomapie!)
    const worn = add(new THREE.CylinderGeometry(2.1, 2.2, 0.03, 20), sandMat, sw, false);
    worn.scale.set(1.1, 1, 0.72);
    worn.position.y = 0.015;

    const H = 2.48;
    for (const x of [-1.85, 1.85]) {
      tube([x, 0, -0.98], [x, H, 0], 0.055, satin, sw);
      tube([x, 0, 0.98], [x, H, 0], 0.055, satin, sw);
      tube([x, 1.12, -0.54], [x, 1.12, 0.54], 0.036, chrome, sw);
    }
    tube([-2.0, H, 0], [2.0, H, 0], 0.064, chrome, sw);

    for (const [x, cradle] of [[-0.78, false], [0.78, true]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, H, 0);
      sw.add(pivot);
      tube([-0.22, 0, 0], [-0.22, -1.82, 0], 0.013, chrome, pivot);
      tube([0.22, 0, 0], [0.22, -1.82, 0], 0.013, chrome, pivot);
      const seat = add(new THREE.BoxGeometry(0.50, 0.05, 0.24), dark, pivot);
      seat.position.y = -1.84;
      if (cradle) {
        // Siedzisko kubełkowe dla młodszych dzieci z barierką
        const guard = add(new THREE.BoxGeometry(0.48, 0.22, 0.30), satin, pivot);
        guard.position.y = -1.72;
      }
      swingSeats.push(pivot);
    }
  }

  // ---------- 3. WIEŻA ZE ZJEŻDŻALNIĄ I DRABINKĄ 'A' [19.8, 36.8] (sv_gap_dc.png + grid_orto_pg.png!) ----------
  {
    const tw = new THREE.Group();
    tw.position.set(19.8, 0.10, 36.8);
    tw.rotation.y = ROT - 0.12;
    group.add(tw);

    const worn = add(new THREE.CylinderGeometry(1.9, 2.0, 0.03, 18), sandMat, tw, false);
    worn.position.set(0, 0.015, 1.4);

    // 4 słupy nośne wieży + podest na wys. 1.45 m
    for (const [x, z] of [[-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]]) {
      tube([x, 0, z], [x, 2.85, z], 0.058, timber, tw);
    }
    const deck = add(new THREE.BoxGeometry(1.56, 0.10, 1.56), timber, tw);
    deck.position.y = 1.45;

    // Barierki szczebelkowe na podeście
    for (const side of [-0.72, 0.72]) {
      tube([side, 2.15, -0.72], [side, 2.15, 0.72], 0.03, chrome, tw);
      for (let s = -0.52; s <= 0.52; s += 0.26) {
        tube([side, 1.5, s], [side, 2.15, s], 0.018, satin, tw);
      }
    }
    // Dwuspadowy daszek nad wieżą
    for (const sgn of [-1, 1]) {
      const slope = add(new THREE.BoxGeometry(1.85, 0.06, 1.12), satin, tw);
      slope.position.set(0, 3.06, sgn * 0.44);
      slope.rotation.x = sgn * 0.46;
    }
    // Połyskujący stalowy ślizg z burtami i wypłaszczeniem na końcu
    const ang = Math.atan2(1.38, 2.75);
    const chute = add(new THREE.BoxGeometry(0.62, 0.05, 3.05), chrome, tw);
    chute.position.set(0, 0.76, 2.08);
    chute.rotation.x = ang;
    for (const s of [-0.32, 0.32]) {
      const wall = add(new THREE.BoxGeometry(0.045, 0.18, 3.05), satin, tw);
      wall.position.set(s, 0.84, 2.08);
      wall.rotation.x = ang;
    }
    const runout = add(new THREE.BoxGeometry(0.62, 0.05, 0.55), chrome, tw);
    runout.position.set(0, 0.20, 3.58);

    // Jasny stelaż 'A' bocznej drabinki/przeplotni (dokładnie biały trójkąt widoczny po prawej na sv_gap_dc.png!)
    tube([0.72, 2.15, 0], [2.45, 2.15, 0], 0.042, chrome, tw);
    tube([2.45, 0, -0.78], [2.45, 2.18, 0], 0.048, chrome, tw);
    tube([2.45, 0, 0.78], [2.45, 2.18, 0], 0.048, chrome, tw);
    for (let r = 1.05; r <= 2.25; r += 0.30) {
      tube([r, 2.15, -0.26], [r, 2.15, 0.26], 0.022, chrome, tw);
    }

    // Schodki / drabinka wejściowa od północy
    tube([-0.34, 0, -1.78], [-0.34, 1.50, -0.72], 0.036, chrome, tw);
    tube([0.34, 0, -1.78], [0.34, 1.50, -0.72], 0.036, chrome, tw);
    for (let i = 0; i < 5; i++) {
      const f = (i + 0.6) / 5.4;
      tube([-0.34, f * 1.45, -1.78 + f * 1.04], [0.34, f * 1.45, -1.78 + f * 1.04], 0.024, satin, tw);
    }
  }

  // ---------- 4. HUŚTAWKA WAŻKA [31.8, 46.8] + BUJAK SPRĘŻYNOWY [23.2, 44.2] ----------
  let seesawBeam = null;
  {
    const ss = new THREE.Group();
    ss.position.set(31.8, 0.10, 46.8);
    ss.rotation.y = ROT + 0.35;
    group.add(ss);

    tube([0, 0, -0.24], [0, 0.56, 0], 0.048, satin, ss);
    tube([0, 0, 0.24], [0, 0.56, 0], 0.048, satin, ss);
    seesawBeam = new THREE.Group();
    seesawBeam.position.y = 0.56;
    ss.add(seesawBeam);
    add(new THREE.BoxGeometry(3.25, 0.08, 0.18), chrome, seesawBeam);
    for (const sx of [-1.38, 1.38]) {
      const seat = add(new THREE.BoxGeometry(0.38, 0.06, 0.26), dark, seesawBeam);
      seat.position.set(sx, 0.07, 0);
      tube([sx * 0.76, 0.04, 0], [sx * 0.76, 0.32, 0], 0.022, chrome, seesawBeam);
      tube([sx * 0.76, 0.32, -0.15], [sx * 0.76, 0.32, 0.15], 0.02, chrome, seesawBeam);
      // Opona odbojowa w trawie pod siedziskiem
      const tire = add(new THREE.TorusGeometry(0.20, 0.07, 8, 14), dark, ss);
      tire.position.set(sx, 0.08, 0);
    }
  }

  let springRocker = null;
  {
    const rk = new THREE.Group();
    rk.position.set(23.2, 0.10, 44.2);
    rk.rotation.y = ROT - 0.3;
    group.add(rk);
    const coil = add(new THREE.CylinderGeometry(0.14, 0.14, 0.42, 12), dark, rk);
    coil.position.y = 0.21;
    springRocker = new THREE.Group();
    springRocker.position.y = 0.42;
    rk.add(springRocker);
    const body = add(new THREE.BoxGeometry(0.86, 0.42, 0.16), chrome, springRocker);
    body.position.y = 0.24;
    const seat = add(new THREE.BoxGeometry(0.36, 0.06, 0.28), dark, springRocker);
    seat.position.set(-0.1, 0.26, 0);
    tube([0.22, 0.38, -0.18], [0.22, 0.38, 0.18], 0.02, satin, springRocker);
  }

  // ---------- 5. MAŁA KARUZELA TARCZOWA [-11.5, 34.5] + DRABINKA ŁUKOWA [-7.8, 42.2] ----------
  let carouselSpin = null;
  {
    const cr = new THREE.Group();
    cr.position.set(-11.5, 0.10, 34.5);
    group.add(cr);

    const worn = add(new THREE.CylinderGeometry(1.75, 1.85, 0.03, 24), sandMat, cr, false);
    worn.position.y = 0.015;

    carouselSpin = new THREE.Group();
    cr.add(carouselSpin);
    const disc = add(new THREE.CylinderGeometry(1.22, 1.22, 0.08, 24), timber, carouselSpin);
    disc.position.y = 0.22;
    tube([0, 0.05, 0], [0, 0.96, 0], 0.055, chrome, carouselSpin);
    const hub = add(new THREE.TorusGeometry(0.26, 0.025, 8, 18), chrome, carouselSpin);
    hub.rotation.x = Math.PI / 2;
    hub.position.y = 0.94;

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      tube([c * 1.08, 0.26, s * 1.08], [c * 1.08, 0.88, s * 1.08], 0.028, chrome, carouselSpin);
      tube([c * 1.08, 0.88, s * 1.08], [c * 0.24, 0.88, s * 0.24], 0.028, chrome, carouselSpin);
    }
  }

  {
    // Klasyczna stalowa drabinka łukowa ("tęcza") na trawniku przy żywopłocie [-7.8, 42.2]
    const arch = new THREE.Group();
    arch.position.set(-7.8, 0.10, 42.2);
    arch.rotation.y = ROT;
    group.add(arch);
    const segs = 10, R = 1.45;
    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI, a2 = ((i + 1) / segs) * Math.PI;
      const p1 = [Math.cos(a1) * R, Math.sin(a1) * R * 0.92], p2 = [Math.cos(a2) * R, Math.sin(a2) * R * 0.92];
      for (const z of [-0.32, 0.32]) tube([p1[0], p1[1], z], [p2[0], p2[1], z], 0.03, chrome, arch);
      if (i > 0) tube([p1[0], p1[1], -0.32], [p1[0], p1[1], 0.32], 0.022, satin, arch);
    }
  }

  // ---------- 6. KLASYCZNY POLSKI TRZEPAK [-29.2, 36.2] I SUSZARKA OSIEDLOWA [-33.4, 34.8] ----------
  {
    const tr = new THREE.Group();
    tr.position.set(-29.2, 0.10, 36.2);
    tr.rotation.y = ROT;
    group.add(tr);
    tube([-1.35, 0, 0], [-1.35, 2.08, 0], 0.048, satin, tr);
    tube([1.35, 0, 0], [1.35, 2.08, 0], 0.048, satin, tr);
    tube([-1.42, 2.05, 0], [1.42, 2.05, 0], 0.048, chrome, tr);
    tube([-1.35, 1.32, 0], [1.35, 1.32, 0], 0.038, chrome, tr);

    // Sąsiednie słupki T suszarki na pranie
    const cl = new THREE.Group();
    cl.position.set(-33.4, 0.10, 34.8);
    cl.rotation.y = ROT;
    group.add(cl);
    for (const x of [-2.1, 2.1]) {
      tube([x, 0, 0], [x, 1.92, 0], 0.042, satin, cl);
      tube([x, 1.92, -0.65], [x, 1.92, 0.65], 0.035, chrome, cl);
    }
    for (const z of [-0.52, -0.17, 0.17, 0.52]) {
      tube([-2.1, 1.90, z], [2.1, 1.90, z], 0.008, chrome, cl);
    }
  }

  // ---------- 7. ŁAWKI PARKOWE I KWADRATOWE KOSZE Z LISTEWKAMI NA SKWERZE ----------
  const addParkBench = (x, z, rot, withBin = false) => {
    const b = new THREE.Group();
    b.position.set(x, 0.10, z);
    b.rotation.y = rot;
    group.add(b);
    for (const s of [-0.14, 0, 0.14]) {
      const plank = add(new THREE.BoxGeometry(1.82, 0.045, 0.11), timber, b);
      plank.position.set(0, 0.45, s);
    }
    for (const by of [0.66, 0.80]) {
      const back = add(new THREE.BoxGeometry(1.82, 0.09, 0.04), timber, b);
      back.position.set(0, by, -0.22);
    }
    for (const lx of [-0.74, 0.74]) {
      const leg = add(new THREE.BoxGeometry(0.06, 0.45, 0.44), dark, b);
      leg.position.set(lx, 0.225, 0);
      const backPost = add(new THREE.BoxGeometry(0.05, 0.44, 0.05), dark, b);
      backPost.position.set(lx, 0.64, -0.21);
    }
    if (withBin) {
      // Kwadratowy kosz osiedlowy z listewkami (dokładnie taki jak na sv_gap_dc.png!)
      const bin = add(new THREE.BoxGeometry(0.42, 0.58, 0.42), timber, b);
      bin.position.set(1.35, 0.34, -0.05);
      const inner = add(new THREE.BoxGeometry(0.34, 0.60, 0.34), dark, b);
      inner.position.set(1.35, 0.36, -0.05);
    }
  };

  addParkBench(29.8, 39.6, ROT - Math.PI * 0.75, true);  // przy piaskownicy
  addParkBench(12.2, 34.4, ROT + 0.35, true);            // przy huśtawkach i alejce V
  addParkBench(-15.8, 22.8, ROT, false);                 // przy głównej alejce płn.
  addParkBench(8.4, 27.2, ROT, true);                    // pod wierzbami (sv_gap_dc.png!)
  addParkBench(-13.5, 42.8, ROT + Math.PI, false);       // przy żywopłocie naprzeciw karuzeli

  // Leave the animated parts in their original coordinate systems.
  const pivots = new Set([...swingSeats, seesawBeam, springRocker, carouselSpin]);
  const batches = new Map();
  group.updateMatrixWorld();
  group.traverse((part) => {
    if (!part.isMesh) return;
    if (pivots.has(part.parent)) {
      part.castShadow = false;
      return;
    }
    if (!batches.has(part.material)) batches.set(part.material, []);
    batches.get(part.material).push(part);
  });

  // One draw per material for the fixed rails, benches and fittings.
  for (const [material, parts] of batches) {
    const geometries = parts.map((part) => {
      part.removeFromParent();
      return part.geometry.applyMatrix4(part.matrixWorld);
    });
    add(mergeGeometries(geometries), material, group, parts[0].castShadow);
  }

  return {
    group,
    update(t) {
      if (swingSeats.length >= 2) {
        swingSeats[0].rotation.x = Math.sin(t * 1.45) * 0.38;
        swingSeats[1].rotation.x = Math.sin(t * 1.45 + 1.8) * 0.24;
      }
      if (seesawBeam) seesawBeam.rotation.z = Math.sin(t * 1.15) * 0.14;
      if (springRocker) springRocker.rotation.z = Math.sin(t * 2.4) * 0.08;
      if (carouselSpin) carouselSpin.rotation.y = t * 0.35;
    },
  };
}
