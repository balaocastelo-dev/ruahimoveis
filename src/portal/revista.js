// Edição da revista do portal (/imoveis/revista e o PDF).
//
// 50 páginas A4: capa, editorial, os imóveis (os 4 de topo em página dupla) e
// a contracapa. Uma página por imóvel, com os melhores na frente — Signature
// e alto valor primeiro. Mistura venda e locação, com prioridade para a venda.
// O texto de cada imóvel nasce só dos dados reais (ficha, página aprovada,
// lazer do condomínio). Sem telefone de proprietário e sem endereço exato.

const cfg = require('../config');
const tenant = require('../tenant');
const { ehDemonstracao } = require('./dados');
const { descricaoPublica } = require('./automatica');
const { SIGNATURE } = require('./edicoes');
const { GRUPOS } = require('./paginas');
const { pontuar, precoAbsurdo, precoDe } = require('./faixas');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const PAGINAS_EDICAO = 50;
const N_DESTAQUES = 4; // página dupla cada um
const N_SIMPLES = 39; // uma página cada
const N_IMOVEIS = N_DESTAQUES + N_SIMPLES; // 43 ≈ 45
const FOTOS_PAGINA = 6;
const FOTOS_MIN = 4;
const FOTOS_DESTAQUE = 5;
const LOCACAO_MAX = 8;
const LOCACAO_MIN = 4;
const ALTO_VALOR = 3000000;
const LAYOUTS = ['a', 'b', 'c', 'd'];

const ehSignature = (im) => !!(im && im.origem !== 'radar-demo' && im.finalidade !== 'locacao' && im.valor && im.valor >= tenant.signatureLimite());
const ehLocacao = (im) => String((im && im.finalidade) || '') === 'locacao';
const slugTipo = (tipo) => {
  const g = GRUPOS.find((x) => x.tipos.includes(tipo));
  if (!g) return 'casa';
  return g.slug === 'rural' ? 'casa' : g.slug;
};
const lugar = (im) => [im.bairro, im.cidade].filter(Boolean).join(', ');
const palavras = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const contaPalavras = (s) => palavras(s).length;

function chaveEdicao(agora = new Date()) {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}
function rotuloEdicao(agora = new Date()) {
  return `Edição de ${MESES[agora.getMonth()]} de ${agora.getFullYear()}`;
}
function slugArquivo(agora = new Date()) {
  return `revista-house-${MESES[agora.getMonth()]}-${agora.getFullYear()}`;
}

function idsFotos(x, max = FOTOS_PAGINA) {
  const ids = [];
  const visto = new Set();
  const capa = x.pagina && x.pagina.capa && x.pagina.capa.foto;
  for (const id of [capa, ...((x.imovel && x.imovel.fotos) || [])]) {
    if (id == null || id === '') continue;
    const k = String(id);
    if (visto.has(k)) continue;
    visto.add(k);
    ids.push(id);
    if (ids.length >= max) break;
  }
  return ids;
}

function precoPublico(im) {
  if (ehLocacao(im)) return im.valor_locacao ? { texto: `R$ ${Math.round(im.valor_locacao).toLocaleString('pt-BR')}/mês`, valor: im.valor_locacao, locacao: true } : { texto: 'Aluguel sob consulta', valor: null, locacao: true };
  if (ehSignature(im) && tenant.signatureOcultarValor()) return { texto: 'Valor sob consulta', valor: null, signature: true, oculto: true };
  if (im.valor) return { texto: `R$ ${Math.round(im.valor).toLocaleString('pt-BR')}`, valor: im.valor, locacao: false };
  return { texto: 'Valor sob consulta', valor: null };
}

function tituloEditorial(x) {
  const c = SIGNATURE.curadoria && SIGNATURE.curadoria[x.imovel.codigo];
  if (c && c.titulo) return c.titulo;
  const p = x.pagina || {};
  if (p.titulo && p.titulo.length >= 8 && p.titulo.length <= 90) {
    if (ehLocacao(x.imovel) && /à venda/i.test(p.titulo)) {/* título da página de venda não serve na locação */}
    else return p.titulo;
  }
  const im = x.imovel;
  const onde = im.bairro ? ` no ${im.bairro}` : (im.cidade ? ` em ${im.cidade}` : '');
  return `${im.tipo || 'Imóvel'}${onde}`;
}

