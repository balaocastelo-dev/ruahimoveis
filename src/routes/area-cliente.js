// Área do cliente (pública, sessão própria) e a tela do administrativo.
// Montada antes do login dos corretores. Sem as tabelas, responde em preparação e não derruba o portal.
const express = require('express');
const multer = require('multer');
const A = require('../auth');
const cfg = require('../config');
const paginas = require('../portal/paginas');
const storage = require('../area-cliente/storage');
const S = require('../area-cliente/servico');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 20, fieldNameSize: 100, fieldSize: 20000, parts: 30 },
});

function comArquivo(req, res, next) {
  upload.single('arquivo')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'Arquivo grande demais (limite de 15 MB).' });
    return res.status(400).json({ erro: 'Não foi possível ler o arquivo.' });
  });
}

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const pag = express.Router();
pag.get('/area-do-cliente', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.slice(0, 200) : '';
  const pronto = S.disponivel();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const corpo = `<section class="ac" id="area-cliente" data-disponivel="${pronto ? '1' : '0'}" data-token="${pronto ? esc(token) : ''}">
    ${pronto ? '<p class="ac-espera">Carregando a área do cliente…</p>' : `<header class="ac-cab"><p class="ac-kicker">Área do cliente</p><h1>Em preparação</h1></header><p>${esc(S.MSG_PREPARO)}</p>`}
  </section>
  ${pronto ? '<script src="/area-cliente.js" defer></script>' : ''}`;
  const html = paginas.casca(req, {
    titulo: `Área do cliente · ${cfg.CLIENTE_NOME}`,
    descricao: 'Área do cliente: envie documentos, acompanhe imóveis, contratos, extratos e boletos.',
    caminho: '/area-do-cliente',
    semIndice: true,
    classe: 'p-area',
    folhaExtra: '<link rel="stylesheet" href="/portal-assets/area-cliente.css">',
    corpo,
  });
  res.status(200);
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.type('html').send(html);
});

const pub = express.Router();
pub.use((req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });

pub.get('/eu', (req, res) => {
  if (!S.disponivel()) return res.json({ disponivel: false, cliente: null, mensagem: S.MSG_PREPARO });
  const c = S.clienteDaSessao(req);
  res.json({ disponivel: true, cliente: c ? S.publico(c) : null });
});

pub.post('/login', (req, res) => {
  if (!S.disponivel()) return res.status(503).json({ erro: S.MSG_PREPARO });
  const { email, senha } = req.body || {};
  const r = S.entrar(email, senha, req.ip);
  S.setCookie(res, r.token);
  res.json({ ok: true, cliente: r.cliente });
});

pub.post('/logout', (req, res) => {
  if (S.disponivel()) S.encerrarSessao(req);
  S.limparCookie(res);
  res.json({ ok: true });
});

pub.post('/definir-senha', (req, res) => {
  if (!S.disponivel()) return res.status(503).json({ erro: S.MSG_PREPARO });
  const { token, senha } = req.body || {};
  const chave = `cliente-link|${req.ip}`;
  if (!A.podeTentar(chave)) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.' });
  try {
    const r = S.definirSenha(token, senha);
    A.limpaFalhas(chave);
    S.setCookie(res, r.token);
    res.json({ ok: true, cliente: r.cliente });
  } catch (e) {
    if (e.status === 400) A.registraFalha(chave);
    throw e;
  }
});

pub.post('/esqueci', (req, res) => {
  S.pedirNovaSenha((req.body || {}).email);
  res.json({ ok: true, mensagem: 'Se este e-mail estiver cadastrado, a imobiliária gera um novo link de acesso. Não há envio automático de e-mail: peça o link no atendimento.' });
});

function exigeCliente(req, res, next) {
  if (!S.disponivel()) return res.status(503).json({ erro: S.MSG_PREPARO });
  const c = S.clienteDaSessao(req);
  if (!c) return res.status(401).json({ erro: 'Entre novamente na área do cliente.' });
  req.cliente = c;
  next();
}

pub.get('/painel', exigeCliente, (req, res) => res.json(S.painel(req.cliente)));
pub.post('/imoveis', exigeCliente, (req, res) => res.json(S.cadastrarImovel(req.cliente, req.body || {})));
pub.post('/documentos', exigeCliente, comArquivo, async (req, res) => {
  res.json(await S.enviarDocumento(req.cliente, req.file, req.body || {}));
});
pub.get('/documentos/:id/link', exigeCliente, async (req, res) => {
  res.json(await S.linkDocumento(req.cliente.id, req.params.id, paginas.urlBase(req)));
});
pub.post('/chamados', exigeCliente, (req, res) => res.json(S.abrirChamado(req.cliente, req.body || {})));

pub.get('/arquivo', (req, res) => {
  const arq = storage.lerMemoria(req.query.t);
  if (!arq) return res.status(404).type('text').send('Link expirado ou inválido.');
  res.setHeader('Content-Type', arq.mime);
  res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(arq.buffer);
});

const adm = express.Router();
adm.use(A.exigePerfil('adm', 'gestor'));
adm.use((req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });

adm.get('/', (req, res) => res.json(S.resumoAdm()));
adm.get('/chamados', (req, res) => {
  if (!S.disponivel()) return res.json({ disponivel: false, orientacao: S.ORIENTACAO, chamados: [] });
  res.json({ disponivel: true, chamados: S.chamadosAdm() });
});
adm.get('/imoveis', (req, res) => res.json(S.buscarImovel(req.query.q)));
adm.post('/', (req, res) => res.json(S.convidar(req.usuario, req.body || {}, paginas.urlBase(req))));
adm.get('/documentos/:id/link', async (req, res) => res.json(await S.linkDocumentoAdm(req.params.id, paginas.urlBase(req))));
adm.patch('/chamados/:id', (req, res) => res.json(S.atualizarChamado(req.usuario, req.params.id, req.body || {})));
adm.patch('/contratos/:id', (req, res) => res.json(S.atualizarContrato(req.usuario, req.params.id, req.body || {})));
adm.patch('/cobrancas/:id', (req, res) => res.json(S.atualizarCobranca(req.usuario, req.params.id, req.body || {})));
adm.get('/:id', (req, res) => res.json(S.fichaAdm(req.params.id)));
adm.patch('/:id', (req, res) => res.json(S.atualizarCliente(req.usuario, req.params.id, req.body || {})));
adm.post('/:id/convite', (req, res) => res.json(S.novoLink(req.usuario, req.params.id, paginas.urlBase(req))));
adm.post('/:id/imoveis', (req, res) => res.json(S.vincularImovel(req.usuario, req.params.id, (req.body || {}).imovel_id)));
adm.delete('/:id/imoveis/:imovelId', (req, res) => res.json(S.desvincularImovel(req.usuario, req.params.id, req.params.imovelId)));
adm.post('/:id/contratos', (req, res) => res.json(S.criarContrato(req.usuario, req.params.id, req.body || {})));
adm.post('/:id/cobrancas', comArquivo, async (req, res) => {
  res.json(await S.criarCobranca(req.usuario, req.params.id, req.body || {}, req.file));
});

module.exports = { paginas: pag, publico: pub, adm };
