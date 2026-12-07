// Assinatura de contratos de venda e locação: categoria correta, PDF salvo, título na página.
//   node test/assinatura-contratos.js
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-ac-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
const app = require('../server');
const drive = require('../src/services/drive');
const { one } = require('../src/db');
const assert = require('assert');

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body, ck = cookie) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck, origin: base }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && ck === cookie) cookie = sc.split(';')[0];
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j };
  };
  const ok = (r, msg) => { if (r.s >= 400) { console.error('FALHOU', msg, r.s, r.j); process.exit(1); } console.log('ok ·', msg); return r.j; };
  const sig = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'assinatura-teste.png')).toString('base64');

  ok(await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234', exemplo: true }), 'setup');

  const vendaIm = ok(await req('POST', '/api/imoveis', {
    tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', uf: 'SP', quartos: 3, vagas: 2, area_util: 128,
    valor: '1350000', proprietario: { nome: 'Proprietário Exemplo Venda', cpf: '111.444.777-35', telefone: '19900000001' },
  }), 'cria imóvel de venda');
  const locIm = ok(await req('POST', '/api/imoveis', {
    tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', uf: 'SP', quartos: 2, vagas: 1, area_util: 80,
    valor: '900000', valor_locacao: '4500', proprietario: { nome: 'Proprietário Exemplo Locação', cpf: '529.982.247-25', telefone: '19900000002' },
  }), 'cria imóvel de locação');

  const au = ok(await req('POST', `/api/imoveis/${vendaIm.id}/autorizacao`, { prazo_dias: 180, comissao_pct: 6, exclusivo: false }), 'gera autorização');
  const tokA = au.url.split('/assinar/')[1];
  const cv = ok(await req('POST', `/api/imoveis/${vendaIm.id}/contrato`, {
    tipo: 'venda', cliente_nome: 'Camila Andrade Teste', cliente_cpf: '111.444.777-35',
    valor: 1350000, sinal: 135000, forma_pagamento: 'financiamento', prazo_escritura_dias: 60, posse: 'escritura', comissao_pct: 6, multa_pct: 10,
  }), 'gera compromisso de compra e venda');
  const tokV = cv.url.split('/assinar/')[1];
  const cl = ok(await req('POST', `/api/imoveis/${locIm.id}/contrato`, {
    tipo: 'locacao', cliente_nome: 'Camila Andrade Teste', cliente_cpf: '111.444.777-35',
    aluguel: 4500, prazo_meses: 30, inicio: '2027-01-10', dia_vencimento: 10, indice: 'IPCA/IBGE', multa_pct: 2, garantia: 'caucao', caucao_alugueis: 3,
  }), 'gera contrato de locação');
  const tokL = cl.url.split('/assinar/')[1];

  const titulos = {
    [tokA]: 'Autorização de venda',
    [tokV]: 'Compromisso de compra e venda',
    [tokL]: 'Contrato de locação',
  };
  for (const [tok, titulo] of Object.entries(titulos)) {
    const api = ok(await req('GET', `/api/publico/assinatura/${tok}`, null, ''), `API título · ${titulo}`);
    assert.equal(api.titulo, titulo);
    const pag = await fetch(`${base}/assinar/${tok}`);
    assert.equal(pag.status, 200, 'página /assinar');
    const html = await pag.text();
    assert.match(html, /assinar\.js/);
    // o título entra via JS depois do fetch da API; conferimos o JSON acima e o script.
  }
  console.log('ok · API devolve o título real de cada documento');

  // Se gravar o PDF falhar, o status precisa continuar pendente para poder assinar de novo.
  const original = drive.salvarArquivo;
  drive.salvarArquivo = async () => { throw new Error('falha simulada na gravação'); };
  const falhou = await req('POST', `/api/publico/assinatura/${tokV}`, {
    nome: 'Camila Andrade Teste', cpf: '111.444.777-35', aceite: true, assinatura_png: sig,
  }, '');
  assert.equal(falhou.s, 500, 'gravação falhou');
  const ainda = one("SELECT status, pdf_arquivo_id FROM assinaturas WHERE token=?", tokV);
  assert.equal(ainda.status, 'pendente');
  assert.equal(ainda.pdf_arquivo_id, null);
  console.log('ok · falha na gravação deixa o contrato pendente');
  drive.salvarArquivo = original;

  const assina = async (tok, rotulo) => {
    const r = ok(await req('POST', `/api/publico/assinatura/${tok}`, {
      nome: 'Camila Andrade Teste', cpf: '111.444.777-35', aceite: true, assinatura_png: sig,
    }, ''), `assina ${rotulo}`);
    assert.ok(r.ok && r.assinado_em);
    const row = one("SELECT status, pdf_arquivo_id, tipo FROM assinaturas WHERE token=?", tok);
    assert.equal(row.status, 'assinado');
    assert.ok(row.pdf_arquivo_id, 'PDF gravado no registro');
    return row;
  };

  const rowV = await assina(tokV, 'compra e venda');
  const rowL = await assina(tokL, 'locação');

  const arqsV = ok(await req('GET', `/api/imoveis/${vendaIm.id}/arquivos`), 'arquivos da venda');
  const pdfV = arqsV.arquivos.find((a) => a.id === rowV.pdf_arquivo_id);
  assert.ok(pdfV, 'PDF da venda na lista');
  assert.equal(pdfV.categoria, 'Contratos');
  const binV = Buffer.from(await (await fetch(`${base}/api/arquivos/${pdfV.id}`, { headers: { cookie } })).arrayBuffer());
  assert.equal(binV.slice(0, 4).toString(), '%PDF');
  console.log('ok · PDF de venda salvo na pasta Contratos');

  const arqsL = ok(await req('GET', `/api/imoveis/${locIm.id}/arquivos`), 'arquivos da locação');
  const pdfL = arqsL.arquivos.find((a) => a.id === rowL.pdf_arquivo_id);
  assert.ok(pdfL, 'PDF da locação na lista');
  assert.equal(pdfL.categoria, 'Contratos');
  const binL = Buffer.from(await (await fetch(`${base}/api/arquivos/${pdfL.id}`, { headers: { cookie } })).arrayBuffer());
  assert.equal(binL.slice(0, 4).toString(), '%PDF');
  console.log('ok · PDF de locação salvo na pasta Contratos');

  const imV = ok(await req('GET', `/api/imoveis/${vendaIm.id}`), 'status venda');
  assert.equal(imV.status, 'vendido');
  const imL = ok(await req('GET', `/api/imoveis/${locIm.id}`), 'status locação');
  assert.equal(imL.status, 'alugado');

  assert.equal((await req('POST', `/api/publico/assinatura/${tokV}`, {
    nome: 'Camila Andrade Teste', cpf: '111.444.777-35', aceite: true, assinatura_png: sig,
  }, '')).s, 409);
  console.log('ok · não assina o mesmo contrato duas vezes');

  const ja = ok(await req('GET', `/api/publico/assinatura/${tokV}`, null, ''), 'documento já assinado');
  assert.equal(ja.status, 'assinado');
  assert.equal(ja.titulo, 'Compromisso de compra e venda');

  console.log('\nASSINATURA DE CONTRATOS: TODOS OS TESTES PASSARAM');
  srv.close();
  process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
