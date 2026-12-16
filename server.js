/**
 * Contro v12.1 — Sıfır Bağımlılıklı Yerel Ağ (LAN / Aynı Wi-Fi) Sunucusu
 * Kurulum (npm install) GEREKTİRMEZ! Sadece: node server.js
 * Aynı Wi-Fi veya mobil hotspot üzerindeki tüm telefon, tablet ve bilgisayarlar
 * ekranda yazan http://192.168.x.x:3000 adresinden 1ms gecikmeyle bağlanabilir.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DIR = __dirname;

// Extract AIRPORT_DATA & SIM_ENGINE directly from radar.html so server.js has zero duplication
const radarHtml = fs.readFileSync(path.join(DIR, 'radar.html'), 'utf8');
const scripts = [...radarHtml.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const vm = require('vm');
const sandbox = { console, Math, Date, Number, String, Array, Object, Set, Map, JSON, parseInt, parseFloat, isNaN, Infinity, NaN, URLSearchParams };
sandbox.self = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(scripts[0], sandbox); // AIRPORT_DATA
vm.runInContext(scripts[1], sandbox); // SIM_ENGINE

const world = sandbox.SIM_ENGINE.createSimulationWorld();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

// Minimal RFC 6455 WebSocket Frame Encoder / Decoder
function wsEncodeText(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, payload]);
}

const clients = new Map(); // socket -> { role, buf }

function getCounts() {
  let tower = 0, radar = 0, strips = 0;
  for (const info of clients.values()) {
    if (info.role === 'tower') tower++;
    else if (info.role === 'radar') radar++;
    else if (info.role === 'strips') strips++;
  }
  return { total: clients.size, tower, radar, strips };
}

function broadcastSnapshot() {
  if (clients.size === 0) return;
  const frame = wsEncodeText(JSON.stringify(world.serializeSnapshot(getCounts())));
  for (const sock of clients.keys()) {
    if (!sock.destroyed && sock.writable) {
      try { sock.write(frame); } catch (_e) {}
    }
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, mode: 'lan', clients: getCounts() }));
    return;
  }
  const safeName = urlPath === '/' ? 'index.html' : path.basename(urlPath);
  const fullPath = path.join(DIR, safeName);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  const st = { role: 'unknown', buf: Buffer.alloc(0) };
  clients.set(socket, st);
  try { socket.write(wsEncodeText(JSON.stringify(world.serializeSnapshot(getCounts())))); } catch (_e) {}

  socket.on('data', (chunk) => {
    st.buf = Buffer.concat([st.buf, chunk]);
    while (st.buf.length >= 2) {
      const b0 = st.buf[0];
      const b1 = st.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (st.buf.length < 4) return;
        len = st.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (st.buf.length < 10) return;
        len = st.buf.readUInt32BE(6);
        off = 10;
      }
      const need = off + (masked ? 4 : 0) + len;
      if (st.buf.length < need) return;

      let payload = st.buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const mask = st.buf.subarray(off, off + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }
      st.buf = st.buf.subarray(need);

      if (opcode === 0x08) { socket.end(); return; }
      if (opcode === 0x09) { // Ping -> Pong
        try { socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); } catch (_e) {}
        continue;
      }
      if (opcode === 0x01) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg && msg.type === 'REGISTER_ROLE') {
            st.role = msg.role || 'unknown';
            broadcastSnapshot();
          } else if (msg) {
            const res = world.applyAction(msg);
            if (res && res.reply && !socket.destroyed) {
              try { socket.write(wsEncodeText(JSON.stringify(res.reply))); } catch (_e) {}
            }
            broadcastSnapshot();
          }
        } catch (_e) {}
      }
    }
  });

  const cleanup = () => { clients.delete(socket); broadcastSnapshot(); };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  world.tick(dt);
  broadcastSnapshot();
}, 40);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n==============================================================');
  console.log('  CONTRO v12.1 — YEREL AG (AYNI WI-FI) SUNUCUSU BASLATILDI!');
  console.log('==============================================================');
  console.log(`  Bu Bilgisayardan : http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name]) {
      if (ni.family === 'IPv4' && !ni.internal) {
        console.log(`  Diger Cihazlardan: http://${ni.address}:${PORT}   (${name})`);
      }
    }
  }
  console.log('==============================================================');
  console.log('  Ayni Wi-Fi agindaki telefon/tablet/PC tarayicisina yukaridaki');
  console.log('  adresi yazip direkt Kule POV / Radar / Strip acabilirsiniz!');
  console.log('==============================================================\n');
});
