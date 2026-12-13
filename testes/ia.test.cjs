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

test('resposta com preparo em texto e receita nula não quebra', async () => {
  const rec = RECEITAS.map((r, i) => (i === 0 ? { ...r, preparo: 'faça tudo' } : r));
  const f = falso([{ status: 200, conteudo: JSON.stringify({ receitas: [...rec, null], plano: { semanas: PLANO.semanas } }) }]);
  const r = await cliente(f).planejarMes(ctx);
  assert.deepEqual(r.receitas[0].preparo, ['faça tudo']);
  assert.equal(r.receitas.length, 8);
});

test('resposta que não dá para montar pede de novo em vez de quebrar', async () => {
  const f = falso([{ status: 200, conteudo: JSON.stringify({ receitas: RECEITAS, plano: { semanas: [null, 5, 'x', {}] } }) }, BOM]);
  const r = await cliente(f).planejarMes(ctx);
  assert.equal(r.plano.semanas.length, 4);
  assert.equal(f.pedidos.length, 2);
});

test('modelo que trava passa para o reserva depois do prazo', { timeout: 2000 }, async () => {
  let n = 0;
  const f = (url, op) => {
    n++;
    if (n === 1) return new Promise((_, falha) => { if (op.signal) op.signal.addEventListener('abort', () => falha(new Error('abortado'))); });
    return falso([BOM])(url, op);
  };
  const r = await IA.criar({ chave: 'k', modelos: ['a', 'b'], fetch: f, logica: L, prazoMs: 30 }).planejarMes(ctx);
  assert.equal(r.plano.semanas.length, 4);
  assert.equal(n, 2);
});

test('receita salva que não congela conta na regra do congelador', async () => {
  const salvas = RECEITAS.map((r) => (r.id === 'r3' ? { ...r, congela: false } : r));
  const c2 = IA.contexto({ objetivo: '', casa: {}, catalogo: CAT, receitas: salvas, precos: {}, metaMercado: 800 });
  assert.equal(c2.receitas.find((r) => r.id === 'r3').congela, false);
  const f = falso([{ status: 200, conteudo: JSON.stringify({ receitas: [], plano: { semanas: PLANO.semanas } }) }]);
  await assert.rejects(cliente(f).planejarMes(c2), { code: 'invalido' });
});

test('lerSobra só aceita nível muito, pouco ou acabou', async () => {
  const f = falso([{ status: 200, conteudo: JSON.stringify({ itens: [{ id: 'cafe', n: 'Café', nivel: 'baixo' }, { id: 'sal', n: 'Sal', nivel: 'pouco' }, null, { n: 'Cúrcuma', q: '50', base: 'kg' }] }) }]);
  const r = await cliente(f).lerSobra('café baixo, pouco sal, cúrcuma', CAT);
  assert.deepEqual(r, [{ id: 'cafe', n: 'Café' }, { id: 'sal', n: 'Sal', nivel: 'pouco' }, { n: 'Cúrcuma', q: 50 }]);
});

test('lerSobra manda o tamanho da embalagem e pede o total que tem em casa', async () => {
  const f = falso([{ status: 200, conteudo: JSON.stringify({ itens: [{ id: 'arroz', n: 'Arroz', q: 4000, base: 'g' }] }) }]);
  await cliente(f).lerSobra('o arroz tinha acabado mas comprei dois pacotes', CAT);
  const msg = f.pedidos[0].corpo.messages.map((m) => m.content).join('\n');
  assert.match(msg, /"id":"arroz"[^}]*"emb":2000/);
  assert.match(msg, /quanto tem em casa agora/i);
  assert.match(msg, /comprei dois pacotes/);
});

test('a IA sabe da lista de sempre: a meta do mês também paga ela', async () => {
  const catalogo = [...CAT, { id: 'pasta', n: 'Pasta de dente', base: 'un', modo: 'nivel', emb: 1, ciclo: 'mes', cat: 'higiene', mes: 2 }];
  const c = IA.contexto({ objetivo: 'mais barato', casa: {}, catalogo, receitas: [], precos: { pasta: 6.5 }, metaMercado: 800 });
  assert.deepEqual(c.sempre, [{ id: 'pasta', n: 'Pasta de dente', mes: 2, cat: 'higiene' }]);
  const f = falso([BOM]);
  await cliente(f).planejarMes(c);
  assert.match(f.pedidos[0].corpo.messages[1].content, /lista de sempre/i);
});

test('lerCupom manda a foto para um modelo que enxerga e devolve só linhas com preço', async () => {
  const resposta = JSON.stringify({ loja: 'Supermercados BH', dt: '2026-12-13', total: '57,40', itens: [
    { id: 'arroz', n: 'ARROZ TIO JOAO 5KG', q: 5000, base: 'g', preco: 24.9 },
    { id: 'naoexiste', n: 'CHOCOLATE', q: 1, base: 'un', preco: '8,5' },
    { n: 'SACOLA', preco: 0 }, { n: 'sem preço' }, 'lixo',
  ] });
  const f = falso([{ status: 200, conteudo: resposta }]);
  const r = await cliente(f).lerCupom('data:image/jpeg;base64,AAA', CAT);
  const msg = f.pedidos[0].corpo.messages[1];
  assert.ok(Array.isArray(msg.content));
  assert.deepEqual(msg.content.find((p) => p.type === 'image_url').image_url, { url: 'data:image/jpeg;base64,AAA' });
  assert.match(f.pedidos[0].corpo.model, /gemma|vl|muse/);
  assert.deepEqual(r, { loja: 'Supermercados BH', dt: '2026-12-13', total: 57.4, itens: [
    { id: 'arroz', n: 'ARROZ TIO JOAO 5KG', q: 5000, base: 'g', preco: 24.9 },
    { n: 'CHOCOLATE', q: 1, base: 'un', preco: 8.5 },
  ] });
});

test('lerCupom: data estranha fica de fora e sem chave avisa', async () => {
  const f = falso([{ status: 200, conteudo: '{"dt":"13/12","total":10,"itens":[{"n":"X","preco":10}]}' }]);
  const r = await cliente(f).lerCupom('data:image/jpeg;base64,AAA', CAT);
  assert.equal(r.dt, undefined);
  await assert.rejects(cliente(f, '').lerCupom('data:x', CAT), (e) => e.codigo === 'sem_chave' || /chave/i.test(e.message));
});
