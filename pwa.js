// Meus gastos — app único (celular e computador).
// Faz o papel do banco: guarda cada lançamento CIFRADO com a sua senha numa base na nuvem (Supabase)
// e mantém uma cópia cifrada no aparelho para abrir sem internet. O que você muda num aparelho aparece no outro em segundos.
(function () {
  'use strict';
  const VERSAO = 12;
  const NUVEM = { url: 'https://ptsogcovvqqyteanqmrm.supabase.co', chave: 'sb_publishable_1G4wsVWxbz5pCUzLBtC9cw_83q3G0Hu' }; // chave pública (pode ficar à vista)
  const SAL = 'meus-gastos/v1';
  const K = { senha: 'gs-senha', fila: 'gs-fila', cache: 'gs-cache' };
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };
  const b64 = (u) => { let s = ''; u.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hex = (u) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

  // ---------- chave: da senha saem a chave de cifrar e o "token" que a nuvem confere ----------
  let AES = null, TOKEN = '';
  async function derivar(senha) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(SAL), iterations: 200000, hash: 'SHA-256' }, base, 512));
    return { aes: await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']), token: hex(bits.slice(32)) };
  }
  async function cifrar(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, AES, new TextEncoder().encode(JSON.stringify(obj))));
    return b64(iv) + '.' + b64(ct);
  }
  async function abrirBlob(blob) {
    const [iv, ct] = blob.split('.');
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, AES, unb64(ct))));
  }
  async function rpc(fn, args) {
    const r = await fetch(NUVEM.url + '/rest/v1/rpc/' + fn, {
      method: 'POST', cache: 'no-store',
      headers: { apikey: NUVEM.chave, Authorization: 'Bearer ' + NUVEM.chave, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!r.ok) { const t = await r.text(); const e = new Error(/senha/.test(t) ? 'senha' : 'nuvem ' + r.status); e.senha = /senha/.test(t); throw e; }
    return r.json();
  }

  // ---------- dados: o que está na nuvem + o que ainda não subiu ----------
  let DOCS = {};                      // id -> doc (decifrado), como está na nuvem
  let CACHE = ls.get(K.cache, { v: 0, b: {} }); // cópia cifrada da nuvem no aparelho: {v, b:{id: blob}}
  let FILA = ls.get(K.fila, []);      // mudanças ainda não salvas na nuvem: [{id, d (doc inteiro ou null = apagar), ts}]
  let ULTIMA = 0, ERRO = '';
  // hora da última mudança feita em qualquer aparelho (vai cifrada dentro de cada item, campo _em)
  let ALTERADO = CACHE.em || 0;
  const marcar = (t) => { if (+t > ALTERADO) { ALTERADO = +t; CACHE.em = ALTERADO; } };
  const colSubs = [], docSubs = {}; // docSubs: id -> [callback]
  const ultimoVisto = new WeakMap(); // callback -> último valor (JSON) que ele recebeu
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function vista() {
    const v = clone(DOCS);
    for (const f of FILA) { if (f.d == null) delete v[f.id]; else v[f.id] = clone(f.d); }
    return v;
  }
  function emitir() {
    const v = vista();
    const docs = Object.keys(v).filter((k) => k.startsWith('lanc/')).map((k) => ({ id: k.slice(5), data: () => v[k] }));
    colSubs.forEach((cb) => { try { cb({ docs }); } catch (e) { console.error(e); } });
    for (const id of Object.keys(docSubs)) {
      const d = v[id] || null;
      const j = JSON.stringify(d);
      docSubs[id].forEach((cb) => {
        if (ultimoVisto.get(cb) === j) return; // nada mudou neste doc: não avisa (evita redesenhar a tela à toa)
        ultimoVisto.set(cb, j);
        try { cb({ exists: !!d, data: () => clone(d) }); } catch (e) { console.error(e); }
      });
    }
    status();
  }
  function anotar(id, novo) {
    FILA = FILA.filter((f) => f.id !== id);
    FILA.push({ id, d: novo == null ? null : clone(novo), ts: Date.now() });
    ls.set(K.fila, FILA);
    setTimeout(emitir, 0);
    sincronizar();
  }
  const atual = (id) => vista()[id] || null;

  let rodando = null;
  // resolve (true) depois da primeira leitura da nuvem que deu certo: quem vai gravar algo na abertura espera por ela
  let primeiraOk;
  window.gsSincronizou = new Promise((ok) => { primeiraOk = ok; });
  function sincronizar() {
    if (!TOKEN) return Promise.resolve();
    if (rodando) { rodando.denovo = true; return rodando; }
    rodando = (async () => {
      try {
        // 1) sobe o que foi mudado aqui
        while (FILA.length) {
          const f = FILA[0];
          await rpc('gs_salvar', { token: TOKEN, p_id: f.id, p_blob: await cifrar(f.d == null ? { _em: f.ts } : Object.assign(clone(f.d), { _em: f.ts })), p_apagado: f.d == null });
          marcar(f.ts); ls.set(K.cache, CACHE);
          FILA.shift(); ls.set(K.fila, FILA);
        }
        // 2) desce o que mudou em outro aparelho
        const linhas = await rpc('gs_ler', { token: TOKEN, desde: CACHE.v || 0 });
        let mudou = false;
        for (const l of linhas) {
          if (l.apagado) { delete DOCS[l.id]; delete CACHE.b[l.id]; try { marcar((await abrirBlob(l.blob))._em || 0); } catch (_) {} }
          else { try { DOCS[l.id] = await abrirBlob(l.blob); CACHE.b[l.id] = l.blob; marcar(DOCS[l.id]._em || 0); } catch (_) { continue; } }
          CACHE.v = Math.max(CACHE.v || 0, +l.versao); mudou = true;
        }
        if (mudou) { ls.set(K.cache, CACHE); }
        ERRO = ''; ULTIMA = Date.now();
        if (mudou) emitir(); else status();
        primeiraOk(true);
      } catch (e) {
        ERRO = e.senha ? 'senha' : (navigator.onLine ? 'Não consegui falar com a nuvem agora.' : 'Sem internet.');
        status();
        if (e.senha) { ls.del(K.senha); gate('A senha mudou. Digite a nova.'); }
      } finally {
        const de = rodando && rodando.denovo; rodando = null;
        if (de) sincronizar();
      }
    })();
    return rodando;
  }

  // ---------- o "banco" que a página usa ----------
  const docRef = (id) => ({
    set: async (d) => anotar(id, d),
    update: async (d) => { const a = atual(id); if (a) anotar(id, Object.assign(clone(a), clone(d))); },
    delete: async () => anotar(id, null),
    get: async () => { const a = atual(id); return { exists: !!a, data: () => a }; },
    onSnapshot(cb) { (docSubs[id] = docSubs[id] || []).push(cb); setTimeout(emitir, 0); return () => { docSubs[id] = docSubs[id].filter((x) => x !== cb); }; },
  });
  const db = {
    collection: () => ({
      onSnapshot(cb) { colSubs.push(cb); setTimeout(emitir, 0); return () => {}; },
      doc: (id) => docRef('lanc/' + id),
      add: async (d) => { const id = 'm' + uid(); anotar('lanc/' + id, d); return { id }; },
    }),
    doc: (p) => docRef(p),
  };
  let liberar;
  const pronto = new Promise((ok) => { liberar = ok; });

  // ---------- microfone: reconhecimento de voz do próprio navegador ----------
  function ditado() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      return {
        onPartial() {}, onFinal() {}, onState() {},
        start() {
          const t = document.getElementById('txt'); if (t) t.focus();
          aviso('Este navegador não tem voz para apps. Toque no microfone do TECLADO e fale.');
          const e = new Error('sem voz'); e.code = 'dismissed'; return Promise.reject(e);
        },
        stop() { return Promise.resolve(); },
      };
    }
    const cbs = { p: [], f: [], s: [] };
    const fire = (k, v) => cbs[k].forEach((cb) => { try { cb(v); } catch (e) { console.error(e); } });
    let rec = null, fimOk = null, parando = false;
    return {
      onPartial(cb) { cbs.p.push(cb); }, onFinal(cb) { cbs.f.push(cb); }, onState(cb) { cbs.s.push(cb); },
      start() {
        return new Promise((ok, falha) => {
          parando = false;
          rec = new SR(); rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true;
          let comecou = false;
          rec.onstart = () => { comecou = true; fire('s', { state: 'listening' }); ok(); };
          rec.onresult = (e) => {
            let inter = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const t = e.results[i][0].transcript;
              if (e.results[i].isFinal) fire('f', { text: t.trim() }); else inter += t;
            }
            fire('p', { text: inter.trim() });
          };
          rec.onerror = (e) => {
            if (!comecou) { const err = new Error(e.error); err.code = (e.error === 'not-allowed' || e.error === 'service-not-allowed') ? 'not_granted' : 'dismissed'; falha(err); }
          };
          rec.onend = () => {
            if (!parando && comecou) { try { rec.start(); return; } catch (_) {} }
            fire('s', { state: 'idle', reason: parando ? 'stopped' : 'ended' });
            if (fimOk) { fimOk(); fimOk = null; }
          };
          try { rec.start(); } catch (err) { falha(err); }
        });
      },
      stop() { parando = true; return new Promise((ok) => { fimOk = ok; try { rec && rec.stop(); } catch (_) { ok(); } setTimeout(ok, 2500); }); },
    };
  }
  const DITADO = ditado();
  window.gsNovoDitado = ditado; // microfone próprio para outras partes (ex.: a feira), sem misturar com o dos gastos
  window.claude = { use: (n) => (n === 'db' ? pronto : n === 'dictation' ? Promise.resolve(DITADO) : Promise.resolve(null)) };

  // ---------- tela da senha e aviso de sincronização ----------
  const css = document.createElement('style');
  css.textContent = `
  .tab[data-t=mail],#celBox{display:none!important}
  #gs-gate{position:fixed;inset:0;z-index:50;background:#00463c;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font:16px/1.5 Inter,system-ui,sans-serif}
  #gs-gate form{width:100%;max-width:360px;display:grid;gap:12px}
  #gs-gate h1{font:700 30px/1.1 "Inter Tight",Inter,sans-serif;margin:0}
  #gs-gate p{margin:0;color:#ffffffcc;font-size:15px}
  #gs-gate input{font:inherit;font-size:18px;padding:13px 14px;border-radius:10px;border:0;color:#14211d;background:#fff}
  #gs-gate button{font:inherit;font-weight:600;padding:13px;border-radius:10px;border:0;background:#e6f5c8;color:#00463c}
  #gs-gate .err{color:#ffb4a6;min-height:1.5em}
`;
  document.head.appendChild(css);

  function gate(msg) {
    let g = document.getElementById('gs-gate');
    if (!g) {
      g = document.createElement('div');
      g.id = 'gs-gate';
      g.innerHTML = '<form autocomplete="on"><h1>Meus gastos</h1><p>Digite a senha para abrir seus dados.</p>' +
        '<input type="text" name="username" value="meus-gastos" autocomplete="username" hidden>' +
        '<input id="gs-senha" type="password" autocomplete="current-password" placeholder="Senha" aria-label="Senha">' +
        '<button type="submit">Abrir</button><p class="err" id="gs-err"></p></form>';
      document.body.appendChild(g);
      g.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const s = document.getElementById('gs-senha').value;
        if (!s) return;
        document.getElementById('gs-err').textContent = 'Abrindo…';
        try { await abrir(s); g.remove(); } catch (err) { document.getElementById('gs-err').textContent = err.message; }
      };
    }
    document.getElementById('gs-err').textContent = msg || '';
    setTimeout(() => document.getElementById('gs-senha').focus(), 50);
  }
  async function abrir(senha) {
    const k = await derivar(senha);
    const tinhaCache = Object.keys(CACHE.b || {}).length > 0;
    AES = k.aes;
    if (tinhaCache) {
      // confere a senha abrindo a cópia do aparelho (funciona sem internet)
      const ids = Object.keys(CACHE.b);
      try { await abrirBlob(CACHE.b[ids[0]]); } catch (_) { AES = null; throw new Error('Senha não confere.'); }
      for (const id of ids) { try { DOCS[id] = await abrirBlob(CACHE.b[id]); marcar(DOCS[id]._em || 0); } catch (_) {} }
    } else {
      try { await rpc('gs_ler', { token: k.token, desde: 0 }); }
      catch (e) { AES = null; throw new Error(e.senha ? 'Senha não confere.' : 'Sem conexão com a nuvem. Abra uma vez com internet.'); }
    }
    TOKEN = k.token;
    ls.set(K.senha, senha);
    liberar(db);
    emitir();
    sincronizar();
  }
  function status() {
    let el = document.getElementById('gs-info');
    const nav = document.querySelector('.tabs');
    if (!el && nav) { el = document.createElement('p'); el.id = 'gs-info'; nav.parentNode.insertBefore(el, nav.nextSibling); }
    if (!el) return;
    const n = FILA.length;
    const quando = (ms) => { const d = new Date(ms), hoje = new Date(), ontem = new Date(Date.now() - 864e5); const h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      return d.toDateString() === hoje.toDateString() ? 'hoje às ' + h : d.toDateString() === ontem.toDateString() ? 'ontem às ' + h : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' às ' + h; };
    const ult = Math.max(ALTERADO, ...FILA.map((f) => f.ts));
    const alt = ult ? 'última alteração ' + quando(ult) : '';
    let t;
    if (ERRO && ERRO !== 'senha') t = '⚠ ' + ERRO + (n ? ' ' + n + (n > 1 ? ' mudanças ficam guardadas aqui' : ' mudança fica guardada aqui') + ' e sobem quando voltar.' : ' Mostrando a última cópia guardada.');
    else if (n) t = 'Salvando ' + n + (n > 1 ? ' mudanças…' : ' mudança…');
    else if (ULTIMA) t = '<span class="dotok">●</span> Tudo salvo' + (alt ? ' · ' + alt : '');
    else t = 'Abrindo…';
    el.innerHTML = t + ' <span class="ver">· v' + VERSAO + '</span>';
    el.className = ERRO && ERRO !== 'senha' ? 'alerta' : '';
  }
  function aviso(t) { const el = document.getElementById('toast'); if (!el) return alert(t); el.textContent = t; el.classList.add('on'); clearTimeout(aviso.h); aviso.h = setTimeout(() => el.classList.remove('on'), 3500); }

  // ---------- começo ----------
  function iniciar() {
    const s = ls.get(K.senha, '');
    if (s) abrir(s).catch((e) => gate(e.message));
    else gate('');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  // confere a nuvem a cada poucos segundos com o app aberto, e na hora em que você volta para ele
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
  addEventListener('online', () => sincronizar());
})();
