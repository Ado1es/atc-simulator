/**
 * ATC Instructor / Admin Ground & Area Radar Client (v3)
 * Supports:
 *  - 5 NM & 10 NM Cardinal Waypoints + Area Radar Zoom
 *  - Controllable Ground Units (Follow Me, Fire Truck, Ambulance, Pushback, Person, Semi-Truck)
 *  - Real-time Speed Slider + Crash Smoke & Fire Effects
 *  - Rain / Snow Weather Control + Interactive Water Puddle Placement
 */
(function () {
  const AIRPORT = window.AIRPORT_DATA;
  const SIM = window.SIM_ENGINE;
  const canvas = document.getElementById('radarCanvas');
  const ctx = canvas.getContext('2d');

  const camera = {
    x: 0,
    y: 40,
    scale: 0.19,
    minScale: 0.014, // Allows full 10 NM (20 NM diameter = 37 km!) area view
    maxScale: 1.85
  };

  let serverState = {
    zTime: { hhmm: '--:--', hhmmss: '--:--:--', compact: '----Z' },
    simSpeed: 1,
    simPaused: false,
    atis: { infoCode: 'A', windDir: 30, windSpeed: 12, temp: 19, dewPoint: 8, qnh: 1016, visibility: 9999 },
    weather: { precip: 'NONE' },
    puddles: [],
    aircraft: [],
    connectedClients: { total: 1, tower: 0, radar: 1 }
  };

  const renderAcMap = new Map();

  let selectedAircraftId = null;
  let draftRoute = []; // Array of waypoint IDs or { id, label, x, y, z, type }
  let hoveredWaypoint = null;
  let hoveredAircraftId = null;
  let pickingSpawnPoint = false;
  let placingPuddleMode = false;
  let stripFolded = window.innerWidth < 680;

  const layers = {
    labels: true,
    groundNodes: true,
    airNodes: true
  };

  const UNIT_LABELS = {
    AIRCRAFT: 'UÇAK',
    FOLLOW_ME: 'FOLLOW ME',
    FIRE_TRUCK: 'İTFAİYE',
    AMBULANCE: 'AMBULANS',
    PUSHBACK: 'PUSHBACK',
    PERSON: 'İNSAN',
    TRUCK: 'TIR'
  };

  // DOM References
  const wsStatusDot = document.getElementById('wsStatusDot');
  const netModeBadge = document.getElementById('netModeBadge');
  const btnCopyRoomInvite = document.getElementById('btnCopyRoomInvite');
  const roomCodeText = document.getElementById('roomCodeText');
  const connClientsBadge = document.getElementById('connClientsBadge');
  const hoverNodeBadge = document.getElementById('hoverNodeBadge');
  const spawnPickBanner = document.getElementById('spawnPickBanner');
  const pickBannerText = document.getElementById('pickBannerText');
  const aircraftPanel = document.getElementById('aircraftPanel');
  const acFieldsGrid = document.getElementById('acFieldsGrid');
  const btnToggleStripFields = document.getElementById('btnToggleStripFields');

  const acRulesPill = document.getElementById('acRulesPill');
  const acHeaderCallsign = document.getElementById('acHeaderCallsign');
  const acTelemetryMini = document.getElementById('acTelemetryMini');
  const inpSpeedSlider = document.getElementById('inpSpeedSlider');
  const lblSpeedReadout = document.getElementById('lblSpeedReadout');
  const btnAutoSpeed = document.getElementById('btnAutoSpeed');
  const btnToggleSmoke = document.getElementById('btnToggleSmoke');
  const btnToggleFire = document.getElementById('btnToggleFire');

  const inpCallsign = document.getElementById('inpCallsign');
  const selRules = document.getElementById('selRules');
  const inpAdepAdes = document.getElementById('inpAdepAdes');
  const inpAirway = document.getElementById('inpAirway');
  const inpSquawk = document.getElementById('inpSquawk');
  const inpLevel = document.getElementById('inpLevel');
  const inpStar = document.getElementById('inpStar');

  const routeStatusBox = document.getElementById('routeStatusBox');
  const routeModeLabel = document.getElementById('routeModeLabel');
  const draftMiniActions = document.getElementById('draftMiniActions');
  const routeWaypointsChain = document.getElementById('routeWaypointsChain');

  const urlParams = new URLSearchParams(location.search);
  const currentRoom = urlParams.get('room');
  if (currentRoom) {
    document.getElementById('linkOpenTower').href = `./tower.html?room=${encodeURIComponent(currentRoom)}`;
    btnCopyRoomInvite.classList.remove('hidden');
    roomCodeText.textContent = currentRoom.toUpperCase();
    btnCopyRoomInvite.addEventListener('click', () => {
      const baseUrl = new URL('./index.html', location.href);
      baseUrl.searchParams.set('join', currentRoom.toUpperCase());
      navigator.clipboard.writeText(baseUrl.toString()).then(() => {
        showToast(`Davet linki kopyalandı! (Oda: ${currentRoom.toUpperCase()})`);
      }).catch(() => {
        prompt('Arkadaşına bu davet linkini gönder:', baseUrl.toString());
      });
    });
  }

  function applyStripFoldState() {
    acFieldsGrid.classList.toggle('hidden', stripFolded);
    btnToggleStripFields.textContent = stripFolded ? 'Bilgiler ▸' : 'Bilgiler ▾';
  }
  applyStripFoldState();
  btnToggleStripFields.addEventListener('click', () => {
    stripFolded = !stripFolded;
    applyStripFoldState();
  });

  // ============================================================================
  // UNIFIED NETWORK CONNECTION
  // ============================================================================
  const net = window.ATC_NET.createATCNetwork('radar', {
    onStatus(st) {
      wsStatusDot.classList.toggle('connected', !!st.connected);
      netModeBadge.textContent = st.label || 'AKTİF';
    },
    onMessage(msg) {
      if (msg.type === 'STATE_UPDATE') {
        onStateUpdate(msg);
      } else if (msg.type === 'COMMAND_ERROR') {
        showToast(msg.message, true);
      } else if (msg.type === 'COMMAND_APPLIED') {
        draftRoute = [];
        syncSelectedAircraftPanel(true);
        if (msg.command === 'TELEPORT') {
          showToast(`⚡ ${msg.targetLabel || 'Hedef'} noktasına ışınlandı!`);
        } else {
          showToast(`Komut atandı: ${msg.command}${msg.routeCount ? ` (${msg.routeCount} nokta)` : ''}`);
        }
      } else if (msg.type === 'AIRCRAFT_SPAWNED') {
        selectedAircraftId = msg.aircraftId;
        draftRoute = [];
        setTimeout(() => syncSelectedAircraftPanel(false), 60);
        showToast('Yeni unsur sahaya eklendi ve seçildi.');
      }
    }
  });

  function sendNet(obj) {
    net.send(obj);
  }

  function showToast(text, isError = false) {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast-msg${isError ? ' error' : ''}`;
    el.textContent = text;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  // ============================================================================
  // STATE SYNC & UI UPDATES
  // ============================================================================
  let atisInputsFocused = false;
  let draggingSpeedSlider = false;

  function onStateUpdate(msg) {
    serverState = msg;

    const activeIds = new Set();
    for (const ac of msg.aircraft) {
      activeIds.add(ac.id);
      const existing = renderAcMap.get(ac.id);
      if (!existing) {
        renderAcMap.set(ac.id, { ...ac, rx: ac.x, ry: ac.y, rHeading: ac.headingRad });
      } else {
        const jumpDist = Math.hypot(ac.x - existing.rx, ac.y - existing.ry);
        Object.assign(existing, ac);
        if (jumpDist > 160) {
          existing.rx = ac.x;
          existing.ry = ac.y;
          existing.rHeading = ac.headingRad;
        }
      }
    }
    for (const oldId of renderAcMap.keys()) {
      if (!activeIds.has(oldId)) renderAcMap.delete(oldId);
    }

    if (selectedAircraftId && !activeIds.has(selectedAircraftId)) {
      deselectAircraft();
    }

    const a = msg.atis;
    const wx = (msg.weather && msg.weather.precip) || 'NONE';
    const wdStr = String(a.windDir).padStart(3, '0');
    document.getElementById('miniWind').textContent = `${wdStr}°/${String(a.windSpeed).padStart(2, '0')}KT`;
    document.getElementById('miniWx').textContent = wx === 'RAIN' ? '🌧YAĞMUR' : wx === 'SNOW' ? '❄KAR' : '☀AÇIK';
    document.getElementById('miniVis').textContent = `${a.visibility}m`;
    document.getElementById('miniQnh').textContent = `${a.qnh}mb`;
    document.getElementById('miniZulu').textContent = `${msg.zTime.hhmm}Z`;
    document.getElementById('atisZuluLocked').value = `${msg.zTime.hhmmss} Z (${msg.zTime.compact})`;

    // Sync weather buttons
    document.querySelectorAll('.wx-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.wx === wx);
    });

    connClientsBadge.textContent = `Bağlı — Kule POV: ${msg.connectedClients.tower} | Radar: ${msg.connectedClients.radar} | Birikinti: ${(msg.puddles || []).length}`;

    document.getElementById('btnPause').textContent = msg.simPaused ? '▶' : '⏸';
    document.getElementById('btnPause').classList.toggle('active', msg.simPaused);
    document.querySelectorAll('.spd-btn[data-speed]').forEach((b) => {
      b.classList.toggle('active', !msg.simPaused && Number(b.dataset.speed) === msg.simSpeed);
    });

    if (!atisInputsFocused) {
      document.getElementById('atisWindDir').value = a.windDir;
      document.getElementById('atisWindSpeed').value = a.windSpeed;
      document.getElementById('atisInfoCode').value = a.infoCode || 'A';
      document.getElementById('atisTemp').value = a.temp;
      document.getElementById('atisDew').value = a.dewPoint;
      document.getElementById('atisQnh').value = a.qnh;
      document.getElementById('atisVis').value = a.visibility;
      drawAdminWindRose(a.windDir, a.windSpeed);
    }

    if (selectedAircraftId) {
      syncSelectedAircraftPanel(true);
    }
  }

  // ============================================================================
  // SELECTION, SPEED SLIDER, SMOKE/FIRE & COMMAND PANEL
  // ============================================================================
  function selectAircraft(acId) {
    const isNewSelection = selectedAircraftId !== acId;
    selectedAircraftId = acId;
    if (isNewSelection) {
      draftRoute = [];
    }
    aircraftPanel.classList.remove('hidden');
    syncSelectedAircraftPanel(!isNewSelection);
  }

  function deselectAircraft() {
    selectedAircraftId = null;
    draftRoute = [];
    aircraftPanel.classList.add('hidden');
  }

  function formatRouteItemLabel(item) {
    if (typeof item === 'string') {
      return AIRPORT.WAYPOINT_MAP[item] ? AIRPORT.WAYPOINT_MAP[item].label : item;
    }
    return item.label || 'SERBEST NOKTA';
  }

  function resolveRouteItem(item) {
    if (typeof item === 'string') return AIRPORT.WAYPOINT_MAP[item] || null;
    return item;
  }

  function syncSelectedAircraftPanel(liveTelemetryOnly) {
    if (!selectedAircraftId) {
      aircraftPanel.classList.add('hidden');
      return;
    }
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) {
      deselectAircraft();
      return;
    }

    const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
    const env = SIM.getEnvelope(ac);

    acHeaderCallsign.textContent = ac.callsign;
    acRulesPill.textContent = isVeh ? (UNIT_LABELS[ac.unitType] || 'ARAÇ') : ac.rules;
    acRulesPill.classList.toggle('vfr', !isVeh && ac.rules === 'VFR');
    acRulesPill.classList.toggle('gnd', isVeh);

    const hdgStr = String(ac.magHeading).padStart(3, '0');
    acTelemetryMini.textContent = isVeh
      ? `YER • ${ac.speedKt} KT • ${hdgStr}°`
      : `${ac.altFt} FT • ${ac.speedKt} KT • ${hdgStr}°`;

    // Sync Speed Slider bounds & readout
    inpSpeedSlider.min = String(env.sliderMinKt);
    inpSpeedSlider.max = String(env.sliderMaxKt);
    if (!draggingSpeedSlider) {
      inpSpeedSlider.value = String(ac.customSpeedKt !== null && ac.customSpeedKt !== undefined ? ac.customSpeedKt : ac.speedKt);
    }
    if (ac.customSpeedKt !== null && ac.customSpeedKt !== undefined) {
      lblSpeedReadout.textContent = `MANUEL: ${ac.customSpeedKt} KT (Anlık: ${ac.speedKt} KT)`;
      btnAutoSpeed.classList.remove('active');
    } else {
      lblSpeedReadout.textContent = `OTOMATİK (${ac.speedKt} KT)`;
      btnAutoSpeed.classList.add('active');
    }

    // Sync Smoke & Fire buttons
    btnToggleSmoke.classList.toggle('smoke-on', !!ac.smokeOn);
    btnToggleSmoke.textContent = `💨 Duman: ${ac.smokeOn ? 'AÇIK' : 'Kapalı'}`;
    btnToggleFire.classList.toggle('fire-on', !!ac.fireOn);
    btnToggleFire.textContent = `🔥 Yangın: ${ac.fireOn ? 'AÇIK' : 'Kapalı'}`;

    selRules.disabled = isVeh;

    const activeEl = document.activeElement;
    const editingStrip =
      activeEl === inpCallsign ||
      activeEl === selRules ||
      activeEl === inpAdepAdes ||
      activeEl === inpAirway ||
      activeEl === inpSquawk ||
      activeEl === inpLevel ||
      activeEl === inpStar;

    if (!liveTelemetryOnly || !editingStrip) {
      if (activeEl !== inpCallsign) inpCallsign.value = ac.callsign;
      if (!isVeh && activeEl !== selRules) selRules.value = ac.rules;
      if (activeEl !== inpAdepAdes) inpAdepAdes.value = ac.adepAdes;
      if (activeEl !== inpAirway) inpAirway.value = ac.airway;
      if (activeEl !== inpSquawk) inpSquawk.value = ac.squawk;
      if (activeEl !== inpLevel) inpLevel.value = ac.assignedLevel;
      if (activeEl !== inpStar) inpStar.value = ac.star;
    }

    document.querySelectorAll('.cmd-btn[data-cmd]').forEach((btn) => {
      btn.classList.toggle('active-cmd', draftRoute.length === 0 && btn.dataset.cmd === ac.activeCommand);
    });

    if (draftRoute.length > 0) {
      routeStatusBox.classList.add('draft-active');
      draftMiniActions.classList.remove('hidden');
      const lastLbl = formatRouteItemLabel(draftRoute[draftRoute.length - 1]);
      routeModeLabel.textContent = `SEÇİLİ (${draftRoute.length} NOKTA) — TAXI / FLY / IŞINLA (${lastLbl})`;
      routeWaypointsChain.textContent = draftRoute.map(formatRouteItemLabel).join(' ➔ ');
    } else {
      routeStatusBox.classList.remove('draft-active');
      draftMiniActions.classList.add('hidden');
      const cmdLabels = {
        IDLE: 'BEKLEMEDE (YERDE)',
        TAXI: 'AKTİF HAREKET: TAXI / YER HAREKETİ',
        FLY: 'AKTİF HAREKET: FLY (UÇUŞ)',
        ORBIT: 'AKTİF HAREKET: ORBIT (360°)',
        HOLD: ac.z > 3 ? 'AKTİF HAREKET: HOLD (BEKLEME PATERNİ)' : 'AKTİF HAREKET: HOLD (DUR)'
      };
      routeModeLabel.textContent = cmdLabels[ac.activeCommand] || `AKTİF: ${ac.activeCommand}`;

      const rem = (ac.activeRoute || []).slice(ac.routeIndex || 0);
      if (rem.length > 0) {
        routeWaypointsChain.textContent = rem.map((w) => w.label).join(' ➔ ');
      } else {
        routeWaypointsChain.textContent = 'Rota için noktalara tıklayın (Pist ihlali serbest nokta için Shift+Sol Tık).';
      }
    }
  }

  // Speed slider live events
  inpSpeedSlider.addEventListener('pointerdown', () => (draggingSpeedSlider = true));
  window.addEventListener('pointerup', () => (draggingSpeedSlider = false));

  inpSpeedSlider.addEventListener('input', () => {
    if (!selectedAircraftId) return;
    const val = Number(inpSpeedSlider.value);
    lblSpeedReadout.textContent = `MANUEL: ${val} KT`;
    btnAutoSpeed.classList.remove('active');
    sendNet({ type: 'SET_UNIT_SPEED', id: selectedAircraftId, speedKt: val });
  });

  btnAutoSpeed.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    sendNet({ type: 'SET_UNIT_SPEED', id: selectedAircraftId, speedKt: null });
    showToast('Otomatik faz hızı aktif edildi.');
  });

  // Smoke & Fire toggle events
  btnToggleSmoke.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) return;
    sendNet({ type: 'TOGGLE_UNIT_EFFECT', id: selectedAircraftId, smokeOn: !ac.smokeOn });
  });

  btnToggleFire.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) return;
    const nextFire = !ac.fireOn;
    // Turning on fire also turns on crash smoke automatically for realism!
    sendNet({
      type: 'TOGGLE_UNIT_EFFECT',
      id: selectedAircraftId,
      fireOn: nextFire,
      smokeOn: nextFire ? true : ac.smokeOn
    });
  });

  function pushStripChanges() {
    if (!selectedAircraftId) return;
    sendNet({
      type: 'UPDATE_AIRCRAFT_INFO',
      id: selectedAircraftId,
      info: {
        callsign: inpCallsign.value,
        rules: selRules.value,
        adepAdes: inpAdepAdes.value,
        airway: inpAirway.value,
        squawk: inpSquawk.value,
        assignedLevel: inpLevel.value,
        star: inpStar.value
      }
    });
  }

  [inpCallsign, selRules, inpAdepAdes, inpAirway, inpSquawk, inpLevel, inpStar].forEach((el) => {
    el.addEventListener('change', pushStripChanges);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        el.blur();
        pushStripChanges();
      }
    });
  });

  document.getElementById('btnDeselectAc').addEventListener('click', deselectAircraft);

  document.getElementById('btnUndoDraft').addEventListener('click', () => {
    if (draftRoute.length > 0) {
      draftRoute.pop();
      syncSelectedAircraftPanel(true);
    }
  });

  document.getElementById('btnClearDraft').addEventListener('click', () => {
    draftRoute = [];
    syncSelectedAircraftPanel(true);
  });

  document.querySelectorAll('.cmd-btn[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!selectedAircraftId) return;
      const cmd = btn.dataset.cmd;
      const ac = renderAcMap.get(selectedAircraftId);

      if (cmd === 'TELEPORT') {
        if (draftRoute.length === 0) {
          showToast('Işınlamak için önce harita üzerinden hedef noktaya tıklayın!', true);
          return;
        }
        sendNet({
          type: 'ASSIGN_COMMAND',
          id: selectedAircraftId,
          command: 'TELEPORT',
          route: draftRoute.slice()
        });
        return;
      }

      let routeToSend = draftRoute.slice();
      if (routeToSend.length === 0 && ac && (cmd === 'TAXI' || cmd === 'FLY') && ac.activeRoute && ac.routeIndex < ac.activeRoute.length) {
        routeToSend = ac.activeRoute.slice(ac.routeIndex);
      }
      sendNet({
        type: 'ASSIGN_COMMAND',
        id: selectedAircraftId,
        command: cmd,
        route: routeToSend
      });
    });
  });

  document.getElementById('btnKillAc').addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    const cs = ac ? ac.callsign : '';
    sendNet({ type: 'KILL_AIRCRAFT', id: selectedAircraftId });
    deselectAircraft();
    showToast(`${cs} simülasyondan kaldırıldı (KILL).`);
  });

  // ============================================================================
  // COORDINATE TRANSFORMS & CAMERA PRESETS (INCLUDING 10 NM AREA VIEW!)
  // ============================================================================
  function worldToScreen(wx, wy) {
    return {
      sx: canvas.width * 0.5 + (wx - camera.x) * camera.scale,
      sy: canvas.height * 0.5 + (wy - camera.y) * camera.scale
    };
  }

  function screenToWorld(sx, sy) {
    return {
      wx: camera.x + (sx - canvas.width * 0.5) / camera.scale,
      wy: camera.y + (sy - canvas.height * 0.5) / camera.scale
    };
  }

  function applyCameraPreset(preset) {
    const w = canvas.width || window.innerWidth;
    const h = canvas.height || window.innerHeight - 46;
    if (preset === 'area10') {
      camera.x = 0;
      camera.y = -105;
      camera.scale = Math.max(camera.minScale, Math.min(w / 39500, h / 39500));
    } else if (preset === 'pattern') {
      camera.x = 0;
      camera.y = 20;
      camera.scale = Math.max(camera.minScale, Math.min(w / 7800, h / 2850));
    } else if (preset === 'ground') {
      camera.x = -50;
      camera.y = 145;
      camera.scale = Math.min(w / 4250, h / 1450);
    } else if (preset === 'thr03') {
      camera.x = -1350;
      camera.y = 120;
      camera.scale = Math.min(w / 2200, h / 1150);
    } else if (preset === 'thr21') {
      camera.x = 1250;
      camera.y = -50;
      camera.scale = Math.min(w / 2200, h / 1150);
    }
    document.querySelectorAll('.cam-preset-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === preset);
    });
  }

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const firstInit = canvas.width === 0;
    canvas.width = Math.max(280, Math.floor(rect.width));
    canvas.height = Math.max(220, Math.floor(rect.height));
    if (firstInit) {
      applyCameraPreset('pattern');
    }
  }
  window.addEventListener('resize', resizeCanvas);

  document.querySelectorAll('.cam-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyCameraPreset(btn.dataset.preset));
  });

  document.getElementById('chkShowLabels').addEventListener('change', (e) => (layers.labels = e.target.checked));
  document.getElementById('chkShowGround').addEventListener('change', (e) => (layers.groundNodes = e.target.checked));
  document.getElementById('chkShowAir').addEventListener('change', (e) => (layers.airNodes = e.target.checked));

  // ============================================================================
  // MOUSE + MOBILE TOUCH INTERACTION
  // ============================================================================
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let camStartX = 0;
  let camStartY = 0;
  let leftDownPos = null;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const before = screenToWorld(mx, my);
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    camera.scale = Math.max(camera.minScale, Math.min(camera.maxScale, camera.scale * factor));
    const after = screenToWorld(mx, my);
    camera.x += before.wx - after.wx;
    camera.y += before.wy - after.wy;
  }, { passive: false });

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      isPanning = true;
      panStartX = mx;
      panStartY = my;
      camStartX = camera.x;
      camStartY = camera.y;
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 0) {
      leftDownPos = { mx, my, camX: camera.x, camY: camera.y, dragged: false, shiftKey: e.shiftKey };
    }
  });

  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (isPanning) {
      camera.x = camStartX - (mx - panStartX) / camera.scale;
      camera.y = camStartY - (my - panStartY) / camera.scale;
      return;
    }
    if (leftDownPos) {
      if (Math.hypot(mx - leftDownPos.mx, my - leftDownPos.my) > 7) {
        leftDownPos.dragged = true;
        camera.x = leftDownPos.camX - (mx - leftDownPos.mx) / camera.scale;
        camera.y = leftDownPos.camY - (my - leftDownPos.my) / camera.scale;
        canvas.style.cursor = 'grabbing';
        return;
      }
    }
    updateHoverTarget(mx, my);
  });

  window.addEventListener('mouseup', (e) => {
    if (isPanning) {
      isPanning = false;
      canvas.style.cursor = 'crosshair';
      return;
    }
    if (e.button === 0 && leftDownPos) {
      const { wasDrag, mx, my, shiftKey } = {
        wasDrag: leftDownPos.dragged,
        mx: leftDownPos.mx,
        my: leftDownPos.my,
        shiftKey: leftDownPos.shiftKey
      };
      leftDownPos = null;
      canvas.style.cursor = 'crosshair';
      if (!wasDrag) {
        handleRadarClick(mx, my, false, shiftKey);
      }
    }
  });

  let touchState = null;
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (e.touches.length === 1) {
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      touchState = { mode: 'single', startX: mx, startY: my, camX: camera.x, camY: camera.y, dragged: false };
    } else if (e.touches.length >= 2) {
      const x1 = e.touches[0].clientX - rect.left;
      const y1 = e.touches[0].clientY - rect.top;
      const x2 = e.touches[1].clientX - rect.left;
      const y2 = e.touches[1].clientY - rect.top;
      touchState = {
        mode: 'pinch',
        dist: Math.max(10, Math.hypot(x2 - x1, y2 - y1)),
        scale0: camera.scale,
        midWorld: screenToWorld((x1 + x2) * 0.5, (y1 + y2) * 0.5),
        dragged: true
      };
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (!touchState) return;
    const rect = canvas.getBoundingClientRect();
    if (touchState.mode === 'single' && e.touches.length === 1) {
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      if (Math.hypot(mx - touchState.startX, my - touchState.startY) > 9) {
        touchState.dragged = true;
        camera.x = touchState.camX - (mx - touchState.startX) / camera.scale;
        camera.y = touchState.camY - (my - touchState.startY) / camera.scale;
      }
    } else if (e.touches.length >= 2) {
      const x1 = e.touches[0].clientX - rect.left;
      const y1 = e.touches[0].clientY - rect.top;
      const x2 = e.touches[1].clientX - rect.left;
      const y2 = e.touches[1].clientY - rect.top;
      const newDist = Math.max(10, Math.hypot(x2 - x1, y2 - y1));
      const midX = (x1 + x2) * 0.5;
      const midY = (y1 + y2) * 0.5;
      if (touchState.mode !== 'pinch') {
        touchState = { mode: 'pinch', dist: newDist, scale0: camera.scale, midWorld: screenToWorld(midX, midY), dragged: true };
        return;
      }
      camera.scale = Math.max(camera.minScale, Math.min(camera.maxScale, touchState.scale0 * (newDist / touchState.dist)));
      const afterWorld = screenToWorld(midX, midY);
      camera.x += touchState.midWorld.wx - afterWorld.wx;
      camera.y += touchState.midWorld.wy - afterWorld.wy;
    }
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    if (touchState && touchState.mode === 'single' && !touchState.dragged && e.touches.length === 0) {
      handleRadarClick(touchState.startX, touchState.startY, true, false);
    }
    if (e.touches.length === 0) touchState = null;
  });

  function findHitAircraft(mx, my, isTouch) {
    let bestId = null;
    let bestDist = isTouch ? 28 : 20;
    for (const ac of renderAcMap.values()) {
      const p = worldToScreen(ac.rx, ac.ry);
      const d = Math.hypot(mx - p.sx, my - p.sy);
      if (d < bestDist) {
        bestDist = d;
        bestId = ac.id;
      }
      if (ac._tagBox) {
        const b = ac._tagBox;
        if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
          return ac.id;
        }
      }
    }
    return bestId;
  }

  function findHitWaypoint(mx, my, isTouch) {
    let bestWp = null;
    let bestDist = isTouch ? 24 : 15;
    for (const wp of AIRPORT.WAYPOINTS) {
      if (wp.type === 'ground' && !layers.groundNodes) continue;
      if (wp.type === 'air' && !layers.airNodes) continue;
      const p = worldToScreen(wp.x, wp.y);
      const d = Math.hypot(mx - p.sx, my - p.sy);
      if (d < bestDist) {
        bestDist = d;
        bestWp = wp;
      }
    }
    return bestWp;
  }

  function updateHoverTarget(mx, my) {
    if (mx < 0 || my < 0 || mx > canvas.width || my > canvas.height) return;
    if (placingPuddleMode) {
      canvas.style.cursor = 'copy';
      hoverNodeBadge.textContent = '💧 Su Birikintisi Ekleme Modu: Pist veya taksi yolunda istediğiniz yere tıklayın';
      return;
    }
    hoveredAircraftId = findHitAircraft(mx, my, false);
    hoveredWaypoint = hoveredAircraftId ? null : findHitWaypoint(mx, my, false);

    if (hoveredAircraftId) {
      const ac = renderAcMap.get(hoveredAircraftId);
      canvas.style.cursor = 'pointer';
      hoverNodeBadge.textContent = `${ac.callsign} (${UNIT_LABELS[ac.unitType] || ac.rules}) • ${ac.speedKt} KT`;
    } else if (hoveredWaypoint) {
      canvas.style.cursor = 'pointer';
      const tName = hoveredWaypoint.type === 'air' ? `HAVA (${hoveredWaypoint.altFt} FT)` : 'YER (0 FT)';
      hoverNodeBadge.textContent = `Nokta: ${hoveredWaypoint.label} [${tName}]`;
    } else {
      canvas.style.cursor = 'crosshair';
      hoverNodeBadge.textContent = selectedAircraftId
        ? 'Rota Modu: Noktalara tıklayın | Serbest yer noktası: Shift+Sol Tık | Kapat: Boşluğa tıkla'
        : 'Uçak veya yer aracına tıklayın (10 NM görmek için üstten 10 NM SAHA seçin)';
    }
  }

  function handleRadarClick(mx, my, isTouch, shiftKey) {
    // Mode A: Placing visual Water Puddles anywhere on the airfield!
    if (placingPuddleMode) {
      const w = screenToWorld(mx, my);
      const radius = Number(document.getElementById('selPuddleRadius').value) || 32;
      sendNet({ type: 'ADD_PUDDLE', x: w.wx, y: w.wy, radius });
      showToast('💧 Su birikintisi eklendi.');
      return;
    }

    // Mode B: Picking spawn point on map
    if (pickingSpawnPoint) {
      const wp = findHitWaypoint(mx, my, isTouch);
      if (wp) {
        document.getElementById('spWaypointSelect').value = wp.id;
        pickingSpawnPoint = false;
        spawnPickBanner.classList.add('hidden');
        document.getElementById('spawnDrawer').classList.remove('hidden');
        showToast(`Başlangıç noktası seçildi: ${wp.label}`);
      }
      return;
    }

    const hitWp = findHitWaypoint(mx, my, isTouch);
    const hitAcId = findHitAircraft(mx, my, isTouch);

    // Shift + Click while unit is selected: add ANY exact ground coordinate (great for custom runway incursion spots!)
    if (selectedAircraftId && shiftKey && !hitWp) {
      const w = screenToWorld(mx, my);
      draftRoute.push({
        id: `FREE_${Date.now() % 10000}`,
        label: `YER(${Math.round(w.wx)},${Math.round(w.wy)})`,
        x: Math.round(w.wx),
        y: Math.round(w.wy),
        z: 0,
        type: 'ground'
      });
      syncSelectedAircraftPanel(true);
      return;
    }

    if (selectedAircraftId && hitWp && (!hitAcId || hitAcId === selectedAircraftId)) {
      if (draftRoute[draftRoute.length - 1] !== hitWp.id) {
        draftRoute.push(hitWp.id);
        syncSelectedAircraftPanel(true);
      }
      return;
    }

    if (hitAcId) {
      selectAircraft(hitAcId);
      return;
    }

    deselectAircraft();
  }

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'Escape') {
      if (placingPuddleMode || pickingSpawnPoint) {
        exitSpecialPickModes();
      } else {
        deselectAircraft();
      }
    } else if (e.key === 'Backspace' && selectedAircraftId && draftRoute.length > 0) {
      e.preventDefault();
      draftRoute.pop();
      syncSelectedAircraftPanel(true);
    }
  });

  function exitSpecialPickModes() {
    pickingSpawnPoint = false;
    placingPuddleMode = false;
    spawnPickBanner.classList.add('hidden');
    document.getElementById('btnPlacePuddleMode').classList.remove('active');
  }

  // ============================================================================
  // WEATHER, PUDDLES, ATIS & SPAWN DRAWERS
  // ============================================================================
  const atisDrawer = document.getElementById('atisDrawer');
  const spawnDrawer = document.getElementById('spawnDrawer');

  document.getElementById('btnToggleAtis').addEventListener('click', () => {
    spawnDrawer.classList.add('hidden');
    atisDrawer.classList.toggle('hidden');
  });

  document.getElementById('btnToggleSpawn').addEventListener('click', () => {
    atisDrawer.classList.add('hidden');
    spawnDrawer.classList.toggle('hidden');
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.add('hidden'));
  });

  // Precipitation buttons (NONE / RAIN / SNOW)
  document.querySelectorAll('.wx-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wx = btn.dataset.wx;
      sendNet({ type: 'SET_WEATHER', precip: wx });
      const msg = wx === 'RAIN' ? '🌧 Yağmur başlatıldı.' : wx === 'SNOW' ? '❄ Kar yağışı başlatıldı.' : '☀ Yağış durduruldu.';
      showToast(msg);
    });
  });

  // Water Puddle buttons
  document.getElementById('btnPlacePuddleMode').addEventListener('click', function () {
    placingPuddleMode = !placingPuddleMode;
    pickingSpawnPoint = false;
    this.classList.toggle('active', placingPuddleMode);
    if (placingPuddleMode) {
      atisDrawer.classList.add('hidden');
      pickBannerText.textContent = '💧 Su Birikintisi Ekleme Aktif: Haritada istediğiniz pist/taksi yolu noktalarına tıklayın';
      spawnPickBanner.classList.remove('hidden');
    } else {
      spawnPickBanner.classList.add('hidden');
    }
  });

  document.getElementById('btnUndoPuddle').addEventListener('click', () => {
    sendNet({ type: 'REMOVE_LAST_PUDDLE' });
    showToast('Son eklenen su birikintisi silindi.');
  });

  document.getElementById('btnClearPuddles').addEventListener('click', () => {
    sendNet({ type: 'CLEAR_PUDDLES' });
    showToast('Tüm su birikintileri temizlendi.');
  });

  document.getElementById('btnCancelPick').addEventListener('click', exitSpecialPickModes);

  atisDrawer.addEventListener('focusin', () => (atisInputsFocused = true));
  atisDrawer.addEventListener('focusout', () => setTimeout(() => (atisInputsFocused = false), 200));

  function publishAtisFromInputs() {
    sendNet({
      type: 'UPDATE_ATIS',
      data: {
        windDir: Number(document.getElementById('atisWindDir').value),
        windSpeed: Number(document.getElementById('atisWindSpeed').value),
        infoCode: document.getElementById('atisInfoCode').value,
        temp: Number(document.getElementById('atisTemp').value),
        dewPoint: Number(document.getElementById('atisDew').value),
        qnh: Number(document.getElementById('atisQnh').value),
        visibility: Number(document.getElementById('atisVis').value)
      }
    });
  }

  document.getElementById('btnApplyAtis').addEventListener('click', () => {
    atisInputsFocused = false;
    publishAtisFromInputs();
    showToast('ATIS verileri güncellendi ve Kule POV ekranına yayınlandı.');
  });

  ['atisWindDir', 'atisWindSpeed', 'atisTemp', 'atisDew', 'atisQnh', 'atisVis', 'atisInfoCode'].forEach((id) => {
    document.getElementById(id).addEventListener('change', publishAtisFromInputs);
  });

  const adminWindCanvas = document.getElementById('adminWindCanvas');
  const awCtx = adminWindCanvas.getContext('2d');

  function drawAdminWindRose(dirDeg, speedKt) {
    const w = adminWindCanvas.width;
    const h = adminWindCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = 47;
    awCtx.clearRect(0, 0, w, h);

    awCtx.beginPath();
    awCtx.arc(cx, cy, r, 0, Math.PI * 2);
    awCtx.fillStyle = '#07111a';
    awCtx.fill();
    awCtx.lineWidth = 1.5;
    awCtx.strokeStyle = '#38bdf8';
    awCtx.stroke();

    awCtx.fillStyle = '#94a3b8';
    awCtx.font = 'bold 9px Consolas, monospace';
    awCtx.textAlign = 'center';
    awCtx.textBaseline = 'middle';
    awCtx.fillText('360', cx, cy - r - 8);
    awCtx.fillText('090', cx + r + 10, cy);
    awCtx.fillText('180', cx, cy + r + 9);
    awCtx.fillText('270', cx - r - 10, cy);

    const rad = ((dirDeg - 90) * Math.PI) / 180;
    const ax = cx + Math.cos(rad) * (r - 5);
    const ay = cy + Math.sin(rad) * (r - 5);

    awCtx.beginPath();
    awCtx.moveTo(cx + Math.cos(rad) * 17, cy + Math.sin(rad) * 17);
    awCtx.lineTo(ax, ay);
    awCtx.strokeStyle = '#22c55e';
    awCtx.lineWidth = 2.5;
    awCtx.stroke();

    const headLen = 8;
    awCtx.beginPath();
    awCtx.moveTo(ax, ay);
    awCtx.lineTo(ax - headLen * Math.cos(rad - 0.45), ay - headLen * Math.sin(rad - 0.45));
    awCtx.lineTo(ax - headLen * Math.cos(rad + 0.45), ay - headLen * Math.sin(rad + 0.45));
    awCtx.closePath();
    awCtx.fillStyle = '#22c55e';
    awCtx.fill();

    awCtx.beginPath();
    awCtx.arc(cx, cy, 17, 0, Math.PI * 2);
    awCtx.fillStyle = '#0f2233';
    awCtx.fill();
    awCtx.strokeStyle = '#476b87';
    awCtx.lineWidth = 1;
    awCtx.stroke();

    awCtx.fillStyle = '#f8fafc';
    awCtx.font = 'bold 11px Consolas, monospace';
    awCtx.fillText(`${speedKt}`, cx, cy - 3);
    awCtx.font = '8px Consolas, monospace';
    awCtx.fillStyle = '#7dd3fc';
    awCtx.fillText('KT', cx, cy + 7);
  }

  adminWindCanvas.addEventListener('click', (e) => {
    const rect = adminWindCanvas.getBoundingClientRect();
    const dx = e.clientX - rect.left - adminWindCanvas.width / 2;
    const dy = e.clientY - rect.top - adminWindCanvas.height / 2;
    let deg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
    if (deg === 0) deg = 360;
    document.getElementById('atisWindDir').value = deg;
    drawAdminWindRose(deg, Number(document.getElementById('atisWindSpeed').value));
    publishAtisFromInputs();
  });

  // Populate Spawn Waypoint Select (including 10 NM & 5 NM!)
  const spSelect = document.getElementById('spWaypointSelect');
  (function populateSpawnOptions() {
    const groups = [
      { label: '10 Mil & 5 Mil Yaklaşma Noktaları (Hava)', filter: (w) => w.category === 'outer_nm' },
      { label: 'Son Yaklaşma & 2.5 NM Kapıları (Hava)', filter: (w) => w.category === 'final' || w.category === 'ifr' },
      { label: 'Kuzey Trafik Paterni (Hava)', filter: (w) => w.id.startsWith('NDW_') || w.id.startsWith('NP_') },
      { label: 'Güney Trafik Paterni (Hava)', filter: (w) => w.id.startsWith('SDW_') || w.id.startsWith('SP_') },
      { label: 'Pist Eşikleri & Pist İçi (Yer)', filter: (w) => w.category === 'runway' },
      { label: 'Taksi Yolları (Yer)', filter: (w) => w.category === 'taxi' },
      { label: 'Apron Park Yerleri (Yer)', filter: (w) => w.category === 'stand' }
    ];
    groups.forEach((g) => {
      const og = document.createElement('optgroup');
      og.label = g.label;
      AIRPORT.WAYPOINTS.filter(g.filter).forEach((wp) => {
        const opt = document.createElement('option');
        opt.value = wp.id;
        opt.textContent = `${wp.label} (${wp.type === 'air' ? `${wp.altFt} FT` : 'YER'})`;
        og.appendChild(opt);
      });
      spSelect.appendChild(og);
    });
    spSelect.value = 'S406';
  })();

  let selectedSpawnMode = 'IFR';
  let spawnCounter = 52;
  document.querySelectorAll('.preset-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      selectedSpawnMode = tab.dataset.utype;
      document.querySelectorAll('.preset-tab').forEach((t) => t.classList.toggle('active', t === tab));
      spawnCounter++;

      const isVeh = SIM.isGroundVehicleUnit(selectedSpawnMode);
      document.getElementById('lblInitialAirWrap').classList.toggle('hidden', isVeh);

      if (isVeh) {
        const prefixes = {
          FOLLOW_ME: ['FLW', 'FOLLOW ME'],
          FIRE_TRUCK: ['ITF', 'ARFF İTFAİYE'],
          AMBULANCE: ['AMB', 'MEDİKAL'],
          PUSHBACK: ['PSH', 'YER HİZMET'],
          PERSON: ['PRS', 'SAHA PERSONEL'],
          TRUCK: ['TIR', 'KARGO TIR']
        };
        const [prf, roleDesc] = prefixes[selectedSpawnMode] || ['GND', 'YER ARACI'];
        document.getElementById('spCallsign').value = `${prf}-${spawnCounter % 90}`;
        document.getElementById('spSquawk').value = '0000';
        document.getElementById('spAdepAdes').value = 'MEYDAN İÇİ';
        document.getElementById('spAirway').value = 'GND';
        document.getElementById('spLevel').value = 'GND';
        document.getElementById('spStar').value = roleDesc;
        // Ensure a ground point is selected by default
        const curWp = AIRPORT.WAYPOINT_MAP[spSelect.value];
        if (!curWp || curWp.type === 'air') {
          spSelect.value = 'A_V';
        }
      } else if (selectedSpawnMode === 'VFR') {
        document.getElementById('spCallsign').value = `TC-K${String.fromCharCode(65 + (spawnCounter % 24))}${String.fromCharCode(66 + ((spawnCounter * 3) % 24))}`;
        document.getElementById('spSquawk').value = '7000';
        document.getElementById('spAdepAdes').value = 'LTAC LOCAL';
        document.getElementById('spAirway').value = 'VFR';
        document.getElementById('spLevel').value = '900 FT';
        document.getElementById('spStar').value = 'VFR PATTERN';
      } else {
        document.getElementById('spCallsign').value = `THY${500 + spawnCounter}`;
        document.getElementById('spSquawk').value = `${4200 + (spawnCounter % 75)}`;
        document.getElementById('spAdepAdes').value = 'LTBA / LTAC';
        document.getElementById('spAirway').value = 'UW73';
        document.getElementById('spLevel').value = '2800 FT';
        document.getElementById('spStar').value = 'ESB1A';
      }
    });
  });

  document.getElementById('btnPickSpawnOnMap').addEventListener('click', () => {
    placingPuddleMode = false;
    pickingSpawnPoint = true;
    spawnDrawer.classList.add('hidden');
    pickBannerText.textContent = '🎯 Unsurun doğacağı Kırmızı (Yer) veya Mavi (Hava) noktaya tıklayın';
    spawnPickBanner.classList.remove('hidden');
  });

  document.getElementById('btnCreateTraffic').addEventListener('click', () => {
    const isVeh = SIM.isGroundVehicleUnit(selectedSpawnMode);
    sendNet({
      type: 'SPAWN_AIRCRAFT',
      config: {
        unitType: isVeh ? selectedSpawnMode : 'AIRCRAFT',
        rules: selectedSpawnMode === 'VFR' ? 'VFR' : 'IFR',
        callsign: document.getElementById('spCallsign').value,
        squawk: document.getElementById('spSquawk').value,
        adepAdes: document.getElementById('spAdepAdes').value,
        airway: document.getElementById('spAirway').value,
        assignedLevel: document.getElementById('spLevel').value,
        star: document.getElementById('spStar').value,
        waypointId: spSelect.value,
        initialAirAction: document.getElementById('spInitialAirAction').value
      }
    });
    spawnCounter++;
  });

  document.getElementById('btnPause').addEventListener('click', () => {
    sendNet({ type: 'SIM_CONTROL', simPaused: !serverState.simPaused });
  });
  document.querySelectorAll('.spd-btn[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendNet({ type: 'SIM_CONTROL', simPaused: false, simSpeed: Number(btn.dataset.speed) });
    });
  });
  document.getElementById('btnResetScenario').addEventListener('click', () => {
    deselectAircraft();
    sendNet({ type: 'SIM_CONTROL', action: 'RESET_SCENARIO' });
    showToast('Varsayılan senaryo yüklendi.');
  });
  document.getElementById('btnClearAllTraffic').addEventListener('click', () => {
    deselectAircraft();
    sendNet({ type: 'SIM_CONTROL', action: 'CLEAR_ALL' });
    showToast('Sahadaki tüm unsurlar temizlendi.');
  });

  // ============================================================================
  // GROUND & 10 NM AREA RADAR RENDERER
  // ============================================================================
  function drawPolygonWorld(pts, fillStyle, strokeStyle, lineWidth = 1) {
    if (!pts || pts.length < 3) return;
    ctx.beginPath();
    pts.forEach(([wx, wy], i) => {
      const p = worldToScreen(wx, wy);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function renderRadar(nowMs) {
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#091017';
    ctx.fillRect(0, 0, W, H);

    // 1. Range Rings (1 NM, 2 NM, 5 NM, 10 NM!)
    const datum = worldToScreen(0, -105);
    ctx.save();
    [1, 2, 5, 10].forEach((nm) => {
      const rPx = nm * AIRPORT.NM_TO_M * camera.scale;
      if (rPx < 25) return;
      ctx.beginPath();
      ctx.arc(datum.sx, datum.sy, rPx, 0, Math.PI * 2);
      ctx.strokeStyle = nm >= 5 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(42, 74, 98, 0.24)';
      ctx.lineWidth = nm >= 5 ? 1.3 : 1;
      ctx.stroke();
      ctx.fillStyle = nm >= 5 ? 'rgba(125, 211, 252, 0.55)' : 'rgba(86, 128, 160, 0.42)';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(`${nm} NM`, datum.sx + 6, datum.sy - rPx + 12);
    });
    ctx.restore();

    // 2. Traffic Pattern & 10 NM Approach Axes
    ctx.save();
    AIRPORT.PATTERN_LINES.forEach((pline) => {
      ctx.beginPath();
      pline.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      if (pline.longRange) {
        ctx.setLineDash([8, 10]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1.2;
      } else if (pline.dashed) {
        ctx.setLineDash([7, 7]);
        ctx.strokeStyle = 'rgba(196, 116, 61, 0.52)';
        ctx.lineWidth = 1.4;
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = '#c8783e';
        ctx.lineWidth = 2.1;
      }
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.restore();

    // 3. Aprons & Buildings
    AIRPORT.APRONS.forEach((ap) => {
      drawPolygonWorld(ap.polygon, '#18232d', '#2b3f52', 1.2);
      if (camera.scale > 0.13) {
        const lp = worldToScreen(ap.labelPos[0], ap.labelPos[1]);
        ctx.fillStyle = 'rgba(239, 108, 92, 0.72)';
        ctx.font = `bold ${Math.max(9, Math.min(13, camera.scale * 38))}px Segoe UI, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(ap.name, lp.sx, lp.sy);
      }
    });

    AIRPORT.BUILDINGS.forEach((b) => {
      drawPolygonWorld(b.polygon, b.color, '#29547a', 1.2);
    });

    // 4. Taxiways
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    AIRPORT.TAXIWAYS.forEach((twy) => {
      ctx.beginPath();
      twy.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = '#314556';
      ctx.lineWidth = Math.max(2.0, (twy.width + 5) * camera.scale);
      ctx.stroke();
    });
    AIRPORT.TAXIWAYS.forEach((twy) => {
      ctx.beginPath();
      twy.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = '#1f2b36';
      ctx.lineWidth = Math.max(1.4, twy.width * camera.scale);
      ctx.stroke();
      if (camera.scale > 0.22) {
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
    ctx.restore();

    if (camera.scale > 0.14) {
      ctx.save();
      ctx.font = `bold ${Math.max(9, Math.min(12, camera.scale * 34))}px Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      AIRPORT.TAXIWAYS.forEach((twy) => {
        if (!twy.label) return;
        (twy.labelPositions || []).forEach(([lx, ly]) => {
          const p = worldToScreen(lx, ly);
          ctx.fillStyle = 'rgba(10, 18, 26, 0.82)';
          ctx.fillRect(p.sx - 10, p.sy - 7, 20, 14);
          ctx.fillStyle = '#fde047';
          ctx.fillText(twy.label, p.sx, p.sy);
        });
      });
      ctx.restore();
    }

    // 5. Runways
    AIRPORT.RUNWAYS.forEach((rwy) => {
      const p1 = worldToScreen(rwy.xStart, rwy.y);
      const p2 = worldToScreen(rwy.xEnd, rwy.y);
      const halfH = Math.max(2.5, (rwy.width * 0.5) * camera.scale);
      const rwyLenPx = p2.sx - p1.sx;

      ctx.fillStyle = '#253442';
      ctx.fillRect(p1.sx, p1.sy - halfH - 1.5, rwyLenPx, halfH * 2 + 3);
      ctx.fillStyle = '#2c3b48';
      ctx.fillRect(p1.sx, p1.sy - halfH, rwyLenPx, halfH * 2);
      ctx.strokeStyle = '#647d94';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(p1.sx, p1.sy - halfH, rwyLenPx, halfH * 2);

      if (camera.scale > 0.08) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([10, 8]);
        ctx.moveTo(p1.sx + 14, p1.sy);
        ctx.lineTo(p2.sx - 14, p2.sy);
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#f8fafc';
        ctx.font = `bold ${Math.max(9, Math.min(14, camera.scale * 40))}px Consolas, monospace`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(rwy.thr03.name, p1.sx + 8, p1.sy);
        ctx.textAlign = 'right';
        ctx.fillText(rwy.thr21.name, p2.sx - 8, p2.sy);
      }
    });

    // 6. Visual Water Puddles (Su Birikintileri) on Radar!
    if (serverState.puddles && serverState.puddles.length > 0) {
      ctx.save();
      serverState.puddles.forEach((pdl) => {
        const p = worldToScreen(pdl.x, pdl.y);
        const rPx = Math.max(4, pdl.radius * camera.scale);
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rPx * 1.25, rPx * 0.85, 0.25, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.8)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
      ctx.restore();
    }

    // 7. Control Tower Symbol
    if (camera.scale > 0.06) {
      const tp = worldToScreen(AIRPORT.TOWER.x, AIRPORT.TOWER.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(tp.sx, tp.sy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#e0f2fe';
      ctx.stroke();
      if (camera.scale > 0.12) {
        ctx.fillStyle = '#bae6fd';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('TWR', tp.sx, tp.sy + 18);
      }
      ctx.restore();
    }

    // 8. Selected Unit Route Preview
    if (selectedAircraftId) {
      const selAc = renderAcMap.get(selectedAircraftId);
      if (selAc) {
        drawSelectedAircraftRoute(selAc);
      }
    }

    // 9. Waypoints (Ground Red + Air Pattern & 5/10 NM Blue)
    AIRPORT.WAYPOINTS.forEach((wp) => {
      if (wp.type === 'ground' && !layers.groundNodes) return;
      if (wp.type === 'air' && !layers.airNodes) return;
      if (wp.type === 'ground' && camera.scale < 0.055 && hoveredWaypoint !== wp) return;
      if (wp.category === 'stand' && camera.scale < 0.13 && hoveredWaypoint !== wp) return;

      const p = worldToScreen(wp.x, wp.y);
      if (p.sx < -30 || p.sx > W + 30 || p.sy < -30 || p.sy > H + 30) return;

      const isHovered = hoveredWaypoint && hoveredWaypoint.id === wp.id;
      const inDraftIdx = draftRoute.indexOf(wp.id);

      if (wp.type === 'ground') {
        const r = isHovered ? 6.5 : inDraftIdx >= 0 ? 5.8 : Math.max(2.8, Math.min(4.8, camera.scale * 13));
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#fca5a5' : '#ef4444';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = inDraftIdx >= 0 ? '#fde047' : '#450a0a';
        ctx.stroke();
      } else {
        const isOuterNm = wp.category === 'outer_nm';
        const r = isHovered ? 8 : inDraftIdx >= 0 ? 7 : isOuterNm ? 6.2 : 5.0;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r + 3.5, 0, Math.PI * 2);
        ctx.fillStyle = isOuterNm ? 'rgba(56, 189, 248, 0.25)' : 'rgba(14, 165, 233, 0.18)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#bae6fd' : isOuterNm ? '#38bdf8' : '#0ea5e9';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = inDraftIdx >= 0 ? '#fde047' : '#e0f2fe';
        ctx.stroke();
      }

      const showLbl =
        isHovered ||
        inDraftIdx >= 0 ||
        (layers.labels && (wp.category === 'outer_nm' || (wp.type === 'air' ? camera.scale > 0.08 : camera.scale > 0.36)));

      if (showLbl) {
        ctx.font = wp.category === 'outer_nm' || isHovered ? 'bold 10.5px Consolas, monospace' : '9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = wp.type === 'air' ? '#7dd3fc' : '#fca5a5';
        const txt = wp.category === 'outer_nm' ? `${wp.label} (${wp.altFt}FT)` : wp.label;
        ctx.fillText(txt, p.sx, p.sy - 10);
      }
    });

    // 10. Aircraft & Ground Vehicles / Personnel
    for (const ac of renderAcMap.values()) {
      ac.rx += (ac.x - ac.rx) * 0.28;
      ac.ry += (ac.y - ac.ry) * 0.28;
      let dH = ac.headingRad - ac.rHeading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      ac.rHeading += dH * 0.3;

      drawUnitTarget(ac, nowMs || 0);
    }

    drawCompassLegend(W - 56, H - 56);
    requestAnimationFrame(renderRadar);
  }

  function drawSelectedAircraftRoute(ac) {
    ctx.save();
    const acScreen = worldToScreen(ac.rx, ac.ry);

    if (draftRoute.length > 0) {
      const resolvedDraft = draftRoute.map(resolveRouteItem).filter(Boolean);
      const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
      const isAllGround = isVeh || (resolvedDraft.every((w) => w.type === 'ground') && ac.z < 3);
      const env = SIM.getEnvelope(ac);
      const draftSpline = SIM.buildFilletPath(
        { x: ac.rx, y: ac.ry, z: ac.z, type: ac.z > 3 ? 'air' : 'ground' },
        resolvedDraft,
        isAllGround,
        env
      );

      if (draftSpline && draftSpline.previewPoints.length > 1) {
        ctx.beginPath();
        draftSpline.previewPoints.forEach(([wx, wy], idx) => {
          const p = worldToScreen(wx, wy);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.setLineDash([8, 5]);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      resolvedDraft.forEach((w, idx) => {
        const p = worldToScreen(w.x, w.y);
        ctx.beginPath();
        ctx.arc(p.sx + 9, p.sy - 9, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.fillStyle = '#091017';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), p.sx + 9, p.sy - 9);
      });
    } else if (ac.splinePreview && ac.splinePreview.length > 1) {
      let startIdx = 0;
      let bestD = Infinity;
      ac.splinePreview.forEach(([wx, wy], i) => {
        const d = Math.hypot(wx - ac.rx, wy - ac.ry);
        if (d < bestD) {
          bestD = d;
          startIdx = i;
        }
      });
      ctx.beginPath();
      ctx.moveTo(acScreen.sx, acScreen.sy);
      ac.splinePreview.slice(startIdx + 1).forEach(([wx, wy]) => {
        const p = worldToScreen(wx, wy);
        ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = ac.activeCommand === 'TAXI' ? '#eab308' : '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (ac.activeCommand === 'ORBIT' && ac.orbitCenter) {
      const oc = worldToScreen(ac.orbitCenter.x, ac.orbitCenter.y);
      ctx.beginPath();
      ctx.arc(oc.sx, oc.sy, ac.orbitCenter.radius * camera.scale, 0, Math.PI * 2);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawUnitTarget(ac, nowMs) {
    const p = worldToScreen(ac.rx, ac.ry);
    const isSelected = ac.id === selectedAircraftId;
    const isHovered = ac.id === hoveredAircraftId;
    const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
    const isAir = !isVeh && ac.z > 2.5;

    const unitColors = {
      FOLLOW_ME: '#facc15',
      FIRE_TRUCK: '#ef4444',
      AMBULANCE: '#f8fafc',
      PUSHBACK: '#fb923c',
      PERSON: '#2dd4bf',
      TRUCK: '#a3e635'
    };
    const color = isSelected
      ? '#fde047'
      : isVeh
      ? (unitColors[ac.unitType] || '#facc15')
      : ac.rules === 'VFR'
      ? '#4ade80'
      : '#38bdf8';

    ctx.save();

    // Emergency Smoke / Fire pulsing alert halo on Radar!
    if (ac.fireOn || ac.smokeOn) {
      const pulseR = 14 + Math.sin(nowMs * 0.01) * 4;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = ac.fireOn ? 'rgba(239, 68, 68, 0.28)' : 'rgba(148, 163, 184, 0.25)';
      ctx.fill();
      ctx.strokeStyle = ac.fireOn ? '#f97316' : '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (isSelected || isHovered) {
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, isSelected ? 15 : 12, 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? 'rgba(253, 224, 71, 0.88)' : 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    const vecLen = Math.max(12, Math.min(46, ac.speedKt * 0.22));
    if (ac.speedKt > 0.5) {
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy);
      ctx.lineTo(p.sx + Math.cos(ac.rHeading) * vecLen, p.sy + Math.sin(ac.rHeading) * vecLen);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.translate(p.sx, p.sy);
    ctx.rotate(ac.rHeading);
    ctx.fillStyle = color;

    if (ac.unitType === 'PERSON') {
      // Pedestrian circle + shoulders
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (isVeh) {
      // Ground Vehicle SMR Box + direction nose
      const halfL = ac.unitType === 'TRUCK' ? 8.5 : 6.0;
      const halfW = 3.6;
      ctx.fillRect(-halfL, -halfW, halfL * 2, halfW * 2);
      ctx.strokeStyle = '#091017';
      ctx.lineWidth = 1;
      ctx.strokeRect(-halfL, -halfW, halfL * 2, halfW * 2);
      // Emergency roof strobe dot for Fire/Ambulance/FollowMe
      if (['FIRE_TRUCK', 'AMBULANCE', 'FOLLOW_ME'].includes(ac.unitType) && Math.floor(nowMs / 180) % 2 === 0) {
        ctx.fillStyle = ac.unitType === 'FOLLOW_ME' ? '#f59e0b' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(1.5, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Aircraft Silhouette
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(2, 2.2);
      ctx.lineTo(-2, 8.5);
      ctx.lineTo(-4.5, 8.5);
      ctx.lineTo(-2.5, 2);
      ctx.lineTo(-7.5, 1.6);
      ctx.lineTo(-9.5, 4.5);
      ctx.lineTo(-10.5, 4.5);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-10.5, -4.5);
      ctx.lineTo(-9.5, -4.5);
      ctx.lineTo(-7.5, -1.6);
      ctx.lineTo(-2.5, -2);
      ctx.lineTo(-4.5, -8.5);
      ctx.lineTo(-2, -8.5);
      ctx.lineTo(2, -2.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const tagX = p.sx + 13;
    const tagY = p.sy - 26;
    const fxBadge = ac.fireOn ? ' 🔥' : ac.smokeOn ? ' 💨' : '';
    const typeTag = isVeh ? (UNIT_LABELS[ac.unitType] || 'GND') : ac.rules;
    const vsArrow = ac.verticalRateFpm > 80 ? '↑' : ac.verticalRateFpm < -80 ? '↓' : ' ';
    const altText = isAir ? `${ac.altFt}FT${vsArrow}` : 'GND ';
    const line1 = `${ac.callsign} [${typeTag}]${fxBadge}`;
    const line2 = `${altText} ${String(ac.speedKt).padStart(2, '0')}KT`;

    ctx.save();
    ctx.font = 'bold 10px Consolas, monospace';
    const boxW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 10;
    const boxH = 27;

    ctx.beginPath();
    ctx.moveTo(p.sx + 5, p.sy - 5);
    ctx.lineTo(tagX, tagY + boxH * 0.5);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = ac.fireOn
      ? 'rgba(69, 15, 15, 0.92)'
      : isSelected
      ? 'rgba(28, 38, 22, 0.92)'
      : 'rgba(9, 17, 26, 0.86)';
    ctx.fillRect(tagX, tagY, boxW, boxH);
    ctx.strokeStyle = ac.fireOn ? '#f97316' : isSelected ? '#fde047' : 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = isSelected || ac.fireOn ? 1.5 : 1;
    ctx.strokeRect(tagX, tagY, boxW, boxH);

    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(line1, tagX + 5, tagY + 3);
    ctx.font = '9.5px Consolas, monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(line2, tagX + 5, tagY + 14);
    ctx.restore();

    ac._tagBox = { x: tagX, y: tagY, w: boxW, h: boxH };
  }

  function drawCompassLegend(cx, cy) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 18, 27, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#29435c';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const northVec = AIRPORT.magHeadingToVector(360);
    const nx = cx + northVec.dx * 22;
    const ny = cy + northVec.dy * 22;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 8.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N(360°)', cx + northVec.dx * 28, cy + northVec.dy * 28 - 2);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '8px Consolas, monospace';
    ctx.fillText('03→', cx + 14, cy + 4);
    ctx.fillText('←21', cx - 14, cy + 13);
    ctx.restore();
  }

  resizeCanvas();
  drawAdminWindRose(30, 12);
  requestAnimationFrame(renderRadar);
})();
