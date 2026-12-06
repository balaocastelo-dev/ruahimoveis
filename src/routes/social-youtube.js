// Redes e publicações · YouTube Shorts (#/redes/contas): conectar o canal, ligar/desligar, fila e o robô.
//
//   api (logado)   GET  /api/social/youtube              situação, ajustes, fila
//                  PUT  /api/social/youtube              { ligado, por_dia, privacidade } (gestor)
//                  GET  /api/social/youtube/conectar     link do Google para conectar o canal (gestor)
//                  GET  /api/social/youtube/roteiro/:cod prévia do roteiro (?estilo=)
//                  POST /api/social/youtube/videos       { codigo, estilo } põe um imóvel na fila (gestor)
//   publico        GET  /redes/retorno-youtube           volta do Google
//                  GET  /social-video/status             chaves? canal? ligado? (sem dados sensíveis)
//                  POST /social-video/fila               o robô (GitHub Actions) pega trabalho   [x-youtube-robo]
//                  POST /social-video/:id/resultado      o robô devolve o resultado               [x-youtube-robo]
const express = require('express');
const A = require('../auth');
const { audit } = require('../db');
const { falha } = require('../util');
const Y = require('../social/redes/youtube');
const R = require('../social/redes');
const { roteiro } = require('../video/roteiro');

const api = express.Router();
const gestor = A.exigePerfil('adm', 'gestor');

api.get('/social/youtube', (req, res) => res.json(Y.situacao()));
api.put('/social/youtube', gestor, (req, res) => {
  const a = Y.salvaAjustes(req.body || {});
  audit(req.usuario.id, 'social_youtube_ajustes', JSON.stringify(a));
  res.json(Y.situacao());
});
api.get('/social/youtube/conectar', gestor, (req, res) => {
  if (R.disponivel().demonstracao) falha(400, 'Esta é uma imobiliária de demonstração: as contas de verdade não são ligadas aqui.');
  if (!Y.disponivel()) falha(400, 'O projeto do Google ainda não foi configurado (YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET).');
  res.json({ url: Y.link(req.usuario.id) });
});
api.get('/social/youtube/roteiro/:codigo', async (req, res) => {
  const x = await require('../portal/fonte').porCodigo(String(req.params.codigo)).catch(() => null);
  if (!x) falha(404, 'Imóvel fora do portal.');
  res.json(roteiro(x.imovel, req.query.estilo || 0));
});
api.post('/social/youtube/videos', gestor, async (req, res) => {
  const codigo = String((req.body || {}).codigo || '').trim().toUpperCase();
  const x = await require('../portal/fonte').porCodigo(codigo).catch(() => null);
  if (!x) falha(404, 'Imóvel fora do portal.');
  const v = Y.enfileirar(codigo, { estilo: (req.body || {}).estilo, motivo: 'manual' });
  if (!v) falha(400, 'Esse imóvel já tem um Short na fila ou publicado.');
  audit(req.usuario.id, 'social_youtube_fila', `${codigo} ${v.estilo}`);
  res.json(v);
});

const publico = express.Router();
publico.get('/redes/retorno-youtube', async (req, res) => {
  const volta = (msg) => res.redirect(`/#/redes/contas?${new URLSearchParams({ conexao: msg })}`);
  const u = A.usuarioDaSessao(req);
  if (!u || !['adm', 'gestor'].includes(u.perfil)) return volta('Entre como administrador ou gestor para conectar o YouTube.');
  if (req.query.error) return volta('Conexão cancelada no Google.');
  if (!Y.confereEstado(req.query.state, u.id)) return volta('O pedido de conexão expirou. Tente de novo.');
  try {
    const r = await Y.voltar(String(req.query.code || ''), u.id);
    audit(u.id, 'social_conectou', `youtube ${JSON.stringify(r)}`);
    volta('ok');
  } catch (e) { volta(e.message); }
});
// situação pública, sem dados sensíveis: só diz se as chaves existem, se há canal e se está ligado
publico.get('/social-video/status', (req, res) => {
  const y = Y.situacao();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ credenciais: y.disponivel, canal_conectado: !!y.conta, ligado: y.ajustes.ligado, robo_token: y.robo });
});
const robo = (req, res, next) => (Y.confereRobo(req.headers['x-youtube-robo']) ? next() : res.status(401).json({ erro: 'não autorizado' }));
publico.post('/social-video/fila', express.json(), robo, async (req, res) => {
  try { res.json(await Y.paraRobo((req.body || {}).max)); } catch (e) { res.status(502).json({ erro: e.message }); }
});
publico.post('/social-video/:id/resultado', express.json(), robo, (req, res) => {
  const v = Y.resultado(req.params.id, req.body || {});
  if (!v) return res.status(404).json({ erro: 'vídeo não encontrado' });
  res.json({ ok: true, status: v.status });
});

module.exports = { api, publico };
