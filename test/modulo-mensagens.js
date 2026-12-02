// Chat interno por imobiliária. Padrão = ligado. MODULO_MENSAGENS=0 (ou config
// modulo_mensagens) esconde o menu, o sino e os atalhos de #/chat no painel e
// responde 404 em /api/chat. O WhatsApp dos leads continua. Nada é apagado.
//   node test/modulo-mensagens.js
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-mensagens-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'g'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.DATABASE_URL = '';
process.env.PLATAFORMA_DATABASE_URL = '';
process.env.MODULO_MENSAGENS = '';
process.env.MODULO_CAIXA = '';

const app = require('../server');
const { setConfig } = require('../src/db');
const tenant = require('../src/tenant');

const raiz = path.join(__dirname, '..');
const ler = (p) => fs.readFileSync(path.join(raiz, p), 'utf8');

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (metodo, url, corpo, prazo = 4000) => {
    const r = await fetch(base + url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', cookie, origin: base },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(prazo),
      redirect: 'manual',
    });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch {}
    return { s: r.status, t, j };
  };

  assert.equal(tenant.moduloMensagensLigado(), true);
  let marca = await req('GET', '/marca.js');
  assert.equal(marca.s, 200);
  assert.ok(/"mensagens":true/.test(marca.t), marca.t);
  assert.equal((await req('GET', '/api/chat/caixa')).s, 401, 'ligado, sem sessão, continua pedindo login');
  assert.equal((await req('GET', '/api/whats')).s, 401);

  const setup = await req('POST', '/api/setup', { nome: 'Gestora House', email: 'gestora@mensagens.test', senha: 'Teste1234', exemplo: false });
  assert.equal(setup.s, 200, JSON.stringify(setup.j));
  const outro = await req('POST', '/api/usuarios', { nome: 'Bruno Lima', email: 'bruno@mensagens.test', perfil: 'corretor', senha: 'Teste1234' });
  assert.equal(outro.s, 200, JSON.stringify(outro.j));
  const criada = await req('POST', '/api/chat/conversas', { tipo: 'direta', com: [outro.j.id] });
  assert.equal(criada.s, 200, JSON.stringify(criada.j));
  const id = criada.j.id;
  const envio = await req('POST', `/api/chat/conversas/${id}/mensagens`, { texto: 'Recado que precisa continuar no banco' }, 15000);
  assert.equal(envio.s, 200, JSON.stringify(envio.j));
  const lida = await req('GET', `/api/chat/conversas/${id}`);
  assert.equal(lida.s, 200);
  assert.ok(lida.j.mensagens.some((m) => m.texto === 'Recado que precisa continuar no banco'));
  const whats = await req('GET', '/api/whats');
  assert.equal(whats.s, 200);
  assert.ok(Array.isArray(whats.j.conversas), 'WhatsApp de leads responde com a caixa');
  assert.equal((await req('GET', '/api/painel')).s, 200);
  console.log('ok · padrão: chat interno no ar, WhatsApp e painel também');

  const appJs = ler('public/app.js');
  assert.ok(appJs.includes("['#/chat', 'Mensagens']"), 'o item de menu continua no código');
  assert.ok(appJs.includes("item[0] !== '#/chat' || MARCA.mensagens !== false"));
  assert.ok(appJs.includes("item[0] !== '#/caixa' || MARCA.caixa !== false"));
  assert.ok(appJs.includes("MARCA.mensagens === false ? [] : ['chat']"));
  assert.ok(appJs.includes("MARCA.mensagens === false ? '' : '<a class=\"chat-sino\" id=\"chat-sino\" href=\"#/chat\""));
  assert.ok(appJs.includes("p[0] === 'chat' && MARCA.mensagens === false"));
  assert.ok(appJs.includes("location.replace('#/painel')"));
  assert.ok(appJs.includes("String(h || '').split('?')[0].startsWith('#/chat')"));
  const lugares = ler('public/escritorio-lugares.js');
  assert.ok(lugares.includes("reuniao: { rota: '#/chat'"), 'a mesa de reunião continua no código');
  assert.ok(lugares.includes("MARCA.mensagens === false && String(rota).split('?')[0] === '#/chat'") && lugares.includes('return \'\''));
  const andar = ler('public/escritorio-andar.js');
  assert.ok(andar.includes("reuniao: '#/chat'"));
  assert.ok(andar.includes("MARCA.mensagens === false && String(rota || '').split('?')[0] === '#/chat'") && andar.includes("return '#/painel'"));
  assert.ok(ler('public/chat.js').includes("api('GET', '/api/chat/caixa')"), 'o cliente do chat não foi apagado');
  assert.ok(ler('public/painel.js').includes('Mensagens recebidas') && ler('public/painel.js').includes("['#/whats', 'Abrir WhatsApp']"), 'o painel de WhatsApp permanece');
  const entrar = await req('GET', '/entrar');
  assert.equal(entrar.s, 200);
  assert.ok(entrar.t.includes('/app.js') && entrar.t.includes('/marca.js'));
  assert.equal((await req('GET', '/app.html')).s, 200);
  const servido = await req('GET', '/app.js');
  assert.ok(servido.t.includes("item[0] !== '#/chat' || MARCA.mensagens !== false"));
  console.log('ok · o painel esconde menu, sino, carga do chat e atalho da reunião; #/chat volta ao início');

  process.env.MODULO_MENSAGENS = '0';
  assert.equal(tenant.moduloMensagensLigado(), false);
  marca = await req('GET', '/marca.js');
  assert.ok(/"mensagens":false/.test(marca.t), marca.t);
  const t0 = Date.now();
  for (const [metodo, url, corpo] of [
    ['GET', '/api/chat/caixa'],
    ['GET', '/api/chat/novidades?desde=0'],
    ['POST', '/api/chat/conversas', { tipo: 'direta', com: [outro.j.id] }],
    ['GET', `/api/chat/conversas/${id}`],
    ['POST', `/api/chat/conversas/${id}/mensagens`, { texto: 'Não pode entrar' }],
  ]) {
    const r = await req(metodo, url, corpo, 3000);
    assert.equal(r.s, 404, `${metodo} ${url} → ${r.s} ${r.t.slice(0, 120)}`);
  }
  assert.ok(Date.now() - t0 < 3000, 'as rotas do chat desligado respondem na hora, sem long polling');
  const whatsOff = await req('GET', '/api/whats');
  assert.equal(whatsOff.s, 200, 'WhatsApp de leads não olha o interruptor');
  assert.ok(Array.isArray(whatsOff.j.conversas));
  assert.equal((await req('GET', '/api/painel')).s, 200);
  cookie = '';
  assert.equal((await req('GET', '/api/chat/caixa')).s, 404, 'sem sessão também é 404, não 401');
  assert.equal((await req('GET', '/api/whats')).s, 401, 'WhatsApp sem sessão continua pedindo login');
  console.log('ok · MODULO_MENSAGENS=0: /api/chat responde 404; WhatsApp e painel seguem');

  process.env.MODULO_MENSAGENS = '';
  await req('POST', '/api/login', { email: 'gestora@mensagens.test', senha: 'Teste1234' });
  setConfig('modulo_mensagens', '0');
  assert.equal(tenant.moduloMensagensLigado(), false);
  assert.equal((await req('GET', '/api/chat/caixa')).s, 404, 'config modulo_mensagens=0 desliga');
  setConfig('modulo_mensagens', '1');
  assert.equal(tenant.moduloMensagensLigado(), true);
  assert.equal((await req('GET', `/api/chat/conversas/${id}`)).s, 200, 'config 1 liga de novo');
  process.env.MODULO_MENSAGENS = '0';
  assert.equal(tenant.moduloMensagensLigado(), false, 'env desliga mesmo com config ligada');
  assert.equal((await req('GET', '/api/chat/caixa')).s, 404);
  process.env.MODULO_MENSAGENS = '';
  setConfig('modulo_mensagens', null);
  assert.equal(tenant.moduloMensagensLigado(), true);
  const deVolta = await req('GET', `/api/chat/conversas/${id}`);
  assert.equal(deVolta.s, 200);
  assert.ok(deVolta.j.mensagens.some((m) => m.texto === 'Recado que precisa continuar no banco'), 'desligar não apaga a conversa');
  assert.equal((await req('GET', '/api/whats')).s, 200);
  marca = await req('GET', '/marca.js');
  assert.ok(/"mensagens":true/.test(marca.t));
  console.log('ok · env e config.modulo_mensagens, com a env na frente; os dados ficam');

  srv.close();
  console.log('\nMódulo Mensagens: tudo certo.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
