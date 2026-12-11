// HOUSE: dono visível para a equipe, aprovação antes de publicar, sem captador,
// roleta (5 min, campanha, andamento, 3 dias, 30 dias) e WhatsApp em modo de teste.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-roleta-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
const app = require('../server');
const assert = require('assert');
const { run } = require('../src/db');
const dados = require('../src/portal/dados');

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const st = await req('POST', '/api/setup', { nome: 'Adm', email: 'adm@exemplo.test', senha: 'Teste1234', exemplo: true });
  const adm = st.ck; assert.equal(st.s, 200);
  const login = async (c) => (await req('POST', '/api/login', { email: c.email, senha: c.senha })).ck;
  const [c1, c2] = st.j.exemplo.corretores;
  const ck1 = await login(c1), ck2 = await login(c2);
  const u = (await req('GET', '/api/usuarios', null, adm)).j;
  const id1 = u.find((x) => x.email === c1.email).id;
  const id2 = u.find((x) => x.email === c2.email).id;

  // dono visível para qualquer corretor; CPF e chaves continuam restritos; portal não leva o telefone
  const im = await req('POST', '/api/imoveis', { tipo: 'Casa', bairro: 'Cambuí', valor: '800.000', status: 'publicado', sem_captador: true, proprietario: { nome: 'Dono Visivel', telefone: '19 97771-0001', cpf: '111.444.777-35' } }, ck1);
  assert.equal(im.s, 200, JSON.stringify(im.j));
  assert.equal(im.j.aprovacao, 'pendente');
  let f = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(f.status, 'captacao'); assert.equal(f.captador_id, null); assert.equal(f.aprovacao, 'pendente');
  console.log('ok · corretor não publica direto e pode deixar sem captador');
  const visto = (await req('GET', `/api/imoveis/${im.j.id}`, null, ck2)).j;
  assert.equal(visto.proprietario.nome, 'Dono Visivel');
  assert.ok(String(visto.proprietario.telefone).includes('97771'));
  assert.ok(!visto.proprietario.cpf); assert.equal(visto.pode_editar, false);
  console.log('ok · outro corretor vê nome e telefone, sem CPF');
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/aprovacao`, { acao: 'aprovar' }, ck1)).s, 403);
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/aprovacao`, { acao: 'ajuste' }, adm)).s, 400);
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/aprovacao`, { acao: 'ajuste', obs: 'Revisar a descrição' }, adm)).s, 200);
  f = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(f.aprovacao, 'ajuste'); assert.ok(/Revisar/.test(f.aprovacao_obs));
  const fila = (await req('GET', '/api/imoveis?aprovacao=pendente', null, adm)).j;
  assert.ok(fila.some((i) => i.id === im.j.id)); console.log('ok · fila de pendentes e pedido de ajuste');
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/aprovacao`, { acao: 'aprovar' }, adm)).s, 200);
  f = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(f.status, 'publicado'); assert.equal(f.aprovacao, 'aprovado');
  run("INSERT INTO arquivos(imovel_id,categoria,nome,mime) VALUES(?, 'Fotos', 'a.jpg', 'image/jpeg')", im.j.id);
  let pub = dados.imovelAVenda(f.codigo);
  assert.ok(pub && !JSON.stringify(pub).includes('97771')); console.log('ok · aprovado entra no portal sem telefone do dono');
  run('UPDATE imoveis SET aprovacao=NULL WHERE id=?', im.j.id);
  assert.ok(dados.imovelAVenda(f.codigo)); console.log('ok · imóvel antigo (aprovação vazia) continua no portal');
  run("UPDATE imoveis SET aprovacao='pendente' WHERE id=?", im.j.id);
  assert.equal(dados.imovelAVenda(f.codigo), null); console.log('ok · pendente sai do portal mesmo com status publicado');
  run("UPDATE imoveis SET aprovacao='aprovado' WHERE id=?", im.j.id);

  // descadastro: sem captador ou transferência
  const dono = await req('POST', '/api/usuarios', { nome: 'Corretor Saida', email: 'saida@exemplo.test', perfil: 'corretor', senha: 'Teste1234' }, adm);
  const idS = dono.j.id;
  const imS = await req('POST', '/api/imoveis', { tipo: 'Apartamento', bairro: 'Centro', valor: '400.000', status: 'captacao', corretor_id: idS, captador_id: idS }, adm);
  assert.equal((await req('PATCH', `/api/usuarios/${idS}`, { ativo: 0 }, adm)).s, 400);
  assert.equal((await req('PATCH', `/api/usuarios/${idS}`, { ativo: 0, imoveis: 'sem_captador' }, adm)).s, 200);
  const fs2 = (await req('GET', `/api/imoveis/${imS.j.id}`, null, adm)).j;
  assert.equal(fs2.captador_id, null); assert.equal(fs2.corretor_id, null); console.log('ok · desativar deixa os imóveis sem captador');
  const idT = (await req('POST', '/api/usuarios', { nome: 'Corretor Troca', email: 'troca@exemplo.test', perfil: 'corretor', senha: 'Teste1234' }, adm)).j.id;
  const imT = await req('POST', '/api/imoveis', { tipo: 'Casa', bairro: 'Nova', valor: '500.000', corretor_id: idT, captador_id: idT }, adm);
  assert.equal((await req('PATCH', `/api/usuarios/${idT}`, { ativo: 0, imoveis: 'transferir', transferir_para: id1 }, adm)).s, 200);
  const ft = (await req('GET', `/api/imoveis/${imT.j.id}`, null, adm)).j;
  assert.equal(ft.captador_id, id1); assert.equal(ft.corretor_id, id1); console.log('ok · desativar pode transferir para outro corretor');

  // roleta: ordem, 5 min, campanha, andamento, lembrete e arquivo
  assert.equal((await req('POST', '/api/roleta/entrar', {}, adm)).s, 400);
  assert.equal((await req('POST', '/api/roleta/entrar', {}, ck1)).s, 200);
  assert.equal((await req('POST', '/api/roleta/entrar', {}, ck2)).s, 200);
  const est = (await req('GET', '/api/roleta', null, adm)).j;
  assert.equal(est.ligada, true); assert.ok(est.corretores.filter((c) => c.online).length >= 2);
  const w1 = await req('POST', '/api/whats/simular', { telefone: '19911110001', nome: 'Lead Um', texto: 'Oi, quero comprar' }, adm);
  const w2 = await req('POST', '/api/whats/simular', { telefone: '19911110002', nome: 'Lead Dois', texto: 'Tem casa?' }, adm);
  const l1 = (await req('GET', `/api/leads/${w1.j.lead_id}`, null, adm)).j;
  const l2 = (await req('GET', `/api/leads/${w2.j.lead_id}`, null, adm)).j;
  assert.notEqual(l1.corretor_id, l2.corretor_id); console.log('ok · roleta alterna entre os corretores logados');
  const primeiro = l1.corretor_id;
  run("UPDATE leads SET roleta_em=datetime('now','localtime','-6 minutes') WHERE id=?", l1.id);
  await req('GET', '/api/roleta', null, adm);
  const l1b = (await req('GET', `/api/leads/${l1.id}`, null, adm)).j;
  assert.notEqual(l1b.corretor_id, primeiro); assert.ok(l1b.roleta_repasse >= 1);
  assert.ok(l1b.interacoes.some((i) => /5 minutos/.test(i.texto))); console.log('ok · 5 min sem contato passa o lead adiante');
  const donoNovo = l1b.corretor_id === id1 ? ck1 : ck2;
  assert.equal((await req('POST', `/api/leads/${l1.id}/primeiro-contato`, {}, donoNovo)).s, 200);
  run("UPDATE leads SET roleta_em=datetime('now','localtime','-10 minutes') WHERE id=?", l1.id);
  await req('GET', '/api/roleta', null, adm);
  assert.equal((await req('GET', `/api/leads/${l1.id}`, null, adm)).j.corretor_id, l1b.corretor_id); console.log('ok · primeiro contato segura o lead');

  const mcmv = est.campanhas.find((c) => c.slug === 'minha-casa-minha-vida');
  assert.ok(mcmv);
  assert.equal((await req('PUT', `/api/roleta/campanhas/${mcmv.id}`, { corretores: [id2, id1] }, adm)).s, 200);
  const w3 = await req('POST', '/api/whats/simular', { telefone: '19911110003', nome: 'Lead MCMV', texto: 'Quero Minha Casa Minha Vida' }, adm);
  const l3 = (await req('GET', `/api/leads/${w3.j.lead_id}`, null, adm)).j;
  assert.equal(l3.corretor_id, id2); assert.equal(l3.campanha_nome, 'Minha Casa Minha Vida'); console.log('ok · fila da campanha manda para o primeiro da ordem');

  assert.equal((await req('POST', `/api/leads/${l3.id}/andamento`, { texto: 'Cliente pediu planta.' }, ck2)).s, 200);
  let det = (await req('GET', `/api/leads/${l3.id}`, null, ck2)).j;
  assert.ok(det.andamentos.some((a) => /planta/.test(a.texto) && a.autor)); assert.ok(det.primeiro_contato_em); console.log('ok · andamento grava autor e conta como contato');
  run("UPDATE leads SET ultimo_andamento_em=datetime('now','localtime','-4 day'), ultimo_contato=datetime('now','localtime','-4 day'), primeiro_contato_em=datetime('now','localtime','-4 day'), criado_em=datetime('now','localtime','-4 day') WHERE id=?", l3.id);
  det = (await req('GET', `/api/leads/${l3.id}`, null, ck2)).j;
  assert.equal(det.lembrete, true);
  assert.ok((await req('GET', '/api/leads?lembretes=1', null, ck2)).j.some((x) => x.id === l3.id)); console.log('ok · lembrete aos 3 dias sem atualização');
  run("UPDATE leads SET ultimo_andamento_em=datetime('now','localtime','-31 day'), ultimo_contato=datetime('now','localtime','-31 day'), primeiro_contato_em=datetime('now','localtime','-31 day'), criado_em=datetime('now','localtime','-31 day') WHERE id=?", l3.id);
  await req('GET', '/api/roleta', null, adm);
  det = (await req('GET', `/api/leads/${l3.id}`, null, adm)).j;
  assert.ok(det.arquivado_em); console.log('ok · 30 dias sem contato arquiva');
  assert.ok(!(await req('GET', '/api/leads', null, adm)).j.some((x) => x.id === l3.id));
  assert.ok((await req('GET', '/api/leads?arquivados=1', null, adm)).j.some((x) => x.id === l3.id));
  assert.equal((await req('POST', `/api/leads/${l3.id}/retrabalhar`, { corretor_id: id1 }, ck2)).s, 403);
  assert.equal((await req('POST', `/api/leads/${l3.id}/retrabalhar`, { corretor_id: id1 }, adm)).s, 200);
  det = (await req('GET', `/api/leads/${l3.id}`, null, adm)).j;
  assert.equal(det.arquivado_em, null); assert.equal(det.corretor_id, id1); assert.equal(det.etapa, 'novo'); console.log('ok · adm retrabalha e redistribui');

  assert.equal((await req('POST', `/api/roleta/corretores/${id2}/deslogar`, {}, ck1)).s, 403);
  assert.equal((await req('POST', `/api/roleta/corretores/${id2}/deslogar`, {}, adm)).s, 200);
  assert.equal((await req('GET', '/api/roleta', null, id2 && adm)).j.corretores.find((c) => c.id === id2).online, 0); console.log('ok · adm desloga corretor da roleta');

  const zap = (await req('GET', '/api/whats', null, ck1)).j;
  assert.equal(zap.modo, 'simulado'); assert.equal(zap.teste, true);
  assert.ok(String(zap.numero).includes('98375')); assert.ok(zap.variaveis.includes('WHATSAPP_ACCESS_TOKEN'));
  console.log('ok · WhatsApp em modo de teste, número oficial visível, sem segredo no código');
  assert.equal((await fetch(`${base}/cron/roleta`)).status, 401); console.log('ok · cron da roleta exige segredo');

  srv.close(); console.log('\nTODOS OS TESTES PASSARAM'); process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
