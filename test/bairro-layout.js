// O guia do bairro no jeito do artigo: anúncios intercalados no texto, e nenhum
// buraco quando o bairro não tem imóvel. Também confere "Leia também" e o tema.
//   node test/bairro-layout.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-bairro-layout-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.DATABASE_URL = '';
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TEMA = 'lumen';

const { intercalar, materiasDoBairro, paginaBairro, trocarMarca, BLOCOS_ENTRE_ANUNCIOS, ANUNCIOS_POR_VEZ } = require('../src/bairros/paginas');

assert.strictEqual(BLOCOS_ENTRE_ANUNCIOS, 3);
assert.strictEqual(ANUNCIOS_POR_VEZ, 2);

const P = (n) => ({ tipo: 'paragrafo', texto: `Parágrafo marcador ${n} do guia do bairro, com frases sobre ruas, praças e o jeito de morar.` });
const H = (t) => ({ tipo: 'titulo', nivel: 2, texto: t });
const blocos = [P('A1'), P('A2'), P('A3'), H('História do bairro'), P('B1'), P('B2'), P('B3'), H('Como é morar'), P('C1')];

function anuncio(n) {
  return {
    imovel: { codigo: `IM${n}`, tipo: 'Apartamento', condominio: n === 1 ? 'Edifício Teste' : '', valor: 1000000 + n * 10000, quartos: n, area_util: 100 + n, fotos: [9000 + n] },
    pagina: { slug: `imovel-teste-${n}`, titulo: `Imóvel teste ${n} no Cambuí` },
    fotoDoPredio: { foto: 9000 + n, legenda: `Fachada ${n}`, dePredio: true },
  };
}

// ---- sem imóveis: só os blocos, nada de anúncio
{
  const vazio = intercalar(blocos, []);
  assert.ok(vazio.partes.every((p) => p.tipo === 'bloco'));
  assert.strictEqual(vazio.partes.length, blocos.length);
  assert.deepStrictEqual(vazio.sobra, []);
  console.log('ok · sem imóveis a intercalação não cria anúncio');
}

// ---- com imóveis: no meio do texto, sem repetir, sobra no fim
{
  const lista = [1, 2, 3, 4, 5, 6, 7].map(anuncio);
  const { partes, sobra } = intercalar(blocos, lista);
  const codigos = [];
  const ordem = [];
  for (const parte of partes) {
    if (parte.tipo === 'bloco' && parte.bloco.tipo === 'titulo') ordem.push(`h2:${parte.bloco.texto}`);
    if (parte.tipo === 'anuncios') {
      assert.ok(parte.itens.length >= 1 && parte.itens.length <= 2, 'cada parada traz 1 ou 2 cartões');
      ordem.push(`ads:${parte.itens.map((x) => x.imovel.codigo).join(',')}`);
      for (const x of parte.itens) codigos.push(x.imovel.codigo);
    }
  }
  assert.deepStrictEqual(codigos, ['IM1', 'IM2', 'IM3', 'IM4', 'IM5', 'IM6']);
  assert.deepStrictEqual(sobra.map((x) => x.imovel.codigo), ['IM7']);
  const iHist = ordem.indexOf('h2:História do bairro');
  const iMorar = ordem.indexOf('h2:Como é morar');
  assert.ok(ordem.indexOf('ads:IM1,IM2') < iHist, 'os primeiros cartões entram antes do H2 seguinte');
  assert.ok(iHist < ordem.indexOf('ads:IM3,IM4') && ordem.indexOf('ads:IM3,IM4') < iMorar);
  assert.ok(iMorar < ordem.indexOf('ads:IM5,IM6'));
  const juntos = new Set(codigos.concat(sobra.map((x) => x.imovel.codigo)));
  assert.strictEqual(juntos.size, 7);
  console.log('ok · anúncios no meio do texto, sem repetir, sobra separada');
}

// ---- matéria: título ou etiqueta; resumo sozinho não conta; no máximo 3
{
  const bairro = { slug: 'cambui', nome: 'Cambuí' };
  const arts = [
    { slug: 'pelo-titulo', titulo: 'Como é morar no Cambuí', etiquetas: ['praça'], resumo: 'x' },
    { slug: 'pela-etiqueta', titulo: 'Feira de domingo', etiquetas: ['Cambuí', 'feira'], resumo: 'y' },
    { slug: 'so-no-resumo', titulo: 'Mercado de Campinas', etiquetas: ['mercado'], resumo: 'O Cambuí cresce.' },
    { slug: 'parecido', titulo: 'Árvore cambuizeira', etiquetas: ['cambuizeiro'], resumo: 'z' },
    { slug: 'outro', titulo: 'Sousas e o frio', etiquetas: ['sousas'], resumo: 'w' },
    { slug: 'slug-no-titulo', titulo: 'Guia cambui de fim de semana', etiquetas: ['lazer'], resumo: 'q' },
  ];
  assert.deepStrictEqual(materiasDoBairro(bairro, arts).map((a) => a.slug), ['pelo-titulo', 'pela-etiqueta', 'slug-no-titulo']);
  assert.deepStrictEqual(materiasDoBairro({ slug: 'jardim-chapadao', nome: 'Jardim Chapadão' }, [
    { slug: 'chap', titulo: 'Viver no Jardim Chapadão', etiquetas: [], resumo: '' },
    { slug: 'nao', titulo: 'O Chapadão de outro estado', etiquetas: ['viagem'], resumo: '' },
  ]).map((a) => a.slug), ['chap']);
  assert.deepStrictEqual(materiasDoBairro(bairro, []), []);
  console.log('ok · Leia também só com título ou etiqueta do bairro, no máximo 3');
}

