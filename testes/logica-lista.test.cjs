const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');
const CAT = require('./catalogo-exemplo.cjs');
const { RECEITAS, PLANO } = require('./plano-exemplo.cjs');

const CASA = { dt: '2026-12-01', itens: {
  arroz: { q: 500 }, frango: { q: 0 }, ovo: { q: 10 }, tomate: { q: 0 },
  sal: { nivel: 'muito' }, oleo: { nivel: 'pouco' }, cominho: { nivel: 'acabou' } } };
const base = { catalogo: CAT, casa: CASA, plano: PLANO, receitas: RECEITAS };
const pick = (linhas, id) => { const l = linhas.find((x) => x.id === id); return l && { id: l.id, q: l.q, emb: l.emb, onde: l.onde }; };

test('precisa soma as porções do mês e da semana', () => {
  assert.equal(L.precisa(PLANO, RECEITAS)['arroz|g'].q, 1600);      // r1 8x + r5 8x, 100 g cada
  assert.equal(L.precisa(PLANO, RECEITAS, { semana: 0 })['tomate|g'].q, 300); // r3 3x na semana 1
});

test('compra do mês desconta o que tem e arredonda para o pacote', () => {
  const l = L.montarLista({ ...base, ciclo: 'mes' });
  assert.deepEqual(pick(l.feira, 'arroz'), { id: 'arroz', q: 2000, emb: 1, onde: 'mercado' });   // 1600-500=1100 → 1 pacote
  assert.deepEqual(pick(l.feira, 'frango'), { id: 'frango', q: 4000, emb: 4, onde: 'mercado' }); // 3800 → 4 kg
  assert.deepEqual(pick(l.feira, 'ovo'), { id: 'ovo', q: 36, emb: 3, onde: 'mercado' });         // 46-10=36 → 3 dúzias
  assert.equal(pick(l.feira, 'tomate'), undefined);                                             // tomate é da semana
});

test('fresco só da semana pedida', () => {
  assert.deepEqual(pick(L.montarLista({ ...base, ciclo: 'semana', semana: 0 }).feira, 'tomate'), { id: 'tomate', q: 300, emb: 0, onde: 'mercado' });
  assert.equal(pick(L.montarLista({ ...base, ciclo: 'semana', semana: 1 }).feira, 'tomate'), undefined);
  assert.equal(pick(L.montarLista({ ...base, ciclo: 'semana', semana: 0 }).feira, 'arroz'), undefined);
});

test('tempero nunca vira 3 kg: só 1 embalagem quando pouco/acabou', () => {
  const l = L.montarLista({ ...base, ciclo: 'mes' });
  assert.deepEqual(pick(l.online, 'cominho'), { id: 'cominho', q: 0, emb: 1, onde: 'online' });
  assert.deepEqual(pick(l.feira, 'oleo'), { id: 'oleo', q: 900, emb: 1, onde: 'mercado' });
  assert.equal(pick(l.feira, 'sal'), undefined);   // muito em casa
});

test('online vai para a parte online; lugares troca', () => {
  assert.equal(pick(L.montarLista({ ...base, ciclo: 'mes' }).online, 'paprica').emb, 1); // sem registro e a receita usa
  const l = L.montarLista({ ...base, ciclo: 'mes', lugares: { paprica: 'mercado' } });
  assert.equal(pick(l.online, 'paprica'), undefined);
  assert.equal(pick(l.feira, 'paprica').onde, 'mercado');
});

test('unidade que não bate vira conferir', () => {
  const rec = RECEITAS.map((r) => (r.id === 'r7' ? { ...r, ing: [{ id: 'ovo', n: 'ovo', q: 50, base: 'g' }] } : r));
  const l = L.montarLista({ ...base, receitas: rec, ciclo: 'mes' });
  const ovoG = l.feira.find((x) => x.id === 'ovo' && x.conferir);
  assert.ok(ovoG, 'linha de ovo para conferir');
  assert.equal(ovoG.base, 'g');
});

test('ingrediente fora do catálogo entra na semana', () => {
  const l = L.montarLista({ ...base, ciclo: 'semana', semana: 1 });
  const c = l.feira.find((x) => x.n === 'Cúrcuma');
  assert.deepEqual({ q: c.q, onde: c.onde, emb: c.emb }, { q: 4, onde: 'mercado', emb: 0 }); // r6 é B: 4x
  assert.equal(L.montarLista({ ...base, ciclo: 'mes' }).feira.find((x) => x.n === 'Cúrcuma'), undefined);
});

test('cozinhei tira a semana da casa e não fica negativo', () => {
  const casa = { dt: '2026-12-01', itens: { arroz: { q: 1000 }, tomate: { q: 100 }, sal: { nivel: 'muito' } } };
  const depois = L.cozinhei(casa, PLANO, RECEITAS, 0);
  assert.deepEqual(depois.itens, { arroz: { q: 600 }, tomate: { q: 0 }, sal: { nivel: 'muito' } });
  assert.equal(casa.itens.arroz.q, 1000); // não muda o original
});

test('entrarCompra soma e nível comprado vira muito', () => {
  const casa = { itens: { arroz: { q: 500 }, cominho: { nivel: 'acabou' } } };
  const depois = L.entrarCompra(casa, { itens: [{ id: 'arroz', q: 2000 }, { id: 'cominho', q: 0 }, { n: 'Pão', q: 1 }, { id: 'frango', q: 1000 }] }, CAT);
  assert.deepEqual(depois.itens, { arroz: { q: 2500 }, cominho: { nivel: 'muito' }, frango: { q: 1000 } });
});