function limparTexto(s) {
  let t = String(s || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/https?:\/\/\S+|www\.\S+|\S+@\S+/gi, '');
  t = t.replace(/\b(?:rua|r\.|av\.|avenida|alameda|travessa|praça|praca|rodovia|estrada)\s+[^,.;]{3,60}/gi, '');
  t = t.replace(/\b\d{4,5}-?\d{4}\b/g, '');
  t = t.replace(/\bCEP\s*\d{5}-?\d{3}\b/gi, '');
  t = t.replace(/\s*\|\s*/g, '. ');
  t = t.replace(/\s*\.{2,}/g, '. ').replace(/\s+/g, ' ').trim();
  return t;
}

function fatosDoImovel(im) {
  const bits = [];
  const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
  const m2 = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} m²`;
  if (im.area_util) bits.push(`${m2(im.area_util)} de área útil`);
  if (im.area_total && im.area_total !== im.area_util) bits.push(`${m2(im.area_total)} de área total`);
  if (im.quartos) bits.push(n(im.quartos, 'quarto', 'quartos') + (im.suites ? `, sendo ${n(im.suites, 'suíte', 'suítes')}` : ''));
  else if (im.suites) bits.push(n(im.suites, 'suíte', 'suítes'));
  if (im.vagas) bits.push(n(im.vagas, 'vaga de garagem', 'vagas de garagem'));
  return bits;
}

function textoDaPagina(pagina) {
  if (!pagina) return '';
  const partes = [];
  if (pagina.resumo) partes.push(pagina.resumo);
  for (const b of pagina.blocos || []) {
    if (b && b.tipo === 'paragrafo' && b.texto) partes.push(b.texto);
  }
  return limparTexto(partes.join(' '));
}

function fechos() {
  const nome = cfg.CLIENTE_NOME;
  return [
    'A ficha completa e as demais fotos estão na página do anúncio, que pode ser aberta pelo código QR desta página.',
    `A equipe da ${nome} confere a documentação e combina a visita com o interessado.`,
    'O endereço exato dos imóveis é informado pelo corretor, no momento da visita.',
    'Valores, áreas e condições seguem a ficha do imóvel e podem mudar; vale confirmá-los antes de qualquer decisão.',
  ];
}

function artigoTipo(tipo) {
  const t = String(tipo || 'imóvel').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/^(casa|chacara|cobertura|loja|sala|fazenda|kitnet|kitchenette|quitinete)\b/.test(t)) return 'esta';
  return 'este';
}

function fecharFrase(t, minimo = 80, maximo = 150) {
  t = limparTexto(t);
  let ps = palavras(t);
  if (ps.length > maximo) t = ps.slice(0, maximo).join(' ');
  t = t.trim();
  if (!/[.!?…]$/.test(t)) {
    const cortes = [t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? ')];
    const idx = Math.max(...cortes);
    if (idx >= 20 && palavras(t.slice(0, idx + 1)).length >= minimo) t = t.slice(0, idx + 1).trim();
    else t = `${t.replace(/[.,;:]+$/, '')}…`;
  }
  ps = palavras(t);
  if (ps.length > maximo) {
    t = ps.slice(0, maximo).join(' ');
    if (!/[.!?…]$/.test(t)) t = `${t.replace(/[.,;:]+$/, '')}…`;
  }
  return t;
}

function ajustarTexto(base, minimo = 80, maximo = 150) {
  let t = limparTexto(base);
  let ps = palavras(t);
  let i = 0;
  const fech = fechos();
  while (ps.length < minimo && i < fech.length) {
    t = `${t.replace(/[.,;:]*$/, '.')} ${fech[i++]}`;
    ps = palavras(t);
  }
  return fecharFrase(t, minimo, maximo);
}

/** 80 a 150 palavras, só com o que a ficha, a página aprovada ou o lazer do condomínio informam. */
function textoRevista(x, edicao) {
  const im = x.imovel;
  const ofertas = ehLocacao(im) ? 'para alugar' : 'à venda';
  const onde = lugar(im);
  const fatos = fatosDoImovel(im);
  const cur = SIGNATURE.curadoria && SIGNATURE.curadoria[im.codigo];
  const desc = limparTexto(descricaoPublica(im.descricao) || '');
  const daPagina = textoDaPagina(x.pagina);
  const frases = [];
  const tipo = String(im.tipo || 'imóvel').toLowerCase();
  frases.push(`Esta edição da revista da ${cfg.CLIENTE_NOME} apresenta ${artigoTipo(im.tipo)} ${tipo} ${ofertas}${onde ? `, em ${onde}` : ''}.`);
  if (cur && cur.frase) frases.push(limparTexto(cur.frase));
  if (fatos.length) frases.push(`O programa reúne ${fatos.join(', ')}.`);
  if (im.condominio) {
    const lazer = im.lazer ? ` O condomínio informa como lazer: ${limparTexto(im.lazer)}.` : '';
    frases.push(`Fica no ${limparTexto(im.condominio)}.${lazer}`);
  } else if (im.lazer) {
    frases.push(`Entre os itens de lazer informados estão ${limparTexto(im.lazer)}.`);
  }
  const corpo = desc.length >= 80 ? desc : (daPagina.length > desc.length ? daPagina : desc);
  if (corpo) frases.push(corpo);
  if (ehSignature(im)) frases.push(`O imóvel integra a seleção ${cfg.CLIENTE_NOME} Signature, apresentada com a discrição que esse padrão pede.`);
  if (edicao) frases.push(`Faz parte da ${edicao}, reunida a partir da carteira da imobiliária em Campinas e região.`);
  return ajustarTexto(frases.join(' '));
}

function fichaTecnica(im) {
  const itens = [];
  const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
  const m2 = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} m²`;
  if (im.area_util) itens.push({ rotulo: 'Área útil', valor: m2(im.area_util) });
  if (im.area_total && im.area_total !== im.area_util) itens.push({ rotulo: 'Área total', valor: m2(im.area_total) });
  if (im.quartos) itens.push({ rotulo: 'Quartos', valor: n(im.quartos, 'quarto', 'quartos') });
  if (im.suites) itens.push({ rotulo: 'Suítes', valor: n(im.suites, 'suíte', 'suítes') });
  if (im.vagas) itens.push({ rotulo: 'Vagas', valor: n(im.vagas, 'vaga', 'vagas') });
  if (im.bairro) itens.push({ rotulo: 'Bairro', valor: im.bairro });
  if (im.cidade) itens.push({ rotulo: 'Cidade', valor: im.uf ? `${im.cidade}, ${im.uf}` : im.cidade });
  return itens;
}

