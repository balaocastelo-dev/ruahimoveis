// Redes e publicações · LINKEDIN (HOUSE Gestão Imobiliária).
//
// Dois modos, controlados por LINKEDIN_MODO=pagina|perfil (padrão: perfil, enquanto o LinkedIn não aprovar a Página):
//   • perfil  — escopos openid profile w_member_social (produto "Share on LinkedIn" + OpenID Connect).
//     Publica no perfil pessoal do administrador que conectou. O painel avisa:
//     "Publicando no perfil pessoal até o LinkedIn aprovar a Página".
//   • pagina  — escopos w_organization_social rw_organization_admin (produto "Community Management API",
//     Development depois Standard). Publica na Página. Quem conecta precisa ser administrador (ou editor).
//
// Credenciais: LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET (app atual, Share on LinkedIn). Quando existir um
// segundo app com Community Management, use LINKEDIN_PAGE_CLIENT_ID e LINKEDIN_PAGE_CLIENT_SECRET; o modo
// pagina (e a renovação de token de conta tipo "pagina") passa a usá-las, sem quebrar o app do perfil.
// Opcionais: LINKEDIN_VERSION (AAAAMM da API, padrão 202611) e LINKEDIN_ESCOPOS (substitui os escopos da Página).
// Redirect: https://<imobiliária>/redes/retorno/linkedin. Tokens cifrados em social_contas. Sem as chaves do
// modo vigente, o botão "Conectar" explica o que falta e nada é publicado.
//
// Liga e desliga: a rede entra DESLIGADA (ajustes.redes.linkedin = false). Ao conectar a conta no painel, a tela
// liga a rede sozinha e solta as cópias dos posts antigos que estavam guardadas ("pausado"). Sem conta ativa, nada sai.
const crypto = require('crypto');
const R = require('../redes');
const planos = require('../planos');
const tempo = require('../tempo');
const { one, all, run } = require('../../db');

const API = 'https://api.linkedin.com';
const ESCOPO_PAGINA = () => process.env.LINKEDIN_ESCOPOS || 'w_organization_social rw_organization_admin';
const ESCOPO_PERFIL = 'openid profile w_member_social';
const AVISO_PERFIL = 'Publicando no perfil pessoal até o LinkedIn aprovar a Página';
const AVISO_APROVACAO = 'Aguardando aprovação do LinkedIn.';
const VERSAO = () => String(process.env.LINKEDIN_VERSION || '202611');
const CHAVE_COPIA = '#linkedin';
const HORAS = ['07:00', '13:00', '17:00'];
const MAX_POR_DIA = 3;
const MAX_IMAGENS = 10;

/** Modo vigente: 'perfil' (padrão) ou 'pagina'. Qualquer outro valor cai em perfil. */
function modoPadrao() {
  return String(process.env.LINKEDIN_MODO || 'perfil').trim().toLowerCase() === 'pagina' ? 'pagina' : 'perfil';
}
const appPaginaConfigurado = () => !!(process.env.LINKEDIN_PAGE_CLIENT_ID && process.env.LINKEDIN_PAGE_CLIENT_SECRET);
/** Credenciais do app certo: no modo pagina, prefere LINKEDIN_PAGE_CLIENT_*; senão as do app atual. */
function credenciais(modo) {
  const pagina = modo === 'pagina' && appPaginaConfigurado();
  return {
    id: pagina ? process.env.LINKEDIN_PAGE_CLIENT_ID : process.env.LINKEDIN_CLIENT_ID,
    secret: pagina ? process.env.LINKEDIN_PAGE_CLIENT_SECRET : process.env.LINKEDIN_CLIENT_SECRET,
  };
}
function credenciaisDaConta(conta) {
  let tipo = '';
  try { tipo = (JSON.parse(conta && conta.dados ? conta.dados : '{}') || {}).tipo; } catch { tipo = ''; }
  return credenciais(tipo === 'pagina' ? 'pagina' : 'perfil');
}
const disponivel = (modo) => { const c = credenciais(modo === 'pagina' || modo === 'perfil' ? modo : modoPadrao()); return !!(c.id && c.secret); };
const escoposDoModo = (modo) => (modo === 'pagina' ? ESCOPO_PAGINA() : ESCOPO_PERFIL);
const retorno = () => R.retorno('linkedin');
const cab = () => ({ 'Linkedin-Version': VERSAO(), 'X-Restli-Protocol-Version': '2.0.0' });

