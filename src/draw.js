'use strict';

const crypto = require('node:crypto');

// Fisher-Yates con aleatoriedad criptográfica.
function shuffle(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Sorteo en "círculo": se mezcla la lista y cada persona le regala a la siguiente
 * (la última le regala a la primera).
 *
 * Así se garantiza que:
 *  - nadie se saca a sí mismo,
 *  - todos regalan a exactamente una persona y todos reciben de exactamente una,
 *  - (con 3+ personas) nunca hay dos que se regalen entre ellos.
 *
 * Devuelve { idDelQueRegala: idDelQueRecibe }.
 */
function draw(ids) {
  if (ids.length < 3) {
    throw new Error('Se necesitan al menos 3 participantes');
  }
  const order = shuffle(ids);
  const result = {};
  order.forEach((id, i) => {
    result[id] = order[(i + 1) % order.length];
  });
  return result;
}

module.exports = { draw, shuffle };
