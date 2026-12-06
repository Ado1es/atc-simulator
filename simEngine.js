/**
 * Isomorphic ATC Simulation, Ground Vehicle & 3D Flight Kinematics Engine (v3)
 *
 * New in v3:
 *  - Controllable Ground Units: FOLLOW_ME, FIRE_TRUCK, AMBULANCE, PUSHBACK, PERSON, TRUCK
 *  - Real-time Speed Slider (customSpeedKt) synced across Radar & 3D Tower POV
 *  - Realistic 180-degree Backtrack / U-Turn smooth semicircular turn animation (zero instant snap!)
 *  - Progressive realistic circuit altitudes (900 FT Downwind -> 600 FT Base -> 380 FT Final -> 210 FT Short Final)
 *  - Weather (NONE / RAIN / SNOW), Placeable Puddles (purely visual), and Crash Smoke & Fire effects!
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    const airport = require('./airportData.js');
    module.exports = factory(airport);
  } else {
    root.SIM_ENGINE = factory(root.AIRPORT_DATA);
  }
})(typeof self !== 'undefined' ? self : this, function (AIRPORT) {
  const KT_TO_MPS = 0.514444;
  const FT_TO_M = AIRPORT.FT_TO_M;
  const M_TO_FT = AIRPORT.M_TO_FT;
  const GRAVITY = 9.81;

  const GROUND_UNIT_TYPES = ['FOLLOW_ME', 'FIRE_TRUCK', 'AMBULANCE', 'PUSHBACK', 'PERSON', 'TRUCK'];

  function isGroundVehicleUnit(unitType) {
    return GROUND_UNIT_TYPES.includes(unitType);
  }

  function computeZTime() {
    const now = new Date();
    const zHour = (now.getHours() + 24 - 3) % 24;
    const zMin = now.getMinutes();
    const zSec = now.getSeconds();
    const pad = (n) => String(n).padStart(2, '0');
    return {
      hhmm: `${pad(zHour)}:${pad(zMin)}`,
      hhmmss: `${pad(zHour)}:${pad(zMin)}:${pad(zSec)}`,
      compact: `${pad(zHour)}${pad(zMin)}Z`
    };
  }

  function angleDiff(target, current) {
    let d = target - current;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function parseLevelToMeters(levelStr, fallbackM) {
    if (!levelStr) return fallbackM;
    const s = String(levelStr).trim().toUpperCase();
    const flMatch = s.match(/^FL\s*(\d+)/);
    if (flMatch) {
      return Math.max(80, parseInt(flMatch[1], 10) * 100 * FT_TO_M);
    }
    const numMatch = s.match(/(\d+)/);
    if (numMatch) {
      const val = parseInt(numMatch[1], 10);
      if (val > 0) return val * FT_TO_M;
    }
    return fallbackM;
  }

  function getEnvelope(ac) {
    const ut = ac.unitType || 'AIRCRAFT';
    if (ut === 'PERSON') {
      return {
        isVehicle: true,
        taxiKt: 4,
        turnTaxiKt: 3,
        backtrackKt: 3,
        sliderMinKt: 0,
        sliderMaxKt: 14,
        taxiFilletRadiusM: 2.5,
        groundTurnRateRadSec: 1.4
      };
    }
    if (ut === 'PUSHBACK') {
      return {
        isVehicle: true,
        taxiKt: 12,
        turnTaxiKt: 8,
        backtrackKt: 7,
        sliderMinKt: 0,
        sliderMaxKt: 28,
        taxiFilletRadiusM: 10,
        groundTurnRateRadSec: 0.65
      };
    }
    if (ut === 'TRUCK') {
      return {
        isVehicle: true,
        taxiKt: 22,
        turnTaxiKt: 11,
        backtrackKt: 9,
        sliderMinKt: 0,
        sliderMaxKt: 55,
        taxiFilletRadiusM: 15,
        groundTurnRateRadSec: 0.48
      };
    }
    if (isGroundVehicleUnit(ut)) {
      // FOLLOW_ME, FIRE_TRUCK, AMBULANCE
      return {
        isVehicle: true,
        taxiKt: ut === 'FIRE_TRUCK' ? 30 : 26,
        turnTaxiKt: 14,
        backtrackKt: 11,
        sliderMinKt: 0,
        sliderMaxKt: 65,
        taxiFilletRadiusM: 11,
        groundTurnRateRadSec: 0.72
      };
    }

    if (ac.rules === 'VFR') {
      return {
        isVehicle: false,
        taxiKt: 15,
        turnTaxiKt: 9,
        backtrackKt: 5,
        rotateKt: 60,
        liftoffKt: 66,
        climbKt: 86,
        cruiseKt: 105,
        patternTurnKt: 84,
        approachKt: 68,
        touchdownKt: 56,
        minAirKt: 45,
        sliderMinKt: 0,
        sliderMaxKt: 160,
        idealTurnRadiusM: 330,
        taxiFilletRadiusM: 12,
        orbitRadiusM: 360,
        maxBankDeg: 25,
        turnRateRadSec: 0.18,
        groundTurnRateRadSec: 0.52, // Tight nosewheel 180° backtrack staying inside runway width!
        takeoffRollMaxM: 340
      };
    }
    return {
      isVehicle: false,
      taxiKt: 18,
      turnTaxiKt: 10,
      backtrackKt: 5.5,
      rotateKt: 132,
      liftoffKt: 142,
      climbKt: 162,
      cruiseKt: 185,
      patternTurnKt: 140,
      approachKt: 136,
      touchdownKt: 126,
      minAirKt: 85,
      sliderMinKt: 0,
      sliderMaxKt: 260,
      idealTurnRadiusM: 420,
      taxiFilletRadiusM: 15,
      orbitRadiusM: 560,
      maxBankDeg: 27,
      turnRateRadSec: 0.13,
      groundTurnRateRadSec: 0.46, // Realistic 7-8s 180° backtrack staying cleanly inside 45m runway!
      takeoffRollMaxM: 880
    };
  }

  // ============================================================================
  // EXACT TANGENT CIRCULAR FILLET SPLINE + 180° BACKTRACK LOOP EXPANDER
  // ============================================================================
  function buildFilletPath(startXY, resolvedRoute, isTaxiMode, env) {
    const rawPts = [{ x: startXY.x, y: startXY.y, z: startXY.z, wpIndex: -1, type: startXY.type }];
    resolvedRoute.forEach((w, idx) => {
      const prev = rawPts[rawPts.length - 1];
      if (Math.hypot(w.x - prev.x, w.y - prev.y) > 2.0) {
        rawPts.push({ x: w.x, y: w.y, z: w.z, wpIndex: idx, type: w.type, id: w.id, label: w.label });
      } else {
        prev.wpIndex = idx;
        prev.z = w.z;
        prev.type = w.type;
      }
    });

    if (rawPts.length < 2) return null;

    // Expand any ~180° interior U-turn / Backtrack reversal into a smooth teardrop turnaround
    // so aircraft NEVER snap 180° at a runway threshold or waypoint!
    const expandedCorners = [{ x: rawPts[0].x, y: rawPts[0].y }];
    const loopR = isTaxiMode ? Math.max(8, env.taxiFilletRadiusM * 0.95) : (env.idealTurnRadiusM || 320) * 0.75;

    for (let i = 1; i < rawPts.length - 1; i++) {
      const prev = expandedCorners[expandedCorners.length - 1];
      const curr = rawPts[i];
      const next = rawPts[i + 1];
      const a1 = Math.atan2(curr.y - prev.y, curr.x - prev.x);
      const a2 = Math.atan2(next.y - curr.y, next.x - curr.x);
      const turn = Math.abs(angleDiff(a2, a1));

      if (turn > Math.PI - 0.30) {
        // ~180° Backtrack Reversal at `curr`! Insert two offset helper corners forming a smooth U-turn loop!
        const ux = Math.cos(a1);
        const uy = Math.sin(a1);
        // Offset slightly right of incoming direction
        const px = -uy;
        const py = ux;
        expandedCorners.push({ x: curr.x - ux * loopR * 0.4 + px * loopR * 1.35, y: curr.y - uy * loopR * 0.4 + py * loopR * 1.35 });
        expandedCorners.push({ x: curr.x + ux * loopR * 0.9 + px * loopR * 0.35, y: curr.y + uy * loopR * 0.9 + py * loopR * 0.35 });
        expandedCorners.push({ x: curr.x - ux * loopR * 1.4, y: curr.y - uy * loopR * 1.4 });
      } else if (turn > 0.035) {
        expandedCorners.push({ x: curr.x, y: curr.y });
      }
    }
    expandedCorners.push({ x: rawPts[rawPts.length - 1].x, y: rawPts[rawPts.length - 1].y });

    // Filter out any degenerate short segments after expansion
    const corners = [expandedCorners[0]];
    for (let i = 1; i < expandedCorners.length; i++) {
      const p = corners[corners.length - 1];
      if (Math.hypot(expandedCorners[i].x - p.x, expandedCorners[i].y - p.y) > 2.5) {
        corners.push(expandedCorners[i]);
      }
    }
    if (corners.length < 2) return null;

    const numSegs = corners.length - 1;
    const segDirs = [];
    const segLens = [];
    for (let i = 0; i < numSegs; i++) {
      const dx = corners[i + 1].x - corners[i].x;
      const dy = corners[i + 1].y - corners[i].y;
      const len = Math.max(0.01, Math.hypot(dx, dy));
      segLens.push(len);
      segDirs.push({ ux: dx / len, uy: dy / len, angle: Math.atan2(dy, dx) });
    }

    const baseR = isTaxiMode ? env.taxiFilletRadiusM : (env.idealTurnRadiusM || 380);
    const cornerFillets = new Array(corners.length).fill(null);

    for (let k = 1; k < corners.length - 1; k++) {
      const dIn = segDirs[k - 1];
      const dOut = segDirs[k];
      const dot = Math.max(-1, Math.min(1, dIn.ux * dOut.ux + dIn.uy * dOut.uy));
      const dTheta = Math.acos(dot);

      if (dTheta < 0.035 || dTheta > Math.PI - 0.02) continue;

      const halfTan = Math.tan(dTheta * 0.5);
      const maxLeadIn = segLens[k - 1] * (k === 1 ? 0.82 : 0.47);
      const maxLeadOut = segLens[k] * (k === corners.length - 2 ? 0.82 : 0.47);
      const maxLead = Math.min(maxLeadIn, maxLeadOut);

      const idealLead = baseR * halfTan;
      const lead = Math.min(idealLead, maxLead);
      const radius = Math.max(2.5, lead / halfTan);

      const cross = dIn.ux * dOut.uy - dIn.uy * dOut.ux;
      const dir = cross >= 0 ? 1 : -1;

      const tInX = corners[k].x - dIn.ux * lead;
      const tInY = corners[k].y - dIn.uy * lead;
      const perpX = -dIn.uy * dir;
      const perpY = dIn.ux * dir;
      const cx = tInX + perpX * radius;
      const cy = tInY + perpY * radius;
      const startAlpha = Math.atan2(tInY - cy, tInX - cx);
      const arcLen = radius * dTheta;

      let maxTurnKt = env.turnTaxiKt;
      if (!isTaxiMode && !env.isVehicle) {
        const bankRad = ((env.maxBankDeg || 26) * Math.PI) / 180;
        const maxV_mps = Math.sqrt(radius * GRAVITY * Math.tan(bankRad));
        maxTurnKt = Math.max(env.minAirKt, Math.min(env.patternTurnKt, maxV_mps / KT_TO_MPS));
      }

      cornerFillets[k] = { lead, radius, dir, dTheta, cx, cy, startAlpha, arcLen, maxTurnKt };
    }

    const pieces = [];
    let totalLen = 0;

    for (let i = 0; i < numSegs; i++) {
      const startTrim = i > 0 && cornerFillets[i] ? cornerFillets[i].lead : 0;
      const endTrim = i < numSegs - 1 && cornerFillets[i + 1] ? cornerFillets[i + 1].lead : 0;
      const lineLen = Math.max(0, segLens[i] - startTrim - endTrim);

      const x1 = corners[i].x + segDirs[i].ux * startTrim;
      const y1 = corners[i].y + segDirs[i].uy * startTrim;
      const x2 = x1 + segDirs[i].ux * lineLen;
      const y2 = y1 + segDirs[i].uy * lineLen;

      if (lineLen > 0.05) {
        pieces.push({
          kind: 'LINE',
          s0: totalLen,
          s1: totalLen + lineLen,
          len: lineLen,
          x1,
          y1,
          x2,
          y2,
          heading: segDirs[i].angle
        });
        totalLen += lineLen;
      }

      if (i < numSegs - 1 && cornerFillets[i + 1]) {
        const f = cornerFillets[i + 1];
        pieces.push({
          kind: 'ARC',
          s0: totalLen,
          s1: totalLen + f.arcLen,
          len: f.arcLen,
          cx: f.cx,
          cy: f.cy,
          radius: f.radius,
          startAlpha: f.startAlpha,
          dTheta: f.dTheta,
          dir: f.dir,
          maxTurnKt: f.maxTurnKt
        });
        totalLen += f.arcLen;
      }
    }

    const previewPoints = [];
    const sampleStep = Math.max(12, Math.min(80, totalLen / 95));
    for (let s = 0; s <= totalLen; s += sampleStep) {
      const pt = evalSpline2D(pieces, totalLen, s);
      previewPoints.push([Math.round(pt.x), Math.round(pt.y)]);
    }
    const endPt = evalSpline2D(pieces, totalLen, totalLen);
    previewPoints.push([Math.round(endPt.x), Math.round(endPt.y)]);

    const stations = [];
    let minSearchS = 0;
    const searchStep = Math.max(6, totalLen / 350);
    for (let i = 0; i < rawPts.length; i++) {
      if (i === 0) {
        stations.push({ s: 0, z: rawPts[0].z, wpIndex: -1, type: rawPts[0].type });
      } else if (i === rawPts.length - 1) {
        stations.push({ s: totalLen, z: rawPts[i].z, wpIndex: rawPts[i].wpIndex, type: rawPts[i].type });
      } else {
        let bestS = minSearchS;
        let bestDist = Infinity;
        for (let s = minSearchS; s <= totalLen; s += searchStep) {
          const p = evalSpline2D(pieces, totalLen, s);
          const d = Math.hypot(p.x - rawPts[i].x, p.y - rawPts[i].y);
          if (d < bestDist) {
            bestDist = d;
            bestS = s;
          }
        }
        minSearchS = bestS;
        stations.push({ s: bestS, z: rawPts[i].z, wpIndex: rawPts[i].wpIndex, type: rawPts[i].type });
      }
    }

    return { pieces, totalLen, stations, previewPoints };
  }

  function evalSpline2D(pieces, totalLen, s) {
    const clampedS = Math.max(0, Math.min(totalLen, s));
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (clampedS <= p.s1 || i === pieces.length - 1) {
        const localS = Math.max(0, Math.min(p.len, clampedS - p.s0));
        const t = p.len > 0.0001 ? localS / p.len : 1;
        if (p.kind === 'LINE') {
          return {
            x: p.x1 + (p.x2 - p.x1) * t,
            y: p.y1 + (p.y2 - p.y1) * t,
            heading: p.heading,
            curvature: 0,
            dir: 0,
            radius: Infinity,
            maxTurnKt: Infinity
          };
        } else {
          const alpha = p.startAlpha + p.dir * p.dTheta * t;
          return {
            x: p.cx + Math.cos(alpha) * p.radius,
            y: p.cy + Math.sin(alpha) * p.radius,
            heading: normalizeAngle(alpha + p.dir * (Math.PI * 0.5)),
            curvature: p.dir / p.radius,
            dir: p.dir,
            radius: p.radius,
            maxTurnKt: p.maxTurnKt
          };
        }
      }
    }
    return { x: 0, y: 0, heading: 0, curvature: 0, dir: 0, radius: Infinity, maxTurnKt: Infinity };
  }

  function evalAltitudeAndPhase(stations, s, env, currentSpeedKt) {
    if (env.isVehicle) {
      return { z: 0, phase: 'GROUND', targetPitch: 0 };
    }

    let stA = stations[0];
    let stB = stations[stations.length - 1];
    for (let i = 0; i < stations.length - 1; i++) {
      if (s <= stations[i + 1].s + 0.01 || i === stations.length - 2) {
        stA = stations[i];
        stB = stations[i + 1];
        break;
      }
    }

    const segLen = Math.max(1, stB.s - stA.s);
    const localS = Math.max(0, Math.min(segLen, s - stA.s));
    const u = localS / segLen;
    const dz = stB.z - stA.z;

    // 1. Takeoff & Initial Climb: Ground -> Air
    if (stA.z <= 1.5 && stB.z > 5) {
      const alreadyRollingFast = stA.s > 250 && currentSpeedKt >= env.rotateKt * 0.82;
      const rollDist = alreadyRollingFast
        ? Math.min(50, segLen * 0.08)
        : Math.min(env.takeoffRollMaxM, segLen * 0.38);

      if (localS < rollDist) {
        const rollFrac = localS / Math.max(1, rollDist);
        const rotPitch = rollFrac > 0.78 ? ((rollFrac - 0.78) / 0.22) * 8.0 : 0;
        return { z: 0, phase: 'TAKEOFF_ROLL', targetPitch: rotPitch };
      }

      const climbSpan = Math.max(1, segLen - rollDist);
      const uClimb = Math.max(0, Math.min(1, (localS - rollDist) / climbSpan));
      const z = uClimb * stB.z;
      const geoSlopeDeg = (Math.atan2(stB.z, climbSpan) * 180) / Math.PI;
      // Gentle, realistic climb pitch (clamped <= 9.5 deg so never rocket-steep!)
      const climbPitch = uClimb > 0.90
        ? 2.0 + (1 - (uClimb - 0.90) / 0.10) * 5.5
        : Math.min(9.5, Math.max(4.5, geoSlopeDeg + 2.8));
      return { z, phase: 'CLIMB', targetPitch: climbPitch };
    }

    // 2. Final Approach & Landing: Air -> Ground
    if (stA.z > 5 && stB.z <= 1.5) {
      let z = (1 - u) * stA.z;
      let pitch = 2.0; // Natural stabilized approach attitude
      if (z < 15 && z > 0.05) {
        const flareFrac = 1 - z / 15;
        z = z * (1 - 0.18 * flareFrac);
        pitch = 2.0 + flareFrac * 2.5; // Gentle 4.5 deg flare
      } else if (u >= 0.995) {
        z = 0;
        pitch = 0.4;
      }
      return {
        z: Math.max(0, z),
        phase: z <= 0.2 ? 'LANDING_ROLLOUT' : 'APPROACH',
        targetPitch: pitch
      };
    }

    // 3. Airborne Progressive Climb / Descent / Level between Air Waypoints
    if (stA.z > 2 && stB.z > 2) {
      // Smoothstep vertical transition so descent from Downwind (900ft) -> Base (600ft) -> Final (380ft) -> Short Final (210ft) is silky smooth!
      const smoothU = u * u * (3 - 2 * u);
      const z = stA.z + smoothU * dz;
      const slopeDeg = (Math.atan2(dz, segLen) * 180) / Math.PI;
      const clampedPitch = Math.max(-2.0, Math.min(7.5, 1.8 + slopeDeg * 0.75));
      return {
        z,
        phase: dz < -5 ? 'DESCENT' : dz > 5 ? 'CLIMB' : 'CRUISE',
        targetPitch: clampedPitch
      };
    }

    return { z: 0, phase: 'GROUND', targetPitch: 0 };
  }

  // ============================================================================
  // SIMULATION WORLD INSTANCE
  // ============================================================================
  function createSimulationWorld() {
    let simSpeed = 1.0;
    let simPaused = false;
    let nextAcSeq = 10;
    let nextPuddleSeq = 1;

    const atis = {
      infoCode: 'A',
      windDir: 30,
      windSpeed: 12,
      temp: 19,
      dewPoint: 8,
      qnh: 1016,
      visibility: 9999
    };

    const weather = {
      precip: 'NONE' // 'NONE' | 'RAIN' | 'SNOW'
    };

    const puddles = []; // Array of { id, x, y, radius }
    const aircraftMap = new Map();

    function getSmartHeadingForWaypoint(wp) {
      if (!wp) return 0;
      const windFavors03 = Math.cos(((atis.windDir - 33) * Math.PI) / 180) >= -0.1;
      if (wp.category === 'stand') {
        return wp.y > 0 ? -Math.PI / 2 : Math.PI / 2;
      }
      if (wp.category === 'runway') {
        if (wp.id.startsWith('R03') && wp.id.endsWith('THR')) return 0;
        if (wp.id.startsWith('R21') && wp.id.endsWith('THR')) return Math.PI;
        return windFavors03 ? 0 : Math.PI;
      }
      if (wp.type === 'air') {
        // 5 NM / 10 NM Cardinal points face directly inbound toward the airport!
        if (wp.id.startsWith('W_')) return 0;           // West -> East (033)
        if (wp.id.startsWith('E_')) return Math.PI;     // East -> West (213)
        if (wp.id.startsWith('N_')) return Math.PI / 2; // North -> South
        if (wp.id.startsWith('S_')) return -Math.PI / 2;// South -> North
        if (wp.id.includes('03L') || wp.id.includes('03R')) return 0;
        if (wp.id.includes('21L') || wp.id.includes('21R')) return Math.PI;
        if (wp.id.startsWith('NDW_') || wp.id.startsWith('SDW_')) {
          return windFavors03 ? Math.PI : 0;
        }
        if (wp.id.startsWith('NP_W')) return Math.PI / 2;  // Base toward 03 final
        if (wp.id.startsWith('SP_W')) return -Math.PI / 2;
        if (wp.id.startsWith('NP_E')) return Math.PI / 2;
        if (wp.id.startsWith('SP_E')) return -Math.PI / 2;
      }
      return windFavors03 ? 0 : Math.PI;
    }

    function createAircraft(cfg) {
      const unitType = cfg.unitType || 'AIRCRAFT';
      const isVeh = isGroundVehicleUnit(unitType);
      const wp = cfg.waypointId ? AIRPORT.WAYPOINT_MAP[cfg.waypointId] : null;
      const x = typeof cfg.x === 'number' ? cfg.x : (wp ? wp.x : 0);
      const y = typeof cfg.y === 'number' ? cfg.y : (wp ? wp.y : 210);
      const isAirSpawn = isVeh ? false : (cfg.airborne !== undefined ? cfg.airborne : (wp ? wp.type === 'air' : false));
      const rules = isVeh ? 'GND' : (cfg.rules === 'VFR' ? 'VFR' : 'IFR');
      const defaultAltFt = isAirSpawn ? (wp && wp.altFt ? wp.altFt : (rules === 'VFR' ? 900 : 1500)) : 0;
      const assignedLevel = isVeh ? 'GND' : (cfg.assignedLevel || `${defaultAltFt || 900} FT`);
      const z = isAirSpawn ? (typeof cfg.z === 'number' ? cfg.z : defaultAltFt * FT_TO_M) : 0;
      const headingRad = typeof cfg.headingRad === 'number' ? cfg.headingRad : getSmartHeadingForWaypoint(wp);

      const id = cfg.id || `AC_${++nextAcSeq}`;
      const defaultPrefixes = {
        FOLLOW_ME: 'FLW',
        FIRE_TRUCK: 'ITF',
        AMBULANCE: 'AMB',
        PUSHBACK: 'PSH',
        PERSON: 'PRS',
        TRUCK: 'TIR'
      };
      const defaultCs = isVeh ? `${defaultPrefixes[unitType] || 'GND'}-${nextAcSeq}` : `THY${100 + nextAcSeq}`;

      const ac = {
        id,
        unitType,
        callsign: (cfg.callsign || defaultCs).toUpperCase(),
        rules,
        aircraftType: isVeh ? unitType : (cfg.aircraftType || (rules === 'VFR' ? 'C172' : 'B738')),
        adepAdes: cfg.adepAdes || (isVeh ? 'MEYDAN İÇİ' : rules === 'VFR' ? 'LTAC LOCAL' : 'LTBA / LTAC'),
        airway: cfg.airway || (isVeh ? 'GND' : rules === 'VFR' ? 'VFR' : 'UW73'),
        squawk: cfg.squawk || (isVeh ? '0000' : rules === 'VFR' ? '7000' : String(4200 + (nextAcSeq % 70))),
        assignedLevel,
        star: cfg.star || (isVeh ? unitType : rules === 'VFR' ? 'VFR PATTERN' : 'ESB1A'),

        x,
        y,
        z,
        headingRad,
        magHeading: Math.round(AIRPORT.vectorToMagHeading(Math.cos(headingRad), Math.sin(headingRad))),
        pitchDeg: isAirSpawn ? 2.0 : 0,
        bankDeg: 0,
        speedKt: 0,
        customSpeedKt: typeof cfg.customSpeedKt === 'number' ? cfg.customSpeedKt : null,
        verticalRateFpm: 0,

        smokeOn: !!cfg.smokeOn,
        fireOn: !!cfg.fireOn,

        activeCommand: cfg.activeCommand || (isAirSpawn ? 'FLY' : 'IDLE'),
        activeRoute: [],
        routeIndex: 0,
        spline: null,
        splineS: 0,
        aligningToSpline: false,
        orbitCenter: null,
        holdAnchor: null
      };

      const env = getEnvelope(ac);
      if (isAirSpawn) ac.speedKt = env.cruiseKt;

      aircraftMap.set(id, ac);
      return ac;
    }

    function resolvePointInput(item) {
      if (!item) return null;
      if (typeof item === 'string') return AIRPORT.WAYPOINT_MAP[item] || null;
      if (typeof item === 'object' && typeof item.x === 'number' && typeof item.y === 'number') {
        return {
          id: item.id || 'FREE_PT',
          label: item.label || 'NOKTA',
          x: item.x,
          y: item.y,
          z: item.z || 0,
          altFt: item.altFt || 0,
          type: item.type || 'ground'
        };
      }
      return null;
    }

    function teleportAircraft(ac, waypointInputs) {
      const list = Array.isArray(waypointInputs) ? waypointInputs : [waypointInputs];
      const valid = list.map(resolvePointInput).filter(Boolean);
      if (valid.length === 0) {
        return {
          ok: false,
          error: 'Işınlamak (IŞINLA) için önce harita üzerinden bir nokta seçin!'
        };
      }

      const targetWp = valid[valid.length - 1];
      const env = getEnvelope(ac);

      if (env.isVehicle && targetWp.type === 'air') {
        return {
          ok: false,
          error: 'Yer araçları ve personel mavi hava noktasına ışınlanamaz! Kırmızı yer noktası seçin.'
        };
      }

      ac.x = targetWp.x;
      ac.y = targetWp.y;
      ac.activeRoute = [];
      ac.routeIndex = 0;
      ac.spline = null;
      ac.splineS = 0;
      ac.aligningToSpline = false;
      ac.orbitCenter = null;
      ac.holdAnchor = null;
      ac.bankDeg = 0;
      ac.verticalRateFpm = 0;

      if (valid.length >= 2) {
        const prevWp = valid[valid.length - 2];
        ac.headingRad = Math.atan2(targetWp.y - prevWp.y, targetWp.x - prevWp.x);
      } else {
        ac.headingRad = getSmartHeadingForWaypoint(targetWp);
      }

      if (targetWp.type === 'air' && !env.isVehicle) {
        ac.z = targetWp.z || AIRPORT.PATTERN_ALT_M;
        ac.speedKt = ac.customSpeedKt !== null ? ac.customSpeedKt : env.patternTurnKt;
        ac.pitchDeg = 2.0;
        ac.activeCommand = 'FLY';
      } else {
        ac.z = 0;
        ac.speedKt = 0;
        ac.pitchDeg = 0;
        ac.activeCommand = 'IDLE';
      }

      ac.magHeading = Math.round(
        AIRPORT.vectorToMagHeading(Math.cos(ac.headingRad), Math.sin(ac.headingRad))
      );
      return { ok: true, targetLabel: targetWp.label };
    }

    function assignCommand(ac, command, waypointInputs) {
      const cmd = String(command || '').toUpperCase();
      if (cmd === 'TELEPORT') {
        return teleportAircraft(ac, waypointInputs);
      }

      const validWaypoints = Array.isArray(waypointInputs)
        ? waypointInputs.map(resolvePointInput).filter(Boolean)
        : [];

      const isCurrentlyAirborne = ac.z > 3.0;
      const env = getEnvelope(ac);

      if (env.isVehicle && (cmd === 'FLY' || cmd === 'ORBIT')) {
        return {
          ok: false,
          error: 'Yer aracı / personel havalanamaz! Yerde yönlendirmek için TAXI, durdurmak için HOLD veya IŞINLA kullanın.'
        };
      }

      if (cmd === 'TAXI') {
        if (isCurrentlyAirborne) {
          return {
            ok: false,
            error: 'Havadaki uçağa doğrudan TAXI verilemez! İniş için yer noktası seçip FLY kullanın.'
          };
        }
        if (validWaypoints.some((w) => w.type === 'air')) {
          return {
            ok: false,
            error: 'TAXI rotasında mavi hava noktası kullanılamaz! Kırmızı yer noktalarını seçin.'
          };
        }
        if (validWaypoints.length === 0) {
          return {
            ok: false,
            error: 'TAXI hareketi için haritadan en az bir yer noktası seçmelisiniz.'
          };
        }

        const resolvedRoute = validWaypoints.map((w) => ({
          id: w.id,
          label: w.label,
          x: w.x,
          y: w.y,
          z: 0,
          type: 'ground'
        }));

        const spline = buildFilletPath({ x: ac.x, y: ac.y, z: 0, type: 'ground' }, resolvedRoute, true, env);
        ac.activeCommand = 'TAXI';
        ac.activeRoute = resolvedRoute;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        // Enable smooth forward turnaround / backtrack animation whenever initial leg differs by > 28 degrees!
        if (spline && spline.pieces.length > 0) {
          const initTan = evalSpline2D(spline.pieces, spline.totalLen, 0).heading;
          ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.48;
        } else {
          ac.aligningToSpline = false;
        }
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true };
      }

      if (cmd === 'FLY') {
        if (validWaypoints.length === 0) {
          if (!isCurrentlyAirborne) {
            return {
              ok: false,
              error: 'Yerdeki uçağı kaldırmak için pist/hava noktalarından oluşan bir rota çizip FLY butonuna basın.'
            };
          }
          ac.activeCommand = 'FLY';
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          ac.splineS = 0;
          ac.orbitCenter = null;
          ac.holdAnchor = null;
          return { ok: true };
        }

        const hasAnyAirNode = validWaypoints.some((w) => w.type === 'air');
        const resolvedRoute = validWaypoints.map((w, idx) => {
          if (w.type === 'air') {
            // Use each Air waypoint's progressive natural altitude (e.g. 10NM 2800ft -> 5NM 1500ft -> Downwind 900ft -> Base 600ft -> Final 380ft -> Short Final 210ft)!
            const targetZ = w.z || AIRPORT.PATTERN_ALT_M;
            return { id: w.id, label: w.label, x: w.x, y: w.y, z: targetZ, type: 'air' };
          } else {
            if (!hasAnyAirNode && !isCurrentlyAirborne && idx === validWaypoints.length - 1) {
              const liftZ = Math.min(parseLevelToMeters(ac.assignedLevel, AIRPORT.PATTERN_ALT_M), AIRPORT.PATTERN_ALT_M);
              return { id: w.id, label: w.label, x: w.x, y: w.y, z: liftZ, type: 'air' };
            }
            return { id: w.id, label: w.label, x: w.x, y: w.y, z: 0, type: 'ground' };
          }
        });

        const spline = buildFilletPath(
          { x: ac.x, y: ac.y, z: ac.z, type: isCurrentlyAirborne ? 'air' : 'ground' },
          resolvedRoute,
          false,
          env
        );

        ac.activeCommand = 'FLY';
        ac.activeRoute = resolvedRoute;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        if (spline && spline.pieces.length > 0) {
          const initTan = evalSpline2D(spline.pieces, spline.totalLen, 0).heading;
          ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.42;
        } else {
          ac.aligningToSpline = false;
        }
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true };
      }

      if (cmd === 'ORBIT') {
        if (!isCurrentlyAirborne && validWaypoints.length === 0) {
          return {
            ok: false,
            error: 'Yerdeki uçak ORBIT yapamaz! Havalandıktan sonra veya bir hava rotası sonunda ORBIT verebilirsiniz.'
          };
        }
        ac.activeCommand = 'ORBIT';
        ac.holdAnchor = null;

        if (validWaypoints.length > 0) {
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.type === 'air' ? (w.z || AIRPORT.PATTERN_ALT_M) : 0,
            type: w.type
          }));
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.spline = buildFilletPath(
            { x: ac.x, y: ac.y, z: ac.z, type: isCurrentlyAirborne ? 'air' : 'ground' },
            resolvedRoute,
            false,
            env
          );
          ac.splineS = 0;
          ac.orbitCenter = null;
        } else {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          const r = env.orbitRadiusM;
          const perpAngle = ac.headingRad + Math.PI / 2;
          ac.orbitCenter = {
            x: ac.x + Math.cos(perpAngle) * r,
            y: ac.y + Math.sin(perpAngle) * r,
            z: ac.z,
            radius: r,
            dir: 1
          };
        }
        return { ok: true };
      }

      if (cmd === 'HOLD') {
        ac.activeCommand = 'HOLD';
        ac.orbitCenter = null;
        if (!isCurrentlyAirborne) {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          ac.holdAnchor = { groundHold: true, x: ac.x, y: ac.y };
          return { ok: true };
        }
        if (validWaypoints.length > 0) {
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.z || ac.z,
            type: 'air'
          }));
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.spline = buildFilletPath({ x: ac.x, y: ac.y, z: ac.z, type: 'air' }, resolvedRoute, false, env);
          ac.splineS = 0;
          ac.holdAnchor = null;
        } else {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          startRacetrackHold(ac, env);
        }
        return { ok: true };
      }

      return { ok: false, error: `Bilinmeyen komut: ${cmd}` };
    }

    function startRacetrackHold(ac, env) {
      ac.holdAnchor = {
        groundHold: false,
        fixX: ac.x,
        fixY: ac.y,
        z: ac.z,
        inboundRad: ac.headingRad,
        radius: env.orbitRadiusM * 0.78,
        legLenM: ac.rules === 'VFR' ? 900 : 1380,
        phase: 'TURN_OUTBOUND',
        turnProgress: 0,
        legProgressM: 0
      };
    }

    // ========================================================================
    // 3D KINEMATICS STEPPER (SMOOTH BACKTRACK + SPEED SLIDER + SPLINE)
    // ========================================================================
    function stepAircraft(ac, dt) {
      const env = getEnvelope(ac);
      const prevZ = ac.z;

      // 1. IDLE or GROUND HOLD
      if (ac.activeCommand === 'IDLE' || (ac.activeCommand === 'HOLD' && ac.holdAnchor && ac.holdAnchor.groundHold)) {
        ac.speedKt = Math.max(0, ac.speedKt - 16 * dt);
        ac.pitchDeg += (0 - ac.pitchDeg) * Math.min(1, 5 * dt);
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 5 * dt);
        if (ac.speedKt > 0.1) {
          const stepM = ac.speedKt * KT_TO_MPS * dt;
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
        }
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 2. FOLLOWING EXACT FILLET SPLINE ROUTE
      if (ac.spline && ac.splineS < ac.spline.totalLen) {
        const sp = ac.spline;
        const remTotal = sp.totalLen - ac.splineS;
        const cur2D = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
        const altInfo = evalAltitudeAndPhase(sp.stations, ac.splineS, env, ac.speedKt);

        const lookAhead1 = evalSpline2D(sp.pieces, sp.totalLen, Math.min(sp.totalLen, ac.splineS + 160));
        const lookAhead2 = evalSpline2D(sp.pieces, sp.totalLen, Math.min(sp.totalLen, ac.splineS + 340));
        const upcomingTurnLimitKt = Math.min(cur2D.maxTurnKt, lookAhead1.maxTurnKt, lookAhead2.maxTurnKt);

        let desiredKt = env.taxiKt;
        let accelKtPerSec = 10;
        let decelKtPerSec = 14;

        if (ac.aligningToSpline && ac.z <= 2.5) {
          // Smooth slow forward speed during Ground Backtrack / 180° turnaround!
          desiredKt = env.backtrackKt || 8;
          accelKtPerSec = 6;
          decelKtPerSec = 10;
        } else if (ac.activeCommand === 'TAXI' || env.isVehicle) {
          desiredKt = Math.min(env.taxiKt, upcomingTurnLimitKt);
          if (remTotal < 45) {
            desiredKt = Math.max(Math.min(4, env.taxiKt), env.taxiKt * (remTotal / 45));
          }
          accelKtPerSec = 8;
          decelKtPerSec = 12;
        } else {
          const hasFutureAir = sp.stations.some((st) => st.s > ac.splineS + 5 && st.z > 5);
          if (altInfo.phase === 'TAKEOFF_ROLL') {
            desiredKt = env.liftoffKt;
            accelKtPerSec = ac.rules === 'VFR' ? 10 : 12.5;
          } else if (altInfo.phase === 'CLIMB') {
            desiredKt = Math.min(env.climbKt, upcomingTurnLimitKt);
            accelKtPerSec = 8;
            decelKtPerSec = 11;
          } else if (altInfo.phase === 'APPROACH' || altInfo.phase === 'DESCENT') {
            desiredKt = altInfo.z < 18 ? env.touchdownKt : Math.min(env.approachKt, upcomingTurnLimitKt);
            accelKtPerSec = 7;
            decelKtPerSec = 10;
          } else if (altInfo.phase === 'LANDING_ROLLOUT' || (altInfo.phase === 'GROUND' && !hasFutureAir)) {
            desiredKt = remTotal < 90
              ? Math.max(7, env.taxiKt * 0.65)
              : Math.max(env.taxiKt + 4, Math.min(58, remTotal * 0.085));
            desiredKt = Math.min(desiredKt, upcomingTurnLimitKt);
            decelKtPerSec = 11.5;
          } else if (altInfo.phase === 'GROUND' && hasFutureAir) {
            desiredKt = env.rotateKt;
            accelKtPerSec = 12.5;
          } else {
            desiredKt = Math.min(env.cruiseKt, upcomingTurnLimitKt);
            accelKtPerSec = 8;
            decelKtPerSec = 12;
          }
        }

        // Apply Instructor's Real-Time Speed Slider Override if set!
        if (ac.customSpeedKt !== null) {
          desiredKt = ac.z > 3
            ? Math.max(20, ac.customSpeedKt)
            : Math.max(0, ac.customSpeedKt);
          // Still slow down gently at very end of ground taxi stop unless slider=0
          if (ac.activeCommand === 'TAXI' && remTotal < 18 && desiredKt > 6) {
            desiredKt = 6;
          }
        }

        if (ac.speedKt < desiredKt) {
          ac.speedKt = Math.min(desiredKt, ac.speedKt + accelKtPerSec * dt);
        } else {
          ac.speedKt = Math.max(desiredKt, ac.speedKt - decelKtPerSec * dt);
        }

        const stepM = ac.speedKt * KT_TO_MPS * dt;

        // REALISTIC SMOOTH BACKTRACK / INITIAL ALIGNMENT ARC (No instant 180° snap!)
        if (ac.aligningToSpline) {
          const isGround = ac.z <= 2.5;
          const lookDist = isGround ? Math.max(28, env.taxiFilletRadiusM * 1.8) : Math.max(180, ac.speedKt * 1.6);
          const lookS = Math.min(sp.totalLen, ac.splineS + lookDist);
          const targetPt = evalSpline2D(sp.pieces, sp.totalLen, lookS);
          const toTargetAng = Math.atan2(targetPt.y - ac.y, targetPt.x - ac.x);
          const diff = angleDiff(toTargetAng, ac.headingRad);

          const turnRate = isGround ? env.groundTurnRateRadSec : env.turnRateRadSec * 1.4;
          const maxTurn = turnRate * dt;
          if (stepM > 0.01) {
            ac.headingRad += Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn;
            ac.x += Math.cos(ac.headingRad) * stepM;
            ac.y += Math.sin(ac.headingRad) * stepM;
          }

          // Project closest station s along the first piece so splineS tracks smoothly as we turn onto the line
          let bestS = ac.splineS;
          let bestDist = Infinity;
          const scanEnd = Math.min(sp.totalLen, ac.splineS + lookDist * 1.5);
          for (let s = ac.splineS; s <= scanEnd; s += isGround ? 3 : 12) {
            const p = evalSpline2D(sp.pieces, sp.totalLen, s);
            const d = Math.hypot(p.x - ac.x, p.y - ac.y);
            if (d < bestDist) {
              bestDist = d;
              bestS = s;
            }
          }
          ac.splineS = bestS;

          const alignedPt = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
          const headErr = Math.abs(angleDiff(alignedPt.heading, ac.headingRad));
          const targetBank = !isGround ? Math.max(-(env.maxBankDeg || 25), Math.min(env.maxBankDeg || 25, (diff / 0.35) * 23)) : 0;
          ac.bankDeg += (targetBank - ac.bankDeg) * Math.min(1, 4 * dt);

          if (headErr < 0.08 && bestDist < (isGround ? 8 : 30)) {
            ac.aligningToSpline = false;
          }
        } else {
          // EXACT ZERO-OVERSHOOT SPLINE TRACKING!
          ac.splineS = Math.min(sp.totalLen, ac.splineS + stepM);
          const next2D = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
          const nextAlt = evalAltitudeAndPhase(sp.stations, ac.splineS, env, ac.speedKt);

          ac.x = next2D.x;
          ac.y = next2D.y;
          ac.z = nextAlt.z;

          if (stepM > 0.002) {
            const hDiff = angleDiff(next2D.heading, ac.headingRad);
            if (Math.abs(hDiff) > 0.02) {
              const maxRate = (ac.z <= 2.5 ? (env.groundTurnRateRadSec || 0.45) * 1.6 : 0.8) * dt;
              ac.headingRad += Math.abs(hDiff) <= maxRate ? hDiff : Math.sign(hDiff) * maxRate;
            } else {
              ac.headingRad = next2D.heading;
            }
          }

          const rollLeadS = Math.min(sp.totalLen, ac.splineS + ac.speedKt * KT_TO_MPS * 1.1);
          const lead2D = evalSpline2D(sp.pieces, sp.totalLen, rollLeadS);
          const activeCurv = Math.abs(next2D.curvature) > 0.0001 ? next2D : (Math.abs(lead2D.curvature) > 0.0001 ? lead2D : next2D);

          let targetBank = 0;
          if (!env.isVehicle && ac.z > 3.5 && Math.abs(activeCurv.curvature) > 0.0001) {
            const vMps = ac.speedKt * KT_TO_MPS;
            const idealBankRad = Math.atan((vMps * vMps * Math.abs(activeCurv.curvature)) / GRAVITY);
            targetBank = activeCurv.dir * Math.min(env.maxBankDeg, (idealBankRad * 180) / Math.PI);
          }
          ac.bankDeg += (targetBank - ac.bankDeg) * Math.min(1, 3.8 * dt);
          ac.pitchDeg += (nextAlt.targetPitch - ac.pitchDeg) * Math.min(1, 3.5 * dt);
        }

        let passedIdx = 0;
        for (const st of sp.stations) {
          if (st.wpIndex >= 0 && ac.splineS >= st.s - 18) {
            passedIdx = st.wpIndex + 1;
          }
        }
        ac.routeIndex = Math.min(ac.activeRoute.length, passedIdx);

        if (ac.splineS >= sp.totalLen - 0.05) {
          ac.spline = null;
          ac.splineS = 0;
          ac.activeRoute = [];
          ac.routeIndex = 0;

          if (ac.activeCommand === 'TAXI' || env.isVehicle || (ac.activeCommand === 'FLY' && ac.z <= 1.5)) {
            ac.z = 0;
            ac.speedKt = 0;
            ac.pitchDeg = 0;
            ac.bankDeg = 0;
            ac.activeCommand = 'IDLE';
          } else if (ac.activeCommand === 'ORBIT') {
            const r = env.orbitRadiusM;
            const perpAngle = ac.headingRad + Math.PI / 2;
            ac.orbitCenter = {
              x: ac.x + Math.cos(perpAngle) * r,
              y: ac.y + Math.sin(perpAngle) * r,
              z: Math.max(ac.z, 180),
              radius: r,
              dir: 1
            };
          } else if (ac.activeCommand === 'HOLD') {
            startRacetrackHold(ac, env);
          }
        }

        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 3. CONTINUOUS LEVEL FLIGHT (Airborne FLY after finishing waypoints)
      if (ac.activeCommand === 'FLY' && ac.z > 1.5 && !env.isVehicle) {
        const targetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.cruiseKt;
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.2 * dt);
        ac.pitchDeg += (2.0 - ac.pitchDeg) * Math.min(1, 3.5 * dt);
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 3.8 * dt);
        const stepM = ac.speedKt * KT_TO_MPS * dt;
        ac.x += Math.cos(ac.headingRad) * stepM;
        ac.y += Math.sin(ac.headingRad) * stepM;
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 4. CONTINUOUS 360° ORBIT
      if (ac.activeCommand === 'ORBIT' && ac.orbitCenter && !env.isVehicle) {
        const oc = ac.orbitCenter;
        const targetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.patternTurnKt;
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.2 * dt);
        const speedMps = ac.speedKt * KT_TO_MPS;
        const angularVel = (speedMps / oc.radius) * oc.dir;
        const radialAngle = Math.atan2(ac.y - oc.y, ac.x - oc.x) + angularVel * dt;

        ac.x = oc.x + Math.cos(radialAngle) * oc.radius;
        ac.y = oc.y + Math.sin(radialAngle) * oc.radius;
        ac.z = oc.z;
        ac.headingRad = normalizeAngle(radialAngle + (Math.PI / 2) * oc.dir);
        ac.bankDeg += (22 * oc.dir - ac.bankDeg) * Math.min(1, 4 * dt);
        ac.pitchDeg += (2.2 - ac.pitchDeg) * Math.min(1, 4 * dt);
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 5. AIRBORNE RACETRACK HOLD
      if (ac.activeCommand === 'HOLD' && ac.holdAnchor && !ac.holdAnchor.groundHold && !env.isVehicle) {
        const h = ac.holdAnchor;
        const targetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.patternTurnKt;
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.2 * dt);
        const stepM = ac.speedKt * KT_TO_MPS * dt;
        const turnRate = stepM / h.radius;

        if (h.phase === 'TURN_OUTBOUND' || h.phase === 'TURN_INBOUND') {
          const dAng = Math.min(Math.PI - h.turnProgress, turnRate);
          ac.headingRad = normalizeAngle(ac.headingRad + dAng);
          h.turnProgress += dAng;
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
          ac.bankDeg += (21 - ac.bankDeg) * Math.min(1, 4 * dt);
          if (h.turnProgress >= Math.PI - 0.001) {
            h.turnProgress = 0;
            h.legProgressM = 0;
            if (h.phase === 'TURN_OUTBOUND') {
              ac.headingRad = normalizeAngle(h.inboundRad + Math.PI);
              h.phase = 'OUTBOUND';
            } else {
              ac.headingRad = normalizeAngle(h.inboundRad);
              h.phase = 'INBOUND';
            }
          }
        } else {
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
          h.legProgressM += stepM;
          ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 4 * dt);
          if (h.legProgressM >= h.legLenM) {
            h.legProgressM = 0;
            h.turnProgress = 0;
            h.phase = h.phase === 'OUTBOUND' ? 'TURN_INBOUND' : 'TURN_OUTBOUND';
          }
        }
        ac.z = h.z;
        ac.pitchDeg += (2.1 - ac.pitchDeg) * Math.min(1, 4 * dt);
        finalizeMetrics(ac, prevZ, dt);
      }
    }

    function finalizeMetrics(ac, prevZ, dt) {
      ac.headingRad = normalizeAngle(ac.headingRad);
      ac.magHeading = Math.round(
        AIRPORT.vectorToMagHeading(Math.cos(ac.headingRad), Math.sin(ac.headingRad))
      );
      if (dt > 0.0001) {
        const dzMps = (ac.z - prevZ) / dt;
        const rawFpm = dzMps * M_TO_FT * 60;
        ac.verticalRateFpm = Math.abs(rawFpm) < 35 ? 0 : Math.round(rawFpm / 50) * 50;
      }
    }

    function loadDefaultScenario() {
      aircraftMap.clear();
      nextAcSeq = 10;

      createAircraft({
        id: 'AC_1',
        callsign: 'THY214',
        rules: 'IFR',
        aircraftType: 'B738',
        adepAdes: 'LTAC / LTBA',
        airway: 'UW71',
        squawk: '4215',
        assignedLevel: 'FL280',
        star: 'SID-03R',
        waypointId: 'S404',
        headingRad: -Math.PI / 2
      });

      createAircraft({
        id: 'AC_2',
        callsign: 'PGT408',
        rules: 'IFR',
        aircraftType: 'A320',
        adepAdes: 'LTAC / LTAI',
        airway: 'UN131',
        squawk: '4232',
        assignedLevel: 'FL310',
        star: 'SID-03R',
        waypointId: 'S102',
        headingRad: -Math.PI * 0.75
      });

      createAircraft({
        id: 'AC_3',
        callsign: 'TC-AYJ',
        rules: 'VFR',
        aircraftType: 'C172',
        adepAdes: 'LTAC LOCAL',
        airway: 'VFR',
        squawk: '7000',
        assignedLevel: '900 FT',
        star: 'VFR PATTERN',
        waypointId: 'S302',
        headingRad: -Math.PI / 2
      });

      const vfrAir = createAircraft({
        id: 'AC_4',
        callsign: 'TC-EBA',
        rules: 'VFR',
        aircraftType: 'DA40',
        adepAdes: 'LTAC LOCAL',
        airway: 'VFR',
        squawk: '7000',
        assignedLevel: '900 FT',
        star: 'N-DOWNWIND',
        waypointId: 'NDW_6',
        headingRad: Math.PI
      });
      assignCommand(vfrAir, 'FLY', ['NDW_4', 'NDW_2', 'NDW_1', 'NP_W_MID', 'F03R_OUTER']);

      const ifrArr = createAircraft({
        id: 'AC_5',
        callsign: 'AJT712',
        rules: 'IFR',
        aircraftType: 'B738',
        adepAdes: 'LTFJ / LTAC',
        airway: 'UM860',
        squawk: '4512',
        assignedLevel: '1500 FT',
        star: 'BAGLU1A',
        waypointId: 'W_5NM',
        headingRad: 0
      });
      assignCommand(ifrArr, 'ORBIT', []);

      // Ready-to-use Follow-Me vehicle near Tower / VIP link for instant testing!
      createAircraft({
        id: 'AC_6',
        unitType: 'FOLLOW_ME',
        callsign: 'FLW-01',
        waypointId: 'A_V',
        headingRad: 0
      });
    }

    function applyAction(msg) {
      if (!msg || typeof msg.type !== 'string') return { ok: false };

      switch (msg.type) {
        case 'UPDATE_ATIS': {
          const d = msg.data || {};
          if (d.windDir !== undefined && !Number.isNaN(Number(d.windDir))) {
            let wd = ((Math.round(Number(d.windDir)) % 360) + 360) % 360;
            if (wd === 0) wd = 360;
            atis.windDir = wd;
          }
          if (d.windSpeed !== undefined && !Number.isNaN(Number(d.windSpeed))) {
            atis.windSpeed = Math.max(0, Math.min(99, Math.round(Number(d.windSpeed))));
          }
          if (d.temp !== undefined && !Number.isNaN(Number(d.temp))) {
            atis.temp = Math.max(-45, Math.min(55, Math.round(Number(d.temp))));
          }
          if (d.dewPoint !== undefined && !Number.isNaN(Number(d.dewPoint))) {
            atis.dewPoint = Math.max(-50, Math.min(50, Math.round(Number(d.dewPoint))));
          }
          if (d.qnh !== undefined && !Number.isNaN(Number(d.qnh))) {
            atis.qnh = Math.max(940, Math.min(1060, Math.round(Number(d.qnh))));
          }
          if (d.visibility !== undefined && !Number.isNaN(Number(d.visibility))) {
            atis.visibility = Math.max(100, Math.min(9999, Math.round(Number(d.visibility))));
          }
          if (typeof d.infoCode === 'string' && /^[A-Z]$/i.test(d.infoCode.trim())) {
            atis.infoCode = d.infoCode.trim().toUpperCase();
          }
          return { ok: true };
        }

        case 'SET_WEATHER': {
          if (['NONE', 'RAIN', 'SNOW'].includes(msg.precip)) {
            weather.precip = msg.precip;
          }
          return { ok: true };
        }

        case 'ADD_PUDDLE': {
          if (typeof msg.x === 'number' && typeof msg.y === 'number') {
            if (puddles.length >= 60) puddles.shift();
            puddles.push({
              id: `PDL_${++nextPuddleSeq}`,
              x: Math.round(msg.x),
              y: Math.round(msg.y),
              radius: Math.max(10, Math.min(85, Number(msg.radius) || 28))
            });
          }
          return { ok: true };
        }

        case 'REMOVE_LAST_PUDDLE': {
          puddles.pop();
          return { ok: true };
        }

        case 'CLEAR_PUDDLES': {
          puddles.length = 0;
          return { ok: true };
        }

        case 'UPDATE_AIRCRAFT_INFO': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          const info = msg.info || {};
          if (typeof info.callsign === 'string' && info.callsign.trim()) {
            ac.callsign = info.callsign.trim().toUpperCase().slice(0, 12);
          }
          if (ac.unitType === 'AIRCRAFT' && (info.rules === 'VFR' || info.rules === 'IFR')) {
            ac.rules = info.rules;
            ac.aircraftType = info.rules === 'VFR' ? 'C172' : 'B738';
          }
          if (typeof info.adepAdes === 'string') ac.adepAdes = info.adepAdes.trim().toUpperCase().slice(0, 20);
          if (typeof info.airway === 'string') ac.airway = info.airway.trim().toUpperCase().slice(0, 16);
          if (typeof info.squawk === 'string') ac.squawk = info.squawk.trim().slice(0, 4);
          if (typeof info.assignedLevel === 'string') ac.assignedLevel = info.assignedLevel.trim().toUpperCase().slice(0, 14);
          if (typeof info.star === 'string') ac.star = info.star.trim().toUpperCase().slice(0, 18);
          return { ok: true };
        }

        case 'SET_UNIT_SPEED': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          if (msg.speedKt === null || msg.speedKt === undefined) {
            ac.customSpeedKt = null;
          } else {
            const env = getEnvelope(ac);
            ac.customSpeedKt = Math.max(env.sliderMinKt, Math.min(env.sliderMaxKt, Math.round(Number(msg.speedKt))));
          }
          return { ok: true };
        }

        case 'TOGGLE_UNIT_EFFECT': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          if (typeof msg.smokeOn === 'boolean') ac.smokeOn = msg.smokeOn;
          if (typeof msg.fireOn === 'boolean') ac.fireOn = msg.fireOn;
          return { ok: true };
        }

        case 'ASSIGN_COMMAND': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false, error: 'Unsur bulunamadı.' };
          const res = assignCommand(ac, msg.command, msg.route);
          if (!res.ok) return { ok: false, reply: { type: 'COMMAND_ERROR', id: ac.id, message: res.error } };
          return {
            ok: true,
            reply: {
              type: 'COMMAND_APPLIED',
              id: ac.id,
              command: msg.command === 'TELEPORT' ? 'TELEPORT' : ac.activeCommand,
              routeCount: ac.activeRoute.length,
              targetLabel: res.targetLabel || ''
            }
          };
        }

        case 'KILL_AIRCRAFT': {
          aircraftMap.delete(msg.id);
          return { ok: true };
        }

        case 'SPAWN_AIRCRAFT': {
          const cfg = msg.config || {};
          const wp = AIRPORT.WAYPOINT_MAP[cfg.waypointId];
          if (!wp) {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Geçerli bir başlangıç noktası seçilmedi.' } };
          }
          if (isGroundVehicleUnit(cfg.unitType) && wp.type === 'air') {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Yer aracı veya insan yalnızca Kırmızı Yer Noktalarında oluşturulabilir!' } };
          }
          const created = createAircraft({
            unitType: cfg.unitType || 'AIRCRAFT',
            callsign: cfg.callsign,
            rules: cfg.rules,
            adepAdes: cfg.adepAdes,
            airway: cfg.airway,
            squawk: cfg.squawk,
            assignedLevel: cfg.assignedLevel,
            star: cfg.star,
            waypointId: wp.id
          });
          if (wp.type === 'air' && !isGroundVehicleUnit(created.unitType) && cfg.initialAirAction === 'ORBIT') {
            assignCommand(created, 'ORBIT', []);
          }
          return { ok: true, reply: { type: 'AIRCRAFT_SPAWNED', aircraftId: created.id } };
        }

        case 'SIM_CONTROL': {
          if (typeof msg.simSpeed === 'number') {
            simSpeed = Math.max(0.5, Math.min(8, msg.simSpeed));
          }
          if (typeof msg.simPaused === 'boolean') {
            simPaused = msg.simPaused;
          }
          if (msg.action === 'RESET_SCENARIO') {
            loadDefaultScenario();
          } else if (msg.action === 'CLEAR_ALL') {
            aircraftMap.clear();
          }
          return { ok: true };
        }
      }
      return { ok: false };
    }

    function tick(realDt) {
      if (!simPaused) {
        const dt = Math.min(0.1, realDt) * simSpeed;
        for (const ac of aircraftMap.values()) {
          stepAircraft(ac, dt);
        }
      }
    }

    function serializeSnapshot(connectedClients = { total: 1, tower: 0, radar: 1 }) {
      const list = [];
      for (const ac of aircraftMap.values()) {
        list.push({
          id: ac.id,
          unitType: ac.unitType || 'AIRCRAFT',
          callsign: ac.callsign,
          rules: ac.rules,
          aircraftType: ac.aircraftType,
          adepAdes: ac.adepAdes,
          airway: ac.airway,
          squawk: ac.squawk,
          assignedLevel: ac.assignedLevel,
          star: ac.star,
          x: Math.round(ac.x * 10) / 10,
          y: Math.round(ac.y * 10) / 10,
          z: Math.round(ac.z * 10) / 10,
          altFt: Math.round(ac.z * M_TO_FT),
          headingRad: Math.round(ac.headingRad * 10000) / 10000,
          magHeading: ac.magHeading,
          pitchDeg: Math.round(ac.pitchDeg * 10) / 10,
          bankDeg: Math.round(ac.bankDeg * 10) / 10,
          speedKt: Math.round(ac.speedKt),
          customSpeedKt: ac.customSpeedKt,
          verticalRateFpm: ac.verticalRateFpm,
          smokeOn: !!ac.smokeOn,
          fireOn: !!ac.fireOn,
          activeCommand: ac.activeCommand,
          activeRoute: ac.activeRoute,
          routeIndex: ac.routeIndex,
          splinePreview: ac.spline ? ac.spline.previewPoints : null,
          orbitCenter: ac.orbitCenter,
          holdAnchor: ac.holdAnchor
        });
      }
      return {
        type: 'STATE_UPDATE',
        serverTime: Date.now(),
        zTime: computeZTime(),
        simSpeed,
        simPaused,
        atis: { ...atis },
        weather: { ...weather },
        puddles: puddles.slice(),
        aircraft: list,
        connectedClients
      };
    }

    loadDefaultScenario();

    return {
      atis,
      weather,
      puddles,
      aircraftMap,
      createAircraft,
      teleportAircraft,
      assignCommand,
      stepAircraft,
      applyAction,
      tick,
      loadDefaultScenario,
      serializeSnapshot,
      computeZTime
    };
  }

  return {
    GROUND_UNIT_TYPES,
    isGroundVehicleUnit,
    computeZTime,
    getEnvelope,
    buildFilletPath,
    evalSpline2D,
    createSimulationWorld
  };
});
