// Área do cliente com arquivos em disco (CLIENTE_STORAGE=local), modo do servidor próprio.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'cliente-local-'));
process.env.CLIENTE_STORAGE = 'local';
process.env.CLIENTE_STORAGE_DIR = pasta;
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(40);
delete process.env.VERCEL;

const storage = require('../src/area-cliente/storage');

(async () => {
  assert.strictEqual(storage.modo(), 'local');
  assert.strictEqual(storage.configurado(), true);
  const conteudo = Buffer.from('%PDF-1.4 teste local');
  await storage.enviar('c7/doc-teste.pdf', conteudo, 'application/pdf');
  assert.ok(fs.existsSync(path.join(pasta, 'c7', 'doc-teste.pdf')));
  // não sobrescreve
  await assert.rejects(() => storage.enviar('c7/doc-teste.pdf', conteudo, 'application/pdf'));
  // caminho inválido
  await assert.rejects(() => storage.enviar('../fora.pdf', conteudo, 'application/pdf'));
  const link = await storage.assinar('c7/doc-teste.pdf', 'http://exemplo.local');
  const t = new URL(link.url).searchParams.get('t');
  const arq = storage.lerMemoria(t);
  assert.ok(arq && arq.buffer.equals(conteudo));
  assert.strictEqual(arq.mime, 'application/pdf');
  assert.strictEqual(storage.lerMemoria(t + 'x'), null);
  await assert.rejects(() => storage.assinar('c7/nao-existe.pdf', 'http://exemplo.local'));
  // na Vercel o modo local é ignorado
  process.env.VERCEL = '1';
  assert.notStrictEqual(storage.modo(), 'local');
  delete process.env.VERCEL;
  fs.rmSync(pasta, { recursive: true, force: true });
  console.log('area-cliente-local ok');
})().catch((e) => { console.error(e); process.exit(1); });
