// Mała architektura osiedla: latarnie osiedlowe z miękką poświatą LED, zaparkowane samochody,
// ławki, żywopłoty, krawężniki placu garażowego, linie parkingowe i wiata śmietnikowa.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, revealDepthMaterial } from './shaders.js';

function strip(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}

// Szczegółowa sylwetka samochodu (nadwozie + maska + kabina + 4 koła)
export function createCarParts() {
  const lower = new THREE.BoxGeometry(4.35, 0.62, 1.82);
  lower.translate(0, 0.56, 0);
  const bumperF = new THREE.BoxGeometry(0.18, 0.36, 1.76);
  bumperF.translate(2.16, 0.44, 0);
  const bumperR = new THREE.BoxGeometry(0.18, 0.38, 1.76);
  bumperR.translate(-2.16, 0.46, 0);
  const bodyGeo = mergeGeometries([strip(lower), strip(bumperF), strip(bumperR)], false);

  // Kabina z pochylonymi szybami (trapezoid wytłoczony)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-1.45, 0);
  cabShape.lineTo(1.15, 0);
  cabShape.lineTo(0.58, 0.58);
  cabShape.lineTo(-0.98, 0.58);
  cabShape.closePath();
  const cab = new THREE.ExtrudeGeometry(cabShape, { depth: 1.54, bevelEnabled: false });
  cab.translate(0, 0.86, -0.77);
  const cabGeo = strip(cab);

  // 4 koła
  const wheelParts = [];
  for (const [wx, wz] of [[1.35, 0.88], [1.35, -0.88], [-1.35, 0.88], [-1.35, -0.88]]) {
    const w = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
    w.rotateX(Math.PI / 2);
    w.translate(wx, 0.32, wz);
    wheelParts.push(strip(w));
  }
  const wheelGeo = mergeGeometries(wheelParts, false);

  return { bodyGeo, cabGeo, wheelGeo };
}

