// Registro das conversas do WhatsApp conectado (só nesta máquina, em SQLite).
// Guarda o que chega e sai a partir do pareamento e o histórico que o WhatsApp entregar.
// Grupos e status não entram. Localização não guarda coordenadas.
const fs = require('fs');
const path = require('path');

const soDig = (s) => String(s || '').replace(/\D/g, '');
const ehPn = (jid) => /@s\.whatsapp\.net$/.test(String(jid || ''));
const ehLid = (jid) => /@lid$/.test(String(jid || ''));
const limpaJid = (jid) => { const s = String(jid || ''); const [u, d] = s.split('@'); return d ? u.split(':')[0] + '@' + d : s; };
const individual = (jid) => ehPn(jid) || ehLid(jid);

function desembrulha(m) {
  let msg = m || {};
  for (let i = 0; i < 5; i++) {
    const w = msg.ephemeralMessage || msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.viewOnceMessageV2Extension || msg.documentWithCaptionMessage || msg.editedMessage;
    if (!w || !w.message) break;
    msg = w.message;
  }
  return msg;
}

// Texto curto e tipo da mensagem. Nada de coordenadas, arquivos ou números de cartão de contato.
function textoDe(message) {
  const msg = desembrulha(message);
  if (!msg || typeof msg !== 'object') return null;
  if (msg.protocolMessage || msg.reactionMessage || msg.senderKeyDistributionMessage && Object.keys(msg).length === 1) return null;
  const leg = (x) => (x && x.caption ? ' ' + x.caption : '');
  if (msg.conversation) return { tipo: 'texto', texto: msg.conversation };
  if (msg.extendedTextMessage && msg.extendedTextMessage.text) return { tipo: 'texto', texto: msg.extendedTextMessage.text };
  if (msg.imageMessage) return { tipo: 'foto', texto: '[foto]' + leg(msg.imageMessage) };
  if (msg.videoMessage) return { tipo: 'video', texto: '[vídeo]' + leg(msg.videoMessage) };
  if (msg.audioMessage) return { tipo: 'audio', texto: '[áudio]' };
  if (msg.documentMessage) return { tipo: 'documento', texto: '[documento] ' + (msg.documentMessage.fileName || '') };
  if (msg.stickerMessage) return { tipo: 'figurinha', texto: '[figurinha]' };
  if (msg.locationMessage || msg.liveLocationMessage) return { tipo: 'localizacao', texto: '[localização]' };
  if (msg.contactMessage || msg.contactsArrayMessage) return { tipo: 'contato', texto: '[contato]' };
  if (msg.buttonsResponseMessage) return { tipo: 'texto', texto: msg.buttonsResponseMessage.selectedDisplayText || '[resposta]' };
  if (msg.listResponseMessage) return { tipo: 'texto', texto: msg.listResponseMessage.title || '[resposta]' };
  if (msg.templateButtonReplyMessage) return { tipo: 'texto', texto: msg.templateButtonReplyMessage.selectedDisplayText || '[resposta]' };
  if (msg.pollCreationMessage || msg.pollCreationMessageV3) return { tipo: 'enquete', texto: '[enquete]' };
  return null;
}

const ms = (t) => { const n = Number(t && t.low !== undefined ? t.low : t); return n > 1e12 ? n : n * 1000; };

function abre(arquivo) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec(`CREATE TABLE IF NOT EXISTS conversas (jid TEXT PRIMARY KEY, telefone TEXT, nome TEXT, ultima_em INTEGER, ultima_texto TEXT, ultima_direcao TEXT, total INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS mensagens (jid TEXT NOT NULL, wa_id TEXT NOT NULL, direcao TEXT NOT NULL, texto TEXT, tipo TEXT, em INTEGER, nome TEXT, origem TEXT, from_me INTEGER, PRIMARY KEY (jid, wa_id));
    CREATE INDEX IF NOT EXISTS mensagens_jid_em ON mensagens(jid, em);
    CREATE TABLE IF NOT EXISTS lids (lid TEXT PRIMARY KEY, pn TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contatos (jid TEXT PRIMARY KEY, nome TEXT);`);
  return db;
}

