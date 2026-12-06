// Teste do Google Ads (anúncio de 1 clique): o gerador (limites de caracteres, palavras, negativas, política,
// nada de endereço/telefone, imóveis bloqueados), o CSV do Editor, e o fluxo no servidor com a API simulada
// (sem conexão: explica o que falta; conectado: valida, cria PAUSADA e grava o histórico).
//   node test/ads.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-ads-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
delete process.env.DATABASE_URL; delete process.env.PORTAL_DEMONSTRACAO;
process.env.PUBLIC_URL = 'https://house.teste'; // o anúncio só aceita URL final https
for (const k of ['GOOGLE_ADS_DEVELOPER_TOKEN', 'GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID']) delete process.env[k];

const sharp = require('sharp');
const G = require('../src/ads/gerador');

// ================================================================== gerador (unidade)
const BASE = 'https://house.corretordofuturo.app';
const casa = { codigo: 'CA000241', tipo: 'Casa em condomínio', bairro: 'Parque Taquaral', cidade: 'Campinas', uf: 'SP', condominio: 'Residencial das Flores', quartos: 3, suites: 1, vagas: 2, area_util: 180, valor: 1250000, finalidade: 'venda', lazer: 'piscina', logradouro: 'Rua Secreta', numero: '77' };
const ap = { codigo: 'AP7001', tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', quartos: 2, suites: null, vagas: 1, area_util: 68, valor: 690000, valor_locacao: 3500, finalidade: 'venda_locacao' };
const terreno = { codigo: 'TE7002', tipo: 'Terreno', bairro: 'Barão Geraldo', cidade: 'Paulínia', area_total: 450, valor: 380000, finalidade: 'venda' };
const longo = { codigo: 'CA7003', tipo: 'Casa em condomínio', bairro: 'Jardim Botânico das Palmeiras Imperiais', cidade: 'Santa Bárbara d\'Oeste', condominio: 'Residencial Altos da Serra do Japi Fase Três', quartos: 4, suites: 4, vagas: 4, area_util: 420, valor: 3400000 };
const casos = [casa, ap, terreno, longo];

for (const im of casos) {
  for (const negocio of ['venda', 'locacao']) {
    const a = G.gerar(im, { slug: 'pagina-' + im.codigo.toLowerCase() }, BASE, { negocio });
    assert.equal(a.titulos.length, 15, `${im.codigo}: 15 títulos (${a.titulos.length})`);
    assert.equal(a.descricoes.length, 4, `${im.codigo}: 4 descrições`);
    a.titulos.forEach((t) => { assert.ok(t.length <= 30, `título > 30: ${t}`); assert.ok(!/!/.test(t), 'sem ! no título'); });
    a.descricoes.forEach((t) => assert.ok(t.length <= 90, `descrição > 90: ${t}`));
    assert.equal(new Set(a.titulos.map((t) => t.toLowerCase())).size, 15, 'títulos sem repetição');
    assert.ok(a.caminho1.length <= 15 && a.caminho2.length <= 15, 'caminhos até 15');
    assert.ok(a.palavras.length >= 5 && a.palavras.length <= 20, `${im.codigo}: palavras (${a.palavras.length})`);
    a.palavras.forEach((p) => { assert.ok(p.texto.length <= 80 && p.texto.split(' ').length <= 10, `palavra fora do limite: ${p.texto}`); assert.ok(['EXACT', 'PHRASE'].includes(p.correspondencia), 'sem ampla (cara)'); });
    assert.ok(a.palavras.some((p) => p.texto.includes(im.bairro.toLowerCase())), 'palavra com o bairro');
    assert.ok(a.negativas.length >= 20, 'negativas');
    // negativa nunca derruba a própria palavra-chave
    for (const n of a.negativas) for (const p of a.palavras) assert.ok(!(` ${p.texto} `).includes(` ${n} `), `negativa "${n}" bloqueia "${p.texto}"`);
    const txt = JSON.stringify([a.titulos, a.descricoes, a.palavras]);
    assert.ok(!/Rua Secreta|\b77\b/.test(txt), 'nunca o endereço');
    assert.ok(!/\(\d{2}\)|\d{4,5}-\d{4}/.test(txt), 'nunca telefone');
    assert.ok(!/garantid|o melhor|imperd/i.test(txt), 'sem promessa');
    assert.equal(a.status, 'PAUSED');
    assert.ok(a.urlFinal.startsWith(`${BASE}/imoveis/pagina-`) && /utm_source=google/.test(a.urlFinal) && /utm_medium=cpc/.test(a.urlFinal) && new RegExp(`utm_campaign=imovel-${im.codigo.toLowerCase()}`).test(a.urlFinal), 'URL com UTM');
    assert.deepEqual(G.validar(a), [], `${im.codigo}/${negocio}: ${G.validar(a).join(' ')}`);
  }
}
{
  const v = G.gerar(casa, { slug: 'x' }, BASE);
  assert.ok(v.negativas.includes('aluguel') && !v.negativas.includes('comprar'), 'venda nega aluguel');
  assert.ok(v.negativas.includes('minha casa minha vida'), 'imóvel caro nega MCMV');
  assert.ok(v.palavras.some((p) => p.texto.includes('residencial das flores')), 'palavra com o condomínio');
  assert.ok(v.palavras.some((p) => p.texto.includes('3 quartos')), 'palavra com quartos');
  assert.equal(v.geo.cidade, 'Campinas'); assert.equal(v.geo.raioKm, 15); assert.equal(v.geo.lat, -22.9056);
  assert.equal(v.orcamentoDiario, 15); assert.equal(v.cpcMax, 2);
  const l = G.gerar(ap, { slug: 'x' }, BASE, { negocio: 'locacao' });
  assert.equal(l.negocio, 'locacao');
  assert.ok(l.negativas.includes('comprar') && !l.negativas.includes('aluguel'), 'aluguel nega compra');
  assert.ok(l.palavras.every((p) => /alug/.test(p.texto)), 'aluguel: palavras de aluguel');
  assert.ok(l.titulos.includes('Aluguel R$ 3.500/mês'), 'preço do aluguel exato');
  // a pesquisa (CSV) só entra no nível da cidade se não trouxer o nome de outro bairro
  const pr = G.gerar({ codigo: 'AP000446', tipo: 'Apartamento', bairro: 'Jardim Proença', cidade: 'Campinas', quartos: 2, valor: 1150000 }, { slug: 'x' }, BASE);
  assert.ok(!pr.palavras.some((p) => /cambu|nova europa|centro|bonfim/.test(p.texto)), pr.palavras.map((p) => p.texto).join(' | '));
  assert.ok(!pr.negativas.includes('vaga'), '"vaga" nunca é negativa (2 vagas de garagem)');
  // venda_locacao sem pedido = venda; locação sem valor de aluguel cai para venda
  assert.equal(G.gerar(ap, { slug: 'x' }, BASE).negocio, 'venda');
  assert.equal(G.gerar({ ...ap, valor_locacao: null }, { slug: 'x' }, BASE, { negocio: 'locacao' }).negocio, 'venda');
  // editável: orçamento, CPC e raio com teto e piso
  const e = G.gerar(casa, { slug: 'x' }, BASE, { orcamento: 9999, cpcMax: 0.01, raioKm: 2 });
  assert.equal(e.orcamentoDiario, 500); assert.equal(e.cpcMax, 0.3); assert.equal(e.geo.raioKm, 3);
  // títulos editados: corta os longos, tira "!" e a promessa
  const ed = G.gerar(casa, { slug: 'x' }, BASE, { titulos: ['Casa linda!', 'Este título tem mais de trinta caracteres', 'Retorno garantido', 'Casa no Taquaral', 'Agende já'] });
  assert.deepEqual(ed.titulos, ['Casa linda', 'Casa no Taquaral', 'Agende já']);
  // Signature: sem preço
  const sg = G.gerar(longo, { slug: 'x' }, BASE, { semPreco: true });
  assert.ok(!/R\$/.test(JSON.stringify([sg.titulos, sg.descricoes])), 'Signature sem preço');
  // cidade fora da tabela: raio de Campinas, com aviso
  const fora = G.gerar({ ...terreno, cidade: 'Cidade Inventada' }, { slug: 'x' }, BASE);
  assert.ok(/Campinas/.test(fora.geo.origem) && fora.geo.raioKm >= 25);
  // dados ruins
  for (const c of ['CA000195', 'CA000196', 'CA000197', 'CA000198']) assert.ok(G.gerar({ ...casa, codigo: c }, { slug: 'x' }, BASE).problemas.length, `${c} bloqueado`);
  assert.ok(G.gerar({ ...casa, quartos: 33 }, { slug: 'x' }, BASE).problemas.some((p) => /33 quartos/.test(p)), '33 quartos bloqueia');
  assert.ok(G.gerar({ ...casa, valor: null }, { slug: 'x' }, BASE).problemas.length, 'sem preço bloqueia');
  assert.equal(G.gerar(casa, { slug: 'x' }, BASE).problemas.length, 0);
  // validar pega o que o Google recusaria
  assert.ok(G.validar({ ...v, titulos: ['a'.repeat(31), 'b', 'c'] }).some((x) => /30 caracteres/.test(x)));
  assert.ok(G.validar({ ...v, descricoes: ['a'.repeat(91), 'b'] }).some((x) => /90 caracteres/.test(x)));
  assert.ok(G.validar({ ...v, status: 'ENABLED' }).some((x) => /pausada/.test(x)));
  // CSV do Editor
  const csv = G.csvEditor(v);
  const linhas = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.ok(/^Campaign,Campaign Type/.test(linhas[0]));
  assert.ok(linhas.some((l) => /,Paused,pt/.test(l)), 'campanha pausada no CSV');
  assert.ok(linhas.some((l) => /Responsive search ad/.test(l)), 'RSA no CSV');
  assert.equal(linhas.filter((l) => /Campaign Negative Phrase/.test(l)).length, v.negativas.length);
  assert.ok(/TÍTULOS/.test(G.textoPronto(v)) && /PAUSADA/.test(G.textoPronto(v)));
  // operações da API: campanha e grupo pausados, trava contra status ativo
  const API = require('../src/ads/googleads');
  const ops = API.operacoes(v, '284-697-6886');
  const camp = ops.find((o) => o.campaignOperation).campaignOperation.create;
  assert.equal(camp.status, 'PAUSED'); assert.equal(camp.advertisingChannelType, 'SEARCH'); assert.equal(camp.networkSettings.targetContentNetwork, false);
  assert.equal(ops.find((o) => o.adGroupOperation).adGroupOperation.create.status, 'PAUSED');
  assert.ok(camp.resourceName.startsWith('customers/2846976886/'));
  assert.equal(ops.find((o) => o.campaignBudgetOperation).campaignBudgetOperation.create.amountMicros, '15000000');
  assert.equal(ops.filter((o) => o.adGroupCriterionOperation).length, v.palavras.length);
  assert.equal(ops.filter((o) => o.campaignCriterionOperation && o.campaignCriterionOperation.create.negative).length, v.negativas.length);
  console.log('ok · gerador: 15 títulos ≤30, 4 descrições ≤90, palavras e negativas, sem endereço/telefone, bloqueados, CSV, operações pausadas');
}

// ================================================================== servidor (API do Google simulada)
const cfg = require('../src/config');
const { run, one, all } = require('../src/db');
const fetchReal = global.fetch;
const chamadas = [];
let mutateFalha = null;
global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('https://oauth2.googleapis.com/token')) { chamadas.push({ u, corpo: String(op.body || '') }); return new Response(JSON.stringify({ access_token: 'ya29.teste', refresh_token: 'rt-teste-secreto' })); }
  if (u.startsWith('https://googleads.googleapis.com/')) {
    const corpo = JSON.parse(op.body || '{}');
    chamadas.push({ u, corpo, h: op.headers });
    if (/googleAds:mutate$/.test(u)) {
      if (mutateFalha) return new Response(JSON.stringify({ error: { code: 403, message: 'denied', details: [{ errors: [{ errorCode: { authorizationError: 'CUSTOMER_NOT_ENABLED' }, message: "The customer account can't be accessed because it is not yet enabled or has been deactivated." }] }] } }), { status: 403 });
      if (corpo.validateOnly) return new Response(JSON.stringify({}));
      return new Response(JSON.stringify({ mutateOperationResponses: corpo.mutateOperations.map((o) => (o.campaignOperation ? { campaignResult: { resourceName: 'customers/2846976886/campaigns/555' } } : o.adGroupOperation ? { adGroupResult: { resourceName: 'customers/2846976886/adGroups/666' } } : o.adGroupAdOperation ? { adGroupAdResult: { resourceName: 'customers/2846976886/adGroupAds/666~777' } } : {})) }));
    }
    if (/googleAds:search$/.test(u)) return new Response(JSON.stringify({ results: [{ campaign: { id: '555', status: 'PAUSED' } }] }));
  }
  if (u.startsWith('https://raw.githubusercontent.com/')) return new Response('', { status: 404 });
  return fetchReal(url, op);
};

