// Google Ads · a conexão com a Google Ads API e a criação da campanha (sempre PAUSADA).
//
// O que precisa (variáveis de ambiente na Vercel; nunca no código):
//   GOOGLE_ADS_DEVELOPER_TOKEN   token de desenvolvedor da Central de API (conta de administrador/MCC)
//   GOOGLE_ADS_CLIENT_ID         cliente OAuth "Aplicativo da Web" do Google Cloud (ou GOOGLE_CLIENT_ID)
//   GOOGLE_ADS_CLIENT_SECRET     segredo desse cliente (ou GOOGLE_CLIENT_SECRET)
//   GOOGLE_ADS_CUSTOMER_ID       a conta de anúncios (padrão: 284-697-6886, a da HOUSE)
//   GOOGLE_ADS_LOGIN_CUSTOMER_ID opcional: a MCC, quando o acesso vem por uma conta de administrador
//   GOOGLE_ADS_API_VERSION       opcional (padrão v26)
// O refresh token vem do botão "Conectar Google Ads" (OAuth) e fica cifrado em config.ads_google_conexao.
//
// Regra de ouro: nada aqui liga campanha. A campanha e o grupo nascem PAUSED, o envio passa antes por
// validateOnly e, depois de criar, a campanha é relida para conferir que está pausada.
const crypto = require('crypto');
const cfg = require('../config');
const { one, setConfig } = require('../db');
const R = require('../social/redes'); // cifra/decifra dos tokens (a mesma das redes sociais)

const ESCOPO = 'https://www.googleapis.com/auth/adwords';
const CHAVE_CONEXAO = 'ads_google_conexao';
const soDigitos = (s) => String(s || '').replace(/\D/g, '');

function conf() {
  return {
    devToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '',
    clientId: process.env.GOOGLE_ADS_CLIENT_ID || cfg.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET || cfg.GOOGLE_CLIENT_SECRET || '',
    customerId: soDigitos(process.env.GOOGLE_ADS_CUSTOMER_ID || '2846976886'),
    loginCustomerId: soDigitos(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || ''),
    versao: process.env.GOOGLE_ADS_API_VERSION || 'v26',
  };
}
function origem() { return String(cfg.PUBLIC_URL || cfg.BASE_URL || '').replace(/\/+$/, ''); }
const retorno = () => `${origem()}/ads/retorno/google`;
const contaFormatada = (id) => String(id).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');

function conexao() {
  // lido direto do banco (sem a memória do getConfig): a conexão pode ter sido feita em outra instância
  try { const r = one('SELECT valor FROM config WHERE chave=?', CHAVE_CONEXAO); const j = JSON.parse((r && r.valor) || 'null'); return j && j.refresh ? j : null; } catch { return null; }
}

/** O que está pronto e o que falta, sem nunca mostrar valor de segredo. */
function estado() {
  const c = conf();
  const faltam = [];
  if (!c.devToken) faltam.push('GOOGLE_ADS_DEVELOPER_TOKEN (token de desenvolvedor da Central de API do Google Ads)');
  if (!c.clientId || !c.clientSecret) faltam.push('GOOGLE_ADS_CLIENT_ID e GOOGLE_ADS_CLIENT_SECRET (cliente OAuth do Google Cloud)');
  const x = conexao();
  return {
    appPronto: !!(c.devToken && c.clientId && c.clientSecret),
    conectado: !!x,
    conta: contaFormatada(c.customerId), contaId: c.customerId, mcc: c.loginCustomerId ? contaFormatada(c.loginCustomerId) : null,
    conectadoEm: x ? x.em : null, conectadoPor: x ? x.por : null,
    faltam, retorno: retorno(),
  };
}

