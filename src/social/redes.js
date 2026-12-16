// Redes e publicações · as contas conectadas e a publicação de verdade.
//
//   Facebook e Instagram: app da plataforma na Meta (META_APP_ID / META_APP_SECRET). A imobiliária entra
//   com o Facebook dela. Entram todas as Páginas e Instagrams acessíveis (perfil e portfólios empresariais).
//   Cada uma marcada em "Recebe posts" publica; o perfil pessoal e as páginas pessoais ficam de fora.
//   Google Meu Negócio: o mesmo projeto do Google usado pelo Drive (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET),
//   com a permissão business.manage (precisa do acesso à API liberado pelo Google).
//   Telegram: token do bot e @ do canal colados na tela (src/social/redes/telegram.js). Sem app nem OAuth.
//
// Os tokens ficam cifrados no banco (cifra derivada da conexão do banco, igual no PC e no link).
// Sem as chaves do app, os botões "Conectar" explicam o que falta e os posts saem como "pronto para postar".
const crypto = require('crypto');
const cfg = require('../config');
const { one, all, run } = require('../db');
const segmentos = require('./segmentos');

const GRAPH = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || 'v24.0'}`;
const DIALOGO = () => `https://www.facebook.com/${process.env.META_GRAPH_VERSION || 'v24.0'}/dialog/oauth`;
const ESCOPO_META = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'business_management', 'instagram_basic', 'instagram_content_publish'];
const ESCOPO_GOOGLE = 'https://www.googleapis.com/auth/business.manage';

