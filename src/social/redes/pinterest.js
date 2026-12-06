// Redes e publicações · PINTEREST (conta comercial da HOUSE), API v5.
//
//   Conectar:   OAuth do Pinterest (app em developers.pinterest.com: PINTEREST_APP_ID / PINTEREST_APP_SECRET).
//               Escopos: boards:read boards:write pins:read pins:write user_accounts:read.
//   Publicar:   um pin por post (imóvel, blog, bairro…), com a arte em alta resolução (a mesma do Facebook),
//               link rastreado /r/<id>p (conta o clique e leva à página pública com utm_source=pinterest).
//   Boards:     criados sozinhos por tipo e cidade ("Casas em condomínio em Campinas", "Blog da HOUSE…").
//   Acesso:     o app novo nasce em TRIAL: pins e boards criados ficam visíveis só para o dono (sandbox). Por isso, com
//               PINTEREST_ACESSO diferente de "standard", a conta conecta mas fica DESLIGADA ("Usar esta" liga à mão,
//               para teste). Com o Standard aprovado, PINTEREST_ACESSO=standard: a conta conecta ligada, a rede entra
//               nos Ajustes e os posts antigos ganham o pin (no máximo PINTEREST_MAX_DIA por dia, padrão 3).
//
// Os tokens ficam cifrados em social_contas (a mesma cifra das outras redes). Nada daqui devolve token.
// redes.js é carregado sob demanda (ele carrega este arquivo): evita o ciclo de require.
const R = () => require('../redes');
const P = () => require('../publicar');
const cfg = require('../../config');
const { one, all, run } = require('../../db');
const tempo = require('../tempo');
const planos = require('../planos');

const REDE = 'pinterest';
const ESCOPO = ['boards:read', 'boards:write', 'pins:read', 'pins:write', 'user_accounts:read'];
const HORAS_LIVRES = ['11:15', '15:45', '19:30', '09:45', '12:30', '14:15', '16:45', '18:15', '21:00']; // fora do 07:00, 13:00 e 17:00 do calendário e dos horários das cópias do Threads

const sandbox = () => /^(1|sim|true)$/i.test(String(process.env.PINTEREST_SANDBOX || '').trim());
const API = () => (sandbox() ? 'https://api-sandbox.pinterest.com/v5' : 'https://api.pinterest.com/v5');
const standard = () => String(process.env.PINTEREST_ACESSO || '').toLowerCase().trim() === 'standard' && !sandbox();
const acesso = () => (standard() ? 'standard' : 'trial');
const maxDia = () => Math.max(1, Number(process.env.PINTEREST_MAX_DIA) || 3);
const disponivel = () => !!(process.env.PINTEREST_APP_ID && process.env.PINTEREST_APP_SECRET);
const basic = () => `Basic ${Buffer.from(`${process.env.PINTEREST_APP_ID}:${process.env.PINTEREST_APP_SECRET}`).toString('base64')}`;
const retorno = () => R().retorno(REDE);

// ------------------------------------------------------------------ chamadas
async function chamar(metodo, caminho, { token, json, form, auth } = {}) {
  const o = { method: metodo, headers: {} };
  if (auth) o.headers.Authorization = auth; else if (token) o.headers.Authorization = `Bearer ${token}`;
  if (json) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(json); }
  if (form) { o.headers['Content-Type'] = 'application/x-www-form-urlencoded'; o.body = new URLSearchParams(form).toString(); }
  const r = await fetch(`${API()}${caminho}`, { ...o, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(String(j.message || j.error_description || j.error || `Pinterest HTTP ${r.status}`).slice(0, 300));
    e.status = r.status; e.codigo = j.code; throw e;
  }
  return j;
}

// ------------------------------------------------------------------ conectar
function link(usuarioId) {
  const u = new URL('https://www.pinterest.com/oauth/');
  u.search = new URLSearchParams({ client_id: process.env.PINTEREST_APP_ID, redirect_uri: retorno(), response_type: 'code', scope: ESCOPO.join(','), state: R().estado(usuarioId, REDE) }).toString();
  return u.toString();
}
const expiraEm = (seg) => (seg ? tempo.local(new Date(Date.now() + Number(seg) * 1000)) : null);

