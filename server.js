/**
 * ATC Tower & Ground Radar Simulator - Local Desktop & LAN Server
 * Powered by shared/simEngine.js (Zero external dependencies)
 * Note: The project also runs 100% serverlessly on GitHub Pages & Mobile Browsers via js/netAdapter.js!
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const SIM = require('./shared/simEngine.js');

const PORT = Number(process.env.PORT) || 3400;
const ROOT_DIR = __dirname;

const world = SIM.createSimulationWorld();
const wsClients = new Set();

function getConnectedCounts() {
  return {
    total: wsClients.size,
    tower: Array.from(wsClients).filter((c) => c.role === 'tower').length,
    radar: Array.from(wsClients).filter((c) => c.role === 'radar').length
  };
}

function encodeWsFrame(jsonObj) {
  const str = typeof jsonObj === 'string' ? jsonObj : JSON.stringify(jsonObj);
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function broadcastSnapshot() {
  if (wsClients.size === 0) return;
  const frame = encodeWsFrame(world.serializeSnapshot(getConnectedCounts()));
  for (const client of wsClients) {
    if (!client.socket.destroyed && client.socket.writable) {
      client.socket.write(frame);
    }
  }
}

function sendTo(client, msgObj) {
  if (!client.socket.destroyed && client.socket.writable) {
    client.socket.write(encodeWsFrame(msgObj));
  }
}

function handleClientMessage(client, rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch (_e) {
    return;
  }
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'REGISTER_ROLE') {
    client.role = msg.role || 'unknown';
    broadcastSnapshot();
    return;
  }

  const res = world.applyAction(msg);
  if (res && res.reply) {
    sendTo(client, res.reply);
  }
  broadcastSnapshot();
}

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ interface: name, address: net.address });
      }
    }
  }
  return ips;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(parsedUrl.pathname);

  if (pathname === '/api/info') {
    const lanIps = getLanAddresses();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        port: PORT,
        lanIps,
        zTime: SIM.computeZTime(),
        endpoints: {
          hub: `http://localhost:${PORT}/`,
          tower: `http://localhost:${PORT}/tower.html`,
          radar: `http://localhost:${PORT}/radar.html`,
          dual: `http://localhost:${PORT}/dual.html`
        }
      })
    );
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  else if (pathname === '/tower') pathname = '/tower.html';
  else if (pathname === '/radar') pathname = '/radar.html';
  else if (pathname === '/dual') pathname = '/dual.html';

  const filePath = path.join(ROOT_DIR, pathname);
  if (!filePath.startsWith(ROOT_DIR) || path.basename(filePath) === 'server.js') {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 - Dosya bulunamadi');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const acceptKey = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', 'binary')
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n'
    ].join('\r\n')
  );

  socket.setNoDelay(true);
  const client = { socket, role: 'unknown', buffer: Buffer.alloc(0) };
  wsClients.add(client);

  sendTo(client, world.serializeSnapshot(getConnectedCounts()));

  socket.on('data', (chunk) => {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    while (client.buffer.length >= 2) {
      const firstByte = client.buffer[0];
      const secondByte = client.buffer[1];
      const opcode = firstByte & 0x0f;
      const isMasked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (client.buffer.length < 4) return;
        payloadLen = client.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (client.buffer.length < 10) return;
        payloadLen = Number(client.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = isMasked ? 4 : 0;
      if (client.buffer.length < offset + maskLen + payloadLen) return;

      const mask = isMasked ? client.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const data = Buffer.from(client.buffer.subarray(offset, offset + payloadLen));
      client.buffer = client.buffer.subarray(offset + payloadLen);

      if (opcode === 0x8) {
        socket.end();
        wsClients.delete(client);
        return;
      }
      if (opcode === 0x9) {
        const pong = Buffer.alloc(2 + data.length);
        pong[0] = 0x8a;
        pong[1] = data.length;
        data.copy(pong, 2);
        socket.write(pong);
        continue;
      }
      if (opcode === 0x1) {
        if (isMasked && mask) {
          for (let i = 0; i < data.length; i++) {
            data[i] ^= mask[i & 3];
          }
        }
        handleClientMessage(client, data.toString('utf8'));
      }
    }
  });

  const cleanup = () => {
    if (wsClients.delete(client)) {
      broadcastSnapshot();
    }
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

if (require.main === module) {
  let lastTickMs = Date.now();
  setInterval(() => {
    const now = Date.now();
    const realDt = Math.min(0.1, (now - lastTickMs) / 1000);
    lastTickMs = now;
    world.tick(realDt);
    broadcastSnapshot();
  }, 40);

  server.listen(PORT, '0.0.0.0', () => {
    const lanIps = getLanAddresses();
    console.log('==============================================================');
    console.log('  ATC KULE & GROUND RADAR SIMULATORU AKTIF');
    console.log('==============================================================');
    console.log(`  Ana Baslatici (Bu PC) : http://localhost:${PORT}`);
    console.log(`  3D Kule POV           : http://localhost:${PORT}/tower.html`);
    console.log(`  Yonetici Ground Radar : http://localhost:${PORT}/radar.html`);
    if (lanIps.length > 0) {
      console.log('--------------------------------------------------------------');
      console.log('  Ayni Wi-Fi Agindaki Cihazlar Icin:');
      lanIps.forEach((ip) => {
        console.log(`  -> Radar : http://${ip.address}:${PORT}/radar.html`);
        console.log(`  -> Kule  : http://${ip.address}:${PORT}/tower.html`);
      });
    }
    console.log('==============================================================');
  });
}

module.exports = { world, SIM };
