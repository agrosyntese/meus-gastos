const test = require('node:test');
const assert = require('node:assert/strict');
const { criar, espera } = require('./ambiente-pwa.cjs');

test('doc da feira: salva, lê e avisa só o assinante dele', async () => {
  const { db } = await criar();
  const vistos = { casa: [], cfg: [] };
  db.doc('feira/casa').onSnapshot((s) => vistos.casa.push(s.exists ? s.data() : null));
  db.doc('config/ajustes').onSnapshot((s) => vistos.cfg.push(s.exists ? s.data() : null));
  await db.doc('feira/casa').set({ dt: '2026-12-12', itens: { arroz: { q: 2000 } } });
  await espera();
  assert.deepEqual(vistos.casa.at(-1).itens, { arroz: { q: 2000 } });
  assert.ok(vistos.cfg.length > 0 && vistos.cfg.every((v) => v === null));
  const lido = await db.doc('feira/casa').get();
  assert.equal(lido.data().dt, '2026-12-12');
});

test('mudança vinda de outro aparelho chega ao assinante', async () => {
  const a = await criar();
  const b = await criar({ nuvem: a.nuvem });
  let ultimo = null;
  b.db.doc('feira/casa').onSnapshot((s) => { ultimo = s.exists ? s.data() : null; });
  await a.db.doc('feira/casa').set({ dt: '2026-12-12', itens: {} });
  await a.sincronizar();
  await b.sincronizar();
  await espera();
  assert.equal(ultimo && ultimo.dt, '2026-12-12');
});

test('nuvem guarda cifrado', async () => {
  const a = await criar();
  await a.db.doc('feira/casa').set({ dt: '2026-12-12', itens: { arroz: { q: 2000 } } });
  await a.sincronizar();
  const d = a.nuvem.docs.get('feira/casa');
  assert.ok(d, 'feira/casa subiu');
  assert.ok(!/arroz/.test(d.blob));
});

test('gsNovoDitado cria instâncias independentes', () => {
  // no Node não há reconhecimento de voz: cada instância é a versão "sem voz", mas separadas
  return criar().then(({ win }) => {
    assert.equal(typeof win.gsNovoDitado, 'function');
    const a = win.gsNovoDitado(), b = win.gsNovoDitado();
    assert.notEqual(a, b);
    assert.equal(typeof a.onFinal, 'function');
  });
});

test('lanc e config/ajustes continuam como antes', async () => {
  const { db } = await criar();
  let docs = [], cfg = null;
  db.collection('lanc').onSnapshot((s) => { docs = s.docs.map((d) => ({ id: d.id, ...d.data() })); });
  db.doc('config/ajustes').onSnapshot((s) => { cfg = s.exists ? s.data() : null; });
  const { id } = await db.collection('lanc').add({ t: 'saida', d: 'Feira', v: 10 });
  await db.doc('config/ajustes').set({ meta: { Mercado: 800 } });
  await db.doc('feira/casa').set({ itens: {} });
  await espera();
  assert.deepEqual(docs.map((d) => d.id), [id]);
  assert.equal(cfg.meta.Mercado, 800);
});

test('assinante de um doc só é avisado quando aquele doc muda', async () => {
  const { db, sincronizar } = await criar();
  let casa = 0;
  db.doc('feira/casa').onSnapshot(() => { casa++; });
  await espera();
  const inicio = casa;
  await db.doc('feira/plano').set({ mes: '2026-12' });
  await db.doc('feira/lista').set({ tipo: 'mes' });
  await sincronizar();
  await espera();
  assert.equal(casa, inicio, 'mudança em outro doc não avisa');
  await db.doc('feira/casa').set({ itens: {} });
  await espera();
  assert.equal(casa, inicio + 1);
});

test('gsSincronizou avisa quando a primeira leitura da nuvem terminou', async () => {
  const a = await criar();
  await a.db.doc('feira/casa').set({ dt: '2026-12-10', itens: {} });
  await a.sincronizar();
  const b = await criar({ nuvem: a.nuvem });
  assert.equal(typeof (b.win.gsSincronizou && b.win.gsSincronizou.then), 'function');
  assert.equal(await b.win.gsSincronizou, true);
  assert.equal((await b.db.doc('feira/casa').get()).data().dt, '2026-12-10');
});
