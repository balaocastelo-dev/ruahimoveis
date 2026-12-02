// Fila do robô de fotos da casa (/marca-api): endereço aceito, carimbo central desligado nas fotos tratadas.
//   node test/fotos-marca.js
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-fotos-marca-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.BLOG_DIARIO = 'false';
delete process.env.DATABASE_URL;

const { urlTratadaOk } = require('../src/routes/fotos-marca');
const B = 'https://house-fotos.tailb0ecdc.ts.net';
assert.ok(urlTratadaOk(`${B}/AP000123/a9001.jpg?origem=house`, 'AP000123', 9001), 'endereço padrão');
assert.ok(!urlTratadaOk(`${B}/AP000123/a9001.jpg`, 'AP000123', 9001), 'sem ?origem=house levaria carimbo central');
assert.ok(!urlTratadaOk(`${B}/AP000124/a9001.jpg?origem=house`, 'AP000123', 9001), 'código de outro imóvel');
assert.ok(!urlTratadaOk(`${B}/AP000123/a9002.jpg?origem=house`, 'AP000123', 9001), 'id de outra foto');
assert.ok(!urlTratadaOk(`https://evil.example/AP000123/a9001.jpg?origem=house`, 'AP000123', 9001), 'outro servidor');
assert.ok(!urlTratadaOk(`${B}.evil.example/AP000123/a9001.jpg?origem=house`, 'AP000123', 9001), 'host parecido');

(async () => {
  // foto tratada (?origem=house) nunca recebe o carimbo central do sistema
  const { daCasa } = require('../src/services/carimbo');
  let buscou = false;
  const r = await daCasa(`${B}/AP000123/a9001.jpg?origem=house`, async () => { buscou = true; return null; });
  assert.strictEqual(r, null); assert.ok(!buscou);

  // sem banco online a rota responde 503 e não expõe nada
  const express = require('express');
  const app = express(); app.use('/marca-api', require('../src/routes/fotos-marca'));
  const srv = app.listen(0); const porta = srv.address().port;
  const res = await fetch(`http://127.0.0.1:${porta}/marca-api/fila`, { method: 'POST', headers: { 'X-Marca-Chave': 'qualquer' } });
  assert.strictEqual(res.status, 503);
  srv.close();
  console.log('fotos-marca ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
