// Abertura de /imoveis em 4 faixas (Casas, Apartamentos, Comerciais, Terrenos).
//   node test/portal-faixas.js
const assert = require('assert');
process.env.IA_MODO = 'desligado';
const paginas = require('../src/portal/paginas');
const faixas = require('../src/portal/faixas');

let id = 1;
const bairros = ['Cambuí', 'Taquaral', 'Barão Geraldo', 'Sousas', 'Nova Campinas', 'Mansões Santo Antônio', 'Gramado', 'Swiss Park', 'Centro', 'Guanabara'];
function fake(tipo, o = {}) {
  const n = id++;
  return {
    imovel: { id: n, codigo: `X${String(n).padStart(4, '0')}`, tipo, bairro: bairros[n % bairros.length], cidade: 'Campinas', finalidade: 'venda', quartos: 3, suites: 1, vagas: 2,
      area_util: 100 + (n % 7) * 20, area_total: null, valor: 400000 + (n % 13) * 30000, descricao: 'd'.repeat(200), fotos: Array.from({ length: 1 + (n % 12) }, (_, i) => n * 100 + i), ...o },
    pagina: { slug: `imovel-x${n}`, titulo: `${tipo} ${n}`, resumo: 'r', capa: { foto: n * 100, alt: 'a' } },
  };
}
const lista = [];
for (let i = 0; i < 80; i++) lista.push(fake('Casa'));
for (let i = 0; i < 10; i++) lista.push(fake('Sobrado'), fake('Casa em condomínio'));
for (let i = 0; i < 70; i++) lista.push(fake('Apartamento'));
for (const t of ['Cobertura', 'Studio', 'Flat', 'Loft']) lista.push(fake(t));
for (let i = 0; i < 5; i++) lista.push(fake('Sala comercial'), fake('Galpão'), fake('Salão'), fake('Loja'));
for (let i = 0; i < 30; i++) lista.push(fake('Terreno', { quartos: null, suites: null, vagas: null, area_total: 300 + i * 10, area_util: null, valor: 150000 + i * 9000 }));
lista.push(fake('Terreno em condomínio', { quartos: null, area_total: 400, area_util: null, valor: 300000 }), fake('Área', { quartos: null, area_total: 5000, area_util: null, valor: 900000 }));
lista.push(fake('Chácara'), fake('Sítio'));
// armadilhas: preço absurdo, sem preço, só locação, uma foto só
const absurdo = fake('Casa', { valor: 2147483647 }); lista.push(absurdo);
const zeros = fake('Casa', { valor: 9000000000, area_util: 120 }); lista.push(zeros);
const semPreco = fake('Casa', { valor: null }); lista.push(semPreco);
const soAluguel = fake('Apartamento', { finalidade: 'locacao', valor: null, valor_locacao: 2500 }); lista.push(soAluguel);
const reservada = fake('Casa', { valor: 9500000 }); lista.push(reservada);
const umaFoto = fake('Casa', { fotos: [1] }); lista.push(umaFoto);

