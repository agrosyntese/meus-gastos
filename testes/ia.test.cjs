const test = require('node:test');
const assert = require('node:assert/strict');
const IA = require('../feira-ia.js');
const L = require('../feira-logica.js');
const CAT = require('./catalogo-exemplo.cjs');
const { RECEITAS, PLANO } = require('./plano-exemplo.cjs');

// fetch falso: cada resposta é {status, conteudo} ou um Error; guarda o que foi pedido
function falso(respostas) {
  const pedidos = [];
  const f = async (url, op) => {
    pedidos.push({ url, corpo: JSON.parse(op.body), headers: op.headers });
    const r = respostas[pedidos.length - 1] || respostas[respostas.length - 1];
    if (r instanceof Error) throw r;
    return { ok: r.status === 200, status: r.status, json: async () => ({ choices: [{ message: { content: r.conteudo } }] }), text: async () => '' };
  };
  f.pedidos = pedidos;
  return f;
}
const BOM = { status: 200, conteudo: '```json\n' + JSON.stringify({ receitas: RECEITAS, plano: { semanas: PLANO.semanas } }) + '\n```' };
const RUIM = (() => { const p = JSON.parse(JSON.stringify(PLANO)); p.semanas[0].dias[0].janta = p.semanas[0].dias[0].almoco; return { status: 200, conteudo: JSON.stringify({ receitas: RECEITAS, plano: { semanas: p.semanas } }) }; })();
const ctx = IA.contexto({ objetivo: 'mais barato', casa: { itens: { arroz: { q: 500 } } }, catalogo: CAT, receitas: [], precos: {}, metaMercado: 800, saldo: 42000, lanc: [{ d: 'Aluguel', v: 1158 }] });
const cliente = (f, chave = 'k-teste') => IA.criar({ chave, modelos: ['a', 'b'], fetch: f, logica: L });

test('só manda dados de comida', async () => {
  const f = falso([BOM]);
  await cliente(f).planejarMes(ctx);
  const corpo = JSON.stringify(f.pedidos[0].corpo);
  assert.ok(!/saldo|lanc|aluguel|42000/i.test(corpo), 'nada de dinheiro além da meta');
  assert.match(corpo, /arroz/);
  assert.equal(f.pedidos[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(f.pedidos[0].headers.Authorization, 'Bearer k-teste');
});

test('sem chave → sem_chave, sem chamar a rede', async () => {
  const f = falso([BOM]);
  await assert.rejects(cliente(f, '').planejarMes(ctx), (e) => e.code === 'sem_chave' && /Ajustes/.test(e.message));
  assert.equal(f.pedidos.length, 0);
});

test('429 no principal usa o reserva', async () => {
  const f = falso([{ status: 429, conteudo: '' }, BOM]);
  const r = await cliente(f).planejarMes(ctx);
  assert.deepEqual(f.pedidos.map((p) => p.corpo.model), ['a', 'b']);
  assert.equal(L.validarPlano(r.plano, r.receitas).ok, true);
});

test('resposta com ```json é aceita e ids viram únicos', async () => {
  const r = await cliente(falso([BOM])).planejarMes(ctx);
  assert.equal(r.receitas.length, 8);
  assert.ok(r.receitas.every((x) => !/^r\d$/.test(x.id)));
  assert.equal(L.validarPlano(r.plano, r.receitas).ok, true);
});

test('plano que fura a regra pede de novo com os erros, no mesmo modelo', async () => {
  const f = falso([RUIM, BOM]);
  await cliente(f).planejarMes(ctx);
  assert.equal(f.pedidos.length, 2);
  assert.equal(f.pedidos[1].corpo.model, 'a');
  const ultima = f.pedidos[1].corpo.messages.at(-1).content;
  assert.match(ultima, /almoço e janta iguais/);
});

test('falhou duas vezes → invalido, mensagem em português', async () => {
  await assert.rejects(cliente(falso([RUIM, RUIM])).planejarMes(ctx), (e) => e.code === 'invalido' && /cardápio/.test(e.message));
});

test('os dois fora → fora', async () => {
  await assert.rejects(cliente(falso([{ status: 500, conteudo: '' }, new Error('rede')])).planejarMes(ctx), (e) => e.code === 'fora');
});

test('limite nos dois → limite', async () => {
  await assert.rejects(cliente(falso([{ status: 429, conteudo: '' }])).planejarMes(ctx), (e) => e.code === 'limite');
});

test('JSON quebrado no principal tenta o reserva', async () => {
  const f = falso([{ status: 200, conteudo: 'desculpe, não sei' }, BOM]);
  await cliente(f).planejarMes(ctx);
  assert.deepEqual(f.pedidos.map((p) => p.corpo.model), ['a', 'b']);
});

test('trocarPrato devolve uma receita nova que respeita a regra', async () => {
  const nova = { id: 'z', nome: 'Peixe assado', congela: true, ing: [{ n: 'Peixe', q: 150, base: 'g' }], preparo: ['Asse.'] };
  const f = falso([{ status: 200, conteudo: JSON.stringify({ receita: nova }) }]);
  const r = await cliente(f).trocarPrato(ctx, PLANO, RECEITAS, { semana: 0, dia: 0, refeicao: 'almoco' });
  assert.equal(r.receita.nome, 'Peixe assado');
  assert.notEqual(r.receita.id, 'z');
  assert.match(JSON.stringify(f.pedidos[0].corpo.messages), /Frango com arroz/); // diz o que está sendo trocado
});

test('trocarPrato só olha os erros criados pela troca', async () => {
  const rec = RECEITAS.map((r) => (r.id === 'r3' ? { ...r, congela: false } : r)); // plano já tinha erro no dia 4
  const nova = { nome: 'Peixe assado', congela: true, ing: [{ n: 'Peixe', q: 150, base: 'g' }], preparo: ['Asse.'] };
  const f = falso([{ status: 200, conteudo: JSON.stringify({ receita: nova }) }]);
  const r = await cliente(f).trocarPrato(ctx, PLANO, rec, { semana: 0, dia: 0, refeicao: 'almoco' });
  assert.equal(r.receita.nome, 'Peixe assado');
  assert.equal(f.pedidos.length, 1);
});

test('lerSobra devolve itens entendidos', async () => {
  const f = falso([{ status: 200, conteudo: JSON.stringify({ itens: [{ n: 'Cúrcuma', nivel: 'muito' }] }) }]);
  assert.deepEqual(await cliente(f).lerSobra('comprei cúrcuma', CAT), [{ n: 'Cúrcuma', nivel: 'muito' }]);
});
