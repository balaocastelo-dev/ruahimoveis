// Prévia pública de um imóvel para o HTML inicial (WhatsApp e redes não executam JavaScript).
//
// Usada nas rotas internas do painel (/painel/imovel/:ref) e no link de assinatura (/assinar/:token).
// O corpo da página continua sendo o do corretor ou do signatário. O <head> só leva o que já é público:
// foto de capa, tipo, bairro/cidade, preço e a URL pública. Nunca dono, telefone, chaves ou rua.
const fs = require('fs');
const path = require('path');
const { one } = require('./db');
const og = require('./og');
const cfg = require('./config');

const CAMPOS = `id, codigo, tipo, status, bairro, cidade, quartos, suites, vagas, area_util, area_total, valor, finalidade, valor_locacao`;
const CAMPOS_MIN = `id, codigo, tipo, status, bairro, cidade, quartos, suites, vagas, area_util, area_total, valor`;

function lerImovel(where, param) {
  try {
    return one(`SELECT ${CAMPOS} FROM imoveis WHERE ${where}`, param);
  } catch (e) {
    const msg = String((e && e.message) || '');
    if (!/no such column|does not exist/i.test(msg)) throw e;
    return one(`SELECT ${CAMPOS_MIN} FROM imoveis WHERE ${where}`, param);
  }
}

/** Por id numérico ou código (CA0036). Só colunas que podem aparecer na prévia. */
function fichaPorRef(ref) {
  const s = String(ref || '').trim();
  if (!s || s.length > 32) return null;
  if (/^\d{1,9}$/.test(s)) return lerImovel('id=?', Number(s));
  if (/^[A-Za-z0-9-]{2,20}$/.test(s)) return lerImovel('codigo=?', s.toUpperCase());
  return null;
}

/** Imóvel ligado a um link de assinatura. Cancelado não devolve ficha. Sem nome, CPF ou texto do contrato. */
function fichaPorAssinatura(token) {
  const tok = String(token || '');
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(tok)) return null;
  let a = null;
  try { a = one('SELECT imovel_id, status FROM assinaturas WHERE token=?', tok); }
  catch { return null; }
  if (!a || a.status === 'cancelado') return null;
  return lerImovel('id=?', a.imovel_id);
}

function capaPropria(imovelId) {
  try {
    return one(`SELECT id, nome, mime, tamanho, caminho_local, url_externa FROM arquivos
      WHERE imovel_id=? AND categoria='Fotos' AND (mime LIKE 'image/%' OR (url_externa IS NOT NULL AND url_externa != ''))
      ORDER BY id LIMIT 1`, imovelId);
  } catch {
    return one(`SELECT id, nome, mime, tamanho, caminho_local FROM arquivos
      WHERE imovel_id=? AND categoria='Fotos' AND mime LIKE 'image/%' ORDER BY id LIMIT 1`, imovelId);
  }
}

function abaSegura(aba) {
  const s = String(aba || '');
  return /^[a-z0-9-]{1,24}$/.test(s) ? s : '';
}

function scriptDoPainel(ficha, aba) {
  if (!ficha) return '';
  const hash = `#/imoveis/${Number(ficha.id)}${aba ? `/${aba}` : ''}`;
  return `<script>if(!location.hash||location.hash.length<3)location.hash=${JSON.stringify(hash)};</script>`;
}

function marcaAbsoluta(req) {
  const origem = og.origemPublica(req);
  const marca = og.imagemMarca();
  return {
    origem,
    url: og.absoluta(origem, marca.caminho),
    tipo: marca.tipo,
    largura: marca.largura,
    altura: marca.altura,
  };
}

/**
 * URL da prévia. Imóvel publicado aponta para a página pública (/imoveis/código, que redireciona ao endereço canônico).
 * Sem página pública, a URL é a própria rota compartilhada — o clique do corretor continua no painel.
 */
