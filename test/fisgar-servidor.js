// Teste do Fisgar pelo servidor: sincronização (sem crédito, com limite diário), cron protegido,
// busca de proprietário na hora (com crédito, limite diário e registro no audit). O Fisgar é simulado.
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-fisgar-srv-'));
process.env.HOUSE_DB = path.join(tmp, 't.db'); process.env.SECRET_KEY = 'z'.repeat(48); process.env.IA_MODO = 'desligado';
process.env.MERCADO_CACHE_S = '0';
process.env.FISGAR_EMAIL = 'teste@exemplo.com'; process.env.FISGAR_SENHA = 'senha-de-teste'; process.env.CRON_SECRET = 'segredo-do-cron-de-teste';

// ---------- Fisgar simulado ----------
const chamadas = [];
let loginFalha = false;
const anuncioFake = (i) => ({ id: 500000 + i, city: 'Campinas', street: `Rua Teste ${i}`, district: 'Cambuí', zipcode: '13025150', number: 10 + i, buy_price: 500000 + i * 1000, rental_price: 0, private: i % 2, property_type: 'Apartamento Padrão', postedAt: '2026-12-02T12:00:00.000Z' });
const TOTAL = 250;
const fetchReal = global.fetch;
global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (!/router\.fisgar\.com\.br/.test(u)) return fetchReal(url, op);
  const corpo = op.body ? JSON.parse(op.body) : null;
  const caminho = u.replace(/^.*api123\/v1\//, '');
  chamadas.push({ caminho, corpo, auth: op.headers && op.headers.Authorization });
  const resp = (status, j) => new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
  if (caminho === 'oapi/users/authenticate') {
    if (loginFalha || corpo.password !== 'senha-de-teste') return resp(401, { message: 'E-mail ou senha inválidos' });
    return resp(200, { token: 'tok-1', on_carlao: 1 });
  }
  if (op.headers.Authorization !== 'tok-1') return resp(401, { message: 'sem login' });
  if (caminho === 'api/sessions/me') return resp(200, { data: { user_owner_access: 7, user_max_owner_access: 100, plan_name: 'Plano Teste' } });
  if (caminho === 'api/region/sp/properties/getAll') {
    assert.deepEqual(corpo.filtered, [{ id: 'cities', value: ['Campinas'] }]);
    const ini = corpo.page * corpo.pageSize;
    return resp(200, { data: Array.from({ length: Math.max(0, Math.min(corpo.pageSize, TOTAL - ini)) }, (_, k) => anuncioFake(ini + k)) });
  }
  if (caminho === 'api/region/sp/owners/GetPeople') return resp(200, { data: { people: [
    { document: '12345678909', name: 'FULANO DE TAL', type: 'PESSOA_FISICA', addresses: [{ street: 'Rua Teste 1', number: 11, zipcode: 13025150, iptuMatch: true, extra: '' }] },
  ] } });
  if (caminho === 'api/user/CanUseFeature') return resp(200, { data: false, message: 'Essa consulta será cobrada' });
  if (caminho === 'api/region/sp/owners/GetPersonInfo') return resp(200, { data: { people: [{ document: '12345678909', name: 'FULANO DE TAL', type: 'PESSOA_FISICA',
    addresses: [{ number: 11, zipcode: 13025150, iptuMatch: true }], phones: [{ phone: '19999998888', type: 'MOBILE', whatsApp: true }], emails: [] }] } });
  return resp(404, { message: 'rota simulada não existe' });
};

