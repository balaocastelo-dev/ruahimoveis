// Gera a revista em PDF a partir de uma edição montada (sem servidor e sem rede).
//   node test/revista-pdf.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmpDb = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-revista-pdf-'));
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
delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;

const { montarEdicao, ehSignature } = require('../src/portal/revista');
const { gerarPdf, contatoOficial, contarPaginas } = require('../src/portal/revista-pdf');

const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA3/9k=', 'base64');

function item(codigo, tipo, valor, fotos, pagina = {}) {
  return {
    imovel: {
      codigo, tipo, valor, fotos,
      bairro: 'Parque Taquaral', cidade: 'Campinas', uf: 'SP',
      quartos: 3, suites: 1, vagas: 2, area_util: 180,
      finalidade: 'venda', origem: null,
      corretor: { nome: 'Corretor Teste', telefone: '19988887777' },
      logradouro: 'Rua Secreta', numero: '77',
    },
    pagina: {
      slug: `imovel-${codigo.toLowerCase()}`,
      titulo: `${tipo} no Parque Taquaral`,
      resumo: 'Um imóvel da edição, com varanda e jardim.',
      capa: { foto: fotos[0], alt: 'Fachada' },
      ...pagina,
    },
  };
}

const lista = [
  item('CA9001', 'Casa', 1890000, [101, 102]),
  item('CA9002', 'Casa em condomínio', 2100000, [103, 104, 105]),
  item('CA9003', 'Sobrado', 1500000, [106]),
  item('AP9001', 'Apartamento', 890000, [201, 202]),
  item('AP9002', 'Cobertura', 1200000, [203]),
  item('ST9001', 'Studio', 350000, [301]),
  item('TE9001', 'Terreno', 600000, [401]),
  item('SG9001', 'Casa em condomínio', 12500000, [501]),
];

const edicao = montarEdicao(lista, [
  { titulo: 'Morar perto da árvore', slug: 'morar-perto', resumo: 'Um texto do blog sobre a casa e o jardim.', categoria: 'casa' },
], new Date(2026, 11, 6));

assert.equal(edicao.edicao, 'Edição de dezembro de 2026');
assert.equal(edicao.chave, '2026-12');
assert.equal(edicao.arquivo, 'revista-house-dezembro-2026');
assert.ok(!edicao.destaques.some((x) => x.imovel.codigo === 'SG9001'), 'Signature fora da revista');
assert.ok(ehSignature(lista[7].imovel));
assert.ok(edicao.caps.length >= 3);
assert.ok(edicao.capa && edicao.capa.pagina);
console.log('ok · edição: mesma regra da página, sem Signature');

const contato = contatoOficial();
assert.equal(contato.creci, '47917-J');
assert.ok(contato.telefoneFmt.includes('98375-1535'));
assert.ok(!String(contato.telefoneFmt).includes('88887777'));
console.log('ok · contato oficial da HOUSE, sem telefone de corretor');

const buffersFotos = new Map();
for (const id of [101, 102, 103, 104, 105, 106, 201, 202, 203, 301, 401]) buffersFotos.set(String(id), jpg);

