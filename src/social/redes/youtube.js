// Redes e publicações · YouTube Shorts dos imóveis.
//
//   Conexão: OAuth do Google com youtube.upload, youtube.readonly e youtube.force-ssl (o canal da imobiliária; force-ssl entra na próxima reconexão, o token atual segue válido para enviar Shorts). Usa YOUTUBE_CLIENT_ID/SECRET
//   ou, sem eles, o mesmo projeto do Google do Drive (GOOGLE_CLIENT_ID/SECRET), com a YouTube Data API v3
//   ligada e o endereço de volta <site>/redes/retorno-youtube cadastrado.
//   Fila: social_videos. O ciclo do agendador põe na fila os imóveis do portal que ainda não têm Short
//   (até youtube_por_dia por dia, estilos alternados) — só com o YouTube LIGADO e o canal conectado.
//   Robô: o vídeo NÃO é montado na Vercel (ffmpeg + voz levam minutos e passam do limite da função). O
//   GitHub Actions (scripts/shorts/youtube-shorts.yml → .github/workflows/) pega a fila em /social-video/fila com o token do
//   robô, monta com scripts/shorts/render.py, envia direto ao YouTube e devolve o resultado.
const crypto = require('crypto');
const cfg = require('../../config');
const { one, all, run, getConfig, setConfig } = require('../../db');
const R = require('../redes');
const tempo = require('../tempo');
const { capa: textoCapa, roteiro, ESTILOS, NOMES } = require('../../video/roteiro');

const ESCOPO = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.force-ssl'].join(' ');
const PRIVACIDADES = ['public', 'unlisted', 'private'];

// ------------------------------------------------------------------ chaves e estado
const cliente = () => ({ id: process.env.YOUTUBE_CLIENT_ID || cfg.GOOGLE_CLIENT_ID, segredo: process.env.YOUTUBE_CLIENT_SECRET || cfg.GOOGLE_CLIENT_SECRET });
const disponivel = () => !!(cliente().id && cliente().segredo);
const origem = () => String(cfg.PUBLIC_URL || cfg.BASE_URL || '').replace(/\/+$/, '');
const retorno = () => `${origem()}/redes/retorno-youtube`;
const segredo = () => crypto.createHash('sha256').update('herrera-youtube:' + (process.env.DATABASE_URL || cfg.DATABASE_URL || cfg.SECRET_KEY)).digest();
function estado(usuarioId) {
  const corpo = `youtube.${usuarioId}.${Date.now()}`;
  return `${corpo}.${crypto.createHmac('sha256', segredo()).update(corpo).digest('hex').slice(0, 24)}`;
}
function confereEstado(s, usuarioId) {
  const [r, u, t, ass] = String(s || '').split('.');
  if (r !== 'youtube' || Number(u) !== usuarioId || Date.now() - Number(t) > 20 * 60e3 || !ass) return false;
  const esp = crypto.createHmac('sha256', segredo()).update(`${r}.${u}.${t}`).digest('hex').slice(0, 24);
  return ass.length === esp.length && crypto.timingSafeEqual(Buffer.from(ass), Buffer.from(esp));
}

function ajustes() {
  const por = Number(getConfig('youtube_por_dia'));
  const priv = getConfig('youtube_privacidade');
  return {
    ligado: getConfig('youtube_ligado') === '1', // DESLIGADO por padrão
    por_dia: por >= 0 && por <= 6 && getConfig('youtube_por_dia') !== null ? por : 1,
    privacidade: PRIVACIDADES.includes(priv) ? priv : 'public',
  };
}
function salvaAjustes(b = {}) {
  if (b.ligado !== undefined) setConfig('youtube_ligado', b.ligado ? '1' : '0');
  if (b.por_dia !== undefined) { const n = Math.max(0, Math.min(6, Math.round(Number(b.por_dia) || 0))); setConfig('youtube_por_dia', String(n)); }
  if (b.privacidade !== undefined && PRIVACIDADES.includes(b.privacidade)) setConfig('youtube_privacidade', b.privacidade);
  return ajustes();
}
function tokenRobo({ criar = false } = {}) {
  let t = getConfig('youtube_robo_token');
  if (!t && criar) { t = crypto.randomBytes(24).toString('hex'); setConfig('youtube_robo_token', t); }
  return t || null;
}
function confereRobo(veio) {
  const t = tokenRobo();
  veio = String(veio || '');
  return !!t && veio.length === t.length && crypto.timingSafeEqual(Buffer.from(veio), Buffer.from(t));
}