async function aoVoltar(code, usuarioId) {
  const t = await chamar('POST', '/oauth/token', { auth: basic(), form: { grant_type: 'authorization_code', code, redirect_uri: retorno(), continuous_refresh: 'true' } });
  if (!t.access_token) throw new Error('O Pinterest não devolveu o acesso. Tente conectar de novo.');
  const eu = await chamar('GET', '/user_account', { token: t.access_token });
  if (eu.account_type && eu.account_type !== 'BUSINESS') throw new Error('Esta conta do Pinterest não é comercial. Converta em pinterest.com/business/convert e conecte de novo.');
  const ligada = standard();
  R().salvarConta({ rede: REDE, conta_id: String(eu.username || eu.id), nome: eu.business_name || eu.username, usuario: eu.username ? `@${eu.username}` : null,
    token: t.access_token, refresh: t.refresh_token || null, expira_em: expiraEm(t.expires_in), dados: { acesso: acesso(), boards: {} }, ativo: ligada }, usuarioId);
  const c = one(`SELECT id FROM social_contas WHERE rede=? AND conta_id=?`, REDE, String(eu.username || eu.id));
  let retro = null;
  if (ligada) {
    if (c) R().ativar(c.id);
    planos.salvaAjustes({ redes: { [REDE]: true } });
    try { retro = await prepararRetroativos(); } catch (e) { console.error('[pinterest] retroativos', e.message); }
  } else if (c) {
    run('UPDATE social_contas SET ultimo_erro=? WHERE id=?', 'Acesso Trial: no Pinterest os pins só você vê. Fica desligada até o Standard ser aprovado (PINTEREST_ACESSO=standard).', c.id);
  }
  return { acesso: acesso(), ativa: ligada, retroativos: retro };
}

/** Access token válido: renova (refresh token) quando falta menos de 1 dia. */
async function tokenDe(conta) {
  const exp = conta.expira_em ? tempo.instante(conta.expira_em).getTime() : 0;
  const atual = R().decifra(conta.token);
  if (atual && (!exp || exp - Date.now() > 24 * 3600e3)) return atual;
  const refresh = R().decifra(conta.refresh);
  if (!refresh) { if (atual) return atual; throw new Error('Conexão do Pinterest perdida: conecte de novo.'); }
  const t = await chamar('POST', '/oauth/token', { auth: basic(), form: { grant_type: 'refresh_token', refresh_token: refresh } });
  run('UPDATE social_contas SET token=?, refresh=coalesce(?, refresh), expira_em=? WHERE id=?', R().cifra(t.access_token), R().cifra(t.refresh_token), expiraEm(t.expires_in), conta.id);
  return t.access_token;
}

// ------------------------------------------------------------------ boards (por tipo e cidade)
const sa = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** "Casa em condomínio" → "Casas em condomínio"; "Sala comercial" → "Salas comerciais"; "Apartamento" → "Apartamentos". */
function plural(tipo) {
  const [p, ...resto] = String(tipo || '').trim().split(/\s+/);
  if (!p) return 'Imóveis';
  const pl = (w) => (/ão$/i.test(w) ? w.replace(/ão$/i, 'ões') : /l$/i.test(w) ? w.replace(/l$/i, 'is') : /[sx]$/i.test(w) ? w : /[aeiouáéíóúâêôãõ]$/i.test(w) ? `${w}s` : `${w}es`);
  const ADJ = /^(comercial|residencial|rural|industrial)$/i;
  return [pl(p), ...resto.map((w) => (ADJ.test(w) ? pl(w) : w))].join(' ');
}
const marca = () => cfg.CLIENTE_NOME || 'HOUSE';

/** O board de um post: { nome, descricao }. Nunca cita endereço, só tipo e cidade. */
function boardDe(post, v) {
  const im = v && v.x && v.x.imovel;
  if ((post.tipo === 'imovel' || post.tipo === 'signature') && im) {
    const cidade = im.cidade || 'Campinas';
    const tipo = plural(im.tipo || 'Imóvel');
    const sig = post.tipo === 'signature' || (v.x && require('../conteudo').ehSignature(im));
    const nome = sig ? `${marca()} Signature: ${tipo} em ${cidade}` : `${tipo} em ${cidade}`;
    return { nome: nome.slice(0, 100), descricao: `${tipo} à venda e para alugar em ${cidade}, com a ${marca()} Gestão Imobiliária. Fotos, valores e agendamento de visita no site.` };
  }
  if (post.tipo === 'blog') return { nome: `Blog ${marca()}: dicas de imóveis`, descricao: `Guias e dicas para comprar, vender e alugar imóvel em Campinas e região, do blog da ${marca()}.` };
  if (post.tipo === 'bairro') return { nome: 'Guias de bairros de Campinas e região', descricao: `Como é morar em cada bairro e condomínio de Campinas e região, pela ${marca()} Gestão Imobiliária.` };
  if (post.tipo === 'revista' || post.tipo === 'novidades') return { nome: `Imóveis novos e revista ${marca()}`, descricao: `Os imóveis novos e a revista da semana da ${marca()} Gestão Imobiliária.` };
  return { nome: 'Dicas para comprar, vender e alugar imóvel', descricao: `Dicas, mitos e verdades e perguntas do mercado imobiliário, pela ${marca()} Gestão Imobiliária.` };
}