const reservado = (im) => im === reservada.imovel;
const f = faixas.calcular(lista, paginas.GRUPOS, reservado);
assert.deepEqual(f.map((x) => x.slug), ['casa', 'apartamento', 'comercial', 'terreno'], 'ordem das faixas');
for (const x of f) assert.ok(x.itens.length <= 48, `${x.slug}: no máximo 48`);
const [casas, aptos, comerciais, terrenos] = f;
assert.equal(casas.itens.length, 48);
assert.equal(aptos.itens.length, 48, 'mais de 48 apartamentos: só 48');
assert.equal(comerciais.itens.length, 20, 'menos de 48: entram todos');
assert.equal(terrenos.itens.length, 32, 'terreno em condomínio e área entram em terrenos');
assert.equal(casas.total, 80 + 20 + 5, 'total = o que a lista filtrada mostra (casas, sobrados, em condomínio e as armadilhas de venda)');
for (const x of f) for (const i of x.itens) assert.ok(i.imovel.finalidade !== 'locacao' && i.imovel.valor > 0 && i.imovel.valor < 1e9, 'sem preço absurdo, sem preço, sem locação');
const todos = casas.itens.map((i) => i.imovel);
assert.ok(!todos.includes(absurdo.imovel) && !todos.includes(zeros.imovel) && !todos.includes(semPreco.imovel) && !todos.includes(reservada.imovel), 'armadilhas fora');
assert.ok(!todos.some((m) => ['Chácara', 'Sítio'].includes(m.tipo)), 'chácaras e sítios ficam fora das faixas');
assert.ok(aptos.itens.every((i) => ['Apartamento', 'Cobertura', 'Studio', 'Flat', 'Loft'].includes(i.imovel.tipo)));
for (const x of f) { // ninguém repete o mesmo bairro em seguida e nenhum bairro passa de 12 (quando há de onde tirar)
  // o fim da fila pode sobrar com o mesmo bairro (quando só resta ele); no começo, que é o que se vê, nunca repete
  for (let k = 1; k < Math.min(24, x.itens.length); k++) assert.notEqual(x.itens[k].imovel.bairro, x.itens[k - 1].imovel.bairro, `${x.slug}: bairro repetido em seguida na posição ${k}`);
  const c = {}; x.itens.forEach((i) => { c[i.imovel.bairro] = (c[i.imovel.bairro] || 0) + 1; });
  assert.ok(Math.max(...Object.values(c)) <= 12, `${x.slug}: no máximo 12 por bairro`);
}
// determinístico e com cache por lista
const g = faixas.faixas(lista, paginas.GRUPOS, reservado);
assert.strictEqual(faixas.faixas(lista, paginas.GRUPOS, reservado), g, 'mesma lista, mesmo resultado em cache');
assert.deepEqual(faixas.calcular(lista, paginas.GRUPOS, reservado).map((x) => x.itens.map((i) => i.imovel.codigo)), f.map((x) => x.itens.map((i) => i.imovel.codigo)), 'determinístico');
console.log('ok · 4 faixas na ordem, até 48, sem preço absurdo, sem repetição, em cache');

// nota: mais fotos, ficha completa e preço melhor ganham
const ref = { valor: 500000, m2: 4000 };
const base = { codigo: 'T', tipo: 'Casa', bairro: 'B', quartos: 3, suites: 1, vagas: 2, area_util: 150, valor: 600000, descricao: 'd'.repeat(200), fotos: [1, 2, 3, 4, 5, 6] };
const nota = (o) => faixas.pontuar({ ...base, ...o }, 'casa', ref);
assert.ok(nota({ fotos: Array.from({ length: 12 }, (_, i) => i) }) > nota({}), 'mais fotos, mais nota');
assert.ok(nota({ fotos: [1] }) < nota({}), 'uma foto só, menos nota');
assert.ok(nota({ valor: 450000 }) > nota({}), 'R$/m² menor, mais nota');
assert.ok(nota({ area_util: null, area_total: null }) < nota({}), 'sem metragem, menos nota');
assert.ok(nota({ valor: 30000 }) < nota({ valor: 450000 }), 'barato demais é suspeito, não é oferta');
assert.ok(nota({ valor: 1490000 }) - nota({ valor: 1510000 }) > 24, 'passou de 3× a mediana: penalizado');
assert.ok(faixas.precoAbsurdo({ valor: 2147483647 }, 'casa') && faixas.precoAbsurdo({ valor: 999999999 }, 'casa') && faixas.precoAbsurdo({ valor: 100000, area_util: 5000 }, 'apartamento'));
assert.ok(!faixas.precoAbsurdo({ valor: 4900000, area_util: 2421 }, 'comercial'));
console.log('ok · a nota premia fotos, ficha e preço');