function paginaBase(extra) {
  return {
    bairro: { slug: 'cambui', nome: 'Cambuí', regiao: 'Região central', apelidos: [] },
    pagina: {
      titulo: 'Cambuí, Campinas: como é morar',
      seo: { titulo: 'Cambuí, Campinas: guia completo do bairro' },
      resumo: 'Guia do Cambuí em Campinas, com praças, comércio e prédios.',
      capa: { foto: 'f1' },
      fotos: [],
      blocos,
      perguntas: [{ pergunta: 'O Cambuí tem praça?', resposta: 'Sim, várias.' }],
      fontes: [{ nome: 'Prefeitura de Campinas', site: 'https://campinas.sp.gov.br/' }],
      publicadoEm: '2026-01-15T12:00:00.000Z',
    },
  };
}

function ctxBase(imoveis, materias) {
  return {
    fotosPublicas: new Set(),
    vivo: {
      carteira: { total: imoveis.length, menor: imoveis.length ? 1010000 : null, maior: imoveis.length ? 1010000 + (imoveis.length - 1) * 10000 : null, tipos: [] },
      condominios: { total: 0, verticais: 0, horizontais: 0, unidades: 0, maisAlto: 0, nomes: [] },
      perto: null,
      centro: { lat: -22.9, lon: -47.06 },
    },
    imoveis,
    outros: [],
    capas: new Map(),
    materias,
  };
}

const req = { protocol: 'http', get: () => 'localhost', path: '/bairros/cambui' };
const vezes = (html, trecho) => html.split(trecho).length - 1;

