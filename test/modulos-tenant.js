// Módulo Caixa por imobiliária e rodapé/responsável configuráveis.
// Padrão = Caixa ligado e rodapé "Thiago Herrera · telefone". MODULO_CAIXA=0
// (ou config modulo_caixa) esconde portal, painel, sitemap, llms e blog público;
// as redes continuam lendo a matéria. Rodapé rico só com RODAPE_NOME.
//   node test/modulos-tenant.js
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-modulos-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'm'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.WHATSAPP_CLIENTE = '19983751535';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
delete process.env.DATABASE_URL;
delete process.env.MODULO_CAIXA;
delete process.env.RODAPE_NOME;
delete process.env.PLATAFORMA_RESPONSAVEL;
delete process.env.PLATAFORMA_RAZAO_SOCIAL;
delete process.env.CLIENTE_CNPJ;
delete process.env.CLIENTE_CRECI;
delete process.env.BLOG_CRECI;

const app = require('../server');
const { run, setConfig } = require('../src/db');
const tenant = require('../src/tenant');
const diario = require('../src/blog/diario');
const vitrine = require('../src/portal/vitrine');

const { ENDERECO_DO_BANCO } = require('../src/blog/categorias');
const baseArt = JSON.parse(fs.readFileSync(path.join(__dirname, 'blog-exemplo.json'), 'utf8'));
function gravar(slug, extra) {
  const artigo = {
    ...baseArt, ...extra, slug,
    publicadoEm: new Date(Date.now() - 3600e3).toISOString(),
    capa: { ...baseArt.capa, src: `${ENDERECO_DO_BANCO}/capas/${slug}-0123abcd.jpg` },
  };
  run('INSERT INTO blog_materias(slug, titulo, categoria, publicado_em, conteudo) VALUES (?,?,?,?,?)',
    slug, artigo.titulo, artigo.categoria, artigo.publicadoEm, JSON.stringify(artigo));
}
gravar('biofilia-em-casa-como-trazer-natureza-para-dentro', {});
gravar('desconto-imoveis-caixa-campinas', {
  titulo: 'Quanto desconto a Caixa realmente dá na região',
  etiquetas: ['imóveis da Caixa', 'leilão', 'Campinas'],
  categoria: 'campinas',
});
diario.limparCache();

