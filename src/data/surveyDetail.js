// Geodezyjna warstwa detali terenowych 1:500 (BDOT500, GESUT, Ortofotomapa GUGiK + Google Street View 2026)
// Wszystkie współrzędne [x, z] w metrach względem środka (50.87365 N, 18.20050 E), +X = Wschód, +Z = Południe.

// Zespolone 10-wierzchołkowe obrysy 4 bloków mieszkalnych (3 kondygnacje + piwnica, ul. Osiedle 1-12).
// Kolejność wierzchołków każdego bloku jest identyczna:
// v[1]->v[2]: północna ściana szczytowa | v[2]->v[3], v[3]->v[4]: wschodnia elewacja seg. 1 i 2 (klatki)
// v[4]->v[5]: uskok wschodni (~2.2m)    | v[5]->v[6]: wschodnia elewacja seg. 3 (klatka)
// v[6]->v[7]: południowa ściana szczyt. | v[7]->v[8]: zachodnia elewacja seg. 3 (loggie)
// v[8]->v[9]: uskok zachodni            | v[9]->v[0], v[0]->v[1]: zachodnia elewacja seg. 2 i 1 (loggie)
export const UNIFIED_BLOCKS = [
  {
    name: 'A',
    numbers: ['1', '2', '3'],
    hasRadioMast: false,
    ring: [
      [-49.11, -29.6], [-46.15, -47.14], [-35.01, -45.25], [-37.98, -27.71], [-40.86, -10.66],
      [-38.47, -10.15], [-41.59, 7.17], [-53.72, 4.98], [-50.61, -12.32], [-51.99, -12.56],
    ],
  },
  {
    name: 'B',
    numbers: ['4', '5', '6'],
    hasRadioMast: false,
    ring: [
      [-16.87, -16.11], [-13.36, -33.61], [-3.24, -31.57], [-6.75, -14.07], [-10.12, 2.67],
      [-7.73, 3.08], [-11.03, 20.23], [-21.83, 18.13], [-18.53, 0.97], [-20.24, 0.63],
    ],
  },
  {
    name: 'C',
    numbers: ['7', '8', '9'],
    hasRadioMast: true,
    ring: [
      [15.19, -15.82], [18.66, -33.23], [29.72, -31.01], [26.18, -13.26], [22.82, 3.58],
      [24.9, 4.01], [21.47, 21.23], [10.59, 19.05], [14.03, 1.83], [11.77, 1.37],
    ],
  },
  {
    name: 'D',
    numbers: ['10', '11', '12'],
    hasRadioMast: false,
    ring: [
      [44.9, -4.41], [48.33, -21.86], [58.78, -19.79], [55.37, -2.44], [51.95, 14.94],
      [54.78, 15.5], [51.55, 31.93], [40.04, 29.66], [43.26, 13.22], [41.5, 12.87],
    ],
  },
];

export const SPECIAL_OSM_IDS = new Set([
  455950253, 426005370, 455950305,
  455950302, 426005378, 455950307,
  455950280, 426005365, 455950308,
  455950279, 426005361, 455950309,
  426005238, 426005206, 426005249,
  426005323, 455950277, 455950259,
  426005379, 455950290,
  1023983316,
]);