function guardaBoards(conta, boards) {
  let d = {}; try { d = JSON.parse(conta.dados || '{}'); } catch { d = {}; }
  d.boards = boards; conta.dados = JSON.stringify(d);
  run('UPDATE social_contas SET dados=? WHERE id=?', conta.dados, conta.id);
}
const boardsGuardados = (conta) => { try { return JSON.parse(conta.dados || '{}').boards || {}; } catch { return {}; } };

async function listarBoards(token) {
  const out = []; let bookmark;
  for (let i = 0; i < 6; i++) {
    const j = await chamar('GET', `/boards?page_size=250${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`, { token });
    out.push(...(j.items || [])); bookmark = j.bookmark;
    if (!bookmark) break;
  }
  return out;
}
/** Id do board (acha pelo nome ou cria). Lembra no banco para não listar de novo a cada pin. */
async function boardId(conta, token, { nome, descricao }, { refazer = false } = {}) {
  const chave = sa(nome);
  const guard = boardsGuardados(conta);
  if (!refazer && guard[chave]) return guard[chave];
  const achou = (await listarBoards(token)).find((b) => sa(b.name) === chave);
  let id = achou && achou.id;
  if (!id) id = (await chamar('POST', '/boards', { token, json: { name: nome, description: descricao, privacy: 'PUBLIC' } })).id;
  guardaBoards(conta, { ...guard, [chave]: id });
  return id;
}

// ------------------------------------------------------------------ publicar um pin
const hojeSql = () => tempo.hoje();
/** Pins que já saíram hoje (para a trava de 3 por dia). */
const pinsHoje = () => (one(`SELECT count(*) n FROM social_posts WHERE substr(coalesce(publicado_em, ''),1,10)=? AND resultado LIKE '%"pinterest":{"ok":true,"id":%' AND resultado NOT LIKE '%"pinterest":{"ok":true,"id":null%'`, hojeSql()) || {}).n || 0;
/** O mesmo imóvel/texto não vira dois pins (o Pinterest pune repetido): reaproveita o que já saiu. */
function pinAnterior(post) {
  if (!post.ref || !['imovel', 'signature', 'blog', 'bairro'].includes(post.tipo)) return null;
  for (const o of all(`SELECT id, resultado FROM social_posts WHERE tipo=? AND ref=? AND id<>? AND resultado LIKE '%"pinterest":{"ok":true,"id":%' ORDER BY id`, post.tipo, post.ref, post.id)) {
    let r = {}; try { r = JSON.parse(o.resultado || '{}'); } catch { r = {}; }
    if (r.pinterest && r.pinterest.ok && r.pinterest.id) return r.pinterest;
  }
  return null;
}

/** Descrição do pin: texto sem telefone (a legenda do Google já vem limpa) + algumas hashtags, até 800 caracteres. */
function descricao(legenda, tags) {
  const t = tags ? `\n\n${tags}` : '';
  return `${String(legenda || '').replace(/\s+\n/g, '\n').trim().slice(0, 800 - t.length)}${t}`.slice(0, 800);
}

/**
 * Publica o pin de um post. ctx = { post, v, imagem, legenda, tags, link } (montado em publicar.js).
 * Devolve { id, url } como as outras redes; "pulado" quando o pin não deve sair (repetido ou trava do dia).
 */
async function publicar(conta, ctx) {
  const { post, v } = ctx;
  const antes = pinAnterior(post);
  if (antes) return { id: null, url: antes.url || null, pulado: 'Este conteúdo já tem pin; não repete.' };
  if (pinsHoje() >= maxDia()) throw new Error(`Limite de ${maxDia()} pins por dia atingido; tento de novo na próxima rodada.`);
  const token = await tokenDe(conta);
  const alvo = boardDe(post, v);
  const titulo = String(post.titulo || alvo.nome).replace(/\s+/g, ' ').trim().slice(0, 100);
  const corpo = (id) => ({
    board_id: id, title: titulo, link: ctx.link,
    description: descricao(ctx.legenda, ctx.tags),
    alt_text: String(ctx.alt || titulo).slice(0, 500),
    media_source: { source_type: 'image_url', url: ctx.imagem },
  });
  let bid = await boardId(conta, token, alvo);
  let pin;
  try { pin = await chamar('POST', '/pins', { token, json: corpo(bid) }); } catch (e) {
    if (e.status !== 404 && e.status !== 400) throw e;
    if (!/board/i.test(e.message)) throw e;
    bid = await boardId(conta, token, alvo, { refazer: true }); // o board foi apagado no Pinterest: acha ou cria de novo
    pin = await chamar('POST', '/pins', { token, json: corpo(bid) });
  }
  return { id: String(pin.id), url: `https://www.pinterest.com/pin/${pin.id}/` };
}