const CAIXA = 'desconto-imoveis-caixa-campinas';
const NORMAL = 'biofilia-em-casa-como-trazer-natureza-para-dentro';
const HOUSE = 'House Gestão Imobiliária · CRECI 47917-J · CNPJ 57.637.658/0001-26 · <a href="tel:+5519983751535">(19) 98375-1535</a>';

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async (p) => {
    const r = await fetch(base + p, { redirect: 'manual' });
    return { s: r.status, t: await r.text() };
  };
  const oc = { total: 12, maiorDesconto: 40, financiam: 3 };

  assert.equal(tenant.moduloCaixaLigado(), true);
  let home = await get('/imoveis');
  assert.equal(home.s, 200);
  assert.ok(home.t.includes('>Oportunidades Caixa</a>'), 'menu público com a Caixa');
  assert.ok(home.t.includes('Thiago Herrera ·'), 'rodapé padrão');
  assert.ok(!home.t.includes('CNPJ 57.637.658/0001-26'), 'config ainda não entra no rodapé padrão');
  assert.equal((await get('/oportunidades')).s, 200);
  assert.equal((await get('/api/caixa')).s, 401, 'Caixa ligada continua exigindo login');
  let marca = await get('/marca.js');
  assert.ok(/"caixa":true/.test(marca.t), marca.t);
  let blog = await get('/blog');
  assert.ok(blog.t.includes(`/blog/${CAIXA}`), 'blog público lista a matéria da Caixa');
  assert.ok(blog.t.includes(`/blog/${NORMAL}`));
  let mapa = await get('/sitemap.xml');
  assert.ok(mapa.t.includes(`/blog/${CAIXA}`) && mapa.t.includes(`/blog/${NORMAL}`));
  let llms = await get('/llms.txt');
  assert.ok(llms.t.includes(`/blog/${CAIXA}`) && llms.t.includes(`/blog/${NORMAL}`));
  assert.ok(vitrine.corpo({ oc }).includes('href="/oportunidades"'), 'widget da home');
  const redes = await require('../src/social/conteudo').blog();
  assert.ok(redes.some((a) => a.slug === CAIXA), 'redes leem a matéria da Caixa');
  let priv = await get('/privacidade');
  assert.ok(priv.t.includes('Thiago Herrera'), 'LGPD no padrão');
  console.log('ok · padrão: Caixa no ar, rodapé Thiago Herrera, LGPD Thiago Herrera');

  setConfig('cnpj', '57.637.658/0001-26');
  setConfig('creci', '47917-J');
  setConfig('whatsapp', '19983751535');
  home = await get('/imoveis');
  assert.ok(home.t.includes('Thiago Herrera ·'), 'chaves da house sem RODAPE_NOME não trocam o rodapé');
  assert.ok(!home.t.includes('House Gestão Imobiliária'));

  process.env.RODAPE_NOME = 'House Gestão Imobiliária';
  delete process.env.WHATSAPP_CLIENTE;
  home = await get('/imoveis');
  assert.ok(home.t.includes(HOUSE), home.t.slice(home.t.indexOf('p-rodape-tel'), home.t.indexOf('p-rodape-tel') + 400));
  assert.ok(!home.t.includes('Thiago Herrera'), 'rodapé configurado não deixa o nome antigo');
  delete process.env.RODAPE_NOME;
  setConfig('rodape_nome', 'House Gestão Imobiliária');
  home = await get('/imoveis');
  assert.ok(home.t.includes(HOUSE), 'rodape_nome na config equivale à env');
  setConfig('rodape_nome', null);
  process.env.WHATSAPP_CLIENTE = '19983751535';
  console.log('ok · rodapé da house sai de RODAPE_NOME + config cnpj/creci/whatsapp');

  setConfig('plataforma_responsavel', 'Marina Costa');
  priv = await get('/privacidade');
  assert.ok(priv.t.includes('Marina Costa'), 'responsável da config entra na LGPD');
  assert.ok(!priv.t.includes('Thiago Herrera, responsável'), priv.t.includes('Thiago') ? 'ainda cita Thiago' : 'ok');
  process.env.PLATAFORMA_RESPONSAVEL = 'Env Responsavel';
  priv = await get('/privacidade');
  assert.ok(priv.t.includes('Env Responsavel') && !priv.t.includes('Marina Costa'), 'env ganha da config');
  delete process.env.PLATAFORMA_RESPONSAVEL;
  setConfig('plataforma_responsavel', null);
  priv = await get('/privacidade');
  assert.ok(priv.t.includes('Thiago Herrera'), 'sem valor, volta o padrão');
  home = await get('/imoveis');
  assert.ok(home.t.includes('Thiago Herrera ·'), 'trocar o responsável da LGPD não mexe no rodapé padrão');
  console.log('ok · PLATAFORMA_RESPONSAVEL por tenant, padrão intacto');

  process.env.MODULO_CAIXA = '0';
  assert.equal(tenant.moduloCaixaLigado(), false);
  for (const p of ['/oportunidades', '/oportunidades/8444431067520', '/oportunidades/8444431067520/foto']) {
    const r = await get(p);
    assert.equal(r.s, 404, p);
    assert.ok(!r.t.includes('>Oportunidades Caixa</a>'), p);
  }
  home = await get('/imoveis');
  assert.equal(home.s, 200);
  assert.ok(!home.t.includes('Oportunidades Caixa') && !home.t.includes('href="/oportunidades"'), 'home sem menu nem widget');
  assert.ok(!home.t.includes(`/blog/${CAIXA}`) && home.t.includes(`/blog/${NORMAL}`), 'vitrine do blog na home');
  assert.ok(!vitrine.corpo({ oc, doBlog: [{ slug: CAIXA, titulo: 'Caixa', resumo: 'imóveis da Caixa', etiquetas: ['imóveis da Caixa'], capa: { src: '/x' } }] }).includes('/oportunidades'));
  blog = await get('/blog');
  assert.ok(!blog.t.includes(CAIXA) && blog.t.includes(NORMAL));
  assert.equal((await get(`/blog/${CAIXA}`)).s, 404);
  assert.equal((await get(`/blog/${NORMAL}`)).s, 200);
  mapa = await get('/sitemap.xml');
  assert.ok(!mapa.t.includes(CAIXA) && mapa.t.includes(NORMAL) && !mapa.t.includes('/oportunidades'));
  llms = await get('/llms.txt');
  assert.ok(!llms.t.includes(CAIXA) && llms.t.includes(NORMAL) && !llms.t.includes('/oportunidades'));
  const rss = await get('/blog/rss.xml');
  assert.ok(!rss.t.includes(CAIXA) && rss.t.includes(NORMAL));
  marca = await get('/marca.js');
  assert.ok(/"caixa":false/.test(marca.t), marca.t);
  assert.equal((await get('/api/caixa')).s, 404);
  assert.equal((await get('/api/caixa/opcoes')).s, 404);
  assert.equal((await get('/api/caixa/8444431067520/foto')).s, 404);
  assert.equal((await get('/api/social')).s, 401, 'redes seguem no ar');
  const links = await get('/links');
  assert.equal(links.s, 200);
  assert.ok(links.t.includes('Nas redes') && !links.t.includes('Oportunidades Caixa'));
  const redesOff = await require('../src/social/conteudo').blog();
  assert.ok(redesOff.some((a) => a.slug === CAIXA), 'postagem da matéria da Caixa continua disponível');
  const menu = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.ok(menu.includes("item[0] !== '#/caixa' || MARCA.caixa !== false"));
  assert.ok(menu.includes("p[0] === 'caixa' && MARCA.caixa === false"));
  console.log('ok · MODULO_CAIXA=0 esconde portal, painel, sitemap, llms e blog; redes continuam');

  delete process.env.MODULO_CAIXA;
  setConfig('modulo_caixa', '0');
  assert.equal(tenant.moduloCaixaLigado(), false);
  assert.equal((await get('/oportunidades')).s, 404, 'config modulo_caixa=0 desliga');
  setConfig('modulo_caixa', '1');
  assert.equal(tenant.moduloCaixaLigado(), true);
  assert.equal((await get('/oportunidades')).s, 200, 'config 1 liga de novo');
  process.env.MODULO_CAIXA = '0';
  assert.equal(tenant.moduloCaixaLigado(), false, 'env desliga mesmo com config ligada');
  delete process.env.MODULO_CAIXA;
  setConfig('modulo_caixa', null);
  assert.equal(tenant.moduloCaixaLigado(), true);
  assert.ok((await get('/imoveis')).t.includes('>Oportunidades Caixa</a>'));
  console.log('ok · env e config.modulo_caixa, com a env na frente');

  srv.close();
  console.log('\nMódulos do tenant: tudo certo.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
