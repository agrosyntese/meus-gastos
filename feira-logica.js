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

  function lerFala(texto, catalogo) {
    const out = { itens: [], desconhecidos: [], semUnidade: [] };
    const protegido = String(texto || '').replace(/(\d)[,.](\d)/g, '$1#$2');
    const trechos = protegido.split(/[,;.\n]|\s+e\s+/i).map((t) => t.trim()).filter(Boolean);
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
    const porId = {};
    (receitas || []).forEach((r) => { porId[r.id] = r; });
    const out = {};
    ((plano && plano.semanas) || []).forEach((sem, w) => {
      if (s0 != null && w !== s0) return;
      (sem.dias || []).forEach((d) => [d.almoco, d.janta].forEach((rid) => {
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
    const linhas = [];
    const usados = new Set();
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
      const tem = (emCasa[item.id] && +emCasa[item.id].q) || 0;
      const falta = Math.max(0, p.q - tem);
      if (falta <= 0) continue;
      const emb = item.emb ? Math.ceil(falta / item.emb) : 0;
      linhas.push({ id: item.id, n: item.n, q: item.emb ? emb * item.emb : Math.round(falta), base: item.base, emb, onde: lugar(item), cat: item.cat });
    }
    // itens de nível (temperos, óleo…): nunca pela quantidade da receita, só 1 embalagem quando falta
    for (const item of catalogo || []) {
      if (item.modo !== 'nivel' || item.ciclo !== ciclo) continue;
      const c = emCasa[item.id];
      const comprar = c ? c.nivel === 'pouco' || c.nivel === 'acabou' : usados.has(item.id);
      if (comprar) linhas.push({ id: item.id, n: item.n, q: item.emb || 0, base: item.base, emb: 1, onde: lugar(item), cat: item.cat });
    }
    ordenar(linhas);
    return { feira: linhas.filter((l) => l.onde !== 'online'), online: linhas.filter((l) => l.onde === 'online') };
  }

  // Tira da casa o que as receitas da semana usaram (sem ficar negativo; nível não muda).
  function cozinhei(casa, plano, receitas, semana, catalogo) {
    const nova = clonar(casa) || { itens: {} };
    nova.itens = nova.itens || {};
    const cat = {};
    (catalogo || []).forEach((i) => { cat[i.id] = i; });
    for (const p of Object.values(precisa(plano, receitas, { semana }))) {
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
      const atual = nova.itens[item.id];
      nova.itens[item.id] = { q: ((atual && +atual.q) || 0) + (+it.q || 0) };
    }
    return nova;
  }

  const L = { normalizar, paraBase, acharItem, lerFala, precisa, montarLista, cozinhei, entrarCompra };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else raiz.FeiraLogica = L;
})(typeof window !== 'undefined' ? window : globalThis);
