/**
 * ATC Control Tower 3D POV & Front ATIS Display (v3)
 * Features:
 *  - 100% Unobstructed sightline over Taxiway Alpha, Aprons & Runways (zero wide floor ledge!)
 *  - 10x Binocular Zoom & 42 km Draw Distance for 5 NM & 10 NM approaching aircraft
 *  - 3D Models for Follow Me, Fire Truck, Ambulance, Pushback, Person & Semi-Truck
 *  - Live Rain & Snow Precipitation + 3D Reflective Water Puddles on Airfield
 *  - 3D Crash Smoke & Flickering Fire Plumes drifting with ATIS Wind!
 */
(function () {
  const AIRPORT = window.AIRPORT_DATA;
  const SIM = window.SIM_ENGINE;
  const canvas = document.getElementById('tower3dCanvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  const wxCanvas = document.getElementById('weatherFxCanvas');
  const wxCtx = wxCanvas.getContext('2d');
  const labelsLayer = document.getElementById('acLabelsLayer');

  if (!gl) {
    alert('Tarayıcınızda WebGL desteği bulunamadı.');
    return;
  }

  const cam = {
    x: AIRPORT.TOWER.x,
    y: AIRPORT.TOWER.cabElevationM, // 56m elevated clear cab eye-point!
    z: AIRPORT.TOWER.y,
    yaw: 0.08,
    pitch: -0.14, // Centered naturally so Taxiway Alpha, 03R/21L, 03L/21R & Pattern are all framed clearly!
    fovDeg: 62,
    baseFov: 62
  };

  let showCallsignTags = false;
  const keysDown = new Set();

  let atis = {
    infoCode: 'A',
    windDir: 30,
    windSpeed: 12,
    temp: 19,
    dewPoint: 8,
    qnh: 1016,
    visibility: 9999
  };
  let weather = { precip: 'NONE' };
  let puddles = [];
  let zTimeStr = '--:--';
  const acRenderMap = new Map();

  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom) {
    const pill = document.getElementById('twrRoomPill');
    pill.textContent = `ODA: ${urlRoom.toUpperCase()}`;
    pill.classList.remove('hidden');
  }

  // ============================================================================
  // ATIS DISPLAY & 360° WIND ROSE RENDERER
  // ============================================================================
  const windCanvas = document.getElementById('towerWindCanvas');
  const wCtx = windCanvas.getContext('2d');

  function renderTowerAtis(zTimeObj) {
    const wdStr = String(atis.windDir).padStart(3, '0');
    document.getElementById('atisWindDegText').textContent = `${wdStr}°`;
    document.getElementById('atisInfoBadge').textContent = `INFO ${atis.infoCode || 'A'}`;
    document.getElementById('valTemp').textContent = String(atis.temp).padStart(2, '0');
    document.getElementById('valDew').textContent = String(atis.dewPoint).padStart(2, '0');
    document.getElementById('valQnh').textContent = String(atis.qnh);
    document.getElementById('valVis').textContent = String(atis.visibility);
    if (zTimeObj && zTimeObj.hhmm) {
      zTimeStr = zTimeObj.hhmm;
    }
    document.getElementById('valZulu').textContent = zTimeStr;
    drawTowerWindCircle(atis.windDir, atis.windSpeed);
  }

  function drawTowerWindCircle(windDeg, windKt) {
    const W = windCanvas.width;
    const H = windCanvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const outerR = 41;
    const innerHubR = 15.5;

    wCtx.clearRect(0, 0, W, H);

    wCtx.beginPath();
    wCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    wCtx.fillStyle = '#061019';
    wCtx.fill();
    wCtx.lineWidth = 1.8;
    wCtx.strokeStyle = '#38bdf8';
    wCtx.stroke();

    for (let deg = 0; deg < 360; deg += 10) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const isMajor = deg % 30 === 0;
      const r1 = outerR - (isMajor ? 5.5 : 2.8);
      wCtx.beginPath();
      wCtx.moveTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
      wCtx.lineTo(cx + Math.cos(rad) * outerR, cy + Math.sin(rad) * outerR);
      wCtx.strokeStyle = isMajor ? '#93c5fd' : 'rgba(148, 163, 184, 0.45)';
      wCtx.lineWidth = isMajor ? 1.4 : 0.9;
      wCtx.stroke();
    }

    wCtx.fillStyle = '#cbd5e1';
    wCtx.font = 'bold 8px Consolas, monospace';
    wCtx.textAlign = 'center';
    wCtx.textBaseline = 'middle';
    wCtx.fillText('360', cx, cy - outerR - 7);
    wCtx.fillText('090', cx + outerR + 8, cy);
    wCtx.fillText('180', cx, cy + outerR + 7);
    wCtx.fillText('270', cx - outerR - 8, cy);

    const wRad = ((windDeg - 90) * Math.PI) / 180;
    const startX = cx + Math.cos(wRad) * (innerHubR + 1);
    const startY = cy + Math.sin(wRad) * (innerHubR + 1);
    const tipX = cx + Math.cos(wRad) * (outerR - 4.5);
    const tipY = cy + Math.sin(wRad) * (outerR - 4.5);

    wCtx.beginPath();
    wCtx.moveTo(startX, startY);
    wCtx.lineTo(tipX, tipY);
    wCtx.strokeStyle = '#4ade80';
    wCtx.lineWidth = 2.6;
    wCtx.stroke();

    const headLen = 7.5;
    wCtx.beginPath();
    wCtx.moveTo(tipX, tipY);
    wCtx.lineTo(tipX - headLen * Math.cos(wRad - 0.44), tipY - headLen * Math.sin(wRad - 0.44));
    wCtx.lineTo(tipX - headLen * Math.cos(wRad + 0.44), tipY - headLen * Math.sin(wRad + 0.44));
    wCtx.closePath();
    wCtx.fillStyle = '#4ade80';
    wCtx.fill();

    wCtx.beginPath();
    wCtx.arc(cx, cy, innerHubR, 0, Math.PI * 2);
    wCtx.fillStyle = '#0d2134';
    wCtx.fill();
    wCtx.lineWidth = 1.4;
    wCtx.strokeStyle = '#38bdf8';
    wCtx.stroke();

    wCtx.fillStyle = '#ffffff';
    wCtx.font = 'bold 11px Consolas, monospace';
    wCtx.fillText(`${windKt}`, cx, cy - 2.5);
    wCtx.fillStyle = '#7dd3fc';
    wCtx.font = 'bold 7px Consolas, monospace';
    wCtx.fillText('KT', cx, cy + 6.5);
  }

  function computeLocalFallbackZulu() {
    const now = new Date();
    const zh = String((now.getHours() + 24 - 3) % 24).padStart(2, '0');
    const zm = String(now.getMinutes()).padStart(2, '0');
    return `${zh}:${zm}`;
  }
  zTimeStr = computeLocalFallbackZulu();
  renderTowerAtis({ hhmm: zTimeStr });

  // ============================================================================
  // UNIFIED NETWORK CONNECTION
  // ============================================================================
  const twrWsDot = document.getElementById('twrWsDot');
  window.ATC_NET.createATCNetwork('tower', {
    onStatus(st) {
      twrWsDot.classList.toggle('connected', !!st.connected);
    },
    onMessage(msg) {
      if (msg.type !== 'STATE_UPDATE') return;
      atis = msg.atis;
      if (msg.weather) weather = msg.weather;
      if (Array.isArray(msg.puddles)) puddles = msg.puddles;
      renderTowerAtis(msg.zTime);

      const seen = new Set();
      for (const ac of msg.aircraft) {
        seen.add(ac.id);
        const cur = acRenderMap.get(ac.id);
        if (!cur) {
          acRenderMap.set(ac.id, {
            ...ac,
            rx: ac.x,
            ry: ac.y,
            rz: ac.z,
            rHeading: ac.headingRad,
            rPitch: ac.pitchDeg || 0,
            rBank: ac.bankDeg || 0
          });
        } else {
          const jumpDist = Math.hypot(ac.x - cur.rx, ac.y - cur.ry, ac.z - cur.rz);
          Object.assign(cur, ac);
          if (jumpDist > 160) {
            cur.rx = ac.x;
            cur.ry = ac.y;
            cur.rz = ac.z;
            cur.rHeading = ac.headingRad;
            cur.rPitch = ac.pitchDeg || 0;
            cur.rBank = ac.bankDeg || 0;
          }
        }
      }
      for (const id of acRenderMap.keys()) {
        if (!seen.has(id)) {
          const stale = acRenderMap.get(id);
          if (stale && stale._domEl) stale._domEl.remove();
          acRenderMap.delete(id);
        }
      }
    }
  });

  // ============================================================================
  // CAMERA CONTROLS (360° Free Look + 10x Binocular Zoom)
  // ============================================================================
  let dragging = false;
  let lastMx = 0;
  let lastMy = 0;

  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 || e.button === 2) {
      dragging = true;
      lastMx = e.clientX;
      lastMy = e.clientY;
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastMx;
    const dy = e.clientY - lastMy;
    lastMx = e.clientX;
    lastMy = e.clientY;

    const sens = 0.0032 * (cam.fovDeg / cam.baseFov);
    cam.yaw -= dx * sens;
    cam.pitch = Math.max(-1.05, Math.min(0.95, cam.pitch - dy * sens));
  });

  window.addEventListener('mouseup', () => (dragging = false));

  let pinchDist0 = 0;
  let pinchFov0 = 62;

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      dragging = true;
      lastMx = e.touches[0].clientX;
      lastMy = e.touches[0].clientY;
    } else if (e.touches.length >= 2) {
      dragging = false;
      pinchDist0 = Math.max(10, Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      ));
      pinchFov0 = cam.fovDeg;
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (dragging && e.touches.length === 1) {
      const dx = e.touches[0].clientX - lastMx;
      const dy = e.touches[0].clientY - lastMy;
      lastMx = e.touches[0].clientX;
      lastMy = e.touches[0].clientY;
      const sens = 0.0042 * (cam.fovDeg / cam.baseFov);
      cam.yaw -= dx * sens;
      cam.pitch = Math.max(-1.05, Math.min(0.95, cam.pitch - dy * sens));
      updateTopHud();
    } else if (e.touches.length >= 2 && pinchDist0 > 0) {
      const dist = Math.max(10, Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      ));
      cam.fovDeg = Math.max(6.2, Math.min(75, pinchFov0 * (pinchDist0 / dist)));
      updateTopHud();
    }
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
      dragging = false;
      pinchDist0 = 0;
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.13 : 1 / 1.13;
    cam.fovDeg = Math.max(6.2, Math.min(75, cam.fovDeg * factor)); // Up to 10.0x zoom!
    updateTopHud();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    keysDown.add(e.code);
    if (e.code === 'KeyR') {
      cam.yaw = 0.08;
      cam.pitch = -0.14;
      cam.fovDeg = 62;
      updateTopHud();
    } else if (e.code === 'KeyL') {
      toggleLabels();
    }
  });
  window.addEventListener('keyup', (e) => keysDown.delete(e.code));

  document.getElementById('btnResetPov').addEventListener('click', () => {
    cam.yaw = 0.08;
    cam.pitch = -0.14;
    cam.fovDeg = 62;
    updateTopHud();
  });

  function toggleLabels() {
    showCallsignTags = !showCallsignTags;
    const btn = document.getElementById('btnToggleTags');
    btn.textContent = `🏷 Etiket: ${showCallsignTags ? 'Açık' : 'Kapalı'}`;
    btn.classList.toggle('active', showCallsignTags);
    if (!showCallsignTags) labelsLayer.innerHTML = '';
  }
  document.getElementById('btnToggleTags').addEventListener('click', toggleLabels);

  function updateTopHud() {
    const fx = -Math.sin(cam.yaw);
    const fy = -Math.cos(cam.yaw);
    const mag = Math.round(AIRPORT.vectorToMagHeading(fx, fy));
    const magStr = String(mag).padStart(3, '0');
    let sector = 'MEYDAN';
    if (fy < -0.55) sector = 'KUZEY PİST';
    else if (fy > 0.55) sector = 'GÜNEY PATERN';
    else if (fx < -0.55) sector = 'BATI / 03 EŞİĞİ';
    else if (fx > 0.55) sector = 'DOĞU / 21 EŞİĞİ';

    document.getElementById('towerHdgReadout').textContent = `${magStr}° (${sector})`;
    const zoom = (cam.baseFov / cam.fovDeg).toFixed(1);
    document.getElementById('towerZoomReadout').textContent = `DÜRBÜN ${zoom}x`;
  }
  updateTopHud();

  // ============================================================================
  // RAIN & SNOW PRECIPITATION CANVAS OVERLAY (Purely Visual, Smooth 60 FPS)
  // ============================================================================
  const precipParticles = [];
  for (let i = 0; i < 250; i++) {
    precipParticles.push({
      x: Math.random(),
      y: Math.random(),
      spd: 0.5 + Math.random() * 0.85,
      size: 1 + Math.random() * 2.5,
      phase: Math.random() * Math.PI * 2
    });
  }

  function renderWeatherOverlay(dt, nowMs) {
    const W = wxCanvas.width;
    const H = wxCanvas.height;
    wxCtx.clearRect(0, 0, W, H);

    if (!weather || weather.precip === 'NONE') return;

    if (weather.precip === 'RAIN') {
      wxCtx.strokeStyle = 'rgba(186, 224, 255, 0.52)';
      wxCtx.lineWidth = 1.3;
      wxCtx.beginPath();
      const windDrift = (atis.windSpeed || 10) * 0.004;
      for (let i = 0; i < precipParticles.length; i++) {
        const p = precipParticles[i];
        p.y += dt * (1.25 + p.spd * 0.9);
        p.x += dt * windDrift;
        if (p.y > 1.05) {
          p.y = -0.05;
          p.x = Math.random();
        }
        if (p.x > 1.05) p.x -= 1.1;
        const sx = p.x * W;
        const sy = p.y * H;
        const len = 14 + p.spd * 16;
        wxCtx.moveTo(sx, sy);
        wxCtx.lineTo(sx + windDrift * 45, sy + len);
      }
      wxCtx.stroke();
    } else if (weather.precip === 'SNOW') {
      wxCtx.fillStyle = 'rgba(248, 250, 252, 0.82)';
      const windDrift = (atis.windSpeed || 8) * 0.002;
      for (let i = 0; i < 210; i++) {
        const p = precipParticles[i];
        p.y += dt * (0.14 + p.spd * 0.16);
        p.x += dt * (windDrift + Math.sin(nowMs * 0.0015 + p.phase) * 0.03);
        if (p.y > 1.03) {
          p.y = -0.03;
          p.x = Math.random();
        }
        if (p.x > 1.03) p.x -= 1.06;
        if (p.x < -0.03) p.x += 1.06;
        wxCtx.beginPath();
        wxCtx.arc(p.x * W, p.y * H, p.size * 1.15, 0, Math.PI * 2);
        wxCtx.fill();
      }
    }
  }

  // ============================================================================
  // 3D MATRIX MATH & WEBGL SHADERS
  // ============================================================================
  function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4LookDirection(eyeX, eyeY, eyeZ, yaw, pitch) {
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const fx = -sinY * cosP;
    const fy = sinP;
    const fz = -cosY * cosP;

    const rx = cosY;
    const ry = 0;
    const rz = -sinY;

    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    return new Float32Array([
      rx, ux, -fx, 0,
      ry, uy, -fy, 0,
      rz, uz, -fz, 0,
      -(rx * eyeX + ry * eyeY + rz * eyeZ),
      -(ux * eyeX + uy * eyeY + uz * eyeZ),
      fx * eyeX + fy * eyeY + fz * eyeZ,
      1
    ]);
  }

  function mat4AircraftTransform(x, y, z, chartHeadingRad, pitchDeg, bankDeg, scale = 1) {
    const ch = Math.cos(chartHeadingRad);
    const sh = Math.sin(chartHeadingRad);
    const cp = Math.cos((pitchDeg * Math.PI) / 180);
    const sp = Math.sin((pitchDeg * Math.PI) / 180);
    const cb = Math.cos((bankDeg * Math.PI) / 180);
    const sb = Math.sin((bankDeg * Math.PI) / 180);

    const fx = ch * cp;
    const fy = sp;
    const fz = sh * cp;

    const r0x = -sh;
    const r0y = 0;
    const r0z = ch;

    const u0x = r0y * fz - r0z * fy;
    const u0y = r0z * fx - r0x * fz;
    const u0z = r0x * fy - r0y * fx;

    const rx = r0x * cb - u0x * sb;
    const ry = r0y * cb - u0y * sb;
    const rz = r0z * cb - u0z * sb;

    const ux = u0x * cb + r0x * sb;
    const uy = u0y * cb + r0y * sb;
    const uz = u0z * cb + r0z * sb;

    return new Float32Array([
      fx * scale, fy * scale, fz * scale, 0,
      ux * scale, uy * scale, uz * scale, 0,
      rx * scale, ry * scale, rz * scale, 0,
      x, y, z, 1
    ]);
  }

  function mat4TranslateScale(x, y, z, sx, sy, sz) {
    return new Float32Array([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, 0, sz, 0,
      x, y, z, 1
    ]);
  }

  const VS_SRC = `
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute vec4 aColor;
    attribute vec2 aUV;

    uniform mat4 uViewProj;
    uniform mat4 uModel;

    varying vec3 vWorldPos;
    varying vec3 vNorm;
    varying vec4 vColor;
    varying vec2 vUV;

    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vWorldPos = wp.xyz;
      vNorm = mat3(uModel) * aNorm;
      vColor = aColor;
      vUV = aUV;
      gl_Position = uViewProj * wp;
    }
  `;

  const FS_SRC = `
    precision mediump float;

    varying vec3 vWorldPos;
    varying vec3 vNorm;
    varying vec4 vColor;
    varying vec2 vUV;

    uniform vec3 uCamPos;
    uniform float uVisMeters;
    uniform float uUseTex;
    uniform float uUnlit;
    uniform float uOvercast;
    uniform sampler2D uTex;

    void main() {
      vec4 base = vColor;
      if (uUseTex > 0.5) {
        base *= texture2D(uTex, vUV);
      }

      vec3 litColor;
      if (uUnlit > 0.5) {
        litColor = base.rgb;
      } else {
        vec3 N = normalize(vNorm);
        vec3 sunDir = normalize(vec3(0.42, 0.78, 0.46));
        float ndl = max(dot(N, sunDir), 0.0) * (1.0 - 0.42 * uOvercast);
        float hemi = 0.54 + 0.26 * N.y;
        litColor = base.rgb * (hemi * vec3(0.86, 0.93, 1.0) + ndl * 0.62 * vec3(1.0, 0.97, 0.90));
      }

      float dist = length(vWorldPos - uCamPos);
      // Scale visibility smoothly out to 25+ km when Visibility is 9999m so 10 NM traffic is visible!
      float effVis = uVisMeters >= 9500.0 ? 28000.0 : max(180.0, uVisMeters * 1.45);
      float fogFactor = clamp(1.0 - exp(-pow(dist / effVis, 1.6)), 0.0, 1.0);

      vec3 clearFog = vec3(0.66, 0.78, 0.89);
      vec3 wxFog = vec3(0.62, 0.68, 0.74);
      vec3 fogColor = mix(clearFog, wxFog, max(uOvercast, clamp(1.0 - uVisMeters / 6000.0, 0.0, 1.0)));
      gl_FragColor = vec4(mix(litColor, fogColor, fogFactor), base.a);
    }
  `;

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VS_SRC));
  gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FS_SRC));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const loc = {
    aPos: gl.getAttribLocation(prog, 'aPos'),
    aNorm: gl.getAttribLocation(prog, 'aNorm'),
    aColor: gl.getAttribLocation(prog, 'aColor'),
    aUV: gl.getAttribLocation(prog, 'aUV'),
    uViewProj: gl.getUniformLocation(prog, 'uViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uCamPos: gl.getUniformLocation(prog, 'uCamPos'),
    uVisMeters: gl.getUniformLocation(prog, 'uVisMeters'),
    uUseTex: gl.getUniformLocation(prog, 'uUseTex'),
    uUnlit: gl.getUniformLocation(prog, 'uUnlit'),
    uOvercast: gl.getUniformLocation(prog, 'uOvercast'),
    uTex: gl.getUniformLocation(prog, 'uTex')
  };

  class MeshBuilder {
    constructor() {
      this.verts = [];
    }
    pushVert(x, y, z, nx, ny, nz, r, g, b, a = 1, u = 0, v = 0) {
      this.verts.push(x, y, z, nx, ny, nz, r, g, b, a, u, v);
    }
    addTri(p1, p2, p3, n, col, uv1 = [0, 0], uv2 = [0, 0], uv3 = [0, 0]) {
      const [r, g, b, a = 1] = col;
      this.pushVert(p1[0], p1[1], p1[2], n[0], n[1], n[2], r, g, b, a, uv1[0], uv1[1]);
      this.pushVert(p2[0], p2[1], p2[2], n[0], n[1], n[2], r, g, b, a, uv2[0], uv2[1]);
      this.pushVert(p3[0], p3[1], p3[2], n[0], n[1], n[2], r, g, b, a, uv3[0], uv3[1]);
    }
    addQuad(p1, p2, p3, p4, n, col, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      this.addTri(p1, p2, p3, n, col, uvs[0], uvs[1], uvs[2]);
      this.addTri(p1, p3, p4, n, col, uvs[0], uvs[2], uvs[3]);
    }
    addBox(cx, cy, cz, sx, sy, sz, col) {
      const hx = sx * 0.5;
      const hy = sy * 0.5;
      const hz = sz * 0.5;
      this.addQuad([cx - hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz - hz], [0, 1, 0], col);
      this.addQuad([cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz + hz], [cx - hx, cy - hy, cz + hz], [0, -1, 0], col);
      this.addQuad([cx - hx, cy - hy, cz - hz], [cx - hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx + hx, cy - hy, cz - hz], [0, 0, -1], col);
      this.addQuad([cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz], [cx - hx, cy - hy, cz + hz], [0, 0, 1], col);
      this.addQuad([cx - hx, cy - hy, cz + hz], [cx - hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz - hz], [cx - hx, cy - hy, cz - hz], [-1, 0, 0], col);
      this.addQuad([cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz + hz], [cx + hx, cy - hy, cz + hz], [1, 0, 0], col);
    }
    addExtrudedPolygon(poly, y0, y1, wallCol, roofCol) {
      if (poly.length < 3) return;
      let cx = 0;
      let cz = 0;
      poly.forEach(([x, z]) => {
        cx += x;
        cz += z;
      });
      cx /= poly.length;
      cz /= poly.length;

      for (let i = 0; i < poly.length; i++) {
        const [x1, z1] = poly[i];
        const [x2, z2] = poly[(i + 1) % poly.length];
        this.addTri([cx, y1, cz], [x1, y1, z1], [x2, y1, z2], [0, 1, 0], roofCol);
        if (y1 > y0 + 0.01) {
          const dx = x2 - x1;
          const dz = z2 - z1;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          const n = [dz / len, 0, -dx / len];
          this.addQuad([x1, y0, z1], [x2, y0, z2], [x2, y1, z2], [x1, y1, z1], n, wallCol);
        }
      }
    }
    addPolylineRibbon(pts, width, y, col) {
      const hw = width * 0.5;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const nx = (-dz / len) * hw;
        const nz = (dx / len) * hw;
        this.addQuad([x1 - nx, y, z1 - nz], [x1 + nx, y, z1 + nz], [x2 + nx, y, z2 + nz], [x2 - nx, y, z2 - nz], [0, 1, 0], col);
        if (width > 4) {
          const segs = 8;
          for (let s = 0; s < segs; s++) {
            const a1 = (s / segs) * Math.PI * 2;
            const a2 = ((s + 1) / segs) * Math.PI * 2;
            this.addTri([x2, y, z2], [x2 + Math.cos(a1) * hw, y, z2 + Math.sin(a1) * hw], [x2 + Math.cos(a2) * hw, y, z2 + Math.sin(a2) * hw], [0, 1, 0], col);
          }
        }
      }
    }
    upload() {
      const data = new Float32Array(this.verts);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return { buf, count: data.length / 12 };
    }
  }

  function bindAndDrawMesh(mesh, modelMat, opts = {}) {
    if (!mesh || mesh.count === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 12 * 4;
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(loc.aNorm);
    gl.vertexAttribPointer(loc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(loc.aColor);
    gl.vertexAttribPointer(loc.aColor, 4, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(loc.aUV);
    gl.vertexAttribPointer(loc.aUV, 2, gl.FLOAT, false, stride, 10 * 4);

    gl.uniformMatrix4fv(loc.uModel, false, modelMat);
    gl.uniform1f(loc.uUseTex, opts.tex ? 1.0 : 0.0);
    gl.uniform1f(loc.uUnlit, opts.unlit ? 1.0 : 0.0);
    if (opts.tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, opts.tex);
      gl.uniform1i(loc.uTex, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function createRunwayTexture(leftName, rightName) {
    const tc = document.createElement('canvas');
    tc.width = 2048;
    tc.height = 256;
    const g = tc.getContext('2d');

    g.fillStyle = '#262d35';
    g.fillRect(0, 0, tc.width, tc.height);

    const gradL = g.createLinearGradient(120, 0, 560, 0);
    gradL.addColorStop(0, 'rgba(12,14,18,0)');
    gradL.addColorStop(0.4, 'rgba(12,14,18,0.45)');
    gradL.addColorStop(1, 'rgba(12,14,18,0)');
    g.fillStyle = gradL;
    g.fillRect(120, 55, 440, 146);

    const gradR = g.createLinearGradient(tc.width - 560, 0, tc.width - 120, 0);
    gradR.addColorStop(0, 'rgba(12,14,18,0)');
    gradR.addColorStop(0.6, 'rgba(12,14,18,0.45)');
    gradR.addColorStop(1, 'rgba(12,14,18,0)');
    g.fillStyle = gradR;
    g.fillRect(tc.width - 560, 55, 440, 146);

    g.fillStyle = '#e2e8f0';
    g.fillRect(10, 10, tc.width - 20, 6);
    g.fillRect(10, tc.height - 16, tc.width - 20, 6);

    for (let i = 0; i < 10; i++) {
      const y = 26 + i * 21;
      if (i === 4 || i === 5) continue;
      g.fillRect(24, y, 52, 12);
      g.fillRect(tc.width - 76, y, 52, 12);
    }

    g.fillRect(260, 48, 72, 34);
    g.fillRect(260, tc.height - 82, 72, 34);
    g.fillRect(tc.width - 332, 48, 72, 34);
    g.fillRect(tc.width - 332, tc.height - 82, 72, 34);

    for (let x = 195; x < tc.width - 215; x += 56) {
      g.fillRect(x, tc.height / 2 - 4, 32, 8);
    }

    g.fillStyle = '#f8fafc';
    g.font = 'bold 44px Consolas, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    g.save();
    g.translate(128, tc.height / 2);
    g.rotate(Math.PI / 2);
    g.fillText(leftName, 0, 0);
    g.restore();

    g.save();
    g.translate(tc.width - 128, tc.height / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(rightName, 0, 0);
    g.restore();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  const texRwy03L = createRunwayTexture('03L', '21R');
  const texRwy03R = createRunwayTexture('03R', '21L');

  // ============================================================================
  // STATIC 3D WORLD (32 KM HORIZON FOR 10 NM + UNOBSTRUCTED TOWER CAB!)
  // ============================================================================
  const worldLitBuilder = new MeshBuilder();
  const worldLightsBuilder = new MeshBuilder();
  const skyDomeBuilder = new MeshBuilder();

  (function buildSkyDome() {
    const R = 34000; // Covers well past 10 NM (18,520m)!
    const rings = 14;
    const sectors = 28;
    function skyCol(elevSin) {
      if (elevSin < 0) return [0.58, 0.70, 0.80, 1];
      const t = Math.pow(elevSin, 0.55);
      return [0.64 * (1 - t) + 0.14 * t, 0.78 * (1 - t) + 0.38 * t, 0.91 * (1 - t) + 0.72 * t, 1];
    }
    for (let r = 0; r < rings; r++) {
      const phi1 = -0.15 + (r / rings) * (Math.PI * 0.65);
      const phi2 = -0.15 + ((r + 1) / rings) * (Math.PI * 0.65);
      const y1 = Math.sin(phi1) * R;
      const y2 = Math.sin(phi2) * R;
      const rad1 = Math.cos(phi1) * R;
      const rad2 = Math.cos(phi2) * R;
      const c1 = skyCol(Math.max(0, Math.sin(phi1)));
      const c2 = skyCol(Math.max(0, Math.sin(phi2)));

      for (let s = 0; s < sectors; s++) {
        const th1 = (s / sectors) * Math.PI * 2;
        const th2 = ((s + 1) / sectors) * Math.PI * 2;
        const p1 = [Math.cos(th1) * rad1, y1, Math.sin(th1) * rad1];
        const p2 = [Math.cos(th2) * rad1, y1, Math.sin(th2) * rad1];
        const p3 = [Math.cos(th2) * rad2, y2, Math.sin(th2) * rad2];
        const p4 = [Math.cos(th1) * rad2, y2, Math.sin(th1) * rad2];

        skyDomeBuilder.pushVert(p1[0], p1[1], p1[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p2[0], p2[1], p2[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p3[0], p3[1], p3[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);

        skyDomeBuilder.pushVert(p1[0], p1[1], p1[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p3[0], p3[1], p3[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p4[0], p4[1], p4[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);
      }
    }
  })();

  worldLitBuilder.addQuad([-30000, -0.2, -30000], [-30000, -0.2, 30000], [30000, -0.2, 30000], [30000, -0.2, -30000], [0, 1, 0], [0.24, 0.31, 0.21, 1]);
  worldLitBuilder.addQuad([-2500, 0.0, -750], [-2500, 0.0, 920], [2500, 0.0, 920], [2500, 0.0, -750], [0, 1, 0], [0.21, 0.34, 0.20, 1]);

  // Distant hills pushed out to 21 km (beyond 10 NM!) so 10 NM approaches are never occluded by terrain!
  for (let i = 0; i < 36; i++) {
    const a1 = (i / 36) * Math.PI * 2;
    const a2 = ((i + 1) / 36) * Math.PI * 2;
    const rIn = 21000;
    const rPeak = 24500;
    const hPeak = 320 + 220 * Math.abs(Math.sin(i * 1.7 + 0.5));
    worldLitBuilder.addTri(
      [Math.cos(a1) * rIn, 0, Math.sin(a1) * rIn],
      [Math.cos(a2) * rIn, 0, Math.sin(a2) * rIn],
      [Math.cos((a1 + a2) * 0.5) * rPeak, hPeak, Math.sin((a1 + a2) * 0.5) * rPeak],
      [0, 0.85, 0.5],
      [0.36, 0.41, 0.37, 1]
    );
  }

  AIRPORT.APRONS.forEach((ap) => {
    worldLitBuilder.addExtrudedPolygon(ap.polygon, 0, 0.05, [0.34, 0.37, 0.40, 1], [0.36, 0.39, 0.43, 1]);
  });

  AIRPORT.WAYPOINTS.filter((w) => w.category === 'stand').forEach((st) => {
    worldLitBuilder.addBox(st.x, 0.08, st.y, 2.2, 0.03, 18, [0.92, 0.74, 0.14, 1]);
    worldLitBuilder.addBox(st.x, 0.08, st.y - 8, 9, 0.03, 1.4, [0.92, 0.74, 0.14, 1]);
  });

  AIRPORT.TAXIWAYS.forEach((twy) => {
    worldLitBuilder.addPolylineRibbon(twy.points, twy.width + 4, 0.055, [0.22, 0.26, 0.30, 1]);
    worldLitBuilder.addPolylineRibbon(twy.points, twy.width, 0.075, [0.17, 0.20, 0.24, 1]);
    worldLitBuilder.addPolylineRibbon(twy.points, 0.65, 0.095, [0.92, 0.74, 0.12, 1]);
  });

  function buildRunwayMesh(rwy) {
    const mb = new MeshBuilder();
    const hw = rwy.width * 0.5;
    mb.addQuad(
      [rwy.xStart, 0.12, rwy.y - hw],
      [rwy.xStart, 0.12, rwy.y + hw],
      [rwy.xEnd, 0.12, rwy.y + hw],
      [rwy.xEnd, 0.12, rwy.y - hw],
      [0, 1, 0],
      [1, 1, 1, 1],
      [[0, 0], [0, 1], [1, 1], [1, 0]]
    );
    return mb.upload();
  }
  const meshRwy03L = buildRunwayMesh(AIRPORT.RUNWAYS[0]);
  const meshRwy03R = buildRunwayMesh(AIRPORT.RUNWAYS[1]);

  AIRPORT.RUNWAYS.forEach((rwy) => {
    const hw = rwy.width * 0.5 + 1.5;
    for (let x = rwy.xStart; x <= rwy.xEnd; x += 60) {
      worldLightsBuilder.addBox(x, 0.45, rwy.y - hw, 1.1, 0.7, 1.1, [1.0, 0.96, 0.84, 1]);
      worldLightsBuilder.addBox(x, 0.45, rwy.y + hw, 1.1, 0.7, 1.1, [1.0, 0.96, 0.84, 1]);
    }
    for (let z = rwy.y - hw + 2; z <= rwy.y + hw - 2; z += 4.5) {
      worldLightsBuilder.addBox(rwy.xStart + 2, 0.45, z, 1.2, 0.6, 1.2, [0.15, 0.95, 0.35, 1]);
      worldLightsBuilder.addBox(rwy.xEnd - 2, 0.45, z, 1.2, 0.6, 1.2, [0.15, 0.95, 0.35, 1]);
    }
    const papiZ = rwy.y - hw - 12;
    [0, 4, 8, 12].forEach((off, idx) => {
      const col = idx < 2 ? [1.0, 0.98, 0.92, 1] : [1.0, 0.16, 0.16, 1];
      worldLightsBuilder.addBox(rwy.xStart + 320, 0.8, papiZ - off, 1.8, 0.9, 1.8, col);
      worldLightsBuilder.addBox(rwy.xEnd - 320, 0.8, papiZ - off, 1.8, 0.9, 1.8, col);
    });
    for (let d = 50; d <= 450; d += 50) {
      worldLightsBuilder.addBox(rwy.xStart - d, 0.7, rwy.y, 1.2, 0.7, 9, [1.0, 0.95, 0.80, 1]);
      worldLightsBuilder.addBox(rwy.xEnd + d, 0.7, rwy.y, 1.2, 0.7, 9, [1.0, 0.95, 0.80, 1]);
    }
  });

  AIRPORT.BUILDINGS.forEach((b) => {
    worldLitBuilder.addExtrudedPolygon(b.polygon, 0, b.height, [0.20, 0.33, 0.46, 1], [0.28, 0.34, 0.40, 1]);
  });

  // Slim Tower Shaft strictly underneath feet (3.6m x 3.6m ending at y=48m while camera is at y=56m -> ZERO floor obstruction!)
  worldLitBuilder.addBox(AIRPORT.TOWER.x, 24, AIRPORT.TOWER.y, 3.6, 48, 3.6, [0.68, 0.72, 0.76, 1]);

  AIRPORT.NAVAIDS.forEach((nav) => {
    if (nav.type === 'LOC') {
      worldLitBuilder.addBox(nav.x, 1.6, nav.y, 1.2, 3.2, 32, [0.85, 0.18, 0.18, 1]);
    } else if (nav.type === 'GP') {
      worldLitBuilder.addBox(nav.x, 2.2, nav.y, 5, 4.4, 5, [0.86, 0.22, 0.20, 1]);
      worldLitBuilder.addBox(nav.x, 7.5, nav.y, 0.6, 15, 0.6, [0.92, 0.94, 0.96, 1]);
      worldLightsBuilder.addBox(nav.x, 15.3, nav.y, 0.9, 0.9, 0.9, [1.0, 0.15, 0.15, 1]);
    }
  });

  const WINDSOCK_POS = { x: -340, z: 105 };
  worldLitBuilder.addBox(WINDSOCK_POS.x, 4.5, WINDSOCK_POS.z, 0.35, 9, 0.35, [0.88, 0.90, 0.92, 1]);

  const meshSkyDome = skyDomeBuilder.upload();
  const meshWorldLit = worldLitBuilder.upload();
  const meshWorldLights = worldLightsBuilder.upload();

  const meshWindsock = (function () {
    const mb = new MeshBuilder();
    for (let i = 0; i < 5; i++) {
      const col = i % 2 === 0 ? [0.96, 0.38, 0.10, 1] : [0.96, 0.96, 0.98, 1];
      const x1 = 0.3 + i * 1.1;
      const w = 1.15 - i * 0.16;
      mb.addBox(x1 + 0.55, 0, 0, 1.1, w, w, col);
    }
    return mb.upload();
  })();

  // Unit-radius Organic Water Puddle Mesh (scaled per puddle radius on surface y=0.145m!)
  const meshPuddleUnit = (function () {
    const mb = new MeshBuilder();
    const segs = 16;
    const innerCol = [0.22, 0.54, 0.78, 1];
    const rimCol = [0.35, 0.66, 0.88, 1];
    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI * 2;
      const a2 = ((i + 1) / segs) * Math.PI * 2;
      const r1 = (1.0 + 0.14 * Math.sin(a1 * 3 + 0.7)) * 1.18;
      const r2 = (1.0 + 0.14 * Math.sin(a2 * 3 + 0.7)) * 1.18;
      mb.addTri(
        [0, 0.145, 0],
        [Math.cos(a1) * r1 * 0.85, 0.145, Math.sin(a1) * r1 * 0.68],
        [Math.cos(a2) * r2 * 0.85, 0.145, Math.sin(a2) * r2 * 0.68],
        [0, 1, 0],
        innerCol
      );
      mb.addQuad(
        [Math.cos(a1) * r1 * 0.85, 0.144, Math.sin(a1) * r1 * 0.68],
        [Math.cos(a1) * r1, 0.144, Math.sin(a1) * r1 * 0.8],
        [Math.cos(a2) * r2, 0.144, Math.sin(a2) * r2 * 0.8],
        [Math.cos(a2) * r2 * 0.85, 0.144, Math.sin(a2) * r2 * 0.68],
        [0, 1, 0],
        rimCol
      );
    }
    return mb.upload();
  })();

  // Unit Cube Mesh for 3D Smoke & Fire Plume Particles!
  const meshSmokeCube = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.22, 0.24, 0.27, 1]);
    return mb.upload();
  })();
  const meshFireOrange = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [1.0, 0.45, 0.08, 1]);
    return mb.upload();
  })();
  const meshFireYellow = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [1.0, 0.86, 0.22, 1]);
    return mb.upload();
  })();

  // ============================================================================
  // 3D AIRCRAFT & 6 GROUND VEHICLE / PERSON MODELS
  // ============================================================================
  function buildJetMesh(tailColor) {
    const mb = new MeshBuilder();
    const white = [0.94, 0.96, 0.99, 1];
    const belly = [0.76, 0.80, 0.86, 1];
    const glass = [0.10, 0.18, 0.28, 1];
    const engineCol = [0.82, 0.85, 0.90, 1];

    mb.addBox(0, 2.3, 0, 32, 3.6, 3.5, white);
    mb.addBox(0, 0.9, 0, 30, 1.2, 3.2, belly);
    mb.addBox(17.8, 2.0, 0, 4.2, 2.4, 2.6, white);
    mb.addBox(16.6, 3.1, 0, 2.8, 1.0, 2.5, glass);
    mb.addBox(-17.5, 2.6, 0, 4.5, 2.4, 2.2, white);

    for (let s = -1; s <= 1; s += 2) {
      mb.addQuad([4.5, 2.0, s * 1.6], [-3.0, 2.0, s * 1.6], [-6.5, 2.4, s * 17.5], [-2.5, 2.4, s * 17.5], [0, 1, 0], [0.88, 0.91, 0.95, 1]);
      mb.addQuad([-2.5, 2.3, s * 17.5], [-6.5, 2.3, s * 17.5], [-3.0, 1.9, s * 1.6], [4.5, 1.9, s * 1.6], [0, -1, 0], belly);
      mb.addBox(-4.8, 3.6, s * 17.5, 2.2, 2.5, 0.35, tailColor);
      mb.addBox(1.8, 1.0, s * 6.2, 4.6, 1.9, 1.9, engineCol);
    }

    mb.addBox(-17.2, 2.9, 0, 3.6, 0.35, 11.5, [0.86, 0.89, 0.93, 1]);
    mb.addQuad([-13.5, 3.6, 0], [-19.2, 3.6, 0], [-20.5, 9.8, 0], [-16.8, 9.8, 0], [0, 0, 1], tailColor);
    mb.addQuad([-16.8, 9.8, 0], [-20.5, 9.8, 0], [-19.2, 3.6, 0], [-13.5, 3.6, 0], [0, 0, -1], tailColor);

    mb.addBox(13.5, 0.5, 0, 0.6, 1.2, 0.8, [0.15, 0.17, 0.20, 1]);
    mb.addBox(-1.5, 0.5, -2.8, 0.9, 1.2, 1.1, [0.15, 0.17, 0.20, 1]);
    mb.addBox(-1.5, 0.5, 2.8, 0.9, 1.2, 1.1, [0.15, 0.17, 0.20, 1]);
    return mb.upload();
  }

  function buildVfrPropMesh() {
    const mb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const trim = [0.12, 0.68, 0.42, 1];
    const glass = [0.12, 0.22, 0.32, 1];

    mb.addBox(0.5, 1.4, 0, 7.5, 1.6, 1.5, white);
    mb.addBox(0.5, 1.1, 0, 7.6, 0.45, 1.55, trim);
    mb.addBox(1.8, 2.0, 0, 2.8, 0.85, 1.42, glass);
    mb.addBox(-4.8, 1.5, 0, 4.2, 1.0, 0.9, white);
    mb.addBox(1.2, 2.55, 0, 2.1, 0.25, 13.4, white);
    mb.addBox(1.2, 2.58, 0, 0.5, 0.26, 13.45, trim);
    mb.addBox(-6.4, 1.7, 0, 1.5, 0.2, 4.4, white);
    mb.addBox(-6.5, 2.8, 0, 1.8, 2.2, 0.28, trim);
    mb.addBox(4.5, 1.4, 0, 0.6, 0.6, 0.6, trim);
    mb.addBox(4.85, 1.4, 0, 0.12, 2.5, 2.5, [0.75, 0.82, 0.88, 0.65]);
    mb.addBox(3.2, 0.45, 0, 0.4, 0.9, 0.4, [0.18, 0.20, 0.22, 1]);
    mb.addBox(0.4, 0.45, -1.3, 0.4, 0.9, 0.4, [0.18, 0.20, 0.22, 1]);
    mb.addBox(0.4, 0.45, 1.3, 0.4, 0.9, 0.4, [0.18, 0.20, 0.22, 1]);
    return mb.upload();
  }

  // 1. FOLLOW ME CAR (Yellow/Black Checkered SUV + Roof Sign)
  const meshFollowMe = (function () {
    const mb = new MeshBuilder();
    const yellow = [0.98, 0.80, 0.08, 1];
    const black = [0.12, 0.14, 0.16, 1];
    const glass = [0.14, 0.24, 0.34, 1];
    mb.addBox(0, 0.8, 0, 5.2, 1.0, 2.2, yellow);
    mb.addBox(-0.3, 1.6, 0, 2.8, 0.85, 2.0, yellow);
    mb.addBox(0.8, 1.6, 0, 0.8, 0.7, 1.9, glass);
    // Checkered rear FOLLOW ME sign board
    mb.addBox(-1.5, 2.35, 0, 0.25, 0.75, 1.7, black);
    mb.addBox(-1.45, 2.35, -0.45, 0.28, 0.35, 0.45, yellow);
    mb.addBox(-1.45, 2.35, 0.45, 0.28, 0.35, 0.45, yellow);
    // Wheels
    [-1.6, 1.6].forEach((wx) => [-1.05, 1.05].forEach((wz) => mb.addBox(wx, 0.4, wz, 0.85, 0.8, 0.35, black)));
    return mb.upload();
  })();

  // 2. ARFF AIRPORT FIRE TRUCK (İtfaiye)
  const meshFireTruck = (function () {
    const mb = new MeshBuilder();
    const red = [0.88, 0.12, 0.12, 1];
    const white = [0.95, 0.96, 0.98, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(0, 1.7, 0, 11.2, 2.4, 3.0, red);
    mb.addBox(0, 1.5, 0, 11.25, 0.45, 3.04, white); // White ARFF stripe
    mb.addBox(4.8, 2.2, 0, 1.7, 1.1, 2.85, [0.12, 0.22, 0.32, 1]); // Sloped cab windshield
    mb.addBox(3.5, 3.25, 0, 2.2, 0.55, 0.55, white); // Roof water cannon turret!
    [-3.8, 0, 3.8].forEach((wx) => [-1.45, 1.45].forEach((wz) => mb.addBox(wx, 0.6, wz, 1.25, 1.2, 0.45, dark)));
    return mb.upload();
  })();

  // 3. AMBULANCE (Ambulans)
  const meshAmbulance = (function () {
    const mb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const red = [0.88, 0.14, 0.16, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(-0.5, 1.55, 0, 5.4, 2.2, 2.35, white);
    mb.addBox(-0.5, 1.4, 0, 5.45, 0.42, 2.4, red); // Red medical band
    mb.addBox(2.8, 1.15, 0, 1.6, 1.4, 2.25, white);
    mb.addBox(2.6, 1.85, 0, 1.0, 0.75, 2.15, [0.14, 0.24, 0.34, 1]);
    [-2.0, 2.2].forEach((wx) => [-1.15, 1.15].forEach((wz) => mb.addBox(wx, 0.45, wz, 0.9, 0.9, 0.35, dark)));
    return mb.upload();
  })();

  // 4. PUSHBACK TUG TRACTOR
  const meshPushback = (function () {
    const mb = new MeshBuilder();
    const body = [0.94, 0.88, 0.76, 1];
    const yellow = [0.95, 0.68, 0.08, 1];
    const dark = [0.15, 0.17, 0.20, 1];
    mb.addBox(0, 0.85, 0, 7.2, 1.1, 3.2, body);
    mb.addBox(0, 0.55, 0, 7.3, 0.35, 3.25, yellow);
    mb.addBox(1.8, 1.75, 0, 2.2, 0.95, 2.0, [0.16, 0.24, 0.32, 1]); // Elevated operator cab
    [-2.2, 2.2].forEach((wx) => [-1.5, 1.5].forEach((wz) => mb.addBox(wx, 0.55, wz, 1.15, 1.1, 0.45, dark)));
    return mb.upload();
  })();

  // 5. PERSON (High-Vis Vest Ground Crew / Pedestrian)
  const meshPerson = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0.48, -0.22, 0.32, 0.95, 0.32, [0.14, 0.20, 0.30, 1]); // Left leg
    mb.addBox(0, 0.48, 0.22, 0.32, 0.95, 0.32, [0.14, 0.20, 0.30, 1]);  // Right leg
    mb.addBox(0, 1.28, 0, 0.42, 0.72, 0.68, [0.72, 0.96, 0.12, 1]);     // Neon high-vis safety vest!
    mb.addBox(0, 1.28, 0, 0.44, 0.14, 0.70, [0.92, 0.95, 0.98, 1]);     // Reflective vest stripe
    mb.addBox(0, 1.84, 0, 0.36, 0.38, 0.36, [0.94, 0.76, 0.62, 1]);     // Head
    mb.addBox(0, 2.02, 0, 0.40, 0.16, 0.40, [0.98, 0.82, 0.10, 1]);     // Safety helmet
    return mb.upload();
  })();

  // 6. SEMI-TRAILER TRUCK (Tır)
  const meshTruck = (function () {
    const mb = new MeshBuilder();
    const cabCol = [0.14, 0.42, 0.76, 1];
    const trailerCol = [0.92, 0.94, 0.97, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    // Tractor Cab (+X front)
    mb.addBox(5.6, 1.75, 0, 3.2, 2.7, 2.55, cabCol);
    mb.addBox(6.8, 2.15, 0, 0.9, 1.0, 2.4, [0.12, 0.20, 0.30, 1]);
    // Long Cargo Semi-Trailer
    mb.addBox(-2.2, 2.25, 0, 11.8, 3.1, 2.6, trailerCol);
    mb.addBox(0.5, 0.75, 0, 14.5, 0.4, 2.2, dark);
    [-6.5, -4.8, 2.8, 5.8].forEach((wx) => [-1.25, 1.25].forEach((wz) => mb.addBox(wx, 0.55, wz, 1.05, 1.1, 0.4, dark)));
    return mb.upload();
  })();

  // Emissive Emergency / Amber Roof Beacons for Vehicles
  const meshBeaconAmber = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 2.8, 0, 0.9, 0.55, 1.4, [1.0, 0.76, 0.08, 1]);
    return mb.upload();
  })();
  const meshBeaconRedBlue = (function () {
    const mb = new MeshBuilder();
    mb.addBox(3.8, 3.3, -0.7, 0.9, 0.55, 0.9, [1.0, 0.12, 0.12, 1]);
    mb.addBox(3.8, 3.3, 0.7, 0.9, 0.55, 0.9, [0.15, 0.55, 1.0, 1]);
    return mb.upload();
  })();

  const jetMeshes = {
    THY: buildJetMesh([0.84, 0.12, 0.16, 1]),
    PGT: buildJetMesh([0.94, 0.72, 0.08, 1]),
    DEFAULT: buildJetMesh([0.12, 0.48, 0.86, 1])
  };
  const vfrMesh = buildVfrPropMesh();

  const acNavLightsJet = (function () {
    const mb = new MeshBuilder();
    mb.addBox(-4.5, 2.5, -17.7, 1.3, 1.3, 1.3, [1.0, 0.15, 0.15, 1]);
    mb.addBox(-4.5, 2.5, 17.7, 1.3, 1.3, 1.3, [0.15, 1.0, 0.30, 1]);
    mb.addBox(18.6, 1.7, 0, 2.6, 2.2, 2.6, [1.0, 0.98, 0.88, 1]); // High-vis approach landing headlight!
    mb.addBox(0, 4.4, 0, 1.4, 1.1, 1.4, [1.0, 0.2, 0.1, 1]);
    return mb.upload();
  })();

  const acNavLightsVfr = (function () {
    const mb = new MeshBuilder();
    mb.addBox(1.2, 2.6, -6.8, 0.9, 0.9, 0.9, [1.0, 0.15, 0.15, 1]);
    mb.addBox(1.2, 2.6, 6.8, 0.9, 0.9, 0.9, [0.15, 1.0, 0.30, 1]);
    mb.addBox(4.8, 1.3, 0, 1.6, 1.4, 1.6, [1.0, 0.98, 0.86, 1]);
    return mb.upload();
  })();

  const shadowQuadMesh = (function () {
    const mb = new MeshBuilder();
    mb.addQuad([-14, 0.16, -12], [-14, 0.16, 12], [14, 0.16, 12], [14, 0.16, -12], [0, 1, 0], [0.04, 0.06, 0.08, 1]);
    return mb.upload();
  })();

  // ============================================================================
  // 3D CRASH SMOKE & FIRE PARTICLE SYSTEM (Drifts with ATIS Wind!)
  // ============================================================================
  const fxParticles = [];
  let fxSpawnAccum = 0;

  function updateAndDrawCrashFx(dt) {
    fxSpawnAccum += dt;
    const blowVec = AIRPORT.magHeadingToVector((atis.windDir + 180) % 360);
    const windMps = (atis.windSpeed || 8) * 0.45;

    if (fxSpawnAccum >= 0.045) {
      fxSpawnAccum = 0;
      for (const ac of acRenderMap.values()) {
        if (!ac.smokeOn && !ac.fireOn) continue;
        const baseScale = ac.unitType === 'PERSON' ? 0.35 : SIM.isGroundVehicleUnit(ac.unitType) ? 0.65 : 1.0;

        if (ac.fireOn && fxParticles.length < 380) {
          for (let k = 0; k < 2; k++) {
            fxParticles.push({
              kind: Math.random() < 0.45 ? 'FIRE_Y' : 'FIRE_O',
              x: ac.rx + (Math.random() - 0.5) * 6 * baseScale,
              y: ac.rz + 1.5 + Math.random() * 2.5,
              z: ac.ry + (Math.random() - 0.5) * 6 * baseScale,
              vx: blowVec.dx * windMps * 0.35 + (Math.random() - 0.5) * 3,
              vy: 7 + Math.random() * 7,
              vz: blowVec.dy * windMps * 0.35 + (Math.random() - 0.5) * 3,
              size: (2.2 + Math.random() * 2.8) * baseScale,
              age: 0,
              maxAge: 0.55 + Math.random() * 0.45
            });
          }
        }

        if ((ac.smokeOn || ac.fireOn) && fxParticles.length < 380) {
          fxParticles.push({
            kind: 'SMOKE',
            x: ac.rx + (Math.random() - 0.5) * 5 * baseScale,
            y: ac.rz + (ac.fireOn ? 4.5 : 2.0),
            z: ac.ry + (Math.random() - 0.5) * 5 * baseScale,
            vx: blowVec.dx * windMps + (Math.random() - 0.5) * 2.2,
            vy: 8.5 + Math.random() * 5.5,
            vz: blowVec.dy * windMps + (Math.random() - 0.5) * 2.2,
            size: (3.2 + Math.random() * 3.0) * baseScale,
            age: 0,
            maxAge: 3.4 + Math.random() * 1.8
          });
        }
      }
    }

    for (let i = fxParticles.length - 1; i >= 0; i--) {
      const p = fxParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        fxParticles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === 'SMOKE') {
        p.size += dt * 3.4; // Billowing expansion as smoke rises!
        const m = mat4TranslateScale(p.x, p.y, p.z, p.size, p.size * 0.88, p.size);
        bindAndDrawMesh(meshSmokeCube, m);
      } else {
        const shrink = Math.max(0.25, 1 - p.age / p.maxAge);
        const s = p.size * shrink;
        const m = mat4TranslateScale(p.x, p.y, p.z, s, s * 1.35, s);
        bindAndDrawMesh(p.kind === 'FIRE_Y' ? meshFireYellow : meshFireOrange, m, { unlit: true });
      }
    }
  }

  function projectWorldToScreen(wx, wy, wz, viewProj) {
    const cx = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
    const cy = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
    const cw = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
    if (cw <= 0.1) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    if (ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) return null;
    return {
      sx: (ndcX * 0.5 + 0.5) * window.innerWidth,
      sy: (-ndcY * 0.5 + 0.5) * window.innerHeight
    };
  }

  function resizeAllCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (wxCanvas.width !== window.innerWidth || wxCanvas.height !== window.innerHeight) {
      wxCanvas.width = window.innerWidth;
      wxCanvas.height = window.innerHeight;
    }
  }
  window.addEventListener('resize', resizeAllCanvases);
  resizeAllCanvases();

  let lastFrameTime = performance.now();

  function renderFrame(now) {
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    const rotSpd = 1.15 * dt * (cam.fovDeg / cam.baseFov);
    let movedCam = false;
    if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) { cam.yaw += rotSpd; movedCam = true; }
    if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) { cam.yaw -= rotSpd; movedCam = true; }
    if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) { cam.pitch = Math.min(0.95, cam.pitch + rotSpd * 0.7); movedCam = true; }
    if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) { cam.pitch = Math.max(-1.05, cam.pitch - rotSpd * 0.7); movedCam = true; }
    if (movedCam || dragging) updateTopHud();

    const isOvercast = weather && weather.precip !== 'NONE' ? 1.0 : 0.0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(isOvercast ? 0.52 : 0.58, isOvercast ? 0.60 : 0.72, isOvercast ? 0.68 : 0.86, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const aspect = canvas.width / Math.max(1, canvas.height);
    // 42,000m (22+ NM) far plane so 10 NM approaches are rendered cleanly!
    const proj = mat4Perspective((cam.fovDeg * Math.PI) / 180, aspect, 2.0, 42000.0);
    const view = mat4LookDirection(cam.x, cam.y, cam.z, cam.yaw, cam.pitch);
    const viewProj = mat4Multiply(proj, view);

    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.uViewProj, false, viewProj);
    gl.uniform3f(loc.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform1f(loc.uVisMeters, Math.max(150, atis.visibility));
    gl.uniform1f(loc.uOvercast, isOvercast);

    // 1. Sky Dome
    gl.depthMask(false);
    const skyModel = mat4Identity();
    skyModel[12] = cam.x;
    skyModel[13] = 0;
    skyModel[14] = cam.z;
    bindAndDrawMesh(meshSkyDome, skyModel, { unlit: true });
    gl.depthMask(true);

    // 2. Static Airport World & Parallel Runways
    const identity = mat4Identity();
    bindAndDrawMesh(meshWorldLit, identity);
    bindAndDrawMesh(meshRwy03L, identity, { tex: texRwy03L });
    bindAndDrawMesh(meshRwy03R, identity, { tex: texRwy03R });

    // 3. Visual Water Puddles on Runways / Taxiways / Aprons
    for (let i = 0; i < puddles.length; i++) {
      const pdl = puddles[i];
      const pMat = mat4TranslateScale(pdl.x, 0, pdl.y, pdl.radius, 1, pdl.radius);
      bindAndDrawMesh(meshPuddleUnit, pMat);
    }

    // 4. Airfield Lights & Windsock
    bindAndDrawMesh(meshWorldLights, identity, { unlit: true });
    {
      const blowToVec = AIRPORT.magHeadingToVector((atis.windDir + 180) % 360);
      const sockAngle = Math.atan2(blowToVec.dy, blowToVec.dx);
      const droopDeg = -Math.max(3, 35 - atis.windSpeed * 1.6);
      const sockMat = mat4AircraftTransform(WINDSOCK_POS.x, 8.8, WINDSOCK_POS.z, sockAngle, droopDeg, 0, 1.0);
      bindAndDrawMesh(meshWindsock, sockMat);
    }

    // 5. Aircraft, Ground Vehicles & Personnel
    const strobeOn = Math.floor(now / 140) % 6 === 0;
    const emgFlash = Math.floor(now / 160) % 2 === 0;

    for (const ac of acRenderMap.values()) {
      ac.rx += (ac.x - ac.rx) * 0.28;
      ac.ry += (ac.y - ac.ry) * 0.28;
      ac.rz += (ac.z - ac.rz) * 0.28;

      let dH = ac.headingRad - ac.rHeading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      ac.rHeading += dH * 0.3;
      ac.rPitch += ((ac.pitchDeg || 0) - ac.rPitch) * 0.24;
      ac.rBank += ((ac.bankDeg || 0) - ac.rBank) * 0.24;

      const distToTower = Math.hypot(ac.rx - cam.x, ac.rz - cam.y, ac.ry - cam.z);
      const isVeh = SIM.isGroundVehicleUnit(ac.unitType);

      let visualScale = 1.0;
      if (ac.unitType === 'PERSON') {
        visualScale = distToTower > 250 ? Math.min(2.6, 1.0 + (distToTower - 250) / 700) : 1.15;
      } else if (isVeh) {
        visualScale = distToTower > 600 ? Math.min(1.8, 1.0 + (distToTower - 600) / 1600) : 1.0;
      } else if (distToTower > 1400) {
        visualScale = Math.min(ac.rules === 'VFR' ? 3.2 : 2.5, 1.0 + (distToTower - 1400) / 4800);
      }

      const modelMat = mat4AircraftTransform(ac.rx, ac.rz, ac.ry, ac.rHeading, ac.rPitch, ac.rBank, visualScale);

      if (ac.unitType === 'FOLLOW_ME') {
        bindAndDrawMesh(meshFollowMe, modelMat);
        if (emgFlash) bindAndDrawMesh(meshBeaconAmber, modelMat, { unlit: true });
      } else if (ac.unitType === 'FIRE_TRUCK') {
        bindAndDrawMesh(meshFireTruck, modelMat);
        if (emgFlash) bindAndDrawMesh(meshBeaconRedBlue, modelMat, { unlit: true });
      } else if (ac.unitType === 'AMBULANCE') {
        bindAndDrawMesh(meshAmbulance, modelMat);
        if (emgFlash) bindAndDrawMesh(meshBeaconRedBlue, modelMat, { unlit: true });
      } else if (ac.unitType === 'PUSHBACK') {
        bindAndDrawMesh(meshPushback, modelMat);
        if (emgFlash) bindAndDrawMesh(meshBeaconAmber, modelMat, { unlit: true });
      } else if (ac.unitType === 'PERSON') {
        bindAndDrawMesh(meshPerson, modelMat);
      } else if (ac.unitType === 'TRUCK') {
        bindAndDrawMesh(meshTruck, modelMat);
      } else if (ac.rules === 'VFR') {
        bindAndDrawMesh(vfrMesh, modelMat);
        bindAndDrawMesh(acNavLightsVfr, modelMat, { unlit: true });
      } else {
        const prefix = ac.callsign.slice(0, 3);
        const mesh = jetMeshes[prefix] || jetMeshes.DEFAULT;
        bindAndDrawMesh(mesh, modelMat);
        if (strobeOn || ac.rz > 1 || ac.speedKt > 5) {
          bindAndDrawMesh(acNavLightsJet, modelMat, { unlit: true });
        }
      }

      if (!isVeh && ac.rz < 90) {
        const shScale = (ac.rules === 'VFR' ? 0.38 : 1.0) * Math.max(0.4, 1 - ac.rz / 110);
        const shMat = mat4AircraftTransform(ac.rx, 0.02, ac.ry, ac.rHeading, 0, 0, shScale);
        bindAndDrawMesh(shadowQuadMesh, shMat);
      }

      if (showCallsignTags) {
        if (!ac._domEl) {
          const el = document.createElement('div');
          el.className = `ac-3d-tag${isVeh ? ' gnd' : ac.rules === 'VFR' ? ' vfr' : ''}`;
          labelsLayer.appendChild(el);
          ac._domEl = el;
        }
        const tagH = isVeh ? 4.5 : (ac.rules === 'VFR' ? 6 : 13);
        const scr = projectWorldToScreen(ac.rx, ac.rz + tagH * visualScale, ac.ry, viewProj);
        if (scr) {
          ac._domEl.style.display = 'block';
          ac._domEl.style.left = `${scr.sx}px`;
          ac._domEl.style.top = `${scr.sy}px`;
          ac._domEl.textContent = isVeh
            ? `${ac.callsign} • ${ac.speedKt}KT`
            : `${ac.callsign} • ${ac.altFt}FT • ${ac.speedKt}KT`;
        } else {
          ac._domEl.style.display = 'none';
        }
      } else if (ac._domEl) {
        ac._domEl.remove();
        ac._domEl = null;
      }
    }

    // 6. Crash Smoke & Fire Plumes
    updateAndDrawCrashFx(dt);

    // 7. Rain / Snow 2D Precipitation Overlay
    renderWeatherOverlay(dt, now);

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
})();