export const EXTRA_BUILDINGS = [
  // Budynek gospodarczy w płn.-wsch. narożniku dziedzińca Petry (BDOT500: ib)
  { cx: -60.2, cz: 39.2, w: 7.4, d: 4.8, a: 0.21, eave: 3.1, roof: 'gable', pitch: 0.42 },
  // Mały budynek techniczny na trawniku między Blokiem A i B (BDOT500: ib)
  { cx: -25.6, cz: 5.8, w: 3.3, d: 2.5, a: 0.19, eave: 2.4, roof: 'mono' },
  // Biały kontener / domek gospodarczy przy zachodniej alejce skweru (Google Sat)
  { cx: -38.8, cz: 30.4, w: 3.7, d: 2.35, a: 1.76, eave: 2.45, roof: 'flat', bright: true },
  // Murowana wiata śmietnikowa osiedla na północ od Osiedle 14 (BDOT500: sm)
  { cx: 32.2, cz: 79.4, w: 4.3, d: 3.2, a: 0.19, eave: 2.45, roof: 'trash_shelter' },
  // Drewniana altanka w ogrodzie między ul. Osiedle a Dino (Street View)
  { cx: 93.8, cz: -6.2, w: 4.1, d: 3.1, a: 0.19, eave: 2.35, roof: 'gable', pitch: 0.32 },
  // Budynki po wschodniej stronie ul. Osiedle naprzeciw skweru i garaży (BDOT500: ib + Orto)
  { cx: 69.5, cz: 58.6, w: 8.6, d: 5.8, a: 0.19, eave: 3.4, roof: 'gable', pitch: 0.36, bright: true },
  { cx: 63.2, cz: 66.8, w: 3.8, d: 3.2, a: 0.19, eave: 2.5, roof: 'mono', bright: true },
  { cx: 83.4, cz: 61.5, w: 6.4, d: 4.5, a: 0.19, eave: 2.9, roof: 'gable', pitch: 0.35 },
  // Nowe domy jednorodzinne i garaże na południe od rzędów garaży (z = 124..142, Google Sat 2026)
  { cx: -32.5, cz: 126.8, w: 9.6, d: 8.0, a: 0.19, eave: 3.8, roof: 'flat' },
  { cx: -14.2, cz: 130.4, w: 11.4, d: 9.8, a: 0.19, eave: 5.2, roof: 'gable', pitch: 0.44, house: true },
  { cx: 3.6, cz: 136.6, w: 9.2, d: 6.4, a: 0.19, eave: 3.1, roof: 'mono', bright: true },
  // Szklarnie na ogródkach działkowych (wschód i południe)
  { cx: 71.5, cz: 86.2, w: 5.4, d: 3.0, a: 0.19, eave: 2.1, roof: 'greenhouse' },
  { cx: 84.0, cz: 94.5, w: 4.8, d: 2.8, a: 0.19, eave: 2.1, roof: 'greenhouse' },
  { cx: 66.8, cz: 112.4, w: 5.2, d: 2.9, a: 0.19, eave: 2.1, roof: 'greenhouse' },
  { cx: -82.5, cz: 124.0, w: 4.6, d: 2.8, a: 0.22, eave: 2.05, roof: 'greenhouse' },
];

export const PAVED_PLAZAS = [
  { kind: 'parking_gravel', pts: [[-42.5, -56.2], [63.5, -36.5], [61.2, -26.5], [-44.5, -46.2]] },
  { kind: 'concrete', pts: [[59.5, -23.5], [69.2, -21.7], [58.8, 33.8], [49.4, 32.0]] },
  { kind: 'asphalt', pts: [[-100.5, 26.5], [-56.2, 36.8], [-64.5, 79.8], [-110.2, 67.2]] },
  { kind: 'concrete', pts: [[121.5, -21.5], [145.8, -16.8], [134.5, 38.5], [109.2, 33.5]] },
  { kind: 'concrete', pts: [[24.0, 72.5], [47.5, 77.0], [39.5, 113.5], [16.5, 109.0]] },
  { kind: 'concrete', pts: [[124.0, -64.0], [150.0, -59.0], [144.0, -34.0], [122.0, -38.0]] },
  { kind: 'concrete', pts: [[-94.2, -49.5], [-89.5, -48.2], [-96.5, -24.0], [-101.2, -25.2]] },
  { kind: 'concrete', pts: [[-105.5, -62.0], [-100.8, -60.8], [-107.5, -37.0], [-112.2, -38.2]] },
];

