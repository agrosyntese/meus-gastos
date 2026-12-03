// Meus gastos no celular.
// Faz o papel do banco do artefato: lê os dados cifrados (dados.dat) com a senha,
// guarda no aparelho o que você lança ou muda, e manda isso ao artefato num link.
(function () {
  'use strict';
  const ARTEFATO = 'https://claude.ai/artifact/9ZAQemzvGQEnkzNKzjVgoH';
  const VERSAO = 3;
  const K = { senha: 'gs-senha', pend: 'gs-pend', env: 'gs-enviado' };
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function decifrar(pac, senha) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveKey']);
    const chave = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(pac.sal), iterations: pac.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(pac.iv) }, chave, b64(pac.dados));
    return JSON.parse(new TextDecoder().decode(claro));
  }
  async function buscar() {
    const r = await fetch('dados.dat', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  // ---------- dados: o que veio do artefato + o que foi mexido aqui ----------
  let BASE = null;            // {gerado, lanc:{id:doc}, cfg, rec:[uids]}
  let PEND = ls.get(K.pend, []); // [{u, k:'set'|'upd'|'del', p:'lanc/<id>'|'config/ajustes', d, ts}]
  const colSubs = [], cfgSubs = [];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

  function limparRecebidos() {
    const rec = new Set((BASE && BASE.rec) || []);
    const antes = PEND.length;
    PEND = PEND.filter((op) => !rec.has(op.u));
    if (PEND.length !== antes) ls.set(K.pend, PEND);
  }
  function vista() {
    const lanc = clone(BASE.lanc || {});
    let cfg = clone(BASE.cfg || null);
    for (const op of PEND) {
      if (op.p.startsWith('lanc/')) {
        const id = op.p.slice(5);
        if (op.k === 'del') delete lanc[id];
        else if (op.k === 'set') lanc[id] = clone(op.d);
        else if (lanc[id]) Object.assign(lanc[id], clone(op.d));
      } else if (op.p === 'config/ajustes') {
        if (op.k === 'set') cfg = clone(op.d); else cfg = Object.assign(cfg || {}, clone(op.d));
      }
    }
    return { lanc, cfg };
  }
  function emitir() {
    if (!BASE) return;
    const v = vista();
    const docs = Object.entries(v.lanc).map(([id, d]) => ({ id, data: () => d }));
    colSubs.forEach((cb) => { try { cb({ docs }); } catch (e) { console.error(e); } });
    cfgSubs.forEach((cb) => { try { cb({ exists: !!v.cfg, data: () => v.cfg }); } catch (e) { console.error(e); } });
    pintarBarra();
  }
  function anotar(k, p, d) {
    // junta mudanças seguidas no mesmo documento para o link ficar curto
    const novoAqui = p.startsWith('lanc/') && !(BASE.lanc || {})[p.slice(5)];
    const i = PEND.map((o) => o.p).lastIndexOf(p);
    const ult = i >= 0 ? PEND[i] : null;
    if (k === 'del' && novoAqui) PEND = PEND.filter((o) => o.p !== p);
    else if (ult && ult.k === 'set' && k === 'upd') { ult.d = Object.assign(ult.d, clone(d)); ult.ts = Date.now(); }
    else if (ult && ult.k !== 'del' && k === 'set') { PEND.splice(i, 1); PEND.push({ u: uid(), k, p, d: clone(d), ts: Date.now() }); }
    else PEND.push({ u: uid(), k, p, d: clone(d), ts: Date.now() });
    ls.set(K.pend, PEND);
    setTimeout(emitir, 0);
  }

  // ---------- o "banco" que a página usa ----------
  const docRef = (p) => ({
    set: async (d) => anotar('set', p, d),
    update: async (d) => anotar('upd', p, d),
    delete: async () => anotar('del', p),
    onSnapshot(cb) { cfgSubs.push(cb); setTimeout(emitir, 0); return () => {}; },
  });
  const db = {
    collection: () => ({
      onSnapshot(cb) { colSubs.push(cb); setTimeout(emitir, 0); return () => {}; },
      doc: (id) => docRef('lanc/' + id),
      add: async (d) => { const id = 'm' + uid(); anotar('set', 'lanc/' + id, d); return { id }; },
    }),
    doc: (p) => docRef(p),
  };
  let liberar;
  const pronto = new Promise((ok) => { liberar = ok; });
  // ---------- microfone: reconhecimento de voz do próprio navegador (Chrome no Android, Safari no iPhone) ----------
  function ditado() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      // navegador sem reconhecimento de voz: o botão continua aparecendo e leva ao microfone do teclado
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
            // o Chrome para sozinho depois de um silêncio: se você não tocou para parar, continua ouvindo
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
  window.claude = { use: (n) => (n === 'db' ? pronto : n === 'dictation' ? Promise.resolve(DITADO) : Promise.resolve(null)) };

  // ---------- tela da senha, barra de envio ----------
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
  #gs-bar{position:fixed;left:0;right:0;bottom:0;z-index:20;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px max(4vw,14px) calc(10px + env(safe-area-inset-bottom));background:#14211d;color:#fff;font:14px/1.4 Inter,system-ui,sans-serif;box-shadow:0 -4px 16px #0003}
  #gs-bar b{font-weight:600}
  #gs-bar .gs-b{display:flex;gap:8px}
  #gs-bar button,#gs-bar a{font:inherit;font-weight:600;border-radius:9px;padding:9px 12px;border:0;text-decoration:none;cursor:pointer}
  #gs-bar .pri{background:#e6f5c8;color:#00463c}
  #gs-bar .sec{background:transparent;color:#fff;border:1px solid #ffffff55}
  body.gs-tem-barra main{padding-bottom:90px}
  #gs-info{font-size:13px;color:var(--mut);padding:10px max(5vw,16px) 0}`;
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
    let pac;
    try { pac = await buscar(); } catch (_) { throw new Error(navigator.onLine ? 'Os dados ainda não foram publicados. Tente de novo mais tarde.' : 'Sem internet e sem dados guardados ainda. Abra uma vez com internet.'); }
    try { BASE = await decifrar(pac, senha); } catch (_) { throw new Error('Senha não confere.'); }
    ls.set(K.senha, senha);
    limparRecebidos();
    liberar(db);
    emitir();
    info();
  }
  function info() {
    let el = document.getElementById('gs-info');
    if (!el) { el = document.createElement('p'); el.id = 'gs-info'; const nav = document.querySelector('.tabs'); nav.parentNode.insertBefore(el, nav.nextSibling); }
    const g = BASE && BASE.gerado ? new Date(BASE.gerado) : null;
    el.textContent = g ? '[v' + VERSAO + '] Dados do artefato de ' + g.toLocaleDateString('pt-BR') + ' às ' + g.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '. O que você lança aqui aparece na hora e vai para o artefato quando você toca em "Enviar".' : '';
  }

  // código que o artefato entende: JSON em base64 (url)
  function codigo() {
    const ops = PEND.map((o) => ({ u: o.u, k: o.k, p: o.p, d: o.d }));
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ops }));
    let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return 'cel1.' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function pintarBarra() {
    let bar = document.getElementById('gs-bar');
    const n = PEND.length;
    document.body.classList.toggle('gs-tem-barra', n > 0);
    if (!n) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'gs-bar';
      bar.innerHTML = '<span id="gs-txt"></span><span class="gs-b"><button class="sec" id="gs-copy">Copiar código</button><a class="pri" id="gs-send" target="_blank" rel="noopener">Enviar ao artefato</a></span>';
      document.body.appendChild(bar);
      document.getElementById('gs-copy').onclick = async () => {
        try { await navigator.clipboard.writeText(codigo()); aviso('Código copiado. No artefato, cole em "Chegou do celular".'); }
        catch (_) { prompt('Copie este código e cole no artefato:', codigo()); }
      };
      document.getElementById('gs-send').onclick = (e) => {
        if (!navigator.onLine) { e.preventDefault(); aviso('Sem internet agora. Fica guardado aqui; envie quando tiver sinal.'); return; }
        const c = codigo();
        e.currentTarget.href = ARTEFATO + '#' + c;
        try { navigator.clipboard.writeText(c).catch(() => {}); } catch (_) {}
        ls.set(K.env, Date.now());
      };
    }
    const env = ls.get(K.env, 0);
    document.getElementById('gs-txt').innerHTML = '<b>' + n + (n > 1 ? ' mudanças' : ' mudança') + '</b> feitas no celular' + (env ? ' · já abriu o artefato; confirme lá' : ' ainda não foram para o artefato');
  }
  function aviso(t) { const el = document.getElementById('toast'); if (!el) return alert(t); el.textContent = t; el.classList.add('on'); clearTimeout(aviso.h); aviso.h = setTimeout(() => el.classList.remove('on'), 3200); }

  // ---------- começo ----------
  function iniciar() {
    const s = ls.get(K.senha, '');
    if (s) abrir(s).catch((e) => gate(e.message === 'Senha não confere.' ? 'A senha mudou. Digite a nova.' : e.message));
    else gate('');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  // volta ao app depois de enviar: confere se já chegou dado novo
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !BASE) return;
    try { const pac = await buscar(); const novo = await decifrar(pac, ls.get(K.senha, '')); if (novo.gerado !== BASE.gerado) { BASE = novo; limparRecebidos(); emitir(); info(); } } catch (_) {}
  });
})();
