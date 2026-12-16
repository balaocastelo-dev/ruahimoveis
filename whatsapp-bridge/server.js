// Ponte do WhatsApp da HOUSE. Processo persistente (Windows, Linux ou Docker).
// A Vercel só consulta esta URL. A sessão do aparelho fica nesta máquina.
// Nada é enviado de verdade sem CAPTACAO_IA_ENVIAR=1 neste processo.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

function carregaEnvLocal() {
  const arq = path.join(__dirname, '.env');
  if (!fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, 'utf8').split(/\r?\n/)) {
    const s = linha.trim();
    if (!s || s.startsWith('#')) continue;
    const i = s.indexOf('=');
    if (i < 1) continue;
    const k = s.slice(0, i).trim();
    let v = s.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
carregaEnvLocal();

const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), '[ponte]', ...a);
const telDoJid = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const ehLidJid = (jid) => /@lid$/.test(String(jid || ''));

function tokenOk(header, esperado) {
  if (!esperado || !header) return false;
  const a = Buffer.from(String(header));
  const b = Buffer.from(String(esperado));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function criaSessaoBaileys() {
  const pasta = path.resolve(process.env.WHATSAPP_BRIDGE_SESSAO || path.join(__dirname, 'sessao'));
  const st = { estado: 'desconectado', qr: null, numero: null, erro: null };
  // Conversas do aparelho conectado, guardadas nesta máquina (WHATSAPP_BRIDGE_REGISTRAR=0 desliga).
  let registro = null;
  if (process.env.WHATSAPP_BRIDGE_REGISTRAR !== '0') {
    try {
      const arq = path.resolve(process.env.WHATSAPP_BRIDGE_CONVERSAS || path.join(pasta, '..', 'whatsapp-conversas.sqlite'));
      registro = require('./conversas').criaRegistro(arq);
      log('registro de conversas em', arq);
    } catch (e) { log('registro de conversas desligado:', e.message); }
  }
  const registra = (fn) => { if (!registro) return null; try { return fn(registro); } catch (e) { log('registro:', e.message); return null; } };
  let sock = null;
  let B = null;
  let reconectando = false;

  async function publicaQr(raw) {
    st.estado = 'qr';
    st.erro = null;
    try { st.qr = await require('qrcode').toDataURL(raw, { margin: 1, width: 280 }); } catch { st.qr = null; }
  }

  async function encaminhar(msg) {
    const url = process.env.CAPTACAO_IA_WEBHOOK_URL || '';
    const segredo = process.env.CAPTACAO_IA_WEBHOOK_TOKEN || '';
    if (!url || !segredo) {
      log('mensagem recebida sem CAPTACAO_IA_WEBHOOK_URL ou CAPTACAO_IA_WEBHOOK_TOKEN: não encaminhei');
      return;
    }
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-captacao-token': segredo },
        body: JSON.stringify(msg),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) log('webhook respondeu', r.status);
    } catch (e) { log('webhook falhou:', e.message); }
  }

  async function conecta() {
    if (!B) B = await import('baileys');
    const pino = (await import('pino')).default;
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = B;
    fs.mkdirSync(pasta, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(pasta);
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* versão embutida */ }
    sock = makeWASocket({
      auth: state, version, logger: pino({ level: 'silent' }),
      browser: Browsers.windows('HOUSE WhatsApp'), markOnlineOnConnect: false, syncFullHistory: false,
    });
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (u) => {
      if (u.qr) await publicaQr(u.qr);
      if (u.connection === 'open') {
        st.estado = 'conectado'; st.qr = null; st.erro = null;
        st.numero = telDoJid(sock.user && sock.user.id);
        log('conectado', st.numero ? 'final ' + st.numero.slice(-4) : '');
      }
      if (u.connection === 'close') {
        const codigo = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
        const saiu = codigo === DisconnectReason.loggedOut;
        st.estado = saiu ? 'desconectado' : 'reconectando';
        st.qr = null;
        st.erro = saiu ? 'O aparelho foi desconectado no celular.' : null;
        if (saiu) fs.rmSync(pasta, { recursive: true, force: true });
        if (!reconectando) {
          reconectando = true;
          setTimeout(() => { reconectando = false; conecta().catch((e) => log(e.message)); }, saiu ? 3000 : 8000);
        }
      }
    });
    sock.ev.on('contacts.upsert', (lista) => registra((r) => r.contatos(lista)));
    sock.ev.on('contacts.update', (lista) => registra((r) => r.contatos(lista)));
    sock.ev.on('lid-mapping.update', (m) => registra((r) => r.aprendeLid(m && m.lid, m && m.pn)));
    sock.ev.on('chats.upsert', (lista) => registra((r) => { for (const c of lista || []) if (c && c.id && c.name) r.nomeContato(c.id, c.name); }));
    sock.ev.on('messaging-history.set', ({ messages, contacts, lidPnMappings, syncType }) => {
      registra((r) => {
        for (const p of lidPnMappings || []) r.aprendeLid(p.lid, p.pn);
        r.contatos(contacts);
        let n = 0;
        for (const m of messages || []) if (r.mensagem(m, 'historico')) n++;
        if (n) log('histórico recebido:', n, 'mensagens', syncType != null ? '(tipo ' + syncType + ')' : '');
      });
    });
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      for (const m of messages) {
        try {
          if (!m.message) continue;
          registra((r) => r.mensagem(m, type === 'notify' ? 'ao_vivo' : 'sincronizado'));
          if (type !== 'notify' || m.key.fromMe) continue;
          const jid = m.key.remoteJid || '';
          if (jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
          const msg = m.message.ephemeralMessage ? m.message.ephemeralMessage.message : m.message;
          const texto = msg.conversation || (msg.extendedTextMessage && msg.extendedTextMessage.text) || '';
          if (!texto) continue;
          const telefone = await telefoneDe(jid, m.key.remoteJidAlt);
          if (!telefone) { log('mensagem de contato sem número conhecido (LID): guardei na conversa, não encaminhei'); continue; }
          await encaminhar({ telefone, texto: String(texto).slice(0, 4000), wa_id: m.key.id || null, nome: m.pushName || null });
        } catch (e) { log('erro ao ler:', e.message); }
      }
    });
  }

  // Número de verdade do contato. LID (@lid) não é telefone: sem o número, nada vai para o pré-atendimento.
  async function telefoneDe(jid, alt) {
    if (/@s\.whatsapp\.net$/.test(String(alt || '')) && ehLidJid(jid)) { registra((r) => r.aprendeLid(jid, alt)); return telDoJid(alt); }
    if (!ehLidJid(jid)) return telDoJid(jid);
    const conhecido = registra((r) => r.pnDe(jid));
    if (conhecido) return conhecido;
    try {
      const pn = sock && sock.signalRepository && sock.signalRepository.lidMapping && await sock.signalRepository.lidMapping.getPNForLID(require('./conversas').limpaJid(jid));
      if (pn) { registra((r) => r.aprendeLid(jid, pn)); return telDoJid(pn); }
    } catch { /* sem mapeamento */ }
    return null;
  }

  function conversas(opts) {
    if (!registro) { const e = new Error('Registro de conversas desligado nesta ponte.'); e.status = 503; throw e; }
    return registro.listar(opts || {});
  }
  function mensagensDe(jid, limite) {
    if (!registro) { const e = new Error('Registro de conversas desligado nesta ponte.'); e.status = 503; throw e; }
    if (!jid) { const e = new Error('Informe a conversa.'); e.status = 400; throw e; }
    return registro.mensagens(jid, limite);
  }
  // Pede ao celular mensagens mais antigas desta conversa. Não manda nada para o contato.
  async function historico(jid) {
    if (!registro) { const e = new Error('Registro de conversas desligado nesta ponte.'); e.status = 503; throw e; }
    if (!sock || st.estado !== 'conectado') { const e = new Error('O WhatsApp não está conectado.'); e.status = 409; throw e; }
    const velha = registro.maisAntiga(jid);
    if (!velha) { const e = new Error('Ainda não há mensagem desta conversa para pedir as anteriores.'); e.status = 409; throw e; }
    const id = await sock.fetchMessageHistory(50, { remoteJid: registro.canonico(jid), id: velha.wa_id, fromMe: !!velha.from_me }, Math.floor(velha.em / 1000));
    return { ok: true, pedido: id || null };
  }
  // Aviso para o dono do sistema: só para os números de WHATSAPP_AVISO_PARA. Não depende de CAPTACAO_IA_ENVIAR e não alcança clientes.
  async function aviso(texto) {
    const lista = String(process.env.WHATSAPP_AVISO_PARA || '').split(',').map((x) => x.replace(/\D/g, '')).filter((x) => x.length >= 12);
    if (!lista.length) { const e = new Error('Nenhum número em WHATSAPP_AVISO_PARA.'); e.status = 409; throw e; }
    const t = String(texto || '').trim().slice(0, 1000);
    if (!t) { const e = new Error('Informe o texto.'); e.status = 400; throw e; }
    if (!sock || st.estado !== 'conectado') { const e = new Error('O WhatsApp não está conectado.'); e.status = 409; throw e; }
    const ids = [];
    for (const dig of lista) {
      const [w] = await sock.onWhatsApp(dig).catch(() => [null]);
      const jid = w && w.jid ? w.jid : dig + '@s.whatsapp.net';
      const r = await sock.sendMessage(jid, { text: t });
      ids.push(r && r.key && r.key.id || null);
    }
    return { ok: true, enviados: ids.length };
  }

  function status() {
    return {
      estado: st.estado,
      numero: st.numero,
      conectado: st.estado === 'conectado',
      tem_qr: st.estado === 'qr' && !!st.qr,
      qr: st.estado === 'qr' ? st.qr : null,
      erro: st.erro,
    };
  }

  async function logout() {
    try { if (sock) await sock.logout(); } catch { /* já saiu */ }
    try { if (sock) sock.end(); } catch { /* socket já fechado */ }
    sock = null;
    fs.rmSync(pasta, { recursive: true, force: true });
    st.estado = 'desconectado'; st.qr = null; st.numero = null; st.erro = null;
    setTimeout(() => conecta().catch((e) => log(e.message)), 500);
    return { ok: true, estado: 'desconectado' };
  }

  async function enviar(telefone, texto) {
    if (process.env.CAPTACAO_IA_ENVIAR !== '1') {
      const e = new Error('A ponte não envia: CAPTACAO_IA_ENVIAR não é 1 neste processo.');
      e.status = 409;
      throw e;
    }
    if (!sock || st.estado !== 'conectado') {
      const e = new Error('O WhatsApp não está conectado.');
      e.status = 409;
      throw e;
    }
    const dig = String(telefone || '').replace(/\D/g, '');
    if (dig.length < 12) {
      const e = new Error('Telefone inválido.');
      e.status = 400;
      throw e;
    }
    const [w] = await sock.onWhatsApp(dig).catch(() => [null]);
    if (w && w.exists === false) {
      const e = new Error('Número sem WhatsApp.');
      e.status = 422;
      throw e;
    }
    const jid = w && w.jid ? w.jid : `${dig}@s.whatsapp.net`;
    const r = await sock.sendMessage(jid, { text: String(texto || '').slice(0, 4000) });
    return { ok: true, wa_id: r && r.key && r.key.id || null };
  }

  const temSessao = fs.existsSync(path.join(pasta, 'creds.json'));
  if (temSessao) conecta().catch((e) => log(e.message));
  else setTimeout(() => conecta().catch((e) => log(e.message)), 200);
  return { status, qr: async () => status(), logout, enviar, conversas, mensagens: mensagensDe, historico, aviso };
}

