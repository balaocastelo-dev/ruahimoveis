// PDF da revista do portal (/imoveis/revista.pdf).
//
// Prefere um PDF já gerado (Vercel Blob, depois cache em memória e /tmp) e
// regenera no máximo uma vez por dia no cron, ou na hora se o arquivo ainda
// não existir. As fotos vêm da origem pública (Blob da PR #47), nunca do ProLiant.
// Só entra o contato oficial da imobiliária (rodapé do site). Sem telefone de
// proprietário, sem rua, número ou CEP.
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
const { montarEdicao } = require('./revista');
const { empresaVisivel } = require('../catalogo-publico');

const A4 = [595.28, 841.89];
const M = 32; // margem pequena (~11 mm)
const CAB = 26; // cabeçalho de tamanho padrão
const CAL = '#FBFAF8';
const GRAFITE = '#23272B';
const PEDRA = '#6E6C67';
const LINHA = '#E7E3DC';
const OURO = '#A8823C';
const OURO_ESC = '#86672C';
const FONTS = path.join(__dirname, 'fonts');
const PASTA_TMP = path.join(os.tmpdir(), 'revista-pdf');

function urlPublica() {
  return String(process.env.PORTAL_URL || process.env.BLOG_URL || cfg.PUBLIC_URL || cfg.BASE_URL || '').replace(/\/+$/, '');
}

function fmtTel(v) {
  const n = String(v || '').replace(/\D/g, '').replace(/^55/, '');
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}

function reais(v) {
  return v ? `R$ ${Math.round(v).toLocaleString('pt-BR')}` : 'Valor sob consulta';
}

function metros(v) {
  return v ? `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²` : null;
}

function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

function specs(im) {
  const s = [];
  const area = im.area_util || im.area_total;
  if (area) s.push(metros(area));
  if (im.quartos) s.push(plural(im.quartos, 'quarto', 'quartos'));
  if (im.suites) s.push(plural(im.suites, 'suíte', 'suítes'));
  if (im.vagas) s.push(plural(im.vagas, 'vaga', 'vagas'));
  return s;
}

function lugar(im) {
  return [im.bairro, im.cidade].filter(Boolean).join(', ');
}

function contatoOficial() {
  const r = tenant.rodape() || {};
  const tel = r.telefone || cfg.WHATSAPP_CLIENTE || '';
  const dig = String(tel).replace(/\D/g, '').replace(/^55/, '');
  const wa = dig ? `https://wa.me/55${dig}` : null;
  return {
    nome: r.modo === 'configurado' ? (r.nome || empresaVisivel()) : empresaVisivel(),
    creci: r.creci || process.env.BLOG_CRECI || '',
    cnpj: r.cnpj || '',
    telefone: tel,
    telefoneFmt: tel ? fmtTel(tel) : '',
    whatsapp: wa,
    site: urlPublica(),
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

async function jpegDaFoto(buf, { largura = 1600, altura = 1200, qualidade = 72 } = {}) {
  if (!buf || !buf.length) return null;
  try {
    return await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: largura, height: altura, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: qualidade, mozjpeg: true, chromaSubsampling: '4:2:0' })
      .toBuffer();
  } catch {
    return null;
  }
}

async function bufferDaFoto(id) {
  if (id == null || id === '') return null;
  const f = dados.fotoPublica(id);
  if (!f) return null;
  if (f.url_externa) {
    const url = urlFotoExterna(f.url_externa);
    if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return null;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const tipo = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//.test(tipo)) return null;
      return Buffer.from(await r.arrayBuffer());
    } catch {
      return null;
    }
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
  await Promise.all(Array.from({ length: Math.min(n, itens.length) || 1 }, () => worker()));
  return out;
}