(async () => {
  const com = await paginaBairro(req, paginaBase(), ctxBase([1, 2, 3, 4, 5, 6, 7].map(anuncio), [
    { slug: 'pelo-titulo', titulo: 'Como é morar no Cambuí', etiquetas: ['praça'], resumo: 'Um texto sobre o bairro.', capa: { alt: 'Praça' } },
    { slug: 'so-no-resumo', titulo: 'Mercado de Campinas', etiquetas: ['mercado'], resumo: 'O Cambuí cresce.', capa: null },
  ]));
  const sem = await paginaBairro(req, paginaBase(), ctxBase([], []));

  for (const html of [com, sem]) {
    assert.ok(html.includes('pagina-artigo'), 'classe do artigo');
    assert.ok(html.includes('class="art-cab"') && html.includes('class="art-corpo"') && html.includes('class="texto"'));
    assert.ok(html.includes('/blog-assets/blog.css') && html.includes('/portal-assets/bairro-artigo.css'));
    const iPortal = html.indexOf('/portal-assets/portal.css');
    const iBlog = html.indexOf('/blog-assets/blog.css');
    const iBai = html.indexOf('/portal-assets/bairro-artigo.css');
    const iTema = html.indexOf('/temas/lumen/tema.css');
    assert.ok(iPortal < iBlog && iBlog < iBai && iBai < iTema, 'o tema do tenant vem por último');
    assert.ok(html.includes('rel="canonical"') && html.includes('/bairros/cambui'));
    assert.ok(html.includes('<title>Cambuí, Campinas: guia completo do bairro'));
    assert.ok(html.includes('application/ld+json') && html.includes('"@type":"FAQPage"') && html.includes('"@type":"Place"') && html.includes('GeoCoordinates'));
    assert.ok(html.includes('data-bairro-contato'));
    assert.ok(html.includes('História do bairro') && html.includes('Parágrafo marcador C1'));
    assert.ok(!html.includes('class="b-hero"') && !html.includes('p-lado'), 'saiu o hero partido e a barra lateral');
    assert.ok(!/href="https?:/.test(html.slice(html.indexOf('<main id="conteudo">'), html.indexOf('</main>'))), 'o miolo não leva para fora');
  }

  assert.strictEqual(vezes(com, 'data-codigo="IM1"'), 1);
  assert.strictEqual(vezes(com, 'data-codigo="IM7"'), 1);
  assert.ok(com.indexOf('data-codigo="IM1"') < com.indexOf('História do bairro'));
  assert.ok(com.indexOf('História do bairro') < com.indexOf('data-codigo="IM3"'));
  assert.ok(com.indexOf('data-codigo="IM3"') < com.indexOf('Como é morar'));
  assert.ok(com.indexOf('Como é morar') < com.indexOf('data-codigo="IM5"'));
  const fim = com.slice(com.indexOf('b-imoveis-fim'));
  assert.ok(fim.includes('data-codigo="IM7"') && !fim.includes('data-codigo="IM1"'), 'sobra só na grade do fim');
  assert.strictEqual(vezes(com, 'id="imoveis"'), 1);
  const preco = `R$ ${Math.round(1010000).toLocaleString('pt-BR')}`;
  const cartao = com.slice(com.indexOf('data-codigo="IM1"') - 80, com.indexOf('data-codigo="IM2"'));
  assert.ok(cartao.includes('/imoveis/imovel-teste-1'), cartao);
  assert.ok(/\/imoveis\/foto\/9001\?v=\d+/.test(cartao), cartao);
  assert.ok(cartao.includes(preco), cartao);
  assert.ok(cartao.includes('1 quarto'), cartao);
  assert.ok(cartao.includes('101 m²') || cartao.includes('101 m'), cartao);
  assert.ok(com.includes('id="leia"') && com.includes('/blog/pelo-titulo') && !com.includes('/blog/so-no-resumo'));
  assert.ok(com.includes('"@type":"ItemList"'));
  console.log('ok · página com imóveis: cartões no texto, grade no fim, Leia também, SEO');

  assert.ok(!sem.includes('b-anuncios') && !sem.includes('p-cartao') && !sem.includes('id="imoveis"') && !sem.includes('b-imoveis-fim'));
  assert.ok(!sem.includes('id="leia"') && !sem.includes('Leia também'));
  assert.ok(!sem.includes('ItemList'));
  assert.ok(sem.includes('Ver os imóveis à venda'));
  console.log('ok · página sem imóveis e sem matérias: só o texto, sem buraco');

  // A marca antiga dos guias vira o nome do tenant, o mesmo do rodapé.
  // O nome antigo fica partido aqui para o teste de menções não acusar este arquivo.
  const antiga = ['R', 'U', 'A', 'H'].join('');
  const tagAntiga = `${antiga.toLowerCase()}imobiliaria`;
  const dominioAntigo = `${antiga.toLowerCase()}imoveis.vercel.app`;
  process.env.RODAPE_NOME = 'House Gestão Imobiliária';
  const guia = {
    bairro: { slug: 'cambui', nome: 'Cambuí', regiao: 'Região central', apelidos: [] },
    pagina: {
      titulo: 'Cambuí, Campinas: como é morar no bairro',
      resumo: 'Guia do Cambuí em Campinas, com a história do bairro, praças, comércio, prédios e o que tem em volta para morar.',
      capa: { foto: 'f1' }, fotos: [],
      blocos: [
        { tipo: 'paragrafo', texto: `Os imóveis que a ${antiga} tem à venda aparecem nesta página.` },
        { tipo: 'chamada', tema: 'imoveis' },
        { tipo: 'paragrafo', texto: `A hashtag ${tagAntiga} e o site antigo ficam como estão.` },
      ],
      perguntas: [{ pergunta: 'Quem vende no Cambuí?', resposta: `Os imóveis que a ${antiga} tem à venda no bairro aparecem nesta página.` }],
      fontes: [{ nome: `Base de condomínios da ${antiga}: Receita Federal`, site: `https://${dominioAntigo}/` }],
      publicadoEm: '2026-01-15T12:00:00.000Z',
    },
  };
  const marca = await paginaBairro(req, guia, ctxBase([anuncio(1)], []));
  assert.ok(!new RegExp(`\\b${antiga}\\b`).test(marca), 'a página não pode citar a marca antiga');
  assert.ok(marca.includes('Os imóveis que a House Gestão Imobiliária tem à venda'));
  assert.ok(marca.includes('imóvel da House Gestão Imobiliária à venda'));
  assert.ok(marca.includes('Veja os imóveis que a House Gestão Imobiliária tem à venda neste bairro'));
  assert.ok(marca.includes(tagAntiga));
  assert.ok(marca.includes(dominioAntigo));
  assert.ok(marca.includes('Base de condomínios da House Gestão Imobiliária'));
  assert.strictEqual(trocarMarca(`A base da ${antiga}.`), 'A base da House Gestão Imobiliária.');
  delete process.env.RODAPE_NOME;
  console.log('ok · a marca antiga no texto do guia vira o nome do tenant (rodapé), sem mexer em hashtag nem domínio');
  console.log('\nLayout do bairro OK');
})().catch((e) => { console.error(e); process.exit(1); });
