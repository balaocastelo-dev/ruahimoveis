// Portal do cliente · as 4 faixas da abertura de /imoveis (Casas, Apartamentos, Comerciais, Terrenos).
// Vale para a venda e para a locação (negócio separado: preço, mediana e limites próprios).
//
// Só escolhe e ordena o que já está no ar: não lê o banco, não altera nem apaga nada. O resultado
// fica em memória enquanto a lista de imóveis for a mesma (a lista é recalculada a cada 2 minutos
// em ./fonte.js), então a página não fica mais lenta. Venda e locação têm cache à parte.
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
// Fora da faixa: sem preço, preço absurdo (mesma ideia do PR #44; limites próprios para o aluguel)
// e, na venda, imóvel com valor reservado aos membros da Signature. A ordem final evita repetir o
// mesmo condomínio ou bairro em seguida e limita cada bairro a 12 imóveis por faixa (completa se faltar).

const MAX_POR_FAIXA = 48;
const MAX_POR_BAIRRO = 12;

/** A ordem e o texto das faixas. `slug` é o do filtro "tipo" da vitrine (GRUPOS em ./paginas.js). */
const FAIXAS = [
  { slug: 'casa', nome: 'Casas', um: 'casa', titulo: 'Casas bonitas pelo preço certo',
    chamada: 'As casas com mais fotos, ficha completa e o melhor valor por metro quadrado.',
    locacao: { titulo: 'Casas para alugar pelo preço certo',
      chamada: 'As casas com mais fotos, ficha completa e o melhor aluguel por metro quadrado.' } },
  { slug: 'apartamento', nome: 'Apartamentos', um: 'apartamento', titulo: 'Apartamentos que cabem no seu bolso',
    chamada: 'Apartamentos bem fotografados e com preço abaixo do que o bairro costuma pedir.',
    locacao: { titulo: 'Apartamentos para alugar que cabem no seu bolso',
      chamada: 'Apartamentos bem fotografados e com aluguel abaixo do que o bairro costuma pedir.' } },
  { slug: 'comercial', nome: 'Comerciais', um: 'imóvel comercial', titulo: 'Salas, lojas e galpões para o seu negócio',
    chamada: 'Espaços comerciais com ficha completa e bom preço por metro quadrado.',
    locacao: { titulo: 'Salas, lojas e galpões para o seu negócio',
      chamada: 'Espaços comerciais com ficha completa e bom aluguel por metro quadrado.' } },
  { slug: 'terreno', nome: 'Terrenos', um: 'terreno', titulo: 'Terrenos para construir do seu jeito',
    chamada: 'Lotes e áreas com fotos, metragem informada e preço por metro quadrado abaixo da média.',
    locacao: { titulo: 'Terrenos para alugar',
      chamada: 'Lotes e áreas com fotos, metragem informada e aluguel por metro quadrado abaixo da média.' } },
];

// [mín, máx, R$/m² mín, R$/m² máx]: os mesmos limites do PR #44 (src/routes/mercado.js), por negócio.
const LIMITES = {
  venda: {
    apartamento: [50000, 50e6, 500, 40000],
    casa: [50000, 50e6, 400, 40000],
    terreno: [30000, 120e6, 10, 25000],
    comercial: [30000, 200e6, 200, 80000],
  },
  locacao: {
    apartamento: [400, 80000, 5, 300],
    casa: [400, 250000, 4, 400],
    terreno: [400, 400000, 0.2, 200],
    comercial: [400, 1.5e6, 2, 1500],
  },
};
const SENTINELA = new Set([99999999, 111111111, 123456789, 222222222, 333333333, 444444444, 555555555, 666666666, 777777777, 888888888, 999999999]);

const areaDe = (im, slug) => (slug === 'terreno' ? (im.area_total || im.area_util) : (im.area_util || im.area_total)) || 0;
const precoDe = (im, negocio = 'venda') => Number(negocio === 'locacao' ? im.valor_locacao : im.valor) || 0;
const noNegocio = (x, negocio) => {
  const f = String(x.imovel.finalidade || 'venda');
  return f === negocio || f === 'venda_locacao';
};

