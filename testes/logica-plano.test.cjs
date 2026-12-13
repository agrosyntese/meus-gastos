const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../feira-logica.js');
const { RECEITAS, PLANO, semana } = require('./plano-exemplo.cjs');

const copia = (o) => JSON.parse(JSON.stringify(o));
const erros = (p) => L.validarPlano(p, RECEITAS).erros.join(' | ');

test('plano de exemplo passa', () => {
  assert.deepEqual(L.validarPlano(PLANO, RECEITAS), { ok: true, erros: [] });
});

test('almoço e janta iguais no dia', () => {
  const p = copia(PLANO); p.semanas[1].dias[2].janta = p.semanas[1].dias[2].almoco;
  assert.match(erros(p), /Semana 2, dia 3: almoço e janta iguais \(Arroz com frango desfiado\)/);
});

test('refeições seguidas iguais (janta → almoço do dia seguinte)', () => {
  const p = copia(PLANO); p.semanas[0].dias[1].almoco = p.semanas[0].dias[0].janta;
  assert.match(erros(p), /Semana 1, dia 2: .*seguid/);
});

test('mais de 4 vezes na semana', () => {
  const p = copia(PLANO); p.semanas[0].dias[6].janta = 'r1'; p.semanas[0].dias[5].almoco = 'r1';
  assert.match(erros(p), /Semana 1: Frango com arroz aparece 6 vezes/);
});

test('repete prato da semana anterior', () => {
  const p = copia(PLANO); p.semanas[1] = semana(['r1', 'r6', 'r7', 'r8']);
  assert.match(erros(p), /Semana 2 repete Frango com arroz da semana 1/);
});

test('prato que não congela não pode cair nos dias 4–7', () => {
  const rec = RECEITAS.map((r) => (r.id === 'r3' ? { ...r, congela: false } : r));
  assert.match(L.validarPlano(PLANO, rec).erros.join(' | '), /Semana 1, dia 4: Omelete com tomate não congela/);
  assert.equal(L.planoLocal(rec, { mes: '2027-01' }), null); // sobram 7 que congelam
});

test('receita que não existe e semanas faltando', () => {
  const p = copia(PLANO); p.semanas[0].dias[0].almoco = 'x9';
  assert.match(erros(p), /receita desconhecida/);
  assert.equal(L.validarPlano({ semanas: [PLANO.semanas[0]] }, RECEITAS).ok, false);
});

test('dias 1–3 geladeira, 4–7 congelador', () => {
  assert.equal(L.geladeiraOuCongelador(2), 'geladeira');
  assert.equal(L.geladeiraOuCongelador(3), 'congelador');
});

test('consumo por mês com duas contagens e compra no meio', () => {
  const h = { contagens: [{ dt: '2026-12-01', itens: { arroz: { q: 1000 } } }, { dt: '2026-12-31', itens: { arroz: { q: 1000 } } }],
    compras: [{ dt: '2026-12-05', itens: [{ id: 'arroz', q: 2000 }] }] };
  assert.equal(L.consumo(h, require('./catalogo-exemplo.cjs')).arroz.porMes, 2000);
});

test('contagem no meio que não fala do item não atrapalha', () => {
  const h = { contagens: [{ dt: '2026-12-01', itens: { arroz: { q: 1000 } } }, { dt: '2026-12-10', itens: { feijao: { q: 500 } } }, { dt: '2026-12-31', itens: { arroz: { q: 1000 } } }],
    compras: [{ dt: '2026-12-05', itens: [{ id: 'arroz', q: 2000 }] }] };
  assert.equal(L.consumo(h, require('./catalogo-exemplo.cjs')).arroz.porMes, 2000);
});

test('sem par de contagens não inventa consumo', () => {
  const h = { contagens: [{ dt: '2026-12-01', itens: { arroz: { q: 1000 } } }], compras: [{ dt: '2026-12-05', itens: [{ id: 'arroz', q: 2000 }] }] };
  assert.equal((L.consumo(h, require('./catalogo-exemplo.cjs')).arroz || {}).porMes, undefined);
});

test('tempero: quanto tempo dura entre compras', () => {
  const h = { contagens: [], compras: [{ dt: '2026-09-01', itens: [{ id: 'cominho', q: 0 }] }, { dt: '2026-11-30', itens: [{ id: 'cominho', q: 0 }] }] };
  assert.equal(L.consumo(h, require('./catalogo-exemplo.cjs')).cominho.duraMeses, 3);
});

const compras = (frete, nItens) => ({ contagens: [], compras: [
  { dt: '2026-11-01', tipo: 'mes', frete: 0, itens: [{ id: 'paprica', q: 100, preco: 6.9, onde: 'mercado' }] },
  { dt: '2026-11-10', tipo: 'online', frete, itens: [{ id: 'paprica', q: 100, preco: 4.5, onde: 'online' }, ...Array.from({ length: nItens - 1 }, (_, i) => ({ id: 'x' + i, q: 1, preco: 1, onde: 'online' }))] }] });

test('online com frete ainda mais barato', () => {
  assert.equal(L.lugarMaisBarato(compras(10, 5), 'paprica', '2026-12-12'), 'online'); // 4,50 + 2,00 < 6,90
});
test('frete come a economia', () => {
  assert.equal(L.lugarMaisBarato(compras(20, 2), 'paprica', '2026-12-12'), 'mercado'); // 4,50 + 10,00 > 6,90
});
test('sem os dois lados ou preço antigo: null', () => {
  assert.equal(L.lugarMaisBarato(compras(10, 5), 'cominho', '2026-12-12'), null);
  assert.equal(L.lugarMaisBarato(compras(10, 5), 'paprica', '2027-12-12'), null); // mais de 180 dias
});

test('planoLocal com 8 receitas passa na regra', () => {
  const p = L.planoLocal(RECEITAS, { mes: '2027-01', objetivo: '' });
  assert.equal(p.semanas.length, 4);
  assert.deepEqual(L.validarPlano(p, RECEITAS), { ok: true, erros: [] });
});
test('planoLocal com 7 receitas devolve null', () => {
  assert.equal(L.planoLocal(RECEITAS.slice(0, 7), { mes: '2027-01' }), null);
});
test('planoLocal ignora receita sem ingredientes', () => {
  const rec = RECEITAS.map((r, i) => (i === 0 ? { ...r, ing: [] } : r));
  assert.equal(L.planoLocal(rec, { mes: '2027-01' }), null);
});
