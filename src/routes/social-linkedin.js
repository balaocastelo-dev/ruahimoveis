// Redes e publicações · rotas do LinkedIn. Montadas por routes/social.js.
//   api (logado)  GET  /api/social/linkedin               situação (chaves, modo, conta, posts incluídos, cópias guardadas)
//                 GET  /api/social/conectar/linkedin      endereço do diálogo do LinkedIn (sem ?modo usa LINKEDIN_MODO; ?modo=perfil|pagina)
//                 POST /api/social/linkedin/token         conecta com token do portal de desenvolvedores + número da Página
//                 POST /api/social/linkedin/preparar      inclui o LinkedIn nos posts programados e agenda as cópias dos antigos
//   publico       GET  /redes/retorno/linkedin            volta do LinkedIn depois de o administrador autorizar
const A = require('../auth');
const { audit } = require('../db');
const { falha } = require('../util');
const L = require('../social/redes/linkedin');

const gestor = A.exigePerfil('adm', 'gestor');
const demo = () => { if (require('../social/redes').disponivel().demonstracao) falha(400, 'Esta é uma imobiliária de demonstração: as contas de verdade não são ligadas aqui.'); };

/** Rotas do painel. Têm de ser montadas ANTES de /social/conectar/:rede (a genérica). */
function montarApi(api) {
  api.get('/social/linkedin', (req, res) => res.json(L.estado()));
  api.get('/social/conectar/linkedin', gestor, (req, res) => {
    demo();
    const modo = req.query.modo === 'pagina' || req.query.modo === 'perfil' ? req.query.modo : L.modoPadrao();
    if (!L.disponivel(modo)) falha(400, 'O app do LinkedIn ainda não foi configurado (LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET).');
    res.json({ url: L.link(req.usuario.id, modo), modo });
  });
  api.post('/social/linkedin/token', gestor, async (req, res) => {
    demo();
    let r;
    try { r = await L.conectarComToken(req.body && req.body.token, req.body && req.body.organizacao, req.usuario.id); } catch (e) { falha(400, e.message); }
    audit(req.usuario.id, 'social_conectou', `linkedin (token) ${JSON.stringify(r)}`);
    res.json({ ok: true, ...r });
  });
  api.post('/social/linkedin/preparar', gestor, (req, res) => {
    const simular = !!(req.body && req.body.simular);
    const r = L.preparar({ simular });
    audit(req.usuario.id, 'social_linkedin_preparar', `${r.incluidos} incluídos, ${r.copias} cópias${simular ? ' (simulação)' : ''}`);
    res.json({ incluidos: r.incluidos, copias: r.copias, ultimaCopia: r.ultimaCopia, amostra: r.plano.slice(0, 5), simulacao: simular });
  });
}

/** Volta do LinkedIn (navegação comum, com a sessão do sistema). Antes da rota genérica /redes/retorno/:rede. */
function montarPublico(publico) {
  publico.get('/redes/retorno/linkedin', async (req, res) => {
    const volta = (msg) => res.redirect(`/#/redes/contas?${new URLSearchParams({ conexao: msg })}`);
    const u = A.usuarioDaSessao(req);
    if (!u || !['adm', 'gestor'].includes(u.perfil)) return volta('Entre como administrador ou gestor para conectar as redes.');
    if (req.query.error) return volta(/^user_cancelled/.test(String(req.query.error)) ? 'Conexão cancelada no LinkedIn.' : `O LinkedIn não autorizou: ${String(req.query.error_description || req.query.error).slice(0, 200)}`);
    const modo = L.modoDoEstado(req.query.state, u.id);
    if (!modo) return volta('O pedido de conexão expirou. Tente de novo.');
    try {
      const r = await L.retornoOAuth(String(req.query.code || ''), u.id, modo);
      audit(u.id, 'social_conectou', `linkedin ${JSON.stringify(r)}`);
      volta('ok');
    } catch (e) { volta(e.message); }
  });
}

module.exports = { api: montarApi, publico: montarPublico };