function urlDoImovel(req, ficha, fallback) {
  const origem = og.origemPublica(req);
  if (ficha && ficha.status === 'publicado' && ficha.codigo && origem) {
    return `${origem}/imoveis/${encodeURIComponent(ficha.codigo)}`;
  }
  return fallback || origem;
}

function imagemDoImovel(req, ficha, rotaCapa) {
  const origem = og.origemPublica(req);
  const foto = ficha && capaPropria(ficha.id);
  if (foto && origem) {
    return {
      url: `${origem}${rotaCapa}`,
      tipo: 'image/jpeg',
      largura: 1200,
      altura: 630,
    };
  }
  const m = marcaAbsoluta(req);
  return { url: m.url, tipo: m.tipo, largura: m.largura, altura: m.altura };
}

function htmlComMarca(html, req, { titulo, descricao, url, imagem, tipo, largura, altura, robots, extra, tipoOg }) {
  const tags = og.tagsPagina({
    site: cfg.CLIENTE_NOME,
    tipo: tipoOg || 'website',
    titulo,
    descricao,
    url,
    imagem,
    tipoImagem: tipo,
    largura,
    altura,
  });
  return og.injetarHead(html, { titulo, descricao, url, tags, robots, extra });
}

function paginaGenerica(req, html, { titulo, descricao, caminho, robots }) {
  const m = marcaAbsoluta(req);
  const url = `${m.origem}${caminho}`;
  return htmlComMarca(html, req, {
    titulo, descricao, url, imagem: m.url, tipo: m.tipo, largura: m.largura, altura: m.altura, robots,
  });
}

function paginaDoImovel(req, html, ficha, { caminho, rotaCapa, robots, aba, tipoOg }) {
  const origem = og.origemPublica(req);
  const social = og.socialDeImovel(ficha);
  const img = imagemDoImovel(req, ficha, rotaCapa);
  const url = urlDoImovel(req, ficha, origem ? `${origem}${caminho}` : caminho);
  return htmlComMarca(html, req, {
    titulo: social.titulo || `Imóvel · ${cfg.CLIENTE_NOME}`,
    descricao: social.descricao || `Imóvel da ${cfg.CLIENTE_NOME}.`,
    url,
    imagem: img.url,
    tipo: img.tipo,
    largura: img.largura,
    altura: img.altura,
    robots,
    extra: scriptDoPainel(ficha, aba),
    tipoOg,
  });
}

const HTML_PAINEL = () => fs.readFileSync(path.join(__dirname, '..', 'public', 'app.html'), 'utf8');
const HTML_ASSINAR = () => fs.readFileSync(path.join(__dirname, '..', 'public', 'assinar.html'), 'utf8');

function temaNoHtml(html) {
  if (!cfg.TEMA) return html;
  return html.replace('href="/favicon.ico"', 'href="/favicon.ico?v=2"').replace('href="/icon.svg"', 'href="/icon.svg?v=2"').replace('href="/apple-touch-icon.png"', 'href="/apple-touch-icon.png?v=2"');
}

function enviarHtml(res, html, { noindex = true } = {}) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', noindex ? 'noindex, nofollow' : 'index, follow');
  res.type('html').send(html);
}

function tituloPainel() {
  return `${cfg.CLIENTE_NOME} · área da equipe`;
}
function descricaoPainel() {
  return `Painel da ${cfg.CLIENTE_NOME}: carteira de imóveis, clientes e atendimento.`;
}

function servirPainel(req, res) {
  const base = temaNoHtml(HTML_PAINEL());
  const ref = req.params && req.params.ref;
  const aba = abaSegura(req.params && req.params.aba);
  if (ref) {
    const ficha = fichaPorRef(ref);
    const caminho = `/painel/imovel/${encodeURIComponent(String(ref))}${aba ? `/${aba}` : ''}`;
    const rotaCapa = `/painel/imovel/${encodeURIComponent(String(ref))}/og.jpg`;
    if (ficha) {
      return enviarHtml(res, paginaDoImovel(req, base, ficha, { caminho, rotaCapa, robots: 'noindex, nofollow', aba }));
    }
  }
  const html = paginaGenerica(req, base, {
    titulo: tituloPainel(),
    descricao: descricaoPainel(),
    caminho: '/entrar',
    robots: 'noindex, nofollow',
  });
  enviarHtml(res, html);
}

