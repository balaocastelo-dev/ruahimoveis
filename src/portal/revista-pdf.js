// PDF da revista do portal (/imoveis/revista.pdf) — 50 páginas A4.
//
// Prefere o PDF pré-gerado no Vercel Blob (cron diário). Se ainda não existir,
// gera na hora e guarda em cache. Fotos vêm do Blob (PR #47), nunca do ProLiant.
// Só o contato oficial da imobiliária. Sem telefone de proprietário. Sem endereço de imóvel; o endereço, quando entra, é só o do escritório.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const sharp = require('sharp');
const cfg = require('../config');
const tenant = require('../tenant');
const dados = require('./dados');
const fonte = require('./fonte');
const { urlFotoExterna } = require('./fotos-origem');
const { montarEdicao, idsFotos, N_DESTAQUES, N_SIMPLES, FOTOS_MIN, FOTOS_DESTAQUE, PAGINAS_EDICAO } = require('./revista');
const { empresaVisivel } = require('../catalogo-publico');
const { enderecoEscritorio } = require('./endereco-escritorio');

const A4 = [595.28, 841.89];
const M = 38;
const CAB = 24;
const CAL = '#FBFAF8';
const GRAFITE = '#23272B';
const PEDRA = '#6E6C67';
const LINHA = '#E7E3DC';
const OURO = '#A8823C';
const OURO_ESC = '#86672C';
const FONTS = path.join(__dirname, 'fonts');
// REVISTA_DIR: pasta fixa em disco no servidor próprio (ProLiant). Sem ela, segue a pasta temporária.
const PASTA_TMP = String(process.env.REVISTA_DIR || '').trim() || path.join(os.tmpdir(), 'revista-pdf-v3');
const VERSAO_BLOB = 'v3';

