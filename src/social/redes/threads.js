// Redes e publicações · THREADS (Meta).
//
// A conta @house.gestaoimobiliaria entra pelo app da Meta "HOUSE Gestão" (caso de uso Threads). O app tem dois IDs:
// para o Threads vale o "ID do app do Threads" e o segredo dele (THREADS_APP_ID / THREADS_APP_SECRET), não os do Facebook.
// Permissões: threads_basic e threads_content_publish. Para a própria conta (Testador do Threads no app) não precisa
// de App Review. Tokens: curto (1 h) → longo (60 dias), renovado sozinho antes de vencer; ficam cifrados como os demais.
//
// Entra DESLIGADA: planos.ajustes().redes.threads começa falso. Ao conectar a conta, liberar() liga a rede, põe o Threads
// nos posts já agendados e agenda uma cópia dos já publicados nos horários livres (1 por dia, nunca em rajada).
const express = require('express');
const crypto = require('crypto');
const cfg = require('../../config');
const { one, all, run, audit } = require('../../db');
const tempo = require('../tempo');

const GRAPH = () => `https://${process.env.THREADS_GRAPH_HOST || 'graph.threads.com'}`;
const AUTORIZAR = () => `https://${process.env.THREADS_AUTH_HOST || 'threads.com'}/oauth/authorize`;
const ESCOPO = ['threads_basic', 'threads_content_publish'];
const LIMITE_TEXTO = 500;
const MAX_POR_DIA = 4;                                   // 3 do calendário + 1 cópia
const HORAS_COPIA = ['20:00', '10:30', '15:00', '21:30']; // fora de 7h, 13h e 17h (calendário)
const MAX_COPIAS_POR_VEZ = 300;

const R = () => require('../redes'); // carregamento tardio: redes.js também usa este arquivo

const appId = () => process.env.THREADS_APP_ID || '';
const appSegredo = () => process.env.THREADS_APP_SECRET || '';
const disponivel = () => !!(appId() && appSegredo());

async function pedir(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.timeout || 25000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.error_message) {
    const m = (j.error && (j.error.message || j.error.error_user_msg)) || j.error_message || j.error_description || `HTTP ${r.status}`;
    const e = new Error(String(m).slice(0, 300)); e.status = r.status; e.detalhe = j; throw e;
  }
  return j;
}
const corpo = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ conectar
function link(usuarioId) {
  const u = new URL(AUTORIZAR());
  u.search = corpo({ client_id: appId(), redirect_uri: R().retorno('threads'), scope: ESCOPO.join(','), response_type: 'code', state: R().estado(usuarioId, 'threads') }).toString();
  return u.toString();
}
const venceEm = (segundos) => tempo.local(new Date(Date.now() + Number(segundos || 0) * 1000));

/** Guarda o token (longo) e o perfil; uma conta ativa só. */
async function guardar(token, usuarioId, { segundos = null, dados = {} } = {}) {
  const eu = await pedir(`${GRAPH()}/v1.0/me?${corpo({ fields: 'id,username,name', access_token: token })}`);
  if (!eu.id) throw new Error('O Threads não devolveu o perfil dessa conta.');
  R().salvarConta({ rede: 'threads', conta_id: String(eu.id), nome: eu.name || eu.username, usuario: eu.username ? `@${eu.username}` : null, token, expira_em: segundos ? venceEm(segundos) : null, dados, ativo: true }, usuarioId);
  const c = one(`SELECT id FROM social_contas WHERE rede='threads' AND conta_id=?`, String(eu.id));
  if (c) R().ativar(c.id);
  return { perfil: eu.username || String(eu.id) };
}

