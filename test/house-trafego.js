// Ajustes do grupo Tráfego House (09–15/12/2026): torre/bloco, condições de venda,
// vagas, complemento do Gestão Real, portal sem dado interno e aviso de lead parado.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-trafego-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
delete process.env.DATABASE_URL;
const app = require('../server');
const assert = require('assert');
const { run, one } = require('../src/db');
const dados = require('../src/portal/dados');
const og = require('../src/og');
const comp = require('../scripts/house-importar-gr-complemento');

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

  const tipos = (await req('GET', '/api/imoveis/tipos', null, adm)).j;
  assert.equal(tipos.colunas.torre_bloco, true);
  assert.equal(tipos.colunas.aceita_fgts, true);
  assert.equal(tipos.colunas.vagas_detalhes, true);
  console.log('ok · tipos informam as colunas novas');

  const im = await req('POST', '/api/imoveis', {
    tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', valor: '500.000', status: 'publicado',
    unidade: 'Apto 9991', torre_bloco: 'Bloco Secreto', vagas: 4,
    aceita_fgts: 'sim', aceita_financiamento: 'não', aceita_permuta: 'talvez', permuta_obs: 'casa até 200 mil',
    chaves_local: 'quadro secreto',
    vagas_detalhes: { itens: [
      { numero: '12', cobertura: 'coberta', tipo: 'livre', rotativa: false },
      { numero: 'G-77', cobertura: 'descoberta', tipo: 'gaveta', rotativa: true },
      { numero: '3', cobertura: 'invalida', tipo: 'nenhum' },
      { numero: '4', cobertura: 'coberta', tipo: 'livre' },
    ], obs: 'vaga interna' },
    proprietario: { nome: 'Dono Oculto', telefone: '19 98888-0001' },
  }, adm);
  assert.equal(im.s, 200, JSON.stringify(im.j));
  const f = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(f.torre_bloco, 'Bloco Secreto');
  assert.equal(f.unidade, 'Apto 9991');
  assert.equal(f.aceita_fgts, 'sim');
  assert.equal(f.aceita_financiamento, 'nao');
  assert.equal(f.aceita_permuta, null);
  assert.equal(f.permuta_obs, 'casa até 200 mil');
  const vg = JSON.parse(f.vagas_detalhes);
  assert.equal(vg.itens.length, 3);
  assert.equal(vg.itens[1].numero, 'G-77');
  assert.equal(vg.itens[1].rotativa, true);
  assert.equal(vg.itens[2].cobertura, undefined);
  assert.equal(vg.obs, 'vaga interna');
  console.log('ok · ficha grava torre, condições e no máximo 3 vagas');

  assert.equal((await req('PATCH', `/api/imoveis/${im.j.id}/endereco`, { logradouro: 'Rua Teste', numero: '10', torre_bloco: 'Torre A', unidade: '' }, adm)).s, 200);
  const fe = (await req('GET', `/api/imoveis/${im.j.id}`, null, adm)).j;
  assert.equal(fe.torre_bloco, 'Torre A');
  assert.equal(fe.unidade, 'Apto 9991');
  console.log('ok · completar endereço grava a torre e não apaga a unidade');

  run("INSERT INTO arquivos(imovel_id,categoria,nome,mime) VALUES(?, 'Fotos', 'a.jpg', 'image/jpeg')", im.j.id);
  const pub = dados.imovelAVenda(f.codigo);
  assert.ok(pub);
  assert.equal(pub.aceita_fgts, 'sim');
  assert.equal(pub.aceita_financiamento, null);
  assert.equal(pub.aceita_permuta, null);
  assert.deepEqual(dados.condicoesPublicas(pub), ['Aceita FGTS']);
  const bruto = JSON.stringify(pub);
  for (const segredo of ['Bloco Secreto', 'Torre A', 'Apto 9991', 'G-77', '200 mil', 'quadro secreto', '98888', 'Dono Oculto']) {
    assert.ok(!bruto.includes(segredo), segredo);
  }
  const desc = og.descricaoImovel({ ...pub, unidade: 'Apto 9991', torre_bloco: 'Bloco Secreto', logradouro: 'Rua Secreta', numero: '10' });
  assert.ok(!desc.includes('9991') && !desc.includes('Secreto') && !desc.includes('Rua'));
  console.log('ok · portal mostra FGTS só quando sim e esconde torre, unidade, vaga e dono');

  const te = await req('POST', '/api/imoveis', { tipo: 'Terreno', bairro: 'Rural', cidade: 'Campinas', valor: '300.000', condominio_nome: 'Haras Teste Trafego' }, adm);
  assert.equal(te.s, 200, JSON.stringify(te.j));
  const ft = (await req('GET', `/api/imoveis/${te.j.id}`, null, adm)).j;
  assert.equal(ft.condominio_nome, 'Haras Teste Trafego');
  console.log('ok · terreno grava condomínio');

  const meu = await req('POST', '/api/imoveis', { tipo: 'Apartamento', bairro: 'Centro', valor: '400.000' }, ck1);
  assert.equal(meu.s, 200);
  const antes = (await req('GET', `/api/imoveis/${meu.j.id}`, null, ck1)).j;
  assert.equal((await req('PUT', `/api/imoveis/${meu.j.id}`, { ...antes, tipo: 'Casa', proprietario: null }, ck1)).s, 200);
  assert.equal((await req('GET', `/api/imoveis/${meu.j.id}`, null, adm)).j.tipo, 'Apartamento');
  assert.equal((await req('PUT', `/api/imoveis/${meu.j.id}`, { ...antes, tipo: 'Casa', proprietario: null }, adm)).s, 200);
  const mudou = (await req('GET', `/api/imoveis/${meu.j.id}`, null, adm)).j;
  assert.equal(mudou.tipo, 'Casa');
  assert.equal(mudou.codigo, antes.codigo);
  console.log('ok · só o administrativo troca o tipo, e o código fica');

  const cheio = await req('POST', '/api/imoveis', { tipo: 'Apartamento', bairro: 'Centro', unidade: '101', torre_bloco: 'B', valor: '10.000' }, adm);
  const vazioIm = await req('POST', '/api/imoveis', { tipo: 'Casa', bairro: 'Nova', valor: '20.000' }, adm);
  const lote = await req('POST', '/api/imoveis', { tipo: 'Terreno', bairro: 'Rural', valor: '30.000' }, adm);
  assert.equal(unidadeDeSafe({ apartamento: '402', quadra: '9', lote: '1' }), '402');
  assert.equal(comp.unidadeDe({ quadra: '11', lote: '12' }), 'Quadra 11 Lote 12');
  assert.equal(comp.unidadeDe({ lote: '3' }), 'Lote 3');
  assert.equal(comp.lerTabela(comp.PADRAO).length, 45);
  const linhas = [
    { codigo: cheio.j.codigo, apartamento: '999', bloco: 'Z', andar: '9' },
    { codigo: vazioIm.j.codigo, apartamento: '12', bloco: 'A', andar: '3', condominio: 'Cond Teste Trafego', cidade: 'Campinas/SP' },
    { codigo: lote.j.codigo, quadra: '11', lote: '12', cidade: 'Vinhedo/SP' },
    { codigo: 'NAOEXISTE', apartamento: '1', cidade: 'Campinas/SP' },
  ];
  const previa = comp.aplicar(linhas, { gravar: false });
  assert.equal(previa.gravou, false);
  assert.ok(previa.sem_codigo.includes('NAOEXISTE'));
  assert.equal((await req('GET', `/api/imoveis/${vazioIm.j.id}`, null, adm)).j.unidade, null);
  const gravado = comp.aplicar(linhas, { gravar: true });
  assert.equal(gravado.unidades, 2);
  assert.equal(gravado.torres, 1);
  assert.equal(gravado.andares, 2);
  assert.equal(gravado.condominios_novos, 1);
  const g1 = (await req('GET', `/api/imoveis/${cheio.j.id}`, null, adm)).j;
  assert.equal(g1.unidade, '101');
  assert.equal(g1.torre_bloco, 'B');
  assert.equal(JSON.parse(g1.detalhes).andar, '9');
  assert.equal(g1.condominio_id, null);
  const g2 = (await req('GET', `/api/imoveis/${vazioIm.j.id}`, null, adm)).j;
  assert.equal(g2.unidade, '12');
  assert.equal(g2.torre_bloco, 'A');
  assert.equal(JSON.parse(g2.detalhes).andar, '3');
  assert.equal(g2.condominio_nome, 'Cond Teste Trafego');
  const g3 = (await req('GET', `/api/imoveis/${lote.j.id}`, null, adm)).j;
  assert.equal(g3.unidade, 'Quadra 11 Lote 12');
  const deNovo = comp.aplicar(linhas, { gravar: true });
  assert.equal(deNovo.unidades, 0);
  assert.equal(deNovo.torres, 0);
  assert.equal(deNovo.condominios_novos, 0);
  assert.equal(one('SELECT count(*) n FROM condominios WHERE nome=?', 'Cond Teste Trafego').n, 1);
  console.log('ok · complemento preenche só o que estava vazio e não duplica condomínio');

  const ld = await req('POST', '/api/leads', { nome: 'Marina Parada', telefone: '19 97777-0101', corretor_id: id1 }, adm);
  run("UPDATE leads SET criado_em=datetime('now','localtime','-4 day'), roleta_em=datetime('now','localtime','-4 day'), ultimo_contato=datetime('now','localtime','-4 day') WHERE id=?", ld.j.id);
  const msgsAntes = one('SELECT count(*) n FROM mensagens').n;
  const painelAdm = (await req('GET', '/api/painel', null, adm)).j;
  assert.equal(painelAdm.followup.envio_automatico, false);
  assert.ok(painelAdm.followup.sem_andamento.some((x) => x.id === ld.j.id));
  const parado = painelAdm.followup.parados.find((x) => x.id === ld.j.id);
  assert.ok(parado && /Marina/.test(parado.sugestao) && !/wa\.me|http/i.test(parado.sugestao));
  const painelOutro = (await req('GET', '/api/painel', null, ck2)).j;
  assert.ok(!painelOutro.followup.parados.some((x) => x.id === ld.j.id));
  const painelDono = (await req('GET', '/api/painel', null, ck1)).j;
  assert.ok(painelDono.followup.parados.some((x) => x.id === ld.j.id));
  run("UPDATE leads SET primeiro_contato_em=datetime('now','localtime','-4 day'), ultimo_andamento_em=datetime('now','localtime','-4 day') WHERE id=?", ld.j.id);
  const depois = (await req('GET', '/api/painel', null, adm)).j;
  assert.ok(!depois.followup.sem_andamento.some((x) => x.id === ld.j.id));
  assert.ok(depois.followup.parados.some((x) => x.id === ld.j.id));
  const det = (await req('GET', `/api/leads/${ld.j.id}`, null, adm)).j;
  assert.equal(det.lembrete, true);
  assert.ok(/Marina/.test(det.sugestao));
  assert.equal(one('SELECT count(*) n FROM mensagens').n, msgsAntes);
  console.log('ok · painel avisa corretor e adm, sugere mensagem e não envia');

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.ok(appJs.includes('Torre / bloco') && appJs.includes('Aceita FGTS') && appJs.includes('Aceita permuta'));
  assert.ok(appJs.includes('Detalhe das vagas') && appJs.includes('>Inativo</span>'));
  assert.ok(appJs.includes('Inativos (vendido, alugado, suspenso)'));
  assert.ok(appJs.includes('data-bloco="condominio"'));
  assert.ok(!appJs.includes("['torre', 'Torre / bloco'"));
  const paginas = fs.readFileSync(path.join(__dirname, '..', 'src', 'portal', 'paginas.js'), 'utf8');
  assert.ok(paginas.includes('p-condicoes') && !paginas.includes('torre_bloco'));
  console.log('ok · formulário, etiqueta e portal citam os campos certos');

  srv.close();
  console.log('\nTODOS OS TESTES PASSARAM');
  process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });

function unidadeDeSafe(row) {
  return comp.unidadeDe(row);
}
