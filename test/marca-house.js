// Identidade do tenant House Gestão Imobiliária: tema, logo embutido, og e hero.
//   node test/marca-house.js
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const sharp = require('sharp');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-marca-house-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.BLOG_DIARIO = 'false';
process.env.TEMA = 'house';
process.env.CLIENTE_NOME = 'House';
process.env.EMPRESA = 'House Gestão Imobiliária';
delete process.env.DATABASE_URL;
delete process.env.PORTAL_FUNDO;

const pasta = path.join(__dirname, '..', 'public', 'temas', 'house');
for (const arq of ['tema.css', 'logo.svg', 'logo.png', 'logo-claro.svg', 'logo-claro.png', 'icone.svg', 'icone.png', 'icone-claro.svg', 'icone-claro.png', 'favicon.ico', 'og.png', 'hero-1920.jpg']) {
  assert.ok(fs.existsSync(path.join(pasta, arq)), arq);
}

const css = fs.readFileSync(path.join(pasta, 'tema.css'), 'utf8');
assert.ok(css.includes('family=Archivo'), 'tema precisa carregar a fonte Archivo');
assert.ok(css.includes('#F4682B'), 'laranja da marca');
assert.ok(css.includes('#FB7C35'), 'laranja de fundo');
assert.ok(css.includes('#EAEEF1'), 'cinza claro');
assert.ok(css.includes('#1A1C1E'), 'grafite');

for (const nome of ['logo.svg', 'logo-claro.svg', 'icone.svg', 'icone-claro.svg']) {
  const svg = fs.readFileSync(path.join(pasta, nome), 'utf8');
  assert.ok(svg.includes('data:image/png;base64,'), `${nome} precisa trazer o PNG dentro do SVG`);
  assert.ok(!/href="[^d]/.test(svg) && !/href="logo\.png"/.test(svg) && !/href="icone\.png"/.test(svg), `${nome} com arquivo externo some dentro de <img>`);
  assert.ok(!/<text[\s>]/.test(svg), `${nome} não pode depender de fonte`);
}
const logo = fs.readFileSync(path.join(pasta, 'logo.svg'), 'utf8');
assert.ok(logo.includes('aria-label="House Gestão Imobiliária"'), logo.slice(0, 200));

(async () => {
  const og = await sharp(path.join(pasta, 'og.png')).metadata();
  assert.equal(og.width, 1200);
  assert.equal(og.height, 630);
  console.log('ok · arquivos do tema, Archivo, cores, SVG com PNG embutido, og 1200×630');

  const { FUNDOS, SEQUENCIA, fundoAgora, indiceCapaHouse } = require('../src/portal/fundos');
  assert.equal(SEQUENCIA.includes('house'), false, 'o hero da House não entra na rotação');
  const fundo = fundoAgora('', 'House');
  assert.equal(fundo.id, 'house');
  const nn = String(indiceCapaHouse() + 1).padStart(2, '0');
  assert.ok(fundo.src.includes(`/temas/house/capa/capa-${nn}.jpg`), fundo.src);
  assert.ok(FUNDOS.house.propria);
  assert.ok(FUNDOS.house.src.includes('hero-1920.jpg'), 'laranja segue como fallback do tema');

  const paginas = require('../src/portal/paginas');
  const req = { path: '/imoveis', query: {}, protocol: 'https', get: () => 'house.corretordofuturo.app', hostname: 'localhost' };
  const home = paginas.casca(req, { titulo: 'Home', descricao: 'Lista', caminho: '/imoveis', corpo: '<p>lista</p>' });
  assert.ok(home.includes('/temas/house/logo.svg'));
  assert.ok(home.includes('/temas/house/tema.css'));
  assert.ok(home.includes('/temas/house/og.png'));
  assert.ok(home.includes('content="1200"'));
  assert.ok(home.includes('content="630"'));

  const vitrine = paginas.paginaVitrine(req, []);
  assert.ok(vitrine.includes('class="v-abrir-foto"'), 'falta o hero da House');
  assert.ok(vitrine.includes(`/temas/house/capa/capa-${nn}.jpg`));
  assert.ok(vitrine.includes(`capa-${nn}-2560.jpg`));
  assert.ok(vitrine.includes('rel="preload"'));
  assert.ok(vitrine.includes('fetchpriority="high"'));
  assert.ok(!vitrine.includes('hero-3840'));
  assert.ok(!vitrine.includes('[object Object]'));
  console.log('ok · home traz logo e og; vitrine usa a capa do dia da House');

  const { execFileSync } = require('child_process');
  const raiz = path.join(__dirname, '..');
  execFileSync(process.execPath, ['-e', `
process.env.HOUSE_DB = ${JSON.stringify(path.join(os.tmpdir(), 'hh-house-outro.db'))};
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.BLOG_DIARIO = 'false';
process.env.TEMA = 'lumen';
process.env.CLIENTE_NOME = 'Lumen';
const paginas = require(${JSON.stringify(path.join(raiz, 'src/portal/paginas.js'))});
const html = paginas.paginaVitrine({ path: '/imoveis', query: {}, protocol: 'https', get: () => 'lumen.corretordofuturo.app' }, []);
if (html.includes('/temas/house/')) process.exit(2);
`], { cwd: raiz, encoding: 'utf8' });
  console.log('ok · outro tema não recebe o hero nem o og da House');
})().catch((e) => { console.error(e); process.exit(1); });
