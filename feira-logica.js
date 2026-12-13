// Feira — contas da feira (sem tela, sem internet). Usado pelo app e pelos testes.
// Quantidades de itens contados em quantidade ficam sempre na unidade base: g, ml ou un.
(function (raiz) {
  'use strict';

  function normalizar(txt) {
    return String(txt == null ? '' : txt).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  }

  // ---------- unidades ----------
  const UN = [
    [/^(kg|kilos?|quilos?)$/, 'g', 1000],
    [/^(g|gr|gramas?)$/, 'g', 1],
    [/^(l|litros?)$/, 'ml', 1000],
    [/^(ml|mililitros?)$/, 'ml', 1],
    [/^(un|unid|unidades?)$/, 'un', 1],
    [/^(duzias?)$/, 'un', 12],
    [/^(pacotes?|pct|latas?|caixas?|sacos?|potes?|garrafas?|vidros?)$/, 'emb', 1],
  ];
  const UN_RE = '(kg|kilos?|quilos?|g|gr|gramas?|l|litros?|ml|mililitros?|un|unid|unidades?|duzias?|pacotes?|pct|latas?|caixas?|sacos?|potes?|garrafas?|vidros?)';

  function paraBase(q, un, item) {
    q = +q;
    if (!isFinite(q) || !item) return null;
    if (!un) return item.base === 'un' ? { q: Math.round(q) } : null;
    const u = normalizar(un);
    for (const [re, base, fator] of UN) {
      if (!re.test(u)) continue;
      if (base === 'emb') return item.emb ? { q: Math.round(q * item.emb) } : null;
      if (base !== item.base) return null;
      return { q: Math.round(q * fator) };
    }
    return null;
  }

  // ---------- achar o item do catálogo dentro de um trecho ----------
  function formas(nome) {
    const n = normalizar(nome);
    const f = new Set([n, n + 's', n + 'es']);
    if (/ao$/.test(n)) { f.add(n.replace(/ao$/, 'oes')); f.add(n.replace(/ao$/, 'aes')); }
    if (/l$/.test(n)) f.add(n.replace(/l$/, 'is'));
    return [...f];
  }
  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function acharItem(trecho, catalogo) {
    const t = ' ' + normalizar(trecho) + ' ';
    let melhor = null, tam = 0;
    for (const item of catalogo || []) {
      for (const nome of [item.n, ...(item.apelidos || [])]) {
        for (const f of formas(nome)) {
          if (f.length > tam && new RegExp('[^a-z0-9]' + escapar(f) + '[^a-z0-9]').test(t)) { melhor = item; tam = f.length; }
        }
      }
    }
    return melhor;
  }

  // ---------- ler o que a pessoa falou ----------
  const NUM_PALAVRA = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, meio: 0.5, meia: 0.5 };

  function nivelDe(n) {
    if (/\b(acabou|acabaram|nao tem|sem|zerad[oa]s?|faltando|falta)\b/.test(n)) return 'acabou';
    if (/\b(pouco|pouca|pouquinho|pouquinha|acabando|no fim)\b/.test(n)) return 'pouco';
    if (/\b(muito|muita|bastante|cheio|cheia)\b/.test(n)) return 'muito';
    return null;
  }

  function numeroDe(n) {
    let m = n.match(new RegExp('(\\d+(?:#\\d+)?)\\s*' + UN_RE + '?\\b'));
    if (m) return { q: parseFloat(m[1].replace('#', '.')), un: m[2] || null };
    m = n.match(new RegExp('\\b(' + Object.keys(NUM_PALAVRA).join('|') + ')\\b\\s*' + UN_RE + '?\\b'));
    if (m) return { q: NUM_PALAVRA[m[1]], un: m[2] || null };
    return null;
  }

  // Fala sem pontuação ("arroz 2 kg feijão 1 kg"): quebra um trecho com mais de um item do catálogo,
  // deixando cada item com o número e o nível que estão perto dele.
  const COMECA = /^(\d|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|meio|meia|acabou|acabaram|tenho|tem|comprei|falta|faltando|sem|nao)$/;
  const NIVEL_PAL = /^(pouco|pouca|pouquinho|muito|muita|bastante)$/;
  function dividirTrecho(bruto, catalogo) {
    const w = bruto.split(/\s+/).filter(Boolean);
    if (w.length < 2) return [bruto];
    const nw = w.map(normalizar);
    const txt = (g) => g.map((k) => nw[k]).join(' ');
    const temItem = (g) => !!acharItem(txt(g), catalogo);
    const temInfo = (g) => !!(numeroDe(txt(g)) || nivelDe(txt(g)));
    const comecaItem = (i) => !!(acharItem(nw[i], catalogo) ||
      (acharItem(nw.slice(i, i + 3).join(' '), catalogo) && !acharItem(nw.slice(i + 1, i + 3).join(' '), catalogo)));
    // 1) corta antes de número, de palavra que abre uma fala ("acabou", "tem") e de cada item
    const grupos = [];
    for (let i = 0; i < w.length; i++) {
      const corta = i === 0 || COMECA.test(nw[i].replace(/^(\d).*/, '$1')) || comecaItem(i) ||
        (NIVEL_PAL.test(nw[i]) && i + 1 < w.length && comecaItem(i + 1));
      if (corta || !grupos.length) grupos.push([]);
      grupos[grupos.length - 1].push(i);
    }
    // 2) pedaço sem item: "2 kg de" / "acabou o" vai para o próximo item; "2 kg" / "tem muito" volta para o anterior
    const fim = [];
    let pend = [];
    for (const g of grupos) {
      if (temItem(g)) { fim.push(pend.concat(g)); pend = []; continue; }
      const ant = fim[fim.length - 1];
      const liga = /^(de|do|da|dos|das|o|a|os|as)$/.test(nw[g[g.length - 1]]);
      if (!liga && !pend.length && ant && !temInfo(ant)) ant.push(...g);
      else pend = pend.concat(g);
    }
    if (pend.length) fim.push(pend);
    if (fim.length < 2) return [bruto];
    return fim.map((g) => g.map((k) => w[k]).join(' '));
  }

  function lerFala(texto, catalogo) {
    const out = { itens: [], desconhecidos: [], semUnidade: [] };
    const protegido = String(texto || '').replace(/(\d)[,.](\d)/g, '$1#$2');
    const trechos = [].concat(...protegido.split(/[,;.\n]|\s+e\s+/i).map((t) => t.trim()).filter(Boolean).map((t) => dividirTrecho(t, catalogo)));
    for (const bruto of trechos) {
      const original = bruto.replace(/#/g, ',');
      const n = normalizar(bruto);
      const item = acharItem(n, catalogo);
      if (!item) { out.desconhecidos.push(original); continue; }
      const nivel = nivelDe(n);
      const num = numeroDe(n);
      if (item.modo === 'nivel') {
        if (nivel) out.itens.push({ id: item.id, nivel });
        else if (num) out.itens.push({ id: item.id, nivel: num.q > 0 ? 'muito' : 'acabou' });
        else out.semUnidade.push(original);
        continue;
      }
      if (nivel === 'acabou') { out.itens.push({ id: item.id, q: 0 }); continue; }
      const b = num ? paraBase(num.q, num.un, item) : null;
      if (b) out.itens.push({ id: item.id, q: b.q });
      else out.semUnidade.push(original);
    }
    return out;
  }

  // ---------- o que as receitas pedem ----------
  const clonar = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const chaveIng = (g) => (g.id || 'n:' + normalizar(g.n)) + '|' + g.base;

  // Soma os ingredientes (por porção) de cada refeição do plano; semana = 0..3 ou todas.
  function precisa(plano, receitas, op) {
    const s0 = op && op.semana != null ? op.semana : null;
    const d0 = op && op.dia != null ? op.dia : null;
    const porId = {};
    (receitas || []).forEach((r) => { porId[r.id] = r; });
    const out = {};
    ((plano && plano.semanas) || []).forEach((sem, w) => {
      if (s0 != null && w !== s0) return;
      (sem.dias || []).forEach((d, i) => (d0 != null && i !== d0 ? [] : [d.almoco, d.janta]).forEach((rid) => {
        const r = porId[rid];
        if (!r) return;
        for (const g of r.ing || []) {
          const k = chaveIng(g);
          const o = out[k] || (out[k] = { id: g.id, n: g.n, q: 0, base: g.base });
          o.q += +g.q || 0;
        }
      }));
    });
    return out;
  }

  function ordenar(linhas) {
    return linhas.sort((a, b) => String(a.cat || '').localeCompare(String(b.cat || ''), 'pt') || String(a.n).localeCompare(String(b.n), 'pt'));
  }

  // Lista de compras: ciclo 'mes' (o que dura, 4 semanas) ou 'semana' (fresco da semana N).
  function montarLista({ catalogo, casa, plano, receitas, ciclo, semana, lugares }) {
    const cat = {};
    (catalogo || []).forEach((i) => { cat[i.id] = i; });
    const emCasa = (casa && casa.itens) || {};
    const lugar = (item) => (lugares && lugares[item.id]) || item.onde || 'mercado';
    const prec = precisa(plano, receitas, ciclo === 'semana' ? { semana } : null);
    // item de 15 em 15 dias (ex.: tomate): a semana par já leva a seguinte; a ímpar não leva
    if (ciclo === 'semana') {
      const quinz = (p) => p.id && cat[p.id] && cat[p.id].quinzena;
      for (const [k, p] of Object.entries(prec)) if (quinz(p) && semana % 2 === 1) delete prec[k];
      if (semana % 2 === 0) {
        for (const [k, p] of Object.entries(precisa(plano, receitas, { semana: semana + 1 }))) {
          if (!quinz(p)) continue;
          if (prec[k]) prec[k] = Object.assign({}, prec[k], { q: prec[k].q + p.q }); else prec[k] = p;
        }
      }
    }
    const linhas = [];
    const usados = new Set();
    const alvo = {}; // id -> quanto precisa ter (na base do item)
    for (const p of Object.values(prec)) {
      const item = p.id && cat[p.id];
      if (!item) {
        if (ciclo === 'semana') linhas.push({ n: p.n, q: Math.round(p.q), base: p.base, emb: 0, onde: 'mercado', cat: 'outros' });
        continue;
      }
      if (item.ciclo !== ciclo) continue;
      if (item.modo === 'nivel') { usados.add(item.id); continue; }
      if (p.base !== item.base) {
        linhas.push({ id: item.id, n: item.n, q: Math.round(p.q), base: p.base, emb: 0, onde: lugar(item), cat: item.cat, conferir: true });
        continue;
      }
      alvo[item.id] = (alvo[item.id] || 0) + p.q;
    }
    // lista de sempre ("mes" = embalagens compradas todo mês): na compra do mês vale o maior entre ela e os pratos
    if (ciclo === 'mes') {
      for (const item of catalogo || []) {
        if (item.modo === 'nivel' || !(+item.mes > 0)) continue;
        alvo[item.id] = Math.max(alvo[item.id] || 0, +item.mes * (item.emb || 1));
      }
    }
    for (const [id, quer] of Object.entries(alvo)) {
      const item = cat[id];
      const tem = (emCasa[item.id] && +emCasa[item.id].q) || 0;
      const falta = Math.max(0, quer - tem);
      if (falta <= 0) continue;
      const emb = item.emb ? Math.ceil(falta / item.emb) : 0;
      linhas.push({ id: item.id, n: item.n, q: item.emb ? emb * item.emb : Math.round(falta), base: item.base, emb, onde: lugar(item), cat: item.cat });
    }
    // itens de nível (temperos, limpeza…): nunca pela quantidade da receita; compra quando falta
    // (o de sempre, ou 1 embalagem). Com lista de sempre, só não compra se está "muito".
    for (const item of catalogo || []) {
      if (item.modo !== 'nivel') continue;
      const sempre = ciclo === 'mes' && +item.mes > 0 ? +item.mes : 0;
      if (item.ciclo !== ciclo && !sempre) continue;
      const c = emCasa[item.id];
      const comprar = sempre ? !(c && c.nivel === 'muito') : c ? c.nivel === 'pouco' || c.nivel === 'acabou' : usados.has(item.id);
      const n = sempre || 1;
      if (comprar) linhas.push({ id: item.id, n: item.n, q: (item.emb || 0) * n, base: item.base, emb: n, onde: lugar(item), cat: item.cat });
    }
    ordenar(linhas);
    return { feira: linhas.filter((l) => l.onde !== 'online'), online: linhas.filter((l) => l.onde === 'online') };
  }

  // Tira da casa o que as receitas da semana usaram (sem ficar negativo; nível não muda).
  // dias: só esses dias da semana (cozinhar dia a dia); sem dias, a semana inteira.
  function cozinhei(casa, plano, receitas, semana, catalogo, dias) {
    const nova = clonar(casa) || { itens: {} };
    nova.itens = nova.itens || {};
    const cat = {};
    (catalogo || []).forEach((i) => { cat[i.id] = i; });
    const usado = {};
    for (const dia of dias || [null]) {
      for (const [k, p] of Object.entries(precisa(plano, receitas, { semana, dia }))) {
        if (usado[k]) usado[k].q += p.q; else usado[k] = Object.assign({}, p);
      }
    }
    for (const p of Object.values(usado)) {
      const atual = p.id && nova.itens[p.id];
      if (!atual || typeof atual.q !== 'number') continue;
      if (cat[p.id] && cat[p.id].base !== p.base) continue;
      atual.q = Math.max(0, atual.q - p.q);
    }
    return nova;
  }

  // Soma à casa o que foi comprado; item de nível comprado vira "muito".
  function entrarCompra(casa, compra, catalogo) {
    const nova = clonar(casa) || { itens: {} };
    nova.itens = nova.itens || {};
    const cat = {};
    (catalogo || []).forEach((i) => { cat[i.id] = i; });
    for (const it of (compra && compra.itens) || []) {
      const item = it.id && cat[it.id];
      if (!item) continue;
      if (item.modo === 'nivel') { nova.itens[item.id] = { nivel: 'muito' }; continue; }
      // quantidade em outra unidade (linha "conferir") não dá para somar
      if (it.conferir || (it.base && it.base !== item.base) || !(+it.q > 0)) continue;
      const atual = nova.itens[item.id];
      nova.itens[item.id] = { q: ((atual && +atual.q) || 0) + (+it.q || 0) };
    }
    return nova;
  }

  // ---------- regra do cardápio ----------
  const DIAS = 7, SEMANAS = 4, MAX_VEZES = 4;

  function validarPlano(plano, receitas) {
    const erros = [];
    const nome = {}, naoCongela = {};
    (receitas || []).forEach((r) => { nome[r.id] = r.nome; naoCongela[r.id] = r.congela === false; });
    const sem = (plano && plano.semanas) || [];
    if (sem.length !== SEMANAS) erros.push('O plano precisa de ' + SEMANAS + ' semanas (veio com ' + sem.length + ').');
    let anterior = null;
    sem.forEach((s, w) => {
      const S = 'Semana ' + (w + 1);
      const dias = (s && s.dias) || [];
      if (dias.length !== DIAS) { erros.push(S + ': precisa de 7 dias (veio com ' + dias.length + ').'); anterior = null; return; }
      const seq = [];
      dias.forEach((d, i) => {
        for (const ref of [d.almoco, d.janta]) if (!nome[ref]) erros.push(S + ', dia ' + (i + 1) + ': receita desconhecida (' + ref + ').');
        if (d.almoco === d.janta) erros.push(S + ', dia ' + (i + 1) + ': almoço e janta iguais (' + (nome[d.almoco] || d.almoco) + ').');
        if (geladeiraOuCongelador(i) === 'congelador') for (const ref of new Set([d.almoco, d.janta])) if (naoCongela[ref]) erros.push(S + ', dia ' + (i + 1) + ': ' + nome[ref] + ' não congela e este dia vai para o congelador.');
        seq.push(d.almoco, d.janta);
      });
      for (let i = 1; i + 1 < seq.length; i += 2) {
        if (seq[i] === seq[i + 1]) erros.push(S + ', dia ' + ((i + 1) / 2 + 1) + ': refeições seguidas iguais (' + (nome[seq[i]] || seq[i]) + ').');
      }
      const vezes = {};
      seq.forEach((r) => { vezes[r] = (vezes[r] || 0) + 1; });
      for (const [r, n] of Object.entries(vezes)) if (n > MAX_VEZES) erros.push(S + ': ' + (nome[r] || r) + ' aparece ' + n + ' vezes (máximo ' + MAX_VEZES + ').');
      if (anterior) {
        for (const r of Object.keys(vezes)) if (anterior.has(r)) erros.push(S + ' repete ' + (nome[r] || r) + ' da semana ' + w + '.');
      }
      anterior = new Set(seq);
    });
    return { ok: erros.length === 0, erros };
  }

  const geladeiraOuCongelador = (dia) => (dia <= 2 ? 'geladeira' : 'congelador');

  // Monta o mês sem IA, com receitas já salvas (precisa de 8 com ingredientes).
  function planoLocal(receitas, op) {
    op = op || {};
    const evitar = new Set(op.evitar || []);
    const uteis = (receitas || []).filter((r) => r && r.ing && r.ing.length && r.congela !== false && !evitar.has(r.id));
    if (uteis.length < 8) return null;
    const n = uteis.length;
    const semanas = [];
    for (let w = 0; w < SEMANAS; w++) {
      const quatro = [0, 1, 2, 3].map((i) => uteis[(4 * w + i) % n]);
      const dias = [];
      for (let d = 0; d < DIAS; d++) dias.push({ almoco: quatro[(2 * d) % 4].id, janta: quatro[(2 * d + 1) % 4].id });
      const vezes = (r) => [...dias].reduce((s, d) => s + (d.almoco === r.id) + (d.janta === r.id), 0);
      semanas.push({ dias, roteiro: quatro.map((r) => 'Preparar ' + r.nome + ' (' + vezes(r) + ' porções)'), cozinhado: false });
    }
    return { mes: op.mes || '', objetivo: op.objetivo || '', semanas };
  }

  // ---------- histórico ----------
  const diaUTC = (iso) => { const [a, m, d] = String(iso).split('-').map(Number); return Date.UTC(a, m - 1, d); };
  const diasEntre = (a, b) => Math.round((diaUTC(b) - diaUTC(a)) / 864e5);
  function hojeISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function consumo(historico, catalogo) {
    const out = {};
    const conts = ((historico && historico.contagens) || []).slice().sort((a, b) => (a.dt < b.dt ? -1 : 1));
    const comps = ((historico && historico.compras) || []).slice().sort((a, b) => (a.dt < b.dt ? -1 : 1));
    for (const item of catalogo || []) {
      if (item.modo === 'nivel') {
        const datas = comps.filter((c) => (c.itens || []).some((i) => i.id === item.id)).map((c) => c.dt);
        if (datas.length >= 2) {
          let soma = 0;
          for (let i = 1; i < datas.length; i++) soma += diasEntre(datas[i - 1], datas[i]);
          out[item.id] = { duraMeses: Math.round((soma / (datas.length - 1) / 30) * 10) / 10 };
        }
        continue;
      }
      const taxas = [];
      const doItem = conts.filter((c) => c.itens && c.itens[item.id] && typeof c.itens[item.id].q === 'number');
      for (let i = 1; i < doItem.length; i++) {
        const a = doItem[i - 1], b = doItem[i];
        const qa = a.itens[item.id], qb = b.itens[item.id];
        const meio = comps.filter((c) => c.dt > a.dt && c.dt <= b.dt).flatMap((c) => (c.itens || []).filter((x) => x.id === item.id));
        const dias = diasEntre(a.dt, b.dt);
        if (!meio.length || dias <= 0) continue;
        const usado = qa.q + meio.reduce((s, x) => s + (+x.q || 0), 0) - qb.q;
        if (usado >= 0) taxas.push((usado / dias) * 30);
      }
      if (taxas.length) out[item.id] = { porMes: Math.round(taxas.reduce((s, x) => s + x, 0) / taxas.length) };
    }
    return out;
  }

  // Onde saiu mais barato por unidade (online soma o frete dividido pelos itens do pedido).
  function lugarMaisBarato(historico, id, hoje) {
    hoje = hoje || hojeISO();
    const ultimo = {};
    for (const c of (historico && historico.compras) || []) {
      const idade = diasEntre(c.dt, hoje);
      if (idade < 0 || idade > 180) continue;
      const itens = c.itens || [];
      for (const it of itens) {
        if (it.id !== id || !(it.preco > 0) || !(it.q > 0)) continue;
        const lugar = it.onde === 'online' ? 'online' : 'mercado';
        const frete = lugar === 'online' && c.frete ? c.frete / itens.length : 0;
        if (!ultimo[lugar] || c.dt >= ultimo[lugar].dt) ultimo[lugar] = { dt: c.dt, porUn: (it.preco + frete) / it.q };
      }
    }
    if (!ultimo.mercado || !ultimo.online) return null;
    return ultimo.online.porUn < ultimo.mercado.porUn ? 'online' : 'mercado';
  }

  // ---------- gastos (aba Preços) ----------
  const centavos = (v) => Math.round(v * 100) / 100;
  const somar = (o, k, v) => { if (v) o[k] = centavos((o[k] || 0) + v); };
  function catDe(it, cat) { return (it.id && cat[it.id] && cat[it.id].cat) || it.cat || 'outros'; }
  function mapaCat(catalogo) { const c = {}; (catalogo || []).forEach((i) => { c[i.id] = i; }); return c; }

  // Por mês: total pago e quanto foi em cada categoria. O que o cupom não detalhou vira "sem detalhe".
  function gastosPorMes(historico, catalogo) {
    const cat = mapaCat(catalogo);
    const meses = {};
    for (const c of (historico && historico.compras) || []) {
      const mes = String(c.dt || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mes)) continue;
      const m = meses[mes] || (meses[mes] = { mes, total: 0, porCat: {} });
      const total = +c.total || 0;
      m.total = centavos(m.total + total);
      let usado = 0;
      for (const it of c.itens || []) {
        const v = +it.preco > 0 ? +it.preco : 0;
        somar(m.porCat, catDe(it, cat), v);
        usado += v;
      }
      const frete = Math.min(+c.frete || 0, Math.max(0, total - usado));
      somar(m.porCat, 'frete', frete);
      const resto = centavos(total - usado - frete);
      if (resto > 0) somar(m.porCat, 'sem detalhe', resto);
    }
    return Object.values(meses).sort((a, b) => (a.mes < b.mes ? -1 : 1));
  }

  // "Onde mais gastei" no mês: categorias e itens, do maior para o menor.
  function gastosDoMes(historico, catalogo, mes) {
    const m = gastosPorMes(historico, catalogo).find((x) => x.mes === mes);
    if (!m) return { total: 0, cats: [], itens: [] };
    const itens = {};
    for (const c of (historico && historico.compras) || []) {
      if (String(c.dt || '').slice(0, 7) !== mes) continue;
      for (const it of c.itens || []) {
        if (!(+it.preco > 0)) continue;
        const k = it.id || 'n:' + normalizar(it.n);
        const cm = mapaCat(catalogo);
        const o = itens[k] || (itens[k] = { id: it.id || null, n: (it.id && cm[it.id] && cm[it.id].n) || it.n, v: 0, cat: catDe(it, cm) });
        o.v = centavos(o.v + +it.preco);
      }
    }
    const desc = (a, b) => b.v - a.v;
    return { total: m.total, cats: Object.entries(m.porCat).map(([cat, v]) => ({ cat, v })).sort(desc), itens: Object.values(itens).sort(desc) };
  }

  // Preço por unidade da base (por g, ml ou un) em cada compra do item, por data.
  function precoNoTempo(historico, id) {
    const out = [];
    for (const c of (historico && historico.compras) || []) {
      for (const it of c.itens || []) {
        if (it.id === id && +it.preco > 0 && +it.q > 0) out.push({ dt: c.dt, porUn: Math.round((+it.preco / +it.q) * 1e6) / 1e6 });
      }
    }
    return out.sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
  }

  // Quanto vai em cada marmita, já pronto. Cru → cozido: arroz e feijão incham, carne perde água.
  const RENDE = {
    arroz: [2.5, 'Arroz cozido', 'colher'], feijao: [2.5, 'Feijão cozido (com caldo)', 'concha'], macarrao: [2.3, 'Macarrão cozido'],
    'carne-moida': [0.7, 'Carne moída (pronta)'], acem: [0.65, 'Acém (pronto)'], 'costela-carneiro': [0.6, 'Costela (pronta, com osso)'],
    frango: [0.75, 'Filé de frango (pronto)'], coxinha: [0.7, 'Coxinha da asa (pronta)'], suino: [0.75, 'Bisteca (pronta)'],
    figado: [0.75, 'Fígado (pronto)'], camarao: [0.8, 'Camarão (pronto)'],
    batata: [0.95, 'Batata (cozida)'], abobora: [0.9, 'Abóbora (cozida)'], cenoura: [0.9, 'Cenoura (cozida)'], repolho: [0.5, 'Repolho (refogado)', null, 1200], bacon: [0.4, 'Bacon (frito)'], ervilha: [0.65, 'Ervilha (escorrida)'],
  };
  const MEDIDA = { colher: [45, 'colher de servir', 'colheres de servir'], concha: [120, 'concha', 'conchas'] };
  function porMarmita(receita) {
    const partes = [], molho = [];
    for (const g of (receita && receita.ing) || []) {
      const r = RENDE[g.id];
      if (g.id === 'ovos' || g.id === 'ovo') { partes.push({ n: 'Ovo', un: g.q }); continue; }
      const cru = g.base === 'g' || g.base === 'ml' ? g.q : g.base === 'un' && r && r[3] ? g.q * r[3] : null; // r[3]: gramas por unidade
      if (!r || cru == null) { molho.push(g.n); continue; }
      const p = { n: r[1], g: Math.round((cru * r[0]) / 5) * 5 };
      if (r[2]) {
        const [peso, um, varios] = MEDIDA[r[2]];
        const x = Math.max(0.5, Math.round((p.g / peso) * 2) / 2);
        p.medida = '≈ ' + String(x).replace('.', ',') + ' ' + (x <= 1 ? um : varios);
      }
      partes.push(p);
    }
    return { partes, molho };
  }

  const L = { porMarmita, gastosPorMes, gastosDoMes, precoNoTempo, normalizar, paraBase, acharItem, lerFala, precisa, montarLista, cozinhei, entrarCompra,
    validarPlano, geladeiraOuCongelador, planoLocal, consumo, lugarMaisBarato, hojeISO };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else raiz.FeiraLogica = L;
})(typeof window !== 'undefined' ? window : globalThis);
