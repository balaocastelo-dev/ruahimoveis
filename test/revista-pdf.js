// Revista de 50 páginas: seleção, texto, PDF e rota pública.
//   node test/revista-pdf.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const http = require('http');

const tmpDb = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-revista-v2-'));
process.env.HOUSE_DB = path.join(tmpDb, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.CLIENTE_NOME = 'House Gestão Imobiliária';
process.env.EMPRESA = 'House Gestão Imobiliária';
process.env.RODAPE_NOME = 'House Gestão Imobiliária';
process.env.CLIENTE_CRECI = '47917-J';
process.env.CLIENTE_CNPJ = '57.637.658/0001-26';
process.env.WHATSAPP_CLIENTE = '19983751535';
process.env.PORTAL_URL = 'https://house.corretordofuturo.app';
process.env.SIGNATURE_OCULTAR_VALOR = '1';
delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;

const {
  montarEdicao, ehSignature, textoRevista, contaPalavras, precoPublico,
  PAGINAS_EDICAO, N_DESTAQUES, N_SIMPLES,
} = require('../src/portal/revista');
const { gerarPdf, contatoOficial, contarPaginas } = require('../src/portal/revista-pdf');

const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/xAAUAAEAAAAAAAAAAAAAAAAAAAAD/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA3/9k=', 'base64');

function item(codigo, tipo, valor, fotos, extra = {}) {
  const loc = extra.finalidade === 'locacao';
  return {
    imovel: {
      codigo, tipo, valor: loc ? null : valor,
      valor_locacao: loc ? valor : null,
      fotos, bairro: extra.bairro || 'Parque Taquaral', cidade: 'Campinas', uf: 'SP',
      quartos: extra.quartos ?? 3, suites: extra.suites ?? 1, vagas: extra.vagas ?? 2,
      area_util: extra.area_util ?? 180, area_total: extra.area_total ?? 300,
      finalidade: extra.finalidade || 'venda', origem: extra.origem || null,
      condominio: extra.condominio || null, lazer: extra.lazer || null,
      descricao: extra.descricao || '',
      corretor: { nome: 'Corretor Teste', telefone: '19988887777' },
      logradouro: 'Rua Secreta', numero: '77',
    },
    pagina: {
      slug: `imovel-${codigo.toLowerCase()}`,
      titulo: extra.titulo || `${tipo} no Parque Taquaral`,
      resumo: extra.resumo || 'Um imóvel com a ficha conferida e fotos da carteira da imobiliária.',
      capa: { foto: fotos[0], alt: 'Fachada' },
      automatica: !!extra.automatica,
    },
  };
}

const lista = [];
let fid = 1000;
const fotos = (n) => Array.from({ length: n }, () => ++fid);
// Signature (3) + alto valor (3) + vendas comuns (40) + locações (10) + lixo (poucas fotos, demo, absurdo)
for (let i = 1; i <= 3; i++) lista.push(item(`SG900${i}`, 'Casa em condomínio', 12000000 + i * 500000, fotos(8), { suites: 4, quartos: 5, area_util: 620, bairro: 'Nova Campinas', lazer: 'piscina e quadra', titulo: `Residência Signature ${i} na Nova Campinas` }));
for (let i = 1; i <= 3; i++) lista.push(item(`CA91${i}`, 'Casa', 3500000 + i * 100000, fotos(7), { bairro: 'Jardim América', area_util: 320 }));
const longo = 'A casa foi pensada para a convivência da família, com estar integrado, cozinha aparelhada e suíte principal com closet. ' + 'Ambientes internos e externos se comunicam com naturalidade. '.repeat(20) + 'O projeto ainda prevê estar íntimo, escritório, área gourmet e jardim com piscina em todas as';
for (let i = 1; i <= 40; i++) lista.push(item(`CA92${String(i).padStart(2, '0')}`, i % 3 ? 'Casa' : 'Apartamento', 700000 + i * 15000, fotos(5), { bairro: i % 2 ? 'Taquaral' : 'Cambui', quartos: 2 + (i % 3), descricao: i === 1 ? longo : '' }));
for (let i = 1; i <= 10; i++) lista.push(item(`AP93${i}`, 'Apartamento', 3500 + i * 100, fotos(5), { finalidade: 'locacao', bairro: 'Centro', quartos: 2 }));
lista.push(item('DM0001', 'Casa', 900000, fotos(6), { origem: 'radar-demo' }));
lista.push(item('XX0001', 'Casa', 80, fotos(6)));
lista.push(item('FT0001', 'Casa', 800000, fotos(1)));

const edicao = montarEdicao(lista, [], new Date(2026, 11, 6));
assert.equal(edicao.edicao, 'Edição de dezembro de 2026');
assert.equal(edicao.paginas, 50);
assert.equal(edicao.destaques.length, N_DESTAQUES);
assert.equal(edicao.simples.length, N_SIMPLES);
assert.equal(edicao.imoveis.length, N_DESTAQUES + N_SIMPLES);
assert.ok(edicao.destaques.every((d) => d.destaque && d.fotos.length >= 4), 'destaques com fotos suficientes');
assert.ok(edicao.imoveis[0].signature, 'Signature abre a edição');
assert.ok(edicao.destaques.some((d) => d.signature), 'Signature entre os destaques');
const nLoc = edicao.imoveis.filter((i) => i.locacao).length;
assert.ok(nLoc >= 4 && nLoc <= 8, `locação na mistura (${nLoc})`);
assert.ok(!edicao.imoveis.some((i) => i.codigo === 'DM0001' || i.codigo === 'XX0001' || i.codigo === 'FT0001'), 'fora: demo, preço absurdo, poucas fotos');
for (const im of edicao.imoveis) {
  const n = contaPalavras(im.texto);
  assert.ok(n >= 80 && n <= 150, `${im.codigo} tem ${n} palavras`);
  assert.ok(!/Rua Secreta|88887777|19988887777/.test(im.texto), 'texto limpo');
  assert.ok(!/\beste casa\b/i.test(im.texto), 'concordância: esta casa');
  assert.ok(!/\b(as|os|de|do|da|e|com|para|em|no|na)\.$/i.test(im.texto.trim()), `texto não corta no meio: ${im.codigo} …${im.texto.slice(-40)}`);
}
assert.ok(edicao.imoveis.some((i) => /\besta casa\b/i.test(i.texto)), 'usa esta casa');
assert.ok(edicao.destaques[0].preco.oculto, 'valor da Signature oculto');
assert.ok(!/12\.000\.000|12500000/.test(edicao.destaques[0].preco.texto));
console.log(`ok · edição: ${edicao.imoveis.length} imóveis, ${edicao.destaques.length} destaques, Signature na frente`);
console.log('   destaques:', edicao.destaques.map((d) => d.codigo).join(', '));

const contato = contatoOficial();
assert.ok(contato.telefoneFmt.includes('98375-1535'));
assert.ok(!String(contato.telefoneFmt).includes('88887777'));
assert.ok(contato.endereco && contato.endereco.includes('13049-900') && contato.endereco.includes('Sala 220'));
console.log('ok · contato oficial da HOUSE');

const buffersFotos = new Map();
for (let i = 1001; i <= fid; i++) buffersFotos.set(String(i), jpg);

(async () => {
  const buf = await gerarPdf(edicao, {
    base: 'https://house.corretordofuturo.app',
    buffersFotos,
    contato,
    logo: null,
  });
  assert.equal(buf.slice(0, 5).toString(), '%PDF-');
  assert.ok(buf.length < 25 * 1024 * 1024, `tamanho ${buf.length}`);
  const paginas = contarPaginas(buf);
  assert.equal(paginas, PAGINAS_EDICAO, `páginas ${paginas}`);
  const tmp = path.join(os.tmpdir(), 'revista-v2-teste.pdf');
  fs.writeFileSync(tmp, buf);
  const info = spawnSync('pdfinfo', [tmp], { encoding: 'utf8' });
  assert.match(info.stdout, /Pages:\s+50/);
  const txt = spawnSync('pdftotext', ['-layout', tmp, '-'], { encoding: 'utf8' });
  const corpo = (txt.status === 0 ? txt.stdout : buf.toString('latin1'));
  assert.ok(/Revista/i.test(corpo) && /dezembro de 2026/i.test(corpo));
  assert.ok(/House Gestão Imobiliária/.test(corpo));
  assert.ok(/47917-J/.test(corpo) && /98375-1535/.test(corpo));
  assert.ok(/Ant[oô]nio\s+Artioli/.test(corpo) && /Sala 220/.test(corpo) && /13049-900/.test(corpo));
  assert.ok(edicao.destaques.every((d) => corpo.includes(d.codigo)));
  assert.ok(/house\.corretordofuturo\.app\/imoveis\//.test(corpo));
  assert.ok(!/Rua Secreta/.test(corpo) && !/88887777/.test(corpo));
  assert.ok(!/R\$ 12\.\d{3}\.\d{3}/.test(corpo), 'valor da Signature não vaza no PDF');
  console.log(`ok · PDF: 50 páginas, ${(buf.length / 1024).toFixed(0)} KB, conteúdo conferido`);

  const PASTA = path.join(require('../src/config').DATA_DIR, 'teste-revista-v2');
  fs.mkdirSync(PASTA, { recursive: true });
  const { run } = require('../src/db');
  const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,area_total,valor,descricao)
    VALUES('CA9001','Casa em condomínio','publicado','Rua Secreta','77','Jardim Exemplo','Campinas','SP',3,3,2,240,450,1890000,'Descrição')`).lastInsertRowid);
  for (const f of [9101, 9102, 9103, 9104, 9105]) {
    fs.writeFileSync(path.join(PASTA, `f${f}.jpg`), jpg);
    run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', f, id, 'Fotos', `f${f}.jpg`, 'image/jpeg', jpg.length, `teste-revista-v2/f${f}.jpg`);
  }
  const modelo = JSON.parse(fs.readFileSync(path.join(__dirname, 'portal-exemplo.json'), 'utf8'));
  const pagina = { ...modelo, versao: 'qualquer', publicadoEm: new Date(Date.now() - 3600e3).toISOString() };
  await new Promise((resolve, reject) => {
    const ramo = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      const corpo = u === '/indice.json'
        ? { paginas: [{ codigo: pagina.codigo, slug: pagina.slug, titulo: pagina.titulo, resumo: pagina.resumo, capa: pagina.capa, versao: pagina.versao, publicadoEm: pagina.publicadoEm }] }
        : u === '/paginas/CA9001.json' ? pagina : null;
      if (!corpo) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(corpo));
    }).listen(0, async () => {
      try {
        process.env.PORTAL_CONTEUDO_URL = `http://127.0.0.1:${ramo.address().port}`;
        process.env.BLOG_DIARIO_URL = `http://127.0.0.1:${ramo.address().port}/blog`;
        require('../src/portal/fonte').limparCache();
        const app = require('../server');
        const srv = app.listen(0);
        const url = `http://127.0.0.1:${srv.address().port}`;
        const rev = await fetch(url + '/imoveis/revista');
        const html = await rev.text();
        assert.equal(rev.status, 200);
        assert.ok(html.includes('Baixar revista em PDF') && html.includes('href="/imoveis/revista.pdf"'));
        assert.ok(html.includes('Destaques da edição') || html.includes('Carta da edição'));
        assert.ok(!html.includes('Rua Secreta'));
        console.log('ok · página da revista redesenhada, com o botão de PDF');
        const pdf = await fetch(url + '/imoveis/revista.pdf');
        const bin = Buffer.from(await pdf.arrayBuffer());
        assert.equal(pdf.status, 200);
        assert.match(pdf.headers.get('content-type') || '', /pdf/i);
        assert.ok(bin.slice(0, 5).toString() === '%PDF-');
        assert.equal(contarPaginas(bin), 50);
        console.log(`ok · GET /imoveis/revista.pdf (${(bin.length / 1024).toFixed(0)} KB, 50 páginas)`);
        const cron = await fetch(url + '/cron/revista-pdf');
        assert.equal(cron.status, 401);
        console.log('ok · cron da revista exige o segredo');
        srv.close(); ramo.close(); resolve();
      } catch (e) { try { ramo.close(); } catch {} reject(e); }
    });
  });
  console.log('\nRevista v2 OK');
})().catch((e) => { console.error(e); process.exit(1); });
