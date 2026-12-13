// Troca o pwa.js no servidor de teste: banco em memória (guardado no navegador), microfone e IA de mentira.
// localStorage['fala-teste'] = o que o microfone "ouve"; localStorage['ia-fora'] = '1' derruba a IA; ?zerar recomeça.
(function () {
  'use strict';
  const CHAVE = 'falso-docs';
  if (localStorage.getItem('confirmar-teste')) window.confirm = () => localStorage.getItem('confirmar-teste') === 'sim';
  if (/[?&]zerar\b/.test(location.search)) localStorage.removeItem(CHAVE);
  const hoje = new Date();
  const mes = hoje.getFullYear() + '-' + String(hoje.getMonth() + 1).padStart(2, '0');
  let DOCS = JSON.parse(localStorage.getItem(CHAVE) || 'null');
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const subs = { col: [], doc: {} };
  const salvar = () => localStorage.setItem(CHAVE, JSON.stringify(DOCS));
  const avisar = () => setTimeout(() => {
    const docs = Object.keys(DOCS).filter((k) => k.startsWith('lanc/')).map((k) => ({ id: k.slice(5), data: () => clone(DOCS[k]) }));
    subs.col.forEach((cb) => cb({ docs }));
    for (const id of Object.keys(subs.doc)) subs.doc[id].forEach((cb) => cb({ exists: !!DOCS[id], data: () => clone(DOCS[id]) }));
  }, 0);
  const gravar = (id, d) => { if (d == null) delete DOCS[id]; else DOCS[id] = clone(d); salvar(); avisar(); };
  const ref = (id) => ({
    set: async (d) => gravar(id, d),
    update: async (d) => { if (DOCS[id]) gravar(id, Object.assign(clone(DOCS[id]), clone(d))); },
    delete: async () => gravar(id, null),
    get: async () => ({ exists: !!DOCS[id], data: () => clone(DOCS[id]) }),
    onSnapshot(cb) { (subs.doc[id] = subs.doc[id] || []).push(cb); avisar(); return () => {}; },
  });
  const db = {
    collection: () => ({
      onSnapshot(cb) { subs.col.push(cb); avisar(); return () => {}; },
      doc: (id) => ref('lanc/' + id),
      add: async (d) => { const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); gravar('lanc/' + id, d); return { id }; },
    }),
    doc: (p) => ref(p),
  };

  function ditadoFalso() {
    const cb = { p: [], f: [], s: [] };
    return {
      onPartial: (f) => cb.p.push(f), onFinal: (f) => cb.f.push(f), onState: (f) => cb.s.push(f),
      start() { cb.s.forEach((f) => f({ state: 'listening' })); setTimeout(() => cb.f.forEach((f) => f({ text: localStorage.getItem('fala-teste') || '' })), 50); return Promise.resolve(); },
      stop() { cb.s.forEach((f) => f({ state: 'idle' })); return Promise.resolve(); },
    };
  }

  // IA de mentira: responde conforme o pedido
  const fetchReal = window.fetch.bind(window);
  window.fetch = async (url, op) => {
    if (!String(url).includes('openrouter.ai')) return fetchReal(url, op);
    await new Promise((ok) => setTimeout(ok, 300));
    if (localStorage.getItem('ia-fora')) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
    const corpo = JSON.parse(op.body);
    const pedido = corpo.messages.map((m) => (Array.isArray(m.content) ? m.content.map((x) => x.text || '').join(' ') : m.content)).join('\n');
    let resp;
    if (/Troque o prato/.test(pedido)) resp = { receita: { nome: 'Peixe assado com batata', congela: true, ing: [{ n: 'Peixe', q: 150, base: 'g' }, { id: 'sal', n: 'Sal', q: 1, base: 'g' }], preparo: ['Tempere o peixe.', 'Asse por 25 minutos.'] } };
    else if (/cupom fiscal/.test(pedido)) resp = { loja: 'Supermercados BH', dt: '2026-12-13', total: 61.3, itens: [
      { id: 'arroz', n: 'ARROZ TIO JOAO 5KG', q: 5000, base: 'g', preco: 26.9 }, { id: 'frango', n: 'FILE PEITO FGO KG', q: 1200, base: 'g', preco: 26.4 }, { n: 'CHOCOLATE AO LEITE', q: 1, base: 'un', preco: 8 }] };
    else if (/quanto tem em casa agora/.test(pedido)) resp = { itens: [{ id: 'arroz', n: 'Arroz', q: 4000, base: 'g' }, { id: 'cafe', n: 'Café', nivel: 'pouco' }, { n: 'Cúrcuma', nivel: 'muito' }] };
    else resp = { receitas: window.SEMENTE.receitas, plano: { semanas: window.SEMENTE.plano.semanas } };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '```json\n' + JSON.stringify(resp) + '\n```' } }] }), text: async () => '' };
  };

  function semear() {
    DOCS = {
      'feira/catalogo': { itens: window.SEMENTE.catalogo },
      'config/ajustes': { meta: { Mercado: 800 }, fixas: [
        { d: 'Aluguel', c: 'Moradia', v: 1000, dia: 5, f: 'Pix' },
        { d: 'Mercado (meta do mês)', c: 'Mercado', v: 800, dia: 28, f: 'Débito' }] },
    };
    DOCS['lanc/fixa-mercado'] = { t: 'saida', d: 'Mercado (meta do mês)', c: 'Mercado', v: 800, dt: mes + '-28', f: 'Débito', p: false, o: 'fixa', ts: 1 };
    salvar();
  }

  const script = document.createElement('script');
  script.src = 'testes/semente.js';
  const pronto = new Promise((ok) => { script.onload = () => { if (!DOCS) semear(); ok(db); }; });
  document.head.appendChild(script);
  window.gsNovoDitado = ditadoFalso;
  window.claude = { use: (n) => (n === 'db' ? pronto : n === 'dictation' ? Promise.resolve(ditadoFalso()) : Promise.resolve(null)) };
})();
