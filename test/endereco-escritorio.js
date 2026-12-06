// Endereço oficial do escritório da HOUSE: Fale Conosco, rodapé, Sobre, JSON-LD e llms.txt.
//   node test/endereco-escritorio.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-endereco-escritorio-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TEMA = 'house';
process.env.CLIENTE_NOME = 'HOUSE Gestão Imobiliária';
process.env.RODAPE_NOME = 'HOUSE Gestão Imobiliária';
process.env.CLIENTE_CRECI = '47917-J';
process.env.CLIENTE_CNPJ = '57.637.658/0001-26';
process.env.WHATSAPP_CLIENTE = '19983751535';
delete process.env.DATABASE_URL;

const { enderecoEscritorio } = require('../src/portal/endereco-escritorio');
const fale = require('../src/portal/fale-conosco');
const sobre = require('../src/portal/sobre');
const paginas = require('../src/portal/paginas');
const blog = require('../src/blog/paginas');
const { contatoOficial } = require('../src/portal/revista-pdf');

const sede = enderecoEscritorio();
assert.ok(sede, 'HOUSE tem endereço de escritório');
assert.equal(sede.cep, '13049-900');
assert.ok(sede.texto.includes('Edifício Santis') && sede.texto.includes('Sala 220') && sede.texto.includes('Antônio Artioli'));
assert.ok(sede.mapsUrl.startsWith('https://www.google.com/maps/'));
assert.ok(sede.embedUrl.includes('output=embed'));
assert.ok(!sede.postalAddress.geo && !sede.lat, 'sem geo inventado');
console.log('ok · módulo do endereço oficial, CEP 13049-900, sem coordenada inventada');

const req = { protocol: 'https', get: () => 'house.corretordofuturo.app', path: '/fale-conosco', hostname: 'house.corretordofuturo.app' };
const htmlFale = fale.paginaFaleConosco(req, { imoveis: [] });
assert.ok(htmlFale.includes('Endereço do escritório'));
assert.ok(htmlFale.includes('Edifício Santis') && htmlFale.includes('Sala 220') && htmlFale.includes('13049-900'));
assert.ok(htmlFale.includes('Como chegar'));
assert.ok(htmlFale.includes(sede.mapsUrl.replace(/&/g, '&amp;')));
assert.ok(htmlFale.includes('maps.google.com/maps') && htmlFale.includes('output=embed'));
assert.ok(!htmlFale.includes('O endereço do escritório e o endereço exato dos imóveis são informados'));
assert.ok(htmlFale.includes('O endereço exato dos imóveis é informado no atendimento.'));
const blocosF = [...htmlFale.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const agF = blocosF.find((b) => b['@type'] === 'RealEstateAgent');
assert.ok(agF && agF.address && agF.address.streetAddress.includes('Antônio Artioli'));
assert.equal(agF.address.postalCode, '13049-900');
assert.ok(!agF.geo && !agF.address.geo, 'JSON-LD sem geo inventado');
console.log('ok · /fale-conosco com sede, Como chegar, mapa e PostalAddress');

const htmlSobre = sobre.paginaSobre({ ...req, path: '/sobre' }, { imoveis: [], bairros: [], artigos: [] });
assert.ok(htmlSobre.includes('Endereço do escritório') && htmlSobre.includes('13049-900'));
assert.ok(htmlSobre.includes('Endereço dos imóveis') && htmlSobre.includes('O endereço exato dos imóveis'));
const blocosS = [...htmlSobre.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const agS = blocosS.find((b) => b['@type'] === 'RealEstateAgent');
assert.equal(agS.address.postalCode, '13049-900');
console.log('ok · /sobre com escritório e, à parte, o aviso dos imóveis');

const htmlVitrine = paginas.casca(req, { titulo: 'T', descricao: 'D', caminho: '/imoveis', corpo: '<p>ok</p>' });
assert.ok(htmlVitrine.includes('p-rodape-end') && htmlVitrine.includes('Edifício Santis') && htmlVitrine.includes('13049-900'));
assert.ok(htmlVitrine.includes('Como chegar'));
assert.ok(htmlVitrine.includes('O endereço exato dos imóveis é informado pelo corretor.'));
console.log('ok · rodapé do portal com o endereço da sede');

const ll = blog.llms({ protocol: 'https', get: () => 'house.corretordofuturo.app', path: '/llms.txt' }, { imoveis: [], bairros: [], artigos: [] });
assert.ok(ll.includes('Endereço do escritório') && ll.includes('13049-900') && ll.includes('Sala 220'));
const htmlBlog = blog.paginaInicial({ protocol: 'https', get: () => 'house.corretordofuturo.app', path: '/blog' }, []);
assert.ok(htmlBlog.includes('rodape-end') && htmlBlog.includes('Edifício Santis') && htmlBlog.includes('13049-900'));
console.log('ok · llms.txt e rodapé do blog com a sede');

const contato = contatoOficial();
assert.ok(contato.endereco && contato.endereco.includes('13049-900') && contato.endereco.includes('Sala 220'));
assert.ok(!/Rua Secreta/.test(contato.endereco));
console.log('ok · contato da revista com o endereço do escritório');

console.log('\nEndereço do escritório HOUSE OK');