(async () => {
  const PASTA = path.join(cfg.DATA_DIR, 'teste-ads'); fs.mkdirSync(PASTA, { recursive: true });
  let fid = 9700;
  const imovel = async (codigo, extra = {}) => {
    const d = { tipo: 'Apartamento', bairro: 'Cambuí', quartos: 3, valor: 980000, ...extra };
    const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,valor,descricao)
      VALUES(?,?,'publicado','Rua Secreta','77',?,'Campinas','SP',?,1,2,110,?,'')`, codigo, d.tipo, d.bairro, d.quartos, d.valor).lastInsertRowid);
    const buf = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 90, g: 90, b: 140 } } }).jpeg().toBuffer();
    fs.writeFileSync(path.join(PASTA, `${codigo}.jpg`), buf);
    run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', ++fid, id, 'Fotos', `${codigo}.jpg`, 'image/jpeg', buf.length, `teste-ads/${codigo}.jpg`);
    return id;
  };
  const idOk = await imovel('AP9801');
  const idRuim = await imovel('CA000196', { tipo: 'Casa' });
  const id33 = await imovel('CA9802', { tipo: 'Casa', quartos: 33 });
  const idFora = Number(run(`INSERT INTO imoveis(codigo,tipo,status,bairro,cidade,valor) VALUES('AP9803','Apartamento','captacao','Cambuí','Campinas',500000)`).lastInsertRowid);

  const app = require('../server');
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body) => {
    const r = await fetchReal(base + url, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && /hh_sessao/.test(sc)) cookie = sc.split(';')[0];
    const t = await r.text(); let j = t; try { j = JSON.parse(t); } catch { /* texto */ }
    return { s: r.status, j, h: r.headers, t };
  };
  try {
    // sem login: nada
    assert.equal((await req('GET', `/api/ads/imoveis/${idOk}/previa`)).s, 401);
    const st = await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' });
    assert.ok(st.s < 400, JSON.stringify(st.j));

    // prévia
    const p = await req('GET', `/api/ads/imoveis/${idOk}/previa`);
    assert.equal(p.s, 200, JSON.stringify(p.j));
    const a = p.j.anuncio;
    assert.equal(a.titulos.length, 15); assert.equal(a.descricoes.length, 4); assert.deepEqual(a.erros, []); assert.deepEqual(a.problemas, []);
    assert.ok(a.urlFinal.includes('/imoveis/') && a.urlFinal.includes('utm_campaign=imovel-ap9801'));
    assert.ok(!/Rua Secreta/.test(JSON.stringify(p.j)), 'a prévia nunca leva o endereço');
    assert.equal(p.j.estado.conectado, false); assert.equal(p.j.estado.appPronto, false); assert.equal(p.j.estado.conta, '284-697-6886');
    assert.ok(p.j.estado.faltam.some((f) => /DEVELOPER_TOKEN/.test(f)) && p.j.estado.faltam.some((f) => /CLIENT_ID/.test(f)));
    assert.ok(/TÍTULOS/.test(p.j.texto));
    // editável
    const p2 = await req('GET', `/api/ads/imoveis/${idOk}/previa?orcamento=22,5&cpcMax=1.2&raioKm=8`);
    assert.equal(p2.j.anuncio.orcamentoDiario, 22.5); assert.equal(p2.j.anuncio.cpcMax, 1.2); assert.equal(p2.j.anuncio.geo.raioKm, 8);

    // bloqueios: dados ruins, 33 quartos, fora do portal
    const r1 = await req('GET', `/api/ads/imoveis/${idRuim}/previa`); assert.ok(r1.j.anuncio.problemas.length, 'CA000196 bloqueado');
    assert.equal((await req('POST', `/api/ads/imoveis/${idRuim}/criar`, {})).s, 422);
    assert.equal((await req('GET', `/api/ads/imoveis/${idRuim}/csv`)).s, 422);
    const r33 = await req('GET', `/api/ads/imoveis/${id33}/previa`); assert.ok(r33.j.anuncio.problemas.some((x) => /33 quartos/.test(x)));
    assert.equal((await req('GET', `/api/ads/imoveis/${idFora}/previa`)).s, 409, 'fora do portal');

    // CSV funciona sem a API
    const csv = await req('GET', `/api/ads/imoveis/${idOk}/csv`);
    assert.equal(csv.s, 200); assert.ok(/text\/csv/.test(csv.h.get('content-type'))); assert.ok(/attachment; filename="google-ads-ap9801.csv"/.test(csv.h.get('content-disposition')));
    assert.ok(/Responsive search ad/.test(csv.t) && /Paused/.test(csv.t));

    // sem as chaves do app: criar explica o que falta (409), nada chamado no Google
    const semApp = await req('POST', `/api/ads/imoveis/${idOk}/criar`, {});
    assert.equal(semApp.s, 409); assert.ok(/GOOGLE_ADS_DEVELOPER_TOKEN/.test(semApp.j.erro));
    assert.equal((await req('GET', '/api/ads/conectar')).s, 409);
    assert.ok(!chamadas.some((c) => c.u.includes('googleads')), 'nenhuma chamada ao Google sem configuração');

    // com as chaves (simuladas), mas sem conectar
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN = 'dev-teste'; process.env.GOOGLE_ADS_CLIENT_ID = 'cid.apps.googleusercontent.com'; process.env.GOOGLE_ADS_CLIENT_SECRET = 'cs-teste';
    const semCon = await req('POST', `/api/ads/imoveis/${idOk}/criar`, {});
    assert.equal(semCon.s, 409); assert.ok(/não está conectado/.test(semCon.j.erro));
    const lk = await req('GET', '/api/ads/conectar');
    assert.equal(lk.s, 200); const url = new URL(lk.j.url);
    assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/adwords'); assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.ok(url.searchParams.get('redirect_uri').endsWith('/ads/retorno/google'));
    // volta com state errado: não conecta
    const ruim = await req('GET', '/ads/retorno/google?code=x&state=ads.1.1.zzz');
    assert.equal(ruim.s, 302); assert.ok(/expirou/.test(decodeURIComponent(ruim.h.get('location'))));
    // volta certa: guarda o refresh cifrado
    const ok = await req('GET', `/ads/retorno/google?code=abc&state=${encodeURIComponent(url.searchParams.get('state'))}`);
    assert.equal(ok.s, 302); assert.ok(/conectado/.test(decodeURIComponent(ok.h.get('location'))), ok.h.get('location'));
    const guardado = one("SELECT valor FROM config WHERE chave='ads_google_conexao'").valor;
    assert.ok(!guardado.includes('rt-teste-secreto'), 'refresh token cifrado');
    assert.equal((await req('GET', '/api/ads/estado')).j.conectado, true);
    assert.ok(!JSON.stringify((await req('GET', '/api/ads/estado')).j).includes('dev-teste'), 'estado nunca mostra segredo');

    // criar: valida antes, cria pausada, confere, grava
    chamadas.length = 0;
    const cr = await req('POST', `/api/ads/imoveis/${idOk}/criar`, { orcamento: '12', cpcMax: '1,5', raioKm: '10' });
    assert.equal(cr.s, 200, JSON.stringify(cr.j));
    assert.equal(cr.j.campanhaId, '555'); assert.equal(cr.j.status, 'PAUSED');
    const muts = chamadas.filter((c) => /mutate$/.test(c.u));
    assert.equal(muts.length, 2); assert.equal(muts[0].corpo.validateOnly, true, 'primeiro valida'); assert.ok(!muts[1].corpo.validateOnly);
    assert.ok(muts[1].u.includes('/v26/customers/2846976886/'));
    assert.equal(muts[1].h['developer-token'], 'dev-teste');
    const ops = muts[1].corpo.mutateOperations;
    assert.equal(ops.find((o) => o.campaignOperation).campaignOperation.create.status, 'PAUSED');
    assert.equal(ops.find((o) => o.campaignBudgetOperation).campaignBudgetOperation.create.amountMicros, '12000000');
    assert.equal(ops.find((o) => o.adGroupOperation).adGroupOperation.create.cpcBidMicros, '1500000');
    assert.ok(!JSON.stringify(ops).includes('Rua Secreta'));
    const h = all('SELECT * FROM ads_anuncios WHERE imovel_id=? ORDER BY id', idOk);
    assert.ok(h.some((x) => x.status === 'pausada' && x.campanha_id === '555' && x.orcamento_diario === 12));
    assert.ok(h.some((x) => x.status === 'exportado'));
    // conta não habilitada (sem faturamento): erro claro e registrado
    mutateFalha = true;
    const nf = await req('POST', `/api/ads/imoveis/${idOk}/criar`, {});
    assert.equal(nf.s, 502); assert.ok(/284-697-6886 ainda não está ativa/.test(nf.j.erro), nf.j.erro);
    assert.ok(all("SELECT * FROM ads_anuncios WHERE status='erro'").length === 1);
    const hist = await req('GET', `/api/ads/imoveis/${idOk}/historico`);
    assert.ok(hist.j.historico.length >= 3 && !('dados' in hist.j.historico[0]));
    console.log('ok · servidor: prévia, bloqueios, CSV sem API, o que falta, OAuth com state, valida→cria PAUSADA→confere, histórico');
  } finally { srv.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
