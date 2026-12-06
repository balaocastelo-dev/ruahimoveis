// Gera as capas do rodízio diário da vitrine HOUSE (1920 e 2560, JPEG e WebP).
// Uso: node scripts/gerar-capas-house.js [pasta-origem]
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ORIGEM = process.argv[2] || '/workspace/corretordofuturo/house/redes-sociais/candidatas';
const DESTINO = path.join(__dirname, '..', 'public', 'temas', 'house', 'capa');
const LISTA = [
  '01-CA000241.jpg',
  '02-TE000278.jpg',
  '03-CA000162.jpg',
  '04-AP000127.jpg',
  '05-CA000217.jpg',
  '06-CA000355.jpg',
  '07-CA000474.jpg',
  '08-AP000094.jpg',
  '09-CA000123.jpg',
  '10-CA000063.jpg',
];

// Foto 8 tem um filete laranja na borda esquerda: recorta 3%.
const RECORTES = { '08-AP000094.jpg': { left: 0.03 } };

async function preparar(entrada) {
  const meta = await sharp(entrada).metadata();
  const recorte = RECORTES[path.basename(entrada)];
  let img = sharp(entrada).rotate(); // honra EXIF
  let w = meta.width;
  let h = meta.height;
  if (recorte && recorte.left) {
    const left = Math.round(w * recorte.left);
    w = w - left;
    img = img.extract({ left, top: 0, width: w, height: h });
  }
  return { img, w, h };
}

async function gravar(pipeline, largura, saida, tipo) {
  const redim = pipeline.clone().resize({
    width: largura,
    kernel: sharp.kernel.lanczos3,
    withoutEnlargement: false,
  });
  // Sharpen um pouco mais nas fotos mais baixas (3 e 4), ainda leve para não criar artefato.
  const sigma = largura >= 2560 ? 0.9 : 0.7;
  const tratado = redim.sharpen({ sigma, m1: 0.9, m2: 0.4, x1: 2, y2: 10, y3: 20 });
  if (tipo === 'webp') {
    await tratado.webp({ quality: 88, effort: 6 }).toFile(saida);
  } else {
    await tratado.jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(saida);
  }
  const st = fs.statSync(saida);
  const info = await sharp(saida).metadata();
  return { bytes: st.size, width: info.width, height: info.height };
}

(async () => {
  fs.mkdirSync(DESTINO, { recursive: true });
  for (const arq of LISTA) {
    const n = arq.slice(0, 2);
    const entrada = path.join(ORIGEM, arq);
    const { img, w, h } = await preparar(entrada);
    const r1920 = await gravar(img, 1920, path.join(DESTINO, `capa-${n}.jpg`), 'jpg');
    const r1920w = await gravar(img, 1920, path.join(DESTINO, `capa-${n}.webp`), 'webp');
    const r2560 = await gravar(img, 2560, path.join(DESTINO, `capa-${n}-2560.jpg`), 'jpg');
    const r2560w = await gravar(img, 2560, path.join(DESTINO, `capa-${n}-2560.webp`), 'webp');
    console.log(
      `${n} orig ${w}x${h} → 1920 jpg ${r1920.width}x${r1920.height} ${(r1920.bytes / 1024).toFixed(0)}KB` +
      ` webp ${(r1920w.bytes / 1024).toFixed(0)}KB` +
      ` · 2560 jpg ${r2560.width}x${r2560.height} ${(r2560.bytes / 1024).toFixed(0)}KB` +
      ` webp ${(r2560w.bytes / 1024).toFixed(0)}KB`,
    );
  }
})().catch((e) => { console.error(e); process.exit(1); });
