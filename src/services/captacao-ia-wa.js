// WhatsApp da HOUSE por QR code (Baileys), no PC da imobiliária.
// Nada sai de verdade sem CAPTACAO_IA_WHATSAPP=qr e CAPTACAO_IA_ENVIAR=1.
// Testes (HOUSE_DB) e a Vercel nunca abrem o aparelho nem enviam mensagem.
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const { getConfig, setConfig } = require('../db');

const PASTA = path.join(cfg.DATA_DIR, 'whatsapp-captacao-ia');
const temSessao = () => fs.existsSync(path.join(PASTA, 'creds.json'));
let sock = null;
let B = null;
let timer = null;
let reconectando = false;
const st = { estado: 'desconectado', qr: null, numero: null, erro: null };

const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), '[captação IA]', ...a);
const telDoJid = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

function envioRealLiberado() {
  // O app só chama a ponte (ou o aparelho local) quando CAPTACAO_IA_ENVIAR=1.
  // Testes (HOUSE_DB) nunca enviam. Na Vercel o envio real só existe com a ponte.
  if (process.env.CAPTACAO_IA_ENVIAR !== '1') return false;
  if (process.env.CAPTACAO_IA_WHATSAPP !== 'qr') return false;
  if (process.env.HOUSE_DB) return false;
  if (require('./whatsapp-ponte').configurada()) return true;
  return !process.env.VERCEL;
}

function qrNoProcesso() {
  return process.env.CAPTACAO_IA_WHATSAPP === 'qr' && !process.env.HOUSE_DB && !process.env.VERCEL;
}

function publica() {
  try {
    setConfig('captacao_ia_wa', JSON.stringify({
      estado: st.estado, qr: st.qr, numero: st.numero, erro: st.erro, em: new Date().toISOString(),
    }));
  } catch (e) { log('não consegui gravar o estado:', e.message); }
}