/** Pedido ao LinkedIn; erros viram mensagem em português. Devolve { json, headers }. */
async function pedir(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.timeout || 25000) });
  const txt = await r.text().catch(() => '');
  let j = {}; try { j = txt ? JSON.parse(txt) : {}; } catch { j = {}; }
  if (!r.ok) {
    const bruto = j.message || j.error_description || j.error || txt.slice(0, 200) || `HTTP ${r.status}`;
    let m = String(bruto);
    if (r.status === 401) m = 'O LinkedIn recusou o acesso (token vencido ou revogado). Conecte a conta de novo.';
    else if (r.status === 403) m = `O LinkedIn negou a permissão (${String(bruto).slice(0, 160)}). Confira se o app tem o produto Community Management API aprovado e se quem conectou é administrador da Página.`;
    else if (r.status === 429) m = 'O LinkedIn atingiu o limite de chamadas do dia; tento de novo mais tarde.';
    const e = new Error(m.slice(0, 300)); e.status = r.status; throw e;
  }
  return { json: j, headers: r.headers };
}
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));

// ------------------------------------------------------------------ conexão (OAuth no painel)
/** Endereço do diálogo do LinkedIn. Sem modo, usa LINKEDIN_MODO (padrão: perfil). */
function link(usuarioId, modo) {
  const m = modo === 'pagina' || modo === 'perfil' ? modo : modoPadrao();
  const { id } = credenciais(m);
  if (!id) throw new Error('O app do LinkedIn ainda não foi configurado.');
  const u = new URL('https://www.linkedin.com/oauth/v2/authorization');
  u.search = form({ response_type: 'code', client_id: id, redirect_uri: retorno(), state: R.estado(usuarioId, m === 'perfil' ? 'linkedinperfil' : 'linkedin'), scope: escoposDoModo(m) }).toString();
  return u.toString();
}
/** Qual modo o state assinado pede (null = state inválido). */
function modoDoEstado(state, usuarioId) {
  if (R.confereEstado(state, 'linkedin', usuarioId)) return 'pagina';
  if (R.confereEstado(state, 'linkedinperfil', usuarioId)) return 'perfil';
  return null;
}
/** Mensagem para o painel quando o OAuth ou a API da Página falha (Community Management ainda em análise). */
function mensagemFalhaOAuth({ error, error_description, message, modo, status } = {}) {
  const err = String(error || '');
  const desc = String(error_description || message || '');
  if (/^user_cancelled/.test(err)) return 'Conexão cancelada no LinkedIn.';
  const texto = `${err} ${desc}`.toLowerCase();
  const recusa = status === 403
    || /unauthorized_scope|invalid_scope|access_denied|insufficient|community management|w_organization_social|rw_organization_admin|partnerapi|not (been )?approved|negou a permiss/.test(texto);
  if ((modo === 'pagina' && err) || recusa) return AVISO_APROVACAO;
  if (err || desc) return err ? `O LinkedIn não autorizou: ${String(desc || err).slice(0, 200)}` : desc;
  return 'O LinkedIn não autorizou a conexão. Tente de novo.';
}
const expira = (seg) => (seg ? tempo.local(new Date(Date.now() + Number(seg) * 1000)) : null);

