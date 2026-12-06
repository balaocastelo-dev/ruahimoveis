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
  console.log('social-modelos: ok');
})().catch((e) => { console.error(e); process.exit(1); });
