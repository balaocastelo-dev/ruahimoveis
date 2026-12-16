// Boas-vindas do administrativo: resumo do dia, QR da ponte e nenhum envio sem CAPTACAO_IA_ENVIAR=1.
const os = require('os'), path = require('path'), fs = require('fs'), http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-bv-'));
const houseDb = path.join(tmp, 't.db');
process.env.HOUSE_DB = houseDb;
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
process.env.CAPTACAO_IA_WHATSAPP = 'simulado';
process.env.CAPTACAO_IA_ENVIAR = '';
delete process.env.WHATSAPP_BRIDGE_URL;
delete process.env.WHATSAPP_BRIDGE_TOKEN;
delete process.env.VERCEL;

const app = require('../server');
const assert = require('assert');
const { run } = require('../src/db');
const wa = require('../src/services/captacao-ia-wa');

(async () => {
  const tela = fs.readFileSync(path.join(__dirname, '../public/boas-vindas.js'), 'utf8');
  const doc = fs.readFileSync(path.join(__dirname, '../whatsapp-bridge/LEIA-ME.md'), 'utf8');
  assert.ok(tela.includes('Bem-vindo(a) à HOUSE'));
  assert.ok(tela.includes('Pular por agora'));
  assert.ok(tela.includes('Desconectar'));
  assert.ok(tela.includes('WhatsApp &gt; Aparelhos conectados &gt; Conectar aparelho'));
  assert.ok(tela.includes('WhatsApp conectado'));
  assert.ok(doc.includes('GET') && doc.includes('/status') && doc.includes('/qr') && doc.includes('POST') && doc.includes('/logout') && doc.includes('/send'));
  assert.ok(fs.existsSync(path.join(__dirname, '../whatsapp-bridge/Dockerfile')));
  assert.ok(!fs.readFileSync(path.join(__dirname, '../whatsapp-bridge/server.js'), 'utf8').includes('sk-') );

  let estado = 'qr';
  let sends = 0;
  let logouts = 0;
  const fake = http.createServer((req, res) => {
    const auth = req.headers.authorization || '';
    if (auth !== 'Bearer tok-ponte-teste-123') { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ erro: 'Token da ponte não confere.' })); }
    if (req.method === 'POST' && req.url === '/logout') { logouts++; estado = 'desconectado'; }
    if (req.method === 'POST' && req.url === '/send') { sends++; res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ wa_id: 'm1' })); }
    const body = { estado, numero: estado === 'conectado' ? '5519983751535' : null, conectado: estado === 'conectado', tem_qr: estado === 'qr', qr: estado === 'qr' ? 'data:image/png;base64,aaaa' : null };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  const porta = fake.address().port;

  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j, t, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  assert.equal((await req('GET', '/api/boas-vindas')).s, 401);

  const st = await req('POST', '/api/setup', { nome: 'Helena ADM', email: 'adm@bv.test', senha: 'Teste1234', exemplo: true });
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const adm = st.ck;
  const c1 = st.j.exemplo.corretores[0];
  const cor = (await req('POST', '/api/login', { email: c1.email, senha: c1.senha })).ck;
  const gst = await req('POST', '/api/usuarios', { nome: 'Gestor', email: 'gestor@bv.test', perfil: 'gestor', senha: 'Teste1234' }, adm);
  assert.equal(gst.s, 200, JSON.stringify(gst.j));
  const gestor = (await req('POST', '/api/login', { email: 'gestor@bv.test', senha: 'Teste1234' })).ck;

  assert.equal((await req('GET', '/api/boas-vindas', null, cor)).s, 403);
  assert.equal((await req('GET', '/api/boas-vindas', null, gestor)).s, 403);

  const sem = await req('GET', '/api/boas-vindas', null, adm);
  assert.equal(sem.s, 200, JSON.stringify(sem.j));
  assert.equal(sem.j.nome, 'Helena ADM');
  assert.equal(sem.j.whatsapp.ponte, false);
  assert.equal(sem.j.whatsapp.qr, null);
  assert.ok(String(sem.j.whatsapp.aviso).includes('WHATSAPP_BRIDGE_URL'));
  assert.ok(sem.j.dia && 'leads_novos' in sem.j.dia && 'sem_contato' in sem.j.dia && 'visitas_hoje' in sem.j.dia && 'imoveis_pendentes' in sem.j.dia);

  const lead = await req('POST', '/api/leads', { nome: 'Cliente do dia', telefone: '19933334444', origem: 'Balcão' }, adm);
  assert.equal(lead.s, 200, JSON.stringify(lead.j));
  const im = await req('POST', '/api/imoveis', { tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', valor: '400000', status: 'captacao' }, adm);
  assert.equal(im.s, 200, JSON.stringify(im.j));
  run(`UPDATE imoveis SET aprovacao='pendente' WHERE id=?`, im.j.id);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const vis = await req('POST', '/api/visitas', { lead_id: lead.j.id, imovel_id: im.j.id, data_hora: hoje + 'T15:00' }, adm);
  assert.equal(vis.s, 200, JSON.stringify(vis.j));
  const dia = (await req('GET', '/api/boas-vindas', null, adm)).j.dia;
  assert.ok(dia.leads_novos >= 1, JSON.stringify(dia));
  assert.ok(dia.sem_contato >= 1, JSON.stringify(dia));
  assert.ok(dia.visitas_hoje >= 1, JSON.stringify(dia));
  assert.ok(dia.imoveis_pendentes >= 1, JSON.stringify(dia));

  process.env.WHATSAPP_BRIDGE_URL = `http://127.0.0.1:${porta}`;
  process.env.WHATSAPP_BRIDGE_TOKEN = 'tok-ponte-teste-123';
  const com = await req('GET', '/api/boas-vindas', null, adm);
  assert.equal(com.s, 200, JSON.stringify(com.j));
  assert.equal(com.j.whatsapp.ponte, true);
  assert.equal(com.j.whatsapp.estado, 'qr');
  assert.ok(String(com.j.whatsapp.qr).startsWith('data:image/png;base64,'));
  assert.equal(com.j.whatsapp.aviso, null);
  assert.ok(String(com.j.whatsapp.orientacao).includes('WhatsApp > Aparelhos conectados > Conectar aparelho'));
  assert.ok(!com.t.includes('tok-ponte-teste-123'));

  const sim = await wa.enviarTexto('5519999990001', 'não pode sair');
  assert.equal(sim.modo, 'simulado');
  assert.equal(sends, 0, 'com HOUSE_DB e sem CAPTACAO_IA_ENVIAR nada chama a ponte');

  process.env.CAPTACAO_IA_ENVIAR = '1';
  process.env.CAPTACAO_IA_WHATSAPP = 'qr';
  const ainda = await wa.enviarTexto('5519999990001', 'ainda não');
  assert.equal(ainda.modo, 'simulado');
  assert.equal(sends, 0, 'teste com HOUSE_DB não envia mesmo com CAPTACAO_IA_ENVIAR=1');

  delete process.env.HOUSE_DB;
  const saiu = await wa.enviarTexto('5519999990001', 'agora sim');
  assert.equal(saiu.modo, 'qr');
  assert.equal(saiu.wa_id, 'm1');
  assert.equal(sends, 1);
  process.env.HOUSE_DB = houseDb;
  process.env.CAPTACAO_IA_ENVIAR = '';
  process.env.CAPTACAO_IA_WHATSAPP = 'simulado';

  const off = await req('POST', '/api/boas-vindas/desconectar', {}, adm);
  assert.equal(off.s, 200, JSON.stringify(off.j));
  assert.equal(logouts, 1);
  assert.equal(off.j.estado, 'desconectado');
  assert.equal((await req('POST', '/api/boas-vindas/desconectar', {}, cor)).s, 403);

  process.env.WHATSAPP_BRIDGE_URL = 'http://127.0.0.1:1';
  const quebrada = await req('GET', '/api/boas-vindas', null, adm);
  assert.equal(quebrada.s, 200, JSON.stringify(quebrada.j));
  assert.equal(quebrada.j.whatsapp.estado, 'erro');
  assert.ok(String(quebrada.j.whatsapp.aviso).includes('ponte'));
  assert.equal(quebrada.j.whatsapp.qr, null);

  fake.close();
  srv.close();
  console.log('boas-vindas ok');
})().catch((e) => { console.error(e); process.exit(1); });
