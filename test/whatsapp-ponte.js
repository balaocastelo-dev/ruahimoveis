// A ponte exige token e não envia sem CAPTACAO_IA_ENVIAR=1. Não abre o Baileys.
const assert = require('assert');
const path = require('path');
process.env.CAPTACAO_IA_ENVIAR = '';
delete process.env.WHATSAPP_BRIDGE_TOKEN;

const { criaApp } = require('../whatsapp-bridge/server');

(async () => {
  assert.ok(!Object.keys(require.cache).some((k) => k.includes(`${path.sep}baileys`) || k.includes('/baileys/')));
  const sessao = {
    status() { return { estado: 'conectado', numero: '5519983751535', conectado: true, tem_qr: false, qr: null }; },
    qr() { return this.status(); },
    logout() { this.saiu = true; return { ok: true, estado: 'desconectado' }; },
    enviar(telefone, texto) { this.ultimo = { telefone, texto }; return { ok: true, wa_id: 'abc' }; },
  };
  const token = 'tok-ponte-teste-123';
  const app = criaApp(sessao, token);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const chama = async (url, opts = {}) => {
    const r = await fetch(base + url, { method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j };
  };
  assert.equal((await chama('/status')).s, 401);
  assert.equal((await chama('/status', { headers: { Authorization: 'Bearer curto' } })).s, 401);
  assert.equal((await chama('/qr', { headers: { 'x-bridge-token': token } })).s, 200);
  const st = await chama('/status', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(st.s, 200);
  assert.equal(st.j.estado, 'conectado');
  assert.equal(st.j.numero, '5519983751535');

  const bloqueado = await chama('/send', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ telefone: '5519999990001', texto: 'oi' }) });
  assert.equal(bloqueado.s, 409);
  assert.ok(String(bloqueado.j.erro).includes('CAPTACAO_IA_ENVIAR'));
  assert.equal(sessao.ultimo, undefined);

  process.env.CAPTACAO_IA_ENVIAR = '1';
  const ok = await chama('/send', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ telefone: '5519999990001', texto: 'oi' }) });
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(ok.j.wa_id, 'abc');
  assert.equal(sessao.ultimo.texto, 'oi');
  process.env.CAPTACAO_IA_ENVIAR = '';

  const out = await chama('/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
  assert.equal(out.s, 200);
  assert.equal(sessao.saiu, true);
  srv.close();
  console.log('whatsapp-ponte ok');
})().catch((e) => { console.error(e); process.exit(1); });
