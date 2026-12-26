import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('Versionsnummer überall gleich', () => {
  const v = read('app.js').match(/VERSION = '([\d.]+)'/)[1];
  assert.equal(read('service-worker.js').match(/laufbandcoach-([\d.]+)'/)[1], v);
  assert.equal(read('README.md').match(/\*\*([\d.]+)\*\*/)[1], v);
});
