const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');

const ESTROGONOFE = { id: 'e', nome: 'Estrogonofe', ing: [
  { id: 'frango', n: 'Filé de frango', q: 180, base: 'g' }, { id: 'creme-de-leite', n: 'Creme de leite', q: 0.34, base: 'un' },
  { id: 'cebola', n: 'Cebola', q: 25, base: 'g' }, { id: 'arroz', n: 'Arroz', q: 70, base: 'g' }, { id: 'sal', n: 'Sal', q: 2, base: 'g' }] };

test('marmita: carne pronta, arroz cozido e o resto vira molho', () => {
  const m = L.porMarmita(ESTROGONOFE);
  assert.deepEqual(m.partes.map((p) => [p.n, p.g]), [['Filé de frango (pronto)', 135], ['Arroz cozido', 175]]);
  assert.equal(m.partes[1].medida, '≈ 4 colheres de servir');
  assert.deepEqual(m.molho, ['Creme de leite', 'Cebola', 'Sal']);
});

test('marmita: ovo conta em unidade, feijão em concha, legume cozido', () => {
  const m = L.porMarmita({ ing: [{ id: 'ovos', n: 'Ovo', q: 2, base: 'un' }, { id: 'feijao', n: 'Feijão', q: 50, base: 'g' }, { id: 'batata', n: 'Batata', q: 120, base: 'g' }] });
  assert.deepEqual(m.partes.map((p) => [p.n, p.g, p.un]), [['Ovo', undefined, 2], ['Feijão cozido (com caldo)', 125, undefined], ['Batata (cozida)', 115, undefined]]);
  assert.equal(m.partes[1].medida, '≈ 1 concha');
  assert.deepEqual(m.molho, []);
});

test('marmita: receita sem ingredientes não quebra', () => {
  assert.deepEqual(L.porMarmita({ nome: 'x' }), { partes: [], molho: [] });
});

test('marmita: repolho contado em unidade vira gramas; bacon frito aparece', () => {
  const m = L.porMarmita({ ing: [{ id: 'repolho', n: 'Repolho', q: 0.15, base: 'un' }, { id: 'bacon', n: 'Bacon', q: 75, base: 'g' }] });
  assert.deepEqual(m.partes.map((p) => [p.n, p.g]), [['Repolho (refogado)', 90], ['Bacon (frito)', 30]]);
});

test('marmita: ervilha em lata (ml) aparece escorrida', () => {
  const m = L.porMarmita({ ing: [{ id: 'ervilha', n: 'Ervilha', q: 60, base: 'ml' }] });
  assert.deepEqual(m.partes.map((p) => [p.n, p.g]), [['Ervilha (escorrida)', 40]]);
});
