// Rodízio diário da capa da vitrine HOUSE e contraste do texto no topo.
//   node test/portal-capa-house.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const sharp = require('sharp');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-capa-house-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.BLOG_DIARIO = 'false';
process.env.TEMA = 'house';
process.env.CLIENTE_NOME = 'House';
process.env.EMPRESA = 'House Gestão Imobiliária';
delete process.env.DATABASE_URL;
delete process.env.PORTAL_FUNDO;

const {
  FUNDOS, SEQUENCIA, CAPAS_HOUSE, CAPA_HOUSE_INICIO,
  indiceCapaHouse, fundoHouse, fundoAgora,
} = require('../src/portal/fundos');

const pasta = path.join(__dirname, '..', 'public', 'temas', 'house', 'capa');
const ORIGINAIS = {
  '01': [1500, 902],
  '02': [1500, 1125],
  '03': [1440, 1080],
  '04': [1500, 673],
  '05': [1500, 1107],
  '06': [1500, 1125],
  '07': [1500, 843],
  '08': [1455, 1125], // depois do recorte de 3% na esquerda
  '09': [1500, 1125],
  '10': [1500, 1125],
};

assert.equal(CAPAS_HOUSE.length, 10);
assert.equal(CAPA_HOUSE_INICIO, '2026-12-06');
assert.equal(CAPAS_HOUSE[0].codigo, 'CA000241');
assert.equal(CAPAS_HOUSE[7].codigo, 'AP000094');
assert.equal(SEQUENCIA.includes('house'), false, 'o hero da House não entra na rotação das outras');
assert.ok(FUNDOS.house.propria);
assert.ok(FUNDOS.house.src.includes('hero-1920.jpg'), 'laranja continua no tema, como fallback');

function instante(isoUtc) { return new Date(isoUtc).getTime(); }

assert.equal(indiceCapaHouse(instante('2026-12-06T15:00:00-03:00')), 0);
assert.equal(indiceCapaHouse(instante('2026-12-07T00:00:00-03:00')), 1);
assert.equal(indiceCapaHouse(instante('2026-12-15T23:59:00-03:00')), 9);
assert.equal(indiceCapaHouse(instante('2026-12-16T00:00:00-03:00')), 0);
// 7/12 02:30 UTC ainda é 6/12 23:30 em São Paulo
assert.equal(indiceCapaHouse(instante('2026-12-07T02:30:00Z')), 0);
assert.equal(indiceCapaHouse(instante('2026-12-07T03:00:00Z')), 1);

const d1 = fundoHouse(instante('2026-12-06T12:00:00-03:00'));
assert.equal(d1.indice, 1);
assert.equal(d1.codigo, 'CA000241');
assert.ok(d1.src.includes('/temas/house/capa/capa-01.jpg'));
assert.ok(d1.srcsetJpeg.includes('capa-01-2560.jpg'));
assert.ok(d1.webp.includes('capa-01-2560.webp'));
assert.ok(d1.webpSempre);

const d2 = fundoHouse(instante('2026-12-07T08:00:00-03:00'));
assert.equal(d2.indice, 2);
assert.equal(d2.codigo, 'TE000278');
assert.ok(d2.src.includes('capa-02.jpg'));

const hoje = fundoAgora('', 'House');
assert.equal(hoje.id, 'house');
assert.equal(hoje.indice, indiceCapaHouse() + 1);
assert.ok(hoje.src.includes(`/temas/house/capa/capa-${String(hoje.indice).padStart(2, '0')}.jpg`));

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'temas', 'house', 'tema.css'), 'utf8');
assert.ok(css.includes('background:#F4682B'), 'fallback laranja no container');
assert.ok(css.includes('text-shadow'), 'texto do topo com sombra');
assert.ok(css.includes('color:#fff'), 'texto branco');

