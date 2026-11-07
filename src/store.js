'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Sin 0/O, 1/I/L para que el código sea fácil de dictar por teléfono.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 45; // las salas se borran a los 45 días

/**
 * Guarda todas las salas en un archivo JSON (data/rooms.json).
 * Para una familia es más que suficiente y no necesita base de datos.
 */
class Store {
  constructor(file) {
    this.file = file;
    this.rooms = {};
    this.load();
  }

  load() {
    try {
      this.rooms = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch {
      this.rooms = {};
    }
    const now = Date.now();
    for (const [code, room] of Object.entries(this.rooms)) {
      if (now - room.createdAt > MAX_AGE_MS) delete this.rooms[code];
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.rooms));
    fs.renameSync(tmp, this.file); // escritura atómica
  }

  newCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += ALPHABET[crypto.randomInt(ALPHABET.length)];
      }
      if (!this.rooms[code]) return code;
    }
    throw new Error('No se pudo generar un código de sala');
  }

  get(code) {
    return this.rooms[String(code || '').toUpperCase()] || null;
  }

  create(room) {
    room.code = this.newCode();
    this.rooms[room.code] = room;
    this.save();
    return room;
  }
}

module.exports = { Store };