// state assinado, igual ao das redes
const segredo = () => crypto.createHash('sha256').update('herrera-ads:' + (process.env.DATABASE_URL || cfg.DATABASE_URL || cfg.SECRET_KEY)).digest();
function estadoOAuth(usuarioId) {
  const corpo = `ads.${usuarioId}.${Date.now()}`;
  return `${corpo}.${crypto.createHmac('sha256', segredo()).update(corpo).digest('hex').slice(0, 24)}`;
}
function confereEstado(s, usuarioId) {
  const [r, u, t, ass] = String(s || '').split('.');
  if (r !== 'ads' || Number(u) !== usuarioId || Date.now() - Number(t) > 20 * 60e3) return false;
  const esperado = crypto.createHmac('sha256', segredo()).update(`${r}.${u}.${t}`).digest('hex').slice(0, 24);
  return !!ass && ass.length === esperado.length && crypto.timingSafeEqual(Buffer.from(ass), Buffer.from(esperado));
}
function linkConectar(usuarioId) {
  const c = conf();
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: c.clientId, redirect_uri: retorno(), response_type: 'code', scope: ESCOPO, access_type: 'offline', prompt: 'consent', state: estadoOAuth(usuarioId) }).toString();
  return u.toString();
}

async function pedir(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.timeout || 30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const det = j.error && j.error.details && j.error.details[0] && j.error.details[0].errors;
    const m = (det && det.map((e) => e.message).join(' · ')) || (j.error && (j.error.message || j.error.status)) || j.error_description || `HTTP ${r.status}`;
    const e = new Error(String(m).slice(0, 500)); e.status = r.status; e.codigos = det ? det.map((x) => Object.entries(x.errorCode || {}).map(([k, v]) => `${k}.${v}`).join()).filter(Boolean) : []; throw e;
  }
  return j;
}
const form = (o) => new URLSearchParams(o);

async function retornoOAuth(code, usuario) {
  const c = conf();
  const t = await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: retorno(), grant_type: 'authorization_code' }) });
  if (!t.refresh_token) throw new Error('O Google não devolveu a autorização permanente. Tente conectar de novo.');
  setConfig(CHAVE_CONEXAO, JSON.stringify({ refresh: R.cifra(t.refresh_token), em: new Date().toISOString(), por: usuario.nome || usuario.id }));
  return { ok: true };
}
function desconectar() { setConfig(CHAVE_CONEXAO, null); }

async function tokenDeAcesso() {
  const c = conf(); const x = conexao();
  const refresh = x && R.decifra(x.refresh);
  if (!refresh) throw new Error('O Google Ads não está conectado. Use "Conectar Google Ads".');
  return (await pedir('https://oauth2.googleapis.com/token', { method: 'POST', body: form({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: refresh, grant_type: 'refresh_token' }) })).access_token;
}
async function chamar(caminho, corpo) {
  const c = conf();
  const tk = await tokenDeAcesso();
  const h = { Authorization: `Bearer ${tk}`, 'developer-token': c.devToken, 'Content-Type': 'application/json' };
  if (c.loginCustomerId) h['login-customer-id'] = c.loginCustomerId;
  return pedir(`https://googleads.googleapis.com/${c.versao}/customers/${c.customerId}/${caminho}`, { method: 'POST', headers: h, body: JSON.stringify(corpo) });
}

/** As operações de uma campanha de Pesquisa completa, em um mutate só (tudo ou nada). Campanha e grupo PAUSED. */
function operacoes(a, customerId) {
  const cid = soDigitos(customerId);
  const orc = `customers/${cid}/campaignBudgets/-1`;
  const camp = `customers/${cid}/campaigns/-2`;
  const grupo = `customers/${cid}/adGroups/-3`;
  const micros = (v) => String(Math.round(Number(v) * 1e6));
  const sufixo = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const ops = [
    { campaignBudgetOperation: { create: { resourceName: orc, name: `${a.campanha} · ${sufixo}`, amountMicros: micros(a.orcamentoDiario), deliveryMethod: 'STANDARD', explicitlyShared: false } } },
    { campaignOperation: { create: {
      resourceName: camp, name: `${a.campanha} · ${sufixo}`, status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: orc,
      manualCpc: { enhancedCpcEnabled: false },
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
      geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE_OR_INTEREST' },
      containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
    } } },
    { campaignCriterionOperation: { create: { campaign: camp, proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(a.geo.lat * 1e6), longitudeInMicroDegrees: Math.round(a.geo.lon * 1e6) }, radius: a.geo.raioKm, radiusUnits: 'KILOMETERS' } } } },
    { campaignCriterionOperation: { create: { campaign: camp, language: { languageConstant: 'languageConstants/1014' } } } }, // português
    ...a.negativas.map((t) => ({ campaignCriterionOperation: { create: { campaign: camp, negative: true, keyword: { text: t, matchType: 'PHRASE' } } } })),
    { adGroupOperation: { create: { resourceName: grupo, name: a.grupo, campaign: camp, status: 'PAUSED', type: 'SEARCH_STANDARD', cpcBidMicros: micros(a.cpcMax) } } },
    { adGroupAdOperation: { create: { adGroup: grupo, status: 'ENABLED', ad: { finalUrls: [a.urlFinal], responsiveSearchAd: {
      headlines: a.titulos.map((text) => ({ text })), descriptions: a.descricoes.map((text) => ({ text })), path1: a.caminho1 || undefined, path2: a.caminho2 || undefined,
    } } } } },
    ...a.palavras.map((p) => ({ adGroupCriterionOperation: { create: { adGroup: grupo, status: 'ENABLED', keyword: { text: p.texto, matchType: p.correspondencia === 'EXACT' ? 'EXACT' : 'PHRASE' } } } })),
  ];
  // trava: nenhuma operação pode ligar campanha ou grupo
  for (const o of ops) {
    const c = (o.campaignOperation || o.adGroupOperation || {}).create;
    if (c && c.status !== 'PAUSED') throw new Error('Trava de segurança: campanha e grupo só nascem pausados.');
  }
  return ops;
}

