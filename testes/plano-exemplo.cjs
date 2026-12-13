// Plano inventado para os testes: 8 receitas, 4 semanas, segue a regra do cardápio.
// Semanas 1 e 3 usam r1–r4; semanas 2 e 4 usam r5–r8. Ordem das 14 refeições: A B C D A B C D A B C D A B.
const I = (id, q, base) => ({ id, n: id, q, base });
const RECEITAS = [
  { id: 'r1', nome: 'Frango com arroz', congela: true, ing: [I('arroz', 100, 'g'), I('frango', 150, 'g'), I('sal', 2, 'g'), I('oleo', 10, 'ml')], preparo: ['Cozinhe o arroz.', 'Grelhe o frango.'] },
  { id: 'r2', nome: 'Feijão com ovo', congela: true, ing: [I('feijao', 80, 'g'), I('ovo', 2, 'un'), I('cominho', 1, 'g')], preparo: ['Cozinhe o feijão.'] },
  { id: 'r3', nome: 'Omelete com tomate', congela: false, ing: [I('ovo', 3, 'un'), I('tomate', 100, 'g'), I('sal', 1, 'g')], preparo: ['Bata os ovos.'] },
  { id: 'r4', nome: 'Frango na páprica', congela: true, ing: [I('frango', 150, 'g'), I('paprica', 2, 'g')], preparo: ['Tempere e asse.'] },
  { id: 'r5', nome: 'Arroz com frango desfiado', congela: true, ing: [I('arroz', 100, 'g'), I('frango', 100, 'g')], preparo: ['Desfie o frango.'] },
  { id: 'r6', nome: 'Feijão temperado', congela: true, ing: [I('feijao', 80, 'g'), { n: 'Cúrcuma', q: 1, base: 'g' }], preparo: ['Refogue.'] },
  { id: 'r7', nome: 'Ovos mexidos', congela: false, ing: [I('ovo', 2, 'un')], preparo: ['Mexa.'] },
  { id: 'r8', nome: 'Frango ao forno', congela: true, ing: [I('frango', 150, 'g'), I('sal', 1, 'g')], preparo: ['Asse.'] },
];
function semana(ids) {
  const seq = [];
  for (let i = 0; i < 14; i++) seq.push(ids[i % 4]);
  const dias = [];
  for (let d = 0; d < 7; d++) dias.push({ almoco: seq[2 * d], janta: seq[2 * d + 1] });
  return { dias, roteiro: ['Cozinhe tudo.'], cozinhado: false };
}
const A = ['r1', 'r2', 'r3', 'r4'], B = ['r5', 'r6', 'r7', 'r8'];
const PLANO = { mes: '2026-12', objetivo: 'teste', semanas: [semana(A), semana(B), semana(A), semana(B)] };
module.exports = { RECEITAS, PLANO, semana };
