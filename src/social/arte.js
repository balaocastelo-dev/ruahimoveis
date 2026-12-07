// Redes e publicações · as artes de cada post (JPEG), montadas no servidor com a foto, o logo e as
// cores da imobiliária. O texto vira desenho (curvas) com as fontes que vêm junto do sistema
// (src/social/fontes): a Vercel não tem fontes instaladas, então nada depende do servidor.
//
// Formatos fixos: "google" 1200×900 (Google Meu Negócio, 4:3) e "story" 1080×1920 (9:16).
// "feed" (Instagram) e "facebook" saem no tamanho da foto original: no Instagram, no máximo
// 1080 px de largura e proporção entre 4:5 e 1,91:1, sem esticar foto pequena; no Facebook, a original.
// O valor e os números do imóvel vêm do banco na hora de desenhar (a arte nunca mostra preço velho).
// Imóvel da seleção Signature não mostra o valor. Nunca aparece endereço, dono ou nada do CRM.

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const opentype = require('opentype.js');
const cfg = require('../config');
const imagens = require('./imagens');

const RAIZ = path.join(__dirname, '..', '..');
const DEMONSTRACAO = () => /^(1|sim|true)$/i.test(String(process.env.PORTAL_DEMONSTRACAO || '').trim());
// Tamanhos fixos por rede (a arte NUNCA depende da proporção da foto: foto fora da proporção entra inteira
// sobre fundo desfocado, não é cortada). feed/facebook 4:5, google 4:3, story 9:16, quadrado 1:1 (LinkedIn),
// pinterest 2:3. quadrado e pinterest são a peça 4:5 inteira, encaixada (sem cortar) em fundo desfocado.
const FORMATOS = { feed: [1080, 1350], facebook: [1080, 1350], google: [1200, 900], story: [1080, 1920], quadrado: [1080, 1080], pinterest: [1000, 1500] };
const DERIVADOS = new Set(['quadrado', 'pinterest']);
// Grade do perfil do Instagram: miniatura 3:4 central. Numa arte 4:5 (1080×1350) sobram 33,75 px cortados de cada lado.
// Nada importante (texto, logo, preço, foto) pode ficar nessa faixa: margem mínima de 40 px.
const MARGEM_GRADE = 40;
// Zona segura de story/reels/shorts (1080×1920): topo 250 px e base 340 px livres da interface.
const STORY_TOPO = 250, STORY_BASE = 340;
const JPEG = { quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' };

/** Largura e altura da arte de cada rede. Fixas: não dependem mais do tamanho da foto (nunca corta nem estica o formato). */
async function tamanhoParaRede(formato) {
  return FORMATOS[formato] || FORMATOS.feed;
}

// ------------------------------------------------------------------ fontes e texto em curvas
const FONTES = {};
function fonte(nome) {
  if (!FONTES[nome]) {
    const arq = { texto: 'dm-sans-latin-400-normal.woff', media: 'dm-sans-latin-600-normal.woff', forte: 'dm-sans-latin-700-normal.woff',
      titulo: 'cormorant-garamond-latin-600-normal.woff', italico: 'cormorant-garamond-latin-600-italic.woff' }[nome];
    FONTES[nome] = opentype.loadSync(path.join(__dirname, 'fontes', arq));
  }
  return FONTES[nome];
}
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// a fonte "latin" cobre o português; troca o que ela não desenha (aspas curvas e travessões ficam)
const limpo = (t) => String(t ?? '').replace(/\s+/g, ' ').replace(/[^ -ÿ–—‘’“”•…²·]/g, '').trim();

function largura(f, texto, tam, ls = 0) { return fonte(f).getAdvanceWidth(texto, tam, { letterSpacing: ls }); }

/** Quebra o texto em linhas que cabem em `max` px (até `limite` linhas; a última ganha "…"). */
function quebra(f, texto, tam, max, limite = 3) {
  const palavras = limpo(texto).split(' ').filter(Boolean);
  const linhas = [];
  let atual = '';
  for (const p of palavras) {
    const t = atual ? `${atual} ${p}` : p;
    if (largura(f, t, tam) <= max || !atual) atual = t;
    else { linhas.push(atual); atual = p; }
  }
  if (atual) linhas.push(atual);
  if (linhas.length > limite) {
    const corte = linhas.slice(0, limite);
    let ult = corte[limite - 1];
    while (ult.length > 1 && largura(f, `${ult}…`, tam) > max) ult = ult.replace(/\s*\S+$/, '') || ult.slice(0, -1);
    corte[limite - 1] = `${ult.replace(/[,.;:\-–—]$/, '')}…`;
    return corte;
  }
  return linhas;
}

/** <path> com o texto desenhado. ancora: start | middle | end. */
function texto(f, t, x, y, tam, cor, { ancora = 'start', ls = 0, opacidade = 1 } = {}) {
  const s = limpo(t);
  if (!s) return '';
  const w = largura(f, s, tam, ls);
  const x0 = ancora === 'middle' ? x - w / 2 : ancora === 'end' ? x - w : x;
  const d = fonte(f).getPath(s, x0, y, tam, { letterSpacing: ls }).toPathData(1);
  return `<path d="${d}" fill="${cor}"${opacidade < 1 ? ` fill-opacity="${opacidade}"` : ''}/>`;
}
/** Um bloco de linhas; devolve { svg, altura }. */
function paragrafo(f, t, x, y, tam, cor, max, limite, { entre = 1.12, ancora = 'start', opacidade = 1 } = {}) {
  const ls = quebra(f, t, tam, max, limite);
  return { svg: ls.map((l, i) => texto(f, l, x, y + i * tam * entre, tam, cor, { ancora, opacidade })).join(''), altura: ls.length * tam * entre, linhas: ls.length };
}

// ------------------------------------------------------------------ cores e logo da imobiliária
let PALETA = null;
function paleta() {
  if (PALETA) return PALETA;
  let css = '';
  try { css = fs.readFileSync(cfg.TEMA ? path.join(RAIZ, 'public', 'temas', cfg.TEMA, 'tema.css') : path.join(RAIZ, 'public', 'portal-assets', 'portal.css'), 'utf8'); } catch { /* sem tema */ }
  const raiz = (css.match(/:root\s*\{([^}]*)\}/) || [, ''])[1];
  const v = (n, d) => { const m = raiz.match(new RegExp(`--${n}\\s*:\\s*(#[0-9a-fA-F]{3,8})`)); return m ? m[1] : d; };
  PALETA = { escuro: v('grafite', '#23272B'), destaque: v('ouro', '#A8823C'), claro: v('cal', '#FBFAF8'), apoio: v('salvia', '#5E6B5A'), branco: '#FFFFFF' };
  return PALETA;
}
const LOGOS = new Map();
/** O logo da imobiliária num cartão branco arredondado (PNG), na altura pedida. Sem logo: o nome escrito. */
async function selo(altura) {
  if (LOGOS.has(altura)) return LOGOS.get(altura);
  const P = paleta();
  const pad = Math.round(altura * 0.28);
  let logo = null;
  const url = cfg.LOGO_URL;
  if (url && url.startsWith('/')) {
    try { logo = await sharp(fs.readFileSync(path.join(RAIZ, 'public', url.replace(/^\/+/, ''))), { density: 300 }).resize({ height: altura - pad * 2 }).png().toBuffer(); } catch { logo = null; }
  }
  let png;
  if (logo) {
    const m = await sharp(logo).metadata();
    const w = m.width + pad * 2;
    png = await sharp({ create: { width: w, height: altura, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${altura}"><rect width="${w}" height="${altura}" rx="${altura * 0.22}" fill="#FFFFFF" fill-opacity="0.94"/></svg>`) }, { input: logo, left: pad, top: pad }])
      .png().toBuffer();
  } else {
    const tam = altura * 0.5;
    const nome = cfg.CLIENTE_NOME;
    const w = Math.round(largura('titulo', nome, tam, 0.08) + pad * 2.4);
    png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${altura}"><rect width="${w}" height="${altura}" rx="${altura * 0.22}" fill="#FFFFFF" fill-opacity="0.94"/>${texto('titulo', nome, w / 2, altura * 0.66, tam, P.escuro, { ancora: 'middle', ls: 0.08 })}</svg>`)).png().toBuffer();
  }
  LOGOS.set(altura, png);
  return png;
}

// ------------------------------------------------------------------ peças comuns
const reais = (v) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function specs(im) {
  const s = [];
  if (im.quartos) s.push(plural(im.quartos, 'quarto', 'quartos'));
  if (im.suites) s.push(plural(im.suites, 'suíte', 'suítes'));
  const area = im.area_util || im.area_total;
  if (area) s.push(`${Math.round(area).toLocaleString('pt-BR')} m²`);
  if (im.vagas) s.push(plural(im.vagas, 'vaga', 'vagas'));
  return s.join('  ·  ');
}
const signature = (im) => { try { return require('../portal/versoes').ehSignature(im); } catch { return false; } };
const soLocacao = (im) => String(im.finalidade || '') === 'locacao';
const precoTexto = (im) => {
  try {
    if (signature(im) && require('../tenant').signatureOcultarValor()) return 'Valor sob consulta';
  } catch { /* sem tenant: segue o valor */ }
  if (soLocacao(im)) return im.valor_locacao ? `${reais(im.valor_locacao)}/mês` : 'Aluguel sob consulta';
  return im.valor ? reais(im.valor) : 'Valor sob consulta';
};
/** Onde o texto de baixo termina: no story (9:16) sobe, para não ficar embaixo da barra de resposta do Instagram. */
const piso = (W, H, m) => (H / W > 1.5 ? H - STORY_BASE : H - m - 8);
/** Onde começa o conteúdo do topo: no story, abaixo da faixa da interface (250 px). */
const topoSeg = (W, H, m) => (H / W > 1.5 ? STORY_TOPO : m);
const dominio = () => { const u = String(cfg.PUBLIC_URL || cfg.LINK_ONLINE || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''); return u || ''; };

/**
 * Foto do tamanho w×h SEM cortar: se a proporção da foto é quase a do quadro (perda ≤ 3 %), preenche o quadro;
 * senão a foto entra inteira (contain) sobre um fundo desfocado da própria foto. `ancora` = onde fica o centro da
 * foto na altura do quadro (0,36 deixa a parte de baixo para o texto das capas).
 */
async function encaixar(buf, w, h, { ancora = 0.5 } = {}) {
  const m = await sharp(buf).metadata();
  let iw = m.width || 0, ih = m.height || 0;
  if ((m.orientation || 1) >= 5) { const t = iw; iw = ih; ih = t; }
  if (!iw || !ih) return sharp(buf).rotate().resize(w, h, { fit: 'cover' }).toBuffer();
  const ar = iw / ih, alvo = w / h;
  if (1 - Math.min(ar, alvo) / Math.max(ar, alvo) <= 0.03) return sharp(buf).rotate().resize(w, h, { fit: 'cover' }).toBuffer();
  const fundo = await sharp(buf).rotate().resize(Math.max(8, Math.round(w / 6)), Math.max(8, Math.round(h / 6)), { fit: 'cover' }).blur(4).resize(w, h).modulate({ brightness: 0.78, saturation: 1.1 }).toBuffer();
  const foto = await sharp(buf).rotate().resize(w, h, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const left = Math.round((w - foto.info.width) / 2);
  const top = Math.max(0, Math.min(h - foto.info.height, Math.round(h * ancora - foto.info.height / 2)));
  return sharp(fundo).composite([{ input: foto.data, left, top }]).toBuffer();
}
async function fundoFoto(buf, W, H) {
  if (!buf) return sharp({ create: { width: W, height: H, channels: 3, background: paleta().escuro } }).png().toBuffer();
  return sharp(await encaixar(buf, W, H, { ancora: H > W * 1.1 ? 0.36 : 0.5 })).modulate({ brightness: 1.02, saturation: 1.04 }).toBuffer();
}
/** Peça já pronta (4:5) encaixada inteira em outro formato (1:1, 2:3): fundo desfocado, nada cortado. */
async function adaptar(jpg, W, H) {
  const base = await sharp(jpg).resize(Math.max(8, Math.round(W / 6)), Math.max(8, Math.round(H / 6)), { fit: 'cover' }).blur(4).resize(W, H).modulate({ brightness: 0.8 }).toBuffer();
  const peca = await sharp(jpg).resize(W, H, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  return sharp(base).composite([{ input: peca.data, left: Math.round((W - peca.info.width) / 2), top: Math.round((H - peca.info.height) / 2) }]).jpeg(JPEG).toBuffer();
}
function degrade(W, H, inicio = 0.38, forca = 0.88, cor = '#000000') {
  return `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="${inicio}" stop-color="${cor}" stop-opacity="0"/><stop offset="1" stop-color="${cor}" stop-opacity="${forca}"/></linearGradient>
  <linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".38"/><stop offset=".22" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#gt)"/><rect width="${W}" height="${H}" fill="url(#g)"/>`;
}
function etiqueta(t, x, y, cor, fundo, tam = 22, { maiusculas = true } = {}) {
  const s = maiusculas ? limpo(t).toUpperCase() : limpo(t);
  const ls = maiusculas ? 0.14 : 0.02;
  const w = largura('forte', s, tam, ls) + tam * 1.6;
  const h = tam * 2;
  return { svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fundo}"/>${texto('forte', s, x + w / 2, y + h * 0.66, tam, cor, { ancora: 'middle', ls })}`, w, h };
}
function aviso(W, H, credito) {
  const linhas = [];
  if (DEMONSTRACAO()) linhas.push('Imagem ilustrativa');
  if (credito) linhas.push(credito);
  return linhas.map((l, i) => texto('texto', l.slice(0, 110), W - 48, H - 20 - i * 24, 17, '#FFFFFF', { ancora: 'end', opacidade: 0.78 })).join('');
}

async function montar(base, W, H, svg, logos = []) {
  const camadas = [{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`) }, ...logos];
  return sharp(base).composite(camadas).jpeg(JPEG).toBuffer();
}

// ------------------------------------------------------------------ linguagem visual comum (modelos HOUSE)
/** Sobretítulo em caixa alta espaçada, com um traço curto na cor de destaque antes. */
function sobretitulo(t, x, y, tam, cor, traco) {
  const w = Math.round(tam * 2.2);
  return `<rect x="${x}" y="${y - tam * 0.38}" width="${w}" height="2.5" fill="${traco || cor}"/>` + texto('media', limpo(t).toUpperCase(), x + w + tam * 0.7, y, tam, cor, { ls: 0.3 });
}
/** Rodapé de contato: WhatsApp, Instagram e site, com ícones finos. */
function rodapeContato(W, y, m, cor, acento) {
  const itens = [['whats', CONTATO.whatsapp], ['insta', CONTATO.instagram], ['globo', dominio()]].filter((i) => i[1]);
  let tc = Math.round(W * 0.019);
  const larg = (t) => tc * 2.4 + largura('media', t, tc);
  while (tc > 12 && itens.reduce((a, [, t]) => a + larg(t), 0) > (W - m * 2) * 0.86) tc -= 1;
  const total = itens.reduce((a, [, t]) => a + larg(t), 0);
  const gap = itens.length > 1 ? (W - m * 2 - total) / (itens.length - 1) : 0;
  let x0 = itens.length > 1 ? m : (W - total) / 2;
  return itens.map(([ic, t], i) => {
    const sep = i > 0 ? `<rect x="${x0 - gap / 2}" y="${y - tc * 1.4}" width="1.5" height="${tc * 1.9}" fill="${cor}" fill-opacity=".25"/>` : '';
    const out = sep + icone(ic, x0, y - tc * 1.45, tc * 1.9, acento, 2) + texto('media', t, x0 + tc * 2.4, y, tc, cor);
    x0 += larg(t) + gap;
    return out;
  }).join('');
}

// ------------------------------------------------------------------ slides
/** Capa de imóvel: foto, tipo e bairro, título, números e valor. */
async function capaImovel(x, W, H, o = {}) {
  const P = paleta();
  const { imovel: im, pagina: p } = x;
  const base = await fundoFoto(await imagens.foto(p.capa.foto), W, H);
  const m = Math.round(W * 0.065);
  const larg = W - m * 2;
  const sig = signature(im);
  const tag = etiqueta(o.etiqueta || (sig ? `${cfg.CLIENTE_NOME} Signature` : soLocacao(im) ? 'Para alugar' : 'À venda'), m, topoSeg(W, H, m), sig ? '#EAD9AE' : P.escuro, sig ? '#141414' : '#FFFFFF');
  const tituloTam = Math.round(W * (H > W ? 0.064 : 0.052));
  const titulo = quebra('titulo', p.titulo, tituloTam, larg, 3);
  const linhaSpecs = specs(im);
  const preco = precoTexto(im);
  let y = piso(W, H, m);
  const partes = [];
  partes.push(texto('texto', `Código ${im.codigo}  ·  ${o.rodape || 'link na bio'}`, m, y, Math.round(W * 0.021), '#FFFFFF', { opacidade: 0.82 }));
  y -= Math.round(W * 0.06);
  partes.push(texto('forte', preco, m, y, Math.round(W * 0.05), '#FFFFFF'));
  y -= Math.round(W * 0.062);
  if (linhaSpecs) { partes.push(texto('media', linhaSpecs, m, y, Math.round(W * 0.027), '#FFFFFF', { opacidade: 0.95 })); y -= Math.round(W * 0.052); }
  for (let i = titulo.length - 1; i >= 0; i--) { partes.push(texto('titulo', titulo[i], m, y, tituloTam, '#FFFFFF')); y -= tituloTam * 1.06; }
  // tipo · bairro numa linha só (nome de loteamento longo é cortado com "…")
  const tamL = Math.round(W * 0.022);
  let lugar = [im.tipo, im.bairro || im.cidade].filter(Boolean).join(' · ').toUpperCase();
  while (lugar.length > 4 && largura('forte', lugar, tamL, 0.16) > larg) lugar = `${lugar.slice(0, -2).trimEnd()}…`;
  partes.push(texto('forte', lugar, m, y - 6, tamL, P.destaque === '#141414' ? '#E9D9B4' : '#FFFFFF', { ls: 0.16, opacidade: 0.92 }));
  const sel = await selo(Math.round(W * 0.085));
  const meta = await sharp(sel).metadata();
  return montar(base, W, H, degrade(W, H, 0.34, 0.9) + tag.svg + partes.join('') + aviso(W, H), [{ input: sel, left: W - m - meta.width, top: topoSeg(W, H, m) - 6 }]);
}

/** Mais uma foto do imóvel, com a legenda do ambiente e o logo pequeno. */
async function fotoImovel(x, foto, legenda, W, H) {
  const base = await fundoFoto(await imagens.foto(foto), W, H);
  const m = Math.round(W * 0.055);
  const leg = legenda ? paragrafo('media', legenda, m, (H / W > 1.5 ? H - STORY_BASE : H - m) - Math.round(W * 0.03), Math.round(W * 0.027), '#FFFFFF', W - m * 2 - 160, 2) : { svg: '' };
  const sel = await logoClaro(Math.round(W * 0.2));
  const meta = await sharp(sel).metadata();
  return montar(base, W, H, degrade(W, H, 0.62, 0.75) + leg.svg + aviso(W, H), [{ input: sel, left: W - m - meta.width, top: (H / W > 1.5 ? H - STORY_BASE : H - m) - meta.height }]);
}

/** Último slide: convite para a visita, nas cores da imobiliária. */
async function fim(W, H, chamada = 'Agende sua visita', apoio = null, destino = '/imoveis') {
  const P = paleta();
  const base = await sharp({ create: { width: W, height: H, channels: 3, background: P.escuro } }).png().toBuffer();
  const sel = await logoClaro(Math.round(W * 0.36));
  const meta = await sharp(sel).metadata();
  const c = paragrafo('titulo', chamada, W / 2, H * 0.47, Math.round(W * 0.085), '#FFFFFF', W * 0.84, 2, { ancora: 'middle', entre: 1.05 });
  const a = paragrafo('texto', apoio || `Fale com a equipe ${cfg.CLIENTE_NOME}. A gente mostra o imóvel, tira as dúvidas e acompanha a negociação com você.`, W / 2, H * 0.47 + c.altura + W * 0.03, Math.round(W * 0.03), '#FFFFFF', W * 0.74, 3, { ancora: 'middle', entre: 1.35, opacidade: 0.84 });
  const site = `${dominio()}${destino}`;
  const pill = etiqueta(site, 0, 0, P.escuro, P.destaque === P.escuro ? '#FFFFFF' : P.destaque, Math.round(W * 0.026), { maiusculas: false });
  const px = (W - pill.w) / 2, py = H * 0.47 + c.altura + a.altura + W * 0.07;
  const pillSvg = pill.svg.replace(/<rect x="0" y="0"/, `<rect x="${px}" y="${py}"`).replace(/<path d="/, `<path transform="translate(${px} ${py})" d="`);
  const linhaFina = `<rect x="${W * 0.44}" y="${H * 0.47 - W * 0.13}" width="${W * 0.12}" height="3" fill="${P.destaque}"/>`;
  const m = Math.round(W * 0.06);
  const yc = H / W > 1.5 ? H - STORY_BASE : H - m;
  const contato = `<rect x="${m}" y="${yc - W * 0.06}" width="${W - m * 2}" height="1.5" fill="#FFFFFF" fill-opacity=".18"/>` + rodapeContato(W, yc, m, '#FFFFFF', P.destaque);
  return montar(base, W, H, linhaFina + c.svg + a.svg + (dominio() ? pillSvg : '') + contato + aviso(W, H), [{ input: sel, left: Math.round((W - meta.width) / 2), top: Math.round(H * 0.16) }]);
}

/** Capa de texto do blog (ou notícia). */
async function capaBlog(a, W, H) {
  const P = paleta();
  const base = await fundoFoto(a.capa && a.capa.src ? await imagens.url(a.capa.src) : null, W, H);
  const m = Math.round(W * 0.065);
  const tag = { svg: '' };
  const tam = Math.round(W * (H > W ? 0.078 : 0.06));
  let y = piso(W, H, m);
  const partes = [faixaPin(W, y, P.destaque, 'LEIA NO BLOG · LINK NA BIO', m)];
  y -= Math.round(W * 0.075);
  if (a.resumo) { const r = quebra('texto', a.resumo, Math.round(W * 0.028), W - m * 2, 2); for (let i = r.length - 1; i >= 0; i--) { partes.push(texto('texto', r[i], m, y, Math.round(W * 0.028), '#FFFFFF', { opacidade: 0.92 })); y -= Math.round(W * 0.04); } y -= Math.round(W * 0.02); }
  const t = quebra('titulo', a.titulo, tam, W - m * 2, 4);
  for (let i = t.length - 1; i >= 0; i--) { partes.push(texto('titulo', t[i], m, y, tam, '#FFFFFF')); y -= tam * 1.0; }
  partes.push(sobretitulo(a.formato === 'dica' ? 'Dica' : (a.categoriaNome || 'Blog'), m, y + tam * 0.25, Math.round(W * 0.02), '#FFFFFF', P.destaque));
  const sel = await logoClaro(Math.round(W * 0.24));
  const meta = await sharp(sel).metadata();
  return montar(base, W, H, degrade(W, H, 0.25, 0.92) + tag.svg + partes.join('') + aviso(W, H, a.capa && a.capa.src ? (a.capa.credito || 'Imagem ilustrativa gerada por IA') : ''), [{ input: sel, left: W - m - meta.width, top: topoSeg(W, H, m) - 6 }]);
}

/** Capa da revista da semana: o nome da revista e uma grade com as fotos dos imóveis. */
async function capaRevista(itens, rotulo, W, H, o = {}) {
  const P = paleta();
  const base = await sharp({ create: { width: W, height: H, channels: 3, background: P.claro } }).png().toBuffer();
  const m = Math.round(W * 0.06);
  const topo = Math.round(H * (H > W ? 0.27 : 0.3));
  const fotos = itens.slice(0, 4);
  const gap = Math.round(W * 0.016);
  const cols = fotos.length >= 2 ? 2 : 1, linhas = fotos.length > 2 ? 2 : 1;
  const gw = Math.round((W - m * 2 - gap * (cols - 1)) / cols), gh = Math.round((H - topo - m - gap * (linhas - 1)) / linhas);
  const camadas = [];
  for (let i = 0; i < fotos.length; i++) {
    const buf = await imagens.foto(fotos[i].pagina.capa.foto);
    if (!buf) continue;
    const w = fotos.length === 3 && i === 2 ? W - m * 2 : gw;
    const img = await encaixar(buf, w, gh);
    camadas.push({ input: img, left: m + (i % 2) * (gw + gap), top: topo + Math.floor(i / 2) * (gh + gap) });
  }
  const sel = await selo(Math.round(W * 0.07));
  const meta = await sharp(sel).metadata();
  const tamT = Math.round(W * 0.11);
  const svg = texto('forte', rotulo.toUpperCase(), m, m + Math.round(W * 0.03), Math.round(W * 0.021), P.apoio, { ls: 0.18 })
    + texto('titulo', o.titulo || 'Revista', m, m + Math.round(W * 0.03) + tamT, tamT, P.escuro)
    + texto('italico', o.destaque || cfg.CLIENTE_NOME, m + largura('titulo', `${o.titulo || 'Revista'} `, tamT), m + Math.round(W * 0.03) + tamT, tamT, P.destaque)
    + texto('texto', o.linha || 'Casa, arquitetura e bem-estar, com os imóveis da semana', m, topo - Math.round(W * 0.03), Math.round(W * 0.027), P.escuro, { opacidade: 0.72 })
    + `<rect x="${m}" y="${topo - Math.round(W * 0.016) - 2}" width="${W - m * 2}" height="2" fill="${P.escuro}" fill-opacity=".14"/>`;
  const comp = await sharp(base).composite(camadas).png().toBuffer();
  return montar(comp, W, H, svg + aviso(W, H), [{ input: sel, left: W - m - meta.width, top: m }]);
}

/**
 * Cartão de texto da marca (dicas, checklists, perguntas, mito ou verdade). Sem foto: nada de imagem
 * inventada de imóvel. s = { modelo, etiqueta, titulo, texto, itens[], rodape, selo }
 *   modelo "claro" (fundo cal) · "escuro" (fundo grafite) · "ouro" (resposta / destaque)
 */
async function cartao(s, W, H) {
  const P = paleta();
  const modelo = ['claro', 'escuro', 'ouro'].includes(s.modelo) ? s.modelo : 'claro';
  const fundo = modelo === 'escuro' ? P.escuro : modelo === 'ouro' ? P.destaque : P.claro;
  const tinta = modelo === 'claro' ? P.escuro : '#FFFFFF';
  const acento = modelo === 'claro' ? P.destaque : modelo === 'ouro' ? P.escuro : P.destaque;
  const base = await sharp({ create: { width: W, height: H, channels: 3, background: fundo } }).png().toBuffer();
  const alto = H / W > 1.5; // story
  const m = Math.round(W * 0.075);
  const larg = W - m * 2;
  const partes = [];
  // moldura fina e o detalhe da marca
  partes.push(`<rect x="${Math.round(m / 2)}" y="${Math.round(m / 2)}" width="${W - m}" height="${H - m}" rx="18" fill="none" stroke="${tinta}" stroke-opacity=".12" stroke-width="2"/>`);
  let y = Math.round(alto ? H * 0.14 : m + W * 0.02);
  if (s.etiqueta) {
    const tO = Math.round(W * 0.02);
    partes.push(sobretitulo(s.etiqueta, m, y + tO * 1.6, tO, tinta, acento)); y += tO * 2 + Math.round(W * 0.07);
  } else y += Math.round(W * 0.05);
  const temItens = Array.isArray(s.itens) && s.itens.length;
  const corpo = [];
  const y0 = y;
  const tamT = Math.round(W * (temItens ? (alto ? 0.098 : 0.086) : (alto ? 0.112 : 0.1)));
  const t = paragrafo('titulo', s.titulo || '', m, y + tamT * 0.8, tamT, tinta, larg, temItens ? 3 : 5, { entre: 1.0 });
  corpo.push(t.svg); y += t.altura + Math.round(W * 0.03);
  corpo.push(`<rect x="${m}" y="${y}" width="${Math.round(W * 0.12)}" height="4" fill="${acento}"/>`);
  y += Math.round(W * 0.06);
  if (s.texto) {
    const tamX = Math.round(W * (alto ? 0.036 : 0.033));
    const p = paragrafo('texto', s.texto, m, y + tamX, tamX, tinta, larg, temItens ? 3 : 7, { entre: 1.38, opacidade: 0.9 });
    corpo.push(p.svg); y += p.altura + Math.round(W * 0.04);
  }
  if (temItens) {
    const tamI = Math.round(W * (alto ? 0.034 : 0.031));
    const r = Math.round(tamI * 0.78);
    const maxY = H - m - Math.round(W * 0.16);
    for (let i = 0; i < Math.min(s.itens.length, 6); i++) {
      const linhas = quebra('media', s.itens[i], tamI, larg - r * 2 - Math.round(W * 0.03), 2);
      const h = linhas.length * tamI * 1.25 + Math.round(W * 0.03);
      if (y + h > maxY) break;
      const cx = m + r, cy = y + tamI * 0.62;
      corpo.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${acento}"/>`);
      corpo.push(texto('forte', String(i + 1), cx, cy + tamI * 0.36, Math.round(tamI * 0.9), modelo === 'ouro' ? '#FFFFFF' : modelo === 'claro' ? '#FFFFFF' : P.escuro, { ancora: 'middle' }));
      linhas.forEach((l, k) => corpo.push(texto('media', l, m + r * 2 + Math.round(W * 0.03), y + tamI * (0.95 + k * 1.25), tamI, tinta)));
      y += h;
    }
  }
  // sem lista, o bloco de texto fica no meio do espaço livre (o cartão não fica com um vazio embaixo)
  const livre = H - m - Math.round(W * 0.14) - y;
  const dy = !temItens && livre > W * 0.08 ? Math.round(livre / 2) : 0;
  partes.push(`<g transform="translate(0 ${dy})">${corpo.join('')}</g>`);
  void y0;
  // o detalhe da marca: um arco grande na cor de destaque, saindo do canto
  partes.push(`<circle cx="${W - m * 0.2}" cy="${H - m * 0.2}" r="${Math.round(W * 0.26)}" fill="none" stroke="${acento}" stroke-opacity="${modelo === 'ouro' ? 0.25 : 0.16}" stroke-width="${Math.round(W * 0.05)}"/>`);
  // rodapé: o chamado e o site
  const tamR = Math.round(W * 0.024);
  const yr = H - m - Math.round(W * 0.02);
  partes.push(`<rect x="${m}" y="${yr - Math.round(W * 0.075)}" width="${larg}" height="1.5" fill="${tinta}" fill-opacity=".18"/>`);
  partes.push(texto('forte', limpo(s.rodape || 'Salve para consultar depois').toUpperCase(), m, yr - Math.round(W * 0.02), tamR, acento, { ls: 0.12 }));
  if (dominio()) partes.push(texto('texto', dominio(), W - m, yr - Math.round(W * 0.02), tamR, tinta, { ancora: 'end', opacidade: 0.75 }));
  const sel = modelo === 'claro' ? await selo(Math.round(W * 0.075)) : await logoClaro(Math.round(W * 0.22));
  const meta = await sharp(sel).metadata();
  return montar(base, W, H, partes.join(''), [{ input: sel, left: W - m - meta.width, top: alto ? Math.round(H * 0.14) - 8 : m + Math.round(W * 0.02) - 8 }]);
}

/** Guia do bairro: a foto real (crédito junto), o nome do bairro e o título do guia. */
async function capaBairro(x, W, H) {
  const P = paleta();
  const f = x.pagina.fotos.find((y) => y.id === x.pagina.capa.foto) || x.pagina.fotos[0];
  let buf = null, credito = '';
  if (f && f.commons) { const c = await imagens.commons(f.commons); if (c) { buf = c.buf; credito = c.credito; } }
  else if (f && f.imovel_foto) buf = await imagens.foto(f.imovel_foto);
  const base = await fundoFoto(buf, W, H);
  const m = Math.round(W * 0.065);
  const tag = { svg: '' };
  const tamN = Math.round(W * (H > W ? 0.1 : 0.08));
  let y = piso(W, H, m) - 32;
  const partes = [faixaPin(W, y, P.destaque, 'GUIA COMPLETO · LINK NA BIO', m)];
  y -= Math.round(W * 0.075);
  const t = quebra('texto', x.pagina.titulo, Math.round(W * 0.03), W - m * 2, 2);
  for (let i = t.length - 1; i >= 0; i--) { partes.push(texto('media', t[i], m, y, Math.round(W * 0.03), '#FFFFFF', { opacidade: 0.95 })); y -= Math.round(W * 0.043); }
  y -= Math.round(W * 0.02);
  const n = quebra('titulo', x.bairro.nome, tamN, W - m * 2, 2);
  for (let i = n.length - 1; i >= 0; i--) { partes.push(texto('titulo', n[i], m, y, tamN, '#FFFFFF')); y -= tamN; }
  partes.push(sobretitulo('Guia do bairro', m, y + tamN * 0.3, Math.round(W * 0.02), '#FFFFFF', P.destaque));
  const sel = await logoClaro(Math.round(W * 0.24));
  const meta = await sharp(sel).metadata();
  return montar(base, W, H, degrade(W, H, 0.3, 0.9) + tag.svg + partes.join('') + aviso(W, H, credito), [{ input: sel, left: W - m - meta.width, top: topoSeg(W, H, m) - 6 }]);
}


// ------------------------------------------------------------------ modelos de imóvel (direção visual da HOUSE)
// Três composições que se alternam no calendário: "mariucci" (fachada grande + recorte diagonal + faixa de
// ícones), "alpha" (foto em tela cheia, selo e preço grande) e "nogueira" (coluna escura + grade de fotos +
// bloco de preço + rodapé de contato). Só dados reais do imóvel: números do banco, diferenciais lidos da
// descrição; nada de desconto inventado (DE/POR só existiria com preço anterior real, que o banco não tem).
const CONTATO = { whatsapp: '(19) 98375-1535', instagram: '@house.gestaoimobiliaria' };
const LOGO_BRANCO = new Map();
/** O logo claro (branco) da marca, sem cartão, para fundo escuro ou foto. */
async function logoClaro(largura) {
  if (LOGO_BRANCO.has(largura)) return LOGO_BRANCO.get(largura);
  let png = null;
  try {
    const arq = path.join(RAIZ, 'public', 'temas', cfg.TEMA || 'house', 'logo-claro.png');
    png = await sharp(fs.readFileSync(arq)).resize({ width: largura }).png().toBuffer();
  } catch { png = null; }
  if (!png) png = await selo(Math.round(largura * 0.3));
  LOGO_BRANCO.set(largura, png);
  return png;
}
const DESTAQUES = [
  [/piscina/i, 'Piscina', 'piscina'], [/espa[çc]o gourmet|[áa]rea gourmet|varanda gourmet|churrasqueira/i, 'Área gourmet', 'gourmet', 'Gourmet'],
  [/closet/i, 'Closet', 'closet'], [/home office|escrit[óo]rio/i, 'Escritório', 'escritorio'], [/portaria 24|seguran[çc]a 24/i, 'Portaria 24 h', 'portaria'],
  [/\bacademia\b/i, 'Academia', 'academia'], [/lareira/i, 'Lareira', 'lareira'], [/planejad/i, 'Planejados', 'planejados'],
  [/quintal/i, 'Quintal', 'jardim'], [/mobiliad/i, 'Mobiliado', 'sofa'], [/energia solar|placas? solar/i, 'Energia solar', 'sol'],
];
/** Diferenciais que a descrição do imóvel cita (nunca inventados). */
function destaques(im) {
  const d = String(im.descricao || '') + ' ' + String(im.lazer || '');
  return DESTAQUES.filter(([rx]) => rx.test(d)).map(([, nome, icone, curto]) => ({ nome, icone, curto: curto || nome }));
}
// ícones de traço fino, numa caixa de 48×48
const ICONES = {
  area: 'M8 8h32v32H8z M14 34L34 14 M24 14h10v10',
  cama: 'M6 36V14 M6 28h36v8 M42 36V26a6 6 0 0 0-6-6H20v8 M12 24a4 4 0 1 0 0.1 0',
  suite: 'M6 36V18 M6 30h36v6 M42 36V28a6 6 0 0 0-6-6H22v8 M13 26a4 4 0 1 0 0.1 0 M30 6l2 4 4.5.6-3.3 3.1.8 4.5-4-2.2-4 2.2.8-4.5-3.3-3.1 4.5-.6z',
  carro: 'M8 32V24l4-10h24l4 10v8z M8 32v4h6v-4 M34 32v4h6v-4 M8 24h32 M14 28h2 M32 28h2',
  piscina: 'M4 30c4 0 4 3 8 3s4-3 8-3 4 3 8 3 4-3 8-3 4 3 8 3 M4 38c4 0 4 3 8 3s4-3 8-3 4 3 8 3 4-3 8-3 4 3 8 3 M16 26V10a4 4 0 0 1 8 0 M32 26V10a4 4 0 0 1 8 0 M16 16h16 M16 22h16',
  gourmet: 'M8 20h32a16 12 0 0 1-32 0z M14 32l-4 10 M34 32l4 10 M24 32v10 M18 14c0-4 3-4 3-8 M27 14c0-4 3-4 3-8',
  closet: 'M24 10a4 4 0 1 1 4 4c-2 0-4 1-4 4 M24 18L6 32h36z',
  escritorio: 'M6 26h36 M10 26v14 M38 26v14 M14 10h20v12H14z M22 22v4',
  portaria: 'M24 6l16 6v10c0 10-7 16-16 20C15 38 8 32 8 22V12z M18 24l4 4 8-8',
  academia: 'M6 24h36 M10 16v16 M16 12v24 M32 12v24 M38 16v16',
  lareira: 'M8 40V12h32v28 M14 40V22h20v18 M24 38c-4 0-6-3-6-6 0-4 4-5 4-9 3 2 8 5 8 9 0 3-2 6-6 6z',
  planejados: 'M8 8h32v32H8z M24 8v32 M8 24h32 M20 16v4 M28 16v4',
  jardim: 'M24 42V22 M24 26c-8 0-12-6-12-12 6 0 12 4 12 12z M24 22c0-8 5-13 12-13 0 7-5 13-12 13z M10 42h28',
  sofa: 'M8 22v-6a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v6 M4 24a4 4 0 0 1 8 0v4h24v-4a4 4 0 0 1 8 0v12H4z M8 36v4 M40 36v4',
  sol: 'M24 16a8 8 0 1 0 0.1 0 M24 4v6 M24 38v6 M4 24h6 M38 24h6 M10 10l4 4 M34 34l4 4 M10 38l4-4 M34 14l4-4',
  pin: 'M24 44s14-14 14-24a14 14 0 0 0-28 0c0 10 14 24 14 24z M24 25a5 5 0 1 0 0.1 0',
  whats: 'M24 6a18 18 0 0 0-15.5 27L6 42l9.3-2.4A18 18 0 1 0 24 6z M17 16c1-1 3-1 3.5 0l2 4c.4 1-.5 2-1.5 3 1.5 3 3.5 5 6.5 6.5 1-1 2-2 3-1.5l4 2c1 .5 1 2.5 0 3.5-3 3-8 1-12.5-3.5S14 19 17 16z',
  insta: 'M10 6h28a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z M24 15a9 9 0 1 0 0.1 0 M35 12a1 1 0 1 0 0.1 0',
  globo: 'M24 6a18 18 0 1 0 0.1 0 M6 24h36 M24 6c-6 6-6 30 0 36 M24 6c6 6 6 30 0 36 M9 15h30 M9 33h30',
};
function icone(nome, x, y, tam, cor, traco = 2.2) {
  const d = ICONES[nome] || ICONES.area;
  return `<path transform="translate(${x} ${y}) scale(${tam / 48})" d="${d}" fill="none" stroke="${cor}" stroke-width="${traco * 48 / tam * (tam / 48)}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
}
const MAIUSC = (t) => limpo(t).toUpperCase();
const n = (v) => Math.round(v).toLocaleString('pt-BR');
/** Itens da faixa de ícones (até `max`), só com o que existe na ficha e na descrição. */
function itensFicha(im, max = 5) {
  const out = [];
  const a = im.area_util || im.area_total;
  if (a) out.push({ icone: 'area', valor: `${n(a)} m²`, rotulo: im.area_util ? 'ÁREA ÚTIL' : 'DE TERRENO' });
  if (im.suites) out.push({ icone: 'suite', valor: `${im.suites} ${im.suites === 1 ? 'SUÍTE' : 'SUÍTES'}`, rotulo: '' });
  if (im.quartos && (!im.suites || im.quartos > im.suites)) out.push({ icone: 'cama', valor: `${im.quartos} ${im.quartos === 1 ? 'QUARTO' : 'QUARTOS'}`, rotulo: '' });
  for (const d of destaques(im)) { if (out.length >= max - (im.vagas ? 1 : 0)) break; out.push({ icone: d.icone, valor: MAIUSC(d.curto), rotulo: '' }); }
  if (im.vagas) out.push({ icone: 'carro', valor: `${im.vagas} ${im.vagas === 1 ? 'VAGA' : 'VAGAS'}`, rotulo: '' });
  return out.slice(0, max);
}
function negocio(im) {
  const t = limpo(im.tipo || 'Imóvel');
  if (soLocacao(im)) return `${t} para alugar`;
  if (im.finalidade === 'venda_locacao' && im.valor_locacao) return `${t} à venda e locação`;
  return `${t} à venda`;
}
const lugarDe = (im) => limpo(im.condominio || im.bairro || im.cidade || '');
const cidadeUf = (im) => `${MAIUSC(im.cidade || cfg.CIDADE_PADRAO || '')} / ${MAIUSC(im.uf || 'SP')}`;
const hashN = (s, k) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % k; };
/** Frase curta de capa (estética, sem afirmar fato que a ficha não tem). */
function chamadaDe(im) {
  const t = String(im.tipo || '').toLowerCase();
  const op = signature(im) ? ['Sofisticação e conforto', 'Exclusividade em cada detalhe', 'Alto padrão para viver bem']
    : soLocacao(im) ? ['Seu próximo endereço', 'Para morar bem', 'Espaço para a sua rotina']
    : /terreno|área|lote/.test(t) ? ['Espaço para o seu projeto', 'O terreno para construir', 'Comece o seu projeto']
    : /sala|galp|sal[ãa]o|pr[ée]dio|comercial/.test(t) ? ['Espaço para o seu negócio', 'Pronto para trabalhar', 'Seu negócio bem localizado']
    : /apartamento|studio|cobertura|kitnet/.test(t) ? ['Praticidade e conforto', 'Seu novo endereço', 'Viver bem na cidade']
    : ['Conforto para a família', 'Espaço para viver bem', 'Casa para chamar de sua'];
  return op[hashN(im.codigo, op.length)];
}
/** Texto corrido sem CAIXA ALTA gritada (descrições de portal costumam vir assim). */
function frase(t) {
  const s = limpo(t).trim();
  const ini = s.slice(0, 180).replace(/[^A-Za-zÀ-ÿ]/g, '');
  const altas = ini.replace(/[^A-ZÀ-Þ]/g, '').length;
  return ini && altas / ini.length < 0.3 ? s : '';
}
/** Frase curta montada só com a ficha (quando a página não tem um resumo apresentável). */
function textoCurto(im) {
  const a = im.area_util || im.area_total;
  const partes = [a ? `${n(a)} m²` : null, im.quartos ? `${im.quartos} ${im.quartos === 1 ? 'quarto' : 'quartos'}` : null, im.suites ? `${im.suites} ${im.suites === 1 ? 'suíte' : 'suítes'}` : null, im.vagas ? `${im.vagas} ${im.vagas === 1 ? 'vaga' : 'vagas'}` : null].filter(Boolean);
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}` : partes[0] || '';
  const d = destaques(im).slice(0, 2).map((x) => x.nome.toLowerCase());
  return `${limpo(im.tipo || 'Imóvel')}${lista ? ` com ${lista}` : ''}${im.bairro ? `, no bairro ${limpo(im.bairro)}` : ''}.${d.length ? ` Destaques: ${d.join(' e ')}.` : ''}`;
}
function fotoLazer(x) {
  const g = (x.pagina.galeria || []).find((y) => /piscina|lazer|gourmet|jardim|varanda/.test(String(y.ambiente || '')) && y.foto !== x.pagina.capa.foto);
  if (g) return g.foto;
  const outras = (x.imovel.fotos || []).filter((f) => f !== x.pagina.capa.foto);
  return outras[1] || outras[0] || null;
}
async function recorteDiagonal(buf, w, h, inclina) {
  const img = await sharp(await encaixar(buf, w, h)).png().toBuffer();
  const mascara = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><polygon points="${inclina},0 ${w},0 ${w},${h} 0,${h}" fill="#fff"/></svg>`);
  return sharp(img).composite([{ input: mascara, blend: 'dest-in' }]).png().toBuffer();
}
function faixaPin(W, y, cor, rotulo, m) {
  const tam = Math.round(W * 0.02);
  const w = largura('media', rotulo, tam, 0.3);
  const ix = W / 2 - (w + tam * 2) / 2;
  return `<rect x="${m}" y="${y - tam * 0.4}" width="${ix - m - tam}" height="1.5" fill="${cor}" fill-opacity=".75"/>`
    + `<rect x="${ix + w + tam * 2 + tam}" y="${y - tam * 0.4}" width="${W - m - (ix + w + tam * 3)}" height="1.5" fill="${cor}" fill-opacity=".75"/>`
    + icone('pin', ix, y - tam * 1.25, tam * 1.3, cor, 2) + texto('media', rotulo, ix + tam * 2, y, tam, '#FFFFFF', { ls: 0.3 });
}

/** Modelo 1 (Mariucci): fachada grande, recorte diagonal do lazer, título serifado e faixa de ícones. */
async function imovelMariucci(x, W, H) {
  const P = paleta(); const im = x.imovel;
  const story = H / W > 1.5;
  const base = await fundoFoto(await imagens.foto(x.pagina.capa.foto), W, H);
  const m = Math.round(W * 0.055);
  const camadas = [];
  // recorte diagonal: metade direita, sobre o degradê, acima da faixa de ícones
  const lz = fotoLazer(x); const bufL = lz ? await imagens.foto(lz) : null;
  const rw = Math.round(W * 0.5), rh = Math.round(H * (story ? 0.17 : 0.22));
  const logo = await logoClaro(Math.round(W * 0.26));
  const lm = await sharp(logo).metadata();
  camadas.push({ input: logo, left: W - m - lm.width, top: story ? STORY_TOPO : m });
  const fundo = `<defs><linearGradient id="gm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".16" stop-color="#000" stop-opacity="0"/><stop offset="${story ? 0.42 : 0.4}" stop-color="${P.escuro}" stop-opacity="0"/><stop offset="${story ? 0.62 : 0.66}" stop-color="${P.escuro}" stop-opacity=".9"/><stop offset="1" stop-color="#0d0e0f" stop-opacity="1"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#gm)"/>`;
  // de baixo para cima
  const fim = story ? H - STORY_BASE : H - m * 0.9;
  const partes = [faixaPin(W, fim, P.destaque, cidadeUf(im), m)];
  const itens = itensFicha(im, 5);
  const fy = fim - Math.round(W * 0.075);
  const cw = (W - m * 2) / Math.max(1, itens.length);
  const tamV = Math.round(W * (itens.length > 4 ? 0.021 : 0.024));
  itens.forEach((it, i) => {
    const cx = m + cw * i + cw / 2; const ti = Math.round(W * 0.052);
    partes.push(icone(it.icone, cx - ti / 2, fy - Math.round(W * 0.115), ti, P.destaque, 2));
    let v = it.valor; while (v.length > 3 && largura('forte', v, tamV, 0.04) > cw - 12) v = v.slice(0, -2).trimEnd() + '…';
    partes.push(texto('forte', v, cx, fy - Math.round(W * 0.03), tamV, '#FFFFFF', { ancora: 'middle', ls: 0.04 }));
    if (it.rotulo) partes.push(texto('media', it.rotulo, cx, fy, Math.round(W * 0.014), '#FFFFFF', { ancora: 'middle', ls: 0.22, opacidade: 0.85 }));
    if (i > 0) partes.push(`<rect x="${m + cw * i}" y="${fy - Math.round(W * 0.115)}" width="1.5" height="${Math.round(W * 0.12)}" fill="${P.destaque}" fill-opacity=".7"/>`);
  });
  let y = fy - Math.round(W * 0.16);
  const larg = W * 0.6;
  const tamS = Math.round(W * 0.019);
  const sub = [MAIUSC(negocio(im)), signature(im) ? 'VALOR SOB CONSULTA' : MAIUSC(precoTexto(im))];
  for (let i = sub.length - 1; i >= 0; i--) { partes.push(texto('media', sub[i], m, y, tamS, '#FFFFFF', { ls: 0.26, opacidade: 0.92 })); y -= tamS * 1.7; }
  y -= Math.round(W * 0.012);
  const tamT = Math.round(W * 0.094);
  const tl = quebra('titulo', chamadaDe(im), tamT, larg, 2);
  for (let i = tl.length - 1; i >= 0; i--) { partes.push(texto('titulo', tl[i], m, y, tamT, '#FFFFFF')); y -= tamT * 0.96; }
  const tamO = Math.round(W * 0.02);
  let lugar = MAIUSC(lugarDe(im));
  while (lugar.length > 4 && largura('media', lugar, tamO, 0.32) > larg) lugar = lugar.slice(0, -2).trimEnd() + '…';
  partes.push(texto('media', lugar, m, y + Math.round(tamT * 0.12), tamO, '#FFFFFF', { ls: 0.32, opacidade: 0.95 }));
  // o recorte diagonal fica à direita, logo acima do bloco de texto (não cobre o título)
  const ry = Math.round(y - tamO * 1.6 - rh);
  let borda = '';
  if (bufL) {
    camadas.unshift({ input: await recorteDiagonal(bufL, rw, rh, Math.round(rw * 0.28)), left: W - m - rw, top: ry });
    borda = `<line x1="${W - m - rw + Math.round(rw * 0.28)}" y1="${ry}" x2="${W - m - rw}" y2="${ry + rh}" stroke="${P.destaque}" stroke-width="4"/>`;
  }
  const comp = await sharp(base).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${fundo}</svg>`) }]).png().toBuffer();
  return montar(await sharp(comp).composite(camadas).png().toBuffer(), W, H, borda + partes.join('') + aviso(W, H));
}

/** Modelo 2 (Alpha): foto em tela cheia, nome do lugar, selo com os números e o preço grande. */
async function imovelAlpha(x, W, H) {
  const P = paleta(); const im = x.imovel;
  const story = H / W > 1.5, largo = W > H; const k = story ? 1.2 : 1;
  const base = await fundoFoto(await imagens.foto(x.pagina.capa.foto), W, H);
  const cx = W / 2;
  let y = story ? H - STORY_BASE : H - Math.round(H * 0.06);
  const partes = [];
  const logo = await logoClaro(Math.round(W * (largo ? 0.17 : 0.22)));
  const lm = await sharp(logo).metadata();
  const logoTop = Math.round(y - lm.height);
  y = logoTop - Math.round(W * 0.05);
  // preço
  const sig = signature(im);
  if (sig) { const t = Math.round(k * W * 0.06); partes.push(texto('titulo', 'Valor sob consulta', cx, y, t, '#FFFFFF', { ancora: 'middle' })); y -= t * 1.15; }
  else {
    const loc = soLocacao(im); const v = loc ? im.valor_locacao : im.valor;
    if (v) {
      const tv = Math.round(k * W * 0.1), tr = Math.round(k * W * 0.04);
      const num = `${n(v)}${loc ? '' : ',00'}`; const suf = loc ? '/mês' : '';
      const w = largura('forte', 'R$', tr) + 10 + largura('forte', num, tv) + (suf ? 8 + largura('media', suf, tr) : 0);
      let x0 = cx - w / 2;
      partes.push(texto('forte', 'R$', x0, y, tr, '#FFFFFF')); x0 += largura('forte', 'R$', tr) + 10;
      partes.push(texto('forte', num, x0, y, tv, '#FFFFFF')); x0 += largura('forte', num, tv) + 8;
      if (suf) partes.push(texto('media', suf, x0, y, tr, '#FFFFFF', { opacidade: 0.9 }));
      y -= tv * 1.05;
    } else { const t = Math.round(k * W * 0.06); partes.push(texto('titulo', 'Valor sob consulta', cx, y, t, '#FFFFFF', { ancora: 'middle' })); y -= t * 1.15; }
  }
  // selo: m² · suítes · diferencial
  const a = im.area_util || im.area_total; const d = destaques(im)[0];
  const selotxt = [a ? `${n(a)}m²` : null, im.suites ? `${im.suites} ${im.suites === 1 ? 'suíte' : 'suítes'}` : im.quartos ? `${im.quartos} ${im.quartos === 1 ? 'quarto' : 'quartos'}` : null, d ? d.nome : im.vagas ? `${im.vagas} ${im.vagas === 1 ? 'vaga' : 'vagas'}` : null].filter(Boolean).join('   |   ');
  if (selotxt) {
    const ts = Math.round(k * W * 0.03); const ws = largura('texto', selotxt, ts) + ts * 1.6; const hs = ts * 1.75;
    partes.push(`<rect x="${cx - ws / 2}" y="${y - hs * 0.72}" width="${ws}" height="${hs}" rx="${hs * 0.3}" fill="#000" fill-opacity=".18" stroke="#FFFFFF" stroke-opacity=".9" stroke-width="2"/>`);
    partes.push(texto('texto', selotxt, cx, y + hs * 0.06, ts, '#FFFFFF', { ancora: 'middle' }));
    y -= hs * 1.15;
  }
  const tn = Math.round(k * W * 0.068);
  const nome = quebra('texto', lugarDe(im), tn, W * 0.86, 2);
  for (let i = nome.length - 1; i >= 0; i--) { partes.push(texto('texto', nome[i], cx, y, tn, '#FFFFFF', { ancora: 'middle' })); y -= tn * 1.05; }
  const tt = Math.round(k * W * 0.019);
  partes.push(texto('media', MAIUSC(`${negocio(im)} · ${im.cidade || ''}`), cx, y + tt * 0.2, tt, '#FFFFFF', { ancora: 'middle', ls: 0.26, opacidade: 0.9 }));
  const topo = Math.max(0, y - tn) / H;
  const grad = `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".25"/><stop offset=".12" stop-color="#000" stop-opacity="0"/><stop offset="${Math.max(0.2, topo - 0.12).toFixed(3)}" stop-color="#000" stop-opacity="0"/><stop offset="${Math.min(0.95, topo + 0.1).toFixed(3)}" stop-color="#000" stop-opacity=".72"/><stop offset="1" stop-color="#000" stop-opacity=".9"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#ga)"/>`;
  const marca = `<rect x="${cx - W * 0.04}" y="${logoTop - Math.round(W * 0.022)}" width="${W * 0.08}" height="3" fill="${P.destaque}"/>`;
  return montar(base, W, H, grad + partes.join('') + marca + aviso(W, H), [{ input: logo, left: Math.round(cx - lm.width / 2), top: logoTop }]);
}

/** Modelo 3 (Nogueira): coluna escura com título e ficha, foto principal, grade de 6 fotos, preço e contato. */
async function imovelNogueira(x, W, H) {
  const P = paleta(); const im = x.imovel;
  const FH = Math.round(W * 1.25); // a peça é desenhada em 4:5; no story ela fica no meio, com faixas da marca
  const story = H / W > 1.5;
  const L = Math.round(W * 0.355); const g = 6; const m = Math.max(Math.round(W * 0.047), MARGEM_GRADE + 10);
  const camadas = [];
  // foto principal e grade
  const topoF = 0, hF = Math.round(FH * 0.42);
  const wF = W - L - m; // a foto não vai até a borda: a grade do Instagram corta as pontas
  const capa = await imagens.foto(x.pagina.capa.foto);
  if (capa) camadas.push({ input: await encaixar(capa, wF, hF), left: L, top: topoF });
  const outras = (x.imovel.fotos || []).filter((f) => f !== x.pagina.capa.foto).slice(0, 6);
  const cols = 3, linhas = outras.length > 3 ? 2 : 1;
  const gy = hF + g, gh = Math.round((FH * 0.735 - gy - g * (linhas - 1)) / linhas);
  const gw = Math.round((wF - g * (cols - 1)) / cols);
  for (let i = 0; i < outras.length; i++) {
    const b = await imagens.foto(outras[i]); if (!b) continue;
    camadas.push({ input: await encaixar(b, gw, gh), left: L + (i % cols) * (gw + g), top: gy + Math.floor(i / cols) * (gh + g) });
  }
  const logo = await logoClaro(Math.round(L * 0.7));
  const lm = await sharp(logo).metadata();
  camadas.push({ input: logo, left: Math.round((L - lm.width) / 2), top: Math.round(FH * 0.04) });
  const partes = [];
  // coluna esquerda
  partes.push(`<rect width="${L}" height="${FH}" fill="${P.escuro}"/>`);
  let y = Math.round(FH * 0.04) + lm.height + Math.round(W * 0.055);
  const t1 = Math.round(W * 0.019);
  { let tn = t1; const ng = MAIUSC(negocio(im)); while (tn > 14 && largura('forte', ng, tn, 0.06) > L - m * 2) tn -= 1; partes.push(texto('forte', ng, m, y, tn, P.destaque, { ls: 0.06 })); } y += Math.round(W * 0.012);
  const nomeL = MAIUSC(lugarDe(im));
  let tt = Math.round(W * 0.062);
  const cabe = (t) => nomeL.split(/\s+/).every((w) => largura('titulo', w, t) <= L - m * 2) && quebra('titulo', nomeL, t, L - m * 2, 9).length <= 3;
  while (tt > 30 && !cabe(tt)) tt -= 2;
  const tl = quebra('titulo', nomeL, tt, L - m * 2, 3);
  y += tt * 0.9;
  tl.forEach((l, i) => partes.push(texto('titulo', l, m, y + i * tt * 0.95, tt, '#FFFFFF')));
  y += (tl.length - 1) * tt * 0.95 + Math.round(W * 0.04);
  partes.push(icone('pin', m, y - t1 * 1.2, t1 * 1.4, P.destaque, 2) + texto('forte', cidadeUf(im), m + t1 * 1.9, y, t1, P.destaque, { ls: 0.12 }));
  y += Math.round(W * 0.04);
  const resumo = frase(x.pagina.resumo || '') || textoCurto(im);
  if (resumo) { const p = paragrafo('texto', resumo, m, y, Math.round(W * 0.0175), '#FFFFFF', L - m * 2, 4, { entre: 1.35, opacidade: 0.88 }); partes.push(p.svg); y += p.altura + Math.round(W * 0.02); }
  const itens = itensFicha(im, 6);
  const ih = Math.min(Math.round(W * 0.056), Math.floor((FH * 0.74 - y) / Math.max(1, itens.length)));
  itens.forEach((it, i) => {
    const yy = y + i * ih;
    partes.push(`<rect x="${m}" y="${yy}" width="${L - m * 2}" height="1" fill="#FFFFFF" fill-opacity=".18"/>`);
    partes.push(icone(it.icone, m, yy + ih * 0.18, ih * 0.62, P.destaque, 1.8));
    partes.push(texto('media', `${it.valor}${it.rotulo ? ' ' + it.rotulo : ''}`, m + ih * 0.85, yy + ih * 0.62, Math.round(W * 0.0175), '#FFFFFF'));
  });
  // bloco de preço
  const by = Math.round(FH * 0.755), bh = Math.round(FH * 0.15);
  partes.push(`<rect x="0" y="${by - Math.round(W * 0.012)}" width="${W}" height="${FH - by + Math.round(W * 0.012)}" fill="#111213"/>`);
  partes.push(`<rect x="${m}" y="${by}" width="${W - m * 2}" height="${bh}" rx="18" fill="${P.escuro}" stroke="${P.destaque}" stroke-width="2.5"/>`);
  const blocos = [];
  const sig = signature(im);
  if (!soLocacao(im)) blocos.push(['VENDA', sig ? 'Sob consulta' : im.valor ? `R$ ${n(im.valor)}` : 'Sob consulta']);
  if (im.valor_locacao && (soLocacao(im) || im.finalidade === 'venda_locacao')) blocos.push(['LOCAÇÃO', `R$ ${n(im.valor_locacao)}/mês`]);
  const bw = (W - m * 2) / (blocos.length + 1);
  blocos.forEach(([r, v], i) => {
    const cx = m + bw * i + bw / 2;
    partes.push(texto('media', r, cx, by + bh * 0.33, Math.round(W * 0.02), '#FFFFFF', { ancora: 'middle', ls: 0.2 }));
    let tv = Math.round(W * 0.05); while (tv > 20 && largura('forte', v, tv) > bw - 24) tv -= 2;
    partes.push(texto('forte', v, cx, by + bh * 0.72, tv, P.destaque, { ancora: 'middle' }));
    if (i > 0) partes.push(`<rect x="${m + bw * i}" y="${by + bh * 0.18}" width="1.5" height="${bh * 0.64}" fill="#FFFFFF" fill-opacity=".25"/>`);
  });
  const cx3 = m + bw * blocos.length;
  partes.push(`<rect x="${cx3}" y="${by + bh * 0.18}" width="1.5" height="${bh * 0.64}" fill="#FFFFFF" fill-opacity=".25"/>`);
  partes.push(icone('pin', cx3 + 22, by + bh * 0.3, Math.round(W * 0.04), P.destaque, 2));
  const p3 = paragrafo('texto', `Código ${im.codigo}. Fotos, ficha completa e visita com a nossa equipe.`, cx3 + 22 + W * 0.055, by + bh * 0.4, Math.round(W * 0.0165), '#FFFFFF', bw - W * 0.07 - 22, 3, { entre: 1.35, opacidade: 0.9 });
  partes.push(p3.svg);
  // rodapé de contato
  const ry = FH - Math.round(W * 0.03);
  const contatos = [['whats', CONTATO.whatsapp, 'AGENDE SUA VISITA'], ['insta', CONTATO.instagram, ''], ['globo', dominio(), '']];
  const rw = (W - m * 2) / 3; const tc = Math.round(W * 0.019);
  contatos.forEach(([ic, t, s], i) => {
    const x0 = m + rw * i + 10;
    partes.push(icone(ic, x0, ry - tc * 1.6, tc * 2, P.destaque, 2));
    partes.push(texto('media', t, x0 + tc * 2.6, ry - (s ? tc * 0.5 : 0), tc, '#FFFFFF'));
    if (s) partes.push(texto('texto', s, x0 + tc * 2.6, ry + tc * 0.75, Math.round(tc * 0.7), '#FFFFFF', { ls: 0.2, opacidade: 0.8 }));
    if (i > 0) partes.push(`<rect x="${m + rw * i - 4}" y="${ry - tc * 1.6}" width="1.5" height="${tc * 2.2}" fill="#FFFFFF" fill-opacity=".25"/>`);
  });
  const base = await sharp({ create: { width: W, height: FH, channels: 3, background: '#111213' } }).png().toBuffer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${FH}">${partes.join('')}</svg>`;
  // a coluna escura vai por baixo das fotos? não: fotos ficam à direita, então a ordem é fundo → fotos → textos
  const peca = await sharp(base).composite([...camadas.filter((c) => c.input !== logo), { input: Buffer.from(svg) }, camadas.find((c) => c.input === logo)]).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
  if (!story && H === FH) return peca;
  if (!story) return adaptar(peca, W, H);
  // story: a peça inteira, reduzida para caber entre a faixa de cima (250 px) e a de baixo (340 px) da interface
  const alto = H - STORY_TOPO - STORY_BASE;
  const menor = await sharp(peca).resize({ height: alto }).toBuffer({ resolveWithObject: true });
  const fundo = await sharp({ create: { width: W, height: H, channels: 3, background: '#111213' } }).png().toBuffer();
  return sharp(fundo).composite([{ input: menor.data, left: Math.round((W - menor.info.width) / 2), top: STORY_TOPO }]).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
}
const MODELOS = ['mariucci', 'alpha', 'nogueira'];
/** Capa do imóvel no modelo pedido; o formato Google (4:3, sem telefone na arte) sempre usa o Alpha. */
async function imovelModelo(x, W, H, modelo) {
  if (W > H) return imovelAlpha(x, W, H);
  if (modelo === 'mariucci') return imovelMariucci(x, W, H);
  if (modelo === 'nogueira') return imovelNogueira(x, W, H);
  return imovelAlpha(x, W, H);
}

module.exports = { encaixar, adaptar, DERIVADOS, MARGEM_GRADE, STORY_TOPO, STORY_BASE, MODELOS, imovelModelo, imovelMariucci, imovelAlpha, imovelNogueira, logoClaro, destaques, icone, soLocacao, FORMATOS, tamanhoParaRede, capaImovel, fotoImovel, fim, capaBlog, capaRevista, capaBairro, cartao, paleta, specs, precoTexto, signature, dominio, quebra, limpo };
