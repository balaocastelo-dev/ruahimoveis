// Redes e publicações · nada cortado em nenhuma rede.
// Instagram (grade do perfil mostra miniatura 3:4 central), Facebook/Telegram/Threads 4:5, LinkedIn 1:1,
// Pinterest 2:3, Google 4:3, story/reels 9:16 com zona segura. Sem rede, sem banco.
process.env.CLIENTE_NOME = process.env.CLIENTE_NOME || 'House Gestão Imobiliária';
process.env.TEMA = process.env.TEMA || 'house';
const assert = require('assert');
const sharp = require('sharp');
const imagens = require('../src/social/imagens');

// fotos de teste: metade esquerda vermelha, metade direita azul, em várias proporções (a de id 99 é a capa)
const TAM = { 1: [720, 405], 2: [1500, 843], 3: [1280, 1280], 4: [960, 1280], 5: [2000, 800], 6: [1000, 1000], 7: [800, 600], 8: [720, 480], 99: [1500, 843] };
const foto = async (id) => {
  const [w, h] = TAM[id] || [800, 600];
  const meio = Math.round(w / 2);
  return sharp({ create: { width: w, height: h, channels: 3, background: '#d01010' } })
    .composite([{ input: await sharp({ create: { width: w - meio, height: h, channels: 3, background: '#1010d0' } }).png().toBuffer(), left: meio, top: 0 }]).jpeg({ quality: 95 }).toBuffer();
};
imagens.foto = foto;
const arte = require('../src/social/arte');

const px = async (buf, x, y) => { const { data } = await sharp(buf).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true }); return [...data]; };
const vermelho = (p) => p[0] > 150 && p[2] < 90;
const azul = (p) => p[2] > 150 && p[0] < 90;

const x = {
  imovel: { id: 1, codigo: 'CA000999', tipo: 'Casa em condomínio', bairro: 'Swiss Park', cidade: 'Campinas', uf: 'SP', quartos: 3, suites: 3, vagas: 4, area_util: 306, valor: 890000, finalidade: 'venda', descricao: 'Casa com piscina, área gourmet e armários planejados.', fotos: [99, 1, 2, 3, 4, 5, 6, 7] },
  pagina: { titulo: 'Casa no Swiss Park', slug: 'casa', capa: { foto: 99 }, resumo: 'Casa térrea com 3 suítes e lazer completo.', galeria: [] },
};

