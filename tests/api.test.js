'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../src/app');
const { Store } = require('../src/store');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amigo-'));
  const dataFile = path.join(dir, 'rooms.json');
  const { server } = createApp({ dataFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { body, token } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, text };
  }

  async function close() {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  return { call, close, dataFile, base };
}

const wishesOf = (name) => [`${name} regalo 1`, `${name} regalo 2`, `${name} regalo 3`];

test('flujo completo: crear, unirse, sortear y que cada uno vea solo lo suyo', async () => {
  const { call, close } = await boot();
  try {
    const names = ['Ana', 'Beto', 'Carla', 'Dani', 'Eli'];

    const created = await call('POST', '/api/rooms', {
      body: { title: 'Navidad', name: 'Ana', wishes: wishesOf('Ana') },
    });
    assert.equal(created.status, 201);
    const code = created.data.code;
    const tokens = { Ana: created.data.token };

    // Con 2 personas el admin no puede comenzar
    const second = await call('POST', `/api/rooms/${code}/join`, {
      body: { name: 'Beto', wishes: wishesOf('Beto') },
    });
    assert.equal(second.status, 201);
    tokens.Beto = second.data.token;
    const tooEarly = await call('POST', `/api/rooms/${code}/start`, { token: tokens.Ana });
    assert.equal(tooEarly.status, 400);

    for (const name of names.slice(2)) {
      const joined = await call('POST', `/api/rooms/${code}/join`, {
        body: { name, wishes: wishesOf(name) },
      });
      assert.equal(joined.status, 201);
      tokens[name] = joined.data.token;
    }

    // El admin ve solo la cantidad, jamás los nombres ni regalos de los demás
    const adminView = await call('GET', `/api/rooms/${code}/status`, { token: tokens.Ana });
    assert.equal(adminView.status, 200);
    assert.equal(adminView.data.count, 5);
    assert.equal(adminView.data.me.isAdmin, true);
    for (const other of names.slice(1)) {
      assert.ok(!adminView.text.includes(other), `el admin no debería ver a ${other} antes del sorteo`);
    }

    // Un participante normal no puede comenzar
    const notAdmin = await call('POST', `/api/rooms/${code}/start`, { token: tokens.Beto });
    assert.equal(notAdmin.status, 403);

    // Todavía no hay asignación
    assert.equal(adminView.data.assignment, undefined);

    // El admin comienza
    const started = await call('POST', `/api/rooms/${code}/start`, { token: tokens.Ana });
    assert.equal(started.status, 200);

    const targets = [];
    for (const name of names) {
      const view = await call('GET', `/api/rooms/${code}/status`, { token: tokens[name] });
      assert.equal(view.data.status, 'started');
      const target = view.data.assignment;
      assert.ok(target, `${name} debería tener amigo secreto`);
      assert.notEqual(target.name, name, `${name} no puede sacarse a sí mismo`);
      assert.deepEqual(target.wishes, wishesOf(target.name));
      targets.push(target.name);

      // Cada uno ve únicamente su nombre y el de su amigo secreto (ni siquiera el admin ve más)
      for (const other of names) {
        if (other !== name && other !== target.name) {
          assert.ok(!view.text.includes(other), `${name} no debería ver a ${other}`);
        }
      }
    }
    assert.deepEqual([...targets].sort(), [...names].sort(), 'todos reciben exactamente un regalo');

    // Ya empezó: nadie puede entrar, editar ni salirse
    const late = await call('POST', `/api/rooms/${code}/join`, {
      body: { name: 'Tarde', wishes: wishesOf('Tarde') },
    });
    assert.equal(late.status, 409);
    const edit = await call('PUT', `/api/rooms/${code}/me`, {
      token: tokens.Beto,
      body: { name: 'Beto', wishes: wishesOf('Beto') },
    });
    assert.equal(edit.status, 409);
    const again = await call('POST', `/api/rooms/${code}/start`, { token: tokens.Ana });
    assert.equal(again.status, 409);
  } finally {
    await close();
  }
});

