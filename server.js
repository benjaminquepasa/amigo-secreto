'use strict';

const os = require('node:os');
const path = require('node:path');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'rooms.json');

const { server } = createApp({ dataFile: DATA_FILE });

server.listen(PORT, HOST, () => {
  console.log('\n🎁  Amigo Secreto listo\n');
  console.log(`   En este computador:  http://localhost:${PORT}`);

  // Direcciones para que el resto de la familia entre desde el celular (misma WiFi)
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`   Desde tu red WiFi:   http://${net.address}:${PORT}`);
      }
    }
  }
  console.log('\n   (Ctrl + C para detener)\n');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  });
}
