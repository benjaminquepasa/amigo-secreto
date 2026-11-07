'use strict';

const NAME_MAX = 30;
const WISH_MAX = 80;
const TITLE_MAX = 40;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Limpia espacios raros y caracteres de control, y recorta el largo.
function clean(value, max) {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, max).join('');
}

// Compara nombres sin importar mayúsculas ni tildes ("Ána" == "ana").
function fold(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function sameName(a, b) {
  return fold(a) === fold(b);
}

function parseProfile(body) {
  const name = clean(body && body.name, NAME_MAX);
  if (!name) throw new HttpError(400, 'Escribe tu nombre.');

  const raw = Array.isArray(body && body.wishes) ? body.wishes : [];
  const wishes = raw.map((w) => clean(w, WISH_MAX)).filter(Boolean);
  if (wishes.length < 3) {
    throw new HttpError(400, 'Escribe las 3 cosas que te gustaría recibir.');
  }

  return { name, wishes: wishes.slice(0, 3) };
}

function parseTitle(body) {
  return clean(body && body.title, TITLE_MAX) || 'Amigo Secreto';
}

module.exports = { HttpError, parseProfile, parseTitle, sameName, clean };
