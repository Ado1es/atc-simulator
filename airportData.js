/**
 * LTAC-inspired Parallel Runway Airport Model & Waypoint Network (v3)
 * Shared between Simulation Engine, 2D Ground/Area Radar, and 3D Tower POV.
 *
 * Updates in v3:
 *  - Unobstructed Tower POV (elevated & positioned with clear sightline over all of Taxiway Alpha & Aprons)
 *  - Realistic progressive altitudes (Downwind 900 FT -> Base 600 FT -> Outer Final 380 FT -> Short Final 200 FT)
 *  - 5 NM (9,260 m) and 10 NM (18,520 m) approach/entry waypoints in North, South, East, and West!
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.AIRPORT_DATA = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const FT_TO_M = 0.3048;
  const M_TO_FT = 1 / FT_TO_M;
  const NM_TO_M = 1852;

  // Natural, non-exaggerated visual circuit altitude (900 FT AGL on Downwind)
  const PATTERN_ALT_FT = 900;
  const PATTERN_ALT_M = PATTERN_ALT_FT * FT_TO_M; // ~274.3 m

  // Control Tower exact location with 100% unobstructed view of Taxiway Alpha, Aprons, and Runways
  const TOWER = {
    id: 'TWR',
    name: 'ATC KULE (TOWER)',
    x: -430,
    y: 355,
    cabElevationM: 56, // High cab eye-point with zero protruding ledge blocking Taxiway Alpha!
    defaultHeadingDeg: 0
  };

  const RUNWAYS = [
    {
      id: '03L/21R',
      width: 45,
      shoulderWidth: 60,
      y: -210,
      xStart: -1875,
      xEnd: 1875,
      thr03: { name: '03L', x: -1875, y: -210, magHeading: 33 },
      thr21: { name: '21R', x: 1875, y: -210, magHeading: 213 }
    },
    {
      id: '03R/21L',
      width: 45,
      shoulderWidth: 60,
      y: 0,
      xStart: -1875,
      xEnd: 1875,
      thr03: { name: '03R', x: -1875, y: 0, magHeading: 33 },
      thr21: { name: '21L', x: 1875, y: 0, magHeading: 213 }
    }
  ];

  const NAVAIDS = [
    { id: 'LOC_21R', type: 'LOC', label: '21R LOCALISER', x: -2040, y: -210, orientation: 'V' },
    { id: 'LOC_21L', type: 'LOC', label: '21L LOCALISER', x: -2040, y: 0, orientation: 'V' },
    { id: 'LOC_03L', type: 'LOC', label: '03L LOCALISER', x: 2040, y: -210, orientation: 'V' },
    { id: 'LOC_03R', type: 'LOC', label: '03R LOCALISER', x: 2040, y: 0, orientation: 'V' },
    { id: 'GP_03L', type: 'GP', label: '03L GLIDE PATH/DME', x: -1460, y: -295 },
    { id: 'GP_03R', type: 'GP', label: '03R GLIDE PATH/DME', x: -1460, y: -88 },
    { id: 'GP_21R', type: 'GP', label: '21R GLIDE PATH/DME', x: 1460, y: -295 },
    { id: 'GP_21L', type: 'GP', label: '21L GLIDE PATH/DME', x: 1460, y: -88 }
  ];

  const TAXIWAYS = [
    {
      id: 'A',
      label: 'A',
      width: 24,
      points: [
        [-1800, 210], [-1490, 210], [-1180, 210], [-890, 210], [-460, 210],
        [-80, 210], [190, 210], [490, 210], [880, 210], [1640, 210],
        [1735, 196], [1785, 152], [1800, 85], [1800, 0]
      ],
      labelPositions: [
        [-1500, 210], [-1035, 210], [-675, 210], [-270, 210],
        [55, 210], [340, 210], [685, 210], [1280, 210]
      ]
    },
    { id: 'A2', label: 'A2', width: 24, points: [[-1800, -210], [-1800, 0], [-1800, 210]], labelPositions: [[-1800, -105]] },
    { id: 'A3', label: 'A3', width: 24, points: [[-1800, 210], [-1800, 325]], labelPositions: [[-1800, 265]] },

    { id: 'E', label: 'E', width: 24, points: [[-1180, -210], [-1180, 0]], labelPositions: [[-1180, -105]] },
    { id: 'E1', label: 'E1', width: 24, points: [[-1180, 0], [-1180, 210]], labelPositions: [[-1180, 105]] },
    { id: 'E2', label: 'E2', width: 24, points: [[-1180, 210], [-1180, 325]], labelPositions: [[-1180, 268]] },

    { id: 'D', label: 'D', width: 24, points: [[-450, -210], [-560, -145], [-760, 0]], labelPositions: [[-615, -105]] },
    { id: 'D1', label: 'D1', width: 24, points: [[-890, 0], [-890, 210]], labelPositions: [[-890, 105]] },
    { id: 'D2', label: 'D2', width: 24, points: [[-890, 210], [-890, 330]], labelPositions: [[-890, 268]] },

    { id: 'V', label: 'V', width: 20, points: [[-460, 0], [-460, 210]], labelPositions: [[-460, 105]] },

    { id: 'C', label: 'C', width: 24, points: [[120, -210], [-30, -135], [-230, 0]], labelPositions: [[-65, -108]] },
    { id: 'C1', label: 'C1', width: 24, points: [[-230, 0], [-80, 210], [185, 515]], labelPositions: [[-155, 105]] },

    { id: 'AP1_2_LANE', label: '', width: 22, points: [[185, 515], [-145, 765]], labelPositions: [] },

    { id: 'K2', label: 'K2', width: 22, points: [[190, 210], [190, 335]], labelPositions: [[190, 272]] },
    { id: 'B2', label: 'B2', width: 20, points: [[190, 265], [55, 345]], labelPositions: [[125, 298]] },
    { id: 'K1', label: 'K1', width: 22, points: [[490, 210], [490, 335]], labelPositions: [[490, 272]] },
    { id: 'AP3_E', label: '', width: 22, points: [[880, 210], [670, 335]], labelPositions: [] },

    { id: 'B', label: 'B', width: 24, points: [[520, -210], [670, -140], [940, 0]], labelPositions: [[730, -105]] },
    { id: 'B1', label: 'B1', width: 24, points: [[940, 0], [1005, 65], [1012, 125], [965, 175], [880, 210]], labelPositions: [[1008, 105]] },

    { id: 'F', label: 'F', width: 24, points: [[980, -210], [1120, -145], [1360, 0]], labelPositions: [[1175, -105]] },

    { id: 'A1', label: 'A1', width: 24, points: [[1800, 0], [1800, -210]], labelPositions: [[1800, -105]] },
    {
      id: 'N5',
      label: 'N',
      width: 20,
      points: [[1800, -210], [1800, -340], [1765, -388], [1695, -405], [1310, -415], [1235, -445], [1220, -495]],
      labelPositions: [[1540, -410]]
    }
  ];

  const APRONS = [
    {
      id: 'APRON_4',
      name: 'APRON 4',
      labelPos: [-1020, 415],
      polygon: [
        [-1860, 295], [-1140, 295], [-930, 315], [-775, 365], [-610, 485], [-520, 585],
        [-645, 695], [-810, 535], [-965, 445], [-1155, 415], [-1860, 415]
      ]
    },
    {
      id: 'APRON_1',
      name: 'APRON 1',
      labelPos: [-5, 395],
      polygon: [
        [-130, 245], [-25, 245], [245, 520], [155, 585], [-145, 295]
      ]
    },
    {
      id: 'APRON_2',
      name: 'APRON 2',
      labelPos: [25, 665],
      polygon: [
        [155, 485], [245, 520], [-115, 815], [-210, 735]
      ]
    },
    {
      id: 'APRON_3',
      name: 'APRON 3',
      labelPos: [425, 365],
      polygon: [
        [135, 305], [710, 305], [710, 425], [135, 425]
      ]
    },
    {
      id: 'APRON_5',
      name: 'APRON 5',
      labelPos: [1120, -535],
      polygon: [
        [860, -565], [1310, -565], [1310, -475], [860, -475]
      ]
    }
  ];

  // Buildings positioned cleanly south of Tower sightline so Taxiway Alpha is 100% visible!
  const BUILDINGS = [
    {
      id: 'TERM_DOM_INT',
      name: 'TERMINAL',
      height: 15,
      color: '#162c3f',
      polygon: [
        [-1620, 425], [-1150, 425], [-960, 458], [-805, 550], [-660, 705],
        [-735, 765], [-880, 615], [-1020, 530], [-1180, 495], [-1620, 495]
      ]
    },
    {
      id: 'TERM_CENTRAL',
      name: 'VIP / OPS',
      height: 11,
      color: '#15293b',
      polygon: [
        [-600, 380], [-240, 380], [-75, 500], [-240, 635], [-330, 560],
        [-220, 475], [-330, 430], [-600, 430]
      ]
    },
    {
      id: 'BLDG_AP3',
      name: 'TEKNIK / KARGO',
      height: 14,
      color: '#15293b',
      polygon: [
        [150, 432], [690, 432], [690, 472], [150, 472]
      ]
    },
    {
      id: 'BLDG_AP5_A',
      name: 'HANGAR 5A',
      height: 13,
      color: '#15293b',
      polygon: [[870, -615], [1060, -615], [1060, -570], [870, -570]]
    },
    {
      id: 'BLDG_AP5_B',
      name: 'HANGAR 5B',
      height: 13,
      color: '#15293b',
      polygon: [[1090, -615], [1295, -615], [1295, -570], [1090, -570]]
    }
  ];

  const PATTERN_LINES = [
    {
      id: 'NORTH_PATTERN',
      name: 'NORTH TRAFFIC PATTERN',
      points: [
        [-1875, 0], [-2750, 0], [-2750, -1180], [2750, -1180], [2750, 0], [1875, 0]
      ]
    },
    {
      id: 'SOUTH_PATTERN',
      name: 'SOUTH TRAFFIC PATTERN',
      points: [
        [-1875, 0], [-2750, 0], [-2750, 1180], [2750, 1180], [2750, 0], [1875, 0]
      ]
    },
    {
      id: 'RWY_03L_21R_EXT',
      dashed: true,
      points: [[-2750, -210], [-1875, -210]]
    },
    {
      id: 'RWY_21R_EXT',
      dashed: true,
      points: [[1875, -210], [2750, -210]]
    },
    // Extended 5 NM & 10 NM Cardinal Approach Guides (subtle dashed)
    { id: 'WEST_10NM_AXIS', dashed: true, longRange: true, points: [[-18520, -105], [-2750, -105]] },
    { id: 'EAST_10NM_AXIS', dashed: true, longRange: true, points: [[2750, -105], [18520, -105]] },
    { id: 'NORTH_10NM_AXIS', dashed: true, longRange: true, points: [[0, -18520], [0, -1180]] },
    { id: 'SOUTH_10NM_AXIS', dashed: true, longRange: true, points: [[0, 1180], [0, 18520]] }
  ];

  const WAYPOINTS = [];

  function addGround(id, label, x, y, category = 'taxi') {
    WAYPOINTS.push({ id, label, x, y, z: 0, altFt: 0, type: 'ground', category });
  }

  function addAir(id, label, x, y, altFt, category = 'pattern') {
    WAYPOINTS.push({
      id,
      label,
      x,
      y,
      z: Math.round(altFt * FT_TO_M * 10) / 10,
      altFt,
      type: 'air',
      category
    });
  }

  // --- 1. RUNWAY 03R / 21L GROUND NODES ---
  addGround('R03R_THR', '03R THR', -1800, 0, 'runway');
  addGround('R03R_TDZ', '03R TDZ', -1500, 0, 'runway');
  addGround('R03R_E', '03R-E', -1180, 0, 'runway');
  addGround('R03R_D1', '03R-D1', -890, 0, 'runway');
  addGround('R03R_D', '03R-D', -760, 0, 'runway');
  addGround('R03R_V', '03R-V', -460, 0, 'runway');
  addGround('R03R_C', '03R-C/C1', -230, 0, 'runway');
  addGround('R03R_MID', '03R MID', 350, 0, 'runway');
  addGround('R03R_B', '03R-B/B1', 940, 0, 'runway');
  addGround('R03R_F', '03R-F', 1360, 0, 'runway');
  addGround('R21L_TDZ', '21L TDZ', 1560, 0, 'runway');
  addGround('R21L_THR', '21L THR', 1800, 0, 'runway');

  // --- 2. RUNWAY 03L / 21R GROUND NODES ---
  addGround('R03L_THR', '03L THR', -1800, -210, 'runway');
  addGround('R03L_TDZ', '03L TDZ', -1500, -210, 'runway');
  addGround('R03L_E', '03L-E', -1180, -210, 'runway');
  addGround('R03L_D', '03L-D', -450, -210, 'runway');
  addGround('R03L_C', '03L-C', 120, -210, 'runway');
  addGround('R03L_B', '03L-B', 520, -210, 'runway');
  addGround('R03L_F', '03L-F', 980, -210, 'runway');
  addGround('R21R_TDZ', '21R TDZ', 1500, -210, 'runway');
  addGround('R21R_THR', '21R THR', 1800, -210, 'runway');

  // --- 3. BETWEEN-RUNWAY & HIGH-SPEED TAXIWAY MIDPOINTS ---
  addGround('TWY_A2_N', 'A2', -1800, -105, 'taxi');
  addGround('TWY_E_MID', 'E', -1180, -105, 'taxi');
  addGround('TWY_D_MID', 'D', -605, -105, 'taxi');
  addGround('TWY_C_MID', 'C', -55, -105, 'taxi');
  addGround('TWY_B_MID', 'B', 730, -105, 'taxi');
  addGround('TWY_F_MID', 'F', 1170, -105, 'taxi');
  addGround('TWY_A1_N', 'A1', 1800, -105, 'taxi');

  // --- 4. CONNECTOR TAXIWAYS BETWEEN 03R/21L AND TAXIWAY A ---
  addGround('TWY_A2_S', 'A2-S', -1800, 105, 'taxi');
  addGround('TWY_E1', 'E1', -1180, 105, 'taxi');
  addGround('TWY_D1', 'D1', -890, 105, 'taxi');
  addGround('TWY_V1', 'V-N', -460, 75, 'taxi');
  addGround('TWY_V2', 'V-S', -460, 145, 'taxi');
  addGround('TWY_C1', 'C1', -155, 105, 'taxi');
  addGround('TWY_B1', 'B1', 1008, 105, 'taxi');
  addGround('TWY_A1_S', 'A1-S', 1800, 95, 'taxi');

  // --- 5. MAIN PARALLEL TAXIWAY A ---
  addGround('A_A2', 'A-A2', -1800, 210, 'taxi');
  addGround('A_W1', 'A-W1', -1490, 210, 'taxi');
  addGround('A_E1', 'A-E1', -1180, 210, 'taxi');
  addGround('A_D1', 'A-D1', -890, 210, 'taxi');
  addGround('A_W2', 'A-W2', -675, 210, 'taxi');
  addGround('A_V', 'A-V', -460, 210, 'taxi');
  addGround('A_C1', 'A-C1', -80, 210, 'taxi');
  addGround('A_K2', 'A-K2', 190, 210, 'taxi');
  addGround('A_MID', 'A-MID', 340, 210, 'taxi');
  addGround('A_K1', 'A-K1', 490, 210, 'taxi');
  addGround('A_B1', 'A-B1', 880, 210, 'taxi');
  addGround('A_E_1', 'A-E1', 1260, 210, 'taxi');
  addGround('A_E_2', 'A-E2', 1640, 210, 'taxi');
  addGround('A_CRV', 'A-A1', 1765, 172, 'taxi');

  // --- 6. APRON 4 TAXILANE & STANDS ---
  addGround('A3_ENT', 'A3', -1800, 325, 'apron');
  addGround('E2_ENT', 'E2', -1180, 325, 'apron');
  addGround('D2_ENT', 'D2', -890, 330, 'apron');

  [
    ['AP4_L1', 'AP4-1', -1680, 325],
    ['AP4_L2', 'AP4-2', -1540, 325],
    ['AP4_L3', 'AP4-3', -1400, 325],
    ['AP4_L4', 'AP4-4', -1280, 325],
    ['AP4_L5', 'AP4-5', -1040, 328],
    ['AP4_L6', 'AP4-6', -800, 378],
    ['AP4_L7', 'AP4-7', -705, 445],
    ['AP4_L8', 'AP4-8', -610, 535]
  ].forEach(([id, lbl, x, y]) => addGround(id, lbl, x, y, 'apron'));

  [
    ['S401', '401', -1760, 385],
    ['S402', '402', -1640, 385],
    ['S403', '403', -1520, 385],
    ['S404', '404', -1400, 385],
    ['S405', '405', -1280, 385],
    ['S406', '406', -1160, 388],
    ['S407', '407', -1035, 405],
    ['S408', '408', -915, 445],
    ['S409', '409', -815, 510],
    ['S410', '410', -725, 590],
    ['S411', '411', -645, 660]
  ].forEach(([id, lbl, x, y]) => addGround(id, `STAND ${lbl}`, x, y, 'stand'));

  // --- 7. APRON 1 & APRON 2 ---
  addGround('AP1_L1', 'AP1-N', -15, 285, 'apron');
  addGround('AP1_L2', 'AP1-M', 55, 365, 'apron');
  addGround('AP1_L3', 'AP1-S', 120, 440, 'apron');
  addGround('AP1_CRN', 'AP1/2', 185, 515, 'apron');
  addGround('AP2_L1', 'AP2-1', 105, 575, 'apron');
  addGround('AP2_L2', 'AP2-2', 20, 640, 'apron');
  addGround('AP2_L3', 'AP2-3', -65, 705, 'apron');

  [
    ['S101', '101', -55, 315],
    ['S102', '102', 10, 390],
    ['S103', '103', 75, 465],
    ['S201', '201', 65, 540],
    ['S202', '202', -20, 605],
    ['S203', '203', -105, 670],
    ['S204', '204', -155, 735]
  ].forEach(([id, lbl, x, y]) => addGround(id, `STAND ${lbl}`, x, y, 'stand'));

  // --- 8. APRON 3 ---
  addGround('K2_MID', 'K2', 190, 275, 'apron');
  addGround('B2_MID', 'B2', 125, 305, 'apron');
  addGround('K1_MID', 'K1', 490, 275, 'apron');
  addGround('AP3_L1', 'AP3-1', 190, 335, 'apron');
  addGround('AP3_L2', 'AP3-2', 340, 335, 'apron');
  addGround('AP3_L3', 'AP3-3', 490, 335, 'apron');
  addGround('AP3_L4', 'AP3-4', 640, 335, 'apron');

  [
    ['S301', '301', 190, 395],
    ['S302', '302', 290, 395],
    ['S303', '303', 390, 395],
    ['S304', '304', 490, 395],
    ['S305', '305', 590, 395],
    ['S306', '306', 670, 395]
  ].forEach(([id, lbl, x, y]) => addGround(id, `STAND ${lbl}`, x, y, 'stand'));

  // --- 9. NORTH TAXIWAY & APRON 5 ---
  addGround('N5_1', 'N1', 1800, -320, 'taxi');
  addGround('N5_2', 'N2', 1715, -402, 'taxi');
  addGround('N5_3', 'N3', 1480, -410, 'taxi');
  addGround('N5_4', 'N4', 1245, -440, 'apron');
  addGround('S501', 'STAND 501', 1220, -520, 'stand');
  addGround('S502', 'STAND 502', 1100, -520, 'stand');
  addGround('S503', 'STAND 503', 980, -520, 'stand');

  // ============================================================================
  // AIR WAYPOINTS (PROGRESSIVE GLIDESLOPE ALTITUDES + 5 NM & 10 NM CARDINAL FIXES)
  // ============================================================================
  // Short Final (~200 FT) & Outer Final / Upwind (~380 FT) -> natural ~3.2° approach & climb slope!
  addAir('F03R_SHORT', '03R SHORT FINAL', -2320, 0, 210, 'final');
  addAir('F03R_OUTER', '03R FINAL / UPWIND', -2750, 0, 380, 'final');
  addAir('F21L_SHORT', '21L SHORT FINAL', 2320, 0, 210, 'final');
  addAir('F21L_OUTER', '21L FINAL / UPWIND', 2750, 0, 380, 'final');

  addAir('F03L_SHORT', '03L SHORT FINAL', -2320, -210, 210, 'final');
  addAir('F03L_OUTER', '03L FINAL / UPWIND', -2750, -210, 380, 'final');
  addAir('F21R_SHORT', '21R SHORT FINAL', 2320, -210, 210, 'final');
  addAir('F21R_OUTER', '21R FINAL / UPWIND', 2750, -210, 380, 'final');

  // Base / Crosswind Vertical Legs (600 FT intermediate transition between 900 FT Downwind & 380 FT Final!)
  addAir('NP_W_MID', 'N-WEST BASE', -2750, -640, 600, 'pattern');
  addAir('NP_E_MID1', 'N-EAST BASE S', 2750, -520, 560, 'pattern');
  addAir('NP_E_MID2', 'N-EAST BASE N', 2750, -860, 720, 'pattern');

  addAir('SP_W_MID', 'S-WEST BASE', -2750, 590, 600, 'pattern');
  addAir('SP_E_MID1', 'S-EAST BASE N', 2750, 420, 560, 'pattern');
  addAir('SP_E_MID2', 'S-EAST BASE S', 2750, 800, 720, 'pattern');

  // North & South Downwind Legs (900 FT AGL — higher than Base/Final, natural visual circuit height!)
  const downwindXs = [-2750, -1960, -1180, -390, 390, 1180, 1960, 2750];
  downwindXs.forEach((x, idx) => {
    addAir(`NDW_${idx + 1}`, `N-DOWNWIND ${idx + 1}`, x, -1180, PATTERN_ALT_FT, 'pattern');
  });
  downwindXs.forEach((x, idx) => {
    addAir(`SDW_${idx + 1}`, `S-DOWNWIND ${idx + 1}`, x, 1180, PATTERN_ALT_FT, 'pattern');
  });

  // 2.5 NM Straight-In Intermediate Approach Fixes (750 FT)
  addAir('IFR_03L_3NM', '03L 2.5NM', -4630, -210, 750, 'ifr');
  addAir('IFR_03R_3NM', '03R 2.5NM', -4630, 0, 750, 'ifr');
  addAir('IFR_21R_3NM', '21R 2.5NM', 4630, -210, 750, 'ifr');
  addAir('IFR_21L_3NM', '21L 2.5NM', 4630, 0, 750, 'ifr');

  // ============================================================================
  // 5 NM (9,260 m) & 10 NM (18,520 m) CARDINAL WAYPOINTS (WEST, EAST, NORTH, SOUTH)
  // ============================================================================
  const D_5NM = 5 * NM_TO_M;   // 9,260 m
  const D_10NM = 10 * NM_TO_M; // 18,520 m

  // West (Batı — 03 Approach Axis)
  addAir('W_5NM', 'BATI 5 NM', -D_5NM, -105, 1500, 'outer_nm');
  addAir('W_10NM', 'BATI 10 NM', -D_10NM, -105, 2800, 'outer_nm');

  // East (Doğu — 21 Approach Axis)
  addAir('E_5NM', 'DOĞU 5 NM', D_5NM, -105, 1500, 'outer_nm');
  addAir('E_10NM', 'DOĞU 10 NM', D_10NM, -105, 2800, 'outer_nm');

  // North (Kuzey)
  addAir('N_5NM', 'KUZEY 5 NM', 0, -D_5NM, 1500, 'outer_nm');
  addAir('N_10NM', 'KUZEY 10 NM', 0, -D_10NM, 2800, 'outer_nm');

  // South (Güney)
  addAir('S_5NM', 'GÜNEY 5 NM', 0, D_5NM, 1500, 'outer_nm');
  addAir('S_10NM', 'GÜNEY 10 NM', 0, D_10NM, 2800, 'outer_nm');

  const WAYPOINT_MAP = {};
  WAYPOINTS.forEach((wp) => {
    WAYPOINT_MAP[wp.id] = wp;
  });

  function vectorToMagHeading(dx, dy) {
    const degFromPlusX = (Math.atan2(dy, dx) * 180) / Math.PI;
    let mag = (33 + degFromPlusX) % 360;
    if (mag <= 0) mag += 360;
    return mag;
  }

  function magHeadingToVector(magDeg) {
    const rad = ((magDeg - 33) * Math.PI) / 180;
    return { dx: Math.cos(rad), dy: Math.sin(rad) };
  }

  return {
    FT_TO_M,
    M_TO_FT,
    NM_TO_M,
    PATTERN_ALT_FT,
    PATTERN_ALT_M,
    TOWER,
    RUNWAYS,
    NAVAIDS,
    TAXIWAYS,
    APRONS,
    BUILDINGS,
    PATTERN_LINES,
    WAYPOINTS,
    WAYPOINT_MAP,
    vectorToMagHeading,
    magHeadingToVector
  };
});
