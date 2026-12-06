// Portal do cliente · as 4 faixas da abertura de /imoveis (Casas, Apartamentos, Comerciais, Terrenos).
//
// Só escolhe e ordena o que já está no ar: não lê o banco, não altera nem apaga nada. O resultado
// fica em memória enquanto a lista de imóveis for a mesma (a lista é recalculada a cada 2 minutos
// em ./fonte.js), então a página não fica mais lenta.
//
// A nota de cada imóvel é simples e sempre a mesma para os mesmos dados (veja `pontuar`):
//   fotos           até 25   10 ou mais fotos 25 · 5 a 9 → 18 · 3 e 4 → 8 · 2 → 4 · 1 → 0
//   ficha completa  até 20   área 8 · quartos 6 · bairro 3 · descrição 3
//   custo-benefício até 45   preço por m² abaixo da mediana do mesmo tipo e da mesma cidade
//   preço baixo     até 10   preço total abaixo da mediana do tipo
//                            (terrenos e comerciais: custo-benefício até 30 e preço baixo até 25, para
//                            os galpões e glebas de milhões não passarem na frente dos acessíveis)
//   penalidade      −25      preço total acima de 3× a mediana do tipo
//   diferenciais    até 10   suíte, vagas, condomínio com lazer, 3+ quartos
// Fora da faixa: sem preço, preço absurdo (mesma ideia do PR #44) e imóvel com valor reservado aos
// membros da Signature (esses têm página própria). A ordem final evita repetir o mesmo condomínio ou
// bairro em seguida e limita cada bairro a 12 imóveis por faixa (completa se faltar).

const MAX_POR_FAIXA = 48;
const MAX_POR_BAIRRO = 12;

/** A ordem e o texto das faixas. `slug` é o do filtro "tipo" da vitrine (GRUPOS em ./paginas.js). */
const FAIXAS = [
  { slug: 'casa', nome: 'Casas', um: 'casa', titulo: 'Casas bonitas pelo preço certo',
    chamada: 'As casas com mais fotos, ficha completa e o melhor valor por metro quadrado.' },
  { slug: 'apartamento', nome: 'Apartamentos', um: 'apartamento', titulo: 'Apartamentos que cabem no seu bolso',
    chamada: 'Apartamentos bem fotografados e com preço abaixo do que o bairro costuma pedir.' },
  { slug: 'comercial', nome: 'Comerciais', um: 'imóvel comercial', titulo: 'Salas, lojas e galpões para o seu negócio',
    chamada: 'Espaços comerciais com ficha completa e bom preço por metro quadrado.' },
  { slug: 'terreno', nome: 'Terrenos', um: 'terreno', titulo: 'Terrenos para construir do seu jeito',
    chamada: 'Lotes e áreas com fotos, metragem informada e preço por metro quadrado abaixo da média.' },
];

// [mín, máx, R$/m² mín, R$/m² máx]: os mesmos limites de venda do PR #44 (src/routes/mercado.js).
const LIMITES = {
  apartamento: [50000, 50e6, 500, 40000],
  casa: [50000, 50e6, 400, 40000],
  terreno: [30000, 120e6, 10, 25000],
  comercial: [30000, 200e6, 200, 80000],
};
const SENTINELA = new Set([99999999, 111111111, 123456789, 222222222, 333333333, 444444444, 555555555, 666666666, 777777777, 888888888, 999999999]);

const areaDe = (im, slug) => (slug === 'terreno' ? (im.area_total || im.area_util) : (im.area_util || im.area_total)) || 0;

/** Preço que não dá para mostrar numa vitrine: sentinela, zeros a mais ou R$/m² impossível. */
function precoAbsurdo(im, slug) {
  const v = Number(im.valor) || 0;
  if (!v || v >= 1e9 || SENTINELA.has(v)) return true;
  const lim = LIMITES[slug];
  if (!lim) return false;
  if (v < lim[0] || v > lim[1]) return true;
  const a = areaDe(im, slug);
  if (a > 20) { const m2 = v / a; if (m2 < lim[2] || m2 > lim[3]) return true; }
  return false;
}

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const mediana = (v) => {
  if (!v.length) return 0;
  const o = [...v].sort((a, b) => a - b); const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};
const limita = (x, a, b) => Math.min(b, Math.max(a, x));

