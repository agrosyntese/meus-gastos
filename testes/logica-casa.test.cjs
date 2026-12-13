const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');
const CAT = require('./catalogo-exemplo.cjs');

test('frase do desenho', () => {
  const r = L.lerFala('tenho dois pacotes de arroz, meio quilo de feijão, café tá pouco, acabou o óleo, páprica tem muito', CAT);
  assert.deepEqual(r.itens, [
    { id: 'arroz', q: 4000 }, { id: 'feijao', q: 500 },
    { id: 'cafe', nivel: 'pouco' }, { id: 'oleo', nivel: 'acabou' }, { id: 'paprica', nivel: 'muito' }]);
  assert.deepEqual(r.desconhecidos, []);
  assert.deepEqual(r.semUnidade, []);
});

test('nada some: fora do catálogo e sem unidade aparecem para conferir', () => {
  const r = L.lerFala('tem uns 3 tomates e pouco sal, comprei cúrcuma', CAT);
  assert.deepEqual(r.itens, [{ id: 'sal', nivel: 'pouco' }]);
  assert.deepEqual(r.semUnidade, ['tem uns 3 tomates']);
  assert.deepEqual(r.desconhecidos, ['comprei cúrcuma']);
});

test('item de quantidade sem número vira semUnidade', () => {
  assert.deepEqual(L.lerFala('tem arroz', CAT).semUnidade, ['tem arroz']);
});

test('pacote sem embalagem cadastrada vira semUnidade', () => {
  assert.deepEqual(L.lerFala('2 pacotes de tomate', CAT).semUnidade, ['2 pacotes de tomate']);
});

test('dúzia de ovo e unidades soltas', () => {
  assert.deepEqual(L.lerFala('uma dúzia de ovos', CAT).itens, [{ id: 'ovo', q: 12 }]);
  assert.deepEqual(L.lerFala('5 ovos', CAT).itens, [{ id: 'ovo', q: 5 }]);
});

test('acabou em item de quantidade é zero', () => {
  assert.deepEqual(L.lerFala('acabou o arroz', CAT).itens, [{ id: 'arroz', q: 0 }]);
});

test('acento, maiúscula, plural, decimal e unidade colada', () => {
  assert.deepEqual(L.lerFala('2 kg de feijoes', CAT).itens, [{ id: 'feijao', q: 2000 }]);
  assert.deepEqual(L.lerFala('1,5 kg de FRANGO', CAT).itens, [{ id: 'frango', q: 1500 }]);
  assert.deepEqual(L.lerFala('500g de peito de frango', CAT).itens, [{ id: 'frango', q: 500 }]);
  assert.equal(L.acharItem('Feijão', CAT).id, 'feijao');
});

test('paraBase converte unidades e recusa pacote sem embalagem', () => {
  const arroz = CAT[0], tomate = CAT[3];
  assert.deepEqual(L.paraBase(1, 'kg', arroz), { q: 1000 });
  assert.deepEqual(L.paraBase(2, 'pacotes', arroz), { q: 4000 });
  assert.deepEqual(L.paraBase(2, 'litros', CAT[6]), { q: 2000 });
  assert.equal(L.paraBase(1, 'pacote', tomate), null);
});

test('fala sem pontuação: cada item fica com o seu número e o seu nível', () => {
  const r = L.lerFala('tenho dois pacotes de arroz meio quilo de feijão café tá pouco acabou o óleo páprica tem muito', CAT);
  assert.deepEqual(r.itens, [
    { id: 'arroz', q: 4000 }, { id: 'feijao', q: 500 },
    { id: 'cafe', nivel: 'pouco' }, { id: 'oleo', nivel: 'acabou' }, { id: 'paprica', nivel: 'muito' }]);
  assert.deepEqual(r.desconhecidos, []);
  assert.deepEqual(r.semUnidade, []);
});

test('fala sem pontuação: número antes ou depois do item', () => {
  assert.deepEqual(L.lerFala('2 kg de arroz 1 kg de feijão', CAT).itens, [{ id: 'arroz', q: 2000 }, { id: 'feijao', q: 1000 }]);
  assert.deepEqual(L.lerFala('arroz 2 kg feijão 1 kg', CAT).itens, [{ id: 'arroz', q: 2000 }, { id: 'feijao', q: 1000 }]);
  assert.deepEqual(L.lerFala('pouco sal muito café', CAT).itens, [{ id: 'sal', nivel: 'pouco' }, { id: 'cafe', nivel: 'muito' }]);
});

test('fala sem pontuação: o que não é do catálogo não some', () => {
  const r = L.lerFala('arroz 2 kg comprei cúrcuma', CAT);
  assert.deepEqual(r.itens, [{ id: 'arroz', q: 2000 }]);
  assert.deepEqual(r.desconhecidos, ['comprei cúrcuma']);
});
