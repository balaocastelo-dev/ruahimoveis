// Canal no Telegram da imobiliária (Bot API).
//
//   O gestor cola o token do bot (do @BotFather) e o @ do canal. O token fica cifrado no banco e
//   nunca volta para a tela. "Testar conexão" só chama getChat (não publica nada).
//   A publicação usa sendPhoto (uma foto) ou sendMediaGroup (álbum), com a legenda e o link.
//   A rede nasce desligada; ao conectar, entra no calendário e os posts já publicados ganham
//   uma cópia espaçada (no máximo 3 por dia), que só é liberada nessa hora.
const { one, all, run } = require('../../db');
const tempo = require('../tempo');

const API = 'https://api.telegram.org';
const CAPTION = 1024;
const MAX_FOTOS = 10;
const MAX_REPASSE_POR_DIA = 3;
const HORARIOS_REPASSE = ['08:30', '15:30', '20:30'];
const REDE = 'telegram';

function urlSegura(u) { return String(u || '').replace(/\/bot[^/]+\//, '/bot***/'); }

function traduzErro(m, status) {
  const t = String(m || '').toLowerCase();
  if (status === 401 || /unauthorized/.test(t)) return 'O token do bot não é válido. Confira se copiou o token inteiro do @BotFather.';
  if (/chat not found/.test(t)) return 'Canal não encontrado. Confira o @ e se o bot já foi adicionado ao canal.';
  if (/bot is not a member|not a member/.test(t)) return 'O bot ainda não está no canal. Adicione-o como administrador, com permissão para postar mensagens.';
  if (/need administrator|not enough rights|not have the right|can't change/.test(t)) return 'O bot precisa ser administrador do canal, com permissão para postar mensagens.';
  if (/blocked by the user/.test(t)) return 'O bot foi bloqueado neste canal. Remova o bloqueio e tente de novo.';
  return String(m || 'O Telegram não aceitou o pedido.').slice(0, 300);
}

async function pedir(token, metodo, corpo = null, { timeout = 25000, form } = {}) {
  const url = `${API}/bot${token}/${metodo}`;
  const o = { method: corpo || form ? 'POST' : 'GET', signal: AbortSignal.timeout(timeout) };
  if (form) o.body = form;
  else if (corpo) {
    o.headers = { 'Content-Type': 'application/json' };
    o.body = JSON.stringify(corpo);
  }
  let r, j;
  try {
    r = await fetch(url, o);
    j = await r.json().catch(() => ({}));
  } catch (e) {
    const err = new Error(`Não foi possível falar com o Telegram (${e.message || 'rede'}).`);
    err.status = 0;
    throw err;
  }
  if (!r.ok || j.ok === false) {
    const bruto = (j && j.description) || `HTTP ${r.status}`;
    const e = new Error(traduzErro(bruto, r.status));
    e.status = r.status;
    e.original = String(bruto);
    e.detalhe = { ok: false, error_code: j && j.error_code };
    throw e;
  }
  return j.result;
}

/** Aceita @canal, canal, https://t.me/canal ou o id numérico (-100…). */
function normalizarCanal(canal) {
  let s = String(canal || '').trim();
  if (!s) throw new Error('Informe o @ do canal (por exemplo @housegestaoimobiliaria).');
  s = s.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@+/, '').trim();
  if (/^-?\d{5,}$/.test(s)) return s;
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s)) throw new Error('O @ do canal parece inválido. Use só letras, números e underline, começando com letra.');
  return `@${s}`;
}

function normalizarToken(token) {
  const t = String(token || '').trim();
  if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(t)) throw new Error('Cole o token inteiro do bot, no formato que o @BotFather entrega.');
  return t;
}

async function testar(token, canal) {
  const tk = normalizarToken(token);
  const chat = normalizarCanal(canal);
  const eu = await pedir(tk, 'getMe');
  const c = await pedir(tk, 'getChat', { chat_id: chat });
  if (c.type && c.type !== 'channel') throw new Error('Isso não é um canal público. Crie um canal (não um grupo) e coloque o bot como administrador.');
  let membro;
  try { membro = await pedir(tk, 'getChatMember', { chat_id: c.id, user_id: eu.id }); } catch (e) {
    throw new Error(e.message || 'Não deu para confirmar se o bot é administrador do canal.');
  }
  const admin = membro && (membro.status === 'creator' || membro.status === 'administrator');
  const pode = admin && (membro.status === 'creator' || membro.can_post_messages !== false);
  if (!pode) throw new Error('O bot precisa ser administrador do canal, com permissão para postar mensagens.');
  const usuario = c.username ? `@${c.username}` : null;
  return {
    ok: true,
    chatId: c.id,
    nome: c.title || usuario || String(c.id),
    usuario,
    tipo: c.type || 'channel',
    bot: eu.username ? `@${eu.username}` : (eu.first_name || 'bot'),
  };
}