// ------------------------------------------------------------------ OAuth
async function pedir(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.timeout || 25000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const m = (j.error && (j.error.message || j.error.status || j.error)) || j.error_description || `HTTP ${r.status}`;
    const e = new Error(String(m).slice(0, 300)); e.status = r.status; throw e;
  }
  return j;
}
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
function link(usuarioId) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = form({ client_id: cliente().id, redirect_uri: retorno(), response_type: 'code', scope: ESCOPO, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true', state: estado(usuarioId) }).toString();
  return u.toString();
}
async function tokenAcesso(refresh) {
  const j = await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ client_id: cliente().id, client_secret: cliente().segredo, refresh_token: refresh, grant_type: 'refresh_token' }) });
  return { token: j.access_token, expira: j.expires_in };
}
async function voltar(code, usuarioId) {
  const t = await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ code, client_id: cliente().id, client_secret: cliente().segredo, redirect_uri: retorno(), grant_type: 'authorization_code' }) });
  if (!t.refresh_token) throw new Error('O Google não devolveu a autorização permanente. Tente conectar de novo.');
  const c = await pedir('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${t.access_token}` } });
  const canal = (c.items || [])[0];
  if (!canal) throw new Error('Essa conta do Google ainda não tem canal no YouTube. Crie o canal da imobiliária e conecte de novo.');
  R.salvarConta({ rede: 'youtube', conta_id: canal.id, nome: canal.snippet.title, usuario: canal.snippet.customUrl || null, token: null, refresh: t.refresh_token, ativo: true }, usuarioId);
  const nova = one("SELECT id FROM social_contas WHERE rede='youtube' AND conta_id=?", canal.id);
  if (nova) R.ativar(nova.id);
  tokenRobo({ criar: true });
  return { canal: canal.snippet.title };
}

// ------------------------------------------------------------------ fila
// o botão "pausar" das publicações (e a plataforma suspensa) também seguram o YouTube
const pausado = () => { try { return getConfig('plataforma_suspensa') === '1' || !!require('../planos').ajustes().pausado; } catch { return true; } };
const imoveisNoAr = async () => { try { return await require('../../portal/fonte').noAr(); } catch { return []; } };
const ehDemo = (im) => { try { return require('../../portal/dados').ehDemonstracao(im); } catch { return false; } };

/** Põe na fila um imóvel (o estilo alterna sozinho). Devolve a linha da fila ou null se já tem. */
function enfileirar(codigo, { estilo = null, motivo = 'auto' } = {}) {
  const ja = one("SELECT * FROM social_videos WHERE codigo=? AND status IN ('fila','renderizando','publicado')", codigo);
  if (ja) return null;
  const n = (one('SELECT count(*) n FROM social_videos') || {}).n || 0;
  const est = ESTILOS.includes(estilo) ? estilo : ESTILOS[Number(n) % ESTILOS.length];
  run(`INSERT INTO social_videos(codigo, estilo, status, origem) VALUES(?,?,'fila',?)`, codigo, est, motivo);
  return one('SELECT * FROM social_videos WHERE codigo=? ORDER BY id DESC LIMIT 1', codigo);
}

/** Chamado no ciclo do agendador: com o YouTube ligado e o canal conectado, completa a cota do dia. */
async function ciclo() {
  const a = ajustes();
  if (pausado()) return { youtube: 'pausado' };
  if (!a.ligado || !R.contaAtiva('youtube') || !a.por_dia) return { youtube: 'desligado' };
  const hoje = tempo.hoje();
  const feitos = (one(`SELECT count(*) n FROM social_videos WHERE substr(criado_em,1,10)=?`, hoje) || {}).n || 0;
  let falta = a.por_dia - Number(feitos);
  if (falta <= 0) return { youtube: 'cota do dia' };
  // o que já teve Short (ou falhou 3 vezes) não volta sozinho; pelo painel dá para pedir de novo
  const comVideo = new Set(all("SELECT codigo FROM social_videos WHERE status<>'cancelado'").map((r) => r.codigo));
  const novos = [];
  for (const x of await imoveisNoAr()) {
    if (falta <= 0) break;
    if (comVideo.has(x.imovel.codigo) || ehDemo(x.imovel) || (x.imovel.fotos || []).length < 4) continue;
    if (enfileirar(x.imovel.codigo)) { novos.push(x.imovel.codigo); falta--; }
  }
  return { youtube: novos.length ? `na fila: ${novos.join(', ')}` : 'nada novo' };
}

