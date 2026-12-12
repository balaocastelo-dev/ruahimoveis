// Agente de captação de proprietários no WhatsApp QR da imobiliária.
// O roteiro é fixo e cordial. O modelo de IA só escolhe o passo quando
// CAPTACAO_IA_USAR_MODELO=1 e existe chave. Sem chave, o roteiro continua.
const cfg = require('../config');
const { one, all, run, getConfig, setConfig } = require('../db');
const { falha, txt } = require('../util');
const { nomeEmpresa } = require('./pre-atendimento');

let _ok;
function ligada() {
  if (_ok !== undefined) return _ok;
  try { one('SELECT id FROM captacao_ia_numeros LIMIT 0'); _ok = true; }
  catch { _ok = false; }
  return _ok;
}

const semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function normTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length === 10 || d.length === 11) return '55' + d;
  return null;
}
function chaveTel(t) {
  const n = normTel(t) || String(t || '').replace(/\D/g, '');
  const nac = n.replace(/^55/, '');
  return nac.slice(0, 2) + nac.slice(-8);
}
function exibirTel(t) {
  const d = String(normTel(t) || '').replace(/^55/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(t || '');
}

function extrairTelefones(texto) {
  const s = String(texto || '');
  const re = /(?:\+?55[\s-]*)?\(?\d{2}\)?[\s-]*\d{4,5}[\s-]?\d{4}/g;
  const vistos = new Map();
  for (const m of s.matchAll(re)) {
    const n = normTel(m[0]);
    if (!n) continue;
    const k = chaveTel(n);
    const anterior = vistos.get(k);
    if (!anterior || n.length > anterior.length) vistos.set(k, n);
  }
  return [...vistos.values()];
}

function intervaloSeg() {
  const n = parseInt(process.env.CAPTACAO_IA_INTERVALO_S ?? '30', 10);
  if (!Number.isFinite(n) || n < 0) return 30;
  return Math.min(n, 3600);
}

function estadoIa() {
  const variaveis = ['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_URL', 'OLLAMA_MODEL', 'CAPTACAO_IA_USAR_MODELO'];
  let tem = false;
  let provedor = null;
  try {
    const a = require('../agentes/ia').ajustes();
    tem = !!a.tem_chave;
    provedor = tem ? a.provedor : null;
  } catch { /* sem cérebro configurado */ }
  const orientacao = tem
    ? (process.env.CAPTACAO_IA_USAR_MODELO === '1'
      ? 'A chave de IA está configurada e o modelo ajuda nas respostas ambíguas. O roteiro de captação continua mandando no texto.'
      : 'A chave de IA está no ambiente. O roteiro fixo conduz a captação. Para o modelo escolher o passo nas frases ambíguas, defina CAPTACAO_IA_USAR_MODELO=1.')
    : 'Nenhuma chave de IA está configurada (GEMINI_API_KEY, ANTHROPIC_API_KEY ou a chave do escritório). O roteiro fixo continua funcionando e a tela não quebra. Nenhum segredo fica no código.';
  return { configurada: tem, provedor, variaveis, orientacao };
}

function dadosPublicos(im) {
  const onde = im.condominio_nome ? ` no ${im.condominio_nome}` : (im.bairro ? ` no bairro ${im.bairro}` : '');
  return { tipo: im.tipo || 'imóvel', onde, codigo: im.codigo || 's/ código', empresa: nomeEmpresa() };
}
function mensagemInicial(im) {
  const d = dadosPublicos(im);
  return `Olá! Aqui é da ${d.empresa}. Vimos um anúncio de ${d.tipo}${d.onde} nos portais, referência ${d.codigo}. Esse imóvel é seu? Temos interesse em anunciá-lo também na nossa imobiliária.`;
}
function msgDepoisDoSim(im) {
  const d = dadosPublicos(im);
  return `Obrigado por confirmar. A divulgação e a venda do ${d.tipo}${d.onde} (referência ${d.codigo}) não têm nenhum custo para você além do comissionamento da venda. Se quiser que a ${d.empresa} anuncie e venda o imóvel, responda "autorizo".`;
}
function msgPedirAutorizacao(im) {
  const d = dadosPublicos(im);
  return `Perfeito. Para anunciarmos e vendermos, preciso da sua autorização de anúncio e venda. Deixo claro: o trabalho não tem nenhum custo para você além do comissionamento da venda. Se concordar, responda "autorizo". Referência ${d.codigo}.`;
}
function msgNaoDono() {
  return `Agradeço o retorno. Como o imóvel não é seu, encerro o contato por aqui. Desculpe o incômodo e tenha um bom dia.`;
}
function msgSemInteresse() {
  return `Tudo bem, agradeço a atenção. Não vou insistir. Se mudar de ideia, a ${nomeEmpresa()} fica à disposição. Tenha um bom dia.`;
}
function msgAutorizado(im) {
  const d = dadosPublicos(im);
  return `Autorização registrada. Obrigado. Um corretor da ${d.empresa} dá sequência na divulgação do imóvel ${d.codigo}. A divulgação e a venda não têm custo para você além do comissionamento da venda.`;
}
function msgEsclarecer() {
  return 'Só para eu confirmar com cuidado: você é o proprietário desse imóvel?';
}

function classificar(status, texto) {
  const t = semAcento(texto).trim();
  const parar = /^(parar|pare|sair|stop)$/.test(t) || /nao me (chame|contate|liga)|me deixa em paz/.test(t);
  const naoDono = /nao sou (o |a )?(dono|dona|proprietari)|nao e meu|nao me pertence|numero errado|engano|pessoa errada|nao conheco esse imovel|nao tenho esse imovel/.test(t);
  const semInteresse = /sem interesse|nao tenho interesse|nao quero|nao preciso|nao autorizo|nao vou autorizar|deixa quieto/.test(t);
  const autoriza = /\bautorizo\b|pode anunciar e vender|esta autorizado|autorizacao concedida|pode divulgar e vender|concordo com a divulgacao/.test(t);
  const dono = /sou o dono|sou a dona|eu sou o proprietario|eu sou a proprietaria|o imovel e meu|e meu sim|sim,? (eu )?sou|sim,? e meu|^sim[.!]?$|^sou[.!]?$|proprietario sim/.test(t);
  const interesse = /tenho interesse|pode anunciar|pode divulgar|quero anunciar|pode vender|fico interessad|quero sim|tenho sim/.test(t);
  const donoConfirmado = status === 'confirmado_dono' || status === 'autorizado';
  if (naoDono) return { acao: 'nao_e_dono' };
  if (parar && !autoriza) return { acao: 'sem_interesse' };
  if (semInteresse && !autoriza) return { acao: 'sem_interesse' };
  if (autoriza && (donoConfirmado || dono || interesse || status === 'em_conversa' || status === 'enviado')) return { acao: 'autorizado' };
  if (dono && interesse) return { acao: 'dono_e_interesse' };
  if (dono) return { acao: 'confirmado_dono' };
  if (interesse && donoConfirmado) return { acao: 'interesse' };
  if (interesse) return { acao: 'esclarecer' };
  return { acao: 'ambiguo' };
}

async function decidir(numero, texto, imovel) {
  const base = classificar(numero.status, texto);
  if (base.acao !== 'ambiguo' || process.env.CAPTACAO_IA_USAR_MODELO !== '1') return base.acao === 'ambiguo' ? { acao: 'esclarecer' } : base;
  try {
    const ia = require('../agentes/ia');
    if (!ia.ajustes().tem_chave) return { acao: 'esclarecer' };
    const d = dadosPublicos(imovel);
    const sistema = `Você classifica uma resposta de WhatsApp da captação da ${d.empresa}. Não invente dados e não peça endereço. Responda só JSON.`;
    const pedido = `Imóvel público: ${d.tipo}${d.onde}, referência ${d.codigo}. Status atual: ${numero.status}. Mensagem: ${String(texto).slice(0, 800)}. Devolva {"acao":"nao_e_dono|sem_interesse|confirmado_dono|dono_e_interesse|interesse|autorizado|esclarecer"}.`;
    const bruto = await ia.perguntar(sistema, pedido, { timeout: 20000 });
    const j = JSON.parse(String(bruto).replace(/^[^{]+/, '').replace(/[^}]+$/, ''));
    const ok = ['nao_e_dono', 'sem_interesse', 'confirmado_dono', 'dono_e_interesse', 'interesse', 'autorizado', 'esclarecer'];
    if (ok.includes(j.acao)) return { acao: j.acao };
  } catch { /* volta ao roteiro */ }
  return { acao: 'esclarecer' };
}

function imovelDe(id) {
  return one(`SELECT i.id, i.codigo, i.tipo, i.bairro, i.proprietario_id, c.nome condominio_nome
    FROM imoveis i LEFT JOIN condominios c ON c.id=i.condominio_id WHERE i.id=?`, id);
}

function transicao(numero, para, detalhe) {
  const de = numero.status;
  if (de !== para) run(`UPDATE captacao_ia_numeros SET status=?, atualizado_em=datetime('now','localtime') WHERE id=?`, para, numero.id);
  run(`INSERT INTO captacao_ia_eventos(numero_id,de_status,para_status,detalhe,criado_em) VALUES(?,?,?,?,datetime('now','localtime'))`,
    numero.id, de, para, detalhe);
  numero.status = para;
}

function interromperOutros(imovelId, excetoId) {
  const outros = all(`SELECT id, status FROM captacao_ia_numeros WHERE imovel_id=? AND id<>? AND status='pendente'`, imovelId, excetoId);
  for (const o of outros) {
    run(`UPDATE captacao_ia_numeros SET status='interrompido', ia_ativa=0, atualizado_em=datetime('now','localtime') WHERE id=? AND status='pendente'`, o.id);
    run(`INSERT INTO captacao_ia_eventos(numero_id,de_status,para_status,detalhe,criado_em) VALUES(?,?,?,?,datetime('now','localtime'))`,
      o.id, 'pendente', 'interrompido', 'Proprietário confirmado em outro número deste imóvel. Os disparos pendentes foram interrompidos.');
  }
  return outros.length;
}

function donoJaConfirmado(imovelId) {
  return !!one(`SELECT id FROM captacao_ia_numeros WHERE imovel_id=? AND status IN ('confirmado_dono','autorizado') LIMIT 1`, imovelId);
}

function gravarSaida(numeroId, texto, modo, waId, autor) {
  run(`INSERT INTO captacao_ia_mensagens(numero_id,direcao,texto,autor,modo,wa_id,criado_em) VALUES(?,?,?,?,?,?,datetime('now','localtime'))`,
    numeroId, 'saida', texto, autor || 'IA de captação', modo || 'simulado', waId || null);
}

async function falar(numero, texto, autor) {
  const env = await require('./captacao-ia-wa').enviarTexto(numero.telefone_norm, texto);
  gravarSaida(numero.id, texto, env.modo, env.wa_id, autor);
  return env;
}

function aplicar(numero, imovel, acao, textoCliente) {
  if (acao === 'nao_e_dono') {
    transicao(numero, 'numero_errado', 'A pessoa disse que não é a proprietária ou que o número está errado.');
    run(`UPDATE captacao_ia_numeros SET ia_ativa=0, encerrada=1, atualizado_em=datetime('now','localtime') WHERE id=?`, numero.id);
    return msgNaoDono();
  }
  if (acao === 'sem_interesse') {
    transicao(numero, 'sem_interesse', 'A pessoa disse que não tem interesse.');
    run(`UPDATE captacao_ia_numeros SET ia_ativa=0, encerrada=1, atualizado_em=datetime('now','localtime') WHERE id=?`, numero.id);
    return msgSemInteresse();
  }
  if (['confirmado_dono', 'dono_e_interesse', 'interesse', 'autorizado'].includes(acao)) {
    if (!['confirmado_dono', 'autorizado'].includes(numero.status)) {
      transicao(numero, 'confirmado_dono', 'A pessoa confirmou que o imóvel é dela.');
      interromperOutros(numero.imovel_id, numero.id);
    }
    if (acao === 'autorizado') {
      const trecho = String(textoCliente || '').trim().slice(0, 500);
      transicao(numero, 'autorizado', 'Autorização de anúncio e venda coletada.');
      run(`UPDATE captacao_ia_numeros SET autorizado_em=datetime('now','localtime'), autorizado_trecho=?, ia_ativa=0, encerrada=1, atualizado_em=datetime('now','localtime') WHERE id=?`, trecho, numero.id);
      return msgAutorizado(imovel);
    }
    if (acao === 'dono_e_interesse' || acao === 'interesse') return msgPedirAutorizacao(imovel);
    return msgDepoisDoSim(imovel);
  }
  if (numero.status === 'enviado') transicao(numero, 'em_conversa', 'A resposta ainda não confirmou se a pessoa é a proprietária.');
  return msgEsclarecer();
}

function acharNumero(telefone) {
  if (!ligada()) return null;
  const chave = chaveTel(telefone);
  if (!chave || chave.length < 8) return null;
  const fim = chave.slice(-8);
  const rows = all(`SELECT * FROM captacao_ia_numeros WHERE telefone_norm LIKE ? ORDER BY id DESC`, `%${fim}`);
  const ativos = rows.filter((n) => chaveTel(n.telefone_norm) === chave && ['enviado', 'em_conversa', 'confirmado_dono'].includes(n.status) && !n.encerrada);
  if (ativos.length) return ativos[0];
  return rows.find((n) => chaveTel(n.telefone_norm) === chave) || null;
}

async function receber({ telefone, texto, wa_id, nome }) {
  const numero = acharNumero(telefone);
  if (!numero) return { tratado: false, vinculado: false };
  if (wa_id && one('SELECT id FROM captacao_ia_mensagens WHERE wa_id=?', wa_id)) return { tratado: true, vinculado: true, duplicada: true, tipo: 'captacao' };
  run(`INSERT INTO captacao_ia_mensagens(numero_id,direcao,texto,autor,modo,wa_id,criado_em) VALUES(?,?,?,?,?,?,datetime('now','localtime'))`,
    numero.id, 'entrada', String(texto || '').slice(0, 4000), nome || 'Proprietário', 'qr', wa_id || null);
  const fechado = numero.encerrada || !numero.ia_ativa || ['numero_errado', 'sem_interesse', 'autorizado', 'interrompido', 'erro', 'pendente'].includes(numero.status);
  if (fechado) return { tratado: true, vinculado: true, respondido: false, tipo: 'captacao', numero_id: numero.id };
  const imovel = imovelDe(numero.imovel_id);
  const escolha = await decidir(numero, texto, imovel);
  const resposta = aplicar(numero, imovel, escolha.acao, texto);
  if (resposta) await falar(numero, resposta, 'IA de captação');
  return { tratado: true, vinculado: true, respondido: !!resposta, tipo: 'captacao', numero_id: numero.id, status: numero.status };
}

async function processarFila() {
  if (!ligada()) return { enviados: 0 };
  const seg = intervaloSeg();
  let enviados = 0;
  for (let n = 0; n < 30; n++) {
    if (seg > 0 && enviados > 0) break;
    const ultimo = Number(getConfig('captacao_ia_ultimo_envio') || 0);
    if (seg > 0 && ultimo && Date.now() - ultimo < seg * 1000) break;
    const p = one(`SELECT * FROM captacao_ia_numeros WHERE status='pendente' AND (enviar_apos IS NULL OR enviar_apos<=datetime('now','localtime')) ORDER BY id LIMIT 1`);
    if (!p) break;
    if (donoJaConfirmado(p.imovel_id)) {
      interromperOutros(p.imovel_id, 0);
      continue;
    }
    const tomado = run(`UPDATE captacao_ia_numeros SET status='enviado', atualizado_em=datetime('now','localtime') WHERE id=? AND status='pendente'`, p.id);
    if (!tomado.changes) continue;
    p.status = 'enviado';
    const disparo = one('SELECT mensagem_inicial FROM captacao_ia_disparos WHERE id=?', p.disparo_id);
    try {
      const env = await require('./captacao-ia-wa').enviarTexto(p.telefone_norm, disparo.mensagem_inicial);
      gravarSaida(p.id, disparo.mensagem_inicial, env.modo, env.wa_id, 'IA de captação');
      run(`INSERT INTO captacao_ia_eventos(numero_id,de_status,para_status,detalhe,criado_em) VALUES(?,?,?,?,datetime('now','localtime'))`,
        p.id, 'pendente', 'enviado', env.modo === 'qr' ? 'Mensagem enviada pelo WhatsApp QR da imobiliária.' : 'Mensagem registrada em modo simulado. Nada saiu pelo WhatsApp.');
      setConfig('captacao_ia_ultimo_envio', String(Date.now()));
      enviados++;
    } catch (e) {
      run(`UPDATE captacao_ia_numeros SET status='erro', ultimo_erro=?, atualizado_em=datetime('now','localtime') WHERE id=?`, String(e.message).slice(0, 200), p.id);
      run(`INSERT INTO captacao_ia_eventos(numero_id,de_status,para_status,detalhe,criado_em) VALUES(?,?,?,?,datetime('now','localtime'))`,
        p.id, 'enviado', 'erro', String(e.message).slice(0, 200));
    }
  }
  return { enviados };
}

function sugestoesFisguei(imovelId) {
  try {
    return all(`SELECT c.valor, p.nome FROM fisguei_contatos c
      JOIN fisguei_pessoas p ON p.id=c.pessoa_id
      JOIN fisguei_anuncios a ON a.id=p.anuncio_id
      WHERE a.imovel_id=? AND c.tipo='tel'`, imovelId);
  } catch { return []; }
}

function painel(imovelId) {
  const im = imovelDe(imovelId) || falha(404, 'Imóvel não encontrado.');
  const dono = im.proprietario_id ? one('SELECT nome, telefone, nao_contatar FROM proprietarios WHERE id=?', im.proprietario_id) : null;
  const conexao = require('./captacao-ia-wa').estado();
  const ia = estadoIa();
  if (!ligada()) {
    return {
      disponivel: false, conexao, ia, mensagem_inicial: mensagemInicial(im), telefones: [], numeros: [], autorizacao: null,
      orientacao: 'Falta aplicar sql/house-captacao-ia-whatsapp.sql no schema house. A ficha continua abrindo.',
    };
  }
  const cadastrados = extrairTelefones(dono && dono.telefone);
  const extras = [];
  for (const s of sugestoesFisguei(imovelId)) {
    for (const n of extrairTelefones(s.valor)) if (!cadastrados.includes(n) && !extras.some((e) => e.norm === n)) extras.push({ norm: n, nome: s.nome });
  }
  const numeros = all(`SELECT * FROM captacao_ia_numeros WHERE imovel_id=? ORDER BY id`, imovelId);
  const ids = numeros.map((n) => n.id);
  const mensagens = ids.length ? all(`SELECT * FROM captacao_ia_mensagens WHERE numero_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids) : [];
  const porNumero = new Map(numeros.map((n) => [n.id, []]));
  for (const m of mensagens) porNumero.get(m.numero_id).push(m);
  const autorizacao = numeros.find((n) => n.status === 'autorizado' && n.autorizado_em);
  const telefones = [
    ...cadastrados.map((norm) => ({ norm, exibicao: exibirTel(norm), origem: 'cadastro', nome: dono && dono.nome, selecionado: true })),
    ...extras.map((e) => ({ norm: e.norm, exibicao: exibirTel(e.norm), origem: 'consulta', nome: e.nome, selecionado: false })),
  ];
  return {
    disponivel: true,
    conexao, ia,
    mensagem_inicial: mensagemInicial(im),
    pode_disparar: !!(dono && !dono.nao_contatar),
    motivo_bloqueio: !dono ? 'Cadastre o proprietário antes de disparar.' : (dono.nao_contatar ? 'Este proprietário está marcado como não contatar.' : null),
    telefones,
    numeros: numeros.map((n) => ({ ...n, exibicao: exibirTel(n.telefone_norm), mensagens: porNumero.get(n.id) || [] })),
    autorizacao: autorizacao ? { em: autorizacao.autorizado_em, telefone: exibirTel(autorizacao.telefone_norm), trecho: autorizacao.autorizado_trecho, numero_id: autorizacao.id } : null,
    orientacao: null,
  };
}

async function disparar(imovelId, usuario, telefonesPedidos) {
  if (!ligada()) falha(400, 'Aplique sql/house-captacao-ia-whatsapp.sql no schema house antes de disparar.');
  const im = imovelDe(imovelId) || falha(404, 'Imóvel não encontrado.');
  const dono = im.proprietario_id ? one('SELECT * FROM proprietarios WHERE id=?', im.proprietario_id) : null;
  if (dono && dono.nao_contatar) falha(400, 'Este proprietário está marcado como não contatar.');
  const brutos = Array.isArray(telefonesPedidos) && telefonesPedidos.length ? telefonesPedidos : (dono && dono.telefone ? [dono.telefone] : []);
  const normas = [];
  const vistos = new Set();
  for (const item of brutos) {
    for (const n of extrairTelefones(item)) {
      const k = chaveTel(n);
      if (vistos.has(k)) continue;
      vistos.add(k);
      normas.push(n);
    }
  }
  if (!normas.length) falha(400, 'Selecione ao menos um telefone com DDD.');
  if (donoJaConfirmado(imovelId)) falha(400, 'O proprietário já foi confirmado em um dos números. Os outros disparos ficam interrompidos.');
  const mensagem = mensagemInicial(im);
  const disparoId = Number(run(`INSERT INTO captacao_ia_disparos(imovel_id,criado_por,mensagem_inicial,criado_em) VALUES(?,?,?,datetime('now','localtime'))`,
    imovelId, usuario.id, mensagem).lastInsertRowid);
  const seg = intervaloSeg();
  const ignorados = [];
  const criados = [];
  let ordem = 0;
  for (const tel of normas) {
    const ex = one('SELECT * FROM captacao_ia_numeros WHERE imovel_id=? AND telefone_norm=?', imovelId, tel);
    if (ex && !['erro'].includes(ex.status)) {
      ignorados.push({ telefone: exibirTel(tel), status: ex.status, motivo: ex.status === 'pendente' ? 'Já está na fila.' : 'Este número já foi contatado neste imóvel.' });
      continue;
    }
    const atraso = ordem * seg;
    ordem++;
    if (ex && ex.status === 'erro') {
      run(`UPDATE captacao_ia_numeros SET disparo_id=?, status='pendente', ia_ativa=1, encerrada=0, ultimo_erro=NULL, enviar_apos=datetime('now','localtime','+${atraso} seconds'), atualizado_em=datetime('now','localtime') WHERE id=?`,
        disparoId, ex.id);
      criados.push(ex.id);
    } else {
      const id = Number(run(`INSERT INTO captacao_ia_numeros(disparo_id,imovel_id,telefone,telefone_norm,status,enviar_apos,criado_em,atualizado_em) VALUES(?,?,?,?, 'pendente', datetime('now','localtime','+${atraso} seconds'), datetime('now','localtime'), datetime('now','localtime'))`,
        disparoId, imovelId, exibirTel(tel), tel).lastInsertRowid);
      criados.push(id);
    }
  }
  const fila = await processarFila();
  return { disparo_id: disparoId, mensagem_inicial: mensagem, criados: criados.length, ignorados, enviados: fila.enviados, conexao: require('./captacao-ia-wa').estado() };
}

function numeroDoImovel(imovelId, numeroId) {
  return one('SELECT * FROM captacao_ia_numeros WHERE id=? AND imovel_id=?', numeroId, imovelId) || falha(404, 'Telefone não encontrado nesta captação.');
}

function assumir(imovelId, numeroId, usuario) {
  const n = numeroDoImovel(imovelId, numeroId);
  run(`UPDATE captacao_ia_numeros SET ia_ativa=0, assumido_por=?, atualizado_em=datetime('now','localtime') WHERE id=?`, usuario.id, n.id);
  run(`INSERT INTO captacao_ia_mensagens(numero_id,direcao,texto,autor,modo,criado_em) VALUES(?,?,?,?,?,datetime('now','localtime'))`,
    n.id, 'sistema', `${usuario.nome} pausou a IA e assumiu a conversa.`, usuario.nome, 'manual');
  run(`INSERT INTO captacao_ia_eventos(numero_id,de_status,para_status,detalhe,criado_em) VALUES(?,?,?,?,datetime('now','localtime'))`,
    n.id, n.status, n.status, 'IA pausada. O corretor assumiu.');
  return { ok: true };
}

function retomar(imovelId, numeroId) {
  const n = numeroDoImovel(imovelId, numeroId);
  if (n.encerrada || ['numero_errado', 'sem_interesse', 'autorizado', 'interrompido'].includes(n.status)) falha(400, 'Esta conversa já foi encerrada.');
  run(`UPDATE captacao_ia_numeros SET ia_ativa=1, assumido_por=NULL, atualizado_em=datetime('now','localtime') WHERE id=?`, n.id);
  run(`INSERT INTO captacao_ia_mensagens(numero_id,direcao,texto,autor,modo,criado_em) VALUES(?,?,?,?,?,datetime('now','localtime'))`,
    n.id, 'sistema', 'A IA de captação voltou a responder este número.', 'Sistema', 'manual');
  return { ok: true };
}

function encerrar(imovelId, numeroId, usuario) {
  const n = numeroDoImovel(imovelId, numeroId);
  run(`UPDATE captacao_ia_numeros SET ia_ativa=0, encerrada=1, assumido_por=?, atualizado_em=datetime('now','localtime') WHERE id=?`, usuario.id, n.id);
  run(`INSERT INTO captacao_ia_mensagens(numero_id,direcao,texto,autor,modo,criado_em) VALUES(?,?,?,?,?,datetime('now','localtime'))`,
    n.id, 'sistema', `${usuario.nome} encerrou a IA neste número.`, usuario.nome, 'manual');
  return { ok: true };
}

async function mensagemManual(imovelId, numeroId, usuario, texto) {
  const n = numeroDoImovel(imovelId, numeroId);
  if (n.ia_ativa) falha(400, 'Pause a IA e assuma a conversa antes de escrever.');
  if (n.encerrada) falha(400, 'Esta conversa está encerrada.');
  const t = txt(texto, 2000) || falha(400, 'Escreva a mensagem.');
  await falar(n, t, usuario.nome);
  return { ok: true, modo: require('./captacao-ia-wa').envioRealLiberado() ? 'qr' : 'simulado' };
}

function listarConversas() {
  if (!ligada()) return [];
  return all(`SELECT n.id, n.imovel_id, n.telefone_norm, n.status, n.atualizado_em, i.codigo, i.tipo, i.bairro, p.nome proprietario,
      (SELECT texto FROM captacao_ia_mensagens m WHERE m.numero_id=n.id ORDER BY m.id DESC LIMIT 1) ultima,
      (SELECT direcao FROM captacao_ia_mensagens m WHERE m.numero_id=n.id ORDER BY m.id DESC LIMIT 1) direcao,
      (SELECT criado_em FROM captacao_ia_mensagens m WHERE m.numero_id=n.id ORDER BY m.id DESC LIMIT 1) criado_em
    FROM captacao_ia_numeros n
    JOIN imoveis i ON i.id=n.imovel_id
    LEFT JOIN proprietarios p ON p.id=i.proprietario_id
    WHERE n.status <> 'pendente'
    ORDER BY n.id DESC LIMIT 200`).map((c) => ({
    id: c.id,
    tipo: 'captacao',
    imovel_id: c.imovel_id,
    nome: c.proprietario || 'Proprietário',
    telefone: c.telefone_norm,
    codigo: c.codigo,
    resumo: `${c.codigo} · ${c.tipo}${c.bairro ? ' · ' + c.bairro : ''}`,
    ultima: c.ultima,
    direcao: c.direcao,
    criado_em: c.criado_em || c.atualizado_em,
    status: c.status,
    tem_sugestao: 0,
  }));
}

function conversa(numeroId) {
  if (!ligada()) falha(400, 'Captação por IA ainda não está no banco.');
  const n = one(`SELECT n.*, i.codigo, i.tipo, i.bairro, c.nome condominio_nome, p.nome proprietario
    FROM captacao_ia_numeros n JOIN imoveis i ON i.id=n.imovel_id
    LEFT JOIN condominios c ON c.id=i.condominio_id
    LEFT JOIN proprietarios p ON p.id=i.proprietario_id
    WHERE n.id=?`, numeroId) || falha(404, 'Conversa não encontrada.');
  const mensagens = all('SELECT * FROM captacao_ia_mensagens WHERE numero_id=? ORDER BY id', n.id);
  return {
    tipo: 'captacao',
    numero: { ...n, exibicao: exibirTel(n.telefone_norm) },
    mensagens,
    autorizacao: n.status === 'autorizado' ? { em: n.autorizado_em, telefone: exibirTel(n.telefone_norm), trecho: n.autorizado_trecho } : null,
  };
}

module.exports = {
  ligada, extrairTelefones, normTel, exibirTel, classificar, mensagemInicial, estadoIa,
  painel, disparar, receber, processarFila, assumir, retomar, encerrar, mensagemManual,
  listarConversas, conversa,
};