export function buildFurniture({ blockLines, gaps, lanes, garageRows, playground, roads, plinth, quality = 'high' }) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();
  const inPlinth = (x, z, m = 8) =>
    !plinth || (Math.abs(x - plinth.cx) < plinth.w / 2 - m && Math.abs(z - plinth.cz) < plinth.d / 2 - m);

  const chromeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xe6ebf2, metalness: 0.96, roughness: 0.16, clearcoat: 0.9 }),
    { sweep: 0.7 }
  );
  const darkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x1e2128, metalness: 0.82, roughness: 0.34, clearcoat: 0.35 }),
    { sweep: 0.3, aoHeight: 1.0 }
  );
  const concreteMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x3b3f47, metalness: 0.35, roughness: 0.72 }),
    { mode: 'concrete', sweep: 0.22 }
  );
  const curbMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x868c96, metalness: 0.55, roughness: 0.55 }),
    { sweep: 0.35 }
  );
  const hedgeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x4b505a, metalness: 0.55, roughness: 0.65, flatShading: true }),
    { mode: 'foliage', sweep: 0.22, aoHeight: 0.9 }
  );
  const lampGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.5, 4.7, 5.2),
    toneMapped: false,
  });
  const markingMat = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xcfd6e2,
      roughness: 0.55,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    { sweep: 0.35, rim: 0.6 }
  );

  // ---------- 1. Betonowe place manewrowe przy garażach + krawężniki + chodniki ----------
  const slabs = [];
  const curbs = [];
  const markings = [];

  if (garageRows.length >= 2) {
    const gMinX = Math.min(...garageRows.flatMap((g) => g.r.map((p) => p[0]))) - 2.5;
    const gMaxX = Math.max(...garageRows.flatMap((g) => g.r.map((p) => p[0]))) + 2.5;
    const gMinZ = Math.min(...garageRows.flatMap((g) => g.r.map((p) => p[1]))) - 5.5;
    const gMaxZ = Math.max(...garageRows.flatMap((g) => g.r.map((p) => p[1]))) + 4.5;
    const w = gMaxX - gMinX;
    const d = gMaxZ - gMinZ;
    const cx = (gMinX + gMaxX) / 2;
    const cz = (gMinZ + gMaxZ) / 2;
    // Dopasowanie kąta płyty garażowej do lekkiego odchylenia osi rzędów (~11 deg)
    const rawAng = garageRows[0]?.o?.a ?? Math.PI / 2;
    const skew = ((rawAng - Math.PI / 2 + Math.PI * 1.5) % Math.PI) - Math.PI / 2;

    const apron = new THREE.BoxGeometry(w, 0.08, d);
    apron.rotateY(-skew);
    apron.translate(cx, 0.09, cz);
    slabs.push(strip(apron));

    const cTop = new THREE.BoxGeometry(w + 0.4, 0.16, 0.24);
    cTop.translate(0, 0.16, -d / 2);
    cTop.rotateY(-skew);
    cTop.translate(cx, 0, cz);
    const cBot = new THREE.BoxGeometry(w + 0.4, 0.16, 0.24);
    cBot.translate(0, 0.16, d / 2);
    cBot.rotateY(-skew);
    cBot.translate(cx, 0, cz);
    curbs.push(strip(cTop), strip(cBot));
  }

  // Chodniki krzyżujące się na zielonym dziedzińcu między blokami a placem zabaw i garażami
  if (blockLines.length >= 4) {
    const bMinX = blockLines[0].cx - 10;
    const bMaxX = blockLines[blockLines.length - 1].cx + 14;
    const bMinZ = Math.min(...blockLines.map((b) => b.minZ));
    const bMaxZ = Math.max(...blockLines.map((b) => b.maxZ));

    // Główna alejka równoleżnikowa na południe od bloków (jak na zdjęciu satelitarnym!)
    const walkZ = bMaxZ + 5.5;
    const mainWalk = new THREE.BoxGeometry(bMaxX - bMinX, 0.09, 2.2);
    mainWalk.translate((bMinX + bMaxX) / 2, 0.1, walkZ);
    slabs.push(strip(mainWalk));
    for (const dz of [-1.15, 1.15]) {
      const cb = new THREE.BoxGeometry(bMaxX - bMinX, 0.16, 0.14);
      cb.translate((bMinX + bMaxX) / 2, 0.14, walkZ + dz);
      curbs.push(strip(cb));
    }

    // Chodniki wzdłuż wschodnich wejść do każdego bloku + dojścia między blokami
    for (const b of blockLines) {
      const len = b.maxZ - b.minZ + 12;
      const cz = (b.minZ + b.maxZ) / 2;
      const wEast = new THREE.BoxGeometry(1.9, 0.09, len);
      wEast.translate(b.cx + 7.6, 0.1, cz);
      slabs.push(strip(wEast));
    }

    // Północna strefa parkingowa wzdłuż drogi dojazdowej przed blokami (jak na satelicie!)
    const parkZ = bMinZ - 8.5;
    const parkW = bMaxX - bMinX - 4;
    const parkCx = (bMinX + bMaxX) / 2;
    const parkPad = new THREE.BoxGeometry(parkW, 0.08, 6.2);
    parkPad.translate(parkCx, 0.1, parkZ);
    slabs.push(strip(parkPad));
    const parkCurb = new THREE.BoxGeometry(parkW, 0.18, 0.22);
    parkCurb.translate(parkCx, 0.16, parkZ + 3.15);
    curbs.push(strip(parkCurb));

    // Białe/srebrne linie miejsc postojowych na północnym parkingu
    const spotCount = Math.floor((parkW - 6) / 2.7);
    const sx0 = parkCx - ((spotCount - 1) * 2.7) / 2;
    for (let i = 0; i <= spotCount; i++) {
      const line = new THREE.BoxGeometry(0.11, 0.02, 4.6);
      line.translate(sx0 + i * 2.7 - 1.35, 0.155, parkZ + 0.5);
      markings.push(strip(line));
    }
  }

  // Linie przerywane na głównej drodze (DK45)
  const mainRoad = roads
    .filter((r) => r.kind === 'primary' || r.kind === 'secondary')
    .sort((a, b) => b.pts.length - a.pts.length)[0];
  if (mainRoad) {
    const pts = mainRoad.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const ang = Math.atan2(z2 - z1, x2 - x1);
      const steps = Math.floor(len / 7.5);
      for (let s = 0; s < steps; s++) {
        const f = (s + 0.5) / steps;
        const mx = x1 + (x2 - x1) * f;
        const mz = z1 + (z2 - z1) * f;
        if (!inPlinth(mx, mz, 10)) continue;
        const dash = new THREE.BoxGeometry(3.2, 0.02, 0.14);
        dash.rotateY(-ang);
        dash.translate(mx, 0.205, mz);
        markings.push(strip(dash));
      }
    }
  }

  if (slabs.length) {
    const m = new THREE.Mesh(mergeGeometries(slabs, false), concreteMat);
    m.receiveShadow = true;
    group.add(m);
  }
  if (curbs.length) {
    const m = new THREE.Mesh(mergeGeometries(curbs, false), curbMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.customDepthMaterial = depthMat;
    group.add(m);
  }
  if (markings.length) {
    const m = new THREE.Mesh(mergeGeometries(markings, false), markingMat);
    group.add(m);
  }

  // ---------- 2. Latarnie osiedlowe 3D (z ramieniem, oprawą i świecącym LED) ----------
  const lampPts = [];
  // Wzdłuż korytarzy między blokami
  for (const g of gaps) {
    const midX = (g.north[0] + g.south[0]) / 2;
    lampPts.push([g.north[0] + 1.5, g.north[1] - 2, 0]);
    lampPts.push([midX + 1.5, (g.north[1] + g.south[1]) / 2, Math.PI]);
    lampPts.push([g.south[0] + 1.5, g.south[1] + 5, 0]);
  }
  // Przy placu zabaw i w alejkach garażowych
  lampPts.push([playground[0] - 12.5, playground[1] - 7, 0.4]);
  lampPts.push([playground[0] + 12.5, playground[1] + 7, Math.PI + 0.4]);
  // Latarnie na skrajach strefy garażowej (z dala od osi przejazdu i zaparkowanych aut)
  for (const l of lanes) {
    lampPts.push([l.x - 0.6, l.z0 - 3.2, Math.PI / 2]);
    lampPts.push([l.x + 0.6, l.z1 + 3.2, -Math.PI / 2]);
  }
  // Przy północnym parkingu
  if (blockLines.length >= 2) {
    const pz = Math.min(...blockLines.map((b) => b.minZ)) - 11;
    for (const b of blockLines) lampPts.push([b.cx, pz, Math.PI / 2]);
  }

  const poleGeo = (() => {
    const base = new THREE.CylinderGeometry(0.11, 0.14, 0.85, 8);
    base.translate(0, 0.425, 0);
    const mast = new THREE.CylinderGeometry(0.05, 0.09, 4.7, 8);
    mast.translate(0, 3.15, 0);
    const arm = new THREE.BoxGeometry(1.15, 0.06, 0.08);
    arm.translate(0.55, 5.45, 0);
    return mergeGeometries([strip(base), strip(mast), strip(arm)], false);
  })();
  const headGeo = (() => {
    const h = new THREE.BoxGeometry(0.55, 0.1, 0.24);
    h.translate(1.05, 5.42, 0);
    return strip(h);
  })();
  const ledGeo = (() => {
    const e = new THREE.BoxGeometry(0.42, 0.04, 0.16);
    e.translate(1.05, 5.36, 0);
    return strip(e);
  })();

  const poles = new THREE.InstancedMesh(poleGeo, chromeMat, lampPts.length);
  const heads = new THREE.InstancedMesh(headGeo, darkMat, lampPts.length);
  const leds = new THREE.InstancedMesh(ledGeo, lampGlowMat, lampPts.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);

  lampPts.forEach(([x, z, rot], i) => {
    q.setFromAxisAngle(Y, rot);
    p3.set(x, 0.1, z);
    m4.compose(p3, q, s1);
    poles.setMatrixAt(i, m4);
    heads.setMatrixAt(i, m4);
    leds.setMatrixAt(i, m4);
  });
  poles.castShadow = true;
  poles.customDepthMaterial = depthMat;
  group.add(poles, heads, leds);

  // ---------- 3. Zaparkowane samochody (północny parking + ul. Osiedle + przy garażach) ----------
  const parked = [];
  if (blockLines.length >= 4) {
    const bMinZ = Math.min(...blockLines.map((b) => b.minZ));
    const parkZ = bMinZ - 8.2;
    const bMinX = blockLines[0].cx - 6;
    const bMaxX = blockLines[blockLines.length - 1].cx + 6;
    // Rząd aut na północnym parkingu (jak na Google Maps)
    for (let x = bMinX; x <= bMaxX; x += 5.4) {
      if (Math.abs(Math.sin(x * 1.7)) > 0.28) {
        parked.push([x, parkZ, Math.PI / 2 + (Math.sin(x) > 0 ? 0 : Math.PI) + (Math.sin(x * 3) * 0.04)]);
      }
    }
    // Auta przy wschodniej drodze obok Bloku D
    const eastX = blockLines[blockLines.length - 1].cx + 12.5;
    for (let z = bMinZ + 6; z <= bMinZ + 44; z += 9.5) {
      parked.push([eastX, z, Math.PI / 2 + (z % 2 ? 0 : Math.PI)]);
    }
  }
  // Auta zaparkowane przy boksach w alejkach garażowych (z dala od latarni)
  if (lanes.length) {
    parked.push([lanes[0].x - 3.8, lanes[0].z0 + 18, 0.08]);
    if (lanes[1]) parked.push([lanes[1].x - 3.8, lanes[1].z0 + 36, 0.05]);
  }

  if (parked.length) {
    const { bodyGeo, cabGeo, wheelGeo } = createCarParts();
    const carBodyMat = patchMaterial(
      new THREE.MeshPhysicalMaterial({ color: 0xb6bcc6, metalness: 0.92, roughness: 0.2, clearcoat: 1.0 }),
      { sweep: 0.65, aoHeight: 0.7 }
    );
    const carGlassMat = patchMaterial(
      new THREE.MeshPhysicalMaterial({ color: 0x05070b, metalness: 1.0, roughness: 0.05, clearcoat: 1.0 }),
      { sweep: 0.55 }
    );
    const tireMat = patchMaterial(
      new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.9, metalness: 0.1 }),
      { sweep: 0.05 }
    );
    const bodies = new THREE.InstancedMesh(bodyGeo, carBodyMat, parked.length);
    const cabs = new THREE.InstancedMesh(cabGeo, carGlassMat, parked.length);
    const wheels = new THREE.InstancedMesh(wheelGeo, tireMat, parked.length);
    parked.forEach(([x, z, rot], i) => {
      q.setFromAxisAngle(Y, rot);
      p3.set(x, 0.14, z);
      const sc = new THREE.Vector3(0.95 + (i % 3) * 0.05, 0.94 + (i % 2) * 0.08, 0.96);
      m4.compose(p3, q, sc);
      bodies.setMatrixAt(i, m4);
      cabs.setMatrixAt(i, m4);
      wheels.setMatrixAt(i, m4);
    });
    bodies.castShadow = true;
    bodies.receiveShadow = true;
    bodies.customDepthMaterial = depthMat;
    cabs.castShadow = true;
    cabs.customDepthMaterial = depthMat;
    group.add(bodies, cabs, wheels);
  }

  // ---------- 4. Żywopłoty i ławki osiedlowe między blokami ----------
  const hedgeGeos = [];
  const benchPts = [];
  for (const g of gaps) {
    const mx = (g.north[0] + g.south[0]) / 2;
    const mz = (g.north[1] + g.south[1]) / 2;
    benchPts.push([mx - 2.2, mz - 6, 0]);
    benchPts.push([mx + 2.2, mz + 8, Math.PI]);
    // Niskie przycięte żywopłoty przy końcach bloków
    const h1 = new THREE.BoxGeometry(4.2, 0.78, 0.72);
    h1.translate(g.south[0], 0.44, g.south[1] + 2.5);
    hedgeGeos.push(strip(h1));
  }
  if (hedgeGeos.length) {
    const hMesh = new THREE.Mesh(mergeGeometries(hedgeGeos, false), hedgeMat);
    hMesh.castShadow = true;
    hMesh.receiveShadow = true;
    hMesh.customDepthMaterial = depthMat;
    group.add(hMesh);
  }

  if (benchPts.length && quality !== 'low') {
    const benchGeo = (() => {
      const seat = new THREE.BoxGeometry(1.75, 0.07, 0.46);
      seat.translate(0, 0.46, 0);
      const back = new THREE.BoxGeometry(1.75, 0.36, 0.06);
      back.translate(0, 0.76, -0.2);
      const legL = new THREE.BoxGeometry(0.08, 0.46, 0.42);
      legL.translate(-0.72, 0.23, 0);
      const legR = new THREE.BoxGeometry(0.08, 0.46, 0.42);
      legR.translate(0.72, 0.23, 0);
      return mergeGeometries([strip(seat), strip(back), strip(legL), strip(legR)], false);
    })();
    const benches = new THREE.InstancedMesh(benchGeo, chromeMat, benchPts.length);
    benchPts.forEach(([x, z, rot], i) => {
      q.setFromAxisAngle(Y, rot);
      p3.set(x, 0.1, z);
      m4.compose(p3, q, s1);
      benches.setMatrixAt(i, m4);
    });
    benches.castShadow = true;
    benches.customDepthMaterial = depthMat;
    group.add(benches);
  }

  return { group };
}
