// Fisgar pelo servidor (02/12/2026): o sistema entra no painel.fisgar.com.br com o login guardado nas
// variáveis da Vercel (FISGAR_EMAIL e FISGAR_SENHA, tipo Sensitive) e faz sozinho o que a extensão do Chrome fazia.
//
// 1. sincroniza(): a cada madrugada (Vercel Cron em /cron/fisgar-sync) puxa a lista da Base de Anúncios
//    (properties/getAll, mais novos primeiro, só as cidades configuradas) e grava em fisguei_anuncios com a
//    mesma tradução da extensão. Listar anúncios NÃO gasta crédito. Limite de anúncios lidos por dia em
//    config 'fisguei_sync_max_dia' (padrão 900, em 3 rodadas de até ~300). Para quando chega numa página só com anúncios já conhecidos.
//    A sincronização NUNCA consulta proprietário (nada que gaste crédito).
// 2. processaFila(): "Localizar proprietário" / "Consultar no Fisgar" na tela. O pedido entra na mesma fila
//    (fisguei_pedidos) e o servidor executa na hora, gastando crédito, dentro do limite diário
//    ('fisguei_creditos_dia', padrão 50). Cada execução fica no audit (quem pediu, qual anúncio, créditos).
// O login e o token nunca vão para o banco nem para o log.
const { one, getConfig, setConfig, audit } = require('../db');
const cfg = require('../config');
const F = require('./base');
const normaliza = require('./normaliza');

const API = 'https://router.fisgar.com.br/api123/v1/';
const LOG_MAX = 30;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const agoraLocal = () => one(`SELECT datetime('now','localtime') AS t`).t;
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const configurado = () => !!(process.env.FISGAR_EMAIL && process.env.FISGAR_SENHA);

// ---------- sessão ----------
let sessao = { token: null, em: 0 };
class ErroFisgar extends Error { constructor(msg, o = {}) { super(msg); Object.assign(this, o); } }

async function http(caminho, corpo, token) {
  const h = { Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json', Origin: 'https://painel.fisgar.com.br', Referer: 'https://painel.fisgar.com.br/' };
  if (token) h.Authorization = token;
  const r = await fetch(API + caminho, { method: corpo === undefined ? 'GET' : 'POST', headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo), signal: AbortSignal.timeout(25000) });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, ok: r.ok, j };
}

async function entra() {
  if (!configurado()) throw new ErroFisgar('O login do Fisgar não está configurado no servidor (FISGAR_EMAIL / FISGAR_SENHA).', { login: true });
  sessao = { token: null, em: 0 };
  let r;
  try { r = await http('oapi/users/authenticate', { email: process.env.FISGAR_EMAIL, password: process.env.FISGAR_SENHA }); }
  catch (e) { throw new ErroFisgar('O Fisgar não respondeu ao login: ' + e.message, { login: true }); }
  const j = r.j || {};
  if (j.two_factor_required) throw new ErroFisgar('O Fisgar pediu verificação em duas etapas para este login. Entre uma vez pelo navegador e confirme o aparelho.', { login: true });
  if (!r.ok || !j.token) throw new ErroFisgar(`O Fisgar recusou o login (${r.status}${j.message ? ': ' + j.message : ''}). Confira o e-mail e a senha nas variáveis da Vercel.`, { login: true });
  if (j.blocked) throw new ErroFisgar('A conta do Fisgar está bloqueada.', { login: true });
  sessao = { token: j.token, em: Date.now() };
  return j;
}

async function chama(caminho, corpo, tentou = false) {
  if (!sessao.token || Date.now() - sessao.em > 3 * 3600e3) await entra();
  let r;
  try { r = await http('api/' + caminho, corpo, sessao.token); }
  catch (e) { throw new ErroFisgar('O Fisgar não respondeu: ' + e.message); }
  if (r.status === 401 || r.status === 403) {
    sessao = { token: null, em: 0 };
    if (!tentou) return chama(caminho, corpo, true);
    throw new ErroFisgar('O Fisgar pediu login de novo.', { login: true });
  }
  if (!r.ok) throw new ErroFisgar((r.j && (r.j.message || r.j.mensagem)) || `Fisgar respondeu ${r.status}`);
  return r.j;
}

