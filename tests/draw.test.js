'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { draw } = require('../src/draw');

test('el sorteo es válido para 3 a 25 personas (100 repeticiones cada uno)', () => {
  for (let n = 3; n <= 25; n++) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);

    for (let run = 0; run < 100; run++) {
      const result = draw(ids);

      // todos regalan y todos reciben exactamente una vez
      assert.deepEqual(Object.keys(result).sort(), [...ids].sort());
      assert.deepEqual(Object.values(result).sort(), [...ids].sort());

      for (const giver of ids) {
        // nadie se saca a sí mismo
        assert.notEqual(result[giver], giver);
        // nunca dos personas que se regalan entre sí
        assert.notEqual(result[result[giver]], giver);
      }
    }
  }
});

test('con menos de 3 personas no se puede sortear', () => {
  assert.throws(() => draw(['a', 'b']));
  assert.throws(() => draw([]));
});