function criaRegistro(arquivo) {
  const db = abre(arquivo);
  const q = {
    lidPn: db.prepare('SELECT pn FROM lids WHERE lid=?'),
    salvaLid: db.prepare('INSERT INTO lids(lid,pn) VALUES(?,?) ON CONFLICT(lid) DO UPDATE SET pn=excluded.pn'),
    nome: db.prepare('SELECT nome FROM contatos WHERE jid=?'),
    salvaNome: db.prepare('INSERT INTO contatos(jid,nome) VALUES(?,?) ON CONFLICT(jid) DO UPDATE SET nome=excluded.nome'),
    insere: db.prepare('INSERT OR IGNORE INTO mensagens(jid,wa_id,direcao,texto,tipo,em,nome,origem,from_me) VALUES(?,?,?,?,?,?,?,?,?)'),
    conversa: db.prepare('SELECT * FROM conversas WHERE jid=?'),
    resumo: db.prepare('SELECT COUNT(*) total, MAX(em) ultima FROM mensagens WHERE jid=?'),
    ultima: db.prepare('SELECT direcao, texto, em FROM mensagens WHERE jid=? ORDER BY em DESC, rowid DESC LIMIT 1'),
    grava: db.prepare(`INSERT INTO conversas(jid,telefone,nome,ultima_em,ultima_texto,ultima_direcao,total) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(jid) DO UPDATE SET telefone=COALESCE(excluded.telefone,conversas.telefone), nome=COALESCE(excluded.nome,conversas.nome), ultima_em=excluded.ultima_em, ultima_texto=excluded.ultima_texto, ultima_direcao=excluded.ultima_direcao, total=excluded.total`),
  };

  // Um contato pode aparecer como número (@s.whatsapp.net) ou como LID (@lid). A conversa fica no número quando ele é conhecido.
  function canonico(jid, alt) {
    const j = limpaJid(jid);
    const a = limpaJid(alt);
    if (ehPn(j)) { if (ehLid(a)) aprendeLid(a, j); return j; }
    if (ehLid(j)) {
      if (ehPn(a)) { aprendeLid(j, a); return a; }
      const r = q.lidPn.get(j);
      return r ? r.pn : j;
    }
    return j;
  }
  function recalcula(jid) {
    const r = q.resumo.get(jid);
    if (!r || !r.total) return;
    const u = q.ultima.get(jid) || {};
    const n = q.nome.get(jid);
    q.grava.run(jid, ehPn(jid) ? soDig(jid.split('@')[0]) : null, n ? n.nome : null, u.em || null, u.texto ? String(u.texto).slice(0, 300) : null, u.direcao || null, r.total);
  }
  function aprendeLid(lid, pn) {
    lid = limpaJid(lid); pn = limpaJid(pn);
    if (!ehLid(lid) || !ehPn(pn)) return;
    const antes = q.lidPn.get(lid);
    if (antes && antes.pn === pn) return;
    q.salvaLid.run(lid, pn);
    // junta o que estava guardado no LID na conversa do número
    const tinha = db.prepare('SELECT COUNT(*) n FROM mensagens WHERE jid=?').get(lid).n;
    if (tinha) {
      db.prepare('UPDATE OR IGNORE mensagens SET jid=? WHERE jid=?').run(pn, lid);
      db.prepare('DELETE FROM mensagens WHERE jid=?').run(lid);
      const nl = q.nome.get(lid);
      if (nl && nl.nome && !q.nome.get(pn)) q.salvaNome.run(pn, nl.nome);
      db.prepare('DELETE FROM conversas WHERE jid=?').run(lid);
      recalcula(pn);
    }
  }
  function nomeContato(jid, nome) {
    const n = String(nome || '').trim();
    if (!jid || !n || !individual(limpaJid(jid))) return;
    const j = canonico(jid);
    q.salvaNome.run(j, n.slice(0, 120));
    if (q.conversa.get(j)) db.prepare('UPDATE conversas SET nome=? WHERE jid=?').run(n.slice(0, 120), j);
  }
  function contatos(lista) {
    for (const c of lista || []) {
      try {
        if (c.lid && c.phoneNumber) aprendeLid(c.lid, c.phoneNumber);
        else if (c.id && c.lid) aprendeLid(c.lid, c.id);
        else if (c.id && c.phoneNumber) aprendeLid(c.id, c.phoneNumber);
        const nome = c.name || c.notify || c.verifiedName;
        if (c.id && nome) nomeContato(c.id, nome);
      } catch { /* contato malformado */ }
    }
  }
  // Grava uma mensagem. Devolve { jid, telefone, texto } quando gravou.
  function mensagem(m, origem) {
    if (!m || !m.key || !m.message) return null;
    const bruto = m.key.remoteJid || '';
    if (!individual(limpaJid(bruto))) return null;
    const t = textoDe(m.message);
    if (!t) return null;
    const jid = canonico(bruto, m.key.remoteJidAlt);
    const fromMe = !!m.key.fromMe;
    const em = m.messageTimestamp ? ms(m.messageTimestamp) : Date.now();
    if (!fromMe && m.pushName) nomeContato(jid, m.pushName);
    const r = q.insere.run(jid, String(m.key.id || em), fromMe ? 'saida' : 'entrada', String(t.texto).slice(0, 4000), t.tipo, em, fromMe ? null : (m.pushName || null), origem || 'ao_vivo', fromMe ? 1 : 0);
    if (r.changes) recalcula(jid);
    return { jid, telefone: ehPn(jid) ? soDig(jid.split('@')[0]) : null, texto: t.texto, tipo: t.tipo };
  }
  function listar({ limite = 300, busca = '' } = {}) {
    const b = String(busca || '').trim().toLowerCase();
    const lim = Math.max(1, Math.min(1000, parseInt(limite, 10) || 300));
    const linhas = b
      ? db.prepare('SELECT * FROM conversas WHERE lower(coalesce(nome,\'\')) LIKE ? OR coalesce(telefone,\'\') LIKE ? OR lower(coalesce(ultima_texto,\'\')) LIKE ? ORDER BY ultima_em DESC LIMIT ?').all('%' + b + '%', soDig(b) ? '%' + soDig(b) + '%' : '\u0000', '%' + b + '%', lim)
      : db.prepare('SELECT * FROM conversas ORDER BY ultima_em DESC LIMIT ?').all(lim);
    const total = db.prepare('SELECT COUNT(*) n FROM conversas').get().n;
    return { total, conversas: linhas.map((c) => ({ ...c, lid: ehLid(c.jid) })) };
  }
  function mensagens(jid, limite = 300) {
    const j = canonico(jid);
    const lim = Math.max(1, Math.min(2000, parseInt(limite, 10) || 300));
    const c = q.conversa.get(j);
    const ms2 = db.prepare('SELECT * FROM (SELECT wa_id, direcao, texto, tipo, em, nome, origem FROM mensagens WHERE jid=? ORDER BY em DESC LIMIT ?) ORDER BY em ASC').all(j, lim);
    return { conversa: c || null, mensagens: ms2 };
  }
  function maisAntiga(jid) {
    const j = canonico(jid);
    return db.prepare('SELECT wa_id, from_me, em FROM mensagens WHERE jid=? ORDER BY em ASC LIMIT 1').get(j) || null;
  }
  function pnDe(jid) { const j = canonico(jid); return ehPn(j) ? soDig(j.split('@')[0]) : null; }
  return { mensagem, contatos, nomeContato, aprendeLid, listar, mensagens, maisAntiga, canonico, pnDe, fechar: () => db.close() };
}

module.exports = { criaRegistro, textoDe, limpaJid, ehPn, ehLid };