function nota(x, refs) {
  const im = x.imovel;
  if (ehDemonstracao(im)) return -1e6;
  const nFotos = (im.fotos || []).length;
  let n = Math.min(nFotos, 24) * 4;
  if (im.area_util || im.area_total) n += 8;
  if (im.quartos || im.suites) n += 6;
  if (im.bairro) n += 4;
  if (im.vagas) n += 2;
  if (im.condominio || im.lazer) n += 3;
  if ((descricaoPublica(im.descricao) || '').length >= 80) n += 6;
  if (x.pagina && !x.pagina.automatica) n += 8;
  if (ehSignature(im)) n += 250 + Math.min((im.valor || 0) / 1e6, 40);
  else if (!ehLocacao(im) && (im.valor || 0) >= ALTO_VALOR) n += 90 + Math.min((im.valor || 0) / 1e6, 20);
  if (ehLocacao(im)) n -= 20;
  const slug = slugTipo(im.tipo);
  const ref = refs && refs.get(`${ehLocacao(im) ? 'l' : 'v'}:${slug}`);
  if (ref && !ehSignature(im)) n += pontuar(im, slug, ref, ehLocacao(im) ? 'locacao' : 'venda') * 0.6;
  return n;
}

function medianas(lista) {
  const refs = new Map();
  const por = new Map();
  for (const x of lista) {
    const negocio = ehLocacao(x.imovel) ? 'locacao' : 'venda';
    const slug = slugTipo(x.imovel.tipo);
    const k = `${negocio === 'locacao' ? 'l' : 'v'}:${slug}`;
    if (!por.has(k)) por.set(k, []);
    const preco = precoDe(x.imovel, negocio);
    if (preco) por.get(k).push({ preco, area: (slug === 'terreno' ? x.imovel.area_total : x.imovel.area_util) || x.imovel.area_total || 0 });
  }
  const med = (v) => {
    if (!v.length) return 0;
    const o = [...v].sort((a, b) => a - b);
    const m = Math.floor(o.length / 2);
    return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
  };
  for (const [k, itens] of por) {
    refs.set(k, { valor: med(itens.map((i) => i.preco)), m2: med(itens.filter((i) => i.area > 20).map((i) => i.preco / i.area)) });
  }
  return refs;
}

