// Signature e Favoritos por imobiliária. Padrão = Signature a partir de R$ 10
// milhões com valor reservado ao Clube, e Favoritos ligados. SIGNATURE_LIMITE,
// SIGNATURE_OCULTAR_VALOR=0 e MODULO_FAVORITOS=0 (ou as chaves em config)
// mudam só aquele tenant. Env preenchida ganha da config.
//   node test/modulo-signature-favoritos.js
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-sigfav-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 's'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.DATABASE_URL = '';
process.env.PLATAFORMA_DATABASE_URL = '';
delete process.env.SIGNATURE_LIMITE;
delete process.env.SIGNATURE_OCULTAR_VALOR;
delete process.env.MODULO_FAVORITOS;
process.env.SIGNATURE_LIMITE = '';
process.env.SIGNATURE_OCULTAR_VALOR = '';
process.env.MODULO_FAVORITOS = '';

const cfg = require('../src/config');
const { run, setConfig } = require('../src/db');
const tenant = require('../src/tenant');
const paginas = require('../src/portal/paginas');
const app = require('../server');

const PASTA = path.join(cfg.DATA_DIR, 'teste-sigfav');
fs.mkdirSync(PASTA, { recursive: true });
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/xAAUAAEAAAAAAAAAAAAAAAAAAAAD/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA3/9k=', 'base64');
function imovel(codigo, tipo, valor, fotos) {
  const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,area_total,valor,descricao)
    VALUES(?,?,'publicado','Rua Alta','10','Swiss Park','Campinas','SP',4,3,3,300,500,?,?)`, codigo, tipo, valor, `Descrição ${codigo}`).lastInsertRowid);
  for (const f of fotos) {
    fs.writeFileSync(path.join(PASTA, `f${f}.jpg`), jpg);
    run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', f, id, 'Fotos', `f${f}.jpg`, 'image/jpeg', jpg.length, `teste-sigfav/f${f}.jpg`);
  }
  return id;
}
imovel('CA8101', 'Casa em condomínio', 1850000, [8101, 8102, 8103]);
imovel('CA8102', 'Casa em condomínio', 12500000, [8201, 8202, 8203, 8204]);
imovel('TE8103', 'Terreno', 2200000, [8301]);

const cartao = () => paginas.cartao({
  imovel: { codigo: 'CA8101', tipo: 'Casa', bairro: 'Swiss Park', cidade: 'Campinas', fotos: [8101], valor: 1850000 },
  pagina: { slug: 'casa-teste', titulo: 'Casa teste', resumo: '', capa: { foto: 8101, alt: 'Casa' } },
});

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async (p) => {
    const r = await fetch(base + p, { redirect: 'manual' });
    return { s: r.status, t: await r.text(), h: r.headers };
  };

  try {
    assert.equal(tenant.moduloFavoritosLigado(), true);
    assert.equal(tenant.signatureLimite(), 10000000);
    assert.equal(tenant.signatureOcultarValor(), true);
    assert.equal(tenant.signatureLimitePorExtenso(), 'R$ 10 milhões');

    let fav = await get('/imoveis/favoritos');
    assert.equal(fav.s, 200);
    assert.ok(fav.t.includes('Seus favoritos'));

    let sig = await get('/imoveis/signature');
    assert.equal(sig.s, 200);
    assert.ok(sig.t.includes('href="/imoveis/favoritos"'), 'menu com Favoritos');
    assert.ok(sig.t.includes('/imoveis/foto/8201'));
    assert.ok(!sig.t.includes('12.500.000') && !sig.t.includes('1.850.000') && !sig.t.includes('2.200.000'), 'valores fechados no padrão');
    assert.ok(!sig.t.includes('CA8101') && !sig.t.includes('/imoveis/foto/8101'), 'abaixo de R$ 10 mi fica fora');
    assert.ok(sig.t.includes('data-clube'));
    assert.ok(cartao().includes('data-fav="CA8101"'), 'coração no cartão');
    console.log('ok · padrão: Signature a partir de R$ 10 mi sem valor, Favoritos no ar');

    process.env.MODULO_FAVORITOS = '0';
    assert.equal(tenant.moduloFavoritosLigado(), false);
    fav = await get('/imoveis/favoritos');
    assert.equal(fav.s, 404);
    sig = await get('/imoveis/signature');
    assert.ok(!sig.t.includes('href="/imoveis/favoritos"') && !sig.t.includes('>Favoritos'), 'menu sem Favoritos');
    assert.ok(!cartao().includes('data-fav='), 'sem coração no cartão');
    console.log('ok · MODULO_FAVORITOS=0: página 404, some o menu e os corações');

    process.env.MODULO_FAVORITOS = '';
    setConfig('modulo_favoritos', '0');
    assert.equal(tenant.moduloFavoritosLigado(), false);
    assert.equal((await get('/imoveis/favoritos')).s, 404);
    process.env.MODULO_FAVORITOS = '1';
    assert.equal(tenant.moduloFavoritosLigado(), true, 'env ligada ganha da config desligada');
    assert.equal((await get('/imoveis/favoritos')).s, 200);
    process.env.MODULO_FAVORITOS = '';
    setConfig('modulo_favoritos', null);
    assert.equal(tenant.moduloFavoritosLigado(), true);
    console.log('ok · config modulo_favoritos, com a env na frente');

    process.env.SIGNATURE_LIMITE = '1000000';
    process.env.SIGNATURE_OCULTAR_VALOR = '0';
    assert.equal(tenant.signatureLimite(), 1000000);
    assert.equal(tenant.signatureOcultarValor(), false);
    assert.equal(tenant.signatureLimitePorExtenso(), 'R$ 1 milhão');
    sig = await get('/imoveis/signature');
    assert.equal(sig.s, 200);
    assert.ok(sig.t.includes('R$ 1.850.000') && sig.t.includes('R$ 12.500.000') && sig.t.includes('R$ 2.200.000'), 'valores à vista acima de R$ 1 mi');
    assert.ok(sig.t.includes('/imoveis/signature/ca8101') && sig.t.includes('/imoveis/signature/te8103'));
    assert.ok(sig.t.includes('/imoveis/foto/8101') && sig.t.includes('/imoveis/foto/8301'), 'fotos também nos que não são residência');
    assert.ok(!sig.t.includes('data-clube') && !sig.t.includes('Reservado aos membros'), 'sem clube quando o valor é público');
    assert.ok(sig.t.includes('acima de R$ 1 milhão') && sig.t.includes('Os valores aparecem em cada imóvel'));
    const um = await get('/imoveis/signature/ca8101');
    assert.equal(um.s, 200);
    assert.ok(um.t.includes('R$ 1.850.000') && um.t.includes('data-interesse') && !um.t.includes('data-clube'));
    console.log('ok · limite R$ 1 mi e valor visível: lista, preço e visita sem clube');

    process.env.SIGNATURE_LIMITE = '';
    process.env.SIGNATURE_OCULTAR_VALOR = '';
    setConfig('signature_limite', '1000000');
    setConfig('signature_ocultar_valor', '0');
    assert.equal(tenant.signatureLimite(), 1000000);
    assert.equal(tenant.signatureOcultarValor(), false);
    assert.ok((await get('/imoveis/signature')).t.includes('R$ 1.850.000'));
    process.env.SIGNATURE_LIMITE = '10000000';
    process.env.SIGNATURE_OCULTAR_VALOR = '1';
    assert.equal(tenant.signatureLimite(), 10000000, 'env ganha da config no limite');
    assert.equal(tenant.signatureOcultarValor(), true, 'env ganha da config no valor');
    sig = await get('/imoveis/signature');
    assert.ok(!sig.t.includes('1.850.000') && !sig.t.includes('12.500.000') && sig.t.includes('data-clube'));
    process.env.SIGNATURE_LIMITE = '';
    process.env.SIGNATURE_OCULTAR_VALOR = '';
    setConfig('signature_limite', null);
    setConfig('signature_ocultar_valor', null);
    assert.equal(tenant.signatureLimite(), 10000000);
    assert.equal(tenant.signatureOcultarValor(), true);
    console.log('ok · config signature_limite e signature_ocultar_valor, com a env na frente');

    console.log('\nSignature e Favoritos OK');
  } finally { srv.close(); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
