'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { Store } = require('./store');
const { draw } = require('./draw');
const { HttpError, parseProfile, parseTitle, sameName } = require('./validate');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 30;
const BODY_LIMIT = 10 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/* ------------------------------------------------------------------ utils */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) tooBig = true;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) return reject(new HttpError(413, 'La solicitud es demasiado grande.'));
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Los datos enviados no son válidos.'));
      }
    });
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function newId() {
  return crypto.randomBytes(8).toString('hex');
}

function newToken() {
  return crypto.randomBytes(24).toString('hex');
}

// Límite simple para evitar abuso: máx. 40 acciones de escritura por minuto por IP.
function makeRateLimiter(limit = 40, windowMs = 60_000) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now > entry.reset) {
      hits.set(ip, { count: 1, reset: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}

/* ------------------------------------------------------------------- auth */

function authenticate(room, req) {
  const token = req.headers['x-token'];
  const me = token && room.participants.find((p) => safeEqual(p.token, token));
  if (!me) throw new HttpError(401, 'Tu sesión no es válida en esta sala.');
  return me;
}

function requireWaiting(room) {
  if (room.status !== 'waiting') {
    throw new HttpError(409, 'El sorteo ya comenzó, ya no se puede cambiar nada.');
  }
}

function assertNameFree(room, name, exceptId) {
  const taken = room.participants.some((p) => p.id !== exceptId && sameName(p.name, name));
  if (taken) {
    throw new HttpError(409, 'Ya hay alguien con ese nombre en la sala. Agrega una inicial o apellido.');
  }
}

/* ---------------------------------------------------------------- handlers */

function handlers(store) {
  return {
    createRoom(body) {
      const profile = parseProfile(body);
      const room = store.create({
        title: parseTitle(body),
        status: 'waiting',
        createdAt: Date.now(),
        startedAt: null,
        participants: [],
        assignments: {},
      });
      const me = { id: newId(), token: newToken(), isAdmin: true, joinedAt: Date.now(), ...profile };
      room.participants.push(me);
      store.save();
      return [201, { code: room.code, token: me.token }];
    },

    // Datos públicos mínimos: sirven para validar el código antes de unirse.
    info(room) {
      return [200, { title: room.title, status: room.status, count: room.participants.length }];
    },

    join(room, body) {
      requireWaiting(room);
      if (room.participants.length >= MAX_PLAYERS) {
        throw new HttpError(409, `La sala está llena (máximo ${MAX_PLAYERS} personas).`);
      }
      const profile = parseProfile(body);
      assertNameFree(room, profile.name);
      const me = { id: newId(), token: newToken(), isAdmin: false, joinedAt: Date.now(), ...profile };
      room.participants.push(me);
      store.save();
      return [201, { code: room.code, token: me.token }];
    },

    // Lo ÚNICO que ve cada persona: sus datos, cuántos hay y (al final) a quién le toca.
    // Nunca se envían nombres ni regalos de otros participantes antes del sorteo.
    status(room, req) {
      const me = authenticate(room, req);
      const out = {
        code: room.code,
        title: room.title,
        status: room.status,
        count: room.participants.length,
        minPlayers: MIN_PLAYERS,
        maxPlayers: MAX_PLAYERS,
        me: { name: me.name, wishes: me.wishes, isAdmin: me.isAdmin },
      };
      if (room.status === 'started') {
        const target = room.participants.find((p) => p.id === room.assignments[me.id]);
        out.assignment = target ? { name: target.name, wishes: target.wishes } : null;
      }
      return [200, out];
    },

    updateMe(room, req, body) {
      const me = authenticate(room, req);
      requireWaiting(room);
      const profile = parseProfile(body);
      assertNameFree(room, profile.name, me.id);
      me.name = profile.name;
      me.wishes = profile.wishes;
      store.save();
      return [200, { ok: true }];
    },

    leave(room, req) {
      const me = authenticate(room, req);
      requireWaiting(room);
      if (me.isAdmin) {
        throw new HttpError(400, 'Quien creó la sala no puede salirse.');
      }
      room.participants = room.participants.filter((p) => p.id !== me.id);
      store.save();
      return [200, { ok: true }];
    },

    start(room, req) {
      const me = authenticate(room, req);
      if (!me.isAdmin) throw new HttpError(403, 'Solo quien creó la sala puede comenzar el sorteo.');
      requireWaiting(room);
      if (room.participants.length < MIN_PLAYERS) {
        throw new HttpError(400, `Se necesitan al menos ${MIN_PLAYERS} personas para sortear.`);
      }
      room.assignments = draw(room.participants.map((p) => p.id));
      room.status = 'started';
      room.startedAt = Date.now();
      store.save();
      return [200, { ok: true }];
    },
  };
}

/* ------------------------------------------------------------------ router */

async function handleApi(req, res, url, h, store) {
  const match = url.pathname.match(/^\/api\/rooms(?:\/([A-Za-z0-9]+))?(?:\/([a-z]+))?\/?$/);
  if (!match) throw new HttpError(404, 'No encontrado.');
  const [, code, action] = match;
  const method = req.method;

  if (!code) {
    if (method === 'POST' && !action) return h.createRoom(await readJson(req));
    throw new HttpError(405, 'Método no permitido.');
  }

  const room = store.get(code);
  if (!room) throw new HttpError(404, 'No encontramos esa sala. Revisa el código.');

  if (method === 'GET' && action === 'info') return h.info(room);
  if (method === 'GET' && action === 'status') return h.status(room, req);
  if (method === 'POST' && action === 'join') return h.join(room, await readJson(req));
  if (method === 'POST' && action === 'start') return h.start(room, req);
  if (method === 'PUT' && action === 'me') return h.updateMe(room, req, await readJson(req));
  if (method === 'DELETE' && action === 'me') return h.leave(room, req);

  throw new HttpError(404, 'No encontrado.');
}

function serveStatic(res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  } catch {
    return sendJson(res, 400, { error: 'Dirección no válida.' });
  }
  if (decoded.includes('\0')) return sendJson(res, 400, { error: 'Dirección no válida.' });

  const filePath = path.join(PUBLIC_DIR, path.normalize(decoded));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendJson(res, 403, { error: 'Acceso denegado.' });
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendJson(res, 404, { error: 'No encontrado.' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* --------------------------------------------------------------------- app */

function createApp({ dataFile }) {
  const store = new Store(dataFile);
  const h = handlers(store);
  const allow = makeRateLimiter();

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');

    try {
      const url = new URL(req.url, 'http://localhost');

      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && !allow(req.socket.remoteAddress)) {
          throw new HttpError(429, 'Demasiados intentos seguidos. Espera un minuto.');
        }
        const [status, payload] = await handleApi(req, res, url, h, store);
        return sendJson(res, status, payload);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new HttpError(405, 'Método no permitido.');
      }
      return serveStatic(res, url.pathname);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      return sendJson(res, 500, { error: 'Ocurrió un error inesperado.' });
    }
  });

  return { server, store };
}

module.exports = { createApp };
