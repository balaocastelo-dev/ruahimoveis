// Papel de parede do portal (foto de fundo do topo de /imoveis): um lugar-símbolo de Campinas para cada imobiliária.
// Fotos com licença livre do Wikimedia Commons (licença e autor conferidos no próprio Commons), guardadas em
// public/portal-assets/fundos/; o crédito aparece embaixo da foto, como pede a licença. "castelo" é foto da Torre do Castelo.
// Cada imobiliária escolhe pela variável PORTAL_FUNDO; sem ela, ganha uma foto fixa sorteada pelo nome
// (sempre a mesma para a mesma imobiliária).

const FUNDOS = {
  castelo: { lugar: 'Torre do Castelo, Campinas', src: '/portal-assets/hero-castelo.jpg?v=3', srcset: '/portal-assets/hero-castelo-1280.jpg?v=2 1280w, /portal-assets/hero-castelo.jpg?v=3 1920w, /portal-assets/hero-castelo-3840.webp?v=1 3840w', largura: 3840, altura: 2160, posicao: '62% 30%', propria: true },
  taquaral: { lugar: 'Lagoa do Taquaral, Campinas', arquivo: 'File:Lagoa do Taquaral - panoramio (28).jpg', autor: 'enioprado', licenca: 'CC BY-SA 3.0', largura: 3840, altura: 2526, quatroK: true, posicao: '50% 45%' },
  skyline: { lugar: 'Prédios do Centro e do Cambuí, Campinas', arquivo: 'File:Campinas skyline.jpg', autor: 'Elson Júnior', licenca: 'CC BY 2.0', largura: 3840, altura: 2812, quatroK: true, posicao: '50% 60%' },
  jequitibas: { lugar: 'Bosque dos Jequitibás, Campinas', arquivo: 'File:Bosque dos Jequitibás.jpg', autor: 'Prefeitura de Campinas', licenca: 'domínio público', largura: 3840, altura: 2318, quatroK: true, posicao: '50% 50%' },
  noite: { lugar: 'Campinas à noite', arquivo: 'File:Campinas at night.jpg', autor: 'João Carlos Medau', licenca: 'CC BY 2.0', largura: 3840, altura: 2560, quatroK: true, posicao: '50% 40%' },
  catedral: { lugar: 'Catedral Metropolitana, Campinas', arquivo: 'File:Catedral Metropolitana de Campinas - 29.05.2021 01.jpg', autor: 'Parzeus', licenca: 'CC BY-SA 4.0', largura: 3840, altura: 2872, quatroK: true, posicao: '50% 25%' },
  estacao: { lugar: 'Estação Cultura, Campinas', arquivo: 'File:Estação Cultura Campinas.jpg', autor: 'Edison Marcon', licenca: 'CC BY-SA 4.0', largura: 3840, altura: 2560, quatroK: true, posicao: '50% 50%' },
  cambui: { lugar: 'Cambuí visto do alto, Campinas', arquivo: 'File:Bosque dos Jequitibas Campinas.jpg', autor: 'Leandro R. M. de Marco', licenca: 'CC BY-SA 3.0', largura: 3840, altura: 2560, quatroK: true, posicao: '50% 55%' },
  carlosgomes: { lugar: 'Praça Carlos Gomes, Campinas', arquivo: 'File:Praça Carlos Gomes - Campinas - 20250913112922.JPG', autor: 'EdgardMC79', licenca: 'CC BY-SA 4.0', largura: 3840, altura: 2564, quatroK: true, original4k: true, posicao: '50% 45%' },
  convivencia: { lugar: 'Centro de Convivência, Campinas', arquivo: 'File:Centro de Convivência - Campinas - 20250913115244.JPG', autor: 'EdgardMC79', licenca: 'CC BY-SA 4.0', largura: 3840, altura: 2564, quatroK: true, original4k: true, posicao: '50% 50%' },
  bentoquirino: { lugar: 'Creche Bento Quirino, Campinas', arquivo: 'File:Creche Bento Quirino - Campinas - 20220821095730.jpg', autor: 'Thiagoca', licenca: 'CC BY-SA 4.0', largura: 3840, altura: 1918, quatroK: true, original4k: true, posicao: '50% 50%' },
  // Foto aprovada da L7. Não entra na rotação: só o tema l7inteligencia usa.
  l7: {
    lugar: 'L7 Inteligência Imobiliária',
    src: '/temas/l7inteligencia/hero-1920.jpg?v=1',
    srcset: '/temas/l7inteligencia/hero-1920.jpg?v=1 1920w, /temas/l7inteligencia/hero-3840.webp?v=1 3840w',
    srcsetJpeg: '/temas/l7inteligencia/hero-1920.jpg?v=1 1920w, /temas/l7inteligencia/hero-3840.jpg?v=1 3840w',
    webp: '/temas/l7inteligencia/hero-3840.webp?v=1',
    largura: 3840,
    altura: 2160,
    posicao: 'right center',
    propria: true,
  },
  // Laranja da marca, só como fallback visual (CSS) se a foto do dia falhar.
  // O hero da vitrine HOUSE é o rodízio diário em fundoHouse(), não esta entrada.
  house: {
    lugar: 'House Gestão Imobiliária',
    src: '/temas/house/hero-1920.jpg?v=1',
    srcset: '/temas/house/hero-1920.jpg?v=1 1920w',
    largura: 1920,
    altura: 1080,
    posicao: 'center center',
    propria: true,
  },
};

