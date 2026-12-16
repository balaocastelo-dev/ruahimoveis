// Registro de conversas da ponte (whatsapp-bridge/conversas.js): LID x número, grupos fora, textos curtos.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criaRegistro, textoDe } = require('../whatsapp-bridge/conversas');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-conv-'));
const r = criaRegistro(path.join(dir, 'c.sqlite'));
const PN = '5519900000001@s.whatsapp.net';
const LID = '123456789012345@lid';

assert.strictEqual(r.mensagem({ key: { remoteJid: '1203630@g.us', id: 'g1' }, message: { conversation: 'grupo' }, messageTimestamp: 1 }), null, 'grupo não entra');
assert.strictEqual(r.mensagem({ key: { remoteJid: 'status@broadcast', id: 's1' }, message: { conversation: 'st' } }), null, 'status não entra');
assert.strictEqual(r.mensagem({ key: { remoteJid: PN, id: 'p0' }, message: { protocolMessage: {} } }), null, 'protocolo não entra');

const a = r.mensagem({ key: { remoteJid: LID, id: 'm1' }, message: { conversation: 'Oi, vi o anúncio' }, messageTimestamp: 1765870000, pushName: 'Cliente Teste' });
assert.strictEqual(a.telefone, null, 'LID não vira telefone');
assert.strictEqual(r.listar().conversas[0].lid, true);
r.mensagem({ key: { remoteJid: LID, id: 'm2', fromMe: true }, message: { extendedTextMessage: { text: 'Olá!' } }, messageTimestamp: 1765870060 });
r.aprendeLid(LID, PN);
let l = r.listar();
assert.strictEqual(l.total, 1, 'LID e número viram uma conversa só');
assert.strictEqual(l.conversas[0].jid, PN);
assert.strictEqual(l.conversas[0].telefone, '5519900000001');
assert.strictEqual(l.conversas[0].total, 2);
assert.strictEqual(l.conversas[0].nome, 'Cliente Teste');
assert.strictEqual(l.conversas[0].ultima_direcao, 'saida');

const b = r.mensagem({ key: { remoteJid: LID, id: 'm3' }, message: { imageMessage: { caption: 'fachada' } }, messageTimestamp: 1765870120 });
assert.strictEqual(b.jid, PN, 'LID conhecido cai no número');
assert.strictEqual(r.mensagem({ key: { remoteJid: PN, id: 'm3' }, message: { conversation: 'dup' }, messageTimestamp: 1765870120 }) !== null, true);
const m = r.mensagens(PN);
assert.strictEqual(m.mensagens.length, 3, 'mensagem repetida não duplica');
assert.deepStrictEqual(m.mensagens.map((x) => x.direcao), ['entrada', 'saida', 'entrada']);
assert.strictEqual(m.mensagens[2].texto, '[foto] fachada');
assert.strictEqual(r.maisAntiga(PN).wa_id, 'm1');

r.mensagem({ key: { remoteJid: '5519900000002@s.whatsapp.net', remoteJidAlt: '999@lid', id: 'x1' }, message: { conversation: 'outro' }, messageTimestamp: 1765870200 });
assert.strictEqual(r.pnDe('999@lid'), '5519900000002', 'remoteJidAlt ensina o LID');
assert.strictEqual(r.listar({ busca: 'anúncio' }).conversas.length, 0, 'busca olha a última mensagem');
assert.strictEqual(r.listar({ busca: 'cliente' }).conversas.length, 1, 'busca pelo nome');
assert.strictEqual(r.listar().conversas[0].telefone, '5519900000002', 'mais recente primeiro');

assert.deepStrictEqual(textoDe({ locationMessage: { degreesLatitude: -22.9, degreesLongitude: -47.0 } }), { tipo: 'localizacao', texto: '[localização]' }, 'sem coordenadas');
assert.deepStrictEqual(textoDe({ ephemeralMessage: { message: { conversation: 'temp' } } }), { tipo: 'texto', texto: 'temp' });
assert.strictEqual(textoDe({ reactionMessage: { text: '👍' } }), null);

r.fechar();
fs.rmSync(dir, { recursive: true, force: true });
console.log('whatsapp-conversas: ok');
