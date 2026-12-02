// Tratamento automático das fotos novas da carteira (marca da casa no canto inferior direito).
//
// Toda foto nova da pasta "Fotos" entra na fila sozinha: um gatilho no banco (sql/fotos-marca.sql) marca
// arquivos.marca_status = 'pendente' em qualquer caminho de entrada (upload na ficha, mídia do WhatsApp, script,
// API). Fotos antigas ficam com marca_status NULL e nunca são tocadas.
//
// Quem trata é o robô "marca-house" no servidor da imobiliária (ProLiant): ele pede a fila aqui, baixa a foto
// original, tira a marca d'água de origem quando reconhece uma, aplica o logo da casa no canto inferior direito,
// guarda a foto no servidor de fotos e devolve o endereço novo. A foto original continua guardada (marca_origem).
//
// Fica fora de /api: o robô não tem sessão, entra com a chave própria (hash em config.marca_chave_hash).
const express = require('express');
const crypto = require('crypto');
const A = require('../auth');
const { one, all, run, getConfig, audit, PG } = require('../db');

const BASE_PADRAO = 'https://house-fotos.tailb0ecdc.ts.net';
const ESPERA_SEG = 60;        // espera o lote de fotos do imóvel terminar de chegar antes de tratar
const TRAVA_MIN = 15;         // foto presa em "processando" volta para a fila depois disso
const MAX_TENTATIVAS = 3;

const base = () => String(getConfig('marca_fotos_base') || BASE_PADRAO).replace(/\/+$/, '');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Endereço que o robô pode gravar: só o servidor de fotos da casa, no formato <CÓDIGO>/a<id>.jpg?origem=house. */
function urlTratadaOk(url, codigo, id) {
  const re = new RegExp(`^${esc(base())}/([A-Z]{2}\\d{4,8})/a(\\d{1,10})\\.jpg\\?origem=house$`);
  const m = re.exec(String(url || ''));
  return !!m && m[1] === String(codigo) && Number(m[2]) === Number(id);
}

const chaveConfere = (k) => {
  const h = getConfig('marca_chave_hash');
  if (!h || !k) return false;
  const a = Buffer.from(A.sha256(String(k))), b = Buffer.from(h);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const r = express.Router();
r.use(express.json({ limit: '256kb' }));
r.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!PG) return res.status(503).json({ erro: 'Tratamento automático de fotos só funciona com o banco online.' });
  if (!chaveConfere(req.headers['x-marca-chave'])) return res.status(401).json({ erro: 'Chave do robô de fotos inválida.' });
  next();
});

r.get('/ping', (req, res) => {
  const n = one("SELECT count(*) FILTER (WHERE marca_status='pendente') AS pendentes, count(*) FILTER (WHERE marca_status='processando') AS processando, count(*) FILTER (WHERE marca_status='erro') AS erros FROM arquivos WHERE marca_status IS NOT NULL");
  res.json({ ok: true, base: base(), ...n });
});