export const ESTATE_FOOTPATHS = [
  { w: 1.85, pts: [[-85.0, -60.2], [-44.0, -59.5], [12.0, -49.2], [68.5, -38.8]] },
  { w: 1.75, pts: [[76.5, -37.2], [122.0, -28.6], [158.0, -21.8]] },
  { w: 1.65, pts: [[-31.2, -46.2], [-34.6, -27.2], [-37.6, -10.8], [-35.2, -10.3], [-38.4, 7.6], [-39.6, 17.9]] },
  { w: 1.65, pts: [[0.4, -32.8], [-3.2, -13.6], [-6.5, 3.0], [-4.2, 3.5], [-7.6, 20.8], [-8.2, 23.8]] },
  { w: 1.65, pts: [[33.2, -31.8], [29.6, -12.8], [26.3, 3.9], [28.4, 4.3], [25.0, 21.8], [23.4, 29.5]] },
  { w: 1.65, pts: [[61.8, -20.5], [58.4, -2.0], [55.0, 15.2], [57.6, 15.8], [54.4, 32.4], [53.8, 35.1]] },
  { w: 1.85, pts: [[-42.6, 17.4], [-7.9, 23.8], [22.9, 29.4], [55.8, 35.4]] },
  { w: 1.75, pts: [[-42.6, 17.4], [-46.4, 39.2]] },
  { w: 1.15, pts: [[-38.4, 18.2], [-34.2, 40.8]] },
  { w: 1.35, pts: [[-10.2, 23.4], [-21.2, 43.2]] },
  { w: 1.35, pts: [[20.6, 29.0], [4.5, 48.2]] },
  { w: 1.20, pts: [[4.8, 48.2], [27.6, 38.2]] },
];

export const TRIMMED_HEDGES = [
  { h: 1.05, w: 0.92, pts: [[-33.4, 40.3], [-22.5, 42.4]] },
  { h: 1.05, w: 0.92, pts: [[-19.8, 42.9], [-8.4, 45.1]] },
  { h: 1.05, w: 0.92, pts: [[-6.6, 45.4], [3.1, 47.3]] },
  { h: 1.05, w: 0.92, pts: [[6.3, 47.9], [16.4, 49.9]] },
  { h: 1.05, w: 0.92, pts: [[18.1, 50.2], [38.8, 54.2]] },
  { h: 1.45, w: 1.05, pts: [[-55.4, 37.5], [-64.0, 81.5]] },
  { h: 0.78, w: 0.85, pts: [[18.5, -34.2], [22.8, -33.4]] },
  { h: 0.78, w: 0.85, pts: [[-13.5, -34.6], [-9.2, -33.8]] },
  { h: 0.85, w: 0.85, pts: [[-16.5, 118.2], [8.5, 123.0]] },
];

export const SURVEYED_FENCES = [
  {
    kind: 'wire_frame',
    pts: [
      [59.5, -37.5], [22.0, -44.4], [-14.0, -51.1], [-42.0, -56.3],
      [-54.5, -55.8], [-66.5, -51.2], [-76.2, -43.5], [-82.5, -33.0],
      [-89.5, -6.0], [-98.2, 26.2], [-56.2, 36.8],
    ],
  },
  { kind: 'wire_frame', pts: [[113.5, -26.8], [76.2, -33.8], [64.2, 29.5], [103.5, 36.8]] },
  { kind: 'concrete_wall', pts: [[114.2, -26.5], [102.2, 39.5], [134.5, 45.8], [146.5, -18.5]] },
  { kind: 'concrete_wall', pts: [[-98.2, 26.2], [-102.2, 41.0]] },
  { kind: 'concrete_wall', pts: [[-104.2, 48.2], [-106.8, 57.5]] },
  { kind: 'concrete_wall', pts: [[-108.6, 64.2], [-110.4, 68.0], [-64.2, 81.2], [-56.2, 36.8]] },
  { kind: 'wire_frame', pts: [[23.5, 84.5], [17.2, 83.4], [12.8, 106.8], [32.2, 110.5], [36.2, 90.2]] },
  { kind: 'wire_frame', pts: [[-24.5, 121.0], [12.5, 128.2], [8.5, 148.0], [-28.5, 140.8], [-24.5, 121.0]] },
  { kind: 'wire_frame', pts: [[56.5, 52.0], [98.0, 60.0], [84.0, 128.0], [42.5, 120.0], [56.5, 52.0]] },
  { kind: 'wire_frame', pts: [[50.2, 84.5], [91.5, 92.5]] },
  { kind: 'wire_frame', pts: [[76.5, 56.0], [62.5, 124.0]] },
];