function urlPublica() {
  return String(process.env.PORTAL_URL || process.env.BLOG_URL || cfg.PUBLIC_URL || cfg.BASE_URL || '').replace(/\/+$/, '');
}
function fmtTel(v) {
  const n = String(v || '').replace(/\D/g, '').replace(/^55/, '');
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}
function contatoOficial() {
  const r = tenant.rodape() || {};
  const tel = r.telefone || cfg.WHATSAPP_CLIENTE || '';
  const dig = String(tel).replace(/\D/g, '').replace(/^55/, '');
  const sede = enderecoEscritorio();
  return {
    nome: r.modo === 'configurado' ? (r.nome || empresaVisivel()) : empresaVisivel(),
    creci: r.creci || process.env.BLOG_CRECI || '',
    cnpj: r.cnpj || '',
    telefone: tel,
    telefoneFmt: tel ? fmtTel(tel) : '',
    whatsapp: dig ? `https://wa.me/55${dig}` : null,
    site: urlPublica(),
    endereco: sede ? sede.texto : '',
    enderecoLinhas: sede ? [sede.linha1, sede.linha2, sede.linha3] : [],
  };
}
function registrarFontes(doc) {
  const par = [
    ['Serifa', 'cormorant-regular.ttf'],
    ['Serifa-I', 'cormorant-italic.ttf'],
    ['Serifa-B', 'cormorant-semibold.ttf'],
    ['Texto', 'dm-sans-regular.ttf'],
    ['Texto-M', 'dm-sans-medium.ttf'],
  ];
  for (const [nome, arq] of par) {
    const p = path.join(FONTS, arq);
    if (fs.existsSync(p)) doc.registerFont(nome, p);
  }
}
function temFonte(doc, nome) {
  try { doc.font(nome); return true; } catch { return false; }
}
function fonteOu(doc, preferida, reserva) {
  return temFonte(doc, preferida) ? preferida : reserva;
}
async function jpegDaFoto(buf, { largura = 1400, altura = 1100, qualidade = 68 } = {}) {
  if (!buf || !buf.length) return null;
  try {
    const out = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: largura, height: altura, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: qualidade, mozjpeg: true, chromaSubsampling: '4:2:0' })
      .toBuffer();
    if (!out || out.length < 32) return null;
    return out;
  } catch { return null; }
}
async function bufferDaFoto(id) {
  if (id == null || id === '') return null;
  const f = dados.fotoPublica(id);
  if (!f) return null;
  if (f.url_externa) {
    const url = urlFotoExterna(f.url_externa);
    if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return null;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
      const tipo = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//.test(tipo)) return null;
      return Buffer.from(await r.arrayBuffer());
    } catch { return null; }
  }
  try { return require('../services/conteudo').ler(f); } catch { return null; }
}
async function emLote(itens, n, fn) {
  const out = new Array(itens.length);
  let i = 0;
  async function worker() {
    while (i < itens.length) {
      const k = i++;
      out[k] = await fn(itens[k], k);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, Math.max(itens.length, 1)) }, () => worker()));
  return out;
}
async function logoPng() {
  try {
    const url = cfg.LOGO_URL || '';
    if (!url.startsWith('/')) return null;
    const arq = path.join(cfg.ROOT, 'public', url.replace(/^\//, '').split('?')[0]);
    if (!fs.existsSync(arq)) return null;
    return await sharp(fs.readFileSync(arq), { density: 240 }).resize({ height: 72 }).png().toBuffer();
  } catch { return null; }
}
async function qrPng(url, tamanho = 220) {
  return QRCode.toBuffer(url, { type: 'png', margin: 0, width: tamanho, errorCorrectionLevel: 'M', color: { dark: GRAFITE, light: '#FFFFFF' } });
}
function blobPublico(caminho) {
  const base = String(process.env.FOTOS_BASE || require('./fotos-origem').PADRAO).replace(/\/+$/, '');
  return `${base}/${caminho.replace(/^\/+/, '')}`;
}
function caminhoBlob(chave) {
  return `revista/${VERSAO_BLOB}/house-${chave}.pdf`;
}
function arquivoTmp(chave) {
  return path.join(PASTA_TMP, `house-${chave}.pdf`);
}
async function lerBlob(caminho) {
  const url = blobPublico(caminho);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const tipo = r.headers.get('content-type') || '';
    if (tipo && !/pdf|octet-stream/i.test(tipo)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 8 || buf.slice(0, 5).toString() !== '%PDF-') return null;
    return { buf, url };
  } catch { return null; }
}
async function enviarBlob(caminho, buf) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return null;
  const api = process.env.VERCEL_BLOB_API_URL || 'https://vercel.com/api/blob';
  try {
    const r = await fetch(`${api}/?pathname=${encodeURIComponent(caminho)}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'x-api-version': process.env.VERCEL_BLOB_API_VERSION_OVERRIDE || '13',
        'x-vercel-blob-access': 'public',
        'x-add-random-suffix': '0',
        'x-allow-overwrite': '1',
        'x-content-type': 'application/pdf',
        'x-cache-control-max-age': '21600',
      },
      body: buf,
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) throw new Error(`blob ${r.status}`);
    const j = await r.json();
    return j.url || blobPublico(caminho);
  } catch (e) {
    console.error('[revista-pdf] blob', String(e.message || e).replace(/vercel_blob[^ \s]*/gi, '<token>'));
    return null;
  }
}

function fontesDe(doc) {
  registrarFontes(doc);
  return {
    serifa: fonteOu(doc, 'Serifa', 'Times-Roman'),
    serifaI: fonteOu(doc, 'Serifa-I', 'Times-Italic'),
    serifaB: fonteOu(doc, 'Serifa-B', 'Times-Bold'),
    texto: fonteOu(doc, 'Texto', 'Helvetica'),
    textoM: fonteOu(doc, 'Texto-M', 'Helvetica-Bold'),
  };
}

function desenharImagem(doc, buf, x, y, w, h) {
  if (!buf || !buf.length) return false;
  try {
    doc.save();
    doc.rect(x, y, w, h).clip();
    doc.image(buf, x, y, { cover: [w, h], align: 'center', valign: 'center' });
    doc.restore();
    return true;
  } catch {
    try { doc.restore(); } catch { /* */ }
    return false;
  }
}

function cabecalho(doc, edicao, fontes) {
  const y = 16;
  const L = M, R = A4[0] - M;
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(`Revista ${edicao.cliente}`, L, y, { width: 300, lineBreak: false });
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(edicao.edicao, L, y, { width: R - L, align: 'right', lineBreak: false });
  doc.moveTo(L, y + CAB - 8).lineTo(R, y + CAB - 8).strokeColor(LINHA).lineWidth(0.6).stroke();
}
function rodape(doc, n, fontes) {
  const y = A4[1] - 20;
  const L = M, R = A4[0] - M;
  doc.moveTo(L, y - 6).lineTo(R, y - 6).strokeColor(LINHA).lineWidth(0.6).stroke();
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(String(n), L, y - 2, { width: R - L, align: 'center', lineBreak: false });
}
function novaPagina(doc, estado, fontes, { capa = false, bleed = false } = {}) {
  doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  estado.pagina += 1;
  doc.rect(0, 0, A4[0], A4[1]).fill(CAL);
  if (!capa && !bleed) {
    cabecalho(doc, estado.edicao, fontes);
    rodape(doc, estado.pagina, fontes);
  } else if (!capa) {
    rodape(doc, estado.pagina, fontes);
  }
  return estado.pagina;
}

function textoCabe(doc, str, x, y, opts) {
  const w = opts.width;
  const h = opts.height;
  const font = opts.font;
  let size = opts.fontSize;
  const min = opts.minSize || Math.max(8, size - 3);
  doc.font(font);
  while (size > min) {
    doc.fontSize(size);
    if (doc.heightOfString(str, { width: w, lineGap: opts.lineGap || 2, align: opts.align || 'left' }) <= h) break;
    size -= 0.5;
  }
  let t = str;
  doc.fontSize(size);
  if (doc.heightOfString(t, { width: w, lineGap: opts.lineGap || 2, align: opts.align || 'left' }) > h) {
    const words = t.split(/\s+/);
    while (words.length > 8 && doc.heightOfString(words.join(' ') + '…', { width: w, lineGap: opts.lineGap || 2 }) > h) words.pop();
    t = words.join(' ').replace(/[.,;:]*$/, '') + '…';
  }
  doc.fillColor(opts.color || GRAFITE).font(font).fontSize(size)
    .text(t, x, y, { width: w, height: h, lineGap: opts.lineGap || 2, align: opts.align || 'left', ellipsis: true });
}

function blocoFicha(doc, item, x, y, w, fontes) {
  const linhas = item.ficha || [];
  let yy = y;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(7.5)
    .text('FICHA TÉCNICA', x, yy, { width: w, characterSpacing: 0.8 });
  yy += 14;
  doc.moveTo(x, yy - 4).lineTo(x + Math.min(w, 90), yy - 4).strokeColor(OURO).lineWidth(0.8).stroke();
  for (const it of linhas) {
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(8).text(it.rotulo, x, yy, { width: w * 0.42, lineBreak: false });
    doc.fillColor(GRAFITE).font(fontes.textoM).fontSize(8).text(it.valor, x + w * 0.42, yy, { width: w * 0.58, lineBreak: false });
    yy += 13;
  }
  return yy;
}

function blocoQr(doc, item, qr, x, y, fontes) {
  if (qr) {
    try { doc.image(qr, x, y, { fit: [72, 72] }); } catch { /* */ }
  }
  const tx = x + (qr ? 82 : 0);
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text('Ver a ficha completa', tx, y + 16, { width: 200, link: item.href });
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(7.5)
    .text(String(item.href || '').replace(/^https:\/\//, ''), tx, y + 30, { width: 200, link: item.href });
}

function kicker(doc, item, x, y, w, fontes) {
  const lado = `${item.locacao ? 'Locação' : (item.signature ? 'Signature' : item.imovel.tipo)}  ·  ${item.lugar}`.toUpperCase();
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text(lado, x, y, { width: w * 0.72, characterSpacing: 0.4 });
  doc.fillColor(PEDRA).font(fontes.textoM).fontSize(8)
    .text(item.codigo, x, y, { width: w, align: 'right' });
}

function precoETitulo(doc, item, x, y, w, fontes, { tituloSize = 22 } = {}) {
  kicker(doc, item, x, y, w, fontes);
  const yy = y + 16;
  const tw = w * 0.68;
  textoCabe(doc, item.titulo, x, yy, { width: tw, height: 52, font: fontes.serifaB, fontSize: tituloSize, lineGap: 1, color: GRAFITE });
  doc.fillColor(OURO_ESC).font(fontes.serifaB).fontSize(15)
    .text(item.preco.texto, x + tw, yy, { width: w - tw, align: 'right' });
  return yy + 54;
}

async function carregarFotos(edicao, buffers) {
  const ids = [];
  const todos = [...(edicao.imoveis || []), ...(edicao.reserva || [])];
  if (edicao.capa) todos.unshift(edicao.capa);
  for (const it of todos) {
    for (const id of (it.fotos || idsFotos({ imovel: it.imovel, pagina: it.pagina }))) ids.push(id);
  }
  const unicos = [...new Set(ids.map(String))];
  await emLote(unicos, 8, async (id) => {
    if (buffers.has(id)) return;
    const bruto = await bufferDaFoto(id);
    const jpg = await jpegDaFoto(bruto, { largura: 1400, altura: 1100, qualidade: 68 });
    if (jpg) buffers.set(id, jpg);
  });
  const validas = (it) => (it.fotos || []).filter((id) => buffers.has(String(id)));
  const ok = (it, min) => validas(it).length >= min;
  const reserva = [...(edicao.reserva || [])];
  let destaques = (edicao.destaques || []).filter((it) => ok(it, FOTOS_DESTAQUE));
  let simples = (edicao.simples || []).filter((it) => ok(it, FOTOS_MIN));
  const usados = new Set([...destaques, ...simples].map((i) => i.codigo));
  const pega = (min) => {
    const i = reserva.findIndex((it) => !usados.has(it.codigo) && ok(it, min));
    if (i < 0) return null;
    const it = reserva.splice(i, 1)[0];
    usados.add(it.codigo);
    return it;
  };
  while (destaques.length < N_DESTAQUES) {
    const it = pega(FOTOS_DESTAQUE) || pega(FOTOS_MIN) || simples.shift();
    if (!it) break;
    it.destaque = true;
    it.layout = 'destaque';
    destaques.push(it);
  }
  while (simples.length < N_SIMPLES) {
    const it = pega(FOTOS_MIN);
    if (!it) break;
    it.destaque = false;
    it.layout = ['a', 'b', 'c', 'd'][simples.length % 4];
    simples.push(it);
  }
  destaques = destaques.slice(0, N_DESTAQUES);
  simples = simples.slice(0, N_SIMPLES);
  for (const it of [...destaques, ...simples]) it.fotos = validas(it);
  const imoveis = [...destaques, ...simples];
  const capa = destaques[0] || imoveis[0] || edicao.capa;
  return { ...edicao, destaques, simples, imoveis, capa, reserva };
}

function paginaCapa(doc, estado, fontes, foto, capa) {
  novaPagina(doc, estado, fontes, { capa: true });
  const W = A4[0], H = A4[1];
  const fotoH = 470;
  doc.save();
  doc.rect(0, 0, W, fotoH).clip();
  desenharImagem(doc, foto, 0, 0, W, fotoH);
  doc.restore();
  let y = fotoH + 18;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(9)
    .text(estado.edicao.edicao.toUpperCase(), M, y, { width: W - 2 * M, align: 'center', characterSpacing: 1.2, lineBreak: false });
  y += 18;
  doc.fillColor(GRAFITE).font(fontes.serifaI).fontSize(42)
    .text('Revista', M, y, { width: W - 2 * M, align: 'center' });
  y = doc.y - 2;
  doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(20)
    .text(estado.edicao.cliente, M, y, { width: W - 2 * M, align: 'center' });
  y = doc.y + 6;
  doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(11)
    .text('Uma seleção da carteira, em Campinas e região.', M, y, { width: W - 2 * M, align: 'center' });
  y = doc.y + 12;
  doc.moveTo(M + 90, y).lineTo(W - M - 90, y).strokeColor(OURO).lineWidth(0.8).stroke();
  y += 14;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text('NESTA EDIÇÃO', M, y, { width: W - 2 * M, align: 'center', characterSpacing: 1.0 });
  y = doc.y + 8;
  const dest = (estado.edicao.destaques || []).map((d, i) => `${String(i + 1).padStart(2, '0')}    ${d.titulo}`).join('\n');
  const iw = 340;
  doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(12)
    .text(dest || 'Seleção da carteira', (W - iw) / 2, y, { width: iw, align: 'left', lineGap: 5 });
  if (capa) {
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
      .text(`Na capa: ${capa.titulo}`, M, H - 42, { width: W - 2 * M, align: 'center' });
  }
}

function paginaEditorial(doc, estado, fontes) {
  novaPagina(doc, estado, fontes);
  const ed = estado.edicao;
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 18;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text('CARTA DA EDIÇÃO', M, y, { width: inner, characterSpacing: 0.8 });
  y += 18;
  doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(28)
    .text((ed.editorial && ed.editorial.titulo) || 'Carta da edição', M, y, { width: inner });
  y = doc.y + 16;
  for (const p of (ed.editorial && ed.editorial.paragrafos) || []) {
    textoCabe(doc, p, M, y, { width: inner, height: 110, font: fontes.serifa, fontSize: 12, lineGap: 4, color: GRAFITE });
    y += Math.min(110, doc.heightOfString(p, { width: inner, lineGap: 4 }) + 14);
  }
  y += 10;
  doc.moveTo(M, y).lineTo(M + 50, y).strokeColor(OURO).lineWidth(1).stroke();
  y += 16;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text('DESTAQUES', M, y, { width: inner, characterSpacing: 0.8 });
  y += 16;
  (ed.destaques || []).forEach((d, i) => {
    doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(13)
      .text(`${String(i + 1).padStart(2, '0')}    ${d.titulo}`, M, y, { width: inner * 0.72 });
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(9)
      .text(`${d.lugar}  ·  ${d.codigo}`, M, y + 16, { width: inner * 0.72 });
    doc.fillColor(OURO_ESC).font(fontes.serifaI).fontSize(11)
      .text(d.preco.texto, M + inner * 0.72, y, { width: inner * 0.28, align: 'right' });
    y += 40;
  });
  y += 8;
  doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(11)
    .text(`E mais ${(ed.simples || []).length} imóveis, cada um em sua página, à venda e para locação.`, M, y, { width: inner });
  doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(12)
    .text(`Equipe ${ed.cliente}`, M, A4[1] - 70, { width: inner });
}

function paginaDestaqueEsq(doc, estado, fontes, item, foto) {
  novaPagina(doc, estado, fontes, { bleed: true });
  const W = A4[0], H = A4[1];
  desenharImagem(doc, foto, 0, 0, W, H - 28);
  const faixa = 130;
  doc.save();
  doc.fillColor('#000000').fillOpacity(0.38).rect(0, H - faixa - 28, W, faixa).fill();
  doc.restore();
  const y = H - faixa - 10;
  const selo = item.signature ? 'SIGNATURE' : (item.locacao ? 'LOCAÇÃO' : 'DESTAQUE');
  doc.fillColor('#F3E6C5').font(fontes.textoM).fontSize(8)
    .text(selo, M, y, { width: W - 2 * M, characterSpacing: 1.2 });
  doc.fillColor('#FBFAF8').font(fontes.serifaB).fontSize(24)
    .text(item.titulo, M, y + 16, { width: W - 2 * M - 40, lineGap: 2 });
  doc.fillColor('#E7E3DC').font(fontes.texto).fontSize(9)
    .text(`${item.lugar}  ·  ${item.codigo}`, M, y + 78, { width: W - 2 * M });
  rodape(doc, estado.pagina, fontes);
}

function paginaDestaqueDir(doc, estado, fontes, item, fotos, qr) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 8;
  const thumbs = fotos.slice(0, 5);
  if (thumbs.length >= 3) {
    const h1 = 168;
    const gap = 6;
    const w1 = Math.round(inner * 0.62);
    const w2 = inner - w1 - gap;
    const h2 = (h1 - gap) / 2;
    desenharImagem(doc, thumbs[0], M, y, w1, h1);
    desenharImagem(doc, thumbs[1], M + w1 + gap, y, w2, h2);
    desenharImagem(doc, thumbs[2], M + w1 + gap, y + h2 + gap, w2, h2);
    y += h1 + 8;
    if (thumbs[3] || thumbs[4]) {
      const ht = 86;
      const n = [thumbs[3], thumbs[4]].filter(Boolean).length;
      const wt = (inner - gap * (n - 1)) / n;
      [thumbs[3], thumbs[4]].filter(Boolean).forEach((b, i) => desenharImagem(doc, b, M + i * (wt + gap), y, wt, ht));
      y += ht + 14;
    } else y += 8;
  } else {
    thumbs.forEach((b, i) => desenharImagem(doc, b, M, y + i * 120, inner, 112));
    y += thumbs.length * 120 + 10;
  }
  y = precoETitulo(doc, item, M, y, inner, fontes, { tituloSize: 22 });
  const textoW = inner * 0.62;
  textoCabe(doc, item.texto, M, y, { width: textoW, height: 210, font: fontes.serifa, fontSize: 10.5, lineGap: 3, color: GRAFITE });
  blocoFicha(doc, item, M + textoW + 16, y, inner - textoW - 16, fontes);
  blocoQr(doc, item, qr, M, A4[1] - 110, fontes);
}

function paginaLayoutA(doc, estado, fontes, item, fotos, qr) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 10;
  const heroH = 268;
  desenharImagem(doc, fotos[0], M, y, inner, heroH);
  y += heroH + 6;
  const minis = fotos.slice(1, 5);
  if (minis.length) {
    const gap = 6, ht = 86;
    const wt = (inner - gap * (minis.length - 1)) / minis.length;
    minis.forEach((b, i) => desenharImagem(doc, b, M + i * (wt + gap), y, wt, ht));
    y += ht + 14;
  } else y += 10;
  y = precoETitulo(doc, item, M, y, inner, fontes);
  const tw = inner * 0.62;
  textoCabe(doc, item.texto, M, y, { width: tw, height: 200, font: fontes.serifa, fontSize: 10.5, lineGap: 3 });
  blocoFicha(doc, item, M + tw + 16, y, inner - tw - 16, fontes);
  blocoQr(doc, item, qr, M, A4[1] - 110, fontes);
}

function paginaLayoutB(doc, estado, fontes, item, fotos, qr) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 10;
  const gap = 6;
  const w1 = Math.round(inner * 0.66);
  const w2 = inner - w1 - gap;
  const heroH = 340;
  desenharImagem(doc, fotos[0], M, y, w1, heroH);
  const laterais = fotos.slice(1, 4);
  if (laterais.length) {
    const ht = (heroH - gap * (laterais.length - 1)) / laterais.length;
    laterais.forEach((b, i) => desenharImagem(doc, b, M + w1 + gap, y + i * (ht + gap), w2, ht));
  }
  y += heroH + 14;
  y = precoETitulo(doc, item, M, y, inner, fontes, { tituloSize: 20 });
  const tw = inner * 0.62;
  textoCabe(doc, item.texto, M, y, { width: tw, height: 170, font: fontes.serifa, fontSize: 10.5, lineGap: 3 });
  blocoFicha(doc, item, M + tw + 16, y, inner - tw - 16, fontes);
  blocoQr(doc, item, qr, M, A4[1] - 110, fontes);
}

function paginaLayoutC(doc, estado, fontes, item, fotos, qr) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 12;
  y = precoETitulo(doc, item, M, y, inner, fontes, { tituloSize: 22 });
  const gap = 8;
  const col = Math.round(inner * 0.42);
  textoCabe(doc, item.texto, M, y, { width: col - 6, height: 260, font: fontes.serifa, fontSize: 10.5, lineGap: 3 });
  const heroW = inner - col - gap;
  const heroH = 260;
  desenharImagem(doc, fotos[0], M + col + gap, y, heroW, heroH);
  y += heroH + 8;
  const minis = fotos.slice(1, 5);
  if (minis.length) {
    const ht = 80;
    const wt = (inner - 6 * (minis.length - 1)) / minis.length;
    minis.forEach((b, i) => desenharImagem(doc, b, M + i * (wt + 6), y, wt, ht));
    y += ht + 12;
  }
  blocoFicha(doc, item, M, y, inner * 0.5, fontes);
  blocoQr(doc, item, qr, M + inner * 0.5 + 10, y, fontes);
}

function paginaLayoutD(doc, estado, fontes, item, fotos, qr) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 10;
  const gap = 6;
  const w1 = Math.round(inner * 0.68);
  const w2 = inner - w1 - gap;
  const heroH = 250;
  desenharImagem(doc, fotos[0], M, y, w1, heroH);
  const lado = fotos.slice(1, 3);
  if (lado.length) {
    const ht = (heroH - gap * (lado.length - 1)) / lado.length;
    lado.forEach((b, i) => desenharImagem(doc, b, M + w1 + gap, y + i * (ht + gap), w2, ht));
  }
  y += heroH + 6;
  const baixo = fotos.slice(3, 5);
  if (baixo.length) {
    const ht = 92;
    const wt = (inner - gap * (baixo.length - 1)) / baixo.length;
    baixo.forEach((b, i) => desenharImagem(doc, b, M + i * (wt + gap), y, wt, ht));
    y += ht + 12;
  } else y += 10;
  y = precoETitulo(doc, item, M, y, inner, fontes, { tituloSize: 20 });
  const tw = inner * 0.6;
  textoCabe(doc, item.texto, M, y, { width: tw, height: 160, font: fontes.serifa, fontSize: 10.5, lineGap: 3 });
  blocoFicha(doc, item, M + tw + 14, y, inner - tw - 14, fontes);
  blocoQr(doc, item, qr, M, A4[1] - 110, fontes);
}

function paginaContracapa(doc, estado, fontes, logo, qrSite, qrZap, contato) {
  novaPagina(doc, estado, fontes);
  const inner = A4[0] - 2 * M;
  let y = 16 + CAB + 30;
  if (logo) {
    try { doc.image(logo, M, y, { fit: [150, 44] }); y += 56; } catch { y += 10; }
  }
  doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(26)
    .text(contato.nome || estado.edicao.cliente, M, y, { width: inner });
  y = doc.y + 16;
  doc.moveTo(M, y).lineTo(M + 60, y).strokeColor(OURO).lineWidth(1).stroke();
  y += 18;
  const linhas = [];
  if (contato.creci) linhas.push(`CRECI ${contato.creci}`);
  if (contato.cnpj) linhas.push(`CNPJ ${contato.cnpj}`);
  if (contato.telefoneFmt) linhas.push(contato.telefoneFmt);
  if (contato.enderecoLinhas && contato.enderecoLinhas.length) linhas.push(...contato.enderecoLinhas);
  else if (contato.endereco) linhas.push(contato.endereco);
  if (contato.site) linhas.push(contato.site.replace(/^https:\/\//, ''));
  doc.fillColor(GRAFITE).font(fontes.texto).fontSize(11)
    .text(linhas.join('\n'), M, y, { width: inner * 0.58, lineGap: 4 });
  y = doc.y + 24;
  doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(12)
    .text('Imobiliária de venda e locação em Campinas e região.', M, y, { width: inner * 0.7 });
  y = doc.y + 16;
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8.5)
    .text('Valores, áreas e condições conferidos na ficha do imóvel e sujeitos a alteração; confirme com o corretor antes de qualquer decisão. O endereço exato dos imóveis é informado pelo corretor. Esta revista não publica telefone de proprietário.', M, y, { width: inner * 0.7, lineGap: 2 });
  const qx = A4[0] - M - 86;
  if (qrSite) {
    try { doc.image(qrSite, qx, 16 + CAB + 80, { fit: [80, 80] }); } catch { /* */ }
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(7)
      .text('Abra a revista no celular', qx - 8, 16 + CAB + 166, { width: 96, align: 'center' });
  }
  if (qrZap) {
    try { doc.image(qrZap, qx, 16 + CAB + 200, { fit: [80, 80] }); } catch { /* */ }
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(7)
      .text('WhatsApp da HOUSE', qx - 8, 16 + CAB + 286, { width: 96, align: 'center' });
  }
  doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(12)
    .text(`Equipe ${estado.edicao.cliente}`, M, A4[1] - 70, { width: inner });
}

function completar50(doc, estado, fontes) {
  while (estado.pagina < PAGINAS_EDICAO - 1) {
    novaPagina(doc, estado, fontes);
    const inner = A4[0] - 2 * M;
    doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(12)
      .text(estado.edicao.cliente, M, A4[1] / 2 - 10, { width: inner, align: 'center' });
  }
}

async function gerarPdf(edicaoEntrada, opts = {}) {
  const base = String(opts.base || urlPublica()).replace(/\/+$/, '');
  const contato = opts.contato || contatoOficial();
  const buffers = opts.buffersFotos || new Map();
  const logo = opts.logo !== undefined ? opts.logo : await logoPng();
  const edicao = await carregarFotos(edicaoEntrada, buffers);
  const fotoDe = (id) => buffers.get(String(id)) || null;

  const qrs = new Map();
  const urls = [];
  for (const it of edicao.imoveis || []) {
    it.href = `${base}/imoveis/${it.slug}`;
    urls.push(it.href);
  }
  urls.push(`${base}/imoveis/revista`);
  if (contato.whatsapp) urls.push(contato.whatsapp);
  await emLote([...new Set(urls)], 6, async (u) => {
    try { qrs.set(u, await qrPng(u)); } catch { /* */ }
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      autoFirstPage: false,
      compress: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      info: {
        Title: `Revista ${edicao.cliente} · ${edicao.edicao}`,
        Author: edicao.cliente,
        Subject: `Seleção de imóveis · ${edicao.edicao}`,
        Keywords: 'imóveis, revista, Campinas, HOUSE',
      },
    });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    const fontes = fontesDe(doc);
    const estado = { pagina: 0, edicao };

    const capaFoto = edicao.capa && edicao.capa.fotos && fotoDe(edicao.capa.fotos[0]);
    paginaCapa(doc, estado, fontes, capaFoto, edicao.capa);
    paginaEditorial(doc, estado, fontes);

    for (const item of edicao.destaques || []) {
      const fotos = (item.fotos || []).map(fotoDe).filter(Boolean);
      paginaDestaqueEsq(doc, estado, fontes, item, fotos[0] || null);
      paginaDestaqueDir(doc, estado, fontes, item, fotos.slice(1), qrs.get(item.href));
    }
    const layouts = { a: paginaLayoutA, b: paginaLayoutB, c: paginaLayoutC, d: paginaLayoutD };
    for (const item of edicao.simples || []) {
      const fotos = (item.fotos || []).map(fotoDe).filter(Boolean);
      const fn = layouts[item.layout] || paginaLayoutA;
      fn(doc, estado, fontes, item, fotos, qrs.get(item.href));
    }
    completar50(doc, estado, fontes);
    paginaContracapa(doc, estado, fontes, logo, qrs.get(`${base}/imoveis/revista`), contato.whatsapp && qrs.get(contato.whatsapp), contato);
    doc.end();
  });
}

const memoria = new Map();
let gerando = null;

function lerTmp(chave) {
  try {
    const p = arquivoTmp(chave);
    if (!fs.existsSync(p)) return null;
    const st = fs.statSync(p);
    if (Date.now() - st.mtimeMs > 36 * 3600e3) return null;
    const buf = fs.readFileSync(p);
    if (buf.slice(0, 5).toString() !== '%PDF-') return null;
    return buf;
  } catch { return null; }
}
function gravarTmp(chave, buf) {
  try {
    fs.mkdirSync(PASTA_TMP, { recursive: true });
    fs.writeFileSync(arquivoTmp(chave), buf);
  } catch { /* */ }
}
async function montarAgora(agora) {
  const artigos = tenant.semCaixa(await require('../blog/diario').listar().catch(() => []));
  return montarEdicao(await fonte.noAr(), artigos, agora);
}
async function gerarEGuardar(edicao, { base } = {}) {
  const t0 = Date.now();
  const buf = await gerarPdf(edicao, { base: base || urlPublica() });
  const ms = Date.now() - t0;
  memoria.set(edicao.chave, { buf, em: Date.now(), origem: 'gerado' });
  gravarTmp(edicao.chave, buf);
  const url = await enviarBlob(caminhoBlob(edicao.chave), buf);
  return { buf, ms, origem: 'gerado', blob: url || null, bytes: buf.length };
}
async function obterPdf({ forcar = false, base } = {}) {
  const edicao = await montarAgora();
  if (!forcar) {
    const mem = memoria.get(edicao.chave);
    if (mem && mem.buf && Date.now() - mem.em < 36 * 3600e3) return { buf: mem.buf, origem: 'memoria', edicao, bytes: mem.buf.length };
    const tmp = lerTmp(edicao.chave);
    if (tmp) {
      memoria.set(edicao.chave, { buf: tmp, em: Date.now(), origem: 'tmp' });
      return { buf: tmp, origem: 'tmp', edicao, bytes: tmp.length };
    }
    const remoto = await lerBlob(caminhoBlob(edicao.chave));
    if (remoto) {
      memoria.set(edicao.chave, { buf: remoto.buf, em: Date.now(), origem: 'blob' });
      gravarTmp(edicao.chave, remoto.buf);
      return { buf: remoto.buf, origem: 'blob', edicao, bytes: remoto.buf.length, url: remoto.url };
    }
  }
  if (gerando) return gerando;
  gerando = (async () => {
    const out = await gerarEGuardar(edicao, { base });
    return { ...out, edicao };
  })();
  try { return await gerando; } finally { gerando = null; }
}
function enviarPdf(res, buf, edicao, origem) {
  const nome = `${edicao.arquivo}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', origem === 'gerado' ? 'public, max-age=300, s-maxage=3600' : 'public, max-age=3600, s-maxage=21600');
  if (origem) res.setHeader('X-Revista-Origem', origem);
  return res.end(buf);
}
async function servir(req, res) {
  try {
    const out = await obterPdf({ base: require('./paginas').urlBase(req) });
    return enviarPdf(res, out.buf, out.edicao, out.origem);
  } catch (e) {
    console.error('[revista-pdf]', e && e.message);
    if (!res.headersSent) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).type('text').send('Não foi possível montar a revista em PDF agora. Tente de novo em alguns minutos.');
    }
  }
}
function cronAutorizado(req) {
  const seg = process.env.CRON_SECRET;
  const veio = String(req.headers.authorization || '');
  const esperado = seg ? `Bearer ${seg}` : '';
  return !!seg && veio.length === esperado.length && crypto.timingSafeEqual(Buffer.from(veio), Buffer.from(esperado));
}
const cron = express.Router();
cron.get('/revista-pdf', async (req, res) => {
  if (!cronAutorizado(req)) return res.status(401).json({ erro: 'não autorizado' });
  try {
    const out = await obterPdf({ forcar: true, base: urlPublica() });
    const paginas = contarPaginas(out.buf);
    res.json({ ok: true, origem: out.origem, bytes: out.bytes, paginas, ms: out.ms || 0, blob: !!out.blob, arquivo: out.edicao.arquivo });
  } catch (e) {
    res.status(502).json({ ok: false, erro: String(e && e.message || e).slice(0, 160) });
  }
});
function contarPaginas(buf) {
  const t = buf.toString('latin1');
  const m = t.match(/\/Type\s*\/Pages[^>]*\/Count\s+(\d+)/);
  if (m) return Number(m[1]);
  const n = t.match(/\/Type\s*\/Page[^s]/g);
  return n ? n.length : 0;
}

module.exports = {
  gerarPdf, obterPdf, servir, cron, contatoOficial, contarPaginas, carregarFotos,
};
