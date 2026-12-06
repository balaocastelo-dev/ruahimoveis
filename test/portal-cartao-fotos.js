// Cartão da vitrine: setas para passar até 10 fotos sem abrir o anúncio.
//   node test/portal-cartao-fotos.js
const assert = require('assert');
const paginas = require('../src/portal/paginas');

const base = (fotos, capa = fotos[0], extra = {}) => paginas.cartao({
  imovel: { codigo: 'AP0001', tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', valor: 900000, quartos: 2, fotos, ...extra },
  pagina: { slug: 'apto-cambui-ap0001', titulo: 'Apartamento no Cambuí', resumo: 'r', capa: { foto: capa, alt: 'Sala do apartamento' } },
});

const um = base([11]);
assert.ok(!um.includes('data-fotos='), 'uma foto só: sem álbum');
assert.ok(!um.includes('p-cartao-seta'), 'uma foto só: sem setas');
assert.ok(um.includes('class="p-cartao-img" href="/imoveis/apto-cambui-ap0001"'));
assert.ok(um.includes('1 foto') && !um.includes('1/1'));
assert.ok(um.includes('/imoveis/foto/11?v='));
console.log('ok · uma foto só fica sem setas');

const tres = base([21, 22, 23]);
assert.ok(tres.includes('data-fotos='));
assert.ok(tres.includes('aria-label="Próxima foto"') && tres.includes('aria-label="Foto anterior"'));
assert.ok(tres.includes('>1/3</span>'));
assert.ok(tres.includes('class="p-cartao-img-a" href="/imoveis/apto-cambui-ap0001"'));
assert.ok(!/<a class="p-cartao-img"[\s\S]*?<button/.test(tres), 'botão fora do link');
assert.ok(/type="button" class="p-cartao-seta prev" data-foto="-1"/.test(tres));
assert.ok(/type="button" class="p-cartao-seta next" data-foto="1"/.test(tres));
const album = JSON.parse(/data-fotos="([^"]+)"/.exec(tres)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
assert.deepEqual(album.map((u) => u.replace(/\?v=.*$/, '')), ['/imoveis/foto/21', '/imoveis/foto/22', '/imoveis/foto/23']);
assert.ok(tres.includes(`src="${album[0]}"`), 'só a capa entra no <img>');
assert.equal((tres.match(/<img /g) || []).length, 1, 'as demais fotos não baixam no HTML');
console.log('ok · três fotos: setas, 1/3 e só a capa no <img>');

const doze = base(Array.from({ length: 12 }, (_, i) => 100 + i));
const album12 = JSON.parse(/data-fotos="([^"]+)"/.exec(doze)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
assert.equal(album12.length, 10, 'no máximo 10 fotos');
assert.ok(doze.includes('>1/10</span>'));
assert.ok(album12[0].includes('/imoveis/foto/100?'));
assert.ok(album12[9].includes('/imoveis/foto/109?'));
console.log('ok · no máximo 10 fotos por cartão');

const capaFora = base([31, 32, 33], 99);
const albumCapa = JSON.parse(/data-fotos="([^"]+)"/.exec(capaFora)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
assert.ok(albumCapa[0].includes('/imoveis/foto/99?'));
assert.deepEqual(albumCapa.map((u) => u.replace(/\?v=.*$/, '')), ['/imoveis/foto/99', '/imoveis/foto/31', '/imoveis/foto/32', '/imoveis/foto/33']);
console.log('ok · a foto da capa vem primeiro, mesmo fora da lista');

const repetida = base([41, 41, 42, 41], 41);
const albumRep = JSON.parse(/data-fotos="([^"]+)"/.exec(repetida)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
assert.equal(albumRep.length, 2);
assert.ok(repetida.includes('>1/2</span>'));
console.log('ok · não repete a mesma foto');

console.log('\nCartão da vitrine: fotos ok.');