export const SURVEYED_LAMPS = [
  { x: -72.5, z: -49.5, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: -46.2, z: -55.8, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: -7.5,  z: -49.2, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: 33.2,  z: -41.5, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: 58.2,  z: -36.8, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: 86.2,  z: -33.2, rot: 1.38, kind: 'concrete_pole', lineGroup: 'north' },
  { x: 67.5,  z: -8.0,  rot: 2.95, kind: 'concrete_pole', lineGroup: 'east' },
  { x: 59.8,  z: 31.5,  rot: 2.95, kind: 'concrete_pole', lineGroup: 'east' },
  { x: 51.2,  z: 72.0,  rot: 2.95, kind: 'concrete_pole', lineGroup: 'east' },
  { x: -11.0, z: 23.2,  rot: 1.38, kind: 'park_lamp' },
  { x: 25.5,  z: 30.2,  rot: 1.38, kind: 'park_lamp' },
  { x: 0.5,   z: 54.8,  rot: -1.76, kind: 'park_lamp' },
  { x: 39.5,  z: 61.5,  rot: -1.76, kind: 'park_lamp' },
  { x: -46.5, z: 44.5,  rot: -0.2, kind: 'park_lamp' },
  { x: 118.0, z: -12.0, rot: 0.2,  kind: 'park_lamp' },
  { x: 112.5, z: 18.0,  rot: 0.2,  kind: 'park_lamp' },
  { x: -92.0, z: 34.0,  rot: 0.2,  kind: 'park_lamp' },
  { x: -98.0, z: 62.0,  rot: 0.2,  kind: 'park_lamp' },
];

export const UTILITY_STRUCTURES = {
  heatingChambers: [
    [-44.2, 23.5],
    [-18.8, 28.5],
    [13.4, 34.8],
    [39.6, 40.0],
  ],
  electricCabinets: [
    [-11.4, -51.8, 0.19],
    [-8.8, -56.4, 0.19],
    [48.6, 62.2, 1.76],
    [113.8, 19.2, 1.76],
  ],
};

export const SURVEYED_TREES = [
  [-44.5, 13.5, 1.05, 'willow'],
  [-5.2, 20.5, 1.12, 'willow'],
  [5.5, 23.2, 1.18, 'willow'],
  [14.2, 25.4, 1.22, 'willow'],
  [27.8, 29.8, 1.16, 'willow'],
  [35.2, 33.5, 1.10, 'willow'],
  [73.5, -24.5, 1.08, 'willow'],
  [71.8, -12.5, 1.12, 'willow'],
  [68.8, 4.5, 1.05, 'willow'],
  [65.5, -35.8, 1.20, 'birch'],
  [63.2, -26.2, 1.05, 'birch'],
  [-62.5, -24.0, 1.08, 'birch'],
  [-66.0, -4.0, 1.04, 'birch'],
  [44.5, 38.5, 1.02, 'birch'],
  [-74.5, -36.0, 0.92, 'spruce'], [-76.8, -29.5, 0.98, 'spruce'], [-79.0, -23.0, 0.95, 'pine'],
  [-81.2, -16.5, 1.02, 'spruce'], [-83.4, -10.0, 0.90, 'spruce'], [-85.5, -3.5, 0.96, 'pine'],
  [-87.6, 3.0, 1.04, 'spruce'],   [-89.8, 9.5, 0.92, 'spruce'],   [-92.0, 16.0, 0.98, 'pine'],
  [-93.8, 21.5, 0.94, 'spruce'],  [-86.5, 24.5, 0.96, 'spruce'],  [-79.5, 26.5, 1.02, 'spruce'],
  [-72.5, 28.5, 0.94, 'pine'],    [-65.5, 30.2, 0.98, 'spruce'],  [-59.5, 31.8, 1.05, 'deciduous'],
  [-71.0, -31.0, 0.86, 'spruce'], [-73.5, -21.0, 0.90, 'spruce'], [-76.5, -11.0, 0.88, 'spruce'],
  [-79.5, -1.0, 0.92, 'spruce'],  [-82.5, 9.0, 0.86, 'spruce'],   [-84.5, 18.0, 0.94, 'spruce'],
  [84.5, -24.5, 1.25, 'spruce'],
  [92.0, -16.5, 0.88, 'deciduous'],
  [88.5, 4.5, 0.82, 'deciduous'],
  [96.0, 16.5, 0.85, 'deciduous'],
  [12.5, 62.0, 1.08, 'deciduous'], [21.5, 63.5, 1.15, 'deciduous'], [31.5, 65.5, 1.12, 'deciduous'],
  [10.5, 72.5, 1.02, 'deciduous'], [18.0, 74.0, 1.10, 'spruce'],    [8.2, 83.5, 1.06, 'deciduous'],
  [6.5, 95.0, 1.04, 'deciduous'],  [12.8, 102.5, 0.98, 'deciduous'],[36.5, 48.2, 0.96, 'deciduous'],
  [-49.5, 33.0, 1.15, 'deciduous'], [-55.0, 31.0, 1.08, 'deciduous'], [-36.5, 13.5, 0.82, 'deciduous'],
];