// ------------------------------------------------------------------ cifra dos tokens
const segredo = () => crypto.createHash('sha256').update('herrera-redes:' + require('../cifra-origem')()).digest();
function cifra(t) {
  if (!t) return null;
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', segredo(), iv);
  const enc = Buffer.concat([c.update(String(t), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
function decifra(p) {
  if (!p) return null;
  try { const [iv, tag, enc] = String(p).split('.').map((s) => Buffer.from(s, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', segredo(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); } catch { return null; }
}

// ------------------------------------------------------------------ o que está ligado
const demonstracao = () => /^(1|sim|true)$/i.test(String(process.env.PORTAL_DEMONSTRACAO || '').trim());
function disponivel() {
  return {
    meta: !!(process.env.META_APP_ID && process.env.META_APP_SECRET),
    google: !!(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET),
    threads: require('./redes/threads').disponivel(),
    telegram: true,
    pinterest: require('./redes/pinterest').disponivel(),
    demonstracao: demonstracao(),
  };
}
function contas({ todas = false } = {}) {
  return all(`SELECT id, rede, conta_id, nome, usuario, expira_em, ativo, ultimo_erro, conectado_em, dados FROM social_contas ${todas ? '' : 'WHERE ativo=1'} ORDER BY rede, id`).map((c) => {
    let d = {}; try { d = JSON.parse(c.dados || '{}') || {}; } catch { d = {}; }
    const seg = segmentos.lerDados(c);
    return { id: c.id, rede: c.rede, conta_id: c.conta_id, nome: c.nome, usuario: c.usuario, expira_em: c.expira_em, ativo: c.ativo, ultimo_erro: c.ultimo_erro, conectado_em: c.conectado_em, pessoal: !!(d.pessoal || contaPessoal(c)), fora: contaFora(c), portfolio: d.portfolio || null, segmento: seg.segmento, principal: seg.principal };
  });
}
const contaAtiva = (rede) => one('SELECT * FROM social_contas WHERE rede=? AND ativo=1 ORDER BY id DESC LIMIT 1', rede) || null;
const contasAtivas = (rede) => all('SELECT * FROM social_contas WHERE rede=? AND ativo=1 ORDER BY id', rede);
/** Facebook e Instagram podem ter várias contas. As outras redes continuam com uma conta só. */
const varias = (rede) => rede === 'facebook' || rede === 'instagram';
/** Alguma conta marcada já tem segmento: o calendário deixa de ir para todo mundo. */
const temSegmento = () => ['facebook', 'instagram'].some((rede) => contasAtivas(rede).some((c) => segmentos.segmentoDeConta(c)));

function origem() { return String(cfg.PUBLIC_URL || cfg.BASE_URL || '').replace(/\/+$/, ''); }
const retorno = (rede) => `${origem()}/redes/retorno/${rede}`; // fora de /api: a volta do Facebook/Google é uma navegação comum

// state assinado (evita que alguém ligue a conta dele no sistema de outra pessoa)
function estado(usuarioId, rede) {
  const corpo = `${rede}.${usuarioId}.${Date.now()}`;
  const ass = crypto.createHmac('sha256', segredo()).update(corpo).digest('hex').slice(0, 24);
  return `${corpo}.${ass}`;
}
function confereEstado(s, rede, usuarioId) {
  const [r, u, t, ass] = String(s || '').split('.');
  if (r !== rede || Number(u) !== usuarioId || Date.now() - Number(t) > 20 * 60e3) return false;
  const esperado = crypto.createHmac('sha256', segredo()).update(`${r}.${u}.${t}`).digest('hex').slice(0, 24);
  return ass && ass.length === esperado.length && crypto.timingSafeEqual(Buffer.from(ass), Buffer.from(esperado));
}

async function pedir(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.timeout || 25000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const m = (j.error && (j.error.message || j.error.status)) || j.error_description || `HTTP ${r.status}`;
    const e = new Error(String(m).slice(0, 300)); e.status = r.status; e.codigo = j.error && j.error.code; e.detalhe = j; throw e;
  }
  return j;
}
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]));

function salvarConta(c, usuarioId, opcoes = {}) {
  run(`INSERT INTO social_contas(rede,conta_id,nome,usuario,token,refresh,expira_em,dados,ativo,conectado_por,ultimo_erro)
    VALUES(?,?,?,?,?,?,?,?,?,?,NULL)
    ON CONFLICT(rede,conta_id) DO UPDATE SET nome=excluded.nome, usuario=excluded.usuario, token=excluded.token, refresh=coalesce(excluded.refresh, social_contas.refresh),
      expira_em=excluded.expira_em, dados=excluded.dados, ativo=CASE WHEN ?=1 THEN social_contas.ativo ELSE excluded.ativo END, conectado_por=excluded.conectado_por, ultimo_erro=NULL, conectado_em=datetime('now','localtime')`,
  c.rede, String(c.conta_id), c.nome || null, c.usuario || null, cifra(c.token), cifra(c.refresh), c.expira_em || null, c.dados ? JSON.stringify(c.dados) : null, c.ativo ? 1 : 0, usuarioId || null, opcoes.manterAtivo ? 1 : 0);
}
/**
 * Liga a conta. No Facebook e no Instagram as outras continuam como estão (várias podem receber posts).
 * Nas outras redes continua valendo uma conta por vez.
 */
function ativar(id) {
  const c = one('SELECT * FROM social_contas WHERE id=?', id);
  if (!c) return null;
  if (varias(c.rede) && (contaPessoal(c) || contaFora(c))) { const e = new Error(contaPessoal(c) ? 'Conta pessoal não recebe posts.' : 'A.RamosGrupo/L7 fica fora até haver uma decisão.'); e.status = 400; throw e; }
  if (!varias(c.rede)) run('UPDATE social_contas SET ativo=0 WHERE rede=? AND id<>?', c.rede, id);
  run('UPDATE social_contas SET ativo=1 WHERE id=?', id);
  return one('SELECT * FROM social_contas WHERE id=?', id);
}
/** Marca ou desmarca se a conta recebe posts. Nas redes de uma conta só, ligar desliga as outras. */
function receber(id, ativo) {
  const c = one('SELECT * FROM social_contas WHERE id=?', id);
  if (!c) return null;
  if (ativo && varias(c.rede) && (contaPessoal(c) || contaFora(c))) { const e = new Error(contaPessoal(c) ? 'Conta pessoal não recebe posts.' : 'A.RamosGrupo/L7 fica fora até haver uma decisão.'); e.status = 400; throw e; }
  if (ativo && !varias(c.rede)) return ativar(id);
  run('UPDATE social_contas SET ativo=? WHERE id=?', ativo ? 1 : 0, id);
  return one('SELECT * FROM social_contas WHERE id=?', id);
}

// ================================================================== META (Facebook + Instagram)
function linkMeta(usuarioId) {
  const u = new URL(DIALOGO());
  u.search = form({ client_id: process.env.META_APP_ID, redirect_uri: retorno('meta'), state: estado(usuarioId, 'meta'), scope: ESCOPO_META.join(','), response_type: 'code' }).toString();
  return u.toString();
}
const CAMPOS_PAGINA = 'id,name,access_token,instagram_business_account{id,username,name}';
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Perfil e páginas pessoais do Rafael/Gabriel Lorenzo: não recebem posts sozinhas. */
function contaPessoal({ nome, usuario } = {}) {
  const n = semAcento(nome);
  const u = semAcento(String(usuario || '').replace(/^@/, ''));
  if (/rafael\.lorenzo|gabriel\.lorenzo/.test(u)) return true;
  if (/rafael\s+lorenzo|gabriel\s+lorenzo|lorenzo\s+garcia/.test(n)) return true;
  return false;
}
/** A.RamosGrupo/L7 fica de fora até a gestão decidir o segmento. */
function contaFora(c) {
  const n = semAcento(c && c.nome);
  const u = semAcento(String((c && c.usuario) || '').replace(/^@/, ''));
  return /a\.?\s*ramos|aramos/.test(n) || /a\.?\s*ramos|aramos/.test(u);
}
/**
 * Define o segmento da conta. Escolher um segmento marca a conta para receber só esse segmento.
 * A pessoal e a A.Ramos não entram. Limpar o segmento não desliga quem já recebia posts.
 */
function definirSegmento(id, segmento, principal) {
  const c = one('SELECT * FROM social_contas WHERE id=?', id);
  if (!c) return null;
  if (!varias(c.rede)) { const e = new Error('Segmento é só de Página do Facebook e de Instagram.'); e.status = 400; throw e; }
  segmento = segmento || null;
  if (segmento && !segmentos.SEGMENTOS.some((s) => s.id === segmento)) { const e = new Error('Segmento desconhecido.'); e.status = 400; throw e; }
  if (segmento && contaPessoal(c)) { const e = new Error('Conta pessoal não entra nos segmentos. Rafael Lorenzo Garcia e @rafael.lorenzo_ não recebem posts.'); e.status = 400; throw e; }
  if (segmento && contaFora(c)) { const e = new Error('A.RamosGrupo/L7 fica fora até haver uma decisão.'); e.status = 400; throw e; }
  let d = {};
  try { d = JSON.parse(c.dados || '{}') || {}; } catch { d = {}; }
  const outras = segmento ? all('SELECT id, dados FROM social_contas WHERE rede=? AND id<>? AND ativo=1', c.rede, c.id).filter((o) => { try { return JSON.parse(o.dados || '{}').segmento === segmento; } catch { return false; } }) : [];
  d.segmento = segmento;
  d.principal = segmento ? (outras.length ? !!principal : true) : false;
  if (d.principal) {
    for (const o of outras) {
      let od = {};
      try { od = JSON.parse(o.dados || '{}') || {}; } catch { od = {}; }
      if (od.principal) { od.principal = false; run('UPDATE social_contas SET dados=? WHERE id=?', JSON.stringify(od), o.id); }
    }
  }
  run('UPDATE social_contas SET dados=?, ativo=? WHERE id=?', JSON.stringify(d), segmento ? 1 : c.ativo, c.id);
  return one('SELECT * FROM social_contas WHERE id=?', id);
}
/** Limite de chamadas da Meta (app ou conta). `app` trava as próximas contas desta rodada. */
function erroDeLimite(e) {
  const codigo = Number(e && (e.codigo != null ? e.codigo : e.detalhe && e.detalhe.error && e.detalhe.error.code));
  const msg = String((e && e.message) || '');
  const codigos = new Set([4, 9, 17, 32, 613, 80000, 80001, 80002, 80004, 80006]);
  if (!(e && e.status === 429) && !codigos.has(codigo) && !/request limit|rate limit|too many|limite de chamadas|user request limit|page request limit/i.test(msg)) return null;
  return { limite: true, app: codigo === 4 || /application request limit/i.test(msg) };
}

async function paginar(url) {
  const itens = []; const vistos = new Set();
  for (let i = 0; i < 12 && url; i++) {
    if (vistos.has(url) || !/^https:\/\/graph\.facebook\.com\//.test(url)) break;
    vistos.add(url);
    const j = await pedir(url);
    for (const x of j.data || []) itens.push(x);
    url = j.paging && typeof j.paging.next === 'string' ? j.paging.next : '';
  }
  return itens;
}
async function tentarLista(url, aviso, avisos) {
  try { return await paginar(url); } catch (e) { avisos.push(`${aviso}: ${e.message}`.slice(0, 240)); return []; }
}
function juntarPagina(mapa, p, portfolio) {
  if (!p || p.id == null) return;
  const id = String(p.id);
  const ant = mapa.get(id) || {};
  const igNovo = p.instagram_business_account && p.instagram_business_account.id ? p.instagram_business_account : null;
  const igAnt = ant.instagram_business_account || null;
  mapa.set(id, {
    id, name: p.name || ant.name || null, access_token: p.access_token || ant.access_token || null,
    instagram_business_account: igNovo || igAnt ? { ...(igAnt || {}), ...(igNovo || {}), id: String((igNovo || igAnt).id) } : null,
    portfolio: portfolio || p.portfolio || ant.portfolio || null,
  });
}

/**
 * Todas as Páginas e Instagrams que o token alcança: /me/accounts (papel direto) e, com business_management,
 * owned_pages e client_pages de cada portfólio. Não grava token no retorno.
 */
async function listarPaginasMeta(token) {
  const avisos = []; const mapa = new Map();
  const base = `${GRAPH()}/me/accounts?${form({ fields: CAMPOS_PAGINA, limit: 100, access_token: token })}`;
  for (const p of await tentarLista(base, 'Páginas do perfil', avisos)) juntarPagina(mapa, p);
  const negocios = await tentarLista(`${GRAPH()}/me/businesses?${form({ fields: 'id,name', limit: 50, access_token: token })}`, 'Portfólios empresariais', avisos);
  const soltos = [];
  for (const b of negocios) {
    const nome = b.name || b.id;
    for (const edge of ['owned_pages', 'client_pages']) {
      const lista = await tentarLista(`${GRAPH()}/${b.id}/${edge}?${form({ fields: CAMPOS_PAGINA, limit: 100, access_token: token })}`, `${nome} (${edge})`, avisos);
      for (const p of lista) juntarPagina(mapa, p, nome);
    }
    for (const edge of ['owned_instagram_accounts', 'instagram_accounts']) {
      const igs = await tentarLista(`${GRAPH()}/${b.id}/${edge}?${form({ fields: 'id,username,name', limit: 100, access_token: token })}`, `${nome} (${edge})`, avisos);
      for (const ig of igs) if (ig && ig.id) soltos.push({ id: String(ig.id), username: ig.username || null, name: ig.name || null, portfolio: nome });
    }
  }
  let detalhes = 0;
  for (const p of mapa.values()) {
    if (detalhes >= 40) { avisos.push('Há mais Páginas do que deu para completar nesta conexão. Conecte de novo para buscar o restante.'); break; }
    if (p.access_token && p.instagram_business_account && p.instagram_business_account.username) continue;
    detalhes++;
    try {
      const info = await pedir(`${GRAPH()}/${p.id}?${form({ fields: 'access_token,name,instagram_business_account{id,username,name}', access_token: p.access_token || token })}`);
      if (info.access_token && !p.access_token) p.access_token = info.access_token;
      if (info.name && !p.name) p.name = info.name;
      if (info.instagram_business_account && info.instagram_business_account.id) {
        p.instagram_business_account = { ...(p.instagram_business_account || {}), ...info.instagram_business_account, id: String(info.instagram_business_account.id) };
      }
    } catch (e) { if (!p.access_token) avisos.push(`${p.name || p.id}: ${e.message}`.slice(0, 200)); }
  }
  const comToken = []; let semToken = 0;
  for (const p of mapa.values()) { if (p.access_token) comToken.push(p); else semToken++; }
  if (semToken) avisos.push(`${semToken} Página(s) sem permissão de publicar (falta papel na Página ou pages_manage_posts).`);
  const ligadas = new Set(comToken.map((p) => p.instagram_business_account && String(p.instagram_business_account.id)).filter(Boolean));
  const instagramSemPagina = [];
  for (const ig of soltos) {
    if (ligadas.has(ig.id)) continue;
    ligadas.add(ig.id);
    instagramSemPagina.push(ig);
    avisos.push(`Instagram ${ig.username ? '@' + String(ig.username).replace(/^@/, '') : ig.id} sem Página ligada: não dá para publicar até a Página estar acessível.`);
  }
  return { paginas: comToken, avisos: avisos.slice(0, 8), semToken, instagramSemPagina };
}

async function retornoMeta(code, usuarioId) {
  const curto = await pedir(`${GRAPH()}/oauth/access_token?${form({ client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, redirect_uri: retorno('meta'), code })}`);
  const longo = await pedir(`${GRAPH()}/oauth/access_token?${form({ grant_type: 'fb_exchange_token', client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, fb_exchange_token: curto.access_token })}`);
  return await gravarListaMeta(await listarPaginasMeta(longo.access_token), usuarioId);
}
function dadosMantendoSegmento(rede, contaId, extra) {
  const ja = one('SELECT dados FROM social_contas WHERE rede=? AND conta_id=?', rede, String(contaId));
  let ant = {};
  try { ant = JSON.parse((ja && ja.dados) || '{}') || {}; } catch { ant = {}; }
  const segmento = segmentos.SEGMENTOS.some((s) => s.id === ant.segmento) ? ant.segmento : null;
  return { ...extra, ...(segmento ? { segmento, principal: !!ant.principal } : {}) };
}
/** Grava as Páginas e o Instagram de cada uma. Conta nova nasce desmarcada e sem segmento. Quem já existia mantém a marca e o segmento. */
function salvarPaginas(paginas, usuarioId) {
  const comToken = (paginas || []).filter((p) => p && p.id != null && p.access_token);
  if (!comToken.length) throw new Error('Nenhuma Página do Facebook apareceu. Confira se você é administrador da Página e se marcou a Página na hora de conectar.');
  let instagram = 0; let pessoais = 0;
  for (const p of comToken) {
    const pessoalFb = contaPessoal({ nome: p.name });
    if (pessoalFb) pessoais++;
    salvarConta({ rede: 'facebook', conta_id: String(p.id), nome: p.name, token: p.access_token, dados: dadosMantendoSegmento('facebook', p.id, { portfolio: p.portfolio || null, pessoal: pessoalFb }), ativo: false }, usuarioId, { manterAtivo: !pessoalFb && !contaFora({ nome: p.name }) });
    const ig = p.instagram_business_account;
    if (!ig || ig.id == null) continue;
    instagram++;
    const usuario = ig.username ? `@${String(ig.username).replace(/^@/, '')}` : null;
    const pessoalIg = contaPessoal({ nome: ig.name || ig.username, usuario });
    if (pessoalIg) pessoais++;
    salvarConta({ rede: 'instagram', conta_id: String(ig.id), nome: ig.name || ig.username, usuario, token: p.access_token, dados: dadosMantendoSegmento('instagram', ig.id, { pagina: String(p.id), portfolio: p.portfolio || null, pessoal: pessoalIg }), ativo: false }, usuarioId, { manterAtivo: !pessoalIg && !contaFora({ nome: ig.name || ig.username, usuario }) });
  }
  return { paginas: comToken.length, instagram, pessoais };
}
async function gravarListaMeta(lista, usuarioId) {
  if (!lista.paginas.length) throw new Error(lista.avisos[0] || 'Nenhuma Página do Facebook apareceu. Confira se você é administrador da Página e se marcou a Página na hora de conectar.');
  return { ...salvarPaginas(lista.paginas, usuarioId), avisos: lista.avisos || [], sem_token: lista.semToken || 0, instagram_sem_pagina: (lista.instagramSemPagina || []).length };
}

/**
 * Conexão sem o diálogo do Facebook: com um token de acesso colado na tela. Serve o token de USUÁRIO de longa
 * duração (lista as Páginas dele e as dos portfólios) ou o token da PÁGINA (a própria Página). Nunca devolve nem registra o token.
 */
async function conectarComToken(token, usuarioId) {
  token = String(token || '').trim();
  if (token.length < 30) throw new Error('Cole o token de acesso inteiro.');
  const lista = await listarPaginasMeta(token);
  if (!lista.paginas.length) {
    try {
      const eu = await pedir(`${GRAPH()}/me?${form({ fields: 'id,name,first_name,category,instagram_business_account{id,username,name}', access_token: token })}`);
      // first_name existe no perfil pessoal e não na Página: o perfil nunca entra sozinho
      if (eu && eu.id && !eu.first_name) lista.paginas.push({ id: String(eu.id), name: eu.name, access_token: token, instagram_business_account: eu.instagram_business_account || null });
      else if (eu && eu.first_name) lista.avisos.push('O token é de um perfil pessoal, não de uma Página. Nada foi marcado para receber posts.');
    } catch (e) { if (!lista.avisos.length) throw new Error(e.message); }
  }
  return gravarListaMeta(lista, usuarioId);
}

async function esperaContainer(id, token) {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 3000)); // menos consultas: o limite de chamadas do app na Meta é baixo
    const s = await pedir(`${GRAPH()}/${id}?${form({ fields: 'status_code', access_token: token })}`);
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`O Instagram não aceitou a imagem (${s.status_code}).`);
  }
  throw new Error('O Instagram demorou para processar as imagens; tento de novo na próxima rodada.');
}
async function publicarInstagram(conta, { imagens, legenda }) {
  const token = decifra(conta.token);
  if (!token) throw new Error('Conexão do Instagram perdida: conecte de novo.');
  const ig = conta.conta_id;
  let criacao;
  if (imagens.length === 1) {
    criacao = (await pedir(`${GRAPH()}/${ig}/media`, { method: 'POST', body: form({ image_url: imagens[0], caption: legenda, access_token: token }) })).id;
  } else {
    // as imagens são desenhadas na hora: pedir todas juntas cabe no prazo da função (60 s)
    const filhos = await Promise.all(imagens.slice(0, 10).map(async (u) => (await pedir(`${GRAPH()}/${ig}/media`, { method: 'POST', timeout: 50000, body: form({ image_url: u, is_carousel_item: 'true', access_token: token }) })).id));
    await Promise.all(filhos.map((f) => esperaContainer(f, token)));
    criacao = (await pedir(`${GRAPH()}/${ig}/media`, { method: 'POST', body: form({ media_type: 'CAROUSEL', children: filhos.join(','), caption: legenda, access_token: token }) })).id;
  }
  await esperaContainer(criacao, token);
  const pub = await pedir(`${GRAPH()}/${ig}/media_publish`, { method: 'POST', body: form({ creation_id: criacao, access_token: token }) });
  let url = null;
  try { url = (await pedir(`${GRAPH()}/${pub.id}?${form({ fields: 'permalink', access_token: token })}`)).permalink || null; } catch { /* sem o endereço */ }
  return { id: pub.id, url };
}
async function publicarFacebook(conta, { imagens, legenda }) {
  const token = decifra(conta.token);
  if (!token) throw new Error('Conexão do Facebook perdida: conecte de novo.');
  const pg = conta.conta_id;
  if (imagens.length === 1) {
    const r = await pedir(`${GRAPH()}/${pg}/photos`, { method: 'POST', body: form({ url: imagens[0], message: legenda, access_token: token }) });
    const id = r.post_id || r.id;
    return { id, url: `https://www.facebook.com/${id}` };
  }
  const fotos = await Promise.all(imagens.slice(0, 10).map(async (u) => (await pedir(`${GRAPH()}/${pg}/photos`, { method: 'POST', timeout: 50000, body: form({ url: u, published: 'false', access_token: token }) })).id));
  const r = await pedir(`${GRAPH()}/${pg}/feed`, { method: 'POST', body: form({ message: legenda, attached_media: fotos.map((media_fbid) => ({ media_fbid })), access_token: token }) });
  return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}