// página
const req = (query = {}) => ({ query, path: '/imoveis', protocol: 'https', get: () => 'house.corretordofuturo.app', headers: { host: 'house.corretordofuturo.app' } });
const pg = (query) => paginas.paginaVitrine(req(query), lista);
const home = pg({});
const secoes = [...home.matchAll(/<section class="v-faixa" id="faixa-([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(secoes, ['casa', 'apartamento', 'comercial', 'terreno'], 'quatro seções na ordem');
assert.ok(home.includes('href="/imoveis?tipo=casa#resultado"') && home.includes('href="/imoveis?tipo=terreno#resultado"'), 'Ver todos');
assert.ok(home.includes('Ver todos os 105'), 'contagem do Ver todos de casas');
assert.equal((home.match(/<article class="p-cartao/g) || []).length, 48 + 48 + 20 + 32, 'todos os cartões estão no HTML');
assert.equal((home.match(/class="p-cartao v-extra" hidden/g) || []).length, (48 - 8) + (48 - 8) + (20 - 8) + (32 - 8), '8 visíveis por faixa, o resto escondido');
assert.equal((home.match(/data-faixa-mais/g) || []).length, 4, 'um "Mostrar mais" por faixa');
for (const t of ['tipo=casa', 'ordem=menor-valor', 'quartos=3', 'q=cambui', 'bairro=Cambu%C3%AD', 'ate=500000', 'pagina=2']) {
  const q = Object.fromEntries(new URLSearchParams(t));
  const h = pg(q);
  assert.ok(!h.includes('class="v-faixa"'), `com ${t} a lista de sempre continua`);
  assert.ok(h.includes('class="p-cartao'), `com ${t} há cartões`);
}
const lista18 = pg({ tipo: 'casa' });
assert.equal((lista18.match(/<article class="p-cartao/g) || []).length, 18, 'filtro: lista paginada de 18');
assert.ok(lista18.includes('Página 1 de'), 'filtro: paginação');
assert.equal(pg({ tipo: 'terreno' }).includes('class="p-cartao'), true);
const vazia = paginas.paginaVitrine(req({}), []);
assert.ok(!vazia.includes('class="v-faixa"') && vazia.includes('A carteira está sendo montada'), 'sem imóvel: o estado honesto de sempre');
console.log('ok · a abertura de venda tem 4 faixas; com filtro, busca, ordem ou página a lista de sempre continua');

// ---- locação: a mesma lógica, com aluguel, mediana e limites próprios
const locItens = [];
for (let i = 0; i < 12; i++) locItens.push(fake('Casa', { finalidade: 'locacao', valor: null, valor_locacao: 2500 + i * 400 }));
for (let i = 0; i < 10; i++) locItens.push(fake('Apartamento', { finalidade: 'locacao', valor: null, valor_locacao: 1200 + i * 250 }));
for (let i = 0; i < 3; i++) locItens.push(fake('Sala comercial', { finalidade: 'locacao', valor: null, valor_locacao: 1800 + i * 300, quartos: null }));
const tambemAluga = fake('Casa', { finalidade: 'venda_locacao', valor: 890000, valor_locacao: 4200 }); locItens.push(tambemAluga);
const aluguelAbsurdo = fake('Casa', { finalidade: 'locacao', valor: null, valor_locacao: 999999999 }); locItens.push(aluguelAbsurdo);
const aluguelBaratoDemais = fake('Apartamento', { finalidade: 'locacao', valor: null, valor_locacao: 200, area_util: 80 }); locItens.push(aluguelBaratoDemais);
const soVenda = fake('Casa', { finalidade: 'venda', valor: 750000 }); locItens.push(soVenda);
const listaLoc = [...lista, ...locItens];

const vendaAntes = faixas.calcular(listaLoc, paginas.GRUPOS, reservado, 'venda');
assert.deepEqual(vendaAntes.map((x) => x.itens.map((i) => i.imovel.codigo)), f.map((x) => x.itens.map((i) => i.imovel.codigo)), 'incluir imóveis de aluguel não muda a ordem da venda');
assert.equal(vendaAntes.find((x) => x.slug === 'casa').total, casas.total + 2, 'a casa venda_locacao e a só venda entram no total da venda; as só locação não');

const loc = faixas.calcular(listaLoc, paginas.GRUPOS, reservado, 'locacao');
assert.deepEqual(loc.filter((x) => x.itens.length).map((x) => x.slug), ['casa', 'apartamento', 'comercial'], 'terrenos vazios ficam de fora');
assert.equal(loc.find((x) => x.slug === 'terreno').itens.length, 0);
assert.ok(loc.find((x) => x.slug === 'casa').itens.length <= 48);
assert.equal(loc.find((x) => x.slug === 'casa').itens.length, 13, '12 casas de aluguel + 1 venda_locacao');
assert.equal(loc.find((x) => x.slug === 'apartamento').itens.length, 11, '10 aptos novos + o soAluguel da lista original');
assert.equal(loc.find((x) => x.slug === 'comercial').itens.length, 3);

const locados = loc.flatMap((x) => x.itens.map((i) => i.imovel));
assert.ok(locados.includes(tambemAluga.imovel), 'venda_locacao entra na locação');
assert.ok(!locados.includes(soVenda.imovel), 'só venda não entra na locação');
assert.ok(!locados.includes(aluguelAbsurdo.imovel) && !locados.includes(aluguelBaratoDemais.imovel), 'aluguel absurdo ou abaixo do mínimo fica fora');
assert.ok(locados.every((m) => (m.valor_locacao || 0) >= 400), 'na faixa, aluguel dentro do limite');
assert.ok(!loc.find((x) => x.slug === 'casa').itens.some((i) => i.imovel === reservada.imovel), 'casa Signature de venda não entra na locação (sem aluguel)');

assert.ok(faixas.precoAbsurdo({ valor_locacao: 200 }, 'casa', 'locacao'));
assert.ok(faixas.precoAbsurdo({ valor_locacao: 999999999 }, 'casa', 'locacao'));
assert.ok(!faixas.precoAbsurdo({ valor_locacao: 2500, area_util: 80 }, 'apartamento', 'locacao'));
assert.ok(faixas.precoAbsurdo({ valor_locacao: 2500, area_util: 80 }, 'apartamento'), 'sem negócio, usa limite de venda e 2500 é absurdo');
assert.ok(!faixas.precoAbsurdo({ valor: 4900000, area_util: 2421 }, 'comercial'));
const refAluguel = { valor: 2500, m2: 25 };
const baseAluguel = { ...base, valor: null, valor_locacao: 3000 };
const notaLoc = (o) => faixas.pontuar({ ...baseAluguel, ...o }, 'casa', refAluguel, 'locacao');
assert.ok(notaLoc({ valor_locacao: 1800 }) > notaLoc({ valor_locacao: 3000 }), 'aluguel menor, mais nota');
assert.ok(notaLoc({ valor_locacao: 8000 }) < notaLoc({ valor_locacao: 3000 }) - 20, 'aluguel acima de 3× a mediana: penalizado');
const cacheVenda = faixas.faixas(listaLoc, paginas.GRUPOS, reservado, 'venda');
const cacheLoc = faixas.faixas(listaLoc, paginas.GRUPOS, reservado, 'locacao');
assert.strictEqual(faixas.faixas(listaLoc, paginas.GRUPOS, reservado, 'venda'), cacheVenda);
assert.strictEqual(faixas.faixas(listaLoc, paginas.GRUPOS, reservado, 'locacao'), cacheLoc);
assert.notStrictEqual(cacheVenda, cacheLoc, 'venda e locação não compartilham o mesmo cache');
console.log('ok · locação tem faixas próprias, limites de aluguel e cache separado da venda');

const homeLoc = paginas.paginaVitrine(req({ negocio: 'locacao' }), listaLoc);
const secoesLoc = [...homeLoc.matchAll(/<section class="v-faixa" id="faixa-([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(secoesLoc, ['casa', 'apartamento', 'comercial'], 'faixa vazia de terrenos não aparece');
assert.ok(homeLoc.includes('para alugar') && homeLoc.includes('em três vitrines'), 'cabeça de locação');
assert.ok(homeLoc.includes('href="/imoveis?negocio=locacao&amp;tipo=casa#resultado"') || homeLoc.includes('href="/imoveis?negocio=locacao&tipo=casa#resultado"'), 'Ver todos já na locação');
assert.ok(homeLoc.includes('Aluguel') && homeLoc.includes('/mês'), 'cartões mostram o aluguel');
assert.ok(!homeLoc.includes('id="faixa-terreno"'));
assert.ok(homeLoc.includes('Casas para alugar pelo preço certo'));
const homeVendaDepois = paginas.paginaVitrine(req({}), listaLoc);
assert.deepEqual([...homeVendaDepois.matchAll(/<section class="v-faixa" id="faixa-([a-z]+)"/g)].map((m) => m[1]), ['casa', 'apartamento', 'comercial', 'terreno']);
assert.ok(homeVendaDepois.includes('href="/imoveis?tipo=casa#resultado"') && !homeVendaDepois.includes('negocio=locacao&tipo=casa'), 'a venda não mudou o Ver todos');
assert.ok(homeVendaDepois.includes('imóveis à venda, em quatro vitrines'));
for (const t of ['tipo=casa', 'ordem=menor-valor', 'quartos=3', 'ate=5000']) {
  const h = paginas.paginaVitrine(req({ negocio: 'locacao', ...Object.fromEntries(new URLSearchParams(t)) }), listaLoc);
  assert.ok(!h.includes('class="v-faixa"'), `locação com ${t}: lista de sempre`);
}
const locVazia = paginas.paginaVitrine(req({ negocio: 'locacao' }), lista.filter((x) => x.imovel.finalidade !== 'locacao'));
assert.ok(!locVazia.includes('class="v-faixa"') && locVazia.includes('Ainda não há imóvel para alugar'), 'sem imóvel para alugar: o estado honesto de sempre');
console.log('ok · a abertura de locação tem as faixas; com filtro a lista de sempre continua; a venda não muda');
console.log('\nFaixas do portal: ok.');