test('compra de linha "conferir" (unidade diferente) não mexe no que tem em casa', () => {
  const casa = { itens: { ovo: { q: 6 } } };
  const nova = L.entrarCompra(casa, { itens: [{ id: 'ovo', n: 'Ovo', q: 700, base: 'g', conferir: true }, { id: 'arroz', n: 'Arroz', q: 2000, base: 'g' }] }, CAT);
  assert.deepEqual(nova.itens.ovo, { q: 6 });
  assert.deepEqual(nova.itens.arroz, { q: 2000 });
  const sem = L.entrarCompra(casa, { itens: [{ id: 'ovo', n: 'Ovo', q: 700, base: 'g' }] }, CAT);
  assert.deepEqual(sem.itens.ovo, { q: 6 }, 'base diferente da do item também fica de fora');
});

// ---------- lista de sempre: "mes" = quantas embalagens a pessoa compra todo mês ----------
const comSempre = (mudar, novos = []) => [...CAT.map((i) => (mudar[i.id] ? { ...i, ...mudar[i.id] } : i)), ...novos];

test('lista de sempre: item que nenhum prato usa entra na compra do mês, menos o que tem em casa', () => {
  const catalogo = comSempre({}, [{ id: 'sardinha', n: 'Sardinha', base: 'un', modo: 'qtd', emb: 1, ciclo: 'mes', onde: 'mercado', cat: 'mercearia', mes: 6 }]);
  const casa = { itens: { ...CASA.itens, sardinha: { q: 2 } } };
  assert.deepEqual(pick(L.montarLista({ ...base, catalogo, casa, ciclo: 'mes' }).feira, 'sardinha'), { id: 'sardinha', q: 4, emb: 4, onde: 'mercado' });
});

test('lista de sempre: vale o maior entre o que os pratos pedem e o de sempre', () => {
  const l = L.montarLista({ ...base, catalogo: comSempre({ arroz: { mes: 2 } }), ciclo: 'mes' }); // sempre 4000, pratos 1600, casa 500
  assert.deepEqual(pick(l.feira, 'arroz'), { id: 'arroz', q: 4000, emb: 2, onde: 'mercado' });
  const l2 = L.montarLista({ ...base, catalogo: comSempre({ frango: { mes: 1 } }), ciclo: 'mes' }); // pratos 3800 > sempre 1000
  assert.deepEqual(pick(l2.feira, 'frango'), { id: 'frango', q: 4000, emb: 4, onde: 'mercado' });
});

test('lista de sempre: tempero e limpeza compram o de sempre quando não tem "muito"', () => {
  const l = L.montarLista({ ...base, catalogo: comSempre({ oleo: { mes: 2 }, sal: { mes: 2 }, cafe: { mes: 3 } }), ciclo: 'mes' });
  assert.deepEqual(pick(l.feira, 'oleo'), { id: 'oleo', q: 1800, emb: 2, onde: 'mercado' }); // pouco → 2 embalagens
  assert.equal(pick(l.feira, 'sal'), undefined);                                              // muito → não compra
  assert.deepEqual(pick(l.feira, 'cafe'), { id: 'cafe', q: 1500, emb: 3, onde: 'mercado' }); // sem contagem → o de sempre
});

test('lista de sempre: item da semana com quantidade de sempre entra só na compra do mês', () => {
  const catalogo = comSempre({}, [{ id: 'pao', n: 'Pão de forma', base: 'un', modo: 'qtd', emb: 1, ciclo: 'semana', onde: 'mercado', cat: 'padaria', mes: 3 }]);
  assert.deepEqual(pick(L.montarLista({ ...base, catalogo, ciclo: 'mes' }).feira, 'pao'), { id: 'pao', q: 3, emb: 3, onde: 'mercado' });
  assert.equal(pick(L.montarLista({ ...base, catalogo, ciclo: 'semana', semana: 0 }).feira, 'pao'), undefined);
});

test('item de 15 em 15 dias: a lista da semana 1 já leva as semanas 1 e 2; a da semana 2 não leva', () => {
  const catalogo = CAT.map((i) => (i.id === 'tomate' ? { ...i, quinzena: true } : i));
  const casa = { itens: {} };
  const plano = JSON.parse(JSON.stringify(PLANO));
  plano.semanas[1].dias[0].almoco = 'r3'; plano.semanas[1].dias[2].janta = 'r3'; // semana 2 também usa tomate (2x 100 g)
  const soS1 = L.precisa(plano, RECEITAS, { semana: 0 })['tomate|g'].q;
  const soS2 = L.precisa(plano, RECEITAS, { semana: 1 })['tomate|g'].q;
  assert.ok(soS1 > 0 && soS2 > 0);
  const s1 = L.montarLista({ ...base, plano, catalogo, casa, ciclo: 'semana', semana: 0 }).feira.find((l) => l.id === 'tomate');
  assert.equal(s1.q, Math.round(soS1 + soS2));
  assert.equal(L.montarLista({ ...base, plano, catalogo, casa, ciclo: 'semana', semana: 1 }).feira.find((l) => l.id === 'tomate'), undefined);
  // sem a marca de 15 dias, a semana 2 pede o tomate dela
  assert.equal(L.montarLista({ ...base, plano, casa, ciclo: 'semana', semana: 1 }).feira.find((l) => l.id === 'tomate').q, Math.round(soS2));
});