/** A nota de um imóvel (até uns 110 pontos). `ref` traz as medianas de preço e de R$/m². */
function pontuar(im, slug, ref) {
  const n = (im.fotos || []).length;
  const fotos = n >= 10 ? 25 : n >= 5 ? 18 : n >= 3 ? 8 : n >= 2 ? 4 : 0;
  const area = areaDe(im, slug);
  const sempreQuartos = slug === 'casa' || slug === 'apartamento';
  const ficha = (area ? 8 : 0) + (sempreQuartos ? (im.quartos ? 6 : 0) : (area ? 6 : 0)) + (im.bairro ? 3 : 0) + (String(im.descricao || '').trim().length >= 120 ? 3 : 0);

  const grande = slug === 'terreno' || slug === 'comercial'; // aqui o preço total pesa mais: a vitrine é de oportunidade
  const pesoCusto = grande ? 30 : 45, pesoBarato = grande ? 25 : 10;
  let custo = pesoCusto * 0.27; // sem metragem não dá para comparar: fica no meio
  if (area > 20) {
    const razao = (im.valor / area) / (ref.m2 || (im.valor / area));
    custo = razao < 0.35 ? pesoCusto * 0.22 : pesoCusto * limita((1.25 - razao) / 0.85, 0, 1); // barato demais é suspeito, não é oferta
  }
  const barato = pesoBarato * limita((grande ? 2 - im.valor / (ref.valor || im.valor) : 1.5 - im.valor / (ref.valor || im.valor)) / (grande ? 1.5 : 1.2), 0, 1);
  let extras = 0;
  if (sempreQuartos) extras = (im.suites ? 3 : 0) + ((im.vagas || 0) >= 2 ? 3 : 0) + (im.lazer ? 2 : 0) + ((im.quartos || 0) >= 3 ? 2 : 0);
  const caro = ref.valor && im.valor > 3 * ref.valor ? 25 : 0; // mais de 3× o preço mediano do tipo: não é a vitrine de quem procura preço
  return Math.round((fotos + ficha + custo + barato + extras - caro) * 100) / 100;
}

/** Escolhe até `max` por nota (no máximo `porChave` do mesmo bairro) e espalha: nunca dois iguais em seguida se houver como. */
function escolher(ordenados, max, chave) {
  const dentro = [], contagem = new Map(), sobra = [];
  for (const x of ordenados) {
    const k = chave(x);
    if (dentro.length < max && (contagem.get(k) || 0) < MAX_POR_BAIRRO) { dentro.push(x); contagem.set(k, (contagem.get(k) || 0) + 1); } else sobra.push(x);
  }
  for (const x of sobra) { if (dentro.length >= max) break; dentro.push(x); }
  const saida = [];
  const pool = [...dentro];
  while (pool.length) {
    const ultimo = saida.length ? chave(saida[saida.length - 1]) : null;
    let i = pool.findIndex((x) => chave(x) !== ultimo);
    if (i < 0 || i > 5) i = 0; // não empurra um imóvel muito bom para o fim só por causa do bairro
    saida.push(pool.splice(i, 1)[0]);
  }
  return saida;
}

/**
 * As faixas da abertura.
 *   lista:  [{ imovel, pagina }] o que está no ar
 *   grupos: GRUPOS de ./paginas.js (tipo → faixa)
 *   reservado: (imovel) => bool, valor reservado aos membros da Signature
 * Devolve [{ ...faixa, total, itens }]: `total` é o que a lista filtrada daquele tipo mostra ("Ver todos").
 */
function calcular(lista, grupos, reservado = () => false) {
  const noVenda = (x) => ['venda', 'venda_locacao'].includes(String(x.imovel.finalidade || 'venda'));
  return FAIXAS.map((f) => {
    const g = grupos.find((x) => x.slug === f.slug);
    const doTipo = g ? lista.filter((x) => noVenda(x) && g.tipos.includes(x.imovel.tipo)) : [];
    const aptos = doTipo.filter((x) => !precoAbsurdo(x.imovel, f.slug) && !reservado(x.imovel));
    const medianaDoGrupo = (itens) => ({
      valor: mediana(itens.map((x) => x.imovel.valor)),
      m2: mediana(itens.filter((x) => areaDe(x.imovel, f.slug) > 20).map((x) => x.imovel.valor / areaDe(x.imovel, f.slug))),
    });
    const geral = medianaDoGrupo(aptos);
    const porCidade = new Map();
    for (const x of aptos) { const c = semAcento(x.imovel.cidade); if (!porCidade.has(c)) porCidade.set(c, []); porCidade.get(c).push(x); }
    const refs = new Map([...porCidade].map(([c, itens]) => [c, itens.length >= 5 ? medianaDoGrupo(itens) : geral]));
    const notas = aptos.map((x) => ({ x, nota: pontuar(x.imovel, f.slug, refs.get(semAcento(x.imovel.cidade)) || geral) }));
    notas.sort((a, b) => b.nota - a.nota || b.x.imovel.id - a.x.imovel.id);
    const notaDe = new Map(notas.map((n) => [n.x, n.nota]));
    const itens = escolher(notas.map((n) => n.x), MAX_POR_FAIXA, (x) => semAcento(x.imovel.condominio || x.imovel.bairro || x.imovel.cidade));
    return { ...f, total: doTipo.length, elegiveis: aptos.length, itens, nota: (x) => notaDe.get(x) };
  });
}

// Guarda por lista: `fonte.noAr()` devolve a mesma lista por 2 minutos e uma nova depois disso.
const guardado = new WeakMap();
function faixas(lista, grupos, reservado) {
  let g = guardado.get(lista);
  if (!g) { g = calcular(lista, grupos, reservado); guardado.set(lista, g); }
  return g;
}

module.exports = { FAIXAS, MAX_POR_FAIXA, faixas, calcular, pontuar, precoAbsurdo };
