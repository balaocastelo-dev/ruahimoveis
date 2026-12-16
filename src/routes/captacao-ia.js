// Captação de proprietários por IA e pareamento do WhatsApp QR. Só o painel autenticado.
const crypto = require('crypto');
const express = require('express');
const { one, audit } = require('../db');
const { falha, imovelPermitido } = require('../util');
const cap = require('../services/captacao-ia');
const qr = require('../services/captacao-ia-wa');

const r = express.Router();

function existe(id) {
  if (!one('SELECT id FROM imoveis WHERE id=?', id)) falha(404, 'Imóvel não encontrado.');
}

r.get('/imoveis/:id/captacao-ia', (req, res) => {
  existe(req.params.id);
  res.json(cap.painel(req.params.id));
});

r.post('/imoveis/:id/captacao-ia/disparar', async (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  const out = await cap.disparar(req.params.id, req.usuario, req.body && req.body.telefones);
  audit(req.usuario.id, 'captacao_ia.disparar', `imóvel ${req.params.id}: ${out.criados} número(s), ${out.enviados} registrado(s)`);
  res.json(out);
});

r.post('/imoveis/:id/captacao-ia/numeros/:nid/assumir', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(cap.assumir(req.params.id, req.params.nid, req.usuario));
});
r.post('/imoveis/:id/captacao-ia/numeros/:nid/retomar', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(cap.retomar(req.params.id, req.params.nid));
});
r.post('/imoveis/:id/captacao-ia/numeros/:nid/encerrar', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(cap.encerrar(req.params.id, req.params.nid, req.usuario));
});
r.post('/imoveis/:id/captacao-ia/numeros/:nid/mensagem', async (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(await cap.mensagemManual(req.params.id, req.params.nid, req.usuario, req.body && req.body.texto));
});

r.get('/captacao-ia/conexao', async (req, res) => {
  res.json({ ...(await qr.estadoAoVivo()), ia: cap.estadoIa() });
});
r.post('/captacao-ia/conexao', async (req, res) => {
  const cmd = req.body && req.body.comando === 'desconectar' ? 'desconectar' : 'conectar';
  res.json(await qr.pedirAoVivo(cmd));
});
r.get('/captacao-ia/numeros/:id', (req, res) => {
  res.json(cap.conversa(req.params.id));
});

const hits = new Map();
function tokenOk(header) {
  const esperado = process.env.CAPTACAO_IA_WEBHOOK_TOKEN || '';
  if (!esperado || !header) return false;
  const a = Buffer.from(String(header));
  const b = Buffer.from(esperado);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function normaliza(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.telefone && body.texto) return { telefone: body.telefone, texto: String(body.texto).slice(0, 4000), wa_id: body.wa_id || null, nome: body.nome || null };
  const data = body.data || body;
  const key = data.key || {};
  const msg = data.message || {};
  const texto = msg.conversation || (msg.extendedTextMessage && msg.extendedTextMessage.text) || data.text || '';
  const tel = String(key.remoteJid || '').split('@')[0];
  if (!tel || !texto || String(key.remoteJid || '').endsWith('@g.us')) return null;
  return { telefone: tel, texto: String(texto).slice(0, 4000), wa_id: key.id || null, nome: data.pushName || null };
}

const webhook = express.Router().post('/', express.json({ limit: '200kb' }), async (req, res) => {
  if (!process.env.CAPTACAO_IA_WEBHOOK_TOKEN) return res.status(503).json({ erro: 'Defina CAPTACAO_IA_WEBHOOK_TOKEN no ambiente do servidor. Nenhum segredo fica no código.' });
  const header = req.headers['x-captacao-token'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tokenOk(header)) return res.status(401).json({ erro: 'Token do webhook não confere.' });
  const agora = Date.now();
  const ip = req.ip || 'local';
  const h = (hits.get(ip) || []).filter((t) => agora - t < 60e3);
  h.push(agora); hits.set(ip, h);
  if (h.length > 60) return res.status(429).json({ erro: 'Muitas mensagens. Aguarde um minuto.' });
  const msg = normaliza(req.body);
  if (!msg) return res.status(400).json({ erro: 'Informe telefone e texto.' });
  const r = await qr.entrada(msg);
  res.json({ ok: true, vinculado: !!r.vinculado, tipo: r.tipo || null });
});

module.exports = r;
module.exports.api = r;
module.exports.webhook = webhook;
