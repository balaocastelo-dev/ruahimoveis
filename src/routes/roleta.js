// Roleta de leads: presença, filas por campanha e a rotina de repasse/arquivo.
const crypto = require('crypto');
const express = require('express');
const A = require('../auth');
const roleta = require('../services/roleta');
const { falha } = require('../util');

const api = express.Router();

api.get('/roleta', (req, res) => res.json(roleta.estado(req.usuario)));

api.post('/roleta/entrar', (req, res) => res.json(roleta.entrar(req.usuario)));
api.post('/roleta/sair', (req, res) => res.json(roleta.sair(req.usuario.id)));
api.post('/roleta/presenca', (req, res) => res.json(roleta.presenca(req.usuario.id)));

api.post('/roleta/corretores/:id/deslogar', (req, res) => {
  if (!A.veTudo(req.usuario)) falha(403, 'Só o administrativo tira corretor da roleta.');
  res.json(roleta.sair(parseInt(req.params.id, 10)));
});

api.put('/roleta/ordem', (req, res) => {
  if (!A.veTudo(req.usuario)) falha(403, 'Só o administrativo muda a ordem da roleta.');
  const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map((x) => parseInt(x, 10)).filter(Number.isFinite);
  if (!ids.length) falha(400, 'Informe a ordem dos corretores.');
  roleta.reordenar(ids);
  res.json({ ok: true });
});

api.post('/roleta/campanhas', (req, res) => {
  if (!A.veTudo(req.usuario)) falha(403, 'Só o administrativo cadastra campanha.');
  res.json(roleta.criarCampanha(req.body || {}));
});

api.put('/roleta/campanhas/:id', (req, res) => {
  if (!A.veTudo(req.usuario)) falha(403, 'Só o administrativo edita campanha.');
  res.json(roleta.salvarCampanha(parseInt(req.params.id, 10), req.body || {}));
});

const cron = express.Router();
function cronAutorizado(req) {
  const seg = process.env.CRON_SECRET;
  const veio = String(req.headers.authorization || '');
  const esperado = seg ? `Bearer ${seg}` : '';
  return !!seg && veio.length === esperado.length && crypto.timingSafeEqual(Buffer.from(veio), Buffer.from(esperado));
}
cron.get('/roleta', (req, res) => {
  if (!cronAutorizado(req)) return res.status(401).json({ erro: 'não autorizado' });
  res.json({ ok: true, ...roleta.manutencao() });
});

module.exports = { api, cron };