// ================================================================== GOOGLE MEU NEGÓCIO
function linkGoogle(usuarioId) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = form({ client_id: cfg.GOOGLE_CLIENT_ID, redirect_uri: retorno('google'), response_type: 'code', scope: ESCOPO_GOOGLE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: estado(usuarioId, 'google') }).toString();
  return u.toString();
}
async function tokenGoogle(refresh) {
  const j = await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ client_id: cfg.GOOGLE_CLIENT_ID, client_secret: cfg.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }) });
  return j.access_token;
}
async function retornoGoogle(code, usuarioId) {
  const t = await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ code, client_id: cfg.GOOGLE_CLIENT_ID, client_secret: cfg.GOOGLE_CLIENT_SECRET, redirect_uri: retorno('google'), grant_type: 'authorization_code' }) });
  if (!t.refresh_token) throw new Error('O Google não devolveu a autorização permanente. Tente conectar de novo.');
  const auth = { Authorization: `Bearer ${t.access_token}` };
  const contasG = (await pedir('https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20', { headers: auth })).accounts || [];
  const locais = [];
  for (const a of contasG) {
    const l = await pedir(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title,storefrontAddress&pageSize=100`, { headers: auth }).catch(() => ({}));
    for (const x of l.locations || []) locais.push({ conta: a.name, local: x.name, nome: x.title });
  }
  if (!locais.length) throw new Error('Nenhum perfil do Google Meu Negócio apareceu nessa conta do Google.');
  const ja = !!contaAtiva('google');
  locais.forEach((x, i) => salvarConta({ rede: 'google', conta_id: `${x.conta}/${x.local}`, nome: x.nome, token: null, refresh: t.refresh_token, ativo: !ja && i === 0 }, usuarioId));
  if (ja) { const ult = one(`SELECT id FROM social_contas WHERE rede='google' ORDER BY conectado_em DESC, id DESC LIMIT 1`); if (ult) ativar(ult.id); }
  return { perfis: locais.length };
}
async function publicarGoogle(conta, { imagem, resumo, link }) {
  const refresh = decifra(conta.refresh);
  if (!refresh) throw new Error('Conexão do Google perdida: conecte de novo.');
  const tk = await tokenGoogle(refresh);
  const corpo = { languageCode: 'pt-BR', summary: resumo.slice(0, 1450), topicType: 'STANDARD', media: [{ mediaFormat: 'PHOTO', sourceUrl: imagem }], ...(link ? { callToAction: { actionType: 'LEARN_MORE', url: link } } : {}) };
  const r = await pedir(`https://mybusiness.googleapis.com/v4/${conta.conta_id}/localPosts`, { method: 'POST', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  return { id: r.name, url: r.searchUrl || null };
}

const telegram = require('./redes/telegram');

module.exports = {
  disponivel, contas, contaAtiva, contasAtivas, varias, temSegmento, ativar, receber, definirSegmento, salvarConta, cifra, decifra, confereEstado, contaPessoal, contaFora,
  linkMeta, retornoMeta, conectarComToken, publicarInstagram, publicarFacebook, erroDeLimite, listarPaginasMeta,
  linkGoogle, retornoGoogle, publicarGoogle, retorno, estado,
  publicarThreads: (...a) => require('./redes/threads').publicar(...a), textoThreads: (...a) => require('./redes/threads').texto(...a), // Threads: src/social/redes/threads.js
  testarTelegram: telegram.testar, conectarTelegram: telegram.conectar, publicarTelegram: telegram.publicar,
  prepararTelegram: telegram.prepararCalendario,
};
module.exports.pinterest = new Proxy({}, { get: (_, k) => require('./redes/pinterest')[k] }); // Pinterest: src/social/redes/pinterest.js
module.exports.estado = estado; // state assinado do OAuth (usado pelo LinkedIn)