function idsFotosDoImovel(x, max = 2) {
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

function caminhoBlob(chave) {
  return `revista/house-${chave}.pdf`;
}

function arquivoTmp(chave) {
  return path.join(PASTA_TMP, `house-${chave}.pdf`);
}

// ------------------------------------------------------------------ desenho
function cabecalho(doc, edicao, pagina, fontes) {
  const y = 14;
  const L = M;
  const R = doc.page.width - M;
  doc.save();
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(`Revista ${edicao.cliente}`, L, y, { width: 280, lineBreak: false });
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(edicao.edicao, L, y, { width: R - L, align: 'right', lineBreak: false });
  doc.moveTo(L, y + CAB - 8).lineTo(R, y + CAB - 8).strokeColor(LINHA).lineWidth(0.6).stroke();
  doc.restore();
  doc.x = L;
  doc.y = y + CAB;
}

function rodapePagina(doc, n, total, fontes) {
  const y = doc.page.height - 22;
  const L = M;
  const R = doc.page.width - M;
  doc.save();
  doc.moveTo(L, y - 6).lineTo(R, y - 6).strokeColor(LINHA).lineWidth(0.6).stroke();
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(String(n), L, y - 2, { width: R - L, align: 'center', lineBreak: false });
  doc.restore();
}

function desenharImagem(doc, buf, x, y, w, h) {
  if (!buf) {
    doc.save();
    doc.rect(x, y, w, h).fill(LINHA);
    doc.restore();
    return;
  }
  try {
    doc.image(buf, x, y, { cover: [w, h], align: 'center', valign: 'center' });
  } catch {
    doc.save();
    doc.rect(x, y, w, h).fill(LINHA);
    doc.restore();
  }
}

async function gerarPdf(edicao, opts = {}) {
  const base = String(opts.base || urlPublica()).replace(/\/+$/, '');
  const contato = opts.contato || contatoOficial();
  const buffers = opts.buffersFotos || new Map();
  const logo = opts.logo !== undefined ? opts.logo : await logoPng();

  const ids = [];
  if (edicao.capa) ids.push(...idsFotosDoImovel(edicao.capa, 1));
  for (const k of edicao.caps) {
    for (const x of k.ims) ids.push(...idsFotosDoImovel(x, 2));
  }
  const unicos = [...new Set(ids.map(String))].map((s) => (ids.find((id) => String(id) === s)));
  await emLote(unicos, 6, async (id) => {
    if (buffers.has(String(id)) || buffers.has(id)) return;
    const bruto = await bufferDaFoto(id);
    const jpg = await jpegDaFoto(bruto);
    if (jpg) buffers.set(String(id), jpg);
  });
  const foto = (id) => buffers.get(String(id)) || buffers.get(id) || null;

  const qrs = new Map();
  const urls = [];
  for (const x of edicao.destaques) {
    const slug = x.pagina && x.pagina.slug;
    if (!slug) continue;
    urls.push(`${base}/imoveis/${slug}`);
  }
  urls.push(`${base}/imoveis/revista`);
  if (contato.whatsapp) urls.push(contato.whatsapp);
  await emLote(urls, 4, async (u) => {
    try { qrs.set(u, await qrPng(u)); } catch { /* segue sem QR */ }
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      autoFirstPage: false,
      compress: true,
      margins: { top: M, bottom: 28, left: M, right: M },
      info: {
        Title: `Revista ${edicao.cliente} · ${edicao.edicao}`,
        Author: edicao.cliente,
        Subject: `Imóveis à venda em Campinas e região · ${edicao.edicao}`,
        Keywords: 'imóveis, revista, Campinas, HOUSE',
      },
    });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    registrarFontes(doc);
    const fontes = {
      serifa: fonteOu(doc, 'Serifa', 'Times-Roman'),
      serifaI: fonteOu(doc, 'Serifa-I', 'Times-Italic'),
      serifaB: fonteOu(doc, 'Serifa-B', 'Times-Bold'),
      texto: fonteOu(doc, 'Texto', 'Helvetica'),
      textoM: fonteOu(doc, 'Texto-M', 'Helvetica-Bold'),
    };

    const estado = { pagina: 0, edicao, paraRodape: [] };
    const W = A4[0];
    const H = A4[1];
    const inner = W - 2 * M;

    // ---------------- capa
    doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    estado.pagina = 1;
    doc.rect(0, 0, W, H).fill(CAL);
    const capaFoto = edicao.capa && edicao.capa.pagina && edicao.capa.pagina.capa ? foto(edicao.capa.pagina.capa.foto) : null;
    const fotoH = 470;
    doc.save();
    doc.rect(0, 0, W, fotoH).clip();
    desenharImagem(doc, capaFoto, 0, 0, W, fotoH);
    doc.restore();
    let y = fotoH + 18;
    doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(9)
      .text(edicao.edicao.toUpperCase(), M, y, { width: inner, align: 'center', characterSpacing: 1.2, lineBreak: false });
    y = doc.y + 6;
    doc.fillColor(GRAFITE).font(fontes.serifaI).fontSize(42)
      .text('Revista', M, y, { width: inner, align: 'center' });
    y = doc.y - 4;
    doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(22)
      .text(edicao.cliente, M, y, { width: inner, align: 'center' });
    y = doc.y + 8;
    doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(11)
      .text('Casa, arquitetura e bem-estar em Campinas e região.', M, y, { width: inner, align: 'center' });
    y = doc.y + 14;
    doc.moveTo(M + 80, y).lineTo(W - M - 80, y).strokeColor(OURO).lineWidth(0.8).stroke();
    y += 14;
    doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
      .text('NESTA EDIÇÃO', M, y, { width: inner, align: 'center', characterSpacing: 1.0 });
    y = doc.y + 8;
    const indice = edicao.caps.map((k, i) => `${String(i + 1).padStart(2, '0')}    ${k.c.titulo}`).join('\n');
    const iw = 320;
    doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(12)
      .text(indice, (W - iw) / 2, y, { width: iw, align: 'left', lineGap: 5 });
    y = doc.y;
    if (edicao.capa && edicao.capa.pagina) {
      y = Math.max(y + 8, H - 58);
      doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
        .text(`Na capa: ${edicao.capa.pagina.titulo}`, M, y, { width: inner, align: 'center' });
    }

    const adicionar = () => {
      doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      estado.pagina += 1;
      cabecalho(doc, edicao, estado.pagina, fontes);
      rodapePagina(doc, estado.pagina, 0, fontes);
      doc.x = M;
      doc.y = 14 + CAB + 8;
    };

    // ---------------- capítulos e imóveis
    edicao.caps.forEach((k, iCap) => {
      adicionar();
      const c = k.c;
      doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
        .text(`${String(iCap + 1).padStart(2, '0')}  ·  ${c.chapeu}`.toUpperCase(), M, doc.y, { width: inner, characterSpacing: 0.7 });
      doc.moveDown(0.4);
      doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(28)
        .text(c.titulo, M, doc.y, { width: inner, lineGap: 2 });
      doc.moveDown(0.25);
      doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(13)
        .text(c.linhaFina, M, doc.y, { width: inner, lineGap: 3 });
      doc.moveDown(0.7);
      (c.paragrafos || []).forEach((p) => {
        doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(11)
          .text(p, M, doc.y, { width: inner, align: 'justify', lineGap: 3 });
        doc.moveDown(0.45);
      });
      if (c.citacao) {
        doc.moveDown(0.3);
        doc.moveTo(M, doc.y).lineTo(M + 36, doc.y).strokeColor(OURO).lineWidth(1).stroke();
        doc.moveDown(0.35);
        doc.fillColor(OURO_ESC).font(fontes.serifaI).fontSize(14)
          .text(c.citacao, M, doc.y, { width: inner, lineGap: 3 });
      }

      k.ims.forEach((x) => paginaImovel(doc, { adicionar, x, foto, qrs, base, fontes, inner, contato }));
    });

    if (edicao.blog && edicao.blog.length) {
      adicionar();
      doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
        .text('DO BLOG'.toUpperCase(), M, doc.y, { width: inner, characterSpacing: 0.8 });
      doc.moveDown(0.3);
      doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(26)
        .text('Leituras para a casa', M, doc.y, { width: inner });
      doc.moveDown(0.8);
      edicao.blog.forEach((a) => {
        doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(14).text(a.titulo || '', M, doc.y, { width: inner });
        if (a.resumo) {
          doc.fillColor(PEDRA).font(fontes.texto).fontSize(9.5)
            .text(String(a.resumo).slice(0, 220), M, doc.y + 2, { width: inner, lineGap: 2 });
        }
        if (a.slug) {
          doc.fillColor(OURO_ESC).font(fontes.texto).fontSize(8)
            .text(`${base}/blog/${a.slug}`, M, doc.y + 2, { width: inner, link: `${base}/blog/${a.slug}` });
        }
        doc.moveDown(0.9);
      });
    }

    // chamada Signature
    adicionar();
    doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
      .text('SELEÇÃO'.toUpperCase(), M, doc.y, { width: inner, characterSpacing: 0.8 });
    doc.moveDown(0.3);
    doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(26)
      .text('Para o que não se anuncia', M, doc.y, { width: inner });
    doc.moveDown(0.3);
    doc.fillColor(GRAFITE).font(fontes.serifaI).fontSize(14)
      .text(`${edicao.cliente} Signature`, M, doc.y, { width: inner });
    doc.moveDown(0.6);
    doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(11)
      .text(`Uma seleção de imóveis de alto padrão, apresentadas com poucas fotos e muita intenção. Conheça em ${base}/imoveis/signature.`, M, doc.y, { width: inner, align: 'justify', lineGap: 3 });

    // carta + contato
    adicionar();
    doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
      .text('CARTA DA EDIÇÃO'.toUpperCase(), M, doc.y, { width: inner, characterSpacing: 0.8 });
    doc.moveDown(0.3);
    doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(26)
      .text((edicao.carta && edicao.carta.titulo) || 'Carta da edição', M, doc.y, { width: inner });
    doc.moveDown(0.6);
    ((edicao.carta && edicao.carta.paragrafos) || []).forEach((p) => {
      doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(11)
        .text(p, M, doc.y, { width: inner, align: 'justify', lineGap: 3 });
      doc.moveDown(0.45);
    });
    doc.fillColor(PEDRA).font(fontes.serifaI).fontSize(12)
      .text(`Equipe ${edicao.cliente}`, M, doc.y, { width: inner });

    doc.moveDown(1.2);
    doc.moveTo(M, doc.y).lineTo(M + inner, doc.y).strokeColor(LINHA).lineWidth(0.8).stroke();
    doc.moveDown(0.8);
    if (logo) {
      try { doc.image(logo, M, doc.y, { fit: [130, 36] }); } catch { /* sem logo */ }
    }
    const yCont = logo ? doc.y + 44 : doc.y;
    doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(16)
      .text(contato.nome || edicao.cliente, M, yCont, { width: inner * 0.62 });
    const linhas = [];
    if (contato.creci) linhas.push(`CRECI ${contato.creci}`);
    if (contato.cnpj) linhas.push(`CNPJ ${contato.cnpj}`);
    if (contato.telefoneFmt) linhas.push(contato.telefoneFmt);
    if (contato.site) linhas.push(contato.site.replace(/^https:\/\//, ''));
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(9.5)
      .text(linhas.join('\n'), M, doc.y + 4, { width: inner * 0.62, lineGap: 2 });
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
      .text('Imobiliária de venda em Campinas, SP. Valores, áreas e condições conferidos na ficha do imóvel e sujeitos a alteração; confirme com o corretor antes de qualquer decisão. O endereço exato é informado pelo corretor.', M, doc.y + 10, { width: inner * 0.62, lineGap: 2 });

    const qrSite = qrs.get(`${base}/imoveis/revista`) || qrs.get(contato.whatsapp);
    if (qrSite) {
      const qx = W - M - 86;
      const qy = yCont;
      try { doc.image(qrSite, qx, qy, { fit: [80, 80] }); } catch { /* */ }
      doc.fillColor(PEDRA).font(fontes.texto).fontSize(7)
        .text('Abra a revista no celular', qx - 10, qy + 84, { width: 100, align: 'center' });
    }

    doc.end();
  });
}

function paginaImovel(doc, { adicionar, x, foto, qrs, base, fontes, inner }) {
  const im = x.imovel;
  const p = x.pagina;
  adicionar();
  const ids = idsFotosDoImovel(x, 2);
  const principal = foto(ids[0]);
  const secundaria = ids[1] ? foto(ids[1]) : null;
  const w = inner;
  const fotoH = secundaria ? 250 : 320;
  const x0 = M;
  let y = doc.y;
  if (secundaria) {
    const w1 = Math.round(w * 0.68);
    const gap = 8;
    const w2 = w - w1 - gap;
    desenharImagem(doc, principal, x0, y, w1, fotoH);
    desenharImagem(doc, secundaria, x0 + w1 + gap, y, w2, fotoH);
  } else {
    desenharImagem(doc, principal, x0, y, w, fotoH);
  }
  y += fotoH + 14;
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text(`${im.tipo}  ·  ${lugar(im)}`.toUpperCase(), x0, y, { width: w * 0.7, characterSpacing: 0.5 });
  doc.fillColor(PEDRA).font(fontes.textoM).fontSize(8)
    .text(im.codigo, x0, y, { width: w, align: 'right' });
  y = doc.y + 4;
  doc.fillColor(GRAFITE).font(fontes.serifaB).fontSize(22)
    .text(p.titulo, x0, y, { width: w * 0.72, lineGap: 1 });
  const yPreco = y;
  doc.fillColor(OURO_ESC).font(fontes.serifaB).fontSize(16)
    .text(im.valor ? reais(im.valor) : 'Valor sob consulta', x0 + w * 0.72, yPreco, { width: w * 0.28, align: 'right' });
  y = Math.max(doc.y, yPreco + 22) + 6;
  const sp = specs(im);
  if (sp.length) {
    doc.fillColor(PEDRA).font(fontes.texto).fontSize(9.5)
      .text(sp.join('   ·   '), x0, y, { width: w * 0.72 });
    y = doc.y + 8;
  }
  if (p.resumo) {
    doc.fillColor(GRAFITE).font(fontes.serifa).fontSize(11)
      .text(p.resumo, x0, y, { width: w * 0.72, lineGap: 3 });
    y = doc.y + 10;
  }
  const href = `${base}/imoveis/${p.slug}`;
  const qr = qrs.get(href);
  const qy = Math.min(y, A4[1] - 120);
  if (qr) {
    try { doc.image(qr, x0 + w - 78, qy, { fit: [72, 72] }); } catch { /* */ }
  }
  doc.fillColor(OURO_ESC).font(fontes.textoM).fontSize(8)
    .text('Ver a ficha completa', x0, qy + 16, { width: w * 0.7, link: href });
  doc.fillColor(PEDRA).font(fontes.texto).fontSize(8)
    .text(href.replace(/^https:\/\//, ''), x0, qy + 28, { width: w * 0.7, link: href });
}

// ------------------------------------------------------------------ cache e rotas
const memoria = new Map(); // chave -> { buf, em, origem }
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
  } catch { /* /tmp cheio ou só leitura */ }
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
  gerarPdf, obterPdf, servir, cron, contatoOficial, contarPaginas, idsFotosDoImovel, jpegDaFoto,
};