function estado() {
  const modo = process.env.CAPTACAO_IA_WHATSAPP === 'qr' ? 'qr' : 'simulado';
  let salvo = {};
  try { salvo = JSON.parse(getConfig('captacao_ia_wa') || '{}'); } catch { salvo = {}; }
  const conectado = modo === 'qr' && (st.estado === 'conectado' || salvo.estado === 'conectado');
  let orientacao = null;
  if (modo !== 'qr') {
    orientacao = 'O WhatsApp da HOUSE é por QR code, no celular da imobiliária, e não pela API oficial da Meta. '
      + 'No PC da imobiliária defina CAPTACAO_IA_WHATSAPP=qr e reinicie o sistema. '
      + 'CAPTACAO_IA_ENVIAR só pode ser 1 quando o pareamento estiver conferido: sem isso nenhuma mensagem sai. '
      + 'O recebimento externo usa CAPTACAO_IA_WEBHOOK_TOKEN no cabeçalho x-captacao-token. '
      + 'Intervalo entre disparos: CAPTACAO_IA_INTERVALO_S (padrão 30 segundos). '
      + 'Na Vercel o QR code da tela de boas-vindas vem da ponte (WHATSAPP_BRIDGE_URL), um processo que fica ligado fora da Vercel. Sem a ponte, a tela avisa e o sistema continua. '
      + 'Nenhum segredo fica no código.';
  } else if (!conectado) {
    orientacao = 'Abra o WhatsApp do número da imobiliária, toque em Aparelhos conectados e leia o QR code. '
      + 'Enquanto não conectar, os disparos ficam registrados e não saem. '
      + 'CAPTACAO_IA_ENVIAR=1 é o que libera o envio de verdade.';
  } else if (!envioRealLiberado()) {
    orientacao = 'O QR code está pareado, mas CAPTACAO_IA_ENVIAR não é 1. Nada é enviado ao WhatsApp.';
  }
  return {
    modo,
    estado: modo !== 'qr' ? 'nao_configurado' : (st.estado === 'conectado' ? 'conectado' : (salvo.estado || st.estado || 'desconectado')),
    qr: modo === 'qr' && (st.qr || salvo.qr) && (st.estado === 'qr' || salvo.estado === 'qr') ? (st.qr || salvo.qr) : null,
    numero: st.numero || salvo.numero || null,
    pode_enviar: envioRealLiberado() && conectado,
    orientacao,
    variaveis: ['CAPTACAO_IA_WHATSAPP', 'CAPTACAO_IA_ENVIAR', 'CAPTACAO_IA_WEBHOOK_TOKEN', 'CAPTACAO_IA_INTERVALO_S', 'CAPTACAO_IA_USAR_MODELO', 'WHATSAPP_BRIDGE_URL', 'WHATSAPP_BRIDGE_TOKEN', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY'],
  };
}

const AVISO_SEM_PONTE = 'A ponte do WhatsApp não está configurada. Defina WHATSAPP_BRIDGE_URL e WHATSAPP_BRIDGE_TOKEN no ambiente da HOUSE e suba o processo da pasta whatsapp-bridge/ num servidor que fique ligado. Enquanto isso, esta tela não mostra QR code e o restante do sistema continua.';
const CAMINHO_QR = 'WhatsApp > Aparelhos conectados > Conectar aparelho';

async function estadoAoVivo() {
  const ponte = require('./whatsapp-ponte');
  if (ponte.configurada()) {
    try {
      const st = await ponte.status();
      const estadoNome = st.estado || 'desconectado';
      const conectado = estadoNome === 'conectado';
      let qrImg = null;
      if (!conectado && (estadoNome === 'qr' || st.tem_qr)) {
        const q = st.qr ? st : await ponte.qr().catch(() => st);
        qrImg = q && q.qr || null;
      }
      return {
        ponte: true,
        modo: 'qr',
        estado: estadoNome,
        qr: conectado ? null : qrImg,
        numero: st.numero || null,
        pode_enviar: envioRealLiberado() && conectado,
        aviso: null,
        orientacao: conectado
          ? (envioRealLiberado() ? null : 'WhatsApp conectado, mas CAPTACAO_IA_ENVIAR não é 1. Nenhuma mensagem sai.')
          : `No celular: ${CAMINHO_QR}. Aponte a câmera para o QR code.`,
      };
    } catch (e) {
      return {
        ponte: true, modo: 'qr', estado: 'erro', qr: null, numero: null, pode_enviar: false,
        aviso: (e && e.message) || 'Não consegui falar com a ponte do WhatsApp.',
        orientacao: `Quando o QR code voltar: ${CAMINHO_QR}.`,
      };
    }
  }
  const local = estado();
  if (!qrNoProcesso()) {
    return { ...local, ponte: false, qr: null, aviso: AVISO_SEM_PONTE };
  }
  return { ...local, ponte: false, aviso: null };
}

async function pedirAoVivo(cmd) {
  const ponte = require('./whatsapp-ponte');
  if (ponte.configurada()) {
    if (cmd === 'desconectar') {
      try { await ponte.logout(); } catch (e) {
        const atual = await estadoAoVivo();
        return { ...atual, aviso: e.message || atual.aviso };
      }
    }
    return estadoAoVivo();
  }
  if (!qrNoProcesso()) {
    return { ...await estadoAoVivo(), aviso: AVISO_SEM_PONTE };
  }
  pedir(cmd);
  return { ...estado(), ponte: false, aviso: null };
}

async function enviarTexto(telefone, texto) {
  if (!envioRealLiberado()) return { modo: 'simulado', wa_id: null };
  if (require('./whatsapp-ponte').configurada()) {
    const r = await require('./whatsapp-ponte').enviar(telefone, texto);
    return { modo: 'qr', wa_id: r && r.wa_id || null };
  }
  if (!sock || st.estado !== 'conectado') {
    const e = new Error('O WhatsApp por QR code da imobiliária não está conectado.');
    e.status = 409;
    throw e;
  }
  const dig = String(telefone || '').replace(/\D/g, '');
  const [w] = await sock.onWhatsApp(dig).catch(() => [null]);
  if (w && w.exists === false) {
    const e = new Error('Número sem WhatsApp.');
    e.status = 422;
    throw e;
  }
  const jid = w && w.jid ? w.jid : `${dig}@s.whatsapp.net`;
  const r = await sock.sendMessage(jid, { text: String(texto || '').slice(0, 4000) });
  return { modo: 'qr', wa_id: r && r.key && r.key.id || null };
}

async function conecta() {
  if (!qrNoProcesso()) return;
  if (!B) B = await import('baileys');
  const pino = (await import('pino')).default;
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = B;
  fs.mkdirSync(PASTA, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(PASTA);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* versão embutida */ }
  sock = makeWASocket({ auth: state, version, logger: pino({ level: 'silent' }), browser: Browsers.windows(`${cfg.CLIENTE_NOME} Captação`), markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) {
      st.estado = 'qr'; st.erro = null;
      try { st.qr = await require('qrcode').toDataURL(u.qr, { margin: 1, width: 280 }); } catch { st.qr = null; }
      publica();
    }
    if (u.connection === 'open') {
      st.estado = 'conectado'; st.qr = null; st.erro = null; st.numero = telDoJid(sock.user && sock.user.id);
      publica();
    }
    if (u.connection === 'close') {
      const codigo = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
      const saiu = codigo === DisconnectReason.loggedOut;
      st.estado = saiu ? 'desconectado' : 'reconectando'; st.qr = null;
      st.erro = saiu ? 'O aparelho foi desconectado no celular. Leia o QR code de novo.' : null;
      publica();
      if (saiu) fs.rmSync(PASTA, { recursive: true, force: true });
      if (!reconectando && qrNoProcesso()) {
        reconectando = true;
        setTimeout(() => { reconectando = false; conecta().catch((e) => log(e.message)); }, saiu ? 3000 : 8000);
      }
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      try {
        if (!m.message || m.key.fromMe) continue;
        const jid = m.key.remoteJid || '';
        if (jid.endsWith('@g.us') || jid === 'status@broadcast') continue;
        const msg = m.message.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
        const texto = msg.conversation || (msg.extendedTextMessage && msg.extendedTextMessage.text) || '';
        if (!texto) continue;
        await entrada({ telefone: telDoJid(jid), texto, wa_id: m.key.id, nome: m.pushName || null });
      } catch (e) { log('erro ao ler:', e.message); }
    }
  });
}

