// Os arquivos do navegador precisam pelo menos abrir sem erro de sintaxe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const arq of ['pwa.js', 'feira-logica.js', 'feira-ia.js', 'feira-tela.js', 'testes/pwa-falso.js']) {
  test('sintaxe ok: ' + arq, () => {
    const codigo = fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');
    assert.doesNotThrow(() => new vm.Script(codigo, { filename: arq }));
  });
}
