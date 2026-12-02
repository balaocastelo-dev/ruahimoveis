// Interruptor e identidade de cada imobiliária (um projeto Vercel, um schema).
//
// Tudo aqui lê a variável de ambiente primeiro e, se ela estiver vazia, a chave
// em <schema>.config. Sem os dois, vale o padrão de hoje: o módulo Caixa ligado,
// o chat interno ligado, os Favoritos ligados, a Signature a partir de R$ 10
// milhões com valor reservado ao Clube, e o rodapé "Thiago Herrera · telefone".
// As redes sociais não consultam o interruptor da Caixa (src/social/conteudo.js
// continua listando as matérias). O chat interno não é o WhatsApp dos leads.

const DESLIGADA = /^(0|off|false|nao|não|desligado|desligada)$/i;

function config(chave) {
  try {
    const { getConfig } = require('./db');
    const v = getConfig(chave);
    return v == null ? '' : String(v).trim();
  } catch {
    return '';
  }
}

function primeiro(...vals) {
  for (const v of vals) {
    const s = String(v ?? '').trim();
    if (s) return s;
  }
  return '';
}

function desligada(v) { return DESLIGADA.test(String(v ?? '').trim()); }

/** Caixa no portal e no painel. Ausente = ligado. Env preenchida ganha da config. */
function moduloCaixaLigado() {
  const env = process.env.MODULO_CAIXA;
  if (env !== undefined && String(env).trim() !== '') return !desligada(env);
  const cfg = primeiro(config('modulo_caixa'), config('MODULO_CAIXA'));
  if (cfg) return !desligada(cfg);
  return true;
}

/** Chat interno do painel (#/chat, entre pessoas e robôs). Ausente = ligado. Não é o WhatsApp. */
function moduloMensagensLigado() {
  const env = process.env.MODULO_MENSAGENS;
  if (env !== undefined && String(env).trim() !== '') return !desligada(env);
  const cfg = primeiro(config('modulo_mensagens'), config('MODULO_MENSAGENS'));
  if (cfg) return !desligada(cfg);
  return true;
}

/** Favoritos no portal (/imoveis/favoritos, menu e corações). Ausente = ligado. */
function moduloFavoritosLigado() {
  const env = process.env.MODULO_FAVORITOS;
  if (env !== undefined && String(env).trim() !== '') return !desligada(env);
  const cfg = primeiro(config('modulo_favoritos'), config('MODULO_FAVORITOS'));
  if (cfg) return !desligada(cfg);
  return true;
}

const LIMITE_SIGNATURE_PADRAO = 10000000;

/** Piso em reais para entrar na Signature. Env preenchida ganha da config. Ausente = 10 milhões. */
function signatureLimite() {
  const bruto = primeiro(process.env.SIGNATURE_LIMITE, config('signature_limite'), config('SIGNATURE_LIMITE'));
  const n = Number(String(bruto).replace(/\./g, '').replace(',', '.'));
  if (Number.isFinite(n) && n > 0) return n;
  return LIMITE_SIGNATURE_PADRAO;
}

/** "R$ 1 milhão", "R$ 10 milhões" ou o valor formatado. */
function signatureLimitePorExtenso() {
  const n = Math.round(signatureLimite());
  if (n >= 1000000 && n % 1000000 === 0) {
    const mi = n / 1000000;
    return `R$ ${mi.toLocaleString('pt-BR')} ${mi === 1 ? 'milhão' : 'milhões'}`;
  }
  return `R$ ${n.toLocaleString('pt-BR')}`;
}

/** Esconde o valor da Signature (só membros do clube veem). Ausente = ligado. */
function signatureOcultarValor() {
  const env = process.env.SIGNATURE_OCULTAR_VALOR;
  if (env !== undefined && String(env).trim() !== '') return !desligada(env);
  const cfg = primeiro(config('signature_ocultar_valor'), config('SIGNATURE_OCULTAR_VALOR'));
  if (cfg) return !desligada(cfg);
  return true;
}

/** Matéria da lista da Caixa (blog, sitemap, llms, vitrine). Não é o Radar. */
function artigoSobreCaixa(a) {
  if (!a) return false;
  const slug = String(a.slug || '').toLowerCase();
  if (slug.includes('caixa')) return true;
  const etq = (Array.isArray(a.etiquetas) ? a.etiquetas : []).join('\n');
  const bruto = `${a.titulo || ''}\n${a.resumo || ''}\n${etq}`;
  const n = bruto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (n.includes('imoveis da caixa') || n.includes('imovel da caixa') || n.includes('oportunidades caixa')) return true;
  return etq.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('caixa');
}

/** Lista pública. Com o módulo ligado devolve a mesma lista; desligado, tira a Caixa. */
function semCaixa(lista) {
  const itens = lista || [];
  if (moduloCaixaLigado()) return itens;
  return itens.filter((a) => !artigoSobreCaixa(a));
}

function cabeNoBlog(a) { return moduloCaixaLigado() || !artigoSobreCaixa(a); }

/**
 * Linha do rodapé do portal.
 * modo 'padrao': Thiago Herrera e WHATSAPP_CLIENTE (o texto de hoje).
 * modo 'configurado': RODAPE_NOME (ou config rodape_nome) com CRECI, CNPJ e telefone.
 * modo 'vazio': sem telefone e sem nome próprio.
 */
function rodape() {
  const nome = primeiro(process.env.RODAPE_NOME, config('rodape_nome'));
  if (nome) {
    return {
      modo: 'configurado',
      nome,
      creci: primeiro(process.env.CLIENTE_CRECI, config('creci'), config('cliente_creci'), process.env.BLOG_CRECI),
      cnpj: primeiro(process.env.CLIENTE_CNPJ, config('cnpj'), config('cliente_cnpj')),
      telefone: primeiro(process.env.WHATSAPP_CLIENTE, config('whatsapp'), config('whatsapp_cliente')),
    };
  }
  const telefone = String(process.env.WHATSAPP_CLIENTE || '').trim();
  if (!telefone) return { modo: 'vazio', nome: '', creci: '', cnpj: '', telefone: '' };
  return { modo: 'padrao', nome: 'Thiago Herrera', creci: '', cnpj: '', telefone };
}

/** LGPD. Env preenchida ganha da config; sem as duas, continua Thiago Herrera. */
function plataformaResponsavel() {
  const env = process.env.PLATAFORMA_RESPONSAVEL;
  if (env !== undefined && String(env).trim() !== '') return String(env).trim();
  return primeiro(config('plataforma_responsavel'), config('PLATAFORMA_RESPONSAVEL')) || 'Thiago Herrera';
}

module.exports = {
  config, desligada, moduloCaixaLigado, moduloMensagensLigado, moduloFavoritosLigado, signatureLimite, signatureLimitePorExtenso, signatureOcultarValor, artigoSobreCaixa, semCaixa, cabeNoBlog, rodape, plataformaResponsavel,
};