async function comandos() {
  const c = getConfig('captacao_ia_wa_cmd');
  if (!c) return;
  setConfig('captacao_ia_wa_cmd', null);
  if (!qrNoProcesso()) return;
  if (c === 'conectar' && st.estado !== 'conectado') await conecta();
  if (c === 'desconectar') {
    try { await sock.logout(); } catch { /* já saiu */ }
    try { sock && sock.end(); } catch { /* socket já fechado */ }
    sock = null;
    fs.rmSync(PASTA, { recursive: true, force: true });
    st.estado = 'desconectado'; st.qr = null; st.numero = null;
    publica();
  }
}

function pedir(cmd) {
  if (cmd === 'conectar' || cmd === 'desconectar') setConfig('captacao_ia_wa_cmd', cmd);
  return estado();
}

async function entrada(msg) {
  const cap = require('./captacao-ia');
  if (cap.ligada()) {
    const r = await cap.receber(msg);
    if (r.tratado) return r;
  }
  return require('./pre-atendimento').receber(msg);
}

function iniciar() {
  if (!qrNoProcesso()) return;
  log('QR code da imobiliária: a tela mostra o código quando alguém pedir para parear');
  if (temSessao()) conecta().catch((e) => log(e.message));
  else publica();
  if (timer) return;
  timer = setInterval(() => {
    comandos().catch((e) => log(e.message));
    require('./captacao-ia').processarFila().catch((e) => log(e.message));
  }, 15000);
}

module.exports = { estado, estadoAoVivo, enviarTexto, iniciar, pedir, pedirAoVivo, entrada, envioRealLiberado };