async function trocarCodigo(code, modo) {
  const { id, secret } = credenciais(modo === 'pagina' ? 'pagina' : 'perfil');
  const { json } = await pedir('https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ grant_type: 'authorization_code', code, redirect_uri: retorno(), client_id: id, client_secret: secret }) });
  if (!json.access_token) throw new Error('O LinkedIn não devolveu o token de acesso. Tente conectar de novo.');
  return json;
}

/** Páginas em que a pessoa pode publicar (administrador, editor de conteúdo ou publicador de anúncios). */
async function paginasDoToken(token) {
  const h = { ...cab(), Authorization: `Bearer ${token}` };
  const { json } = await pedir(`${API}/rest/organizationAcls?q=roleAssignee&state=APPROVED&count=50`, { headers: h });
  const ok = new Set(['ADMINISTRATOR', 'CONTENT_ADMIN', 'DIRECT_SPONSORED_CONTENT_POSTER']);
  const urns = [...new Set((json.elements || []).filter((x) => ok.has(x.role) && /^urn:li:organization:\d+$/.test(x.organization || '')).map((x) => x.organization))];
  const saida = [];
  for (const urn of urns) {
    const id = urn.split(':').pop();
    let nome = null, usuario = null;
    try {
      const o = (await pedir(`${API}/v2/organizations/${id}?projection=(localizedName,vanityName)`, { headers: h })).json;
      nome = o.localizedName || null; usuario = o.vanityName || null;
    } catch { /* sem o nome: usa o número */ }
    saida.push({ urn, nome: nome || `Página do LinkedIn ${id}`, usuario });
  }
  return saida;
}

function guardar(lista, t, usuarioId, extra = {}) {
  const atual = R.contaAtiva('linkedin');
  const manter = atual && lista.some((x) => x.urn === atual.conta_id) ? atual.conta_id : lista[0].urn;
  lista.forEach((x) => R.salvarConta({ rede: 'linkedin', conta_id: x.urn, nome: x.nome, usuario: x.usuario ? `linkedin.com/company/${x.usuario}` : (x.sub ? 'perfil pessoal' : null),
    token: t.access_token, refresh: t.refresh_token || null, expira_em: expira(t.expires_in), dados: { tipo: x.sub ? 'perfil' : 'pagina', ...extra }, ativo: x.urn === manter }, usuarioId));
  const ativa = R.contaAtiva('linkedin'); if (!ativa || ativa.conta_id !== manter) { const c = one(`SELECT id FROM social_contas WHERE rede='linkedin' AND conta_id=?`, manter); if (c) R.ativar(c.id); }
}

/** Volta do LinkedIn: troca o código, acha a(s) Página(s) e grava a conta. Liga a rede e solta as cópias guardadas. */
async function retornoOAuth(code, usuarioId, modo) {
  const m = modo === 'pagina' || modo === 'perfil' ? modo : modoPadrao();
  const t = await trocarCodigo(code, m);
  let r;
  if (m === 'perfil') {
    const { json: p } = await pedir(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    if (!p.sub) throw new Error('Não consegui ler o perfil do LinkedIn.');
    guardar([{ urn: `urn:li:person:${p.sub}`, nome: p.name || 'Perfil pessoal', sub: p.sub }], t, usuarioId);
    r = { modo: m, perfil: 1 };
  } else {
    const paginas = await paginasDoToken(t.access_token);
    if (!paginas.length) throw new Error('Nenhuma Página do LinkedIn apareceu. Confira se você é administrador da página "HOUSE Gestão Imobiliária" e se o app foi verificado por ela.');
    guardar(paginas, t, usuarioId);
    r = { modo: m, paginas: paginas.length };
  }
  return { ...r, ...aoConectar() };
}

/** Conexão sem o diálogo: token do gerador do portal de desenvolvedores + número da Página. Nunca devolve nem registra o token. */
async function conectarComToken(token, organizacao, usuarioId) {
  token = String(token || '').trim();
  const id = String(organizacao || '').replace(/^urn:li:organization:/, '').trim();
  if (token.length < 30) throw new Error('Cole o token de acesso inteiro.');
  if (!/^\d{3,15}$/.test(id)) throw new Error('Informe o número da Página (o que aparece em linkedin.com/company/<número>/admin).');
  let nome = null, usuario = null;
  try {
    const o = (await pedir(`${API}/v2/organizations/${id}?projection=(localizedName,vanityName)`, { headers: { ...cab(), Authorization: `Bearer ${token}` } })).json;
    nome = o.localizedName || null; usuario = o.vanityName || null;
  } catch { /* o token pode postar mesmo sem ler o nome */ }
  guardar([{ urn: `urn:li:organization:${id}`, nome: nome || `Página do LinkedIn ${id}`, usuario }], { access_token: token, expires_in: 60 * 86400 - 3600 }, usuarioId, { via: 'token' });
  return { modo: 'token', paginas: 1, ...aoConectar() };
}

// ------------------------------------------------------------------ token (renovação)
async function tokenValido(conta) {
  const tk = R.decifra(conta.token);
  if (!tk) throw new Error('Conexão do LinkedIn perdida: conecte de novo.');
  const vence = conta.expira_em ? tempo.instante(conta.expira_em).getTime() : 0;
  if (!vence || vence - Date.now() > 3 * 86400e3) return tk;
  const refresh = R.decifra(conta.refresh);
  if (!refresh) {
    if (vence < Date.now()) throw new Error('O acesso do LinkedIn venceu (vale 60 dias). Conecte a conta de novo em Contas conectadas.');
    return tk;
  }
  const { json } = await pedir('https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ grant_type: 'refresh_token', refresh_token: refresh, client_id: credenciaisDaConta(conta).id, client_secret: credenciaisDaConta(conta).secret }) });
  if (!json.access_token) throw new Error('O LinkedIn não renovou o acesso. Conecte a conta de novo.');
  run('UPDATE social_contas SET token=?, refresh=coalesce(?, refresh), expira_em=? WHERE id=?', R.cifra(json.access_token), R.cifra(json.refresh_token || null), expira(json.expires_in), conta.id);
  return json.access_token;
}

// ------------------------------------------------------------------ texto do post
/** Escapa os caracteres reservados do formato "little" do LinkedIn (senão o texto é cortado). */
const escapar = (t) => String(t || '').replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
/**
 * Texto do post: o resumo (sem telefone nem hashtag), o convite com o link rastreado e até 4 hashtags de verdade.
 * `resumo` é o texto limpo do Google; `tags` é a linha de hashtags do Instagram.
 */
function texto({ resumo, link: url, tags, chamada = 'Veja os detalhes e agende uma visita' }) {
  const corpo = String(resumo || '').replace(/#\S+/g, '').replace(/[ \t]+\n/g, '\n').trim();
  const hs = [...new Set(String(tags || '').split(/\s+/).filter((h) => /^#[\p{L}\p{N}]{2,40}$/u.test(h)).map((h) => h.slice(1)))].slice(0, 4);
  const partes = [escapar(corpo.slice(0, 2300))];
  if (url) partes.push(`${escapar(chamada)}: ${escapar(url)}`);
  if (hs.length) partes.push(hs.map((h) => `{hashtag|\\#|${h}}`).join(' '));
  return partes.join('\n\n').slice(0, 2990);
}

// ------------------------------------------------------------------ publicação (Images API + Posts API)
async function enviarImagem(autor, token, url, alt) {
  const h = { ...cab(), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const ini = (await pedir(`${API}/rest/images?action=initializeUpload`, { method: 'POST', headers: h, body: JSON.stringify({ initializeUploadRequest: { owner: autor } }) })).json.value || {};
  if (!ini.uploadUrl || !ini.image) throw new Error('O LinkedIn não abriu o envio da imagem.');
  const baixa = await fetch(url, { signal: AbortSignal.timeout(50000) });
  if (!baixa.ok) throw new Error(`Não consegui buscar a arte do post (HTTP ${baixa.status}).`);
  const bin = Buffer.from(await baixa.arrayBuffer());
  const up = await fetch(ini.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: bin, signal: AbortSignal.timeout(50000) });
  if (!up.ok) throw new Error(`O LinkedIn recusou a imagem (HTTP ${up.status}).`);
  return { id: ini.image, altText: String(alt || '').slice(0, 300) || undefined };
}
/** Publica agora na Página (ou no perfil) da conta ativa. imagens: endereços públicos das artes (alta resolução). */
async function publicar(conta, { imagens, texto: comentario, alt }) {
  const token = await tokenValido(conta);
  const autor = conta.conta_id;
  const fotos = await Promise.all((imagens || []).slice(0, MAX_IMAGENS).map((u) => enviarImagem(autor, token, u, alt)));
  const corpo = { author: autor, commentary: comentario, visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false };
  if (fotos.length === 1) corpo.content = { media: { id: fotos[0].id, ...(fotos[0].altText ? { altText: fotos[0].altText } : {}) } };
  else if (fotos.length > 1) corpo.content = { multiImage: { images: fotos } };
  const { headers } = await pedir(`${API}/rest/posts`, { method: 'POST', headers: { ...cab(), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const id = headers.get('x-restli-id') || headers.get('x-linkedin-id') || null;
  return { id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
}

// ------------------------------------------------------------------ calendário: incluir a rede e republicar os posts antigos
const lerRedes = (p) => { try { return JSON.parse(p.redes || '[]'); } catch { return []; } };

/** Escolhe um horário livre para cada post: no máximo `porDia` por dia, nunca dois no mesmo horário. Função pura (testável). */
function distribuir({ itens, ocupados, agora, porDia = MAX_POR_DIA, horas = HORAS }) {
  const porData = new Map(); const usados = new Set();
  for (const q of ocupados) { const d = q.slice(0, 10); porData.set(d, (porData.get(d) || 0) + 1); usados.add(q.slice(0, 16)); }
  const hoje = agora.slice(0, 10); const saida = [];
  let dia = hoje;
  for (const item of itens) {
    for (let guarda = 0; guarda < 1500; guarda++) {
      if ((porData.get(dia) || 0) < porDia) {
        const h = horas.find((x) => !usados.has(`${dia} ${x}`) && `${dia} ${x}` > agora);
        if (h) { const q = `${dia} ${h}`; usados.add(q); porData.set(dia, (porData.get(dia) || 0) + 1); saida.push({ ...item, agendado_para: q }); break; }
      }
      dia = tempo.somaDias(dia, 1);
    }
  }
  return saida;
}

/**
 * Deixa o calendário pronto para o LinkedIn (pode rodar quantas vezes quiser; não duplica):
 *   1. os posts ainda por sair (agendado/aguardando) ganham "linkedin" nas redes;
 *   2. cada post já publicado (ou que ficou "pronto para postar") ganha UMA cópia só do LinkedIn, num horário livre
 *      (no máximo 3 por dia na rede), guardada como "pausado" até a conta conectar.
 * Com simular:true só devolve o plano.
 */
function preparar({ simular = false, agora = tempo.local() } = {}) {
  const futuros = all(`SELECT id, redes FROM social_posts WHERE status IN ('agendado','aguardando') AND agendado_para > ?`, agora).filter((p) => !lerRedes(p).includes('linkedin'));
  if (!simular) futuros.forEach((p) => run(`UPDATE social_posts SET redes=? WHERE id=?`, JSON.stringify([...lerRedes(p), 'linkedin']), p.id));
  const copias = new Set(all(`SELECT chave FROM social_posts WHERE chave LIKE ?`, `%${CHAVE_COPIA}`).map((r) => r.chave));
  const antigos = all(`SELECT * FROM social_posts WHERE status IN ('publicado','parcial','pronto_manual') AND chave NOT LIKE '%#%' ORDER BY agendado_para, id`)
    .filter((p) => !lerRedes(p).includes('linkedin')).filter((p) => !copias.has(p.chave + CHAVE_COPIA));
  // horários já tomados na rede: tudo o que sai (ou vai sair) no LinkedIn daqui para frente
  const ocupados = all(`SELECT agendado_para, status, redes FROM social_posts WHERE agendado_para > ? AND status <> 'cancelado'`, agora)
    .filter((p) => ['agendado', 'aguardando'].includes(p.status) || lerRedes(p).includes('linkedin')).map((p) => p.agendado_para);
  const plano = distribuir({ itens: antigos, ocupados, agora });
  if (!simular) {
    for (const p of plano) {
      run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem,motivo) VALUES(?,?,?,?,?,?,?,?,?,'pausado',?,?,?)`,
        p.chave + CHAVE_COPIA, p.tipo, p.ref, p.titulo, p.legenda, p.hashtags, p.link, p.slides, p.agendado_para, JSON.stringify(['linkedin']), p.origem === 'auto' ? 'auto' : 'calendario', 'Aguardando a conexão do LinkedIn.');
    }
  }
  return { incluidos: futuros.length, copias: plano.length, ultimaCopia: plano.length ? plano[plano.length - 1].agendado_para : null, plano: plano.map((p) => ({ id: p.id, agendado_para: p.agendado_para })) };
}

/** Liga a rede nos ajustes e libera as cópias guardadas (só chamar com a conta já gravada). */
function ligar() {
  planos.salvaAjustes({ redes: { linkedin: true } });
  const r = run(`UPDATE social_posts SET status='agendado', motivo=NULL, atualizado_em=datetime('now','localtime') WHERE status='pausado' AND chave LIKE ? AND agendado_para > ?`, `%${CHAVE_COPIA}`, tempo.local());
  return { copias_liberadas: r.changes };
}
function aoConectar() {
  let p = {};
  try { p = preparar(); } catch (e) { console.error('[linkedin] preparar', e.message); }
  return { ...ligar(), incluidos: p.incluidos || 0, copias: p.copias || 0 };
}

/** Resumo para a tela de contas. */
function estado() {
  const conta = R.contaAtiva('linkedin');
  const c = (sql, ...a) => (one(sql, ...a) || {}).n || 0;
  return {
    configurado: disponivel(), retorno: retorno(), modo: modoPadrao(), escopos: escoposDoModo(modoPadrao()),
    aviso: modoPadrao() === 'perfil' ? AVISO_PERFIL : null, appPagina: appPaginaConfigurado(), versao: VERSAO(),
    ligado: planos.ajustes().redes.linkedin === true,
    conta: conta ? { id: conta.id, nome: conta.nome, tipo: conta.dados ? ((() => { try { return JSON.parse(conta.dados).tipo; } catch { return null; } })()) : null, expira_em: conta.expira_em, ultimo_erro: conta.ultimo_erro } : null,
    agendados: c(`SELECT count(*) n FROM social_posts WHERE status='agendado' AND agendado_para > ? AND redes LIKE '%"linkedin"%'`, tempo.local()),
    copias_guardadas: c(`SELECT count(*) n FROM social_posts WHERE status='pausado' AND chave LIKE ?`, `%${CHAVE_COPIA}`),
  };
}

module.exports = { disponivel, link, modoPadrao, modoDoEstado, credenciais, escoposDoModo, AVISO_PERFIL, AVISO_APROVACAO, mensagemFalhaOAuth, retornoOAuth, conectarComToken, tokenValido, texto, escapar, publicar, distribuir, preparar, ligar, estado, CHAVE_COPIA, HORAS, MAX_POR_DIA };