// Capa do dia na vitrine HOUSE. 6/12/2026 = foto 1, e assim por diante, em America/Sao_Paulo.
// Arquivos em public/temas/house/capa/ (1920 e 2560, JPEG e WebP). Altura é a da versão 2560.
const CAPA_HOUSE_INICIO = '2026-12-06';
const CAPAS_HOUSE = [
  { codigo: 'CA000241', altura: 1539 },
  { codigo: 'TE000278', altura: 1920 },
  { codigo: 'CA000162', altura: 1920 },
  { codigo: 'AP000127', altura: 1149 },
  { codigo: 'CA000217', altura: 1889 },
  { codigo: 'CA000355', altura: 1920 },
  { codigo: 'CA000474', altura: 1439 },
  { codigo: 'AP000094', altura: 1979 },
  { codigo: 'CA000123', altura: 1920 },
  { codigo: 'CA000063', altura: 1920 },
];

function dataEmSaoPaulo(agora) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(agora));
}

/** Índice 0–9 da capa do dia (0 = foto 1, CA000241). */
function indiceCapaHouse(agora = Date.now()) {
  const hoje = dataEmSaoPaulo(agora);
  const dias = (Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${CAPA_HOUSE_INICIO}T00:00:00Z`)) / 86400000;
  return ((Math.trunc(dias) % CAPAS_HOUSE.length) + CAPAS_HOUSE.length) % CAPAS_HOUSE.length;
}

/** Papel de parede do dia da vitrine HOUSE. `agora` entra nos testes. */
function fundoHouse(agora = Date.now()) {
  const i = indiceCapaHouse(agora);
  const capa = CAPAS_HOUSE[i];
  const n = String(i + 1).padStart(2, '0');
  const v = '1';
  const base = `/temas/house/capa/capa-${n}`;
  return {
    id: 'house',
    lugar: 'House Gestão Imobiliária',
    src: `${base}.jpg?v=${v}`,
    srcset: `${base}.webp?v=${v} 1920w, ${base}-2560.webp?v=${v} 2560w`,
    srcsetJpeg: `${base}.jpg?v=${v} 1920w, ${base}-2560.jpg?v=${v} 2560w`,
    webp: `${base}.webp?v=${v} 1920w, ${base}-2560.webp?v=${v} 2560w`,
    webpSempre: true,
    largura: 2560,
    altura: capa.altura,
    posicao: 'center center',
    propria: true,
    indice: i + 1,
    codigo: capa.codigo,
  };
}
// ordem em que as novas imobiliárias recebem uma foto (o Castelo entra só se PORTAL_FUNDO=castelo)
const SEQUENCIA = ['taquaral', 'skyline', 'jequitibas', 'noite', 'catedral', 'estacao', 'cambui', 'carlosgomes', 'convivencia', 'bentoquirino'];

function sorteiaPorNome(nome) {
  let h = 0; for (const c of String(nome || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return SEQUENCIA[h % SEQUENCIA.length];
}

/** O papel de parede desta imobiliária: { id, lugar, src, srcset, largura, altura, posicao, credito, link }. */
function fundoDe(id, cliente) {
  const chave = FUNDOS[id] ? id : sorteiaPorNome(cliente);
  const f = FUNDOS[chave];
  // versões 4K ampliadas com IA (SeedVR2): 1280, 1920 e 3840 px
  const src = f.src || (f.quatroK ? `/portal-assets/fundos/${chave}-1920.jpg?v=1` : `/portal-assets/fundos/${chave}.jpg?v=1`);
  const srcset4k = f.quatroK ? `/portal-assets/fundos/${chave}-1280.jpg?v=1 1280w, /portal-assets/fundos/${chave}-1920.jpg?v=1 1920w, /portal-assets/fundos/${chave}-3840.webp?v=1 3840w` : '';
  return {
    id: chave, lugar: f.lugar, src, srcset: f.srcset || srcset4k,
    srcsetJpeg: f.srcsetJpeg || '', webp: f.webp || '',
    largura: f.largura, altura: f.altura, posicao: f.posicao,
    credito: f.propria ? '' : `Foto: ${f.autor} · ${f.licenca} · Wikimedia Commons${f.quatroK && !f.original4k ? ' · ampliada com IA' : ''}`,
    link: f.arquivo ? `https://commons.wikimedia.org/wiki/${encodeURI(f.arquivo.replace(/ /g, '_'))}` : '',
  };
}

