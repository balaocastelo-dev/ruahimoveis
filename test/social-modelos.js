// Modelos de capa de imóvel da HOUSE (mariucci / alpha / nogueira): renderizam nos três formatos, sem rede.
process.env.CLIENTE_NOME = process.env.CLIENTE_NOME || 'House Gestão Imobiliária';
process.env.TEMA = process.env.TEMA || 'house';
const assert = require('assert');
const sharp = require('sharp');
const imagens = require('../src/social/imagens');
const cores = ['#8a6', '#68a', '#a86', '#888', '#6a8', '#a68', '#86a', '#aa6'];
imagens.foto = async (id) => sharp({ create: { width: 800, height: 600, channels: 3, background: cores[id % cores.length] } }).jpeg().toBuffer();
const arte = require('../src/social/arte');
const x = {
  imovel: { id: 1, codigo: 'CA000999', tipo: 'Casa em condomínio', bairro: 'Swiss Park', cidade: 'Campinas', uf: 'SP', quartos: 3, suites: 3, vagas: 4, area_util: 306, valor: 890000, finalidade: 'venda', descricao: 'Casa com piscina, área gourmet e armários planejados.', fotos: [1, 2, 3, 4, 5, 6, 7, 8] },
  pagina: { titulo: 'Casa no Swiss Park', slug: 'casa', capa: { foto: 1 }, resumo: 'Casa térrea com 3 suítes e lazer completo.', galeria: [] },
};
(async () => {
  assert.deepStrictEqual(arte.MODELOS, ['mariucci', 'alpha', 'nogueira']);
  assert.deepStrictEqual(arte.destaques(x.imovel).map((d) => d.nome), ['Piscina', 'Área gourmet', 'Planejados']);
  for (const m of arte.MODELOS) {
    for (const [f, [W, H]] of Object.entries(arte.FORMATOS)) {
      const b = await arte.imovelModelo(x, W, H, m);
      const meta = await sharp(b).metadata();
      assert.strictEqual(meta.width, W, `${m}/${f} largura`);
      assert.strictEqual(meta.height, H, `${m}/${f} altura`);
    }
  }
  // tamanho da arte: não estica foto pequena; no Instagram limita a 1080 px e a proporção 4:5–1,91:1
  const medida = async (w, h, formato) => {
    const buf = await sharp({ create: { width: w, height: h, channels: 3, background: '#888' } }).jpeg().toBuffer();
    return arte.tamanhoParaRede(formato, buf);
  };
  assert.deepStrictEqual(await medida(720, 405, 'feed'), [720, 405]);
  assert.deepStrictEqual(await medida(720, 405, 'facebook'), [720, 405]);
  assert.deepStrictEqual(await medida(1600, 1067, 'feed'), [1080, 720]);
  assert.deepStrictEqual(await medida(1600, 1067, 'facebook'), [1600, 1067]);
  assert.deepStrictEqual(await medida(720, 1280, 'feed'), [720, 900]); // retrato mais estreito que 4:5 → recorta para 4:5
  assert.deepStrictEqual(await medida(2000, 800, 'feed'), [1080, 565]); // paisagem mais larga que 1,91:1
  console.log('social-modelos: ok');
})().catch((e) => { console.error(e); process.exit(1); });
