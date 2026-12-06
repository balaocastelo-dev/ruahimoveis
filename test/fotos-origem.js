const assert = require('assert');
const { urlFotoExterna, ANTIGA, PADRAO } = require('../src/portal/fotos-origem');

const antiga = `${ANTIGA}/AP000001/01.jpg?origem=house`;
assert.equal(urlFotoExterna(antiga), `${PADRAO}/AP000001/01.jpg?origem=house`);
assert.equal(urlFotoExterna(`${ANTIGA}/CA000197/12.jpg?origem=house`), `${PADRAO}/CA000197/12.jpg?origem=house`);
assert.equal(urlFotoExterna('https://resizedimgs.zapimoveis.com.br/foto.jpg'), 'https://resizedimgs.zapimoveis.com.br/foto.jpg');
assert.equal(urlFotoExterna('/oportunidades/123/foto'), '/oportunidades/123/foto');
assert.equal(urlFotoExterna(''), '');
assert.equal(urlFotoExterna(null), '');

const prev = process.env.FOTOS_BASE;
process.env.FOTOS_BASE = 'https://exemplo.cdn/fotos/';
assert.equal(urlFotoExterna(antiga), 'https://exemplo.cdn/fotos/AP000001/01.jpg?origem=house');
if (prev === undefined) delete process.env.FOTOS_BASE; else process.env.FOTOS_BASE = prev;

console.log('ok · origem das fotos da HOUSE no portal');