// palavras que ajudam a achar, nas legendas da galeria do portal, a foto de cada cena
const PISTAS = {
  piscina: /piscina|lazer|deck/i, gourmet: /gourmet|churrasq|varanda|espa[cç]o/i, cozinha: /cozinha|copa/i, sala: /sala|living|estar|p[eé][- ]direito/i,
  quarto: /quarto|su[ií]te|dormit/i, banheira: /banh|hidro|spa/i, closet: /closet/i, escada: /escada|mezanino|duplex/i, tv: /tv|cinema|home/i,
  fachada: /fachada|frente|externa|casa|vista a[eé]rea/i, vista: /vista|varanda|terra[cç]o|sacada/i, jardim: /jardim|quintal|[aá]rea verde/i,
  garagem: /garagem|vaga/i, elevador: /elevador|hall/i, academia: /academia|fitness/i,
};

/** O trabalho completo de um vídeo da fila, para o robô (roteiro + fotos em alta + textos do YouTube). */
async function trabalho(v) {
  const x = (await imoveisNoAr()).find((y) => y.imovel.codigo === v.codigo);
  if (!x) return null;
  const im = x.imovel;
  const site = String(cfg.PUBLIC_URL || cfg.LINK_ONLINE || 'house.corretordofuturo.app').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const link = `https://${site}/imoveis/${x.pagina.slug}?utm_source=youtube&utm_medium=shorts`;
  const r = roteiro(im, v.estilo, { site, link, marca: cfg.CLIENTE_NOME || 'HOUSE' });
  const base = origem();
  const fotoUrl = (id) => `${base}/imoveis/foto/${id}?v=4`;
  const galeria = (x.pagina.galeria && x.pagina.galeria.length ? x.pagina.galeria : im.fotos.map((foto) => ({ foto, legenda: '' })));
  const capa = (x.pagina.capa && x.pagina.capa.foto) || im.fotos[0];
  const usadas = new Set([capa]);
  const pega = (pista) => {
    const re = PISTAS[pista];
    const g = (re && galeria.find((y) => !usadas.has(y.foto) && re.test(y.legenda || ''))) || galeria.find((y) => !usadas.has(y.foto));
    if (!g) return galeria[usadas.size % galeria.length].foto;
    usadas.add(g.foto);
    return g.foto;
  };
  const cenas = r.cenas.map((c, i) => {
    const seg = c.fala.split(/\s+/).length / 2.5;
    const n = Math.max(1, Math.min(3, Math.round(seg / 3.4)));
    const fotos = [];
    for (let k = 0; k < n; k++) fotos.push(i === 0 && k === 0 ? capa : pega(c.foto));
    return { fala: c.fala, legenda: c.legenda, fotos: fotos.map(fotoUrl) };
  });
  const tema = cfg.TEMA ? `${base}/temas/${cfg.TEMA}/logo-claro.png` : null;
  let cor = '#F4682B';
  try { cor = require('../arte').paleta().destaque || cor; } catch { /* cor padrão */ }
  // capa: o mesmo preço que o portal mostra (venda ou aluguel); valor reservado aos membros não aparece
  let reservado = false;
  try { reservado = !!require('../../portal/paginas').reservado(im); } catch { /* sem a regra, não mostra preço por segurança */ reservado = true; }
  const locacao = String(im.finalidade || '') === 'locacao';
  const preco = reservado ? null : (locacao ? im.valor_locacao : im.valor) || null;
  const capaTxt = { ...textoCapa(im, { preco, locacao }), foto: fotoUrl(capa) };
  return {
    id: v.id, codigo: im.codigo, capa: capaTxt, estilo: r.estilo, nome: r.nome, voz: r.voz, ritmo: r.ritmo, site, cor, logo_url: tema,
    cabecalho: `${im.tipo || 'Imóvel'}${[im.bairro, im.cidade].filter(Boolean).length ? ` · ${[im.bairro, im.cidade].filter(Boolean).join(', ')}` : ''}`,
    cenas, youtube: { titulo: r.titulo, descricao: r.descricao, tags: r.tags, privacidade: ajustes().privacidade, categoria: '19' },
  };
}

