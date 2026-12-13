// Feira — conversa com a IA gratuita (OpenRouter). Só dados de comida saem daqui.
(function (raiz) {
  'use strict';
  const URL_IA = 'https://openrouter.ai/api/v1/chat/completions';

  const SISTEMA = 'Você é um planejador de marmitas para uma pessoa no Brasil. Responda SEMPRE e SOMENTE com um objeto JSON válido, sem texto fora dele. Use português do Brasil, receitas caseiras simples com ingredientes de feira e supermercado brasileiros.';

  const REGRAS = [
    'Monte 4 semanas. Cada semana tem 7 dias, com almoço e janta (14 marmitas por semana, para 1 pessoa).',
    'Cada semana usa 3 ou 4 preparos, cozinhados todos num dia só e divididos em porções.',
    'Os dias 4 a 7 de cada semana vão para o congelador: esses pratos precisam congelar bem.',
    'Um preparo aparece no máximo 4 vezes na semana; nunca no almoço e na janta do mesmo dia; nunca em duas refeições seguidas (a janta de um dia e o almoço do dia seguinte também contam como seguidas).',
    'Nenhum preparo de uma semana pode aparecer na semana seguinte.',
    'Ingredientes por porção (1 pessoa), com quantidade numérica e base "g", "ml" ou "un". Quando o ingrediente estiver no catálogo, use o "id" dele e a mesma base.',
    'Temperos, sal e óleo: quantidades pequenas e realistas por porção.',
    'Para cada semana, escreva um roteiro do dia de cozinhar em passos curtos e na ordem certa (o que vai primeiro ao fogo, o que fazer enquanto assa, como dividir nos potes).',
    'Respeite o objetivo e tente caber na meta de gasto do mês com mercado (em reais). A meta também paga a lista de sempre ("sempre": higiene, limpeza e o que a pessoa compra todo mês, com "mes" = embalagens por mês e o preço em "precos" quando houver): deixe espaço para ela e use nas receitas o que já tem em casa.',
    'Pode reaproveitar receitas já salvas citando o "id" delas no plano, sem repeti-las em "receitas".',
  ].join('\n- ');

  const FORMATO = '{"receitas":[{"id":"r1","nome":"...","congela":true,"ing":[{"id":"arroz","n":"Arroz","q":80,"base":"g"}],"preparo":["passo 1","passo 2"]}],' +
    '"plano":{"semanas":[{"dias":[{"almoco":"r1","janta":"r2"}],"roteiro":["passo 1"]}]}}';

  function contexto({ objetivo, casa, catalogo, receitas, precos, metaMercado }) {
    return {
      objetivo: String(objetivo || ''),
      casa: (casa && casa.itens) || {},
      catalogo: (catalogo || []).map((i) => ({ id: i.id, n: i.n, base: i.base, modo: i.modo, ciclo: i.ciclo, cat: i.cat })),
      receitas: (receitas || []).filter((r) => r && r.ing && r.ing.length).map((r) => ({ id: r.id, nome: r.nome, congela: r.congela !== false })),
      precos: precos || {},
      metaMercado: +metaMercado || 0,
      sempre: (catalogo || []).filter((i) => +i.mes > 0).map((i) => ({ id: i.id, n: i.n, mes: +i.mes, cat: i.cat })),
    };
  }

  function extrairJSON(txt) {
    if (typeof txt !== 'string') return null;
    const s = txt.replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (_) { return null; }
  }

  function erro(code, message) { const e = new Error(message); e.code = code; return e; }
  const novoId = (() => { let n = 0; return () => 'r' + Date.now().toString(36) + (n++).toString(36); })();

  const lista_ = (x) => [].concat(x == null ? [] : x).filter((v) => v != null);
  function limparReceita(r) {
    return {
      id: novoId(), nome: String(r.nome || 'Receita'), congela: r.congela !== false,
      ing: lista_(r.ing).filter((g) => g && typeof g === 'object' && (g.id || g.n)).map((g) => {
        const o = { n: String(g.n || g.id), q: +g.q || 0, base: ['g', 'ml', 'un'].includes(g.base) ? g.base : 'g' };
        if (g.id) o.id = String(g.id);
        return o;
      }),
      preparo: lista_(r.preparo).map(String),
    };
  }

  // modelos gratuitos que enxergam foto (o primeiro que responder vale)
  const MODELOS_VISAO = ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-26b-a4b-it:free', 'meta/muse-ember-1.1:free'];

  function criar({ chave, modelos, modelosVisao, fetch: buscar, logica, prazoMs = 90000 }) {
    buscar = buscar || (typeof fetch !== 'undefined' ? fetch.bind(raiz) : null);
    const lista = (modelos || []).filter(Boolean);

    async function chamar(messages, preferido, propria) {
      if (!chave) throw erro('sem_chave', 'Para a IA montar o cardápio, cole a chave do OpenRouter em Ajustes → Feira (IA).');
      const base = propria || lista;
      const ordem = preferido ? [preferido, ...base.filter((m) => m !== preferido)] : base;
      let limite = false;
      for (const model of ordem) {
        const corta = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let relogio;
        try {
          // modelo gratuito pode ficar na fila para sempre: depois do prazo, tenta o próximo
          const prazo = new Promise((_, falha) => { relogio = setTimeout(() => { if (corta) corta.abort(); falha(new Error('prazo')); }, prazoMs); });
          const r = await Promise.race([buscar(URL_IA, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json', 'X-Title': 'Meus gastos' },
            body: JSON.stringify({ model, messages, temperature: 0.4 }),
            signal: corta ? corta.signal : undefined,
          }), prazo]);
          if (r.status === 429) { limite = true; continue; }
          if (!r.ok) continue;
          const j = await Promise.race([r.json(), prazo]);
          const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          const obj = extrairJSON(txt);
          if (obj) return { obj, txt, model };
        } catch (_) { /* tenta o próximo modelo */ } finally { clearTimeout(relogio); }
      }
      if (limite) throw erro('limite', 'A IA gratuita chegou no limite de pedidos agora. Tente de novo mais tarde.');
      throw erro('fora', 'A IA gratuita não respondeu agora. Tente de novo daqui a pouco.');
    }

    // Pede, confere com a regra e, se precisar, pede de novo uma vez com os erros.
    async function pedirConferido(messages, montar0, conferir) {
      const montar = (obj) => { try { return montar0(obj); } catch (_) { return null; } };
      const r1 = await chamar(messages);
      let res = montar(r1.obj);
      let v = res ? conferir(res) : { ok: false, erros: ['A resposta veio sem o formato pedido.'] };
      if (v.ok) return res;
      const r2 = await chamar([...messages, { role: 'assistant', content: r1.txt },
        { role: 'user', content: 'Há problemas na resposta:\n- ' + v.erros.join('\n- ') + '\nCorrija e devolva o JSON completo no mesmo formato.' }], r1.model);
      res = montar(r2.obj);
      v = res ? conferir(res) : { ok: false, erros: [] };
      if (v.ok) return res;
      throw erro('invalido', 'A IA devolveu um cardápio fora da regra duas vezes. Tente de novo ou use "Montar com receitas salvas".');
    }

    async function planejarMes(ctx) {
      const messages = [
        { role: 'system', content: SISTEMA },
        { role: 'user', content: 'Regras:\n- ' + REGRAS + '\n\nFormato da resposta (exemplo):\n' + FORMATO + '\n\nDados:\n' + JSON.stringify(ctx) },
      ];
      const salvas = (ctx.receitas || []).map((r) => ({ id: r.id, nome: r.nome, congela: r.congela !== false }));
      const montar = (obj) => {
        if (!obj || !Array.isArray(obj.receitas) || !obj.plano || !Array.isArray(obj.plano.semanas)) return null;
        const mapa = {};
        const receitas = obj.receitas.filter((r) => r && typeof r === 'object').map((r) => { const nova = limparReceita(r); mapa[r.id] = nova.id; return nova; });
        const ref = (id) => mapa[id] || id;
        const semanas = obj.plano.semanas.filter((s) => s && typeof s === 'object').map((s) => ({
          dias: lista_(s.dias).filter((d) => typeof d === 'object').map((d) => ({ almoco: ref(d.almoco), janta: ref(d.janta) })),
          roteiro: lista_(s.roteiro).map(String),
          cozinhado: false,
        }));
        return { receitas, plano: { semanas } };
      };
      return pedirConferido(messages, montar, (res) => logica.validarPlano(res.plano, [...salvas, ...res.receitas]));
    }

    async function trocarPrato(ctx, plano, receitas, { semana, dia, refeicao }) {
      const nome = {};
      (receitas || []).forEach((r) => { nome[r.id] = r.nome; });
      const atual = plano.semanas[semana].dias[dia][refeicao];
      const proibidos = new Set();
      [semana - 1, semana, semana + 1].forEach((w) => ((plano.semanas[w] && plano.semanas[w].dias) || []).forEach((d) => { proibidos.add(nome[d.almoco]); proibidos.add(nome[d.janta]); }));
      const messages = [
        { role: 'system', content: SISTEMA },
        { role: 'user', content: 'Troque o prato "' + nome[atual] + '" (' + (refeicao === 'almoco' ? 'almoço' : 'janta') + ' do dia ' + (dia + 1) + ', semana ' + (semana + 1) + ') por outro preparo. ' +
          'Não use nenhum destes: ' + [...proibidos].filter(Boolean).join(', ') + '. ' + (dia >= 3 ? 'Precisa congelar bem. ' : '') +
          'Ingredientes por porção para 1 pessoa, base "g", "ml" ou "un", usando os ids do catálogo quando houver.\n' +
          'Formato: {"receita":{"nome":"...","congela":true,"ing":[{"id":"arroz","n":"Arroz","q":80,"base":"g"}],"preparo":["..."]}}\n\nDados:\n' + JSON.stringify(ctx) },
      ];
      const montar = (obj) => (obj && obj.receita ? { receita: limparReceita(obj.receita) } : null);
      const jaTinha = new Set(logica.validarPlano(plano, receitas).erros);
      const conferir = (res) => {
        const p = JSON.parse(JSON.stringify(plano));
        p.semanas[semana].dias[dia][refeicao] = res.receita.id;
        const novos = logica.validarPlano(p, [...receitas, res.receita]).erros.filter((e) => !jaTinha.has(e));
        return { ok: novos.length === 0, erros: novos };
      };
      return pedirConferido(messages, montar, conferir);
    }

    async function lerSobra(texto, catalogo) {
      const r = await chamar([
        { role: 'system', content: SISTEMA },
        { role: 'user', content: 'A pessoa falou, do jeito que veio (pode estar sem pontuação), o que tem na despensa e na geladeira. ' +
          'Entenda o contexto ("acabou", "tá no fim", "comprei mais dois", "tinha acabado mas comprei") e diga quanto tem em casa agora de cada item. ' +
          'Devolva {"itens":[{"id":"id do catálogo se houver","n":"nome","q":número na base do item,"base":"g|ml|un","nivel":"muito|pouco|acabou"}]}. ' +
          'Para itens com modo "nivel" use só "nivel". Para os outros use "q" já convertido para a base do item: "emb" é o tamanho do pacote (ex.: 2 pacotes de arroz com emb 2000 = 4000 g); sem quantidade dita, deixe "q" de fora. ' +
          'Item que não está no catálogo vai sem "id", com o nome limpo. Não invente itens que a pessoa não falou.\n\nCatálogo:\n' +
          JSON.stringify((catalogo || []).map((i) => (Object.assign({ id: i.id, n: i.n, base: i.base, modo: i.modo }, i.emb ? { emb: i.emb } : {})))) + '\n\nO que a pessoa falou:\n"""' + String(texto) + '"""' },
      ]);
      // só o que dá para usar: nível fora de muito/pouco/acabou é descartado (a linha pede para conferir)
      return (Array.isArray(r.obj.itens) ? r.obj.itens : []).filter((x) => x && typeof x === 'object' && (x.id || x.n)).map((x) => {
        const o = {};
        if (x.id) o.id = String(x.id);
        if (x.n) o.n = String(x.n);
        if (x.q != null && isFinite(+x.q)) o.q = +x.q;
        if (['g', 'ml', 'un'].includes(x.base)) o.base = x.base;
        if (['muito', 'pouco', 'acabou'].includes(x.nivel)) o.nivel = x.nivel;
        return o;
      });
    }

    // Foto do cupom fiscal: loja, data, total e cada linha com preço, ligada ao catálogo quando der.
    async function lerCupom(imagem, catalogo) {
      const cat = new Set((catalogo || []).map((i) => i.id));
      const r = await chamar([
        { role: 'system', content: SISTEMA },
        { role: 'user', content: [
          { type: 'text', text: 'Esta é a foto de um cupom fiscal de supermercado no Brasil. Leia cada produto comprado. ' +
            'Devolva {"loja":"nome","dt":"AAAA-MM-DD","total":número pago,"itens":[{"id":"id do catálogo se for o mesmo produto","n":"nome como está no cupom","q":quantidade na base do item,"base":"g|ml|un","preco":valor total da linha em reais}]}. ' +
            'Use o "emb" do catálogo para converter (ex.: arroz 5 kg = 5000 g; 2 latas = 2 un). Desconto vai abatido no preço da linha. ' +
            'Ignore CPF, forma de pagamento, troco e impostos. Não invente linhas que não estão na foto.\n\nCatálogo:\n' +
            JSON.stringify((catalogo || []).map((i) => (Object.assign({ id: i.id, n: i.n, base: i.base }, i.emb ? { emb: i.emb } : {})))) },
          { type: 'image_url', image_url: { url: imagem } },
        ] },
      ], null, modelosVisao && modelosVisao.length ? modelosVisao : MODELOS_VISAO);
      const num = (v) => { const n = typeof v === 'number' ? v : +String(v == null ? '' : v).replace(/\./g, (m, i, t) => (/,\d{1,2}$/.test(t) ? '' : m)).replace(',', '.'); return isFinite(n) ? n : NaN; };
      const o = r.obj || {};
      const out = {};
      if (o.loja) out.loja = String(o.loja).slice(0, 60);
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(o.dt))) out.dt = String(o.dt);
      if (num(o.total) > 0) out.total = Math.round(num(o.total) * 100) / 100;
      out.itens = (Array.isArray(o.itens) ? o.itens : []).filter((x) => x && typeof x === 'object' && x.n && num(x.preco) > 0).map((x) => {
        const it = {};
        if (x.id && cat.has(String(x.id))) it.id = String(x.id);
        it.n = String(x.n).slice(0, 80);
        if (num(x.q) > 0) it.q = num(x.q);
        if (['g', 'ml', 'un'].includes(x.base)) it.base = x.base;
        it.preco = Math.round(num(x.preco) * 100) / 100;
        return it;
      });
      return out;
    }

    return { planejarMes, trocarPrato, lerSobra, lerCupom };
  }

  const IA = { contexto, criar, extrairJSON };
  if (typeof module !== 'undefined' && module.exports) module.exports = IA;
  else raiz.FeiraIA = IA;
})(typeof window !== 'undefined' ? window : globalThis);