// ------------------------------------------------------------------ posts antigos ganham o pin
// só o que tem página própria vira pin (dica, mito/verdade, pergunta e novidades são cartões sem página: ficam só no Instagram/Facebook)
const PINAVEIS = ['imovel', 'signature', 'blog', 'bairro', 'revista'];
const SEM_PIN = ['pronto_manual', 'publicado', 'parcial'];

/**
 * Cópias para o Pinterest dos posts que JÁ SAÍRAM (ou ficaram prontos para postar) sem pin, e inclusão do Pinterest
 * nos posts que ainda vão sair. Cada cópia é um post novo só do Pinterest (origem 'pinterest'), um por imóvel/texto, nos horários
 * livres do calendário e nunca mais que PINTEREST_MAX_DIA por dia (contando os posts do calendário que já levam Pinterest).
 * Só roda com a conta conectada e ligada. Rodar de novo não duplica.
 */
async function prepararRetroativos({ agora = tempo.local(), simular = false } = {}) {
  const max = maxDia();
  // 1) posts futuros: passam a levar o Pinterest (a trava do dia e o "já tem pin" cuidam do resto)
  const futuros = all(`SELECT id, tipo, agendado_para, redes FROM social_posts WHERE status IN ('agendado','aguardando','pausado') AND origem<>'pinterest' AND agendado_para > ?`, agora).filter((p) => PINAVEIS.includes(p.tipo));
  let incluidos = 0;
  for (const p of futuros) {
    let r = []; try { r = JSON.parse(p.redes || '[]'); } catch { r = []; }
    if (r.includes(REDE)) continue;
    incluidos++;
    if (!simular) run('UPDATE social_posts SET redes=? WHERE id=?', JSON.stringify([...r, REDE]), p.id);
  }
  // 2) o que já passou
  const feitos = new Set(all(`SELECT tipo, ref FROM social_posts WHERE redes LIKE '%"pinterest"%' AND ref IS NOT NULL AND status NOT IN ('cancelado') AND (origem='pinterest' OR resultado LIKE '%"pinterest":{"ok":true%')`).map((r) => `${r.tipo}:${r.ref}`));
  const fila = [];
  for (const p of all(`SELECT * FROM social_posts WHERE status IN (${SEM_PIN.map(() => '?').join(',')}) AND origem<>'pinterest' ORDER BY agendado_para`, ...SEM_PIN)) {
    if (!PINAVEIS.includes(p.tipo)) continue;
    const u = P().resultadoDe(p);
    if (u.pinterest && u.pinterest.ok) continue;
    const k = p.ref ? `${p.tipo}:${p.ref}` : null;
    if (k && ['imovel', 'signature', 'blog', 'bairro'].includes(p.tipo)) { if (feitos.has(k)) continue; feitos.add(k); }
    fila.push(p);
  }
  // vagas: por dia, o que sobra depois dos posts agendados que já levam Pinterest
  const ocupado = new Map();
  const jaOcupa = simular ? new Set(futuros.map((x) => x.id)) : new Set();
  for (const p of all(`SELECT id, agendado_para, redes FROM social_posts WHERE status IN ('agendado','aguardando','pausado') AND agendado_para > ? AND (redes LIKE '%"pinterest"%' OR origem='pinterest')`, agora)) {
    jaOcupa.delete(p.id);
    const d = p.agendado_para.slice(0, 10); ocupado.set(d, (ocupado.get(d) || 0) + 1);
  }
  // simulação: os futuros que ainda não receberam o Pinterest também ocupam vaga
  for (const x of futuros) if (jaOcupa.has(x.id)) { const d = String(x.agendado_para || '').slice(0, 10); if (d) ocupado.set(d, (ocupado.get(d) || 0) + 1); }
  const horasUsadas = new Map();
  for (const p of all(`SELECT agendado_para FROM social_posts WHERE agendado_para > ? AND status<>'cancelado'`, agora)) {
    const d = p.agendado_para.slice(0, 10); if (!horasUsadas.has(d)) horasUsadas.set(d, new Set()); horasUsadas.get(d).add(p.agendado_para.slice(11, 16));
  }
  let dia = agora.slice(0, 10), criados = 0, ultimo = null;
  for (const p of fila) {
    let achou = null;
    for (let t = 0; t < 400 && !achou; t++, dia = achou ? dia : tempo.somaDias(dia, 1)) {
      if ((ocupado.get(dia) || 0) >= max) continue;
      const usadas = horasUsadas.get(dia) || new Set();
      const hora = HORAS_LIVRES.find((h) => !usadas.has(h) && `${dia} ${h}` > agora);
      if (hora) achou = `${dia} ${hora}`;
    }
    if (!achou) break;
    ocupado.set(dia, (ocupado.get(dia) || 0) + 1);
    if (!horasUsadas.has(dia)) horasUsadas.set(dia, new Set()); horasUsadas.get(dia).add(achou.slice(11, 16));
    ultimo = achou; criados++;
    if (simular) continue;
    try {
      run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,'pinterest')`, `pin:${p.id}`, p.tipo, p.ref, p.titulo, p.legenda, p.hashtags, p.link, p.slides, achou,
      planos.ajustes().modo === 'aprovar' ? 'aguardando' : 'agendado', JSON.stringify([REDE]));
    } catch (e) { if (!/UNIQUE|duplicate key|unique constraint/i.test(e.message)) throw e; criados--; }
  }
  return { incluidos_futuros: incluidos, copias: criados, ate: ultimo, por_dia: max };
}

// ------------------------------------------------------------------ rotas (registradas em routes/social.js)
/** Rotas do painel (logado). Entram ANTES das rotas genéricas de conta. */
function rotasApi(api, { gestor, audit, falha }) {
  api.get('/social/conectar/pinterest', gestor, (req, res) => {
    if (R().disponivel().demonstracao) falha(400, 'Esta é uma imobiliária de demonstração: as contas de verdade não são ligadas aqui.');
    if (!disponivel()) falha(400, 'O app do Pinterest ainda não foi configurado (PINTEREST_APP_ID e PINTEREST_APP_SECRET).');
    res.json({ url: link(req.usuario.id) });
  });
  // confere a conexão (só leitura): conta, acesso e boards
  api.get('/social/pinterest/status', gestor, async (req, res) => {
    const c = R().contaAtiva(REDE) || one('SELECT * FROM social_contas WHERE rede=? ORDER BY id DESC LIMIT 1', REDE);
    if (!c) return res.json({ conectada: false, disponivel: disponivel(), acesso: acesso() });
    try {
      const tk = await tokenDe(c);
      const boards = await listarBoards(tk);
      res.json({ conectada: true, ativa: !!c.ativo, acesso: acesso(), sandbox: sandbox(), conta: c.nome, boards: boards.map((b) => b.name), max_por_dia: maxDia() });
    } catch (e) { res.json({ conectada: true, ativa: !!c.ativo, acesso: acesso(), erro: e.message }); }
  });
  // posts antigos ganham o pin (simular=true só mostra o que seria feito)
  api.post('/social/pinterest/retroativos', gestor, async (req, res) => {
    if (!R().contaAtiva(REDE) && !(req.body && req.body.simular)) falha(400, 'Conecte e ligue a conta do Pinterest antes.');
    const r = await prepararRetroativos({ simular: !!(req.body && req.body.simular) });
    audit(req.usuario.id, 'social_pinterest_retroativos', JSON.stringify(r));
    res.json(r);
  });
}
/** Volta do Pinterest ao conectar (navegação comum). Entra ANTES da rota genérica /redes/retorno/:rede. */
function rotasPublico(publico, { A, audit }) {
  publico.get('/redes/retorno/pinterest', async (req, res) => {
    const volta = (msg) => res.redirect(`/#/redes/contas?${new URLSearchParams({ conexao: msg })}`);
    const u = A.usuarioDaSessao(req);
    if (!u || !['adm', 'gestor'].includes(u.perfil)) return volta('Entre como administrador ou gestor para conectar as redes.');
    if (req.query.error) return volta('Conexão cancelada no Pinterest.');
    if (!R().confereEstado(req.query.state, REDE, u.id)) return volta('O pedido de conexão expirou. Tente de novo.');
    try {
      const r = await aoVoltar(String(req.query.code || ''), u.id);
      audit(u.id, 'social_conectou', `pinterest ${JSON.stringify(r)}`);
      volta(r.ativa ? 'ok' : 'Pinterest conectado em modo Trial: os pins só você vê, então a conta ficou desligada até o acesso Standard ser aprovado.');
    } catch (e) { volta(e.message); }
  });
}

module.exports = { REDE, ESCOPO, disponivel, acesso, link, aoVoltar, tokenDe, publicar, boardDe, plural, prepararRetroativos, rotasApi, rotasPublico, maxDia, HORAS_LIVRES };