function servirAssinatura(req, res) {
  const base = HTML_ASSINAR();
  const ficha = fichaPorAssinatura(req.params.token);
  const tok = encodeURIComponent(String(req.params.token || ''));
  if (!ficha) {
    return enviarHtml(res, paginaGenerica(req, base, {
      titulo: `Assinatura · ${cfg.CLIENTE_NOME}`,
      descricao: `Documento da ${cfg.CLIENTE_NOME}.`,
      caminho: `/assinar/${tok}`,
      robots: 'noindex, nofollow',
    }));
  }
  enviarHtml(res, paginaDoImovel(req, base, ficha, {
    caminho: `/assinar/${tok}`,
    rotaCapa: `/assinar/${tok}/og.jpg`,
    robots: 'noindex, nofollow',
  }));
}

async function servirCapa(req, res, ficha) {
  const marca = og.imagemMarca().caminho;
  if (!ficha) {
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, marca);
  }
  const foto = capaPropria(ficha.id);
  if (!foto) return res.redirect(302, marca);
  const local = require('./services/conteudo').ler(foto);
  if (local) return og.responderBuffer(res, local, { publico: true, chave: `painel:${foto.id}:${foto.tamanho || local.length}`, capa: true });
  if (foto.url_externa) {
    try {
      const { urlFotoExterna } = require('./portal/fotos-origem');
      const url = urlFotoExterna(foto.url_externa);
      if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) throw new Error('url');
      const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(String(r.status));
      const buf = Buffer.from(await r.arrayBuffer());
      return og.responderBuffer(res, buf, { publico: true, chave: `painel:${foto.id}:${buf.length}`, capa: true });
    } catch { /* cai na marca */ }
  }
  return res.redirect(302, marca);
}

let jpegMarca;
async function jpegDaMarca() {
  if (jpegMarca) return jpegMarca;
  const marca = og.imagemMarca();
  if (marca.caminho.startsWith('/') && marca.caminho !== '/og.jpg') {
    const arq = path.join(__dirname, '..', 'public', marca.caminho.split('?')[0]);
    if (fs.existsSync(arq)) {
      try {
        const pronto = await og.jpegCapa(fs.readFileSync(arq));
        if (pronto && pronto.buffer) { jpegMarca = pronto.buffer; return jpegMarca; }
      } catch { /* cai no desenho */ }
    }
  }
  const nome = String(cfg.CLIENTE_NOME || 'Imóveis').slice(0, 42);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#1c2430"/>
    <rect x="80" y="80" width="1040" height="470" fill="none" stroke="#c4a574" stroke-width="2"/>
    <text x="600" y="300" text-anchor="middle" fill="#f7f1e8" font-family="Georgia, serif" font-size="64">${nome.replace(/[<>&]/g, '')}</text>
    <text x="600" y="370" text-anchor="middle" fill="#c4a574" font-family="Georgia, serif" font-size="28">Imóveis</text>
  </svg>`;
  const pronto = await og.jpegCapa(Buffer.from(svg));
  jpegMarca = pronto.buffer;
  return jpegMarca;
}

async function servirOgPadrao(req, res) {
  try {
    const buf = await jpegDaMarca();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  } catch (e) {
    console.error('[og]', e.message);
    res.setHeader('Cache-Control', 'no-store');
    res.sendStatus(404);
  }
}

module.exports = {
  fichaPorRef, fichaPorAssinatura, capaPropria, servirPainel, servirAssinatura, servirCapa, servirOgPadrao,
  tituloPainel, descricaoPainel, paginaGenerica, marcaAbsoluta,
};