function apto(x) {
  const im = x && x.imovel;
  const p = x && x.pagina;
  if (!im || !p) return false;
  if (ehDemonstracao(im)) return false;
  if (idsFotos(x).length < FOTOS_MIN) return false;
  const slug = slugTipo(im.tipo);
  const negocio = ehLocacao(im) ? 'locacao' : 'venda';
  if (ehSignature(im)) return true; // alto valor entra mesmo assim
  if (precoAbsurdo(im, slug, negocio)) return false;
  if (!ehLocacao(im) && !im.valor) return false;
  if (ehLocacao(im) && !im.valor_locacao) return false;
  return true;
}

function montarItem(x, { destaque = false, layout = 'a', edicao } = {}) {
  const fotos = idsFotos(x, destaque ? FOTOS_PAGINA : Math.min(FOTOS_PAGINA, 6));
  return {
    imovel: x.imovel,
    pagina: x.pagina,
    codigo: x.imovel.codigo,
    titulo: tituloEditorial(x),
    texto: textoRevista(x, edicao),
    ficha: fichaTecnica(x.imovel),
    preco: precoPublico(x.imovel),
    lugar: lugar(x.imovel),
    slug: x.pagina.slug,
    fotos,
    destaque,
    signature: ehSignature(x.imovel),
    locacao: ehLocacao(x.imovel),
    layout: destaque ? 'destaque' : layout,
  };
}

function editorialDaEdicao(itens, destaques, agora) {
  const n = itens.length;
  const nSig = itens.filter((i) => i.signature).length;
  const nLoc = itens.filter((i) => i.locacao).length;
  const nVend = n - nLoc;
  const nomes = destaques.map((d) => d.titulo).filter(Boolean);
  const p1 = `A ${cfg.CLIENTE_NOME} reúne nesta ${rotuloEdicao(agora).toLowerCase()} uma seleção de ${n} imóveis da sua carteira em Campinas e região: ${nVend} à venda${nLoc ? ` e ${nLoc} para locação` : ''}. Cada um ocupa a sua página, com fotos, ficha e um caminho direto para o anúncio.`;
  const nOculto = itens.filter((i) => i.preco && i.preco.oculto).length;
  const valores = nOculto
    ? ' Os valores da Signature, quando reservados, são confirmados com a equipe.'
    : ' Os valores acompanham cada página.';
  const p2 = nSig
    ? `A abertura é da seleção Signature, as residências de mais alto padrão, apresentadas com a discrição que elas pedem.${nomes.length ? ` Entre os destaques desta edição estão ${nomes.slice(0, 3).join(', ')}${nomes.length > 3 ? ' e outras escolhas da carteira' : ''}.` : ''}${valores}`
    : `Os imóveis de melhor apresentação e melhor custo-benefício abrem a edição.${nomes.length ? ` Entre os destaques estão ${nomes.slice(0, 3).join(', ')}.` : ''} A visita e o endereço exato do imóvel são combinados com o corretor.`;
  return { titulo: 'Carta da edição', paragrafos: [p1, p2] };
}