/** Preço que não dá para mostrar numa vitrine: sentinela, zeros a mais ou R$/m² impossível. */
function precoAbsurdo(im, slug, negocio = 'venda') {
  const v = precoDe(im, negocio);
  if (!v || v >= 1e9 || SENTINELA.has(v)) return true;
  const lim = (LIMITES[negocio] || LIMITES.venda)[slug];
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

/** A nota de um imóvel (até uns 110 pontos). `ref` traz as medianas de preço e de R$/m² do mesmo negócio. */
function pontuar(im, slug, ref, negocio = 'venda') {
  const n = (im.fotos || []).length;
  const fotos = n >= 10 ? 25 : n >= 5 ? 18 : n >= 3 ? 8 : n >= 2 ? 4 : 0;
  const area = areaDe(im, slug);
  const sempreQuartos = slug === 'casa' || slug === 'apartamento';
  const ficha = (area ? 8 : 0) + (sempreQuartos ? (im.quartos ? 6 : 0) : (area ? 6 : 0)) + (im.bairro ? 3 : 0) + (String(im.descricao || '').trim().length >= 120 ? 3 : 0);
  const preco = precoDe(im, negocio);

  const grande = slug === 'terreno' || slug === 'comercial'; // aqui o preço total pesa mais: a vitrine é de oportunidade
  const pesoCusto = grande ? 30 : 45, pesoBarato = grande ? 25 : 10;
  let custo = pesoCusto * 0.27; // sem metragem não dá para comparar: fica no meio
  if (area > 20) {
    const razao = (preco / area) / (ref.m2 || (preco / area));
    custo = razao < 0.35 ? pesoCusto * 0.22 : pesoCusto * limita((1.25 - razao) / 0.85, 0, 1); // barato demais é suspeito, não é oferta
  }
  const barato = pesoBarato * limita((grande ? 2 - preco / (ref.valor || preco) : 1.5 - preco / (ref.valor || preco)) / (grande ? 1.5 : 1.2), 0, 1);
  let extras = 0;
  if (sempreQuartos) extras = (im.suites ? 3 : 0) + ((im.vagas || 0) >= 2 ? 3 : 0) + (im.lazer ? 2 : 0) + ((im.quartos || 0) >= 3 ? 2 : 0);
  const caro = ref.valor && preco > 3 * ref.valor ? 25 : 0; // mais de 3× o preço mediano do tipo: não é a vitrine de quem procura preço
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
 *   lista:    [{ imovel, pagina }] o que está no ar
 *   grupos:   GRUPOS de ./paginas.js (tipo → faixa)
 *   reservado:(imovel) => bool, valor reservado aos membros da Signature (só na venda)
 *   negocio:  'venda' (padrão) ou 'locacao'
 * Devolve [{ ...faixa, total, itens }]: `total` é o que a lista filtrada daquele tipo mostra ("Ver todos").
 */
function calcular(lista, grupos, reservado = () => false, negocio = 'venda') {
  const loc = negocio === 'locacao';
  return FAIXAS.map((f) => {
    const g = grupos.find((x) => x.slug === f.slug);
    const doTipo = g ? lista.filter((x) => noNegocio(x, negocio) && g.tipos.includes(x.imovel.tipo)) : [];
    const aptos = doTipo.filter((x) => !precoAbsurdo(x.imovel, f.slug, negocio) && !(loc ? false : reservado(x.imovel)));
    const medianaDoGrupo = (itens) => ({
      valor: mediana(itens.map((x) => precoDe(x.imovel, negocio))),
      m2: mediana(itens.filter((x) => areaDe(x.imovel, f.slug) > 20).map((x) => precoDe(x.imovel, negocio) / areaDe(x.imovel, f.slug))),
    });
    const geral = medianaDoGrupo(aptos);
    const porCidade = new Map();
    for (const x of aptos) { const c = semAcento(x.imovel.cidade); if (!porCidade.has(c)) porCidade.set(c, []); porCidade.get(c).push(x); }
    const refs = new Map([...porCidade].map(([c, itens]) => [c, itens.length >= 5 ? medianaDoGrupo(itens) : geral]));
    const notas = aptos.map((x) => ({ x, nota: pontuar(x.imovel, f.slug, refs.get(semAcento(x.imovel.cidade)) || geral, negocio) }));
    notas.sort((a, b) => b.nota - a.nota || b.x.imovel.id - a.x.imovel.id);
    const notaDe = new Map(notas.map((n) => [n.x, n.nota]));
    const itens = escolher(notas.map((n) => n.x), MAX_POR_FAIXA, (x) => semAcento(x.imovel.condominio || x.imovel.bairro || x.imovel.cidade));
    const texto = loc && f.locacao ? { titulo: f.locacao.titulo, chamada: f.locacao.chamada } : {};
    return { ...f, ...texto, negocio, total: doTipo.length, elegiveis: aptos.length, itens, nota: (x) => notaDe.get(x) };
  });
}

// Guarda por lista e por negócio: `fonte.noAr()` devolve a mesma lista por 2 minutos.
const guardado = new WeakMap();
function faixas(lista, grupos, reservado, negocio = 'venda') {
  let g = guardado.get(lista);
  if (!g) { g = Object.create(null); guardado.set(lista, g); }
  if (!g[negocio]) g[negocio] = calcular(lista, grupos, reservado, negocio);
  return g[negocio];
}

module.exports = { FAIXAS, MAX_POR_FAIXA, faixas, calcular, pontuar, precoAbsurdo, precoDe };