// os erros que o Thiago vai ver, em português e com o caminho para resolver
function traduz(x, conta) {
  const c = (x.codigos || []).join(' ') + ' ' + x.message;
  let m = null;
  if (/CUSTOMER_NOT_ENABLED|not yet enabled/i.test(c)) m = `A conta ${conta} ainda não está ativa no Google Ads: falta terminar o cadastro (a etapa da forma de pagamento) em ads.google.com. Nada foi criado.`;
  else if (/DEVELOPER_TOKEN_NOT_APPROVED|only approved for use with test accounts/i.test(c)) m = 'O token de desenvolvedor ainda é só de teste: peça o Acesso Básico na Central de API do Google Ads. Nada foi criado.';
  else if (/USER_PERMISSION_DENIED|login-customer-id/i.test(c)) m = `A conta Google conectada não tem acesso à ${conta}. Se o acesso vem por uma conta de administrador (MCC), configure GOOGLE_ADS_LOGIN_CUSTOMER_ID. Nada foi criado.`;
  else if (/invalid_grant/i.test(c)) m = 'A conexão com o Google Ads expirou: conecte de novo.';
  if (!m) return x;
  const e = new Error(m); e.status = x.status; e.codigos = x.codigos; return e;
}

/** Cria a campanha PAUSADA. Primeiro valida (validateOnly), depois cria, depois confere que ficou pausada. */
async function criarPausada(a) {
  const e = estado();
  if (!e.appPronto) { const x = new Error(`Falta configurar no servidor: ${e.faltam.join('; ')}.`); x.status = 409; throw x; }
  if (!e.conectado) { const x = new Error('O Google Ads ainda não está conectado. Um administrador precisa clicar em "Conectar Google Ads".'); x.status = 409; throw x; }
  const ops = operacoes(a, e.contaId);
  let r;
  try {
    await chamar('googleAds:mutate', { mutateOperations: ops, validateOnly: true });
    r = await chamar('googleAds:mutate', { mutateOperations: ops });
  } catch (x) { throw traduz(x, e.conta); }
  const res = r.mutateOperationResponses || [];
  const nome = (k) => { const x = res.find((o) => o[k]); return x ? x[k].resourceName : null; };
  const campanha = nome('campaignResult'); const grupo = nome('adGroupResult'); const anuncio = nome('adGroupAdResult');
  const id = campanha ? campanha.split('/').pop() : null;
  let status = 'PAUSED';
  if (id) {
    const q = await chamar('googleAds:search', { query: `SELECT campaign.id, campaign.status FROM campaign WHERE campaign.id = ${Number(id)}` });
    status = (((q.results || [])[0] || {}).campaign || {}).status || 'PAUSED';
  }
  return { campanhaId: id, campanha, grupo, anuncio, status, conta: e.conta, link: id ? `https://ads.google.com/aw/campaigns?campaignId=${id}` : null };
}

module.exports = { estado, linkConectar, confereEstado, retornoOAuth, desconectar, criarPausada, operacoes, conf, ESCOPO };