export const THUJA_ROWS = [
  { from: [-37.6, -34.0], to: [-39.6, -21.5], count: 7, h: 1.85 },
  { from: [-5.6, -21.5],  to: [-7.8, -9.5],   count: 7, h: 1.85 },
  { from: [26.8, -21.0],  to: [24.6, -8.8],   count: 7, h: 1.90 },
  { from: [56.2, -10.5],  to: [54.0, 1.5],    count: 6, h: 1.80 },
  { from: [146.2, -14.0], to: [135.2, 42.0],  count: 24, h: 2.25 },
  { from: [-23.5, 122.0], to: [10.5, 128.5],  count: 14, h: 1.95 },
];

export const BUSH_CLUSTERS = [
  [-38.5, 46.8, 1.1], [-35.8, 47.4, 0.85],
  [-1.2, 54.0, 1.25], [2.4, 54.8, 0.95], [4.5, 56.2, 0.8],
  [-92.5, 45.5, 1.3], [-90.8, 49.2, 1.0],
  [-23.5, 19.5, 0.95], [-17.5, 20.8, 0.85], [12.5, 25.5, 1.1], [39.5, 31.2, 1.05],
  [44.2, 46.5, 1.15], [47.5, 47.2, 0.9],
  [64.5, 58.0, 1.2], [78.0, 72.0, 1.3], [68.0, 96.0, 1.15], [86.0, 108.0, 1.25],
  [58.0, 104.0, 1.1], [-76.0, 108.0, 1.2], [-88.0, 120.0, 1.15], [-68.0, 132.0, 1.3],
];

export const PARKED_VEHICLES = [
  [-38.2, -52.2, 1.38, 'hatch'],
  [-34.6, -51.5, 1.40, 'wagon'],
  [-24.0, -49.5, 1.36, 'hatch'],
  [-11.5, -47.2, -1.76, 'van'],
  [-8.2, -46.6, 1.38, 'hatch'],
  [3.5, -44.4, 1.41, 'wagon'],
  [18.2, -41.6, 1.38, 'hatch'],
  [21.6, -41.0, 1.37, 'hatch'],
  [28.4, -39.7, 1.39, 'wagon'],
  [31.8, -39.1, 1.38, 'hatch'],
  [41.5, -37.2, 1.38, 'wagon'],
  [45.0, -36.5, 1.36, 'hatch'],
  [48.4, -35.9, -1.75, 'hatch'],
  [63.2, -16.5, -0.18, 'hatch'],
  [61.0, -4.5, 2.95, 'wagon'],
  [58.2, 10.2, -0.18, 'hatch'],
  [56.4, 19.5, 2.96, 'hatch'],
  [55.2, 25.8, -0.19, 'wagon'],
  [-43.5, 53.5, -0.19, 'hatch'],
  [-45.2, 62.5, 2.95, 'wagon'],
  [-47.0, 72.0, -0.19, 'hatch'],
  [-49.2, 83.5, 2.95, 'hatch'],
  [-50.5, 90.2, -0.19, 'wagon'],
  [-51.8, 96.8, -0.19, 'van'],
  [-21.2, 50.2, 1.38, 'hatch'],
  [-18.2, 50.8, 1.38, 'hatch'],
  [-13.2, 51.8, -1.76, 'wagon'],
  [-10.4, 52.4, -1.76, 'hatch'],
  [-25.4, 62.0, -0.19, 'hatch'],
  [121.8, 3.5, -0.19, 'van'],
  [120.2, 11.8, -0.19, 'wagon'],
  [118.4, 21.0, 2.95, 'hatch'],
  [117.2, 27.2, -0.19, 'hatch'],
  [-71.5, 43.2, 2.95, 'wagon'],
  [-96.0, 58.0, 0.21, 'hatch'],
];