// ---------- saldo (sessions/me não gasta nada) ----------
// O plano conta "acessos a proprietário" por mês: user_max_owner_access (total) e user_owner_access (usados).
async function lerSaldo() {
  try {
    const me = await chama('sessions/me');
    const d = (me && me.data) || {};
    const max = Number(d.user_max_owner_access ?? d.plan_max_owner_access), usado = Number(d.user_owner_access ?? 0);
    if (!Number.isFinite(max) || max <= 0) return null;
    const saldo = Math.max(0, max - (Number.isFinite(usado) ? usado : 0));
    require('./inteligencia').gravaSaldo(saldo, { fonte: 'fisgar', plano: max, chave: 'servidor · sessions/me (acessos a proprietário)' });
    return { saldo, plano: max, usados: usado, plano_nome: d.plan_name || null, vence: d.plan_expire_date || null };
  } catch (e) { return { erro: e.message }; }
}

// ---------- limites e registro ----------
const int = (k, d, min, max) => { const v = parseInt(getConfig(k), 10); return Math.min(Math.max(Number.isFinite(v) ? v : d, min), max); };
function limitesSync() {
  const cidades = String(getConfig('fisguei_sync_cidades') || cfg.CIDADE_PADRAO || 'Campinas').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6);
  return {
    ligado: getConfig('fisguei_sync_ligado') !== '0',
    max_dia: int('fisguei_sync_max_dia', 900, 0, 5000),
    por_pagina: int('fisguei_sync_por_pagina', 100, 10, 200),
    cidades,
  };
}
function usoHoje() {
  let u = null; try { u = JSON.parse(getConfig('fisguei_sync_uso') || 'null'); } catch {}
  return u && u.dia === hoje() ? u : { dia: hoje(), anuncios: 0, paginas: 0 };
}
function registros() { try { const l = JSON.parse(getConfig('fisguei_sync_log') || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } }
function registra(item) { setConfig('fisguei_sync_log', JSON.stringify([item, ...registros()].slice(0, LOG_MAX))); return item; }
function situacao() {
  const l = registros();
  return { servidor: configurado(), limites: limitesSync(), uso_hoje: usoHoje(),
    horarios: ['03:30', '11:30', '19:30'], // America/Sao_Paulo; 3 crons em vercel.json
    ultima: l[0] || null, ultima_ok: l.find((x) => x.ok) || null, historico: l.slice(0, 10) };
}

// ---------- 1. sincronização da Base de Anúncios (não gasta crédito) ----------
async function sincroniza({ origem = 'manual', orcamentoMs = 35000 } = {}) {
  const t0 = Date.now();
  const lim = limitesSync();
  const log = { inicio: agoraLocal(), origem, ok: false, paginas: 0, recebidos: 0, novos: 0, atualizados: 0, ignorados: 0, uso_dia: 0, limite_dia: lim.max_dia, cidades: lim.cidades, erro: null };
  if (!configurado()) return registra({ ...log, erro: 'Login do Fisgar não configurado no servidor.' });
  if (!lim.ligado) return registra({ ...log, ok: true, erro: 'Sincronização desligada (fisguei_sync_ligado=0).' });
  // trava simples: duas chamadas ao mesmo tempo não dobram o consumo
  const trava = getConfig('fisguei_sync_rodando');
  if (trava && Date.now() - Number(trava) < 3 * 60e3) return { ...log, erro: 'Já existe uma sincronização rodando.' };
  setConfig('fisguei_sync_rodando', String(Date.now()));
  const uso = usoHoje();
  try {
    let restante = lim.max_dia - uso.anuncios;
    if (restante <= 0) log.erro = `Limite de ${lim.max_dia} anúncios por dia já atingido.`;
    // pageSize fixo, senão o número da página muda entre rodadas. Cursor `proxima` guarda até onde já aprofundou hoje.
    const pageSize = lim.por_pagina;
    let page = 0;
    while (restante >= pageSize && Date.now() - t0 < orcamentoMs) {
      const corpo = { sorted: [{ id: 'postedAt', desc: true }], page, pageSize, filtered: [{ id: 'cities', value: lim.cidades }], totalPages: 0 };
      const j = await chama('region/sp/properties/getAll', corpo);
      const lista = Array.isArray(j && j.data) ? j.data : [];
      log.paginas++; uso.paginas++; uso.anuncios += lista.length; restante -= lista.length; log.recebidos += lista.length;
      if ((uso.proxima || 0) < page + 1) uso.proxima = page + 1;
      setConfig('fisguei_sync_uso', JSON.stringify(uso));
      const traduzidos = [];
      for (const x of lista) { const a = normaliza.anuncio(x); if (a) traduzidos.push(a); else log.ignorados++; }
      const g = F.salvaAnunciosLote(traduzidos);
      log.novos += g.novos; log.atualizados += g.atualizados; log.iguais = (log.iguais || 0) + g.iguais;
      const acabou = lista.length < pageSize;
      if (acabou) break;
      if (!g.novos) {
        // página do topo já conhecida: pula para o cursor e continua aprofundando (senão as 3 rodadas do dia repetem os mesmos 300)
        if (page + 1 < (uso.proxima || 0)) { page = uso.proxima; continue; }
        break;
      }
      page++;
      await espera(1200 + Math.random() * 1200);
    }
    log.ok = true;
  } catch (e) {
    log.erro = String(e.message || e).slice(0, 300);
    log.login = !!e.login;
  } finally {
    setConfig('fisguei_sync_rodando', null);
    log.uso_dia = uso.anuncios;
    log.fim = agoraLocal();
    log.ms = Date.now() - t0;
    if (log.recebidos) {
      setConfig('fisguei_ultimo_recebimento', new Date().toISOString());
      try { require('../routes/mercado').esqueceBase(); } catch {}
      try { require('./inteligencia').invalida(); } catch {}
    }
  }
  if (log.ok) { const s = await lerSaldo(); if (s && !s.erro) log.saldo_proprietarios = s.saldo; }
  return registra(log);
}

// ---------- 2. busca de proprietário (gasta crédito; só quando alguém pede na tela) ----------
function enderecoDaPessoa(p, key) {
  const ends = Array.isArray(p.addresses) ? p.addresses : [];
  return ends.find((e) => e.iptuMatch && String(e.zipcode || e.zipCode).padStart(8, '0') === key.zipcode) || ends.find((e) => e.iptuMatch) || ends[0] || null;
}
// O mesmo que a tela "Pesquisar Proprietários" do Fisgar (e o gancho.js da extensão) faz.
async function executa(pedido) {
  const key = pedido.key;
  const corpoPessoas = { search: { type: 'IPTU_ADDRESS', key } };
  const jp = await chama('region/sp/owners/GetPeople', corpoPessoas);
  const gente = (jp && jp.data && Array.isArray(jp.data.people)) ? jp.data.people : [];
  const out = { pessoas: { pedido: JSON.stringify(corpoPessoas), json: jp, cobrado: true }, consultas: [], aviso: (jp && jp.notification_alert && jp.notification_alert.message) || null };
  let escolhidos = [];
  const c = pedido.consultar || {};
  if (c.modo === 'nomes') {
    for (const n of c.nomes || []) {
      const achou = gente.find((p) => semAcento(p.name) === semAcento(n.nome) && (!n.unidade || semAcento((enderecoDaPessoa(p, key) || {}).extra) === semAcento(n.unidade)))
        || gente.find((p) => semAcento(p.name) === semAcento(n.nome));
      if (achou) escolhidos.push(achou);
    }
  } else {
    let cand = gente.filter((p) => (enderecoDaPessoa(p, key) || {}).iptuMatch);
    if (c.unidade) { const u = semAcento(c.unidade).replace(/\D/g, ''); const daUnid = cand.filter((p) => semAcento((enderecoDaPessoa(p, key) || {}).extra).replace(/\D/g, '') === u); if (daUnid.length) cand = daUnid; }
    if (!cand.length && gente.length <= (c.limite ?? 3)) cand = gente.slice();
    if (cand.length && cand.length <= (c.limite ?? 3)) escolhidos = cand;
  }
  // nunca passa do limite do dia: a busca do endereço já gastou 1
  const sobra = Number.isFinite(pedido.creditos_restantes) ? Math.max(0, pedido.creditos_restantes - 1) : escolhidos.length;
  if (escolhidos.length > sobra) { out.aviso = [out.aviso, `Limite de créditos do dia: consultei ${sobra} de ${escolhidos.length} pessoa(s).`].filter(Boolean).join(' '); escolhidos = escolhidos.slice(0, sobra); }
  for (const p of escolhidos) {
    await espera(800 + Math.random() * 800);
    const pode = await chama('user/CanUseFeature', { search: { key: { document: p.document, name: '', addresses: [] } }, type: 'get_person_info' });
    const msg = String((pode && pode.message) || '');
    if (/(sem|n[aã]o (possui|tem|h[aá])|insuficiente|esgotad|acabaram|limite).{0,40}(cr[eé]dito|consulta|saldo)/i.test(msg) && !/ser[aá] cobrada/i.test(msg)) { out.sem_credito = true; out.aviso = msg; break; }
    const jaPaga = (pode && pode.data === true) || /n[aã]o ser[aá] cobrada/i.test(msg);
    const end = enderecoDaPessoa(p, key);
    const corpo = { search: { key: { type: 'DOCUMENT', document: p.document, document_type: p.type, addresses: end ? [end] : [], name: p.name } } };
    const ji = await chama('region/sp/owners/GetPersonInfo', corpo);
    out.consultas.push({ pedido: JSON.stringify(corpo), json: ji, cobrado: !jaPaga });
  }
  return out;
}

let ocupado = false;
async function processaFila({ orcamentoMs = 25000, max = 10 } = {}) {
  const r = { servidor: configurado(), executados: 0, creditos: 0, resultados: [], motivo: null };
  if (!r.servidor) return r;
  if (ocupado) { r.motivo = 'já processando'; return r; }
  ocupado = true;
  const P = require('./pedidos');
  const t0 = Date.now();
  try {
    while (r.executados < max && Date.now() - t0 < orcamentoMs) {
      const prox = await P.proximo();
      if (!prox.pedido) { r.motivo = prox.motivo || null; break; }
      const ped = prox.pedido;
      const info = one('SELECT anuncio_id, criado_por FROM fisguei_pedidos WHERE id=?', ped.id) || {};
      let out;
      try { out = await executa(ped); }
      catch (e) { out = { erro: String(e.message || e).slice(0, 300), erro_volta: !!e.login }; }
      const res = P.resultado(ped.id, out);
      r.executados++; r.creditos += res.creditos || 0;
      r.resultados.push({ pedido: ped.id, anuncio_id: info.anuncio_id, status: res.status || (out.erro_volta ? 'fila' : 'erro'), creditos: res.creditos || 0, erro: out.erro || null });
      audit(info.criado_por || null, 'fisguei.credito', `${F.ref(info.anuncio_id)} · pedido #${ped.id} · ${res.creditos || 0} crédito(s) · ${res.status || 'erro'}${out.erro ? ' · ' + out.erro : ''} · servidor`);
      if (out.erro_volta) { r.motivo = out.erro; break; } // login falhou: o pedido volta para a fila e para aqui
    }
  } finally { ocupado = false; }
  if (r.executados) { const s = await lerSaldo(); if (s && !s.erro) r.saldo = s; }
  return r;
}

module.exports = { configurado, entra, chama, lerSaldo, sincroniza, processaFila, executa, situacao, limitesSync, ErroFisgar, _sessao: () => sessao };
