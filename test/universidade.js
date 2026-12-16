// Universidade HOUSE: some sem as tabelas, prova com 70% e edição só da gestão.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-uni-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
process.env.CAPTACAO_IA_WHATSAPP = 'simulado';
process.env.CAPTACAO_IA_ENVIAR = '';
delete process.env.WHATSAPP_BRIDGE_URL;
delete process.env.VERCEL;

const app = require('../server');
const assert = require('assert');
const { run, db } = require('../src/db');
const uni = require('../src/services/universidade');

const SCHEMA = `
CREATE TABLE universidade_aulas (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, ordem INTEGER NOT NULL,
  titulo TEXT NOT NULL, resumo TEXT, video_url TEXT, ativo INTEGER NOT NULL DEFAULT 1);
CREATE TABLE universidade_passos (
  id INTEGER PRIMARY KEY, aula_id INTEGER NOT NULL, ordem INTEGER NOT NULL,
  titulo TEXT NOT NULL, html TEXT NOT NULL, imagem_url TEXT, UNIQUE (aula_id, ordem));
CREATE TABLE universidade_progresso (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL, aula_id INTEGER NOT NULL,
  concluida_em TEXT NOT NULL, UNIQUE (usuario_id, aula_id));
CREATE TABLE universidade_perguntas (
  id INTEGER PRIMARY KEY, ordem INTEGER NOT NULL, enunciado TEXT NOT NULL,
  opcoes TEXT NOT NULL, correta INTEGER NOT NULL, aula_slug TEXT, ativa INTEGER NOT NULL DEFAULT 1);
CREATE TABLE universidade_tentativas (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL, nota INTEGER NOT NULL,
  acertos INTEGER NOT NULL, total INTEGER NOT NULL, aprovado INTEGER NOT NULL,
  respostas TEXT NOT NULL, criada_em TEXT NOT NULL);`;

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '../sql/house-universidade.sql'), 'utf8');
  assert.ok(!/^\s*DROP\b/im.test(sql), 'migração sem DROP');
  assert.ok(!/^\s*DELETE\s+FROM\b/im.test(sql), 'migração sem apagar linhas');
  assert.ok(!/ENABLE ROW LEVEL SECURITY/i.test(sql));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.universidade_aulas'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.universidade_passos'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.universidade_progresso'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.universidade_perguntas'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.universidade_tentativas'));
  assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE, DELETE'));
  assert.ok(sql.includes('GRANT USAGE, SELECT ON SEQUENCE'));
  assert.ok(sql.includes('TO house_app'));
  assert.equal((sql.match(/INSERT INTO house.universidade_perguntas/g) || []).length, 20);
  for (const termo of ['Carteira de imóveis', 'Pesquisar endereço', 'Aprovar e publicar', 'Entrar na roleta', 'Registrar primeiro contato', 'Entregar para a roleta', 'Local das chaves', 'Arquivos e Drive']) {
    assert.ok(sql.includes(termo), 'aula cita ' + termo);
  }
  const tela = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const curso = fs.readFileSync(path.join(__dirname, '../public/universidade.js'), 'utf8');
  assert.ok(tela.includes('Universidade HOUSE'));
  assert.ok(curso.includes('Comece pela Universidade HOUSE'));
  assert.ok(curso.includes('Vídeo em breve'));
  assert.ok(curso.includes('Marcar como concluída'));
  assert.ok(curso.includes('Anterior') && curso.includes('Próximo'));
  assert.ok(curso.includes('Refazer a prova'));

  const limpo = uni.htmlSeguro('<script>alert(1)</script><p onclick="x">Olá</p><img src="javascript:alert(1)"><img src="https://exemplo.test/a.png" alt="print">');
  assert.ok(!limpo.includes('script') && !limpo.includes('onclick') && !limpo.includes('javascript'));
  assert.ok(limpo.includes('<p>Olá</p>'));
  assert.ok(limpo.includes('https://exemplo.test/a.png'));

  const ps = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, correta: 0, opcoes: ['a', 'b'] }));
  const sete = Object.fromEntries(ps.map((p) => [p.id, p.id <= 7 ? 0 : 1]));
  const seis = { ...sete, 7: 1 };
  assert.equal(uni.corrigir(ps, sete).nota, 70);
  assert.equal(uni.corrigir(ps, sete).aprovado, true);
  assert.equal(uni.corrigir(ps, seis).nota, 60);
  assert.equal(uni.corrigir(ps, seis).aprovado, false);

  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  assert.equal((await req('GET', '/api/universidade')).s, 401);

  run('DROP TABLE IF EXISTS universidade_tentativas');
  run('DROP TABLE IF EXISTS universidade_progresso');
  run('DROP TABLE IF EXISTS universidade_passos');
  run('DROP TABLE IF EXISTS universidade_perguntas');
  run('DROP TABLE IF EXISTS universidade_aulas');

  const st = await req('POST', '/api/setup', { nome: 'Adm', email: 'adm@uni.test', senha: 'Teste1234', exemplo: true });
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const adm = st.ck;
  const c1 = st.j.exemplo.corretores[0];
  const cor = (await req('POST', '/api/login', { email: c1.email, senha: c1.senha })).ck;

  const vazio = await req('GET', '/api/universidade', null, cor);
  assert.equal(vazio.s, 200, JSON.stringify(vazio.j));
  assert.equal(vazio.j.disponivel, false);
  assert.ok(String(vazio.j.aviso).includes('house-universidade.sql'));
  assert.equal((await req('POST', '/api/universidade/aulas/1/concluir', {}, cor)).s, 400);

  db.exec(SCHEMA);
  const a1 = Number(run(`INSERT INTO universidade_aulas(slug,ordem,titulo,resumo,ativo) VALUES('aula-1',1,'Login e perfil','Entrar no painel',1)`).lastInsertRowid);
  const aulaId = Number(run(`INSERT INTO universidade_aulas(slug,ordem,titulo,resumo,video_url,ativo) VALUES('aula-2',2,'Carteira','Filtros',NULL,1)`).lastInsertRowid);
  run(`INSERT INTO universidade_passos(aula_id,ordem,titulo,html) VALUES(?,1,'Entrar','<p>Clique em <strong>Entrar</strong>.</p><script>alert(1)</script>')`, a1);
  run(`INSERT INTO universidade_passos(aula_id,ordem,titulo,html) VALUES(?,2,'Sair','<p>Botão <strong>Sair</strong>.</p>')`, a1);
  for (let i = 1; i <= 4; i++) {
    run(`INSERT INTO universidade_perguntas(ordem,enunciado,opcoes,correta,ativa) VALUES(?,?,?,?,1)`,
      i, 'Pergunta ' + i, JSON.stringify(['Certa', 'Errada', 'Outra']), 0);
  }

  const lista = await req('GET', '/api/universidade', null, cor);
  assert.equal(lista.s, 200);
  assert.equal(lista.j.disponivel, true);
  assert.equal(lista.j.concluida, false);
  assert.equal(lista.j.aulas.length, 2);

  const det = await req('GET', `/api/universidade/aulas/${a1}`, null, cor);
  assert.equal(det.s, 200);
  assert.ok(det.j.passos[0].html.includes('Entrar'));
  assert.ok(!det.j.passos[0].html.includes('script'));
  assert.equal(det.j.aula.video_url, null);

  const prova0 = await req('GET', '/api/universidade/prova', null, cor);
  assert.equal(prova0.j.perguntas.length, 4);
  assert.ok(prova0.j.perguntas.every((p) => p.correta === undefined && p.opcoes.length === 3));

  assert.equal((await req('GET', '/api/universidade/equipe', null, cor)).s, 403);
  assert.equal((await req('PATCH', `/api/universidade/aulas/${a1}`, { titulo: 'Invadiu' }, cor)).s, 403);

  const ruim = {};
  for (const p of prova0.j.perguntas) ruim[p.id] = p.id === prova0.j.perguntas[0].id ? 0 : 1;
  const reprovou = await req('POST', '/api/universidade/prova', { respostas: ruim }, cor);
  assert.equal(reprovou.s, 200, JSON.stringify(reprovou.j));
  assert.equal(reprovou.j.nota, 25);
  assert.equal(reprovou.j.aprovado, false);
  assert.equal((await req('GET', '/api/universidade', null, cor)).j.concluida, false);

  await req('POST', `/api/universidade/aulas/${a1}/concluir`, {}, cor);
  await req('POST', `/api/universidade/aulas/${aulaId}/concluir`, {}, cor);
  const boas = {};
  for (const p of prova0.j.perguntas) boas[p.id] = 0;
  const passou = await req('POST', '/api/universidade/prova', { respostas: boas }, cor);
  assert.equal(passou.s, 200, JSON.stringify(passou.j));
  assert.equal(passou.j.nota, 100);
  assert.equal(passou.j.aprovado, true);
  assert.equal(passou.j.concluida, true);
  const hist = await req('GET', '/api/universidade/tentativas', null, cor);
  assert.equal(hist.j.length, 2);
  assert.equal((await req('GET', '/api/universidade', null, cor)).j.concluida, true);

  const edit = await req('PATCH', `/api/universidade/aulas/${a1}`, {
    titulo: 'Login, de novo', video_url: '',
    passos: [{ id: det.j.passos[0].id, titulo: 'Como entrar', html: '<p>Botão <strong>Entrar</strong>.</p>', imagem_url: '' }],
  }, adm);
  assert.equal(edit.s, 200, JSON.stringify(edit.j));
  assert.equal(edit.j.aula.titulo, 'Login, de novo');
  assert.equal(edit.j.aula.video_url, null);
  assert.equal((await req('PATCH', `/api/universidade/aulas/${a1}`, { titulo: 'X', video_url: 'javascript:alert(1)' }, adm)).s, 400);

  const pergAdm = await req('GET', '/api/universidade/perguntas', null, adm);
  assert.equal(pergAdm.s, 200);
  assert.equal(pergAdm.j[0].correta, 0);
  const mudou = await req('PATCH', `/api/universidade/perguntas/${pergAdm.j[0].id}`, {
    enunciado: 'Qual botão entra?', opcoes: ['Entrar', 'Sair'], correta: 0,
  }, adm);
  assert.equal(mudou.s, 200, JSON.stringify(mudou.j));
  assert.equal((await req('PATCH', `/api/universidade/perguntas/${pergAdm.j[0].id}`, { enunciado: 'X', opcoes: ['A'], correta: 0 }, adm)).s, 400);

  const equipe = await req('GET', '/api/universidade/equipe', null, adm);
  assert.equal(equipe.s, 200, JSON.stringify(equipe.j));
  const eu = equipe.j.corretores.find((c) => c.nome === c1.nome);
  assert.ok(eu, JSON.stringify(equipe.j.corretores.map((c) => c.nome)));
  assert.equal(eu.concluida, true);
  assert.equal(eu.tentativas, 2);
  assert.equal(eu.ultima_nota, 100);

  srv.close();
  console.log('universidade ok');
})().catch((e) => { console.error(e); process.exit(1); });
