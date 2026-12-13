// Feira — a aba "Feira" do app (só no celular/PC, onde o pwa.js dá microfone próprio).
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.gsNovoDitado || !window.FeiraLogica) return;
  const L = window.FeiraLogica;
  const $ = (id) => document.getElementById(id);
  const app = () => window.gsApp || {};
  const toast = (t) => (app().toast ? app().toast(t) : alert(t));
  const brl = (v) => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const hoje = () => L.hojeISO();
  const dataBR = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '');
  const slug = (n) => L.normalizar(n).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  const MODELOS_PADRAO = ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'openrouter/free'];
  const NIVEIS = [['muito', 'Tem bastante'], ['pouco', 'Pouco'], ['acabou', 'Acabou']];
  const DOCS = { catalogo: 'feira/catalogo', casa: 'feira/casa', receitas: 'feira/receitas', plano: 'feira/plano', lista: 'feira/lista', historico: 'feira/historico', cfg: 'config/feira', ajustes: 'config/ajustes' };

  let db = null, col = null;
  const E = { catalogo: { itens: [] }, casa: { itens: {} }, receitas: { lista: [] }, plano: null, lista: null, historico: { contagens: [], compras: [] }, cfg: null, ajustes: null, lanc: [] };
  let parte = 'casa';
  let rasc = null;          // rascunho da contagem do "Em casa"
  let ocupado = false;

  const cat = () => (E.catalogo && E.catalogo.itens) || [];
  const itemDe = (id) => cat().find((i) => i.id === id);
  function ia() {
    const c = E.cfg;
    if (!c || !c.chave || !window.FeiraIA) return null;
    return window.FeiraIA.criar({ chave: c.chave, modelos: c.modelos && c.modelos.length ? c.modelos : MODELOS_PADRAO, logica: L });
  }
  const salvarDoc = (k, v) => db.doc(DOCS[k]).set(v);

  // ---------- quantidades ----------
  function fmtQ(q, base) {
    if (q == null || q === '') return '';
    const n = (x) => (Math.round(x * 100) / 100).toLocaleString('pt-BR');
    if (base === 'g') return q >= 1000 ? n(q / 1000) + ' kg' : n(q) + ' g';
    if (base === 'ml') return q >= 1000 ? n(q / 1000) + ' L' : n(q) + ' ml';
    return n(q) + ' un';
  }
  const unidades = (item) => {
    const u = item.base === 'g' ? ['kg', 'g'] : item.base === 'ml' ? ['L', 'ml'] : ['un'];
    if (item.emb) u.push('pacote');
    return u;
  };
  function campoQ(i, linha, item) {
    const u = linha.un || unidades(item)[0];
    let val = '';
    if (typeof linha.q === 'number') {
      val = u === 'kg' || u === 'L' ? linha.q / 1000 : u === 'pacote' ? linha.q / item.emb : linha.q;
      val = Math.round(val * 1000) / 1000;
    }
    return '<span class="fe-qc"><input class="fe-in fe-q" type="number" inputmode="decimal" min="0" step="any" data-i="' + i + '" data-k="q" value="' + val + '" aria-label="Quantidade de ' + esc(linha.n) + '">' +
      '<select class="fe-in fe-u" data-i="' + i + '" data-k="un" aria-label="Unidade">' + unidades(item).map((x) => '<option' + (x === u ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></span>';
  }
  const campoNivel = (i, linha) => '<select class="fe-in" data-i="' + i + '" data-k="nivel" aria-label="Quanto tem de ' + esc(linha.n) + '">' +
    NIVEIS.map(([v, t]) => '<option value="' + v + '"' + (linha.nivel === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>';

  // ---------- estilo ----------
  function estilo() {
    if ($('fe-css')) return;
    const s = document.createElement('style');
    s.id = 'fe-css';
    s.textContent = [
      '.fe-chips{display:flex;gap:6px;flex-wrap:wrap;margin:2px 0 14px}.fe-chips .chip{min-height:40px;padding:6px 14px}',
      '.fe-in{border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:16px;background:#fff;color:var(--ink);min-height:44px}',
      '.fe-q{width:90px}.fe-qc{display:inline-flex;gap:4px}',
      '.fe-bar{display:flex;gap:8px;align-items:stretch}.fe-bar textarea{flex:1;min-height:64px;border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--soft);font-size:16px;resize:vertical}',
      '.fe-bar .mic{min-height:52px}',
      '.fe-acts{display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:12px}.fe-acts .btn{min-height:44px}',
      '.fe-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid var(--line)}',
      '.fe-row .nm{flex:1 1 120px;font-weight:600}.fe-row select.fe-in{max-width:150px}.fe-row .nm small{display:block;font-weight:400;color:var(--mut);font-size:13px}',
      '.fe-x{border:0;background:none;font-size:20px;color:var(--mut);min-width:44px;min-height:44px}',
      '.fe-tag{font-size:12px;font-weight:600;padding:2px 9px;border-radius:10px;background:var(--soft);color:var(--mut);white-space:nowrap}',
      '.fe-tag.pouco{background:#fff1d6;color:#8a5a00}.fe-tag.acabou{background:#ffe1db;color:var(--coralink)}.fe-tag.muito{background:var(--lime);color:var(--g)}',
      '.fe-tag.congelador{background:#e3eefc;color:#1d4f91}.fe-tag.geladeira{background:var(--lime);color:var(--g)}',
      '.fe-warn{background:#fff6e8;border:1px solid #f3d9a8;border-radius:10px;padding:10px 12px;font-size:14px;margin-top:10px}',
      '.fe-novo{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;width:100%}',
      '.fe-grupo{font-size:13px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 2px}',
      '.fe-cfg label{display:block;font-size:14px;color:var(--mut);margin-top:10px}.fe-cfg .fe-in{width:100%;margin-top:4px}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---------- desenho ----------
  const PARTES = [['casa', 'Em casa'], ['cardapio', 'Cardápio'], ['lista', 'Lista'], ['precos', 'Preços']];
  function desenhar() {
    const sec = $('t-feira');
    if (!sec || sec.hidden) return;
    const foco = document.activeElement && document.activeElement.id;
    const corpo = parte === 'casa' ? htmlCasa() : parte === 'cardapio' ? htmlCardapio() : parte === 'lista' ? htmlLista() : htmlPrecos();
    sec.innerHTML = '<div class="fe-chips" role="tablist">' + PARTES.map(([k, t]) => '<button class="chip' + (k === parte ? ' on' : '') + '" data-parte="' + k + '" role="tab" aria-selected="' + (k === parte) + '">' + t + '</button>').join('') + '</div>' + corpo;
    if (foco && $(foco)) $(foco).focus();
  }

  // ---------- Em casa ----------
  function htmlCasa() {
    const ult = (E.casa && E.casa.dt) ? 'última contagem ' + dataBR(E.casa.dt) : 'nenhuma contagem ainda';
    let h = '<div class="card"><div class="ch"><h3>O que tem em casa</h3><span class="sub" style="margin:0">' + ult + '</span></div>' +
      '<p class="sub">Fale ou escreva do jeito que vier: "dois pacotes de arroz, meio quilo de feijão, café tá pouco, acabou o óleo".</p>' +
      '<div class="fe-bar"><textarea id="feTxt" aria-label="O que tem em casa">' + esc(rasc ? rasc.texto : '') + '</textarea>' +
      '<button class="mic" id="feMic" aria-label="Falar o que tem em casa"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button></div>' +
      '<div class="fe-acts"><button class="btn pri" id="feLer">Entender</button></div>';
    if (rasc) h += htmlRascunho();
    h += '</div>' + htmlEmCasa();
    return h;
  }

  function htmlRascunho() {
    let h = '<h3 style="margin-top:16px">Confira antes de salvar</h3>';
    rasc.linhas.forEach((l, i) => {
      const item = itemDe(l.id) || l;
      const ctl = item.modo === 'nivel' ? campoNivel(i, l) : campoQ(i, l, item);
      h += '<div class="fe-row"><span class="nm">' + esc(l.n) + (l.texto ? '<small>você disse: "' + esc(l.texto) + '"' + (l.q == null && item.modo !== 'nivel' ? ' — diga a quantidade' : '') + '</small>' : '') + '</span>' + ctl +
        '<button class="fe-x" data-del="' + i + '" aria-label="Tirar ' + esc(l.n) + '">×</button></div>';
    });
    rasc.novos.forEach((nv, i) => {
      h += '<div class="fe-row"><span class="nm">Novo no catálogo<small>você disse: "' + esc(nv.texto) + '"</small></span>' +
        '<div class="fe-novo">' +
        '<input class="fe-in" data-n="' + i + '" data-k="n" value="' + esc(nv.n) + '" aria-label="Nome do item">' +
        '<select class="fe-in" data-n="' + i + '" data-k="modo" aria-label="Como contar"><option value="qtd"' + (nv.modo === 'qtd' ? ' selected' : '') + '>Conta por quantidade</option><option value="nivel"' + (nv.modo === 'nivel' ? ' selected' : '') + '>Muito/pouco/acabou</option></select>' +
        (nv.modo === 'nivel' ? campoNivel('n' + i, nv).replace(/data-i="n(\d+)"/, 'data-n="$1"') :
          '<input class="fe-in" type="number" inputmode="decimal" min="0" step="any" data-n="' + i + '" data-k="q" value="' + (nv.qd == null ? '' : nv.qd) + '" aria-label="Quantidade">' +
          '<select class="fe-in" data-n="' + i + '" data-k="un" aria-label="Unidade">' + ['kg', 'g', 'L', 'ml', 'un'].map((u) => '<option' + (nv.un === u ? ' selected' : '') + '>' + u + '</option>').join('') + '</select>') +
        '<select class="fe-in" data-n="' + i + '" data-k="onde" aria-label="Onde compro"><option value="mercado"' + (nv.onde !== 'online' ? ' selected' : '') + '>Compro no mercado</option><option value="online"' + (nv.onde === 'online' ? ' selected' : '') + '>Compro online</option></select>' +
        '<select class="fe-in" data-n="' + i + '" data-k="ciclo" aria-label="Quando compro"><option value="mes"' + (nv.ciclo !== 'semana' ? ' selected' : '') + '>Compra do mês</option><option value="semana"' + (nv.ciclo === 'semana' ? ' selected' : '') + '>Fresco da semana</option></select>' +
        '</div><button class="fe-x" data-deln="' + i + '" aria-label="Não adicionar">×</button></div>';
    });
    if (!rasc.linhas.length && !rasc.novos.length) h += '<p class="sub">Não entendi nenhum item. Tente falar de novo.</p>';
    if (rasc.aviso) h += '<div class="fe-warn">' + esc(rasc.aviso) + '</div>';
    h += '<div class="fe-acts"><button class="btn" id="feDescartar">Descartar</button><button class="btn pri" id="feSalvarCasa"' + (rasc.linhas.length || rasc.novos.length ? '' : ' disabled') + '>Salvar contagem</button></div>';
    return h;
  }

  function htmlEmCasa() {
    const itens = (E.casa && E.casa.itens) || {};
    const ids = Object.keys(itens).filter((id) => itemDe(id));
    if (!ids.length) return '<div class="card"><h3>Em casa agora</h3><p class="sub" style="margin-top:8px">Ainda vazio. Fale o que tem na despensa e na geladeira.</p></div>';
    const grupos = {};
    ids.forEach((id) => { const it = itemDe(id); (grupos[it.cat || 'outros'] = grupos[it.cat || 'outros'] || []).push(it); });
    let h = '<div class="card"><h3>Em casa agora</h3>';
    Object.keys(grupos).sort((a, b) => a.localeCompare(b, 'pt')).forEach((g) => {
      h += '<div class="fe-grupo">' + esc(g) + '</div>';
      grupos[g].sort((a, b) => a.n.localeCompare(b.n, 'pt')).forEach((it) => {
        const v = itens[it.id];
        const val = v.nivel ? '<span class="fe-tag ' + v.nivel + '">' + NIVEIS.find((x) => x[0] === v.nivel)[1] + '</span>' : '<span>' + fmtQ(v.q, it.base) + '</span>';
        h += '<div class="fe-row"><span class="nm">' + esc(it.n) + '</span>' + val + '</div>';
      });
    });
    return h + '</div>';
  }

  // "comprei cúrcuma" → "Cúrcuma"
  function nomeLimpo(t) {
    let s = String(t || '').trim(), antes;
    do { antes = s; s = s.replace(/^(comprei|compramos|tenho|temos|tem|t[aá]|est[aá]|uns|umas|um|uma|os|as|o|a|de|do|da|mais|e)\s+/i, ''); } while (s !== antes);
    return s.replace(/^./, (c) => c.toUpperCase());
  }

  async function entender() {
    const texto = $('feTxt').value.trim();
    if (!texto) { toast('Fale ou escreva o que tem em casa.'); return; }
    const r = L.lerFala(texto, cat());
    rasc = { texto, linhas: [], novos: [], aviso: '' };
    for (const it of r.itens) { const item = itemDe(it.id); rasc.linhas.push({ id: it.id, n: item.n, q: it.q, nivel: it.nivel || (item.modo === 'nivel' ? 'muito' : undefined) }); }
    for (const t of r.semUnidade) { const item = L.acharItem(t, cat()); rasc.linhas.push({ id: item.id, n: item.n, q: null, texto: t, nivel: item.modo === 'nivel' ? 'muito' : undefined }); }
    const novo = (n, t, extra) => Object.assign({ n: nomeLimpo(n), texto: t, modo: 'qtd', un: 'kg', onde: 'mercado', ciclo: 'mes', nivel: 'muito' }, extra || {});
    if (r.desconhecidos.length) {
      const cliente = ia();
      if (cliente) {
        desenhar();
        try {
          const lidos = await cliente.lerSobra(r.desconhecidos.join(', '), cat());
          for (const x of lidos) {
            const item = (x.id && itemDe(x.id)) || L.acharItem(x.n || '', cat());
            if (item) rasc.linhas.push({ id: item.id, n: item.n, q: typeof x.q === 'number' && x.base === item.base ? x.q : null, nivel: x.nivel || (item.modo === 'nivel' ? 'muito' : undefined), texto: x.n });
            else rasc.novos.push(novo(x.n || 'Item', x.n || '', x.nivel ? { modo: 'nivel', nivel: x.nivel } : { qd: x.q != null ? (x.base === 'g' && x.q >= 1000 ? x.q / 1000 : x.q) : null, un: x.base === 'g' ? (x.q >= 1000 ? 'kg' : 'g') : x.base === 'ml' ? 'ml' : 'un' }));
          }
        } catch (e) {
          rasc.aviso = e.message + ' Os trechos que não entendi ficaram abaixo para você completar.';
          r.desconhecidos.forEach((t) => rasc.novos.push(novo(t, t)));
        }
      } else r.desconhecidos.forEach((t) => rasc.novos.push(novo(t, t)));
    }
    desenhar();
  }

  async function salvarCasa() {
    if (ocupado) return;
    for (const l of rasc.linhas) {
      const item = itemDe(l.id);
      if (item.modo !== 'nivel' && typeof l.q !== 'number') { toast('Falta a quantidade de ' + item.n + '.'); return; }
    }
    for (const nv of rasc.novos) {
      if (!String(nv.n || '').trim()) { toast('Dê um nome ao item novo.'); return; }
      if (nv.modo === 'qtd' && !(+nv.qd >= 0 && nv.qd !== '' && nv.qd != null)) { toast('Falta a quantidade de ' + nv.n + '.'); return; }
    }
    ocupado = true;
    try {
      const catalogo = clone(cat());
      const contados = {};
      for (const nv of rasc.novos) {
        let id = slug(nv.n), k = 2;
        while (catalogo.some((i) => i.id === id)) id = slug(nv.n) + '-' + k++;
        const base = nv.modo === 'nivel' ? 'g' : nv.un === 'L' || nv.un === 'ml' ? 'ml' : nv.un === 'un' ? 'un' : 'g';
        const item = { id, n: nv.n.trim().replace(/^./, (c) => c.toUpperCase()), base, modo: nv.modo, onde: nv.onde, ciclo: nv.ciclo, cat: nv.modo === 'nivel' ? 'temperos' : 'outros' };
        catalogo.push(item);
        contados[id] = nv.modo === 'nivel' ? { nivel: nv.nivel || 'muito' } : L.paraBase(+nv.qd, nv.un, item) || { q: 0 };
      }
      for (const l of rasc.linhas) {
        const item = itemDe(l.id);
        contados[l.id] = item.modo === 'nivel' ? { nivel: l.nivel || 'muito' } : { q: l.q };
      }
      if (rasc.novos.length) await salvarDoc('catalogo', { itens: catalogo });
      const casa = { dt: hoje(), itens: Object.assign({}, clone((E.casa && E.casa.itens) || {}), contados) };
      await salvarDoc('casa', casa);
      const h = clone(E.historico) || { contagens: [], compras: [] };
      h.contagens = h.contagens || [];
      const mesmoDia = h.contagens.find((c) => c.dt === casa.dt);
      if (mesmoDia) Object.assign(mesmoDia.itens, contados); else h.contagens.push({ dt: casa.dt, itens: contados });
      await salvarDoc('historico', h);
      rasc = null;
      toast('Contagem salva.');
    } catch (e) { toast('Não consegui salvar.'); }
    finally { ocupado = false; desenhar(); }
  }

  // ---------- partes das próximas etapas ----------
  function htmlCardapio() { return '<div class="card"><h3>Cardápio</h3><p class="sub">Em construção.</p></div>'; }
  function htmlLista() { return '<div class="card"><h3>Lista</h3><p class="sub">Em construção.</p></div>'; }
  function htmlPrecos() { return '<div class="card"><h3>Preços</h3><p class="sub">Em construção.</p></div>'; }

  // ---------- Ajustes: chave da IA ----------
  function cartaoAjustes() {
    const grid = $('t-cfg') && $('t-cfg').querySelector('.grid2');
    if (!grid) return;
    let c = $('feCfg');
    if (!c) {
      c = document.createElement('div');
      c.className = 'card fe-cfg';
      c.id = 'feCfg';
      grid.appendChild(c);
      c.addEventListener('click', (e) => { if (e.target.id === 'feCfgOk') salvarAjustes(); });
    }
    const tem = !!(E.cfg && E.cfg.chave);
    const mods = (E.cfg && E.cfg.modelos && E.cfg.modelos.length ? E.cfg.modelos : MODELOS_PADRAO).join('\n');
    c.innerHTML = '<h2>Feira (IA)</h2><p class="sub">A IA gratuita do OpenRouter monta o cardápio e as receitas da aba Feira. Crie uma conta em openrouter.ai, gere uma chave (Keys) e cole aqui. Ela fica guardada cifrada com a sua senha. Para a IA só vão dados de comida.</p>' +
      '<label>Chave do OpenRouter<input class="fe-in" id="feChave" type="password" autocomplete="off" placeholder="' + (tem ? 'chave salva — cole outra para trocar' : 'cole a chave aqui') + '"></label>' +
      '<label>Modelos gratuitos (um por linha; o primeiro é o principal, os outros são reserva)<textarea class="fe-in" id="feMod" rows="3">' + esc(mods) + '</textarea></label>' +
      '<div class="fe-acts"><span class="sub" id="feCfgMsg" style="margin:0">' + (tem ? 'Chave salva.' : 'Sem chave: dá para usar a feira, mas a IA não monta cardápio.') + '</span><button class="btn pri" id="feCfgOk">Salvar</button></div>';
  }
  async function salvarAjustes() {
    const chave = $('feChave').value.trim() || (E.cfg && E.cfg.chave) || '';
    const modelos = $('feMod').value.split('\n').map((s) => s.trim()).filter(Boolean);
    try { await salvarDoc('cfg', { chave, modelos }); toast(chave ? 'Chave da IA salva.' : 'Ajustes da feira salvos.'); }
    catch (_) { toast('Não consegui salvar.'); }
  }

  // ---------- eventos ----------
  function ligar() {
    const sec = $('t-feira');
    sec.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.parte) { parte = b.dataset.parte; desenhar(); return; }
      if (b.id === 'feLer') return entender();
      if (b.id === 'feMic') return microfone(b);
      if (b.id === 'feDescartar') { rasc = null; desenhar(); return; }
      if (b.id === 'feSalvarCasa') return salvarCasa();
      if (b.dataset.del != null) { rasc.linhas.splice(+b.dataset.del, 1); desenhar(); return; }
      if (b.dataset.deln != null) { rasc.novos.splice(+b.dataset.deln, 1); desenhar(); return; }
      if (window.FeiraTela._clique) window.FeiraTela._clique(b, e);
    });
    sec.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.i != null && rasc) {
        const l = rasc.linhas[+t.dataset.i], item = itemDe(l.id);
        if (t.dataset.k === 'nivel') l.nivel = t.value;
        else {
          const row = t.closest('.fe-row');
          const q = row.querySelector('[data-k="q"]').value, un = row.querySelector('[data-k="un"]').value;
          l.un = un;
          const b = q === '' ? null : L.paraBase(+String(q).replace(',', '.'), un, item);
          l.q = b ? b.q : null;
        }
        return;
      }
      if (t.dataset.n != null && rasc) {
        const nv = rasc.novos[+t.dataset.n];
        const k = t.dataset.k === 'nivel' ? 'nivel' : t.dataset.k;
        nv[k === 'q' ? 'qd' : k] = k === 'q' ? (t.value === '' ? null : +String(t.value).replace(',', '.')) : t.value;
        if (k === 'modo') desenhar();
        return;
      }
      if (window.FeiraTela._mudou) window.FeiraTela._mudou(t, e);
    });
    sec.addEventListener('input', (e) => { if (e.target.id === 'feTxt') { rasc = rasc || null; } });
  }

  let ditado = null, baseFala = '';
  function microfone(btn) {
    if (!ditado) {
      ditado = window.gsNovoDitado();
      ditado.onPartial(({ text }) => { const t = $('feTxt') || $('feObj'); if (t) t.value = (baseFala + ' ' + text).trim(); });
      ditado.onFinal(({ text }) => { baseFala = (baseFala + ' ' + text).trim(); const t = $('feTxt') || $('feObj'); if (t) t.value = baseFala; });
      ditado.onState(({ state }) => { const b = $('feMic') || $('feObjMic'); if (b) b.classList.toggle('on', state === 'listening'); });
    }
    const alvo = $('feTxt') || $('feObj');
    if (btn.classList.contains('on')) { ditado.stop().then(() => { if (btn.id === 'feMic') entender(); }).catch(() => {}); return; }
    baseFala = alvo ? alvo.value.trim() : '';
    ditado.start().catch((e) => { if (e && e.code === 'not_granted') toast('Microfone não liberado. Dá para escrever.'); });
  }

  // ---------- começo ----------
  function iniciar() {
    estilo();
    const tab = document.querySelector('.tab[data-t="feira"]');
    if (tab) tab.hidden = false;
    ligar();
    window.claude.use('db').then((d) => {
      if (!d) return;
      db = d;
      col = d.collection('lanc');
      for (const [k, id] of Object.entries(DOCS)) {
        d.doc(id).onSnapshot((s) => {
          E[k] = s.exists ? s.data() : (k === 'catalogo' ? { itens: [] } : k === 'casa' ? { itens: {} } : k === 'receitas' ? { lista: [] } : k === 'historico' ? { contagens: [], compras: [] } : null);
          if (k === 'cfg') cartaoAjustes();
          if (!document.activeElement || !$('t-feira').contains(document.activeElement) || k !== 'casa') desenhar();
        });
      }
      col.onSnapshot((s) => { E.lanc = s.docs.map((x) => Object.assign({ id: x.id }, x.data() || {})); if (parte === 'lista') desenhar(); });
      cartaoAjustes();
    });
  }

  window.FeiraTela = {
    mostrar() { cartaoAjustes(); desenhar(); },
    estado: E, L, ia, salvarDoc, desenhar, esc, brl, fmtQ, toast, clone, hoje, dataBR, itemDe, cat, microfone,
    get db() { return db; }, get col() { return col; },
    get parte() { return parte; }, set parte(v) { parte = v; },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