(async () => {
  for (let i = 1; i <= 10; i++) {
    const n = String(i).padStart(2, '0');
    for (const arq of [`capa-${n}.jpg`, `capa-${n}.webp`, `capa-${n}-2560.jpg`, `capa-${n}-2560.webp`]) {
      assert.ok(fs.existsSync(path.join(pasta, arq)), arq);
    }
    const a = await sharp(path.join(pasta, `capa-${n}.jpg`)).metadata();
    const b = await sharp(path.join(pasta, `capa-${n}-2560.jpg`)).metadata();
    const [ow] = ORIGINAIS[n];
    assert.ok(a.width >= ow, `${n} 1920 menor que o original (${a.width} < ${ow})`);
    assert.equal(a.width, 1920);
    assert.equal(b.width, 2560);
    assert.equal(b.height, CAPAS_HOUSE[i - 1].altura);
  }

  // Foto 8: o filete laranja da borda esquerda precisa ter saído no recorte.
  const { data, info } = await sharp(path.join(pasta, 'capa-08.jpg'))
    .extract({ left: 0, top: 0, width: 8, height: 200 })
    .resize(1, 1, { fit: 'fill' })
    .raw().toBuffer({ resolveWithObject: true });
  const [r, g, bl] = data;
  assert.ok(!(r > 140 && g < 120 && bl < 60), `foto 8 ainda tem filete laranja na esquerda (rgb ${r},${g},${bl})`);

  const paginas = require('../src/portal/paginas');
  const req = { path: '/imoveis', query: {}, protocol: 'https', get: () => 'house.corretordofuturo.app', hostname: 'localhost' };
  const vitrine = paginas.paginaVitrine(req, []);
  const nn = String(hoje.indice).padStart(2, '0');
  assert.ok(vitrine.includes('class="v-abrir-foto"'), 'falta o hero da House');
  assert.ok(vitrine.includes(`/temas/house/capa/capa-${nn}.jpg`), vitrine.slice(0, 400));
  assert.ok(vitrine.includes(`capa-${nn}-2560.jpg`));
  assert.ok(vitrine.includes(`capa-${nn}-2560.webp`));
  assert.ok(vitrine.includes('rel="preload"'));
  assert.ok(vitrine.includes('fetchpriority="high"'));
  assert.ok(!vitrine.includes('[object Object]'));

  const { execFileSync } = require('child_process');
  const raiz = path.join(__dirname, '..');
  execFileSync(process.execPath, ['-e', `
process.env.HOUSE_DB = ${JSON.stringify(path.join(os.tmpdir(), 'hh-capa-outro.db'))};
process.env.SECRET_KEY = 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.BLOG_DIARIO = 'false';
process.env.TEMA = 'lumen';
process.env.CLIENTE_NOME = 'Lumen';
const paginas = require(${JSON.stringify(path.join(raiz, 'src/portal/paginas.js'))});
const html = paginas.paginaVitrine({ path: '/imoveis', query: {}, protocol: 'https', get: () => 'lumen.corretordofuturo.app' }, []);
if (html.includes('/temas/house/')) process.exit(2);
`], { cwd: raiz, encoding: 'utf8' });

  // Contraste WCAG AA do branco #fff sobre a pior área de texto de cada foto.
  const texto = [255, 255, 255];
  const veus = {
    desktop: [
      { tipo: 'x', paradas: [[0, 0.86], [0.42, 0.82], [0.68, 0.78], [1, 0.70]] },
      { tipo: 'y', paradas: [[0, 0.22], [0.40, 0], [1, 0.30]] },
    ],
    mobile: [
      { tipo: 'y', paradas: [[0, 0.84], [0.45, 0.80], [1, 0.86]] },
    ],
  };
  const fg = [14, 14, 13];

  function alfa(paradas, t) {
    for (let i = 1; i < paradas.length; i++) {
      if (t <= paradas[i][0] || i === paradas.length - 1) {
        const [x0, a0] = paradas[i - 1];
        const [x1, a1] = paradas[i];
        const u = x1 === x0 ? 1 : Math.min(1, Math.max(0, (t - x0) / (x1 - x0)));
        return a0 + (a1 - a0) * u;
      }
    }
    return paradas[paradas.length - 1][1];
  }
  function mistura(bg, a) {
    return [
      a * fg[0] + (1 - a) * bg[0],
      a * fg[1] + (1 - a) * bg[1],
      a * fg[2] + (1 - a) * bg[2],
    ];
  }
  function lin(c) {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  function lum(rgb) { return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]); }
  function contraste(a, b) {
    const l1 = lum(a), l2 = lum(b);
    const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (hi + 0.05) / (lo + 0.05);
  }

  async function piorContraste(arquivo, largura, altura, veu, area) {
    const { data, info } = await sharp(arquivo)
      .resize(largura, altura, { fit: 'cover', position: 'centre' })
      .removeAlpha()
      .raw().toBuffer({ resolveWithObject: true });
    let pior = Infinity;
    const passo = 4;
    for (let y = area.y0; y < area.y1; y += passo) {
      for (let x = area.x0; x < area.x1; x += passo) {
        const i = (y * info.width + x) * 3;
        let px = [data[i], data[i + 1], data[i + 2]];
        for (const camada of veu) {
          const t = camada.tipo === 'x' ? x / (largura - 1) : y / (altura - 1);
          px = mistura(px, alfa(camada.paradas, t));
        }
        const c = contraste(texto, px);
        if (c < pior) pior = c;
      }
    }
    return pior;
  }

  const desktop = { w: 1440, h: 600, padX: Math.max(20, 1440 / 2 - 590), padY: 92, padB: 80, form: 860 };
  const mobile = { w: 390, h: 560, padX: 20, padY: 44, padB: 44, form: 350 };
  const falhas = [];
  for (let i = 1; i <= 10; i++) {
    const n = String(i).padStart(2, '0');
    const arq = path.join(pasta, `capa-${n}.jpg`);
    const dArea = { x0: Math.round(desktop.padX), y0: desktop.padY, x1: Math.round(desktop.padX + desktop.form), y1: desktop.h - desktop.padB };
    const mArea = { x0: mobile.padX, y0: mobile.padY, x1: mobile.w - mobile.padX, y1: mobile.h - mobile.padB };
    const cd = await piorContraste(arq, desktop.w, desktop.h, veus.desktop, dArea);
    const cm = await piorContraste(arq, mobile.w, mobile.h, veus.mobile, mArea);
    if (cd < 4.5 || cm < 4.5) falhas.push(`${n} desktop ${cd.toFixed(2)} mobile ${cm.toFixed(2)}`);
    else process.stdout.write(`  capa ${n} contraste min desktop ${cd.toFixed(2)} mobile ${cm.toFixed(2)}\n`);
  }
  assert.equal(falhas.length, 0, `contraste abaixo de 4.5:1: ${falhas.join('; ')}`);

  console.log('ok · rodízio da capa HOUSE, arquivos 1920/2560, fallback laranja, contraste AA nas 10 fotos');
})().catch((e) => { console.error(e); process.exit(1); });