// Pega o próximo imóvel com fotos prontas para tratar (todas as pendentes dele de uma vez: a detecção da marca
// d'água compara as fotos entre si). Só entra imóvel cuja última foto chegou há mais de ESPERA_SEG segundos.
r.post('/fila', (req, res) => {
  const livre = `(a.marca_status='pendente' OR (a.marca_status='processando' AND a.marca_em < now() - interval '${TRAVA_MIN} minutes'))`;
  const alvo = one(`SELECT a.imovel_id FROM arquivos a WHERE ${livre} GROUP BY a.imovel_id
    HAVING max(a.marca_pedido_em) < now() - interval '${ESPERA_SEG} seconds' ORDER BY min(a.marca_pedido_em) LIMIT 1`);
  if (!alvo) return res.json({ vazia: true });
  const fotos = all(`UPDATE arquivos a SET marca_status='processando', marca_em=now() WHERE a.imovel_id=? AND ${livre}
    RETURNING a.id, a.nome, a.mime, a.url_externa`, alvo.imovel_id);
  const im = one('SELECT codigo FROM imoveis WHERE id=?', alvo.imovel_id);
  if (!im) { run("UPDATE arquivos SET marca_status='erro', marca_info='imóvel não existe' WHERE imovel_id=? AND marca_status='processando'", alvo.imovel_id); return res.json({ vazia: true }); }
  // fotos do mesmo imóvel já tratadas antes: a original delas ajuda a reconhecer a marca d'água repetida
  const refs = all(`SELECT id, marca_origem FROM arquivos WHERE imovel_id=? AND categoria='Fotos' AND marca_status='ok' ORDER BY id LIMIT 12`, alvo.imovel_id);
  const fonte = (id, url) => (/^https?:\/\//i.test(url || '') ? { url } : { banco: true, id });
  res.json({
    imovel_id: alvo.imovel_id, codigo: im.codigo, base: base(),
    fotos: fotos.sort((x, y) => x.id - y.id).map((f) => ({ id: f.id, nome: f.nome, mime: f.mime, ...fonte(f.id, f.url_externa) })),
    referencias: refs.map((f) => (f.marca_origem === 'db' ? { id: f.id, banco: true } : { id: f.id, url: f.marca_origem })).filter((f) => f.banco || /^https?:\/\//i.test(f.url || '')),
  });
});

// Foto original guardada no banco (upload pela ficha/WhatsApp). Só de foto que está ou esteve na fila.
r.get('/original/:id', (req, res) => {
  if (!/^\d{1,10}$/.test(req.params.id)) return res.sendStatus(404);
  const f = one("SELECT id, mime FROM arquivos WHERE id=? AND categoria='Fotos' AND marca_status IS NOT NULL", Number(req.params.id));
  const d = f && one('SELECT dados FROM arquivos_dados WHERE arquivo_id=?', f.id);
  if (!d || !d.dados) return res.sendStatus(404);
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.end(d.dados);
});

r.post('/concluir', (req, res) => {
  const b = req.body || {};
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erro: 'id inválido' });
  const f = one("SELECT a.id, a.imovel_id, a.marca_status, i.codigo FROM arquivos a JOIN imoveis i ON i.id=a.imovel_id WHERE a.id=?", id);
  if (!f) return res.status(404).json({ erro: 'foto não existe mais' });
  if (f.marca_status !== 'processando') return res.status(409).json({ erro: `foto não está em processamento (${f.marca_status})` });
  const info = b.info ? JSON.stringify(b.info).slice(0, 2000) : null;
  if (b.status === 'ok') {
    if (!urlTratadaOk(b.url, f.codigo, id)) return res.status(400).json({ erro: 'endereço da foto tratada fora do padrão' });
    run(`UPDATE arquivos SET marca_origem=coalesce(marca_origem, coalesce(url_externa,'db')), url_externa=?, mime='image/jpeg',
      marca_status='ok', marca_em=now(), marca_info=? WHERE id=? AND marca_status='processando'`, b.url, info, id);
    return res.json({ ok: true });
  }
  const erro = String(b.erro || 'falha sem detalhe').slice(0, 500);
  run(`UPDATE arquivos SET marca_tentativas=marca_tentativas+1,
      marca_status=CASE WHEN marca_tentativas+1 >= ${MAX_TENTATIVAS} THEN 'erro' ELSE 'pendente' END,
      marca_pedido_em=now(), marca_info=? WHERE id=? AND marca_status='processando'`, JSON.stringify({ erro }), id);
  const agora = one('SELECT marca_status FROM arquivos WHERE id=?', id);
  if (agora && agora.marca_status === 'erro') audit(null, 'foto_marca_erro', `${f.codigo} · arquivo ${id} · ${erro}`);
  res.json({ ok: true, status: agora && agora.marca_status });
});

module.exports = r;
module.exports.urlTratadaOk = urlTratadaOk;
