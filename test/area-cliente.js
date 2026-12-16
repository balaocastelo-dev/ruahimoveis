// Área do cliente: login separado, convite, imóvel pendente, documentos, boleto e chamado.
// O portal público não recebe rua, telefone nem chaves. Sem as tabelas, a vitrine continua no ar.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-area-cliente-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.DATABASE_URL = '';
process.env.PUBLIC_URL = '';
process.env.PORTAL_URL = '';
process.env.BLOG_URL = '';
process.env.TEMA = 'house';
process.env.CLIENTE_NOME = 'HOUSE';
process.env.CLIENTE_STORAGE = 'memoria';
process.env.IA_MODO = 'desligado';
process.env.ESCRITORIO = '0';
process.env.FISGUEI_ROBO = '0';

const app = require('../server');
const assert = require('assert');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'house-area-cliente.sql'), 'utf8');
  for (const tabela of ['house.clientes', 'house.cliente_imoveis', 'house.cliente_contratos', 'house.cliente_documentos', 'house.cliente_cobrancas', 'house.cliente_chamados', 'house.cliente_sessoes']) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tabela}`), tabela);
  }
  assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE, DELETE'));
  assert.ok(sql.includes('GRANT USAGE, SELECT ON SEQUENCE'));
  assert.ok(sql.includes('TO house_app'));
  assert.ok(!/ENABLE ROW LEVEL SECURITY|CREATE POLICY|ALTER POLICY/i.test(sql), 'o SQL não mexe em RLS');
  console.log('ok · sql aditivo, grants do house_app, sem RLS');

  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck, extra) => {
    const r = await fetch(base + url, {
      method: m,
      headers: { ...(extra && extra.headers ? extra.headers : { 'Content-Type': 'application/json' }), cookie: ck || '' },
      body: extra && extra.raw ? extra.raw : body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { j = t; }
    const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || ''];
    const cliente = (cookies.find((c) => c.startsWith('hh_cliente=')) || '').split(';')[0];
    const equipe = (cookies.find((c) => c.startsWith('hh_sessao=')) || '').split(';')[0];
    return { s: r.status, j, t, ck: cliente || equipe, cliente, equipe };
  };

  const st = await req('POST', '/api/setup', { nome: 'Adm', email: 'adm@exemplo.test', senha: 'Teste1234', exemplo: true });
  assert.equal(st.s, 200);
  const adm = st.equipe || st.ck;
  assert.ok(adm.startsWith('hh_sessao='), 'login da equipe usa hh_sessao');
  const corretor = (await req('POST', '/api/login', { email: st.j.exemplo.corretores[0].email, senha: st.j.exemplo.corretores[0].senha })).equipe;
  assert.equal((await req('GET', '/api/clientes', null, corretor)).s, 403, 'corretor não abre clientes');
  console.log('ok · sessão da equipe separada e corretor sem a tela');

  const vitrine = await req('GET', '/imoveis');
  assert.equal(vitrine.s, 200);
  assert.ok(vitrine.t.includes('Área do cliente') && vitrine.t.includes('href="/area-do-cliente"'), 'menu do portal');
  console.log('ok · menu Área do cliente no portal HOUSE');

  const convite = await req('POST', '/api/clientes', { nome: 'Ana Proprietária', email: 'ana@exemplo.test', telefone: '11977776666', papel: 'proprietario' }, adm);
  assert.equal(convite.s, 200, JSON.stringify(convite.j));
  const token = new URL(convite.j.link).searchParams.get('token');
  assert.ok(token && !convite.j.link.includes('11977776666'), 'o link não leva o telefone');
  assert.equal((await req('POST', '/api/publico/cliente/definir-senha', { token, senha: 'curta' })).s, 400);
  const senha = await req('POST', '/api/publico/cliente/definir-senha', { token, senha: 'Casa1234' });
  assert.equal(senha.s, 200, JSON.stringify(senha.j));
  assert.ok(senha.cliente.startsWith('hh_cliente='));
  assert.ok(!senha.equipe, 'definir senha não abre sessão de corretor');
  assert.equal((await req('POST', '/api/publico/cliente/definir-senha', { token, senha: 'Casa1234' })).s, 400, 'link de uso único');
  const dono = senha.cliente;
  assert.equal((await req('GET', '/api/me', null, dono)).s, 401, 'cliente não entra no painel da equipe');
  assert.equal((await req('GET', '/api/publico/cliente/painel', null, adm)).s, 401, 'equipe não usa a sessão do cliente');
  console.log('ok · convite, senha forte e sessões isoladas');

  const ruim = await req('POST', '/api/publico/cliente/imoveis', {
    tipo: 'Casa', bairro: 'Cambuí', logradouro: 'Rua Secreta', descricao: 'Ligar 11 97777-6666',
  }, dono);
  assert.equal(ruim.s, 400);
  const novo = await req('POST', '/api/publico/cliente/imoveis', {
    tipo: 'Casa', bairro: 'Cambuí', cidade: 'Campinas', logradouro: 'Rua Secreta', numero: '123', valor: '900000', descricao: 'Casa com quintal.',
  }, dono);
  assert.equal(novo.s, 200, JSON.stringify(novo.j));
  assert.equal(novo.j.status, 'captacao');
  assert.equal(novo.j.status_rotulo, 'Em captação');
  assert.equal(novo.j.aguardando_aprovacao, true);
  assert.equal(novo.j.logradouro, 'Rua Secreta');
  const ficha = await req('GET', '/api/imoveis/' + novo.j.id, null, adm);
  assert.equal(ficha.j.aprovacao, 'pendente');
  assert.equal(ficha.j.chaves_local || null, null);
  const dados = require('../src/portal/dados');
  assert.ok(!dados.imovelAVenda(novo.j.codigo), 'pendente não entra no portal');
  const pub = await req('GET', '/imoveis');
  const area = await req('GET', '/area-do-cliente');
  const pagImovel = await req('GET', '/imoveis/' + encodeURIComponent(novo.j.codigo));
  for (const html of [pub.t, area.t, String(pagImovel.t)]) {
    assert.ok(!html.includes('Rua Secreta'), 'rua fora do HTML público');
    assert.ok(!html.includes('11977776666'), 'telefone do proprietário fora do HTML público');
    assert.ok(!/chaves_local|Quadro 12/i.test(html));
  }
  assert.ok(/noindex/.test(area.t) && area.t.includes('Área do cliente'));
  assert.ok(!/"streetAddress"/.test(area.t));
  console.log('ok · imóvel pendente e portal sem rua, telefone ou chaves');

  const locConv = await req('POST', '/api/clientes', { nome: 'Bruno Locatário', email: 'bruno@exemplo.test', papel: 'locatario' }, adm);
  const tokenB = new URL(locConv.j.link).searchParams.get('token');
  const loc = await req('POST', '/api/publico/cliente/definir-senha', { token: tokenB, senha: 'Casa5678' });
  const locCk = loc.cliente;
  assert.equal((await req('POST', '/api/publico/cliente/imoveis', { tipo: 'Casa', bairro: 'Cambuí' }, locCk)).s, 403);
  const contrato = await req('POST', '/api/clientes/' + locConv.j.id + '/contratos', {
    tipo: 'locacao', status: 'ativo', imovel_id: novo.j.id, inicio: '2026-01-01', valor: '3500', descricao: 'Locação residencial.',
  }, adm);
  assert.equal(contrato.s, 200, JSON.stringify(contrato.j));
  const linha = '23793.38128 60000.000003 00000.000400 1 84340000035000';
  const cobranca = await req('POST', '/api/clientes/' + locConv.j.id + '/cobrancas', {
    tipo: 'boleto', contrato_id: contrato.j.id, competencia: '2026-12', vencimento: '2026-12-10', valor: '3500', linha_digitavel: linha,
  }, adm);
  assert.equal(cobranca.s, 200, JSON.stringify(cobranca.j));
  const pdf = Buffer.from('%PDF-1.4\n%extrato\n');
  const fd = new FormData();
  fd.set('tipo', 'extrato');
  fd.set('competencia', '2026-11');
  fd.set('arquivo', new Blob([pdf], { type: 'application/pdf' }), 'extrato.pdf');
  const extrato = await req('POST', '/api/clientes/' + locConv.j.id + '/cobrancas', null, adm, { raw: fd, headers: {} });
  assert.equal(extrato.s, 200, JSON.stringify(extrato.j));
  assert.ok(extrato.j.documento_id);

  const painelLoc = await req('GET', '/api/publico/cliente/painel', null, locCk);
  assert.ok(painelLoc.j.contratos.some((c) => c.descricao === 'Locação residencial.'));
  assert.ok(painelLoc.j.cobrancas.some((c) => c.linha_digitavel === linha));
  assert.ok(!JSON.stringify(painelLoc.j).includes('storage_path'));
  const chamado = await req('POST', '/api/publico/cliente/chamados', { assunto: 'Vazamento', texto: 'A pia da cozinha está vazando.' }, locCk);
  assert.equal(chamado.s, 200, JSON.stringify(chamado.j));
  const painelDono = await req('GET', '/api/publico/cliente/painel', null, dono);
  assert.ok(!JSON.stringify(painelDono.j).includes(linha), 'proprietário não vê boleto de outro cliente');
  assert.ok(!JSON.stringify(painelDono.j).includes('Vazamento'));
  assert.equal((await req('POST', '/api/publico/cliente/chamados', { assunto: 'Oi', texto: 'Teste' }, dono)).s, 403);

  const docFd = new FormData();
  docFd.set('categoria', 'identidade');
  docFd.set('arquivo', new Blob([pdf], { type: 'application/pdf' }), 'rg.pdf');
  const doc = await req('POST', '/api/publico/cliente/documentos', null, locCk, { raw: docFd, headers: {} });
  assert.equal(doc.s, 200, JSON.stringify(doc.j));
  const meu = await req('GET', '/api/publico/cliente/documentos/' + doc.j.id + '/link', null, locCk);
  assert.equal(meu.s, 200);
  const arq = await fetch(meu.j.url);
  assert.equal(arq.status, 200);
  assert.ok((await arq.text()).startsWith('%PDF'));
  assert.equal((await req('GET', '/api/publico/cliente/documentos/' + doc.j.id + '/link', null, dono)).s, 404);
  const admArq = await req('GET', '/api/clientes/documentos/' + doc.j.id + '/link', null, adm);
  assert.equal(admArq.s, 200);
  console.log('ok · contrato, boleto, extrato, chamado e documento só do próprio cliente');

  const resp = await req('PATCH', '/api/clientes/chamados/' + chamado.j.id, { status: 'resolvido', resposta: 'Enviaremos o encanador amanhã.' }, adm);
  assert.equal(resp.s, 200);
  assert.equal((await req('GET', '/api/publico/cliente/painel', null, locCk)).j.chamados[0].resposta, 'Enviaremos o encanador amanhã.');

  const esqueci = await req('POST', '/api/publico/cliente/esqueci', { email: 'ana@exemplo.test' });
  const sumiu = await req('POST', '/api/publico/cliente/esqueci', { email: 'naoexiste@exemplo.test' });
  assert.equal(esqueci.j.mensagem, sumiu.j.mensagem);
  const fichaAna = await req('GET', '/api/clientes/' + convite.j.id, null, adm);
  assert.ok(fichaAna.j.pedido_senha_em, 'o ADM vê o pedido de nova senha');
  const link2 = await req('POST', '/api/clientes/' + convite.j.id + '/convite', {}, adm);
  assert.ok(new URL(link2.j.link).searchParams.get('token') !== token);
  console.log('ok · esqueci a senha vira pedido para o ADM, sem e-mail automático');

  await req('PATCH', '/api/clientes/' + convite.j.id, { ativo: false }, adm);
  assert.equal((await req('POST', '/api/publico/cliente/login', { email: 'ana@exemplo.test', senha: 'Casa1234' })).s, 401);
  console.log('ok · cliente inativo não entra');

  const { db } = require('../src/db');
  const servico = require('../src/area-cliente/servico');
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('ALTER TABLE clientes RENAME TO clientes_off');
  servico.limpaDisponivel();
  const vivo = await req('GET', '/imoveis');
  assert.equal(vivo.s, 200, 'portal segue sem a tabela');
  const prep = await req('GET', '/area-do-cliente');
  assert.equal(prep.s, 200);
  assert.ok(prep.t.includes('em preparação') || prep.t.includes('data-disponivel="0"'));
  const eu = await req('GET', '/api/publico/cliente/eu');
  assert.equal(eu.s, 200);
  assert.equal(eu.j.disponivel, false);
  const lista = await req('GET', '/api/clientes', null, adm);
  assert.equal(lista.s, 200);
  assert.equal(lista.j.disponivel, false);
  assert.ok(/house-area-cliente\.sql/.test(lista.j.orientacao));
  assert.equal((await req('POST', '/api/publico/cliente/login', { email: 'ana@exemplo.test', senha: 'Casa1234' })).s, 503);
  db.exec('ALTER TABLE clientes_off RENAME TO clientes');
  db.exec('PRAGMA foreign_keys = ON');
  console.log('ok · sem o SQL aplicado o portal e o painel continuam');

  srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