const app = require('../server');
const { one, all, run, setConfig } = require('../src/db');

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const jar = {};
  const req = async (quem, m, url, body, h = {}) => {
    const r = await fetchReal(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: jar[quem] || '', ...h }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar[quem] = sc.split(';')[0];
    let j; try { j = await r.json(); } catch { j = null; }
    return { s: r.status, j };
  };
  const ok = (r, msg) => { if (r.s >= 400) { console.error('FALHOU', msg, r.s, r.j); process.exit(1); } console.log('ok ·', msg); return r.j; };
  const st = ok(await req('adm', 'POST', '/api/setup', { nome: 'Gestor', email: 'g@r.com', senha: 'Teste1234', exemplo: true }), 'setup');
  const cr = st.exemplo.corretores[0];
  ok(await req('cor', 'POST', '/api/login', { email: cr.email, senha: cr.senha }), 'login corretor');

  // cron sem o segredo: recusado
  assert.equal((await req('x', 'GET', '/cron/fisgar-sync')).s, 401);
  assert.equal((await req('x', 'GET', '/cron/fisgar-sync', null, { Authorization: 'Bearer errado' })).s, 401);
  console.log('ok · cron sem CRON_SECRET recusado');

  // limite: 120 por dia, 50 por página
  setConfig('fisguei_sync_max_dia', '120'); setConfig('fisguei_sync_por_pagina', '50');
  let r = ok(await req('x', 'GET', '/cron/fisgar-sync', null, { Authorization: 'Bearer segredo-do-cron-de-teste' }), 'cron sincroniza');
  assert.equal(r.ok, true); assert.equal(r.recebidos, 100); assert.equal(r.novos, 100); assert.equal(r.uso_dia, 100); // 2 páginas de 50; a 3ª passaria de 120
  assert.equal(one('SELECT count(*) AS n FROM fisguei_anuncios').n, 100);
  assert.equal(r.saldo_proprietarios, 93);
  assert.ok(!chamadas.some((c) => /owners|CanUseFeature/.test(c.caminho)), 'sincronização nunca consulta proprietário');
  console.log('   100 anúncios dentro do limite de 120, nenhuma consulta de crédito, saldo lido (93)');
  r = ok(await req('x', 'GET', '/cron/fisgar-sync', null, { Authorization: 'Bearer segredo-do-cron-de-teste' }), 'cron de novo no mesmo dia');
  assert.equal(r.recebidos, 20); assert.equal(r.novos, 0); assert.equal(r.uso_dia, 120); // completa os 120 e para (já conhecidos)
  r = ok(await req('x', 'GET', '/cron/fisgar-sync', null, { Authorization: 'Bearer segredo-do-cron-de-teste' }), 'cron pela 3ª vez');
  assert.equal(r.recebidos, 0); assert.match(r.erro || '', /limite/i);
  console.log('   nunca passa do limite do dia');
  setConfig('fisguei_sync_max_dia', '900');
  r = ok(await req('x', 'GET', '/cron/fisgar-sync', null, { Authorization: 'Bearer segredo-do-cron-de-teste' }), 'cron depois de subir o teto para 900');
  assert.ok(r.ok); assert.ok(r.recebidos > 0); assert.ok(r.uso_dia > 120);
  console.log('   com teto 900 a rodada seguinte continua (usou ' + r.uso_dia + ')');
  assert.ok(!JSON.stringify(one("SELECT valor FROM config WHERE chave='fisguei_sync_log'")).includes('senha-de-teste'), 'senha não vai para o log');
  assert.ok(!JSON.stringify(all('SELECT valor FROM config')).includes('tok-1'), 'token não vai para o banco');
  console.log('   login e token fora do banco');

  // situação na tela
  const pd = ok(await req('cor', 'GET', '/api/fisguei/pedidos'), 'resumo com servidor');
  assert.equal(pd.servidor, true); assert.ok(pd.sync.historico.some((h) => h.novos === 100)); assert.ok(pd.sync.historico.some((h) => /limite/i.test(h.erro || ''))); assert.deepEqual(pd.sync.horarios, ['03:30', '11:30', '19:30']); assert.equal(pd.sync.limites.max_dia, 900); assert.equal(pd.limites.creditos_dia, 50);
  console.log('   tela mostra a última sincronização e o limite de 50 créditos');
  assert.equal((await req('cor', 'POST', '/api/fisguei/sync')).s, 403); console.log('ok · corretor não dispara sincronização');

  // busca de proprietário na hora (gasta crédito)
  const an = one("SELECT id FROM fisguei_anuncios WHERE fisgar_id='500001'");
  r = ok(await req('cor', 'POST', `/api/fisguei/${an.id}/buscar`), 'localizar proprietário pelo servidor');
  assert.equal(r.servidor.executados, 1); assert.equal(r.servidor.creditos, 2);
  const pes = all('SELECT * FROM fisguei_pessoas WHERE anuncio_id=?', an.id);
  assert.equal(pes.length, 1); assert.equal(pes[0].consultado, 1);
  assert.equal(one("SELECT count(*) AS n FROM fisguei_contatos c JOIN fisguei_pessoas p ON p.id=c.pessoa_id WHERE p.anuncio_id=?", an.id).n, 1);
  const au = one("SELECT * FROM auditoria WHERE acao='fisguei.credito' ORDER BY id DESC LIMIT 1");
  assert.ok(au && au.usuario_id && /2 crédito/.test(au.detalhe));
  console.log('   dono e telefone gravados; crédito registrado no audit com quem pediu');

  // limite diário de créditos
  setConfig('fisguei_creditos_dia', '2');
  const an2 = one("SELECT id FROM fisguei_anuncios WHERE fisgar_id='500003'");
  r = ok(await req('cor', 'POST', `/api/fisguei/${an2.id}/buscar`), 'pedido além do limite');
  assert.equal(r.servidor.executados, 0); assert.match(r.servidor.motivo || '', /limite/);
  console.log('   limite de créditos do dia segura o pedido na fila');

  // falha de login: pedido volta para a fila, sincronização registra o erro
  setConfig('fisguei_creditos_dia', '50'); require('../src/fisguei/servidor')._sessao().token = null;
  loginFalha = true;
  const S = require('../src/fisguei/servidor');
  S._sessao().token = null; S._sessao().em = 0;
  setConfig('fisguei_sync_uso', null);
  r = await S.sincroniza({ origem: 'teste' });
  assert.equal(r.ok, false); assert.ok(r.login); assert.match(r.erro, /recusou o login/);
  const f = await S.processaFila();
  assert.equal(f.executados, 1); assert.equal(one('SELECT status FROM fisguei_pedidos WHERE anuncio_id=?', an2.id).status, 'fila');
  console.log('ok · login recusado: erro registrado e o pedido volta para a fila');

  srv.close();
  console.log('\nFisgar pelo servidor: tudo certo.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