/** Próxima foto para uma imobiliária nova: a primeira da sequência que nenhuma outra usa (ou a menos usada). */
function proximoFundo(emUso = []) {
  const conta = new Map(SEQUENCIA.map((k) => [k, 0]));
  for (const k of emUso) if (conta.has(k)) conta.set(k, conta.get(k) + 1);
  return SEQUENCIA.reduce((melhor, k) => (conta.get(k) < conta.get(melhor) ? k : melhor), SEQUENCIA[0]);
}

// De quantos em quantos minutos o papel de parede troca. 0 ou PORTAL_FUNDO definido = foto fixa.
const MINUTOS = Number.isFinite(Number(process.env.PORTAL_FUNDO_MINUTOS)) ? Number(process.env.PORTAL_FUNDO_MINUTOS) : 30;

/**
 * O papel de parede de agora. Roda pela SEQUENCIA conforme o relógio, começando
 * numa posição sorteada pelo nome da imobiliária, para que duas imobiliárias não
 * mostrem a mesma foto no mesmo minuto. Com PORTAL_FUNDO definido a foto continua
 * fixa: quem escolheu uma escolheu de propósito.
 */
function fundoAgora(id, cliente, agora = Date.now()) {
  // A L7 tem foto própria no hero. A rotação de Campinas não troca essa escolha.
  if (require('../config').TEMA === 'l7inteligencia') return fundoDe('l7', cliente);
  if (require('../config').TEMA === 'house') return fundoHouse(agora);
  if (id && FUNDOS[id]) return fundoDe(id, cliente);
  if (!(MINUTOS > 0)) return fundoDe(null, cliente);
  let h = 0; for (const c of String(cliente || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const passo = Math.floor(agora / (MINUTOS * 60000));
  return fundoDe(SEQUENCIA[(h + passo) % SEQUENCIA.length], cliente);
}

module.exports = { FUNDOS, SEQUENCIA, MINUTOS, CAPAS_HOUSE, CAPA_HOUSE_INICIO, indiceCapaHouse, fundoHouse, fundoDe, fundoAgora, proximoFundo };
