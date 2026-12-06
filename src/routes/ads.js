// Google Ads (#/imoveis/<id> · "Anunciar no Google"): o anúncio de 1 clique de um imóvel.
//
//   api (logado)  GET  /api/ads/estado                     conectado? o que falta?
//                 GET  /api/ads/imoveis/:id/previa         monta campanha, palavras, negativas, RSA, raio e orçamento
//                 POST /api/ads/imoveis/:id/criar          cria no Google Ads, SEMPRE pausada (nunca ativa, nunca gasta)
//                 GET  /api/ads/imoveis/:id/csv            CSV para importar no Google Ads Editor (funciona sem a API)
//                 GET  /api/ads/imoveis/:id/historico      o que já foi criado/exportado deste imóvel
//                 GET  /api/ads/conectar · POST /api/ads/desconectar   (adm/gestor) OAuth do Google Ads
//   publico       GET  /ads/retorno/google                 volta do Google ao conectar
// Só imóveis no ar no portal (a URL final é a página pública) e com dados bons. O texto usa só a ficha
// pública: nunca rua, número, unidade, CEP, coordenadas nem dados do proprietário.
const express = require('express');
const A = require('../auth');
const { one, all, run, audit } = require('../db');
const { falha, imovelPermitido } = require('../util');
const G = require('../ads/gerador');
const API = require('../ads/googleads');

const api = express.Router();
const publico = express.Router();
const gestor = A.exigePerfil('adm', 'gestor');

function opcoes(src) {
  const o = {};
  if (src.negocio) o.negocio = String(src.negocio) === 'locacao' ? 'locacao' : 'venda';
  for (const [k, q] of [['orcamento', 'orcamento'], ['cpcMax', 'cpcMax'], ['raioKm', 'raioKm']]) if (src[q] !== undefined && src[q] !== '') o[k] = Number(String(src[q]).replace(',', '.'));
  if (Array.isArray(src.titulos)) o.titulos = src.titulos.map(String).slice(0, 15);
  if (Array.isArray(src.descricoes)) o.descricoes = src.descricoes.map(String).slice(0, 4);
  return o;
}
async function montar(req, src) {
  const im = imovelPermitido(req.usuario, Number(req.params.id));
  const x = await require('../portal/fonte').porCodigo(String(im.codigo).toUpperCase());
  if (!x) falha(409, 'Este imóvel não está no ar no portal. Para anunciar, ele precisa estar publicado e com foto própria, porque o anúncio leva para a página pública dele.');
  const base = require('../portal/paginas').urlBase(req);
  // Signature com valor oculto no portal: o anúncio também não mostra preço
  const semPreco = require('../social/conteudo').ehSignature(x.imovel) && require('../tenant').signatureOcultarValor();
  const a = G.gerar(x.imovel, x.pagina, base, { ...opcoes(src), semPreco });
  return { im, a, titulo: x.pagina.titulo, foto: x.imovel.fotos && x.imovel.fotos[0] ? `/imoveis/foto/${x.imovel.fotos[0]}` : null };
}
const historico = (id) => all('SELECT id, codigo, negocio, campanha_nome, conta, campanha_id, status, orcamento_diario, cpc_max, erro, criado_em FROM ads_anuncios WHERE imovel_id=? ORDER BY id DESC LIMIT 20', id);
function registra(im, a, u, status, extra = {}) {
  try {
    run(`INSERT INTO ads_anuncios(imovel_id,codigo,negocio,campanha_nome,conta,campanha_id,status,orcamento_diario,cpc_max,dados,erro,criado_por)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, im.id, im.codigo, a.negocio, a.campanha, extra.conta || API.estado().conta, extra.campanhaId || null, status,
    a.orcamentoDiario, a.cpcMax, JSON.stringify({ urlFinal: a.urlFinal, titulos: a.titulos, descricoes: a.descricoes, palavras: a.palavras, negativas: a.negativas, geo: a.geo, recursos: extra.recursos || null }), extra.erro || null, u.id);
  } catch (e) { console.error('[ads] histórico', e.message); }
}

api.get('/ads/estado', (req, res) => res.json(API.estado()));

api.get('/ads/imoveis/:id/previa', async (req, res) => {
  const { im, a, titulo, foto } = await montar(req, req.query);
  res.json({ anuncio: a, texto: G.textoPronto(a), titulo, foto, estado: API.estado(), historico: historico(im.id), limites: G.LIMITE });
});

api.post('/ads/imoveis/:id/criar', async (req, res) => {
  const { im, a } = await montar(req, req.body || {});
  if (a.problemas.length) falha(422, a.problemas.join(' '));
  if (a.erros.length) falha(422, a.erros.join(' '));
  try {
    const r = await API.criarPausada(a);
    registra(im, a, req.usuario, r.status === 'PAUSED' ? 'pausada' : String(r.status).toLowerCase(), { campanhaId: r.campanhaId, conta: r.conta, recursos: { campanha: r.campanha, grupo: r.grupo, anuncio: r.anuncio } });
    audit(req.usuario.id, 'ads_criou_pausada', `${im.codigo} campanha ${r.campanhaId}`);
    res.json({ ok: true, ...r, historico: historico(im.id) });
  } catch (e) {
    if (e.status !== 409) registra(im, a, req.usuario, 'erro', { erro: String(e.message).slice(0, 500) });
    falha(e.status === 409 ? 409 : 502, `Google Ads: ${e.message}`);
  }
});

api.get('/ads/imoveis/:id/csv', async (req, res) => {
  const { im, a } = await montar(req, req.query);
  if (a.problemas.length) falha(422, a.problemas.join(' '));
  registra(im, a, req.usuario, 'exportado');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="google-ads-${String(im.codigo).toLowerCase()}.csv"`);
  res.send(G.csvEditor(a));
});

api.get('/ads/imoveis/:id/historico', (req, res) => { const im = imovelPermitido(req.usuario, Number(req.params.id)); res.json({ historico: historico(im.id) }); });

api.get('/ads/conectar', gestor, (req, res) => {
  const e = API.estado();
  if (!e.appPronto) return res.status(409).json({ erro: `Falta configurar no servidor: ${e.faltam.join('; ')}.`, estado: e });
  res.json({ url: API.linkConectar(req.usuario.id) });
});
api.post('/ads/desconectar', A.exigePerfil('adm'), (req, res) => { API.desconectar(); audit(req.usuario.id, 'ads_desconectou', ''); res.json({ ok: true }); });

publico.get('/ads/retorno/google', async (req, res) => {
  const volta = (msg) => res.redirect(`/#/imoveis?${new URLSearchParams({ ads: msg })}`);
  const u = A.usuarioDaSessao(req);
  if (!u || !['adm', 'gestor'].includes(u.perfil)) return volta('Entre como administrador ou gestor para conectar o Google Ads.');
  if (req.query.error) return volta('Conexão cancelada no Google.');
  if (!API.confereEstado(req.query.state, u.id)) return volta('O pedido de conexão expirou. Tente de novo.');
  try { await API.retornoOAuth(String(req.query.code || ''), u); audit(u.id, 'ads_conectou', API.estado().conta); volta('Google Ads conectado.'); } catch (e) { volta(e.message); }
});

module.exports = { api, publico };