/** O robô pede trabalho: até `max` vídeos da fila + o token de envio do canal (vale ~1 h). */
async function paraRobo(max = 2) {
  // um robô que caiu no meio: depois de 2 h o vídeo volta para a fila
  run(`UPDATE social_videos SET status='fila' WHERE status='renderizando' AND atualizado_em < ?`, tempo.local(new Date(Date.now() - 2 * 3600e3)));
  const conta = R.contaAtiva('youtube');
  if (pausado()) return { trabalhos: [], motivo: 'Publicações pausadas.' };
  if (!ajustes().ligado || !conta) return { trabalhos: [], motivo: 'YouTube desligado ou canal não conectado.' };
  const fila = all(`SELECT * FROM social_videos WHERE status='fila' AND tentativas < 3 ORDER BY id LIMIT ?`, Math.max(1, Math.min(4, Number(max) || 2)));
  const trabalhos = [];
  for (const v of fila) {
    const t = await trabalho(v).catch((e) => { console.error('[youtube] trabalho', v.codigo, e.message); return null; });
    if (!t) { run(`UPDATE social_videos SET status='erro', erro=?, atualizado_em=datetime('now','localtime') WHERE id=?`, 'O imóvel saiu do portal.', v.id); continue; }
    run(`UPDATE social_videos SET status='renderizando', tentativas=tentativas+1, atualizado_em=datetime('now','localtime') WHERE id=?`, v.id);
    trabalhos.push(t);
  }
  if (!trabalhos.length) return { trabalhos };
  const refresh = R.decifra(conta.refresh);
  if (!refresh) throw new Error('Conexão do YouTube perdida: conecte de novo.');
  const tk = await tokenAcesso(refresh);
  return { trabalhos, upload: { token: tk.token, expira_em_s: tk.expira } };
}

function resultado(id, b = {}) {
  const v = one('SELECT * FROM social_videos WHERE id=?', Number(id));
  if (!v) return null;
  if (v.status === 'publicado' || v.status === 'cancelado') return v; // resposta atrasada/repetida do robô
  if (b.ok && /^[\w-]{6,20}$/.test(String(b.youtube_id || ''))) {
    run(`UPDATE social_videos SET status='publicado', youtube_id=?, url=?, segundos=?, erro=NULL, publicado_em=datetime('now','localtime'), atualizado_em=datetime('now','localtime') WHERE id=?`,
      b.youtube_id, `https://youtube.com/shorts/${b.youtube_id}`, Number(b.segundos) || null, v.id);
    const conta = R.contaAtiva('youtube');
    if (conta) run('UPDATE social_contas SET ultimo_erro=NULL WHERE id=?', conta.id);
  } else if (b.teste) {
    // rodada de teste do robô (só montou): volta para a fila sem gastar tentativa
    run(`UPDATE social_videos SET status='fila', tentativas=CASE WHEN tentativas>0 THEN tentativas-1 ELSE 0 END, atualizado_em=datetime('now','localtime') WHERE id=?`, v.id);
  } else {
    const erro = String(b.erro || 'falhou sem mensagem').slice(0, 400);
    const st = v.tentativas >= 3 ? 'erro' : 'fila';
    run(`UPDATE social_videos SET status=?, erro=?, atualizado_em=datetime('now','localtime') WHERE id=?`, st, erro, v.id);
    const conta = R.contaAtiva('youtube');
    if (conta && /token|auth|credential|permission|quota/i.test(erro)) run('UPDATE social_contas SET ultimo_erro=? WHERE id=?', erro.slice(0, 200), conta.id);
  }
  return one('SELECT * FROM social_videos WHERE id=?', v.id);
}

function situacao() {
  const c = (s) => (one('SELECT count(*) n FROM social_videos WHERE status=?', s) || {}).n || 0;
  return {
    disponivel: disponivel(), ajustes: ajustes(), conta: R.contas().find((x) => x.rede === 'youtube') || null,
    robo: !!tokenRobo(), retorno: retorno(), estilos: ESTILOS.map((e) => ({ id: e, nome: NOMES[e] })),
    numeros: { fila: c('fila'), renderizando: c('renderizando'), publicados: c('publicado'), erros: c('erro') },
    ultimos: all('SELECT id, codigo, estilo, status, url, erro, criado_em, publicado_em FROM social_videos ORDER BY id DESC LIMIT 12'),
  };
}

module.exports = { disponivel, ajustes, salvaAjustes, link, voltar, confereEstado, confereRobo, tokenRobo, enfileirar, ciclo, trabalho, paraRobo, resultado, situacao, retorno };