function redesDe(p) { try { return JSON.parse(p.redes || '[]'); } catch { return []; } }

/** Inclui a rede nos posts ainda agendados (não publica: isso só acontece com a conta conectada e a rede ligada). */
function incluirNosAgendados(rede = REDE) {
  let n = 0;
  for (const p of all(`SELECT id, redes FROM social_posts WHERE status IN ('agendado','aguardando')`)) {
    const r = redesDe(p);
    if (r.includes(rede)) continue;
    r.push(rede);
    run(`UPDATE social_posts SET redes=?, atualizado_em=datetime('now','localtime') WHERE id=?`, JSON.stringify(r), p.id);
    n++;
  }
  return n;
}

function ocupacao() {
  const dias = new Map();
  for (const p of all(`SELECT agendado_para FROM social_posts WHERE status<>'cancelado'`)) {
    const dia = String(p.agendado_para).slice(0, 10);
    const hora = String(p.agendado_para).slice(11, 16);
    if (!dias.has(dia)) dias.set(dia, new Set());
    dias.get(dia).add(hora);
  }
  return dias;
}

function proximoHorario(ocupados, porDia, aPartir) {
  let dia = aPartir;
  for (let i = 0; i < 800; i++) {
    const n = porDia.get(dia) || 0;
    if (n < MAX_REPASSE_POR_DIA) {
      const usados = ocupados.get(dia) || new Set();
      for (const h of HORARIOS_REPASSE) {
        if (!usados.has(h)) return `${dia} ${h}`;
      }
    }
    dia = tempo.somaDias(dia, 1);
  }
  throw new Error('Não achei horário livre no calendário para o repasse do Telegram.');
}

/**
 * Cópia dos posts já publicados, só nesta rede, em horários livres (08:30, 15:30, 20:30),
 * no máximo 3 por dia. Nascem pausadas e só são liberadas quando a conta conecta.
 */
function criarRepasses(rede = REDE, { aPartir } = {}) {
  const origem = `repasse-${rede}`;
  const publicados = all(`SELECT * FROM social_posts WHERE status IN ('publicado','parcial') AND origem<>? ORDER BY coalesce(publicado_em, agendado_para), id`, origem);
  const ocupados = ocupacao();
  const porDia = new Map();
  for (const p of all(`SELECT agendado_para FROM social_posts WHERE origem=? AND status<>'cancelado'`, origem)) {
    const d = String(p.agendado_para).slice(0, 10);
    porDia.set(d, (porDia.get(d) || 0) + 1);
  }
  let inicio = aPartir || tempo.somaDias(tempo.hoje(), 1);
  // Na véspera da apresentação (7/12), o repasse começa no dia 8, para não ocupar a manhã da apresentação.
  if (inicio <= '2026-12-07') inicio = '2026-12-08';
  let n = 0;
  for (const p of publicados) {
    const chave = `repasse:${rede}:${p.id}`;
    if (one('SELECT id FROM social_posts WHERE chave=?', chave)) continue;
    const quando = proximoHorario(ocupados, porDia, inicio);
    const dia = quando.slice(0, 10);
    const hora = quando.slice(11, 16);
    try {
      run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem,editado,versao,motivo)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        chave, p.tipo, p.ref, p.titulo, p.legenda, p.hashtags, p.link, p.slides, quando, 'pausado',
        JSON.stringify([rede]), origem, p.editado ? 1 : 0, p.versao || 1,
        'Esperando a conexão do canal no Telegram.');
    } catch (e) {
      if (/UNIQUE|duplicate key|unique constraint/i.test(e.message)) continue;
      throw e;
    }
    if (!ocupados.has(dia)) ocupados.set(dia, new Set());
    ocupados.get(dia).add(hora);
    porDia.set(dia, (porDia.get(dia) || 0) + 1);
    n++;
  }
  return n;
}

function ativarRepasses(rede = REDE) {
  const r = run(`UPDATE social_posts SET status='agendado', motivo=NULL, atualizado_em=datetime('now','localtime')
    WHERE origem=? AND status='pausado' AND agendado_para > ?`, `repasse-${rede}`, tempo.local());
  return r.changes || 0;
}

