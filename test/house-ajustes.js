// Ajustes do Lorenzo (09/12/2026): chaves e captador restritos, inativar com motivo, endereço sem consulta paga,
// etapas "visita agendada" / "visita realizada".
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
const app = require('../server');
const assert = require('assert');

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '' }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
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

  const im = await req('POST', '/api/imoveis', { tipo: 'Casa', bairro: 'Cambuí', valor: '900.000', status: 'publicado', chaves_local: 'Quadro 12 na imobiliária', corretor_id: '' }, adm);
  assert.equal(im.s, 200, JSON.stringify(im.j));
  let f = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(f.chaves_local, 'Quadro 12 na imobiliária'); console.log('ok · adm grava e vê o local das chaves');
  const semVinculo = (await req('GET', `/api/imoveis/${im.j.id}`, null, ck1)).j;
  assert.equal(semVinculo.id, im.j.id); assert.equal(semVinculo.chaves_local, 'Quadro 12 na imobiliária'); console.log('ok · corretor sem vínculo vê o local das chaves');

  await req('PUT', `/api/imoveis/${im.j.id}`, { ...f, captador_id: id1, proprietario: null }, adm);
  f = (await req('GET', `/api/imoveis/${im.j.id}`, null, ck1)).j;
  assert.equal(f.chaves_local, 'Quadro 12 na imobiliária'); assert.equal(f.captador_nome, c1.nome); console.log('ok · captador vê chaves e captação');
  const outro = (await req('GET', `/api/imoveis/${im.j.id}`, null, ck2)).j;
  assert.equal(outro.id, im.j.id); assert.equal(outro.chaves_local, 'Quadro 12 na imobiliária'); assert.equal(outro.pode_editar, false);
  assert.equal((await req('PUT', `/api/imoveis/${im.j.id}`, { ...f, chaves_local: 'não pode gravar', proprietario: null }, ck2)).s, 403); console.log('ok · outro corretor vê as chaves e não edita');
  const lista2 = (await req('GET', '/api/imoveis', null, ck2)).j;
  const item2 = lista2.find((i) => i.id === im.j.id);
  assert.equal(item2 && item2.chaves_local, 'Quadro 12 na imobiliária');
  const { run } = require('../src/db');
  const dados = require('../src/portal/dados');
  run("INSERT INTO arquivos(imovel_id,categoria,nome,mime) VALUES(?, 'Fotos', 'fachada.jpg', 'image/jpeg')", im.j.id);
  const pub = dados.imovelAVenda(f.codigo);
  assert.ok(pub && !JSON.stringify(pub).includes('Quadro 12')); console.log('ok · local das chaves não entra no portal');
  // corretor não troca o captador
  await req('PUT', `/api/imoveis/${im.j.id}`, { ...f, captador_id: '', proprietario: null }, ck1);
  assert.equal((await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j.captador_id, id1); console.log('ok · só adm escolhe o captador');

  // endereço sem consulta paga
  assert.equal((await req('PATCH', `/api/imoveis/${im.j.id}/endereco`, { logradouro: 'Rua X' }, adm)).s, 400);
  assert.equal((await req('PATCH', `/api/imoveis/${im.j.id}/endereco`, { logradouro: 'Rua Teste', numero: '10' }, adm)).s, 200);
  const g = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j; assert.equal(g.valor, 900000); assert.equal(g.chaves_local, 'Quadro 12 na imobiliária');
  console.log('ok · completar endereço não mexe no resto da ficha');

  // inativar
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/inativar`, {}, adm)).s, 400);
  assert.equal((await req('POST', `/api/imoveis/${im.j.id}/inativar`, { motivo: 'outro' }, adm)).s, 400);
  const ina = await req('POST', `/api/imoveis/${im.j.id}/inativar`, { motivo: 'vendido_outra' }, adm);
  assert.equal(ina.j.status, 'suspenso');
  const gi = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.ok(/outra imobiliária/.test(gi.inativo_motivo) && gi.inativo_em); console.log('ok · inativar exige motivo e grava data e motivo');
  assert.ok(!dados.imovelAVenda(gi.codigo)); console.log('ok · inativo sai do portal');
  await req('POST', `/api/imoveis/${im.j.id}/reativar`, {}, adm);
  const gr = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j; assert.equal(gr.status, 'captacao'); assert.equal(gr.inativo_motivo, null); console.log('ok · reativar');

  // etapas de visita
  const ld = await req('POST', '/api/leads', { nome: 'Cliente Visita', telefone: '19 99999-0001' }, adm);
  const vi = await req('POST', '/api/visitas', { lead_id: ld.j.id, imovel_id: im.j.id, data_hora: '2026-12-20T10:00' }, adm);
  assert.equal(vi.s, 200);
  assert.equal((await req('GET', `/api/leads/${ld.j.id}`, null, adm)).j.etapa, 'visita_agendada'); console.log('ok · agendar → visita agendada');
  await req('PATCH', `/api/visitas/${vi.j.id}`, { status: 'realizada', avaliacao: 'Gostou' }, adm);
  assert.equal((await req('GET', `/api/leads/${ld.j.id}`, null, adm)).j.etapa, 'visita_realizada'); console.log('ok · realizada → visita realizada');
  assert.equal((await req('PATCH', `/api/leads/${ld.j.id}/etapa`, { etapa: 'visita_agendada' }, adm)).s, 200);

  // alerta de lead novo (prazo de 5 min) — nada é enviado para fora
  const nl = await req('POST', '/api/leads', { nome: 'Lead Alerta', telefone: '19 99999-0002', corretor_id: id1 }, adm);
  let al = (await req('GET', '/api/leads/alertas', null, adm)).j;
  assert.equal(al.ligado, true); assert.equal(al.prazo_min, 5); assert.ok(al.leads.some((x) => x.id === nl.j.id)); console.log('ok · adm vê o lead novo no alerta');
  assert.ok((await req('GET', '/api/leads/alertas', null, ck1)).j.leads.some((x) => x.id === nl.j.id)); console.log('ok · corretor responsável vê o alerta');
  assert.ok(!(await req('GET', '/api/leads/alertas', null, ck2)).j.leads.some((x) => x.id === nl.j.id)); console.log('ok · outro corretor não vê');
  assert.equal((await req('POST', `/api/leads/${nl.j.id}/primeiro-contato`, {}, ck2)).s, 403);
  assert.equal((await req('POST', `/api/leads/${nl.j.id}/primeiro-contato`, {}, ck1)).s, 200);
  al = (await req('GET', '/api/leads/alertas', null, adm)).j; assert.ok(!al.leads.some((x) => x.id === nl.j.id));
  assert.ok((await req('GET', `/api/leads/${nl.j.id}`, null, adm)).j.primeiro_contato_em); console.log('ok · primeiro contato tira o lead do alerta');

  // ficha por tipo: detalhes em JSON, sem apagar o que já existe
  const ap = await req('POST', '/api/imoveis', { tipo: 'Studio', bairro: 'Centro', valor: '300.000', detalhes: { andar: '7', torre: 'B', elevador: 'Sim', xss: 'nao entra' } }, adm);
  assert.equal(ap.s, 200, JSON.stringify(ap.j));
  let fa = (await req('GET', `/api/imoveis/${ap.j.id}`, null, adm)).j;
  assert.deepEqual(JSON.parse(fa.detalhes), { andar: '7', torre: 'B', elevador: 'Sim' }); console.log('ok · Studio grava andar/torre/elevador');
  assert.equal((await req('PUT', `/api/imoveis/${ap.j.id}`, { ...fa, proprietario: null, detalhes: { torre: 'C', andar: '' } }, adm)).s, 200);
  fa = (await req('GET', `/api/imoveis/${ap.j.id}`, null, adm)).j;
  assert.deepEqual(JSON.parse(fa.detalhes), { torre: 'C', elevador: 'Sim' }); console.log('ok · edição mescla os detalhes');
  const te = await req('POST', '/api/imoveis', { tipo: 'Área', bairro: 'Rural', valor: '1.000.000', detalhes: { frente: '20', topografia: 'Plano', zoneamento: 'ZR1' } }, adm);
  assert.equal(te.s, 200); const ft = (await req('GET', `/api/imoveis/${te.j.id}`, null, adm)).j;
  assert.equal((await req('PUT', `/api/imoveis/${te.j.id}`, { ...ft, proprietario: null, valor: '1.100.000' }, adm)).s, 200);
  assert.equal(JSON.parse((await req('GET', `/api/imoveis/${te.j.id}`, null, adm)).j.detalhes).topografia, 'Plano'); console.log('ok · tipo "Área" edita sem erro e mantém detalhes');

  srv.close(); console.log('\nTODOS OS TESTES PASSARAM'); process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
