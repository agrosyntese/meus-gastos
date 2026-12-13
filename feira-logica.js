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

  const L = { normalizar, paraBase, acharItem, lerFala };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else raiz.FeiraLogica = L;
})(typeof window !== 'undefined' ? window : globalThis);
