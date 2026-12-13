const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');
const { PLANO, RECEITAS } = require('./plano-exemplo.cjs');

const CAT = [{ id: 'arroz', base: 'g' }, { id: 'frango', base: 'g' }, { id: 'ovo', base: 'un' }, { id: 'feijao', base: 'g' }, { id: 'tomate', base: 'g' }];
const CASA = { itens: { arroz: { q: 5000 }, frango: { q: 5000 }, ovo: { q: 60 }, feijao: { q: 2000 }, tomate: { q: 1000 } } };

test('precisa de um dia só: almoço e janta daquele dia', () => {
  const p = L.precisa(PLANO, RECEITAS, { semana: 0, dia: 0 });
  assert.equal(p['arroz|g'].q, 100);
  assert.equal(p['feijao|g'].q, 80);
  assert.equal(p['ovo|un'].q, 2);
  assert.equal(p['tomate|g'], undefined);
});

test('fiz o dia: tira do Em casa só o que aquele dia usa', () => {
  const nova = L.cozinhei(CASA, PLANO, RECEITAS, 0, CAT, [0]);
  assert.equal(nova.itens.arroz.q, 4900);
  assert.equal(nova.itens.frango.q, 4850);
  assert.equal(nova.itens.ovo.q, 58);
  assert.equal(CASA.itens.arroz.q, 5000);
});

test('dia a dia somado dá o mesmo que a semana inteira', () => {
  let casa = L.cozinhei(CASA, PLANO, RECEITAS, 0, CAT, [0]);
  casa = L.cozinhei(casa, PLANO, RECEITAS, 0, CAT, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(casa, L.cozinhei(CASA, PLANO, RECEITAS, 0, CAT));
});
