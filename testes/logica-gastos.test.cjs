const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');

const CAT = [
  { id: 'arroz', n: 'Arroz', base: 'g', cat: 'mercearia' },
  { id: 'frango', n: 'Frango', base: 'g', cat: 'carnes' },
  { id: 'deterg', n: 'Detergente', base: 'un', cat: 'limpeza' },
];
const HIST = { contagens: [], compras: [
  { dt: '2026-11-17', total: 100, itens: [{ id: 'arroz', n: 'Arroz', q: 5000, preco: 22 }, { id: 'frango', n: 'Frango', q: 3000, preco: 60 }] },
  { dt: '2026-12-02', total: 50, itens: [{ id: 'arroz', n: 'Arroz', q: 5000, preco: 25 }, { n: 'Chocolate', q: 1, preco: 8 }, { id: 'deterg', n: 'Detergente', q: 2, preco: 5 }] },
  { dt: '2026-12-20', total: 31, frete: 10, itens: [{ id: 'deterg', n: 'Detergente', q: 4, preco: 21 }] },
] };

test('gastos por mês: total pago e divisão por categoria; o que o cupom não detalha fica em "sem detalhe"', () => {
  const m = L.gastosPorMes(HIST, CAT);
  assert.deepEqual(m.map((x) => x.mes), ['2026-11', '2026-12']);
  assert.equal(m[0].total, 100);
  assert.deepEqual(m[0].porCat, { mercearia: 22, carnes: 60, 'sem detalhe': 18 });
  assert.equal(m[1].total, 81);
  assert.deepEqual(m[1].porCat, { mercearia: 25, outros: 8, limpeza: 26, 'sem detalhe': 12, frete: 10 });
});

test('onde mais gastei no mês: categorias e itens do maior para o menor', () => {
  const g = L.gastosDoMes(HIST, CAT, '2026-12');
  assert.equal(g.total, 81);
  assert.deepEqual(g.cats[0], { cat: 'limpeza', v: 26 });
  assert.deepEqual(g.itens.slice(0, 2), [{ id: 'deterg', n: 'Detergente', v: 26, cat: 'limpeza' }, { id: 'arroz', n: 'Arroz', v: 25, cat: 'mercearia' }]);
  assert.deepEqual(g.itens[2], { id: null, n: 'Chocolate', v: 8, cat: 'outros' });
  assert.equal(L.gastosDoMes(HIST, CAT, '2027-01').total, 0);
});

test('preço no tempo: valor por unidade da base em cada compra, em ordem de data', () => {
  assert.deepEqual(L.precoNoTempo(HIST, 'arroz'), [{ dt: '2026-11-17', porUn: 0.0044 }, { dt: '2026-12-02', porUn: 0.005 }]);
  assert.deepEqual(L.precoNoTempo(HIST, 'deterg').map((p) => p.porUn), [2.5, 5.25]);
});