/** Escolhe os imóveis da edição (capa, 4 destaques em página dupla, 39 páginas simples). */
function montarEdicao(lista, _artigos = [], agora = new Date()) {
  const edicao = rotuloEdicao(agora);
  const chave = chaveEdicao(agora);
  const candidatos = (lista || []).filter(apto);
  const refs = medianas(candidatos);
  const ordenados = candidatos
    .map((x) => ({ x, n: nota(x, refs) }))
    .sort((a, b) => b.n - a.n || (b.x.imovel.valor || 0) - (a.x.imovel.valor || 0) || (b.x.imovel.fotos.length - a.x.imovel.fotos.length))
    .map((a) => a.x);

  const escolhidos = [];
  let nLoc = 0;
  for (const x of ordenados) {
    if (escolhidos.length >= N_IMOVEIS + 12) break; // reserva para trocar se a foto falhar
    if (ehLocacao(x.imovel)) {
      if (nLoc >= LOCACAO_MAX) continue;
      nLoc += 1;
    }
    escolhidos.push(x);
  }
  // A locação entra na janela das 43 páginas, não só na reserva. Piso e teto.
  const nLocJanela = () => escolhidos.slice(0, N_IMOVEIS).filter((x) => ehLocacao(x.imovel)).length;
  const locsFora = () => {
    const na = new Set(escolhidos.slice(0, N_IMOVEIS));
    return ordenados.filter((x) => ehLocacao(x.imovel) && !na.has(x));
  };
  const alvoLoc = Math.min(LOCACAO_MAX, locsFora().length + nLocJanela(), Math.max(LOCACAO_MIN, nLocJanela()));
  while (nLocJanela() < alvoLoc) {
    const fora = locsFora();
    if (!fora.length) break;
    let k = Math.min(N_IMOVEIS, escolhidos.length) - 1;
    while (k >= N_DESTAQUES && ehLocacao(escolhidos[k].imovel)) k -= 1;
    if (k < N_DESTAQUES) break;
    const saiu = escolhidos[k];
    escolhidos[k] = fora[0];
    escolhidos.splice(N_IMOVEIS, 0, saiu);
  }

  const destaquesSrc = [];
  const simplesSrc = [];
  for (const x of escolhidos) {
    if (destaquesSrc.length < N_DESTAQUES && idsFotos(x).length >= FOTOS_DESTAQUE) destaquesSrc.push(x);
    else simplesSrc.push(x);
  }
  while (destaquesSrc.length < N_DESTAQUES && simplesSrc.length) {
    const x = simplesSrc.shift();
    destaquesSrc.push(x);
  }
  const destaques = destaquesSrc.slice(0, N_DESTAQUES).map((x) => montarItem(x, { destaque: true, edicao }));
  const simples = simplesSrc.slice(0, N_SIMPLES).map((x, i) => montarItem(x, { layout: LAYOUTS[i % LAYOUTS.length], edicao }));
  const imoveis = [...destaques, ...simples];
  const reserva = escolhidos.slice(N_IMOVEIS).map((x) => montarItem(x, { layout: 'a', edicao }));
  const capa = destaques[0] || imoveis[0] || null;
  const editorial = editorialDaEdicao(imoveis, destaques, agora);

  return {
    edicao,
    chave,
    arquivo: slugArquivo(agora),
    cliente: cfg.CLIENTE_NOME,
    capa,
    editorial,
    destaques,
    imoveis,
    simples,
    reserva,
    paginas: PAGINAS_EDICAO,
    nDestaques: N_DESTAQUES,
    nSimples: N_SIMPLES,
  };
}

module.exports = {
  montarEdicao, chaveEdicao, rotuloEdicao, slugArquivo, ehSignature, ehLocacao,
  textoRevista, precoPublico, idsFotos, tituloEditorial, PAGINAS_EDICAO, N_DESTAQUES, N_SIMPLES, N_IMOVEIS,
  FOTOS_MIN, FOTOS_DESTAQUE, contaPalavras, MESES,
};