function criaApp(sessao, token) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => {
    const header = req.headers['x-bridge-token'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tokenOk(header, token)) return res.status(401).json({ erro: 'Token da ponte não confere.' });
    next();
  });
  const falha = (res, e) => res.status(e.status || 500).json({ erro: e.message || 'Erro na ponte.' });
  app.get('/status', (req, res) => {
    Promise.resolve(sessao.status()).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.get('/qr', (req, res) => {
    Promise.resolve(sessao.qr()).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.post('/logout', (req, res) => {
    Promise.resolve(sessao.logout()).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  const semRecurso = (res) => res.status(501).json({ erro: 'Esta ponte não tem esse recurso.' });
  app.get('/conversas', (req, res) => {
    if (!sessao.conversas) return semRecurso(res);
    Promise.resolve().then(() => sessao.conversas({ limite: req.query.limite, busca: req.query.busca })).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.get('/conversas/mensagens', (req, res) => {
    if (!sessao.mensagens) return semRecurso(res);
    Promise.resolve().then(() => sessao.mensagens(String(req.query.jid || ''), req.query.limite)).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.post('/conversas/historico', (req, res) => {
    if (!sessao.historico) return semRecurso(res);
    Promise.resolve().then(() => sessao.historico(String((req.body && req.body.jid) || ''))).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.post('/aviso', (req, res) => {
    if (!sessao.aviso) return semRecurso(res);
    Promise.resolve().then(() => sessao.aviso(req.body && req.body.texto)).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  app.post('/send', (req, res) => {
    if (process.env.CAPTACAO_IA_ENVIAR !== '1') {
      return res.status(409).json({ erro: 'A ponte não envia: CAPTACAO_IA_ENVIAR não é 1 neste processo.' });
    }
    const b = req.body || {};
    Promise.resolve(sessao.enviar(b.telefone, b.texto)).then((s) => res.json(s)).catch((e) => falha(res, e));
  });
  return app;
}

function sobe() {
  const token = process.env.WHATSAPP_BRIDGE_TOKEN || '';
  if (token.length < 16) {
    console.error('Defina WHATSAPP_BRIDGE_TOKEN com pelo menos 16 caracteres. Nenhum segredo fica no código.');
    process.exit(1);
  }
  const porta = parseInt(process.env.PORT || '8787', 10);
  // HOST=127.0.0.1 quando o painel roda na mesma máquina (a ponte não fica exposta na rede). Padrão: todas as interfaces.
  const host = String(process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const sessao = criaSessaoBaileys();
  const app = criaApp(sessao, token);
  app.listen(porta, host, () => {
    log('no ar em', host + ':' + porta);
    if (process.env.CAPTACAO_IA_ENVIAR !== '1') log('envio real desligado (CAPTACAO_IA_ENVIAR não é 1). Receber e mostrar o QR code continuam.');
    if (!process.env.CAPTACAO_IA_WEBHOOK_URL) log('sem CAPTACAO_IA_WEBHOOK_URL: mensagens recebidas não entram no pré-atendimento.');
  });
}

module.exports = { criaApp, tokenOk, carregaEnvLocal };

if (require.main === module) sobe();
