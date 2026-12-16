// Administrativo na fila de campanha (Alto Padrão) e correção do translate de Proença.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-roleta-adm-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
delete process.env.DATABASE_URL;
const app = require('../server');
const assert = require('assert');
const { run } = require('../src/db');

function traduz(s, de, para) {
  const A = [...de], B = [...para];
  const map = new Map();
  for (let i = 0; i < A.length; i++) map.set(A[i], i < B.length ? B[i] : '');
  return [...s].map((ch) => (map.has(ch) ? map.get(ch) : ch)).join('');
}

(async () => {
  const sqlComp = fs.readFileSync(path.join(__dirname, '..', 'sql', 'house-complemento-gr-2026-12-15.sql'), 'utf8');
  const sqlFix = fs.readFileSync(path.join(__dirname, '..', 'sql', 'house-corrige-proenca-8231.sql'), 'utf8');
  const pares = [...sqlComp.matchAll(/'([^']*áà[^']*)',\s*'([^']*)'/g)];
  assert.ok(pares.length >= 2, 'o SQL de complemento precisa das duas tabelas de translate');
  for (const [, de, para] of pares) {
    assert.equal([...de].length, [...para].length, 'translate com tamanho diferente');
    assert.equal(traduz('Proença', de, para).toUpperCase(), 'PROENCA');
    assert.equal(traduz('Moriah Proença Patriani', de, para).toUpperCase(), 'MORIAH PROENCA PATRIANI');
  }
  assert.ok(/WHERE id = 8231/.test(sqlFix) || /WHERE c\.id = 8231/.test(sqlFix));
  const sqlFila = fs.readFileSync(path.join(__dirname, '..', 'sql', 'house-roleta-adm-alto-padrao.sql'), 'utf8');
  assert.ok(sqlFila.includes('alto-padrao') && sqlFila.includes('perfil = \'adm\''));
  assert.ok(!/online\s*=\s*1/.test(sqlFila));
  assert.ok(!/UPDATE\s+house\.condominios[\s\S]*WHERE(?![\s\S]*8231)/i.test(sqlFix));
  console.log('ok · Proença normaliza para PROENCA e o SQL só mexe no id 8231');

  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const st = await req('POST', '/api/setup', { nome: 'Gabriel', email: 'adm@exemplo.test', senha: 'Teste1234', exemplo: true });
  const adm = st.ck; assert.equal(st.s, 200);
  const me = (await req('GET', '/api/me', null, adm)).j;
  const login = async (email) => (await req('POST', '/api/login', { email, senha: 'Teste1234' })).ck || (await req('POST', '/api/login', { email, senha: 'Teste1234' })).ck;
  const [c1, c2] = st.j.exemplo.corretores;
  const ck1 = (await req('POST', '/api/login', { email: c1.email, senha: c1.senha })).ck;
  const ck2 = (await req('POST', '/api/login', { email: c2.email, senha: c2.senha })).ck;
  const usuarios = (await req('GET', '/api/usuarios', null, adm)).j;
  const id1 = usuarios.find((x) => x.email === c1.email).id;
  const id2 = usuarios.find((x) => x.email === c2.email).id;
  const nay = await req('POST', '/api/usuarios', { nome: 'Nayara', email: 'nay@exemplo.test', perfil: 'adm', senha: 'Teste1234' }, adm);
  assert.equal(nay.s, 200, JSON.stringify(nay.j));
  const ckNay = (await req('POST', '/api/login', { email: 'nay@exemplo.test', senha: 'Teste1234' })).ck;
  const gestor = await req('POST', '/api/usuarios', { nome: 'Gestor Fora', email: 'ges@exemplo.test', perfil: 'gestor', senha: 'Teste1234' }, adm);
  assert.equal(gestor.s, 200);

  const est0 = (await req('GET', '/api/roleta', null, adm)).j;
  const alto = est0.campanhas.find((c) => c.slug === 'alto-padrao');
  assert.ok(alto);
  assert.ok(est0.adms.some((a) => a.id === me.id) && est0.adms.some((a) => a.id === nay.j.id));
  assert.ok(!est0.corretores.some((c) => c.id === me.id || c.id === nay.j.id));
  assert.equal((await req('POST', '/api/roleta/entrar', {}, adm)).s, 400);
  console.log('ok · adm fora de campanha não entra na fila geral');

  assert.equal((await req('PUT', `/api/roleta/campanhas/${alto.id}`, { corretores: [me.id, nay.j.id, id1, gestor.j.id] }, adm)).s, 200);
  let fila = (await req('GET', '/api/roleta', null, adm)).j.campanhas.find((c) => c.id === alto.id).corretores;
  assert.deepEqual(fila.map((x) => x.id), [me.id, nay.j.id, id1]);
  assert.equal(fila.find((x) => x.id === me.id).perfil, 'adm');
  assert.equal((await req('PUT', `/api/roleta/campanhas/${alto.id}`, { corretores: [me.id, nay.j.id, id1] }, adm)).s, 200);
  fila = (await req('GET', '/api/roleta', null, adm)).j.campanhas.find((c) => c.id === alto.id).corretores;
  assert.deepEqual(fila.map((x) => x.id), [me.id, nay.j.id, id1]);
  console.log('ok · salvar a campanha mantém os adm e ignora gestor');

  assert.equal((await req('POST', '/api/roleta/entrar', {}, adm)).s, 200);
  assert.equal((await req('POST', '/api/roleta/entrar', {}, ckNay)).s, 200);
  assert.equal((await req('POST', '/api/roleta/entrar', {}, ck1)).s, 200);
  assert.equal((await req('POST', '/api/roleta/entrar', {}, ck2)).s, 200);
  const geral = (await req('GET', '/api/roleta', null, adm)).j;
  assert.ok(!geral.corretores.some((c) => c.perfil === 'adm' || c.id === me.id));
  assert.equal(geral.eu.online, true);
  run('DELETE FROM roleta_ponteiro');

  const wAlto = await req('POST', '/api/whats/simular', { telefone: '19922220001', nome: 'Cliente Alto', texto: 'Quero um imóvel de alto padrão' }, adm);
  assert.equal(wAlto.s, 200, JSON.stringify(wAlto.j));
  let lead = (await req('GET', `/api/leads/${wAlto.j.lead_id}`, null, adm)).j;
  assert.equal(lead.corretor_id, me.id);
  assert.equal(lead.campanha_nome, 'Alto Padrão');
  const alertas = (await req('GET', '/api/leads/alertas', null, adm)).j;
  assert.ok(alertas.leads.some((x) => x.id === lead.id));
  assert.ok(!(await req('GET', '/api/leads/alertas', null, ck2)).j.leads.some((x) => x.id === lead.id));
  console.log('ok · Alto Padrão cai no adm online, com alerta, e o outro corretor não vê');

  const wGeral = await req('POST', '/api/whats/simular', { telefone: '19922220002', nome: 'Cliente Geral', texto: 'Oi, quero comprar uma casa' }, adm);
  const geralLead = (await req('GET', `/api/leads/${wGeral.j.lead_id}`, null, adm)).j;
  assert.ok([id1, id2].includes(geralLead.corretor_id));
  assert.ok(![me.id, nay.j.id].includes(geralLead.corretor_id));
  console.log('ok · fila geral continua só com corretores');

  run("UPDATE leads SET roleta_em=datetime('now','localtime','-6 minutes') WHERE id=?", lead.id);
  await req('GET', '/api/roleta', null, adm);
  lead = (await req('GET', `/api/leads/${lead.id}`, null, adm)).j;
  assert.equal(lead.corretor_id, nay.j.id);
  assert.ok(lead.interacoes.some((i) => /5 minutos/.test(i.texto)));
  console.log('ok · 5 minutos sem contato passa do adm para o próximo da campanha');

  await req('POST', '/api/roleta/sair', {}, adm);
  await req('POST', '/api/roleta/sair', {}, ckNay);
  await req('POST', '/api/roleta/sair', {}, ck1);
  const wEspera = await req('POST', '/api/whats/simular', { telefone: '19922220003', nome: 'Cliente Espera', texto: 'Alto padrão na região' }, adm);
  const espera = (await req('GET', `/api/leads/${wEspera.j.lead_id}`, null, adm)).j;
  assert.equal(espera.corretor_id, null);
  assert.ok(espera.interacoes.some((i) => /espera até alguém entrar/.test(i.texto)));
  console.log('ok · sem ninguém online na campanha, o lead espera nessa fila');

  const tela = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.ok(tela.includes('Administrativo') && tela.includes('Ficar online na campanha'));
  assert.ok(tela.includes('não cai na fila geral'));

  srv.close();
  console.log('\nTODOS OS TESTES PASSARAM');
  process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