(async () => {
  const buf = await gerarPdf(edicao, {
    base: 'https://house.corretordofuturo.app',
    buffersFotos,
    contato,
    logo: null,
  });
  assert.ok(buf.slice(0, 5).toString() === '%PDF-', 'começa com %PDF-');
  assert.ok(buf.length < 15 * 1024 * 1024, `tamanho ${buf.length}`);
  assert.ok(buf.length > 8000, 'PDF pequeno demais');
  const paginas = contarPaginas(buf);
  assert.ok(paginas >= 8, `páginas ${paginas}`);
  console.log(`ok · PDF gerado: ${paginas} páginas, ${(buf.length / 1024).toFixed(0)} KB`);

  const tmp = path.join(os.tmpdir(), 'revista-teste.pdf');
  fs.writeFileSync(tmp, buf);
  const txt = spawnSync('pdftotext', ['-layout', tmp, '-'], { encoding: 'utf8' });
  const corpo = (txt.status === 0 ? txt.stdout : buf.toString('latin1'));
  assert.ok(/Revista/i.test(corpo), 'título Revista');
  assert.ok(/dezembro de 2026/i.test(corpo), 'edição');
  assert.ok(/House Gestão Imobiliária/.test(corpo), 'nome da HOUSE');
  assert.ok(/47917-J/.test(corpo), 'CRECI público');
  assert.ok(/57\.637\.658/.test(corpo), 'CNPJ público');
  assert.ok(/98375-1535/.test(corpo), 'telefone oficial');
  assert.ok(/CA9001/.test(corpo) && /AP9001/.test(corpo), 'códigos dos imóveis');
  assert.ok(/Parque Taquaral/.test(corpo), 'bairro');
  assert.ok(/house\.corretordofuturo\.app\/imoveis\//.test(corpo), 'link da ficha');
  assert.ok(!/Rua Secreta/.test(corpo), 'sem endereço');
  assert.ok(!/88887777/.test(corpo) && !/19988887777/.test(corpo), 'sem telefone de corretor/proprietário');
  console.log('ok · conteúdo: fotos/preço/bairro/código/contato oficial, sem dados privados');

  // ---- HTTP: botão na página, download do PDF e cron protegido
  const http = require('http');
  const { run } = require('../src/db');
  const PASTA = path.join(require('../src/config').DATA_DIR, 'teste-revista-pdf');
  fs.mkdirSync(PASTA, { recursive: true });
  const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,area_total,valor,descricao)
    VALUES('CA9001','Casa em condomínio','publicado','Rua Secreta','77','Jardim Exemplo','Campinas','SP',3,3,2,240,450,1890000,'Descrição')`).lastInsertRowid);
  fs.writeFileSync(path.join(PASTA, 'f9101.jpg'), jpg);
  run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', 9101, id, 'Fotos', 'f9101.jpg', 'image/jpeg', jpg.length, 'teste-revista-pdf/f9101.jpg');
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
        assert.ok(html.includes('Baixar revista em PDF') && html.includes('href="/imoveis/revista.pdf"'), 'botão visível');
        assert.ok(html.includes('A casa que respira') && html.includes(pagina.titulo.slice(0, 20)), 'ensaio + imóvel');
        assert.ok(!html.includes('Rua Secreta'), 'sem endereço na página');
        console.log('ok · página da revista tem o botão Baixar revista em PDF');
        const pdf = await fetch(url + '/imoveis/revista.pdf');
        const bin = Buffer.from(await pdf.arrayBuffer());
        assert.equal(pdf.status, 200);
        assert.match(pdf.headers.get('content-type') || '', /pdf/i);
        assert.match(pdf.headers.get('content-disposition') || '', /attachment; filename="revista-house-/);
        assert.ok(bin.slice(0, 5).toString() === '%PDF-');
        assert.ok(bin.length < 15 * 1024 * 1024);
        console.log(`ok · GET /imoveis/revista.pdf (${(bin.length / 1024).toFixed(0)} KB, origem ${pdf.headers.get('x-revista-origem') || '?'})`);
        const cron = await fetch(url + '/cron/revista-pdf');
        assert.equal(cron.status, 401);
        process.env.CRON_SECRET = 'segredo-revista-teste';
        const cron2 = await fetch(url + '/cron/revista-pdf', { headers: { Authorization: 'Bearer errado' } });
        assert.equal(cron2.status, 401);
        console.log('ok · cron da revista exige o segredo');
        srv.close();
        ramo.close();
        resolve();
      } catch (e) {
        try { ramo.close(); } catch {}
        reject(e);
      }
    });
  });

  console.log('\nRevista PDF OK');
})().catch((e) => { console.error(e); process.exit(1); });
