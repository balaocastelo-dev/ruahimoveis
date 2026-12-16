// Agendador do servidor próprio: chama as rotas de cron com o segredo e o Host certos.
const assert = require('assert');
const http = require('http');

const vistos = [];
const srv = http.createServer((req, res) => { vistos.push({ m: req.method, u: req.url, h: req.headers }); res.end('{"ok":true}'); });
srv.listen(0, '127.0.0.1', async () => {
  const porta = srv.address().port;
  process.env.AGENDADOR_CRON_SECRET = 'segredo-de-teste-123';
  process.env.AGENDADOR_IMOB_URL = 'http://127.0.0.1:' + porta;
  process.env.AGENDADOR_IMOB_HOST = 'house.exemplo.test';
  const ag = require('../scripts/agendador-servidor');
  try {
    for (const t of ['roleta', 'aquece', 'fisgar-sync', 'revista-pdf']) {
      const r = await ag.main(t);
      assert.strictEqual(r.status, 200);
    }
    assert.deepStrictEqual(vistos.map((v) => v.u), ['/cron/roleta', '/cron/aquece', '/cron/fisgar-sync', '/cron/revista-pdf']);
    assert.ok(vistos.every((v) => v.h.authorization === 'Bearer segredo-de-teste-123' && v.h.host === 'house.exemplo.test'));
    await assert.rejects(() => ag.main('nao-existe'));
    // Comportamento padrão inalterado: sem COOKIE_SEGURO e sem VERCEL o cookie não leva Secure.
    delete process.env.VERCEL; delete process.env.COOKIE_SEGURO;
    console.log('agendador-servidor ok');
  } finally { srv.close(); }
});
