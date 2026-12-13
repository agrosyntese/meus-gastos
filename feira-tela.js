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
  let ocupado = false; // gravando
  let pensando = false; // esperando a IA (não trava os outros botões)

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
    (NIVEIS.some(([v]) => v === linha.nivel) ? '' : '<option value="" selected>Quanto tem?</option>') +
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
      '.fe-novo{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;width:100%}.fe-mes{display:flex;flex-direction:column;gap:2px;max-width:120px}.fe-mes small{color:var(--mut);font-size:12px}.fe-ed .fe-mes{max-width:none;grid-column:1/-1;flex-direction:row;align-items:center;gap:8px}.fe-ed .fe-mes input{width:80px}.fe-ed{flex-wrap:nowrap;align-items:flex-start}.fe-ed .fe-novo{flex:1;min-width:0;grid-template-columns:1fr 1fr}.fe-ed .fe-novo>input{grid-column:1/-1}.fe-ed .fe-novo select.fe-in{max-width:none}.fe-ed .fe-qc{display:flex}.fe-ed .fe-qc .fe-q{flex:1;width:auto;min-width:0}.fe-ed .fe-qc .fe-u{flex:0 0 76px;max-width:none}',
      '#feCupomCard .fe-novo{grid-template-columns:1fr 1fr}#feCupomCard label.sub{margin:0;display:flex;flex-direction:column;gap:2px;min-width:0}#feCupomCard .fe-in{width:100%;max-width:none;box-sizing:border-box;min-width:0}#feCupomCard .fe-ed .fe-novo>input,#feCupomCard .fe-ed .fe-novo>select{grid-column:1/-1}',
      '.fe-dia{background:var(--bg,#f6f6f3);border-radius:12px;padding:4px 12px 8px;margin:6px 0 10px}' +
      '.fe-tit{font-weight:700;margin:12px 0 2px}' +
      '.fe-secao{display:flex;justify-content:space-between;border-bottom:2px solid var(--line);padding-bottom:4px;margin-top:18px}.fe-secao+.fe-row{border-top:0}' +
      '.fe-big{font-size:30px;font-weight:800;letter-spacing:-.02em;margin-top:6px}.fe-meta{display:grid;gap:4px;margin:0 0 6px}.fe-trilho{display:block;height:8px;background:var(--soft);border-radius:4px;overflow:hidden;margin-top:6px}.fe-trilho b{display:block;height:100%;border-radius:0 4px 4px 0}.fe-val{color:var(--mut);font-size:13px}' +
      '.fe-lin{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--line);padding:12px 0;font:inherit;color:inherit;min-height:48px;align-items:center;cursor:pointer}.fe-lt{display:flex;flex-direction:column;min-width:0}.fe-lt small,.fe-lv small{color:var(--mut);font-size:13px}.fe-lv{display:flex;align-items:center;gap:8px;white-space:nowrap}.fe-seta{color:var(--mut);font-size:12px;width:12px}.fe-bol{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px}' +
      '.fe-det{background:var(--soft);border-radius:10px;padding:4px 12px 10px;margin:0 0 8px}.fe-sub{padding:10px 0;min-height:44px}.fe-det .fe-lin:first-child{border-top:0}.fe-hl{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid var(--line);font-size:14px}.fe-hl:first-child{border-top:0}.fe-hl small{color:var(--mut)}.fe-hist{display:flex;gap:12px;align-items:center;justify-content:space-between}.fe-hist>div{flex:1}' +
      '.fe-cols{display:flex;gap:8px;align-items:flex-end;padding-top:6px}.fe-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;font:inherit;color:var(--mut);padding:4px 0;min-height:44px;cursor:pointer}.fe-col span{display:block;width:100%;max-width:44px;background:#9dc8f7;border-radius:4px 4px 0 0}.fe-col.on span{background:#257de0}.fe-col.on b{color:var(--ink)}.fe-col small{font-size:11px}.fe-col b{font-size:12px}',
      '.fe-grupo{font-size:13px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 2px}',
      '.fe-cfg label{display:block;font-size:14px;color:var(--mut);margin-top:10px}.fe-cfg .fe-in{width:100%;margin-top:4px}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---------- desenho ----------
  const PARTES = [['casa', 'Em casa'], ['cardapio', 'Cardápio'], ['lista', 'Lista'], ['precos', 'Preços']];
  function desenhar(guardar) {
    const sec = $('t-feira');
    if (!sec || sec.hidden) return;
    const foco = document.activeElement && document.activeElement.id;
    // redesenho por dado novo da nuvem: o que foi digitado e não salvo (fala, total pago, frete…) continua lá
    const digitado = {};
    if (guardar === true) sec.querySelectorAll('textarea[id], input[id]:not([type=checkbox]), select[id]').forEach((el) => { if (el.dataset.mexeu) digitado[el.id] = el.value; });
    const corpo = lendoCupom || cupom ? htmlCupom() : parte === 'casa' ? htmlCasa() : parte === 'cardapio' ? htmlCardapio() : parte === 'lista' ? htmlLista() : htmlPrecos();
    sec.innerHTML = '<div class="fe-chips" role="tablist">' + PARTES.map(([k, t]) => '<button class="chip' + (k === parte ? ' on' : '') + '" data-parte="' + k + '" role="tab" aria-selected="' + (k === parte) + '">' + t + '</button>').join('') + '</div>' + corpo;
    for (const [id, v] of Object.entries(digitado)) { const el = $(id); if (el) { el.value = v; el.dataset.mexeu = '1'; } }
    if (foco && $(foco)) $(foco).focus();
  }
  // marca campo mexido pela pessoa (só esses têm o valor guardado no redesenho)
  document.addEventListener('input', (e) => { if (e.target && e.target.id && $('t-feira') && $('t-feira').contains(e.target)) e.target.dataset.mexeu = '1'; }, true);
  document.addEventListener('change', (e) => { if (e.target && e.target.id && $('t-feira') && $('t-feira').contains(e.target)) e.target.dataset.mexeu = '1'; }, true);

  // ---------- Em casa ----------
  function htmlCasa() {
    const ult = (E.casa && E.casa.dt) ? 'última contagem ' + dataBR(E.casa.dt) : 'nenhuma contagem ainda';
    let h = '<div class="card"><div class="ch"><h3>O que tem em casa</h3><span class="sub" style="margin:0">' + ult + '</span></div>' +
      '<p class="sub">Fale ou escreva do jeito que vier: "dois pacotes de arroz, meio quilo de feijão, café tá pouco, acabou o óleo".</p>' +
      '<div class="fe-bar"><textarea id="feTxt" aria-label="O que tem em casa"></textarea>' +
      '<button class="mic" id="feMic" aria-label="Falar o que tem em casa"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button></div>' +
      '<div class="fe-acts"><button class="btn pri" id="feLer">Entender</button></div>';
    if (rasc) h += htmlRascunho();
    h += '</div>' + (rasc && rasc.editando ? '' : htmlEmCasa());
    return h;
  }

  function htmlRascunho() {
    let h = '<h3 style="margin-top:16px">' + (rasc.editando ? 'Editar o que tem em casa' : 'Confira antes de salvar') + '</h3>';
    if (rasc.editando) h += '<p class="sub">Mude a quantidade ou o nível, ou toque × para tirar o item da lista.</p>';
    else if (rasc.texto) h += '<p class="sub">Você disse: "' + esc(rasc.texto) + '"</p>';
    rasc.linhas.forEach((l, i) => {
      const item0 = itemDe(l.id) || l;
      const item = Object.assign({}, item0, { modo: modoDe(l) });
      const ctl = item.modo === 'nivel' ? campoNivel(i, l) : campoQ(i, l, item);
      if (rasc.editando) {
        // no Editar: dá para mudar o nome do item e o jeito de contar (quantidade ou muito/pouco/acabou)
        h += '<div class="fe-row fe-ed"><span class="fe-novo"><input class="fe-in" data-i="' + i + '" data-k="nome" value="' + esc(l.n) + '" aria-label="Nome do item">' +
          '<select class="fe-in" data-i="' + i + '" data-k="modo" aria-label="Como contar ' + esc(l.n) + '"><option value="qtd"' + (item.modo !== 'nivel' ? ' selected' : '') + '>Quantidade</option><option value="nivel"' + (item.modo === 'nivel' ? ' selected' : '') + '>Muito/pouco/acabou</option></select>' +
          ctl + campoMes('data-i="' + i + '" data-k="mes"', item0, l.mes) + '</span><button class="fe-x" data-del="' + i + '" aria-label="Tirar ' + esc(l.n) + '">×</button></div>';
        return;
      }
      h += '<div class="fe-row"><span class="nm">' + esc(l.n) + (l.texto ? '<small>você disse: "' + esc(l.texto) + '"' + (l.q == null && item.modo !== 'nivel' ? ' — diga a quantidade' : '') + '</small>' : '') + '</span>' + ctl +
        '<button class="fe-x" data-del="' + i + '" aria-label="Tirar ' + esc(l.n) + '">×</button></div>';
    });
    rasc.novos.forEach((nv, i) => {
      h += '<div class="fe-row"><span class="nm">' + (nv.manual ? 'Item novo<small>escreva o nome e quanto tem</small>' : 'Novo no catálogo<small>você disse: "' + esc(nv.texto) + '"</small>') + '</span>' +
        '<div class="fe-novo">' +
        '<input class="fe-in" data-n="' + i + '" data-k="n" value="' + esc(nv.n) + '" placeholder="Nome (ex.: queijo)" aria-label="Nome do item">' +
        '<select class="fe-in" data-n="' + i + '" data-k="modo" aria-label="Como contar"><option value="qtd"' + (nv.modo === 'qtd' ? ' selected' : '') + '>Conta por quantidade</option><option value="nivel"' + (nv.modo === 'nivel' ? ' selected' : '') + '>Muito/pouco/acabou</option></select>' +
        (nv.modo === 'nivel' ? campoNivel('n' + i, nv).replace(/data-i="n(\d+)"/, 'data-n="$1"') :
          '<input class="fe-in" type="number" inputmode="decimal" min="0" step="any" data-n="' + i + '" data-k="q" value="' + (nv.qd == null ? '' : nv.qd) + '" placeholder="Quanto tem" aria-label="Quantidade">' +
          '<select class="fe-in" data-n="' + i + '" data-k="un" aria-label="Unidade">' + ['kg', 'g', 'L', 'ml', 'un'].map((u) => '<option' + (nv.un === u ? ' selected' : '') + '>' + u + '</option>').join('') + '</select>') +
        '<select class="fe-in" data-n="' + i + '" data-k="onde" aria-label="Onde compro"><option value="mercado"' + (nv.onde !== 'online' ? ' selected' : '') + '>Compro no mercado</option><option value="online"' + (nv.onde === 'online' ? ' selected' : '') + '>Compro online</option></select>' +
        '<select class="fe-in" data-n="' + i + '" data-k="ciclo" aria-label="Quando compro"><option value="mes"' + (nv.ciclo !== 'semana' ? ' selected' : '') + '>Compra do mês</option><option value="semana"' + (nv.ciclo === 'semana' ? ' selected' : '') + '>Fresco da semana</option></select>' +
        '</div><button class="fe-x" data-deln="' + i + '" aria-label="Não adicionar">×</button></div>';
    });
    if (!rasc.linhas.length && !rasc.novos.length && !rasc.lendo) h += '<p class="sub">' + (rasc.editando ? 'Nada na lista. Salve para deixar a casa vazia.' : 'Não entendi nenhum item. Tente falar de novo.') + '</p>';
    if (rasc.aviso) h += '<div class="fe-warn">' + esc(rasc.aviso) + '</div>';
    if (rasc.lendo) h += '<p class="sub">A IA está entendendo o que você falou…</p>';
    if (!rasc.lendo) h += '<div class="fe-acts" style="justify-content:flex-start"><button class="btn" id="feAddItem">+ Adicionar item</button></div>';
    h += '<div class="fe-acts"><button class="btn" id="feDescartar">Descartar</button><button class="btn pri" id="feSalvarCasa"' + ((rasc.linhas.length || rasc.novos.length || rasc.editando) && !rasc.lendo ? '' : ' disabled') + '>' + (rasc.editando ? 'Salvar alterações' : 'Salvar contagem') + '</button></div>';
    return h;
  }

  function htmlEmCasa() {
    const itens = (E.casa && E.casa.itens) || {};
    const ids = Object.keys(itens).filter((id) => itemDe(id));
    if (!ids.length) return '<div class="card"><div class="ch"><h3>Em casa agora</h3><button class="btn" id="feCasaAdd">+ Adicionar</button></div><p class="sub" style="margin-top:8px">Ainda vazio. Fale o que tem na despensa e na geladeira, ou adicione escrevendo.</p></div>';
    const grupos = {};
    ids.forEach((id) => { const it = itemDe(id); (grupos[it.cat || 'outros'] = grupos[it.cat || 'outros'] || []).push(it); });
    let h = '<div class="card"><div class="ch"><h3>Em casa agora</h3><span><button class="btn" id="feCasaAdd">+ Adicionar</button> <button class="btn" id="feCasaEditar">Editar</button></span></div>';
    Object.keys(grupos).sort((a, b) => a.localeCompare(b, 'pt')).forEach((g) => {
      h += '<div class="fe-grupo">' + esc(g) + '</div>';
      grupos[g].sort((a, b) => a.n.localeCompare(b.n, 'pt')).forEach((it) => {
        const v = itens[it.id];
        const nv = v && v.nivel ? NIVEIS.find((x) => x[0] === v.nivel) : null;
        const val = v && v.nivel ? '<span class="fe-tag ' + (nv ? nv[0] : '') + '">' + esc(nv ? nv[1] : v.nivel) + '</span>' : '<span>' + fmtQ(v && v.q, it.base) + '</span>';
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
    if (rasc && rasc.lendo) { toast('Espere a IA terminar de ler.'); return; }
    baseFala = ''; // o texto sai da caixa: fica só no "você disse" da conferência
    const r = L.lerFala(texto, cat());
    const meu = rasc = { texto, linhas: [], novos: [], aviso: '' };
    const novo = (n, t, extra) => Object.assign({ n: nomeLimpo(n), texto: t, modo: 'qtd', un: 'kg', onde: 'mercado', ciclo: 'mes', nivel: 'muito' }, extra || {});
    // leitura sem IA (também é a reserva se a IA falhar)
    const local = (alvo, soIds) => {
      for (const it of r.itens) {
        if (soIds && !soIds.has(it.id)) continue;
        const item = itemDe(it.id); alvo.linhas.push({ id: it.id, n: item.n, q: it.q, nivel: it.nivel || (item.modo === 'nivel' ? 'muito' : undefined) });
      }
      for (const t of r.semUnidade) {
        const item = L.acharItem(t, cat());
        if (soIds && !soIds.has(item.id)) continue;
        alvo.linhas.push({ id: item.id, n: item.n, q: null, texto: t, nivel: item.modo === 'nivel' ? 'muito' : undefined });
      }
      if (!soIds) r.desconhecidos.forEach((t) => alvo.novos.push(novo(t, t)));
    };
    const cliente = ia();
    if (!cliente) { local(meu); desenhar(); return; }
    // com a chave, a IA lê a fala inteira e entende o contexto ("tinha acabado mas comprei dois")
    meu.lendo = texto; desenhar();
    try {
      const lidos = await cliente.lerSobra(texto, cat());
      if (rasc !== meu) return; // a pessoa descartou enquanto a IA lia
      if (!lidos.length) { local(meu); meu.aviso = 'A IA não achou itens na fala; usei a leitura simples.'; return; }
      const vistos = new Set();
      for (const x of lidos) {
        const item = (x.id && itemDe(x.id)) || L.acharItem(x.n || '', cat());
        if (item) {
          if (vistos.has(item.id)) continue;
          vistos.add(item.id);
          const q = typeof x.q === 'number' && (!x.base || x.base === item.base) ? x.q : null;
          const falta = item.modo === 'nivel' ? !x.nivel : q == null; // só mostra "você disse" quando falta algo
          meu.linhas.push({ id: item.id, n: item.n, q, nivel: x.nivel, texto: falta ? x.n || item.n : undefined });
        } else meu.novos.push(novo(x.n || 'Item', x.n || '', x.nivel ? { modo: 'nivel', nivel: x.nivel } : { qd: x.q != null ? (x.base === 'g' && x.q >= 1000 ? x.q / 1000 : x.q) : null, un: x.base === 'g' ? (x.q >= 1000 ? 'kg' : 'g') : x.base === 'ml' ? 'ml' : 'un' }));
      }
      // nada some: item do catálogo que a leitura simples achou e a IA deixou de fora entra também
      const faltou = new Set([...r.itens.map((x) => x.id), ...r.semUnidade.map((t) => L.acharItem(t, cat()).id)].filter((id) => !vistos.has(id)));
      if (faltou.size) local(meu, faltou);
    } catch (e) {
      if (rasc !== meu) return;
      local(meu);
      meu.aviso = e.message + ' Usei a leitura simples; confira abaixo.';
    } finally { meu.lendo = ''; desenhar(); }
  }

  // "Editar" na lista de casa: abre tudo o que tem em casa na mesma conferência, para mudar ou tirar
  const modoDe = (l) => l.modo || (itemDe(l.id) || l).modo;
  const novoManual = () => ({ n: '', texto: '', modo: 'qtd', un: 'kg', onde: 'mercado', ciclo: 'mes', nivel: 'muito', manual: true });
  function adicionarItem() {
    if (!rasc) editarCasa(true);
    rasc.novos.push(novoManual());
    desenhar();
    const campos = document.querySelectorAll('#t-feira [data-k="n"]');
    if (campos.length) campos[campos.length - 1].focus();
  }
  function editarCasa(semDesenhar) {
    const itens = (E.casa && E.casa.itens) || {};
    rasc = { texto: '', linhas: [], novos: [], aviso: '', editando: true };
    cat().slice().sort((a, b) => a.n.localeCompare(b.n, 'pt')).forEach((item) => {
      const v = itens[item.id];
      if (!v) return;
      rasc.linhas.push({ id: item.id, n: item.n, q: typeof v.q === 'number' ? v.q : null, nivel: v.nivel, mes: item.mes || 0 });
    });
    if (semDesenhar !== true) desenhar();
  }

  async function salvarCasa() {
    if (ocupado) { toast('Salvando, espere um instante.'); return; }
    if (!rasc || rasc.lendo) { toast('Espere a IA terminar de ler.'); return; }
    for (const l of rasc.linhas) {
      const nome = String(l.n || '').trim();
      if (!nome) { toast('Dê um nome ao item.'); return; }
      if (modoDe(l) !== 'nivel' && typeof l.q !== 'number') { toast('Falta a quantidade de ' + nome + '.'); return; }
      if (modoDe(l) === 'nivel' && !NIVEIS.some(([v]) => v === l.nivel)) { toast('Diga quanto tem de ' + nome + '.'); return; }
    }
    for (const nv of rasc.novos) {
      if (!String(nv.n || '').trim()) { toast('Dê um nome ao item novo.'); return; }
      if (nv.modo === 'qtd' && !(+nv.qd >= 0 && nv.qd !== '' && nv.qd != null)) { toast('Falta a quantidade de ' + nv.n + '.'); return; }
    }
    ocupado = true;
    try {
      const catalogo = clone(cat());
      const contados = {};
      let mudouCat = rasc.novos.length > 0;
      for (const nv of rasc.novos) {
        // nome igual a um item que já existe: conta nele em vez de criar outro
        const igual = catalogo.find((i) => L.normalizar(i.n) === L.normalizar(nv.n));
        if (igual) {
          contados[igual.id] = igual.modo === 'nivel' ? { nivel: nv.modo === 'nivel' ? nv.nivel || 'muito' : (+nv.qd > 0 ? 'muito' : 'acabou') } : (nv.modo === 'nivel' ? { q: 0 } : L.paraBase(+nv.qd, nv.un, igual) || { q: 0 });
          continue;
        }
        let id = slug(nv.n), k = 2;
        while (catalogo.some((i) => i.id === id)) id = slug(nv.n) + '-' + k++;
        const base = nv.modo === 'nivel' ? 'g' : nv.un === 'L' || nv.un === 'ml' ? 'ml' : nv.un === 'un' ? 'un' : 'g';
        const item = { id, n: nv.n.trim().replace(/^./, (c) => c.toUpperCase()), base, modo: nv.modo, onde: nv.onde, ciclo: nv.ciclo, cat: nv.modo === 'nivel' ? 'temperos' : 'outros' };
        catalogo.push(item);
        contados[id] = nv.modo === 'nivel' ? { nivel: nv.nivel || 'muito' } : L.paraBase(+nv.qd, nv.un, item) || { q: 0 };
      }
      for (const l of rasc.linhas) {
        const modo = modoDe(l);
        contados[l.id] = modo === 'nivel' ? { nivel: l.nivel || 'muito' } : { q: l.q };
        // nome ou jeito de contar mudado no Editar vale para o catálogo
        const noCat = catalogo.find((i) => i.id === l.id);
        const nome = String(l.n || '').trim().replace(/^./, (c) => c.toUpperCase());
        if (noCat && (noCat.n !== nome || noCat.modo !== modo)) { noCat.n = nome; noCat.modo = modo; mudouCat = true; }
        if (noCat && rasc.editando && (+noCat.mes || 0) !== (+l.mes || 0)) { if (+l.mes > 0) noCat.mes = +l.mes; else delete noCat.mes; mudouCat = true; }
      }
      if (mudouCat) await salvarDoc('catalogo', { itens: catalogo });
      // edição troca a lista inteira (o que foi tirado sai); contagem nova só soma/atualiza os itens falados
      const casa = { dt: hoje(), itens: rasc.editando ? contados : Object.assign({}, clone((E.casa && E.casa.itens) || {}), contados) };
      await salvarDoc('casa', casa);
      const h = clone(E.historico) || { contagens: [], compras: [] };
      h.contagens = h.contagens || [];
      const mesmoDia = h.contagens.find((c) => c.dt === casa.dt);
      if (mesmoDia) Object.assign(mesmoDia.itens, contados); else h.contagens.push({ dt: casa.dt, itens: contados });
      await salvarDoc('historico', h);
      const eraEdicao = !!rasc.editando;
      rasc = null;
      toast(eraEdicao ? 'Alterações salvas.' : 'Contagem salva.');
    } catch (e) { toast('Não consegui salvar.'); }
    finally { ocupado = false; desenhar(); }
  }

  // ---------- Cardápio ----------
  const OBJETIVOS = ['mais barato', 'mais proteína', 'variar mais', 'mais leve'];
  let semanaVer = 0, planejando = false, erroPlano = '', objetivos = new Set(), trocando = '';
  const mesAtual = () => hoje().slice(0, 7);
  const todasReceitas = () => (E.receitas && E.receitas.lista) || [];
  const receitaDe = (id) => todasReceitas().find((r) => r.id === id);
  const podeLocal = () => !!L.planoLocal(todasReceitas(), { mes: mesAtual() });
  const nomeMes = (m) => { const [a, n] = String(m || mesAtual()).split('-'); return ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][+n - 1] + ' de ' + a; };

  function precosPorItem() {
    const out = {};
    for (const c of ((E.historico && E.historico.compras) || []).slice().sort((a, b) => (a.dt < b.dt ? -1 : 1))) {
      for (const it of c.itens || []) {
        if (!it.id || !(it.preco > 0)) continue;
        (out[it.id] = out[it.id] || {})[it.onde === 'online' ? 'online' : 'mercado'] = it.preco;
      }
    }
    return out;
  }
  const metaMercado = () => (E.ajustes && E.ajustes.meta && +E.ajustes.meta.Mercado) || 800;
  const ctxIA = (objetivo) => window.FeiraIA.contexto({ objetivo, casa: E.casa, catalogo: cat(), receitas: todasReceitas(), precos: precosPorItem(), metaMercado: metaMercado() });

  function htmlPlanejar() {
    return '<div class="card"><h3>Planejar o mês</h3><p class="sub">Escolha o objetivo e, se quiser, fale ou escreva um pedido. A IA monta 4 semanas de almoço e janta (14 marmitas por semana) com as receitas e o roteiro do dia de cozinhar.</p>' +
      '<div class="fe-chips">' + OBJETIVOS.map((o) => '<button class="chip' + (objetivos.has(o) ? ' on' : '') + '" data-obj="' + o + '" aria-pressed="' + objetivos.has(o) + '">' + o + '</button>').join('') + '</div>' +
      '<div class="fe-bar"><textarea id="feObj" aria-label="Pedido para o mês" placeholder="ex.: quero gastar menos e comer mais peixe"></textarea>' +
      '<button class="mic" id="feObjMic" aria-label="Falar o objetivo"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button></div>' +
      (erroPlano ? '<div class="fe-warn">' + esc(erroPlano) + '</div>' : '') +
      '<div class="fe-acts">' + (E.plano ? '<button class="btn" id="fePlanCancelar">Cancelar</button>' : '') +
      (podeLocal() ? '<button class="btn" id="fePlanLocal">Montar com receitas salvas</button>' : '') +
      '<button class="btn pri" id="fePlanIA"' + (pensando ? ' disabled' : '') + '>' + (pensando ? 'Montando…' : 'Planejar com a IA') + '</button></div></div>';
  }

  // ingredientes para n marmitas, quanto vai em cada uma e o modo de fazer
  function htmlReceitaCorpo(r, n) {
    const m = L.porMarmita(r);
    const total = m.partes.reduce((s, p) => s + (p.g || 0), 0);
    return (r.ing && r.ing.length
          ? '<p class="fe-tit">Para cozinhar (cru, ' + (n === 1 ? '1 marmita' : 'tudo de uma vez para as ' + n) + ')</p><ul>' + r.ing.map((g) => '<li>' + esc(g.n) + ': ' + fmtQ(g.q * n, g.base) + '</li>').join('') + '</ul>' +
            (m.partes.length ? '<p class="fe-tit">' + (n === 1 ? 'Na marmita' : 'Em cada marmita') + ' (já pronto)' + (total ? ' · uns ' + total + ' g' : '') + '</p><ul>' +
              m.partes.map((p) => '<li><b>' + esc(p.n) + ':</b> ' + (p.un != null ? p.un + (p.un === 1 ? ' unidade' : ' unidades') : p.g + ' g') + (p.medida ? ' <span class="sub">(' + p.medida + ')</span>' : '') + '</li>').join('') + '</ul>' +
              (m.molho.length ? '<p class="sub">O resto (' + esc(m.molho.join(', ').toLowerCase()) + ') vira molho e tempero' + (n > 1 ? ': divida igual entre os ' + n + ' potes' : '') + '.</p>' : '') +
              (n > 1 ? '<p class="sub">Sem balança: divida cada panela em ' + n + ' partes iguais. Os pesos são aproximados.</p>' : '<p class="sub">Os pesos são aproximados.</p>') : '')
          : '<p class="sub">Sem ingredientes ainda (receita antiga). Peça para a IA planejar de novo para completar.</p>') +
        (r.preparo && r.preparo.length ? '<p class="fe-tit">Como fazer</p><ol>' + r.preparo.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ol>' : '');
  }

  function htmlCardapio() {
    const P = E.plano;
    if (!P || !P.semanas || !P.semanas.length || planejando) return htmlPlanejar();
    const w = Math.min(semanaVer, P.semanas.length - 1);
    const S = P.semanas[w];
    let h = '<div class="card"><div class="ch"><h3>Cardápio de ' + esc(nomeMes(P.mes)) + '</h3><button class="btn" id="fePlanNovo">Planejar de novo</button></div>' +
      (P.objetivo ? '<p class="sub">Objetivo: ' + esc(P.objetivo) + '</p>' : '') +
      '<div class="fe-chips">' + P.semanas.map((s, i) => '<button class="chip' + (i === w ? ' on' : '') + '" data-sem="' + i + '">Semana ' + (i + 1) + (s.cozinhado ? ' ✓' : '') + '</button>').join('') + '</div>';
    S.dias.forEach((d, i) => {
      const lugar = L.geladeiraOuCongelador(i);
      const feito = S.cozinhado || (S.feitos || []).includes(i);
      const aberto = diaAberto === w + ',' + i;
      h += '<div class="fe-row"><span class="nm">Dia ' + (i + 1) + ' <span class="fe-tag ' + lugar + '">' + lugar + '</span>' + (feito ? ' <span class="fe-tag muito">feito ✓</span>' : '') + '</span>' +
        '<button class="btn" data-dia="' + w + ',' + i + '" aria-expanded="' + aberto + '">' + (aberto ? 'Fechar' : 'Cozinhar só este dia') + '</button></div>';
      if (aberto) {
        h += '<div class="fe-dia"><p class="sub">Para cozinhar só o dia ' + (i + 1) + ': 1 marmita de almoço e 1 de janta.</p>';
        for (const [ref, rot] of [['almoco', 'Almoço'], ['janta', 'Janta']]) {
          const r = receitaDe(d[ref]);
          if (r) h += '<p class="fe-tit" style="font-size:1.05em">' + rot + ': ' + esc(r.nome) + '</p>' + htmlReceitaCorpo(r, 1);
        }
        h += '<div class="fe-acts">' + (feito ? '<span class="fe-tag muito">Dia ' + (i + 1) + ' feito: já saiu do Em casa</span>'
          : '<button class="btn pri" data-fizdia="' + w + ',' + i + '">Fiz este dia</button>') + '</div></div>';
      }
      for (const [ref, rot] of [['almoco', 'Almoço'], ['janta', 'Janta']]) {
        const r = receitaDe(d[ref]);
        const chave = w + ',' + i + ',' + ref;
        h += '<div class="fe-row" style="border-top:0;padding-top:0"><span class="nm" style="font-weight:400"><small>' + rot + '</small>' + esc(r ? r.nome : '(receita não encontrada)') + '</span>' +
          '<button class="btn" data-troca="' + chave + '"' + (trocando ? ' disabled' : '') + '>' + (trocando === chave ? 'Trocando…' : 'Trocar') + '</button></div>';
      }
    });
    h += '</div>';
    // receitas da semana com quantidades para as porções da semana
    const vezes = {};
    S.dias.forEach((d) => [d.almoco, d.janta].forEach((id) => { vezes[id] = (vezes[id] || 0) + 1; }));
    h += '<div class="card"><h3>Receitas da semana ' + (w + 1) + '</h3>';
    for (const [id, n] of Object.entries(vezes)) {
      const r = receitaDe(id);
      if (!r) continue;
      h += '<details class="fe-row" style="display:block"><summary class="nm">' + esc(r.nome) + ' · ' + n + (n === 1 ? ' marmita' : ' marmitas') + (r.congela ? '' : ' <span class="fe-tag">não congela</span>') + '</summary>' +
        htmlReceitaCorpo(r, n) + '</details>';
    }
    h += '</div>';
    if (S.roteiro && S.roteiro.length) h += '<div class="card"><h3>Roteiro do dia de cozinhar</h3><ol>' + S.roteiro.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ol>' +
      '<p class="sub">Dias 1 a 3 na geladeira; dias 4 a 7 no congelador.</p></div>';
    h += '<div class="card"><div class="fe-acts" style="margin:0"><span class="sub" style="margin:0;flex:1">Depois de cozinhar, o app tira os ingredientes da semana do "Em casa".</span>' +
      (S.cozinhado ? '<span class="fe-tag muito">Semana cozinhada</span>' : '<button class="btn pri" id="feCozinhei" data-sem="' + w + '">Cozinhei esta semana</button>') + '</div></div>';
    return h;
  }

  async function planejarIA() {
    const cliente = ia();
    if (!cliente) { erroPlano = 'Para a IA montar o cardápio, cole a chave do OpenRouter em Ajustes → Feira (IA).'; desenhar(); return; }
    if (pensando) return;
    const txt = ($('feObj') && $('feObj').value.trim()) || '';
    const objetivo = [...objetivos, txt].filter(Boolean).join('; ');
    pensando = true; erroPlano = ''; desenhar();
    try {
      const r = await cliente.planejarMes(ctxIA(objetivo));
      await salvarDoc('receitas', { lista: [...todasReceitas(), ...r.receitas] });
      await salvarDoc('plano', { mes: mesAtual(), objetivo, semanas: r.plano.semanas });
      planejando = false; semanaVer = 0;
      toast('Cardápio do mês pronto.');
    } catch (e) {
      erroPlano = e.message + (podeLocal() ? ' Dá para montar com as receitas salvas.' : '');
    } finally { pensando = false; desenhar(); }
  }

  async function planejarLocal() {
    const txt = ($('feObj') && $('feObj').value.trim()) || '';
    const objetivo = [...objetivos, txt].filter(Boolean).join('; ');
    const p = L.planoLocal(todasReceitas(), { mes: mesAtual(), objetivo });
    if (!p) { toast('Precisa de pelo menos 8 receitas completas salvas.'); return; }
    await salvarDoc('plano', p);
    planejando = false; semanaVer = 0; erroPlano = '';
    toast('Cardápio montado com as receitas salvas.');
  }

  async function trocar(chave) {
    const cliente = ia();
    if (!cliente) { toast('Para trocar prato com a IA, cole a chave em Ajustes → Feira (IA).'); return; }
    const [w, d, ref] = chave.split(',');
    trocando = chave; desenhar();
    try {
      const r = await cliente.trocarPrato(ctxIA(E.plano.objetivo || ''), E.plano, todasReceitas(), { semana: +w, dia: +d, refeicao: ref });
      const plano = clone(E.plano);
      plano.semanas[+w].dias[+d][ref] = r.receita.id;
      const lista = [...todasReceitas(), r.receita];
      await salvarDoc('receitas', { lista });
      await salvarDoc('plano', plano);
      E.receitas = { lista }; E.plano = plano; // a lista nova sai do plano novo, sem esperar a volta da nuvem
      if (E.lista) await gerarLista(E.lista.tipo, E.lista.semana, true);
      toast('Prato trocado.');
    } catch (e) { toast(e.message); }
    finally { trocando = ''; desenhar(); }
  }

  let diaAberto = null;
  async function fizDia(w, i) {
    if (!confirm('Tirar do "Em casa" o que o dia ' + (i + 1) + ' usa (almoço e janta)?')) return;
    const casa = L.cozinhei(E.casa, E.plano, todasReceitas(), w, cat(), [i]);
    casa.dt = hoje();
    const plano = clone(E.plano);
    const S = plano.semanas[w];
    S.feitos = [...new Set([...(S.feitos || []), i])].sort((a, b) => a - b);
    if (S.feitos.length >= S.dias.length) S.cozinhado = true;
    await salvarDoc('casa', casa);
    await salvarDoc('plano', plano);
    E.casa = casa; E.plano = plano; desenhar();
    toast('Dia ' + (i + 1) + ' feito. Os ingredientes saíram do Em casa.');
  }

  async function cozinheiSemana(w) {
    const feitos = E.plano.semanas[w].feitos || [];
    const faltam = E.plano.semanas[w].dias.map((_, i) => i).filter((i) => !feitos.includes(i));
    if (!confirm('Tirar do "Em casa" os ingredientes da semana ' + (w + 1) + (feitos.length ? ' (só dos dias que ainda não foram marcados)' : '') + '?')) return;
    const casa = L.cozinhei(E.casa, E.plano, todasReceitas(), w, cat(), faltam);
    casa.dt = hoje();
    const plano = clone(E.plano);
    plano.semanas[w].cozinhado = true;
    await salvarDoc('casa', casa);
    await salvarDoc('plano', plano);
    toast('Semana ' + (w + 1) + ' marcada como cozinhada.');
  }

  // ---------- Lista ----------
  let fechando = null;
  const linhasDe = () => (E.lista ? [...(E.lista.linhas || []), ...(E.lista.extras || [])] : []);
  const chaveLinha = (l) => (l.id || 'n:' + L.normalizar(l.n)) + '|' + (l.conferir ? 'c' : '');
  const semanaAtual = () => Math.min(3, Math.floor((+hoje().slice(8, 10) - 1) / 7));
  const jaFezMes = () => ((E.historico && E.historico.compras) || []).some((c) => c.tipo === 'mes' && String(c.dt).slice(0, 7) === mesAtual());
  const linkML = (n) => 'https://lista.mercadolivre.com.br/' + L.normalizar(n).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function textoQtd(l) {
    const item = l.id && itemDe(l.id);
    if (l.emb && item && item.emb) return l.emb + (l.emb > 1 ? ' embalagens' : ' embalagem') + ' de ' + fmtQ(item.emb, item.base);
    if (l.emb && item && item.modo === 'nivel') return '1 embalagem';
    return l.q ? fmtQ(l.q, l.base || (item && item.base)) : '';
  }

  async function gerarLista(tipo, semana, manter) {
    const lugares = {};
    for (const it of cat()) { const l = L.lugarMaisBarato(E.historico, it.id); if (l) lugares[it.id] = l; }
    const r = L.montarLista({ catalogo: cat(), casa: E.casa, plano: E.plano, receitas: todasReceitas(), ciclo: tipo, semana, lugares });
    let linhas = [...r.online, ...r.feira].map((l) => ({ id: l.id, n: l.n, q: l.q, base: l.base, emb: l.emb, onde: l.onde, conferir: !!l.conferir }));
    let extras = [];
    if (manter && E.lista) {
      const antes = {};
      (E.lista.linhas || []).forEach((l) => { antes[chaveLinha(l)] = l; });
      linhas = linhas.map((l) => { const a = antes[chaveLinha(l)]; return a ? Object.assign(l, { marcado: !!a.marcado, preco: a.preco }) : l; });
      extras = E.lista.extras || [];
    }
    const lista = { tipo, linhas, extras };
    if (tipo === 'semana') lista.semana = semana;
    await salvarDoc('lista', lista);
  }

  function htmlLinha(l, i) {
    const tag = l.conferir ? ' <span class="fe-tag pouco">conferir quantidade</span>' : '';
    return '<div class="fe-row"><label class="nm" style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-li="' + i + '"' + (l.marcado ? ' checked' : '') + ' style="width:22px;height:22px">' +
      '<span>' + esc(l.n) + tag + '<small>' + esc(textoQtd(l)) + '</small></span></label>' +
      (l.onde === 'online' ? '<a class="btn" href="' + linkML(l.n) + '" target="_blank" rel="noopener">Mercado Livre</a>' : '') +
      '<input class="fe-in" style="width:110px" type="number" inputmode="decimal" min="0" step="0.01" placeholder="R$" data-lp="' + i + '" value="' + (l.preco != null ? l.preco : '') + '" aria-label="Preço de ' + esc(l.n) + '">' +
      (l.extra ? '<button class="fe-x" data-lx="' + i + '" aria-label="Tirar ' + esc(l.n) + '">×</button>' : '') + '</div>';
  }

  // seções da lista na ordem de um passeio pelo mercado
  const SECOES = ['Frutas e verduras', 'Carnes', 'Leite, ovos e pão', 'Mercearia', 'Temperos', 'Higiene', 'Limpeza', 'Outros'];
  function secaoDe(l) {
    const n = L.normalizar((l.id && itemDe(l.id) && itemDe(l.id).cat) || '');
    if (n === 'hortifruti') return 'Frutas e verduras';
    if (n === 'carnes') return 'Carnes';
    if (n === 'ovos e laticinios' || n === 'padaria') return 'Leite, ovos e pão';
    if (n === 'graos' || n === 'mercearia') return 'Mercearia';
    if (n === 'temperos') return 'Temperos';
    if (n === 'higiene') return 'Higiene';
    if (n === 'limpeza') return 'Limpeza';
    return 'Outros';
  }
  function linhasPorSecao(arr) {
    const por = {};
    arr.forEach((par) => { (por[secaoDe(par[0])] = por[secaoDe(par[0])] || []).push(par); });
    return SECOES.filter((k) => por[k]).map((k) => {
      const itens = por[k].sort((x, y) => String(x[0].n).localeCompare(String(y[0].n), 'pt'));
      const feitos = itens.filter(([l]) => l.marcado).length;
      return '<div class="fe-grupo fe-secao"><span>' + k + '</span><span>' + (feitos ? feitos + ' de ' : '') + itens.length + '</span></div>' + itens.map(([l, i]) => htmlLinha(l, i)).join('');
    }).join('');
  }
  function htmlLista() {
    const gasto = (E.lanc || []).filter((r) => r.t === 'saida' && r.c === 'Mercado' && String(r.dt || '').slice(0, 7) === mesAtual()).reduce((s, r) => s + (+r.v || 0), 0);
    const meta = metaMercado();
    let h = '<div class="card"><div class="ch"><h3>Lista de compras</h3><span class="sub" style="margin:0">Mercado no mês: <b>' + brl(gasto) + '</b> de ' + brl(meta) + '</span></div>' +
      '<div class="fe-chips"><button class="chip' + (E.lista && E.lista.tipo === 'mes' ? ' on' : '') + '" data-gerar="mes">Compra do mês</button>' +
      [0, 1, 2, 3].map((w) => '<button class="chip' + (E.lista && E.lista.tipo === 'semana' && E.lista.semana === w ? ' on' : '') + '" data-gerar="semana,' + w + '">Fresco · semana ' + (w + 1) + '</button>').join('') + '</div>';
    if (!E.lista) {
      const sugerida = jaFezMes() ? 'semana,' + semanaAtual() : 'mes';
      h += '<p class="sub">' + (E.plano ? 'Escolha qual compra montar.' : 'Sem cardápio, a lista sai só com o que está acabando em casa. Planeje o mês na parte Cardápio para a lista vir das receitas.') + '</p>' +
        '<div class="fe-acts"><button class="btn pri" data-gerar="' + sugerida + '">Montar ' + (sugerida === 'mes' ? 'compra do mês' : 'fresco da semana ' + (semanaAtual() + 1)) + '</button></div></div>';
      return h;
    }
    h += '</div>';
    const todas = linhasDe();
    const online = [], feira = [];
    todas.forEach((l, i) => (l.onde === 'online' ? online : feira).push([l, i]));
    const soma = (arr) => arr.filter(([l]) => l.marcado && +l.preco > 0).reduce((s, [l]) => s + +l.preco, 0);
    if (online.length) {
      h += '<div class="card"><h3>Pedir online</h3><p class="sub">Peça antes, para chegar a tempo. O botão abre a busca no Mercado Livre; a compra é feita por você lá.</p>' +
        linhasPorSecao(online) +
        '<div class="fe-acts"><span class="sub" style="margin:0">Marcado: ' + brl(soma(online)) + '</span><button class="btn pri" data-fechar="online">Fechar pedido online</button></div></div>';
    }
    h += '<div class="card"><h3>' + (E.lista.tipo === 'mes' ? 'Feira do mês' : 'Fresco da semana ' + (E.lista.semana + 1)) + '</h3>' +
      (feira.length ? linhasPorSecao(feira) : '<p class="sub">Nada para comprar aqui.</p>') +
      '<div class="fe-bar" style="margin-top:12px"><input class="fe-in" id="feExtra" placeholder="Adicionar item solto" style="flex:1"><button class="btn" id="feExtraOk">Adicionar</button></div>' +
      '<div class="fe-acts"><span class="sub" style="margin:0">Marcado: ' + brl(soma(feira)) + '</span><button class="btn pri" data-fechar="feira">Fechar feira</button></div></div>';
    if (fechando) h += htmlFechar(fechando === 'online' ? online : feira);
    return h;
  }

  function htmlFechar(arr) {
    const marcados = arr.filter(([l]) => l.marcado);
    const soma = marcados.reduce((s, [l]) => s + (+l.preco || 0), 0);
    const formas = app().FORMAS || ['Pix', 'Débito', 'Dinheiro'];
    const ultima = (((E.historico && E.historico.compras) || []).slice(-1)[0] || {}).forma || 'Débito';
    return '<div class="card" id="feFecharCard"><h3>' + (fechando === 'online' ? 'Fechar pedido online' : 'Fechar feira') + '</h3>' +
      '<p class="sub">' + marcados.length + ' itens marcados. O valor entra em Mercado no Meus gastos.</p>' +
      '<div class="fe-novo"><label class="sub">' + (fechando === 'online' ? 'Valor dos itens' : 'Total pago') + '<input class="fe-in" id="feTotal" type="number" inputmode="decimal" step="0.01" min="0" value="' + (soma ? Math.round(soma * 100) / 100 : '') + '"></label>' +
      (fechando === 'online' ? '<label class="sub">Frete<input class="fe-in" id="feFrete" type="number" inputmode="decimal" step="0.01" min="0" value="0"></label>' : '') +
      '<label class="sub">Forma de pagamento<select class="fe-in" id="feForma">' + formas.map((f) => '<option' + (f === ultima ? ' selected' : '') + '>' + esc(f) + '</option>').join('') + '</select></label></div>' +
      '<div class="fe-acts"><button class="btn" id="feCupomFechar">Ler o cupom pela foto</button><button class="btn" id="feFecharNao">Cancelar</button><button class="btn pri" id="feFecharOk"' + (ocupado ? ' disabled' : '') + '>Lançar</button></div>' +
      '<p class="sub" style="margin:8px 0 0">Com a foto, cada produto e preço fica guardado. ' + AVISO_FOTO + '</p></div>';
  }

  async function fecharCompra() {
    if (ocupado) { toast('Salvando, espere um instante.'); return; }
    const total = +String($('feTotal').value).replace(',', '.');
    if (!(total > 0)) { toast('Digite o total pago.'); return; }
    const frete = $('feFrete') ? +String($('feFrete').value).replace(',', '.') || 0 : 0;
    const pago = Math.round((total + frete) * 100) / 100; // online: itens + frete
    const forma = $('feForma').value;
    const online = fechando === 'online';
    const todas = linhasDe();
    const doGrupo = (l) => (l.onde === 'online') === online;
    const comprados = todas.filter((l) => doGrupo(l) && l.marcado);
    ocupado = true;
    const btn = $('feFecharOk'); if (btn) btn.disabled = true;
    try {
      const dt = hoje();
      const d = online ? 'Pedido online' : E.lista.tipo === 'mes' ? 'Feira do mês' : 'Feira da semana ' + (E.lista.semana + 1);
      const { id: lanc } = await col.add({ t: 'saida', d, c: 'Mercado', v: pago, dt, f: forma, p: true, pg: dt, o: 'feira', ts: Date.now() });
      const compra = { id: 'c' + Date.now().toString(36), dt, tipo: online ? 'online' : E.lista.tipo, total: pago, frete, forma, lanc,
        itens: comprados.map((l) => {
          const o = { n: l.n, onde: l.onde };
          // linha "conferir" está na unidade da receita: guarda sem quantidade; tempero sem embalagem conta 1
          if (l.conferir) { o.conferir = true; o.base = l.base; } else { o.q = l.q || l.emb || 1; if (l.base) o.base = l.base; }
          if (l.id) o.id = l.id; if (+l.preco > 0) o.preco = +l.preco; return o;
        }) };
      if (!online && E.lista.tipo === 'semana') compra.semana = E.lista.semana;
      const h = clone(E.historico) || { contagens: [], compras: [] };
      h.compras = [...(h.compras || []), compra];
      await salvarDoc('historico', h);
      const casa = L.entrarCompra(E.casa, compra, cat());
      casa.dt = casa.dt || dt;
      await salvarDoc('casa', casa);
      const lista = clone(E.lista);
      lista.linhas = (lista.linhas || []).filter((l) => !(doGrupo(l) && l.marcado));
      lista.extras = (lista.extras || []).filter((l) => !(doGrupo(l) && l.marcado));
      await salvarDoc('lista', lista);
      fechando = null;
      toast(d + ' de ' + brl(pago) + ' lançada em Mercado.');
    } catch (e) { toast('Não consegui lançar. Tente de novo.'); }
    finally { ocupado = false; desenhar(); }
  }

  async function mudarLinha(t) {
    const lista = clone(E.lista);
    const n = (lista.linhas || []).length;
    const pega = (i) => (i < n ? lista.linhas[i] : lista.extras[i - n]);
    if (t.dataset.li != null) pega(+t.dataset.li).marcado = t.checked;
    if (t.dataset.lp != null) { const v = t.value === '' ? null : +String(t.value).replace(',', '.'); const l = pega(+t.dataset.lp); if (v == null) delete l.preco; else l.preco = v; if (v > 0) l.marcado = true; }
    await salvarDoc('lista', lista);
  }

  // ---------- cliques e mudanças das partes Cardápio e Lista ----------
  async function cliqueCompras(b) {
    if (b.dataset.obj) { objetivos.has(b.dataset.obj) ? objetivos.delete(b.dataset.obj) : objetivos.add(b.dataset.obj); b.classList.toggle('on'); b.setAttribute('aria-pressed', objetivos.has(b.dataset.obj)); return; }
    if (b.id === 'feObjMic') return microfone(b);
    if (b.id === 'fePlanIA') return planejarIA();
    if (b.id === 'fePlanLocal') return planejarLocal();
    if (b.id === 'fePlanNovo') { planejando = true; erroPlano = ''; desenhar(); return; }
    if (b.id === 'fePlanCancelar') { planejando = false; erroPlano = ''; desenhar(); return; }
    if (b.dataset.sem != null && b.id !== 'feCozinhei') { semanaVer = +b.dataset.sem; desenhar(); return; }
    if (b.dataset.troca) return trocar(b.dataset.troca);
    if (b.id === 'feCozinhei') return cozinheiSemana(+b.dataset.sem);
    if (b.dataset.dia) { diaAberto = diaAberto === b.dataset.dia ? null : b.dataset.dia; desenhar(); return; }
    if (b.dataset.fizdia) { const [w, i] = b.dataset.fizdia.split(','); return fizDia(+w, +i); }
    if (b.dataset.gerar) {
      const [tipo, w] = b.dataset.gerar.split(',');
      if (E.lista && linhasDe().some((l) => l.marcado) && !confirm('Trocar de lista? O que está marcado nesta lista será perdido.')) return;
      fechando = null;
      return gerarLista(tipo, w == null ? undefined : +w, false);
    }
    if (b.dataset.fechar) {
      const grupo = linhasDe().filter((l) => (l.onde === 'online') === (b.dataset.fechar === 'online'));
      if (!grupo.some((l) => l.marcado)) { toast('Marque o que você comprou.'); return; }
      fechando = b.dataset.fechar; desenhar();
      const c = $('feFecharCard'); if (c) c.scrollIntoView({ block: 'center' });
      return;
    }
    if (b.id === 'feFecharNao') { fechando = null; desenhar(); return; }
    if (b.id === 'feFecharOk') return fecharCompra();
    if (b.id === 'feExtraOk') {
      const n = $('feExtra').value.trim();
      if (!n) return;
      const lista = clone(E.lista);
      const item = L.acharItem(n, cat());
      lista.extras = [...(lista.extras || []), { id: item ? item.id : undefined, n: item ? item.n : n.replace(/^./, (c) => c.toUpperCase()), q: 0, emb: 0, onde: item ? item.onde : 'mercado', extra: true }];
      await salvarDoc('lista', lista);
      return;
    }
    if (b.dataset.lx != null) {
      const lista = clone(E.lista);
      lista.extras.splice(+b.dataset.lx - (lista.linhas || []).length, 1);
      await salvarDoc('lista', lista);
    }
  }
  // ---------- Foto do cupom ----------
  let cupom = null;        // cupom lido, esperando conferência
  let lendoCupom = false;
  const AVISO_FOTO = 'A foto vai para a IA gratuita. Se o cupom tiver seu CPF, dobre essa parte antes de fotografar.';
  function pedirFoto(deFechar) {
    if (!ia()) { toast('Para ler a foto, cole a chave do OpenRouter em Ajustes → Feira (IA).'); return; }
    if (lendoCupom) return;
    let inp = document.getElementById('feFotoInput');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*'; inp.id = 'feFotoInput'; inp.hidden = true;
      document.body.appendChild(inp);
    }
    inp.onchange = () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) lerFoto(f, deFechar); };
    inp.click();
  }
  // diminui a foto no próprio celular (menos dados, resposta mais rápida)
  function encolher(arquivo) {
    return new Promise((ok, falha) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 2000 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        ok(cv.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não consegui abrir essa foto.')); };
      img.src = url;
    });
  }
  function ultimaForma() { return (((E.historico && E.historico.compras) || []).slice(-1)[0] || {}).forma || 'Débito'; }
  async function lerFoto(arquivo, deFechar) {
    const cliente = ia();
    if (!cliente) return;
    lendoCupom = true; desenhar();
    try {
      const r = await cliente.lerCupom(await encolher(arquivo), cat());
      if (!r.itens.length) { toast('Não consegui ler os produtos. Tente uma foto mais de perto, reta e com luz.'); return; }
      const soma = r.itens.reduce((s, i) => s + i.preco, 0);
      cupom = { deFechar: !!deFechar, loja: r.loja || '', dt: r.dt && r.dt <= hoje() ? r.dt : hoje(), total: r.total || Math.round(soma * 100) / 100,
        forma: ultimaForma(), itens: r.itens.map((x) => Object.assign({ id: '' }, x)) };
    } catch (e) { toast(e.message || 'Não consegui ler a foto. Tente de novo.'); }
    finally { lendoCupom = false; desenhar(); }
  }
  function baseDe(it) { const c = it.id && itemDe(it.id); return (c && c.base) || it.base || 'un'; }
  function htmlCupom() {
    if (lendoCupom) return '<div class="card"><h3>Lendo o cupom…</h3><p class="sub">A IA gratuita pode levar até um minuto. Pode deixar o app aberto.</p></div>';
    const c = cupom;
    const soma = Math.round(c.itens.reduce((s, i) => s + (+i.preco || 0), 0) * 100) / 100;
    const nomes = cat().slice().sort((a, b) => a.n.localeCompare(b.n, 'pt'));
    const opcoes = (sel) => '<option value="">não está no catálogo</option>' + nomes.map((i) => '<option value="' + esc(i.id) + '"' + (i.id === sel ? ' selected' : '') + '>' + esc(i.n) + '</option>').join('');
    const formas = app().FORMAS || ['Pix', 'Débito', 'Dinheiro'];
    let h = '<div class="card" id="feCupomCard"><h3>Conferir o cupom</h3><p class="sub">Veja se a IA leu certo e corrija o que precisar. Ao salvar, o total entra em Mercado no Meus gastos e os itens vão para o Em casa.</p>' +
      '<div class="fe-novo"><label class="sub">Loja<input class="fe-in" data-cp="loja" value="' + esc(c.loja) + '"></label>' +
      '<label class="sub">Data<input class="fe-in" type="date" data-cp="dt" value="' + esc(c.dt) + '"></label>' +
      '<label class="sub">Total pago<input class="fe-in" type="number" inputmode="decimal" step="0.01" min="0" data-cp="total" value="' + (c.total || '') + '"></label>' +
      '<label class="sub">Forma de pagamento<select class="fe-in" data-cp="forma">' + formas.map((f) => '<option' + (f === c.forma ? ' selected' : '') + '>' + esc(f) + '</option>').join('') + '</select></label></div>';
    c.itens.forEach((it, i) => {
      h += '<div class="fe-row fe-ed"><span class="fe-novo">' +
        '<input class="fe-in" data-ci="' + i + '" data-k="n" value="' + esc(it.n) + '" aria-label="Produto no cupom">' +
        '<select class="fe-in" data-ci="' + i + '" data-k="id" aria-label="Item do catálogo">' + opcoes(it.id) + '</select>' +
        '<label class="sub">Quantidade (' + baseDe(it) + ')<input class="fe-in" type="number" inputmode="decimal" min="0" data-ci="' + i + '" data-k="q" value="' + (it.q > 0 ? it.q : '') + '"></label>' +
        '<label class="sub">Preço<input class="fe-in" type="number" inputmode="decimal" step="0.01" min="0" data-ci="' + i + '" data-k="preco" value="' + (it.preco || '') + '"></label>' +
        '</span><button class="fe-x" data-cdel="' + i + '" aria-label="Tirar ' + esc(it.n) + '">×</button></div>';
    });
    const dif = Math.round(((+c.total || 0) - soma) * 100) / 100;
    h += '<p class="sub" style="margin-top:10px">Soma das linhas: <b>' + brl(soma) + '</b>' + (Math.abs(dif) >= 0.05 ? ' · diferença de ' + brl(dif) + ' para o total (desconto, sacola ou linha que a IA não leu)' : '') + '</p>' +
      '<div class="fe-acts"><button class="btn" id="feCupomNao">Cancelar</button><button class="btn pri" id="feCupomOk"' + (ocupado ? ' disabled' : '') + '>Salvar compra</button></div></div>';
    return h;
  }
  function mudarCupom(t) {
    if (t.dataset.cp) { cupom[t.dataset.cp] = t.dataset.cp === 'total' ? +String(t.value).replace(',', '.') || 0 : t.value; desenhar(); return true; }
    if (t.dataset.ci == null) return false;
    const it = cupom.itens[+t.dataset.ci];
    const k = t.dataset.k;
    if (k === 'q' || k === 'preco') it[k] = t.value === '' ? null : +String(t.value).replace(',', '.');
    else it[k] = t.value;
    if (k !== 'n') desenhar();
    return true;
  }
  async function salvarCupom() {
    if (ocupado) { toast('Salvando, espere um instante.'); return; }
    const c = cupom;
    const total = Math.round((+c.total || 0) * 100) / 100;
    if (!(total > 0)) { toast('Digite o total pago.'); return; }
    const itens = c.itens.filter((it) => String(it.n || '').trim() && +it.preco > 0);
    if (!itens.length) { toast('Nenhum item com preço para salvar.'); return; }
    ocupado = true; desenhar();
    try {
      const dt = /^\d{4}-\d{2}-\d{2}$/.test(c.dt) ? c.dt : hoje();
      const d = 'Mercado' + (c.loja ? ' — ' + c.loja.trim() : '');
      const { id: lanc } = await col.add({ t: 'saida', d, c: 'Mercado', v: total, dt, f: c.forma, p: true, pg: dt, o: 'feira', ts: Date.now() });
      const compra = { id: 'c' + Date.now().toString(36), dt, tipo: c.deFechar && E.lista ? E.lista.tipo : 'avulsa', total, frete: 0, forma: c.forma, lanc, foto: true,
        itens: itens.map((it) => {
          const o = { n: String(it.n).trim(), onde: 'mercado', preco: Math.round(+it.preco * 100) / 100, base: baseDe(it) };
          if (it.id) o.id = it.id;
          if (+it.q > 0) o.q = +it.q;
          return o;
        }) };
      if (c.loja) compra.loja = c.loja.trim();
      if (c.deFechar && E.lista && E.lista.tipo === 'semana') compra.semana = E.lista.semana;
      const h = clone(E.historico) || { contagens: [], compras: [] };
      h.compras = [...(h.compras || []), compra];
      await salvarDoc('historico', h);
      const casa = L.entrarCompra(E.casa, compra, cat());
      casa.dt = casa.dt || dt;
      await salvarDoc('casa', casa);
      if (c.deFechar && E.lista) {
        const ids = new Set(compra.itens.map((i) => i.id).filter(Boolean));
        const lista = clone(E.lista);
        lista.linhas = (lista.linhas || []).filter((l) => !(l.id && ids.has(l.id)));
        await salvarDoc('lista', lista);
        fechando = null;
      }
      cupom = null;
      toast('Compra de ' + brl(total) + ' salva e lançada em Mercado.');
    } catch (e) { toast('Não consegui salvar. Tente de novo.'); }
    finally { ocupado = false; desenhar(); }
  }

  // ---------- Gastos com mercado (painel) ----------
  // grupos fixos: a cor segue o grupo, nunca a posição; nome e valor sempre escritos ao lado
  const GRUPOS = [
    ['Comida', '#257de0', 'arroz, feijão, massas, enlatados, temperos, pão, ovos e leite'],
    ['Carnes', '#f47230', 'frango, carne, porco e bacon'],
    ['Frutas e verduras', '#00b894', 'legumes, verduras e frutas'],
    ['Limpeza', '#f2a600', 'produtos para casa e roupa'],
    ['Higiene', '#ee7fac', 'banho, dentes e desodorante'],
    ['Outros', '#7d8a85', 'itens que não estão no seu catálogo'],
    ['Frete', '#5f6e68', 'entrega dos pedidos online'],
    ['Sem detalhe', '#c3ccc8', 'parte do total que o cupom não mostrou item a item'],
  ];
  const COR = Object.fromEntries(GRUPOS.map(([k, c]) => [k, c]));
  const DESC = Object.fromEntries(GRUPOS.map(([k, , d]) => [k, d]));
  function grupoDe(c) {
    const n = L.normalizar(c);
    if (n === 'carnes') return 'Carnes';
    if (n === 'hortifruti') return 'Frutas e verduras';
    if (n === 'limpeza') return 'Limpeza';
    if (n === 'higiene') return 'Higiene';
    if (n === 'frete') return 'Frete';
    if (n === 'sem detalhe') return 'Sem detalhe';
    if (['graos', 'mercearia', 'padaria', 'ovos e laticinios', 'temperos'].includes(n)) return 'Comida';
    return 'Outros';
  }
  function emGrupos(porCat) {
    const g = {};
    for (const [c, v] of Object.entries(porCat || {})) { const k = grupoDe(c); g[k] = Math.round(((g[k] || 0) + v) * 100) / 100; }
    return g;
  }
  let mesVer = null, grupoAberto = null, compraAberta = null, itemAberto = null;
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mesCurto = (m) => MESES[+m.slice(5, 7) - 1] + '/' + m.slice(2, 4);
  const mesLongo = (m) => MESES_LONGOS[+m.slice(5, 7) - 1];
  function linhaFina(serie) {
    const W = 96, H = 32;
    const v = serie.map((p) => p.porUn), mn = Math.min(...v), mx = Math.max(...v);
    const px = (i) => 4 + (i * (W - 8)) / (serie.length - 1);
    const py = (x) => (mx === mn ? H / 2 : 4 + (1 - (x - mn) / (mx - mn)) * (H - 8));
    const pts = v.map((x, i) => px(i).toFixed(1) + ',' + py(x).toFixed(1)).join(' ');
    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="#257de0" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      v.map((x, i) => '<circle cx="' + px(i).toFixed(1) + '" cy="' + py(x).toFixed(1) + '" r="3" fill="#257de0" stroke="#fff" stroke-width="2"/>').join('') + '</svg>';
  }
  function precoUn(porUn, base) {
    if (base === 'g') return brl(porUn * 1000) + ' o kg';
    if (base === 'ml') return brl(porUn * 1000) + ' o litro';
    return brl(porUn) + ' a unidade';
  }
  const seta = (aberto) => '<span class="fe-seta" aria-hidden="true">' + (aberto ? '▴' : '▾') + '</span>';
  function htmlHistItem(id) {
    const it = itemDe(id);
    const base = (it && it.base) || 'un';
    const serie = L.precoNoTempo(E.historico, id);
    if (!serie.length) return '<div class="fe-det"><p class="sub" style="margin:0">Ainda sem preço com quantidade para comparar.</p></div>';
    let h = '<div class="fe-det"><div class="fe-hist"><div>';
    serie.forEach((p) => { h += '<div class="fe-hl"><span>' + dataBR(p.dt) + '</span><b>' + precoUn(p.porUn, base) + '</b></div>'; });
    h += '</div>' + (serie.length >= 2 ? linhaFina(serie) : '') + '</div>';
    if (serie.length >= 2) {
      const a = serie[0].porUn, b = serie[serie.length - 1].porUn, d = Math.round(((b - a) / a) * 100);
      h += '<p class="sub" style="margin:6px 0 0">' + (d ? (d > 0 ? 'Subiu ' : 'Caiu ') + Math.abs(d) + '% desde ' + dataBR(serie[0].dt) + '.' : 'Mesmo preço desde ' + dataBR(serie[0].dt) + '.') + '</p>';
    } else h += '<p class="sub" style="margin:6px 0 0">Na próxima compra deste item dá para comparar o preço.</p>';
    return h + '</div>';
  }
  function htmlGastos() {
    const meses = L.gastosPorMes(E.historico, cat());
    let h = '<div class="card"><h3>Gastos com mercado</h3>' +
      '<button class="btn pri" id="feCupomFoto" style="width:100%;margin:2px 0 6px">Registrar compra pela foto</button>' +
      '<p class="sub">' + esc(AVISO_FOTO) + '</p>';
    if (!meses.length) return h + '<p class="sub">Ainda não há compras registradas. Depois da primeira, aqui aparece quanto você gastou, em quê e como os preços mudam.</p></div>';
    const ver = mesVer && meses.some((m) => m.mes === mesVer) ? mesVer : meses[meses.length - 1].mes;
    const iv = meses.findIndex((m) => m.mes === ver);
    const m = meses[iv], ant = meses[iv - 1];
    const compras = ((E.historico && E.historico.compras) || []).filter((c) => String(c.dt).slice(0, 7) === ver).sort((a, b) => (a.dt < b.dt ? 1 : -1));
    const meta = metaMercado();
    // mês escolhido
    if (meses.length > 1) h += '<div class="fe-chips" role="group" aria-label="Escolher o mês">' + meses.slice(-12).map((x) => '<button class="chip' + (x.mes === ver ? ' on' : '') + '" data-mesver="' + x.mes + '" aria-pressed="' + (x.mes === ver) + '">' + mesCurto(x.mes) + '</button>').join('') + '</div>';
    h += '<div class="fe-big">' + brl(m.total) + '</div><p class="sub" style="margin:0 0 8px">gastos em ' + mesLongo(ver) + ' · ' + compras.length + (compras.length === 1 ? ' compra' : ' compras') +
      (ant ? ' · ' + (m.total >= ant.total ? '+' : '−') + Math.abs(Math.round(((m.total - ant.total) / (ant.total || 1)) * 100)) + '% que ' + mesLongo(ant.mes) : '') + '</p>';
    if (meta > 0) {
      const pct = Math.round((m.total / meta) * 100);
      h += '<div class="fe-meta"><span class="fe-trilho"><b style="width:' + Math.min(pct, 100) + '%;background:' + (pct > 100 ? '#dc3c3d' : '#00463c') + '"></b></span><span class="fe-val">' + pct + '% da meta de ' + brl(meta) + (pct > 100 ? ' · passou ' + brl(m.total - meta) : ' · sobram ' + brl(meta - m.total)) + '</span></div>';
    }
    // por categoria (toque para ver os itens)
    const g = L.gastosDoMes(E.historico, cat(), ver);
    const grupos = Object.entries(emGrupos(m.porCat)).sort((a, b) => b[1] - a[1]);
    h += '<div class="fe-grupo">Em que gastei · toque para ver os itens</div>';
    grupos.forEach(([k, v]) => {
      const pct = m.total ? Math.round((v / m.total) * 100) : 0;
      const aberto = grupoAberto === k;
      h += '<button class="fe-lin" data-grupo="' + esc(k) + '" aria-expanded="' + aberto + '"><span class="fe-lt"><span><i class="fe-bol" style="background:' + COR[k] + '"></i><b>' + k + '</b></span><small>' + esc(DESC[k]) + '</small>' +
        '<span class="fe-trilho"><b style="width:' + pct + '%;background:' + COR[k] + '"></b></span></span><span class="fe-lv"><b>' + brl(v) + '</b><small>' + pct + '%</small>' + seta(aberto) + '</span></button>';
      if (!aberto) return;
      if (k === 'Sem detalhe' || k === 'Frete') {
        h += '<div class="fe-det"><p class="sub" style="margin:0">' + (k === 'Frete' ? 'Frete pago nos pedidos online do mês.' : 'O cupom desta compra não foi lido item a item. Com a foto do cupom, a próxima compra vem toda detalhada.') + '</p></div>';
        return;
      }
      const dele = g.itens.filter((it) => grupoDe(it.cat) === k);
      h += '<div class="fe-det">';
      dele.forEach((it) => {
        const ab = it.id && itemAberto === it.id;
        h += it.id
          ? '<button class="fe-lin fe-sub" data-item="' + esc(it.id) + '" aria-expanded="' + ab + '"><span class="fe-lt"><span>' + esc(it.n) + '</span><small>ver preço ao longo do tempo</small></span><span class="fe-lv"><b>' + brl(it.v) + '</b>' + seta(ab) + '</span></button>' + (ab ? htmlHistItem(it.id) : '')
          : '<div class="fe-lin fe-sub"><span class="fe-lt"><span>' + esc(it.n) + '</span></span><span class="fe-lv"><b>' + brl(it.v) + '</b></span></div>';
      });
      h += '</div>';
    });
    // compras do mês (toque para ver o que veio)
    h += '<div class="fe-grupo">Compras de ' + mesLongo(ver) + '</div>';
    compras.forEach((c) => {
      const ab = compraAberta === c.id;
      const n = (c.itens || []).length;
      h += '<button class="fe-lin" data-compra="' + esc(c.id) + '" aria-expanded="' + ab + '"><span class="fe-lt"><span><b>' + dataBR(c.dt) + '</b> · ' + esc(c.loja || (c.tipo === 'online' ? 'Pedido online' : 'Mercado')) + '</span><small>' + n + (n === 1 ? ' item' : ' itens') + (c.forma ? ' · ' + esc(c.forma) : '') + (c.foto ? ' · pela foto' : '') + '</small></span><span class="fe-lv"><b>' + brl(c.total) + '</b>' + seta(ab) + '</span></button>';
      if (!ab) return;
      h += '<div class="fe-det">';
      let soma = 0;
      (c.itens || []).slice().sort((a, b) => (+b.preco || 0) - (+a.preco || 0)).forEach((it) => {
        soma += +it.preco || 0;
        const q = it.q ? fmtQ(it.q, it.base || ((itemDe(it.id) || {}).base)) : '';
        h += '<div class="fe-hl"><span>' + esc(it.n) + (q ? ' <small>' + q + '</small>' : '') + '</span><b>' + (it.preco ? brl(it.preco) : '—') + '</b></div>';
      });
      const resto = Math.round(((+c.total || 0) - soma - (+c.frete || 0)) * 100) / 100;
      if (+c.frete) h += '<div class="fe-hl"><span>Frete</span><b>' + brl(c.frete) + '</b></div>';
      if (resto >= 0.05) h += '<div class="fe-hl"><span>Sem detalhe <small>não aparece item a item</small></span><b>' + brl(resto) + '</b></div>';
      h += '</div>';
    });
    // evolução (só com 2 meses ou mais; cada coluna é um botão)
    if (meses.length > 1) {
      const ult = meses.slice(-6), max = Math.max(...ult.map((x) => x.total), 1);
      h += '<div class="fe-grupo">Mês a mês</div><div class="fe-cols">' + ult.map((x) => '<button class="fe-col' + (x.mes === ver ? ' on' : '') + '" data-mesver="' + x.mes + '" aria-label="' + mesLongo(x.mes) + ': ' + brl(x.total) + '"><small>' + brl(x.total).replace(',00', '') + '</small><span style="height:' + Math.max(4, Math.round((x.total / max) * 90)) + 'px"></span><b>' + mesCurto(x.mes) + '</b></button>').join('') + '</div>';
    }
    return h + '</div>';
  }

  // ---------- Preços e consumo ----------
  function ultimosPrecos(id) {
    const out = {};
    for (const c of ((E.historico && E.historico.compras) || []).slice().sort((a, b) => (a.dt < b.dt ? -1 : 1))) {
      const itens = c.itens || [];
      for (const it of itens) {
        if (it.id !== id || !(it.preco > 0)) continue;
        const lugar = it.onde === 'online' ? 'online' : 'mercado';
        out[lugar] = { dt: c.dt, preco: it.preco, frete: lugar === 'online' && c.frete ? c.frete / itens.length : 0 };
      }
    }
    return out;
  }
  function htmlPrecos() {
    const cons = L.consumo(E.historico, cat());
    const grupos = {};
    cat().forEach((it) => { (grupos[it.cat || 'outros'] = grupos[it.cat || 'outros'] || []).push(it); });
    let h = htmlGastos() + '<div class="card"><h3>Itens, preços e lista de sempre</h3><p class="sub">Em "todo mês", diga quantas embalagens você compra sempre: a compra do mês já pede isso, descontando o que tem em casa. Ao lado, o último preço pago em cada lugar e onde você compra.</p>';
    if (!cat().length) return h + '<p class="sub">O catálogo ainda está vazio.</p></div>';
    Object.keys(grupos).sort((a, b) => a.localeCompare(b, 'pt')).forEach((g) => {
      h += '<div class="fe-grupo">' + esc(g) + '</div>';
      grupos[g].sort((a, b) => a.n.localeCompare(b.n, 'pt')).forEach((it) => {
        const p = ultimosPrecos(it.id), c = cons[it.id] || {};
        const partes = [];
        if (p.mercado) partes.push('mercado ' + brl(p.mercado.preco) + ' (' + dataBR(p.mercado.dt) + ')');
        if (p.online) partes.push('online ' + brl(p.online.preco) + (p.online.frete ? ' + ' + brl(p.online.frete) + ' de frete' : '') + ' (' + dataBR(p.online.dt) + ')');
        if (c.porMes) partes.push('usa ~' + fmtQ(c.porMes, it.base) + ' por mês');
        if (c.duraMeses) partes.push('dura ~' + String(c.duraMeses).replace('.', ',') + (c.duraMeses === 1 ? ' mês' : ' meses'));
        const barato = L.lugarMaisBarato(E.historico, it.id);
        h += '<div class="fe-row"><span class="nm">' + esc(it.n) + (barato ? ' <span class="fe-tag muito">mais barato ' + (barato === 'online' ? 'online' : 'no mercado') + '</span>' : '') +
          '<small>' + esc(partes.join(' · ') || 'sem preço ainda') + '</small></span>' +
          campoMes('data-mes="' + esc(it.id) + '"', it) +
          '<select class="fe-in" data-onde="' + esc(it.id) + '" aria-label="Onde compro ' + esc(it.n) + '"><option value="mercado"' + (it.onde !== 'online' ? ' selected' : '') + '>Mercado</option><option value="online"' + (it.onde === 'online' ? ' selected' : '') + '>Online</option></select></div>';
      });
    });
    return h + '</div>';
  }
  // "compro todo mês": quantas embalagens (ou unidades) entram sempre na compra do mês
  function campoMes(attr, it, valor) {
    const v = valor !== undefined ? valor : it.mes;
    const und = it.emb ? 'emb. de ' + fmtQ(it.emb, it.base) : 'un';
    return '<label class="fe-mes"><input class="fe-in" type="number" inputmode="numeric" min="0" step="1" ' + attr + ' value="' + (+v > 0 ? +v : '') + '" placeholder="0" aria-label="Compro todo mês de ' + esc(it.n) + '"><small>todo mês · ' + esc(und) + '</small></label>';
  }
  async function mudarMes(t) {
    const catalogo = clone(cat());
    const it = catalogo.find((i) => i.id === t.dataset.mes);
    if (!it) return;
    const n = Math.max(0, Math.round(+String(t.value).replace(',', '.') || 0));
    if (n) it.mes = n; else delete it.mes;
    await salvarDoc('catalogo', { itens: catalogo });
    toast(it.n + (n ? ': ' + n + ' todo mês.' : ': fora da lista de sempre.'));
  }
  async function mudarOnde(t) {
    const catalogo = clone(cat());
    const it = catalogo.find((i) => i.id === t.dataset.onde);
    if (!it) return;
    it.onde = t.value;
    await salvarDoc('catalogo', { itens: catalogo });
    toast(it.n + ': ' + (t.value === 'online' ? 'compro online.' : 'compro no mercado.'));
  }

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
      if (b.dataset.mesver) { mesVer = b.dataset.mesver; grupoAberto = compraAberta = itemAberto = null; desenhar(); return; }
      if (b.dataset.grupo) { grupoAberto = grupoAberto === b.dataset.grupo ? null : b.dataset.grupo; itemAberto = null; desenhar(); return; }
      if (b.dataset.compra) { compraAberta = compraAberta === b.dataset.compra ? null : b.dataset.compra; desenhar(); return; }
      if (b.dataset.item) { itemAberto = itemAberto === b.dataset.item ? null : b.dataset.item; desenhar(); return; }
      if (b.id === 'feCupomFoto') return pedirFoto(false);
      if (b.id === 'feCupomFechar') return pedirFoto(true);
      if (b.id === 'feCupomNao') { cupom = null; desenhar(); return; }
      if (b.id === 'feCupomOk') return salvarCupom();
      if (b.dataset.cdel != null && cupom) { cupom.itens.splice(+b.dataset.cdel, 1); desenhar(); return; }
      if (b.id === 'feLer') return entender();
      if (b.id === 'feMic') return microfone(b);
      if (b.id === 'feDescartar') { rasc = null; desenhar(); return; }
      if (b.id === 'feSalvarCasa') return salvarCasa();
      if (b.id === 'feCasaEditar') return editarCasa();
      if (b.id === 'feCasaAdd' || b.id === 'feAddItem') return adicionarItem();
      if (b.dataset.del != null) { rasc.linhas.splice(+b.dataset.del, 1); desenhar(); return; }
      if (b.dataset.deln != null) { rasc.novos.splice(+b.dataset.deln, 1); desenhar(); return; }
      return cliqueCompras(b);
    });
    sec.addEventListener('change', (e) => {
      const t = e.target;
      if (cupom && mudarCupom(t)) return;
      if (t.dataset.i != null && rasc) {
        const l = rasc.linhas[+t.dataset.i], item = Object.assign({}, itemDe(l.id), { modo: modoDe(l) });
        if (t.dataset.k === 'nome') { l.n = t.value; return; }
        if (t.dataset.k === 'mes') { l.mes = Math.max(0, Math.round(+String(t.value).replace(',', '.') || 0)); return; }
        if (t.dataset.k === 'modo') { l.modo = t.value; if (t.value === 'nivel') { l.q = null; } else { l.nivel = undefined; } desenhar(); return; }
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
      if ((t.dataset.li != null || t.dataset.lp != null) && E.lista) mudarLinha(t);
      if (t.dataset.onde) mudarOnde(t);
      if (t.dataset.mes) mudarMes(t);
    });
    sec.addEventListener('input', (e) => { if (e.target.id === 'feTxt') { rasc = rasc || null; } });
  }

  let ditado = null, baseFala = '', ouvindo = false;
  const juntar = (a, b) => [a, b].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
  function microfone(btn) {
    if (!ditado) {
      ditado = window.gsNovoDitado();
      // cada pedaço final vira um trecho separado por vírgula (a fala costuma vir sem pontuação)
      ditado.onPartial(({ text }) => { const t = $('feTxt') || $('feObj'); if (t) t.value = juntar(baseFala, text); });
      ditado.onFinal(({ text }) => { baseFala = juntar(baseFala, text); const t = $('feTxt') || $('feObj'); if (t) t.value = baseFala; });
      ditado.onState(({ state }) => { ouvindo = state === 'listening'; const b = $('feMic') || $('feObjMic'); if (b) b.classList.toggle('on', ouvindo); });
    }
    const alvo = $('feTxt') || $('feObj');
    if (ouvindo) { ditado.stop().then(() => { if (btn.id === 'feMic') entender(); }).catch(() => {}); return; }
    baseFala = alvo ? alvo.value.trim() : '';
    ditado.start().catch((e) => { if (e && e.code === 'not_granted') toast('Microfone não liberado. Dá para escrever.'); });
  }

  // Dado novo chegando enquanto a pessoa digita: espera ela sair do campo para redesenhar (não apaga o que está digitando).
  let redesenhoPendente = false;
  function digitandoEm(id) {
    const f = document.activeElement, caixa = $(id);
    return !!(f && caixa && caixa.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName));
  }
  function redesenhar() {
    if (digitandoEm('t-feira')) { redesenhoPendente = true; return; }
    redesenhoPendente = false; desenhar(true);
  }
  // espera um pouco depois de sair do campo, para não trocar o botão que a pessoa está tocando
  document.addEventListener('focusout', () => setTimeout(() => { if (redesenhoPendente) redesenhar(); }, 400));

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
          if (k === 'cfg' && !digitandoEm('feCfg')) cartaoAjustes();
          redesenhar();
        });
      }
      col.onSnapshot((s) => { E.lanc = s.docs.map((x) => Object.assign({ id: x.id }, x.data() || {})); if (parte === 'lista') redesenhar(); });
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