(async () => {
  // 1) tamanhos fixos por rede
  assert.deepStrictEqual(arte.FORMATOS.feed, [1080, 1350]);
  assert.deepStrictEqual(arte.FORMATOS.facebook, [1080, 1350]);
  assert.deepStrictEqual(arte.FORMATOS.google, [1200, 900]);
  assert.deepStrictEqual(arte.FORMATOS.story, [1080, 1920]);
  assert.deepStrictEqual(arte.FORMATOS.quadrado, [1080, 1080]);
  assert.deepStrictEqual(arte.FORMATOS.pinterest, [1000, 1500]);

  // 2) encaixar: foto de qualquer proporção entra inteira (as duas pontas aparecem), nunca é cortada
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const [w, h] = TAM[id];
    const b = await arte.encaixar(await foto(id), 1080, 1350, { ancora: 0.36 });
    const m = await sharp(b).metadata();
    assert.strictEqual(m.width, 1080); assert.strictEqual(m.height, 1350);
    // a foto inteira cabe: a ponta esquerda (vermelha) e a direita (azul) estão no meio do quadro
    const ar = w / h;
    const ph = ar >= 0.8 ? Math.min(1350, Math.round(1080 / ar)) : 1350; // altura da foto dentro do quadro
    const pw = ar >= 0.8 ? 1080 : Math.round(1350 * ar);
    const yc = Math.max(0, Math.min(1350 - ph, Math.round(1350 * 0.36 - ph / 2))) + Math.round(ph / 2);
    const e = Math.round((1080 - pw) / 2);
    const pe = await px(b, e + 4, yc), pd = await px(b, e + pw - 5, yc);
    assert.ok(vermelho(pe), `foto ${w}x${h}: ponta esquerda cortada (${pe})`);
    assert.ok(azul(pd), `foto ${w}x${h}: ponta direita cortada (${pd})`);
  }

  // 3) todas as capas de imóvel saem no tamanho certo nos formatos diretos, com foto de qualquer proporção
  for (const m of arte.MODELOS) {
    for (const f of ['feed', 'facebook', 'google', 'story']) {
      const [W, H] = arte.FORMATOS[f];
      const b = await arte.imovelModelo(x, W, H, m);
      const meta = await sharp(b).metadata();
      assert.deepStrictEqual([meta.width, meta.height], [W, H], `${m}/${f}`);
    }
  }

  // 4) grade do Instagram: nas faixas laterais de 34 px (cortadas na miniatura 3:4) nada além do fundo.
  // Com a foto lisa e as fotos de lazer de outra cor, qualquer texto, logo ou foto colada na borda mudaria a linha.
  const [W, H] = arte.FORMATOS.feed;
  for (const m of ['mariucci', 'alpha', 'nogueira']) {
    const b = await arte.imovelModelo(x, W, H, m);
    const { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true });
    const faixa = Math.floor((W - H * 0.75) / 2); // 33 px
    let ruins = 0;
    for (let y = 0; y < info.height; y++) {
      for (const lado of [0, 1]) {
        const ref = lado ? W - 1 : 0;
        const r0 = (y * W + ref) * info.channels;
        for (let k = 1; k < faixa; k++) {
          const xx = lado ? W - 1 - k : k;
          const o = (y * W + xx) * info.channels;
          if (Math.abs(data[o] - data[r0]) > 40 || Math.abs(data[o + 2] - data[r0 + 2]) > 40) { ruins++; break; }
        }
      }
    }
    assert.ok(ruins < 12, `${m}: conteúdo colado nas bordas laterais do feed (${ruins} linhas) — a grade 3:4 corta`);
  }

  // 5) story: zona segura (topo 250 px, base 340 px) sem logo nem texto: modelo Alpha com foto lisa
  {
    const [SW, SH] = arte.FORMATOS.story;
    const original = imagens.foto;
    imagens.foto = async () => sharp({ create: { width: 1500, height: 843, channels: 3, background: '#707070' } }).jpeg().toBuffer();
    const b = await arte.imovelModelo(x, SW, SH, 'alpha');
    imagens.foto = original;
    const { data, info } = await sharp(b).extract({ left: 0, top: 0, width: SW, height: arte.STORY_TOPO - 20 }).raw().toBuffer({ resolveWithObject: true });
    // só o degradê de cima: cada linha tem de ser uniforme na horizontal
    let mexe = 0;
    for (let y = 0; y < info.height; y++) { const a = (y * SW) * info.channels; for (let xx = 0; xx < SW; xx += 7) { const o = (y * SW + xx) * info.channels; if (Math.abs(data[o] - data[a]) > 30 && Math.abs(data[o + 2] - data[a + 2]) > 30) { mexe++; break; } } }
    assert.ok(mexe < 4, `story alpha: algo desenhado na faixa de cima da interface (${mexe} linhas)`);
  }

  // 6) quadrado (LinkedIn) e pinterest: a peça 4:5 inteira, encaixada em fundo desfocado
  const feed = await arte.imovelModelo(x, W, H, 'alpha');
  for (const f of ['quadrado', 'pinterest']) {
    const [w, h] = arte.FORMATOS[f];
    const d = await arte.adaptar(feed, w, h);
    const meta = await sharp(d).metadata();
    assert.deepStrictEqual([meta.width, meta.height], [w, h], f);
  }
  console.log('social-sem-corte: ok');
})().catch((e) => { console.error(e); process.exit(1); });