test('validaciones: nombres repetidos, regalos incompletos, tokens y salas inexistentes', async () => {
  const { call, close } = await boot();
  try {
    const bad = await call('POST', '/api/rooms', { body: { name: 'Ana', wishes: ['solo uno', '', ''] } });
    assert.equal(bad.status, 400);

    const noName = await call('POST', '/api/rooms', { body: { name: '  ', wishes: wishesOf('x') } });
    assert.equal(noName.status, 400);

    const created = await call('POST', '/api/rooms', { body: { name: 'Ana', wishes: wishesOf('Ana') } });
    const code = created.data.code;
    assert.match(code, /^[A-Z0-9]{5}$/);

    // Mismo nombre aunque cambien mayúsculas o tildes
    for (const dup of ['ana', 'Ána', 'ANA ']) {
      const res = await call('POST', `/api/rooms/${code}/join`, { body: { name: dup, wishes: wishesOf('x') } });
      assert.equal(res.status, 409, `"${dup}" debería contar como repetido`);
    }

    // Código en minúsculas también funciona
    const lower = await call('GET', `/api/rooms/${code.toLowerCase()}/info`);
    assert.equal(lower.status, 200);
    assert.equal(lower.data.count, 1);

    assert.equal((await call('GET', `/api/rooms/${code}/status`, { token: 'falso' })).status, 401);
    assert.equal((await call('GET', `/api/rooms/${code}/status`)).status, 401);
    assert.equal((await call('GET', '/api/rooms/ZZZZZ/status')).status, 404);

    // El admin no puede salirse; un participante sí
    const beto = await call('POST', `/api/rooms/${code}/join`, { body: { name: 'Beto', wishes: wishesOf('Beto') } });
    assert.equal((await call('DELETE', `/api/rooms/${code}/me`, { token: created.data.token })).status, 400);
    assert.equal((await call('DELETE', `/api/rooms/${code}/me`, { token: beto.data.token })).status, 200);
    assert.equal((await call('GET', `/api/rooms/${code}/info`)).data.count, 1);

    // Editar datos antes del sorteo
    const edit = await call('PUT', `/api/rooms/${code}/me`, {
      token: created.data.token,
      body: { name: 'Ana María', wishes: ['a', 'b', 'c'] },
    });
    assert.equal(edit.status, 200);
    const me = await call('GET', `/api/rooms/${code}/status`, { token: created.data.token });
    assert.equal(me.data.me.name, 'Ana María');
    assert.deepEqual(me.data.me.wishes, ['a', 'b', 'c']);
  } finally {
    await close();
  }
});

test('los datos se guardan en disco y sobreviven a un reinicio', async () => {
  const { call, close, dataFile } = await boot();
  try {
    const created = await call('POST', '/api/rooms', { body: { name: 'Ana', wishes: wishesOf('Ana') } });
    const reloaded = new Store(dataFile).get(created.data.code);
    assert.ok(reloaded);
    assert.equal(reloaded.participants[0].name, 'Ana');
  } finally {
    await close();
  }
});

test('archivos estáticos y protección contra rutas peligrosas', async () => {
  const { call, close, base } = await boot();
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Amigo Secreto/);

    assert.equal((await fetch(`${base}/css/styles.css`)).status, 200);
    assert.equal((await fetch(`${base}/js/app.js`)).status, 200);
    assert.equal((await fetch(`${base}/no-existe.txt`)).status, 404);

    // Intento de salirse de la carpeta public (path traversal)
    const net = require('node:net');
    const raw = await new Promise((resolve) => {
      const socket = net.connect(new URL(base).port, '127.0.0.1', () => {
        socket.write('GET /../server.js HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      });
      let out = '';
      socket.on('data', (d) => (out += d));
      socket.on('close', () => resolve(out));
    });
    assert.ok(!raw.includes("require('node:os')"), 'no debe filtrar server.js');
    assert.match(raw, /^HTTP\/1\.1 (403|404)/);
    void call;
  } finally {
    await close();
  }
});