/** Volta do diálogo do Threads: código → token curto → token longo (60 dias). */
async function retorno(code, usuarioId) {
  code = String(code || '').replace(/#_$/, '');
  if (!code) throw new Error('O Threads não devolveu o código de autorização.');
  const curto = await pedir(`${GRAPH()}/oauth/access_token`, { method: 'POST', body: corpo({ client_id: appId(), client_secret: appSegredo(), grant_type: 'authorization_code', redirect_uri: R().retorno('threads'), code }) });
  let token = curto.access_token; let seg = 3600;
  try {
    const longo = await pedir(`${GRAPH()}/access_token?${corpo({ grant_type: 'th_exchange_token', client_secret: appSegredo(), access_token: curto.access_token })}`);
    token = longo.access_token; seg = longo.expires_in || 60 * 86400;
  } catch (e) { console.error('[threads] token longo', e.message); }
  const r = await guardar(token, usuarioId, { segundos: seg, dados: { renovado_em: tempo.local() } });
  return { ...r, ...liberar() };
}

/**
 * Conexão sem o diálogo: token colado na tela (o gerador de tokens do app, na conta de Testador). Nunca devolve nem
 * registra o token. Se der, já renova para 60 dias.
 */
async function conectarComToken(token, usuarioId) {
  token = String(token || '').trim();
  if (token.length < 30) throw new Error('Cole o token de acesso inteiro.');
  let seg = null; let final = token;
  try { const j = await pedir(`${GRAPH()}/refresh_access_token?${corpo({ grant_type: 'th_refresh_token', access_token: token })}`); final = j.access_token || token; seg = j.expires_in || null; } catch { /* token novo demais ou já longo: segue com ele */ }
  const r = await guardar(final, usuarioId, { segundos: seg, dados: { renovado_em: seg ? tempo.local() : null } });
  return { ...r, ...liberar() };
}

/** Renova o token longo quando faltam menos de 10 dias (ou não se sabe a validade). No máximo 1 tentativa por dia. */
async function renovar(conta, token) {
  try {
    const restam = conta.expira_em ? tempo.instante(conta.expira_em) - Date.now() : null;
    if (restam !== null && restam > 10 * 86400e3) return token;
    let d = {}; try { d = JSON.parse(conta.dados || '{}'); } catch { d = {}; }
    if (d.tentou_em && Date.now() - tempo.instante(d.tentou_em) < 20 * 3600e3) return token;
    d.tentou_em = tempo.local();
    let novo = token; let exp = conta.expira_em;
    try {
      const j = await pedir(`${GRAPH()}/refresh_access_token?${corpo({ grant_type: 'th_refresh_token', access_token: token })}`);
      novo = j.access_token || token; exp = j.expires_in ? venceEm(j.expires_in) : exp; d.renovado_em = tempo.local();
    } catch { /* ainda não pode (menos de 24 h) ou venceu: o erro aparece na publicação */ }
    run('UPDATE social_contas SET token=?, expira_em=?, dados=? WHERE id=?', R().cifra(novo), exp || null, JSON.stringify(d), conta.id);
    return novo;
  } catch { return token; }
}

// ------------------------------------------------------------------ publicar
/** Texto do Threads: até 500 (emoji conta como 4), sem hashtags em bloco, com o link rastreado no fim. */
const tamanho = (s) => { let n = 0; for (const ch of String(s)) n += ch.codePointAt(0) > 0xffff ? 4 : 1; return n; };
function texto(base, linkRastreado) {
  const chamada = linkRastreado ? `\n\nVeja os detalhes: ${linkRastreado}` : '';
  let t = String(base || '').replace(/#\S+/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const maximo = LIMITE_TEXTO - tamanho(chamada);
  if (tamanho(t) > maximo) {
    const pedacos = Array.from(t); let n = 0; let corte = 0;
    for (const ch of pedacos) { n += ch.codePointAt(0) > 0xffff ? 4 : 1; if (n > maximo - 1) break; corte++; }
    t = pedacos.slice(0, corte).join('');
    const espaco = t.lastIndexOf(' '); if (espaco > t.length * 0.6) t = t.slice(0, espaco);
    t = `${t.replace(/[\s,;:.\-–]+$/, '')}…`;
  }
  return `${t}${chamada}`.trim();
}

async function aguardar(id, token) {
  for (let i = 0; i < 14; i++) {
    const s = await pedir(`${GRAPH()}/v1.0/${id}?${corpo({ fields: 'status,error_message', access_token: token })}`);
    if (s.status === 'FINISHED' || s.status === 'PUBLISHED') return;
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new Error(`O Threads não aceitou a imagem (${s.error_message || s.status}).`);
    await espera(2500);
  }
  throw new Error('O Threads demorou para processar a imagem; tento de novo na próxima rodada.');
}

async function publicar(conta, { imagens = [], texto: t }) {
  let token = R().decifra(conta.token);
  if (!token) throw new Error('Conexão do Threads perdida: conecte de novo.');
  token = await renovar(conta, token);
  const uid = conta.conta_id; const base = `${GRAPH()}/v1.0/${uid}`;
  imagens = imagens.slice(0, 20);
  let criacao;
  if (!imagens.length) {
    criacao = (await pedir(`${base}/threads`, { method: 'POST', body: corpo({ media_type: 'TEXT', text: t, access_token: token }) })).id;
  } else if (imagens.length === 1) {
    criacao = (await pedir(`${base}/threads`, { method: 'POST', timeout: 50000, body: corpo({ media_type: 'IMAGE', image_url: imagens[0], text: t, access_token: token }) })).id;
  } else {
    // as artes são desenhadas na hora: pedir todas juntas cabe no prazo da função (60 s)
    const filhos = await Promise.all(imagens.map(async (u) => (await pedir(`${base}/threads`, { method: 'POST', timeout: 50000, body: corpo({ media_type: 'IMAGE', image_url: u, is_carousel_item: 'true', access_token: token }) })).id));
    await Promise.all(filhos.map((f) => aguardar(f, token)));
    criacao = (await pedir(`${base}/threads`, { method: 'POST', body: corpo({ media_type: 'CAROUSEL', children: filhos.join(','), text: t, access_token: token }) })).id;
  }
  await aguardar(criacao, token);
  const pub = await pedir(`${base}/threads_publish`, { method: 'POST', body: corpo({ creation_id: criacao, access_token: token }) });
  let url = null;
  try { url = (await pedir(`${GRAPH()}/v1.0/${pub.id}?${corpo({ fields: 'permalink', access_token: token })}`)).permalink || null; } catch { /* sem o endereço */ }
  return { id: pub.id, url };
}

// ------------------------------------------------------------------ entrar nas postagens automáticas
/**
 * Liga o Threads nas postagens automáticas (idempotente; roda sozinha ao conectar a conta):
 *  1. liga a rede nos ajustes;
 *  2. põe o Threads nos posts já agendados (os do calendário e os automáticos);
 *  3. agenda uma cópia dos posts já publicados no Instagram/Facebook, 1 por dia nos horários livres
 *     (20:00, 10:30, 15:00, 21:30), no máximo MAX_POR_DIA posts do Threads por dia.
 */
function liberar() {
  const planos = require('../planos');
  planos.salvaAjustes({ redes: { threads: true } });
  const agora = tempo.local();
  const nos = run(`UPDATE social_posts SET redes=replace(redes, ']', ',"threads"]') WHERE status IN ('agendado','aguardando') AND agendado_para > ? AND redes LIKE '[%]' AND redes <> '[]' AND redes NOT LIKE '%"threads"%'`, agora);
  const copias = agendarCopias(agora);
  audit(null, 'social_threads_liberado', `${nos.changes || 0} agendado(s) com Threads; ${copias.criadas} cópia(s) de publicados`);
  return { agendados: nos.changes || 0, copias: copias.criadas, copiasAte: copias.ate };
}

function agendarCopias(agora = tempo.local()) {
  const publicados = all(`SELECT * FROM social_posts WHERE status IN ('publicado','parcial') AND origem <> 'threads' AND (redes LIKE '%"instagram"%' OR redes LIKE '%"facebook"%') AND redes NOT LIKE '%"threads"%' AND resultado NOT LIKE '%"threads"%' ORDER BY coalesce(publicado_em, agendado_para), id LIMIT ?`, MAX_COPIAS_POR_VEZ)
    .filter((p) => !one('SELECT id FROM social_posts WHERE chave=?', `${p.chave}#threads`));
  if (!publicados.length) return { criadas: 0, ate: null };
  const ocupado = new Map(); // dia → { n, horas }
  all(`SELECT agendado_para FROM social_posts WHERE status <> 'cancelado' AND agendado_para >= ? AND redes LIKE '%"threads"%'`, `${agora.slice(0, 10)} 00:00`).forEach((r) => {
    const d = r.agendado_para.slice(0, 10); const o = ocupado.get(d) || { n: 0, horas: new Set() }; o.n++; o.horas.add(r.agendado_para.slice(11, 16)); ocupado.set(d, o);
  });
  let dia = agora.slice(0, 10); let criadas = 0; let ultimo = null;
  for (const p of publicados) {
    let achou = null;
    for (let t = 0; t < 400 && !achou; t++, dia = tempo.somaDias(dia, 1)) {
      const o = ocupado.get(dia) || { n: 0, horas: new Set() };
      if (o.n >= MAX_POR_DIA) continue;
      const h = HORAS_COPIA.find((x) => !o.horas.has(x) && `${dia} ${x}` > agora);
      if (!h) continue;
      achou = `${dia} ${h}`; o.n++; o.horas.add(h); ocupado.set(dia, o);
      break; // 1 cópia por dia: o dia só avança na próxima volta
    }
    if (!achou) break;
    dia = tempo.somaDias(achou.slice(0, 10), 1);
    run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem,editado)
      VALUES(?,?,?,?,?,?,?,?,?,'agendado',?,'threads',?)`, `${p.chave}#threads`, p.tipo, p.ref, p.titulo, p.legenda, p.hashtags, p.link, p.slides, achou, JSON.stringify(['threads']), p.editado || 0);
    criadas++; ultimo = achou;
  }
  return { criadas, ate: ultimo };
}

// ------------------------------------------------------------------ rotas (montadas por routes/social.js)
function assinado(sr) {
  const [sig, payload] = String(sr || '').split('.');
  if (!sig || !payload || !appSegredo()) return null;
  const esperado = crypto.createHmac('sha256', appSegredo()).update(payload).digest();
  const veio = Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (veio.length !== esperado.length || !crypto.timingSafeEqual(veio, esperado)) return null;
  try { return JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch { return null; }
}
function desconectar(userId) {
  if (!userId) return 0;
  return run(`UPDATE social_contas SET ativo=0, token=NULL, ultimo_erro='Conta removida pelo próprio Threads.' WHERE rede='threads' AND conta_id=?`, String(userId)).changes || 0;
}

const volta = (res, msg) => res.redirect(`/#/redes/contas?${new URLSearchParams({ conexao: msg })}`);

/** Rotas do painel (antes de /social/conectar/:rede). */
function montarApi({ api, gestor }) {
  const { falha } = require('../../util');

  api.get('/social/conectar/threads', gestor, (req, res) => {
    if (R().disponivel().demonstracao) falha(400, 'Esta é uma imobiliária de demonstração: as contas de verdade não são ligadas aqui.');
    if (!disponivel()) falha(400, 'O app do Threads ainda não foi configurado (THREADS_APP_ID e THREADS_APP_SECRET). Enquanto isso, conecte colando o token do Threads.');
    res.json({ url: link(req.usuario.id) });
  });
  api.post('/social/conectar-threads-token', gestor, async (req, res) => {
    if (R().disponivel().demonstracao) falha(400, 'Esta é uma imobiliária de demonstração: as contas de verdade não são ligadas aqui.');
    let r;
    try { r = await conectarComToken(req.body && req.body.token, req.usuario.id); } catch (e) { falha(400, e.message); }
    audit(req.usuario.id, 'social_conectou', `threads (token) ${JSON.stringify(r)}`);
    res.json({ ok: true, ...r });
  });
  api.post('/social/threads/liberar', gestor, (req, res) => {
    if (!R().contaAtiva('threads')) falha(400, 'Conecte a conta do Threads primeiro.');
    const r = liberar();
    audit(req.usuario.id, 'social_threads_liberar', JSON.stringify(r));
    res.json({ ok: true, ...r });
  });
}

/** Rotas públicas (antes de /redes/retorno/:rede). */
function montarPublico({ publico }) {
  const A = require('../../auth');

  // volta do diálogo do Threads (navegação comum, com a sessão do sistema)
  publico.get('/redes/retorno/threads', async (req, res) => {
    const u = A.usuarioDaSessao(req);
    if (!u || !['adm', 'gestor'].includes(u.perfil)) return volta(res, 'Entre como administrador ou gestor para conectar as redes.');
    if (req.query.error) return volta(res, 'Conexão cancelada no Threads.');
    if (!R().confereEstado(req.query.state, 'threads', u.id)) return volta(res, 'O pedido de conexão expirou. Tente de novo.');
    try {
      const r = await retorno(String(req.query.code || ''), u.id);
      audit(u.id, 'social_conectou', `threads ${JSON.stringify(r)}`);
      volta(res, 'ok');
    } catch (e) { volta(res, e.message); }
  });
  // avisos do Threads (cadastrados no app): o usuário removeu o app / pediu para apagar os dados
  const formulario = express.urlencoded({ extended: false, limit: '20kb' });
  publico.post('/redes/threads/desinstalar', formulario, (req, res) => {
    const d = assinado(req.body && req.body.signed_request);
    if (!d) return res.status(400).json({ erro: 'assinatura inválida' });
    desconectar(d.user_id); audit(null, 'social_threads_desinstalou', String(d.user_id || '').slice(0, 30));
    res.json({ ok: true });
  });
  publico.post('/redes/threads/excluir', formulario, (req, res) => {
    const d = assinado(req.body && req.body.signed_request);
    if (!d) return res.status(400).json({ erro: 'assinatura inválida' });
    desconectar(d.user_id); audit(null, 'social_threads_excluir', String(d.user_id || '').slice(0, 30));
    res.json({ url: `${R().retorno('threads').replace(/\/redes\/retorno\/threads$/, '')}/privacidade`, confirmation_code: crypto.randomBytes(8).toString('hex') });
  });
}

module.exports = { disponivel, link, retorno, conectarComToken, publicar, texto, renovar, liberar, agendarCopias, montarApi, montarPublico, ESCOPO };
