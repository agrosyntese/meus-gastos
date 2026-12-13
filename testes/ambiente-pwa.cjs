// Roda o pwa.js de verdade dentro do Node, com uma "nuvem" falsa em memória.
// Serve para testar o banco do app sem senha real e sem internet.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODIGO = fs.readFileSync(path.join(__dirname, '..', 'pwa.js'), 'utf8');
const espera = (ms = 30) => new Promise((ok) => setTimeout(ok, ms));

function novaNuvem() { return { docs: new Map(), versao: 0, token: '' }; }

// Proxy que aceita qualquer chamada/propriedade (DOM que o pwa.js toca sem precisar de verdade)
function qualquer() {
  const f = function () { return p; };
  const p = new Proxy(f, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : p), set: () => true, apply: () => p });
  return p;
}

async function criar({ senha = 'teste', nuvem = novaNuvem() } = {}) {
  const guardado = new Map([['gs-senha', JSON.stringify(senha)]]);
  const ouvintes = {};
  const fetchFalso = async (url, op) => {
    const fn = String(url).split('/rpc/')[1];
    const a = JSON.parse(op.body);
    const resp = (dados, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => dados, text: async () => JSON.stringify(dados) });
    if (nuvem.token && a.token !== nuvem.token) return resp({ message: 'senha' }, false);
    if (fn === 'gs_iniciar') { if (!nuvem.token) nuvem.token = a.token; return resp(true); }
    if (!nuvem.token) nuvem.token = a.token;
    if (fn === 'gs_ler') return resp([...nuvem.docs.values()].filter((d) => d.versao > (a.desde || 0)));
    if (fn === 'gs_salvar') { nuvem.versao++; nuvem.docs.set(a.p_id, { id: a.p_id, blob: a.p_blob, apagado: a.p_apagado, versao: nuvem.versao }); return resp(true); }
    return resp({ message: 'rpc desconhecida' }, false);
  };
  const doc = qualquer();
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Uint8Array, JSON, Date, Math, Promise, Object, Array, String, Error, Map,
    crypto: globalThis.crypto, btoa: globalThis.btoa, atob: globalThis.atob,
    localStorage: {
      getItem: (k) => (guardado.has(k) ? guardado.get(k) : null),
      setItem: (k, v) => guardado.set(k, String(v)),
      removeItem: (k) => guardado.delete(k),
    },
    fetch: fetchFalso,
    navigator: { onLine: true },
    document: new Proxy({}, { get: (_, k) => (k === 'readyState' ? 'complete' : k === 'visibilityState' ? 'visible' : k === 'getElementById' || k === 'querySelector' ? () => null : k === 'addEventListener' ? () => {} : doc) }),
    setInterval: () => 0,
    addEventListener: (ev, cb) => { (ouvintes[ev] = ouvintes[ev] || []).push(cb); },
    alert: () => {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(CODIGO, sandbox, { filename: 'pwa.js' });
  const db = await sandbox.claude.use('db');
  await espera(50);
  return {
    win: sandbox, db, nuvem, guardado,
    async sincronizar() { (ouvintes.online || []).forEach((cb) => cb()); for (let i = 0; i < 40; i++) { await espera(25); if ((guardado.get('gs-fila') || '[]') === '[]') break; } await espera(60); },
  };
}

module.exports = { criar, espera, novaNuvem };