function prepararCalendario({ ativar = false, aPartir } = {}) {
  const agendados = incluirNosAgendados(REDE);
  const repasses = criarRepasses(REDE, { aPartir });
  const ativados = ativar ? ativarRepasses(REDE) : 0;
  return { agendados, repasses, ativados };
}

async function conectar(token, canal, usuarioId) {
  const info = await testar(token, canal);
  const R = require('../redes');
  const planos = require('../planos');
  R.salvarConta({
    rede: REDE,
    conta_id: String(info.chatId),
    nome: info.nome,
    usuario: info.usuario,
    token,
    dados: { tipo: info.tipo, bot: info.bot },
    ativo: 1,
  }, usuarioId);
  const gravada = one('SELECT id FROM social_contas WHERE rede=? AND conta_id=?', REDE, String(info.chatId));
  if (gravada) R.ativar(gravada.id);
  planos.salvaAjustes({ redes: { telegram: true } });
  const cal = prepararCalendario({ ativar: true });
  return { nome: info.nome, usuario: info.usuario, bot: info.bot, ...cal };
}

function urlDoPost(usuario, chatId, messageId) {
  if (usuario) return `https://t.me/${String(usuario).replace(/^@/, '')}/${messageId}`;
  const n = String(chatId || '').replace(/^-100/, '');
  if (n && messageId) return `https://t.me/c/${n}/${messageId}`;
  return null;
}

async function enviarComUrl(token, chatId, imagens, caption) {
  if (imagens.length === 1) {
    const r = await pedir(token, 'sendPhoto', { chat_id: chatId, photo: imagens[0], caption, disable_notification: false });
    return r;
  }
  const media = imagens.slice(0, MAX_FOTOS).map((u, i) => ({ type: 'photo', media: u, ...(i === 0 ? { caption } : {}) }));
  const r = await pedir(token, 'sendMediaGroup', { chat_id: chatId, media }, { timeout: 50000 });
  return Array.isArray(r) ? r[0] : r;
}

async function baixar(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'CorretorDoFuturo/1.0 (Telegram)' } });
  if (!r.ok) throw new Error(`a arte respondeu ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function enviarComUpload(token, chatId, imagens, caption) {
  const bufs = await Promise.all(imagens.slice(0, MAX_FOTOS).map((u) => baixar(u)));
  if (bufs.length === 1) {
    const f = new FormData();
    f.set('chat_id', String(chatId));
    if (caption) f.set('caption', caption);
    f.set('photo', new Blob([bufs[0]], { type: 'image/jpeg' }), 'foto.jpg');
    return pedir(token, 'sendPhoto', null, { form: f, timeout: 50000 });
  }
  const f = new FormData();
  f.set('chat_id', String(chatId));
  const media = bufs.map((_, i) => ({ type: 'photo', media: `attach://foto${i}.jpg`, ...(i === 0 && caption ? { caption } : {}) }));
  f.set('media', JSON.stringify(media));
  bufs.forEach((b, i) => f.set(`foto${i}.jpg`, new Blob([b], { type: 'image/jpeg' }), `foto${i}.jpg`));
  const r = await pedir(token, 'sendMediaGroup', null, { form: f, timeout: 50000 });
  return Array.isArray(r) ? r[0] : r;
}

async function publicar(conta, { imagens, legenda }) {
  const R = require('../redes');
  const token = R.decifra(conta.token);
  if (!token) throw new Error('Conexão do Telegram perdida: cole de novo o token do bot.');
  const fotos = (imagens || []).filter(Boolean).slice(0, MAX_FOTOS);
  if (!fotos.length) throw new Error('Não há foto para publicar no Telegram.');
  const caption = String(legenda || '').slice(0, CAPTION);
  const chatId = conta.usuario || conta.conta_id;
  let r;
  try {
    r = await enviarComUrl(token, chatId, fotos, caption);
  } catch (e) {
    if (!/failed to get HTTP URL content|wrong file identifier|wrong type of the web page content|failed to get|WEBPAGE_[A-Z_]+|failed to send message #\d+/i.test(e.original || e.message)) throw e;
    r = await enviarComUpload(token, chatId, fotos, caption);
  }
  const id = r && (r.message_id || r.id);
  return { id, url: urlDoPost(conta.usuario, conta.conta_id, id) };
}

module.exports = {
  testar, conectar, publicar, prepararCalendario, incluirNosAgendados, criarRepasses, ativarRepasses,
  normalizarCanal, normalizarToken, urlSegura, CAPTION,
};
