// SEO e GEO do portal: robots abre o site aos buscadores e às IAs (e fecha o sistema), sitemap com lastmod,
// llms.txt com os fatos da empresa e a página /sobre com dados estruturados válidos.
const assert = require('assert');
const paginas = require('../src/blog/paginas');
const sobre = require('../src/portal/sobre');

const req = { protocol: 'https', get: () => 'portal.exemplo.test', path: '/sobre' };
const rb = paginas.robots(req);
for (const bot of ['Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'ClaudeBot', 'Google-Extended', 'Applebot', 'facebookexternalhit', 'Meta-ExternalAgent']) assert.ok(rb.includes(`User-agent: ${bot}\n`), `robots sem ${bot}`);
for (const ok of ['Allow: /$', 'Allow: /imoveis', 'Allow: /temas/', 'Allow: /sitemap.xml', 'Allow: /sobre', 'Allow: /llms.txt']) assert.ok(rb.includes(ok), `robots sem ${ok}`);
for (const no of ['Disallow: /entrar', 'Disallow: /api', 'Disallow: /cron', 'Disallow: /v/', 'Disallow: /imoveis/favoritos']) assert.ok(rb.includes(no), `robots sem ${no}`);
assert.ok(rb.trimEnd().endsWith('Sitemap: https://portal.exemplo.test/sitemap.xml'));
// cada grupo termina o bloqueio geral por último (parsers antigos leem a primeira regra que casa)
assert.strictEqual((rb.match(/Disallow: \/\n/g) || []).length, 2);
console.log('ok · robots.txt: buscadores e IAs liberados, /entrar e /api fechados');

const imoveis = [
  { imovel: { cidade: 'Campinas' }, pagina: { slug: 'casa-a', titulo: 'Casa A', publicadoEm: '2026-11-01T10:00:00.000Z', atualizadoEm: '2026-12-01T10:00:00.000Z' } },
  { imovel: { cidade: 'Paulínia' }, pagina: { slug: 'casa-b', titulo: 'Casa B', publicadoEm: '2026-10-01T10:00:00.000Z' } },
];
const bairros = [{ bairro: { nome: 'Cambuí', slug: 'cambui' }, pagina: { resumo: 'Guia', publicadoEm: '2026-10-27T10:00:00.000Z' } }];
const sm = paginas.sitemap(req, [], imoveis, bairros);
for (const u of ['/imoveis<', '/imoveis/signature<', '/sobre<', '/bairros<', '/bairros/cambui<', '/imoveis/casa-a<', '/imoveis/casa-b<']) assert.ok(sm.includes(`https://portal.exemplo.test${u}`), `sitemap sem ${u}`);
assert.ok(/<loc>https:\/\/portal\.exemplo\.test\/imoveis<\/loc><lastmod>2026-12-01T10:00:00\.000Z<\/lastmod>/.test(sm), 'a lista de imóveis usa a data mais recente');
assert.ok(/<loc>[^<]*\/bairros<\/loc><lastmod>2026-10-27/.test(sm));
console.log('ok · sitemap com Signature, Sobre e lastmod nas listas');

const ll = paginas.llms(req, { imoveis, bairros, artigos: [] });
assert.ok(ll.includes('/sobre') && ll.includes('/imoveis/signature') && ll.includes('Campinas, Paulínia'));
console.log('ok · llms.txt com Sobre, Signature e cidades');

const html = sobre.paginaSobre(req, { imoveis, bairros, artigos: [] });
assert.ok(html.includes('<h1>Sobre a '), 'H1');
assert.ok(html.includes('<link rel="canonical" href="https://portal.exemplo.test/sobre">'));
const blocos = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const tipos = blocos.map((b) => b['@type']);
for (const t of ['AboutPage', 'RealEstateAgent', 'BreadcrumbList']) assert.ok(tipos.includes(t), `JSON-LD sem ${t}`);
const ag = blocos.find((b) => b['@type'] === 'RealEstateAgent');
assert.ok(ag.url && ag.url.startsWith('https://'), 'url da imobiliária preenchida');
assert.ok(ag.areaServed.some((c) => c.name === 'Campinas'));
assert.ok(!/"streetAddress"/.test(JSON.stringify(ag)), 'sem endereço de rua inventado');
console.log('ok · /sobre com AboutPage, RealEstateAgent e BreadcrumbList');
