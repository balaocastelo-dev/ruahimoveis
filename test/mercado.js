// Teste do Mercado (Bairro → Rua → Imóvel), do 3D por imóvel do Fisguei e da foto de fachada (Google simulado).
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-mk-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.MERCADO_CACHE_S = '0';
delete process.env.DATABASE_URL; delete process.env.GOOGLE_MAPS_KEY;
const assert = require('assert');
const O = require('../src/condominios/overpass');
O.overpass = async () => ({ elements: [] });
const app = require('../server');
const { run } = require('../src/db');

// Google simulado (só as URLs do Street View); o resto passa para o fetch de verdade (o servidor local)
const fetchReal = global.fetch; let chamadasGoogle = 0;
global.fetch = async (url, op) => {
  const u = String(url);
  if (u.includes('streetview/metadata')) { chamadasGoogle++; return new Response(JSON.stringify({ status: 'OK', copyright: '© Google', pano_id: 'abc', location: { lat: -22.90180, lng: -47.07570 }, date: '2025-03' })); }
  if (u.includes('maps.googleapis.com/maps/api/streetview')) { chamadasGoogle++; return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])); }
  return fetchReal(url, op);
};

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body) => {
    const r = await fetchReal(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j };
  };
  const ok = (r, msg) => { if (r.s >= 400) { console.error('FALHOU', msg, r.s, r.j); process.exit(1); } console.log('ok ·', msg); return r.j; };
  ok(await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' }), 'setup');

  const add = (id, bairro, rua, num, valor, area, part, lat, lon, tipo = 'Apartamento') => run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,lat,lon,status,fotos)
    VALUES(?,?,?,?,?,'Campinas',?,?,?,?,?,'novo',?)`, id, tipo, rua, num, bairro, valor, area, part ? 'particular' : 'imobiliaria', lat, lon, JSON.stringify(['https://exemplo.com/f.jpg']));
  add('m1', 'Cambuí', 'Rua Coronel Quirino', '1000', 1500000, 150, 1, -22.90172, -47.07559);
  add('m2', 'CAMBUI', 'Rua Coronel Quirino', '1200', 2500000, 200, 0, -22.9019, -47.0757);
  add('m3', 'Cambuí', 'Rua Maria Monteiro', '50', 1200000, 120, 0, -22.9010, -47.0750);
  add('m4', 'Taquaral', 'Rua Hermantino Coelho', '10', 3000000, 300, 1, -22.87, -47.05, 'Casa');
  add('m5', 'Taquaral', 'Rua X', '1', 800000, 90, 1, -22.87, -47.05);  // abaixo de 1 mi
  // o mesmo imóvel anunciado de novo (outra imobiliária, outro bairro escrito, preço novo e metragem 1 m² diferente)
  add('m7', 'Cambuí', 'R. Coronel Quirino', '1000', 1450000, 151, 0, -22.90172, -47.07559);
  add('m8', 'Taquaral', 'Rua Hermantino Coelho', '10', 3000000, 300, 0, -22.87, -47.05, 'Casa Padrão');
  run("INSERT INTO fisguei_anuncios(fisgar_id,tipo,bairro,cidade,valor,status) VALUES('m6','Apartamento','Centro','Valinhos',5000000,'novo')"); // outra cidade

  // a tela agrupa por cidade: Campinas e Valinhos aparecem, cada uma com a sua contagem; ?cidade= restringe
  const tudoR = ok(await req('GET', '/api/mercado/resumo'), 'resumo (≥ R$ 1 mi, todas as cidades)');
  assert.equal(tudoR.total, 5); assert.deepEqual(tudoR.cidades.map((c) => [c.chave, c.n]), [['CAMPINAS', 4], ['VALINHOS', 1]]);
  const r = ok(await req('GET', '/api/mercado/resumo?cidade=CAMPINAS'), 'resumo (≥ R$ 1 mi, só Campinas)');
  assert.equal(r.total, 4); assert.equal(r.anuncios, 6); assert.equal(r.repetidos, 2); assert.equal(r.bairros.length, 2);
  assert.equal(r.cidades.length, 2, 'a lista de cidades continua inteira para dar para trocar de cidade');
  const camb = r.bairros.find((b) => b.chave === 'CAMBUI'); assert.equal(camb.n, 3, 'junta Cambuí e CAMBUI'); assert.equal(camb.nome, 'Cambuí');
  assert.equal((await req('GET', '/api/mercado/resumo?min=0&cidade=CAMPINAS')).j.total, 5);
  assert.equal((await req('GET', '/api/mercado/resumo?particular=1')).j.total, 2);
  const ruas = ok(await req('GET', '/api/mercado/ruas?bairro=CAMBUI'), 'ruas do bairro'); assert.equal(ruas[0].nome, 'Rua Coronel Quirino'); assert.equal(ruas[0].n, 2);
  const im = ok(await req('GET', '/api/mercado/imoveis?bairro=CAMBUI&rua=RUA%20CORONEL%20QUIRINO'), 'imóveis da rua'); assert.deepEqual(im.map((x) => x.numero), ['1000', '1200']);
  assert.ok(im.every((x) => x.situ && x.situ.estado === 'livre')); console.log('   cartões prontos para localizar o proprietário');
  // ---- lista direta por cidade (sem escolher bairro nem rua), ordenada e em páginas ----
  const l0 = ok(await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&ord=menor'), 'lista direta: imóveis já no primeiro pedido');
  assert.equal(l0.total, 5); assert.deepEqual(l0.itens.map((x) => x.valor_min || x.valor), [800000, 1200000, 1450000, 2500000, 3000000], 'menor preço primeiro');
  assert.ok(l0.itens.every((x) => x.foto && x.ref && x.situ && x.cidade === 'Campinas'), 'cartões com foto, referência, situação e cidade');
  assert.equal(l0.localizaveis, 5, 'os 5 de Campinas têm rua e número');
  const l1 = (await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&ord=maior')).j; assert.equal(l1.itens[0].valor, 3000000, 'maior preço primeiro');
  const pg = (await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&ord=menor&off=2&lim=2')).j; assert.equal(pg.total, 5); assert.equal(pg.itens.length, 2); assert.equal(pg.itens[0].id, l0.itens[2].id, 'paginação por off/lim');
  const fx = (await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=1000000&max=2000000&ord=menor')).j; assert.deepEqual(fx.itens.map((x) => x.valor_min || x.valor), [1200000, 1450000], 'faixa de preço (mín. e máx.)');
  const val = (await req('GET', '/api/mercado/lista?cidade=VALINHOS&min=0')).j; assert.equal(val.total, 1, 'cada cidade na sua lista'); assert.equal(val.localizaveis, 0, 'Valinhos sem rua e número');
  assert.equal((await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&bairro=CAMBUI')).j.total, 3, 'bairro é filtro opcional');
  assert.equal((await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&rua=quirino')).j.total, 2, 'rua é filtro opcional (parte do nome)');
  const bR = (await req('GET', '/api/mercado/resumo?cidade=CAMPINAS&min=0&bairro=CAMBUI')).j, bL = (await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&bairro=CAMBUI')).j;
  assert.equal(bR.total, bL.total, 'o total do resumo bate com o da lista'); assert.equal(bR.bairros.find((b) => b.chave === 'CAMBUI').n, bL.total, 'e com a contagem do bairro');
  assert.equal((await req('GET', '/api/mercado/lista?cidade=CAMPINAS&min=0&ord=invalida')).j.itens.length, 5, 'ordem desconhecida cai na padrão');
  assert.equal((await req('GET', '/api/mercado/lista?cidade=CAMPINAS&cat=casas&min=0')).j.total, 1, 'vitrine de casas');

  const loc = ok(await req('POST', '/api/fisguei/localizar', { ids: [im[0].id] }), 'localizar proprietário pela vitrine'); assert.equal(loc.criados, 1);
  const im2 = ok(await req('GET', '/api/mercado/imoveis?bairro=CAMBUI&rua=RUA%20CORONEL%20QUIRINO'), 'situação depois do pedido'); assert.equal(im2.find((x) => x.id === im[0].id).situ.estado, 'fila');
  assert.equal(im[0].anuncios, 2); assert.equal(im[0].valor_min, 1450000); assert.equal(im[0].outros.length, 1);
  const ig = ok(await req('GET', `/api/mercado/iguais/${im[0].id}`), 'outros anúncios do mesmo imóvel'); assert.equal(ig.length, 1);
  assert.equal(im[0].foto, 'https://exemplo.com/f.jpg'); assert.match(im[0].ref, /^FG-/);
  assert.equal(ok(await req('GET', '/api/mercado/mapa'), 'mapa').length, 4);
  // lotes diferentes no mesmo endereço, sem metragem e com preços diferentes, continuam separados
  const { unicos } = require('../src/routes/mercado');
  assert.equal(unicos([{ id: 1, tipo: 'Terreno', logradouro: 'Av A', numero: '1', valor: 1e6 }, { id: 2, tipo: 'Terreno', logradouro: 'Avenida A', numero: '1', valor: 1.2e6 }, { id: 3, tipo: 'Terreno', logradouro: 'A', numero: '1', valor: 1e6 }]).length, 2);

  // 3D da rua (prédios da base de blocos do teste dos condomínios)
  for (const arq of ['condominio-predios3d.jsonl', 'condominio-mapa3d.jsonl']) {
    const tab = arq.includes('mapa') ? 'mapa3d' : 'predios3d';
    for (const l of fs.readFileSync(path.join(__dirname, arq), 'utf8').split('\n').filter(Boolean)) { const t = JSON.parse(l); run(`INSERT INTO ${tab}(tile,dados) VALUES(?,?)`, t.t, Buffer.from(t.d, 'base64')); }
  }
  const c3 = ok(await req('GET', `/api/mercado/3d/${im[0].id}`), '3D da rua do imóvel');
  assert.ok(c3.cena.predios.length > 50 && c3.cena.predios.some((b) => b.alvo), 'imóvel destacado'); assert.equal(c3.imovel.codigo, im[0].ref);
  const casa = ok(await req('GET', `/api/mercado/3d/${r.bairros.find((b) => b.chave === 'TAQUARAL') && (await req('GET', '/api/mercado/imoveis?bairro=TAQUARAL')).j[0].id}`), '3D de casa');
  assert.ok(casa.cena.alvo.casa);
  ok(await req('GET', `/api/mercado/perto/${im[0].id}`), 'perto do imóvel');

  // fachada: sem chave não chama o Google; com chave busca uma vez e guarda
  let f = await fetchReal(`${base}/api/fachada?ref=fg${im[0].id}`, { headers: { cookie } }); assert.equal(f.status, 404); assert.equal(chamadasGoogle, 0);
  assert.equal((await req('GET', '/api/mapas/config')).j.fachada, false);
  process.env.GOOGLE_MAPS_KEY = 'teste';
  f = await fetchReal(`${base}/api/fachada?ref=fg${im[0].id}`, { headers: { cookie } }); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/jpeg');
  f = await fetchReal(`${base}/api/fachada?ref=fg${im[0].id}`, { headers: { cookie } }); assert.equal(f.status, 200);
  assert.equal(chamadasGoogle, 2, 'segunda vez sai do banco, sem pagar de novo'); console.log('ok · fachada guardada (paga uma vez)');
  assert.equal((await req('GET', '/api/mapas/config')).j.google3d, true);
  assert.equal((await fetchReal(`${base}/api/fachada?ref=xx1`, { headers: { cookie } })).status, 404);

  // ---------- as quatro vitrines ----------
  const addV = (id, tipo, fin, valor, extra = {}) => run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,finalidade,logradouro,numero,bairro,cidade,valor,area_util,area_total,anunciante_tipo,lat,lon,status,fotos)
    VALUES(?,?,?,?,?,'Cambuí','Campinas',?,?,?,'particular',-22.9,-47.07,'novo',?)`, id, tipo, fin, extra.rua || 'Rua V', extra.num || id.replace(/\D/g, ''), valor, extra.au || null, extra.at || null, JSON.stringify(['https://exemplo.com/' + id + '.jpg']));
  addV('v1', 'Terreno', 'Residencial', 1200000, { at: 600 });
  addV('v2', 'Terreno', 'Comercial', 2000000, { at: 1000 });
  addV('v3', 'Galpão', 'Comercial', 3000000, { au: 1500 });
  addV('v4', 'Casa Padrão', 'Comercial', 1500000, { au: 300 });
  addV('v5', 'Sala Comercial', 'Comercial', 1100000, { au: 80 });
  addV('v6', 'Apartamento Padrão', 'Residencial', 600000, { au: 70 });
  addV('v7', 'Sobrado', 'Residencial', 1300000, { au: 250 });
  const { categoria, subtipo } = require('../src/routes/mercado');
  assert.equal(categoria({ tipo: 'Galpão', finalidade: 'Comercial' }), 'comerciais');
  assert.equal(categoria({ tipo: 'Casa Padrão', finalidade: 'Comercial' }), 'comerciais');
  assert.equal(categoria({ tipo: 'Terreno', finalidade: 'Comercial' }), 'terrenos');
  assert.equal(categoria({ tipo: 'Apartamento Padrão' }), 'apartamentos');
  assert.equal(categoria({ tipo: 'Outros', finalidade: 'Residencial' }), 'casas');
  assert.equal(subtipo({ tipo: 'Galpão', finalidade: 'Comercial' }), 'Galpão / barracão');
  const rt = ok(await req('GET', '/api/mercado/resumo?cat=terrenos'), 'vitrine Terrenos');
  assert.equal(rt.total, 2); assert.equal(rt.categorias.terrenos.n, 2); assert.equal(rt.categorias.apartamentos.n, 6, 'apartamentos: qualquer valor por padrão (todas as cidades)');
  assert.deepEqual(rt.subtipos.map((x) => x.nome).sort(), ['Terreno comercial', 'Terreno residencial']);
  assert.equal(rt.m2, Math.round(((1200000 / 600) + (2000000 / 1000)) / 2), 'R$/m² do terreno pela área total');
  assert.ok(rt.bairros[0].foto, 'bairro com foto de capa');
  const rc = ok(await req('GET', '/api/mercado/resumo?cat=comerciais'), 'vitrine Salas e barracões'); assert.equal(rc.total, 3);
  assert.equal((await req('GET', '/api/mercado/resumo?cat=comerciais&sub=' + encodeURIComponent('Galpão / barracão'))).j.total, 1);
  const rca = ok(await req('GET', '/api/mercado/resumo?cat=casas'), 'vitrine Casas'); assert.equal(rca.total, 2, 'casa + sobrado (casa comercial fica fora)');
  const rap = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos'), 'vitrine Apartamentos'); assert.equal(rap.total, 6);
  const ruasT = ok(await req('GET', '/api/mercado/ruas?cat=terrenos&bairro=CAMBUI'), 'ruas dos terrenos'); assert.ok(ruasT[0].foto);
  const imT = ok(await req('GET', '/api/mercado/imoveis?cat=terrenos&bairro=CAMBUI&rua=RUA%20V'), 'terrenos da rua'); assert.equal(imT.length, 2); assert.equal(imT[0].area_util, 600); assert.match(imT[0].subtipo, /Terreno/);
  assert.equal(ok(await req('GET', '/api/mercado/mapa?cat=comerciais'), 'mapa da vitrine').length, 3);

  // ---------- o Radar também entra na vitrine (sem repetir o que já está no Fisguei) ----------
  run("INSERT INTO oportunidades(portal,link,titulo,tipo,bairro,logradouro,numero,area,valor,status,foto,anunciante_tipo) VALUES('Chaves na Mão','https://x/ap','Apto no Cambuí','Apartamento','Cambuí','Rua W','10',120,900000,'nova','https://exemplo.com/apto.jpg','particular')");
  const ap2 = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos'), 'vitrine com o Radar'); assert.equal(ap2.total, 7); assert.equal(ap2.doRadar, 1);
  const imR = ok(await req('GET', '/api/mercado/imoveis?cat=apartamentos&bairro=CAMBUI&rua=RUA%20W'), 'apto do Radar na rua');
  assert.equal(imR.length, 1); assert.equal(imR[0].origem, 'op'); assert.equal(imR[0].href, '#/fisguei'); assert.match(imR[0].ref, /^OP-/); assert.equal(imR[0].foto, 'https://exemplo.com/apto.jpg');
  const lR = ok(await req('GET', '/api/mercado/lista?cat=apartamentos&cidade=CAMPINAS&min=0&rua=rua%20w'), 'lista direta traz o apto do Radar'); assert.equal(lR.itens.length, 1); assert.equal(lR.itens[0].origem, 'op'); assert.equal(lR.itens[0].cidade, 'Campinas');
  const opId = imR[0].oid;
  run("INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,status,oportunidade_id) VALUES('w1','Apartamento','Rua W','10','Cambuí','Campinas',900000,120,'captado',?)", opId);
  assert.equal((await req('GET', '/api/mercado/resumo?cat=apartamentos')).j.doRadar, 0, 'já no Fisguei: não repete');

  // ---------- painel de captação (Radar + Fisguei) ----------
  run("INSERT INTO oportunidades(portal,link,titulo,tipo,bairro,valor,status,foto) VALUES('Chaves na Mão','https://x/1','Casa no Cambuí','Casa','Cambuí',2000000,'nova','https://exemplo.com/op.jpg')");
  const cp = ok(await req('GET', '/api/captacao/painel'), 'painel de captação');
  assert.ok(cp.kpis.base >= 14); assert.equal(cp.funil.length, 8); assert.equal(cp.serie.dias.length, 30);
  assert.equal(cp.novasOp[0].foto, 'https://exemplo.com/op.jpg'); assert.ok(cp.novosFg.every((a) => a.foto));
  assert.ok(cp.bairros.some((b) => /Cambu/i.test(b.nome) && b.radar === 2));
  assert.equal(cp.vitrines.find((v) => v.chave === 'terrenos').n, 2);

  // ---------- busca em toda a base: código, endereço, dono, telefone ----------
  const m2id = (await req('GET', '/api/mercado/imoveis?bairro=CAMBUI&rua=RUA%20CORONEL%20QUIRINO')).j.find((x) => x.numero === '1200').id;
  const b1 = ok(await req('GET', '/api/mercado/busca?q=FG-' + String(m2id).padStart(5, '0')), 'busca pelo código FG');
  assert.equal(b1.imoveis[0].id, m2id); assert.equal(b1.imoveis[0].motivo, 'código'); assert.equal(b1.imoveis[0].vitrine, 'apartamentos'); assert.ok(b1.imoveis[0].situ);
  const b2 = ok(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('coronel quirino 1200')), 'busca por rua e número');
  assert.equal(b2.imoveis.length, 1); assert.equal(b2.imoveis[0].numero, '1200');
  const pes = run("INSERT INTO fisguei_pessoas(anuncio_id,chave,nome,relacao,consultado) VALUES(?,?,?,?,1)", m2id, 'n:jose', 'JOSE DA SILVA PRADO', 'Possível proprietário').lastInsertRowid;
  run("INSERT INTO fisguei_contatos(pessoa_id,tipo,valor) VALUES(?,'tel','5519991234567')", pes);
  const b3 = ok(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('José da Silva')), 'busca pelo nome do dono (com acento)');
  assert.equal(b3.imoveis[0].id, m2id); assert.match(b3.imoveis[0].motivo, /^dono: JOSE/);
  const b4 = ok(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('(19) 99123-4567')), 'busca pelo telefone do dono');
  assert.equal(b4.imoveis[0].id, m2id);
  assert.equal(ok(await req('GET', '/api/mercado/busca?q=zzzqqq'), 'busca sem resultado').imoveis.length, 0);

  // ---------- carteira: buscar pelo dono e localizar o proprietário sem voltar às vitrines ----------
  const novo = ok(await req('POST', '/api/imoveis', { tipo: 'Casa', status: 'captacao', logradouro: 'Rua das Palmeiras', numero: '77', bairro: 'Taquaral', cidade: 'Campinas', uf: 'SP', valor: 1800000,
    proprietario: { nome: 'Maria Aparecida Teste', telefone: '(19) 98888-1111' } }), 'imóvel cadastrado na carteira');
  const imId = novo.id;
  assert.equal(ok(await req('GET', '/api/imoveis?q=' + encodeURIComponent('Maria Aparecida')), 'carteira: busca pelo nome do dono').length, 1);
  assert.equal(ok(await req('GET', '/api/imoveis?q=98888'), 'carteira: busca pelo telefone do dono').length, 1);
  const bc = ok(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('Maria Aparecida')), 'busca da base acha a carteira');
  assert.equal(bc.carteira.length, 1); assert.equal(bc.carteira[0].id, imId);
  const sem = ok(await req('POST', '/api/imoveis', { tipo: 'Casa', status: 'captacao', bairro: 'Cambuí', cidade: 'Campinas', uf: 'SP', valor: 1500000 }), 'imóvel sem endereço');
  assert.equal((await req('POST', `/api/imoveis/${sem.id}/localizar-dono`)).s, 400, 'sem rua e número não busca');
  const ld = ok(await req('POST', `/api/imoveis/${imId}/localizar-dono`), 'localizar proprietário pela carteira');
  assert.equal(ld.criados, 1); assert.ok(ld.anuncio_id);
  assert.equal((await req('POST', `/api/imoveis/${imId}/localizar-dono`)).j.ja, true, 'não duplica a busca');
  const fichaC = ok(await req('GET', `/api/imoveis/${imId}`), 'ficha mostra a busca'); assert.equal(fichaC.busca_dono.status, 'fila'); assert.equal(fichaC.origem, 'cadastro');
  const resumoDepois = ok(await req('GET', '/api/mercado/resumo?min=0'), 'o endereço da carteira não entra nas vitrines');
  assert.equal(resumoDepois.base, (await req('GET', '/api/mercado/resumo?min=0')).j.base);
  assert.ok(!(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('palmeiras 77'))).j.imoveis.length, 'nem na busca da base');
  const lote = ok(await req('POST', '/api/imoveis/localizar-dono', { ids: [imId, sem.id] }), 'localizar vários pela carteira'); assert.equal(lote.ja, 1); assert.equal(lote.sem_endereco, 1);

  // ---------- preços absurdos: só esconde na leitura (nada é apagado no banco) ----------
  const antesAp = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos&min=0'), 'resumo aptos antes dos absurdos');
  const antesCa = ok(await req('GET', '/api/mercado/resumo?cat=casas&min=0'), 'resumo casas antes');
  const addAbs = (id, tipo, valor, area, aluguel) => run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,aluguel,area_util,anunciante_tipo,status,fotos)
    VALUES(?,?,?,?,?,'Campinas',?,?,?,'imobiliaria','novo',?)`, id, tipo, 'Rua Teste Absurdo', '1', 'Cambuí', valor, aluguel, area, JSON.stringify(['https://exemplo.com/f.jpg']));
  addAbs('abs1', 'Apartamento', 435000000, 57, null); // typo de zeros
  addAbs('abs2', 'Casa Padrão', 2147483647, 125, null); // overflow int32
  addAbs('abs3', 'Casa Padrão', 639, 82, null);
  addAbs('abs4', 'Apartamento', 20000, 37, null);
  addAbs('abs5', 'Apartamento', 22000000, 365, null); // R$ 60 mil/m², typo
  addAbs('abs6', 'Apartamento', null, 76, 930000); // venda no campo de aluguel
  addAbs('abs7', 'Quitinete', null, 30, 270000);
  addAbs('abs8', 'Galpão', 999999999, 1000, null); // sentinela
  addAbs('ok1', 'Apartamento', 15500000, 711, null); // cobertura real no Cambuí: permanece
  addAbs('ok2', 'Casa em Condomínio', 22300000, 3900, 125000); // Alphaville: permanece na venda e na locação
  addAbs('ok3', 'Apartamento', 9000000, 317, 40000); // locação real de cobertura

  const ap = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos&min=0'), 'resumo esconde aptos absurdos e mantém a cobertura');
  assert.equal(ap.total, antesAp.total + 2, 'só entram 15,5 mi (711 m²) e 9 mi (317 m²)');
  const listaAp = ok(await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&ord=maior&lim=8'), 'lista de aptos bate com o resumo');
  assert.equal(listaAp.total, ap.total);
  assert.equal(listaAp.itens[0].valor, 15500000, 'maior preço é a cobertura real, não os 435 mi');
  assert.ok(listaAp.itens.every((x) => x.valor >= 50000 && x.valor <= 50e6));

  const cas = ok(await req('GET', '/api/mercado/resumo?cat=casas&min=0'), 'casas: esconde sentinela e R$ 639');
  assert.equal(cas.total, antesCa.total + 1, 'só entra a casa de 22,3 mi');
  const listaCa = ok(await req('GET', '/api/mercado/lista?cat=casas&min=0&ord=maior&lim=3'), 'lista de casas bate com o resumo');
  assert.equal(listaCa.total, cas.total);
  assert.equal(listaCa.itens[0].valor, 22300000);

  const locAp = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos&neg=locacao&min=0'), 'locação de apto esconde R$ 930 mil/mês');
  const locLista = ok(await req('GET', '/api/mercado/lista?cat=apartamentos&neg=locacao&min=0&ord=maior'), 'lista de locação bate');
  assert.equal(locLista.total, locAp.total);
  assert.ok(locLista.itens.every((x) => x.valor <= 80000));
  assert.ok(locLista.itens.some((x) => x.valor === 40000), 'aluguel de R$ 40 mil da cobertura permanece');

  const locCa = ok(await req('GET', '/api/mercado/lista?cat=casas&neg=locacao&min=0&ord=maior'), 'locação de casa');
  const locCaR = ok(await req('GET', '/api/mercado/resumo?cat=casas&neg=locacao&min=0'), 'resumo locação casa');
  assert.equal(locCa.total, locCaR.total);
  assert.ok(locCa.itens.some((x) => x.valor === 125000), 'aluguel de R$ 125 mil no Alphaville permanece');
  assert.ok(locCa.itens.every((x) => x.valor <= 250000 && x.valor !== 270000), 'quitinete de R$ 270 mil/mês some');

  const comR = ok(await req('GET', '/api/mercado/resumo?cat=comerciais&min=0'), 'galpão sentinela não entra nos comerciais');
  const comL = ok(await req('GET', '/api/mercado/lista?cat=comerciais&min=0'), 'lista comerciais');
  assert.equal(comR.total, comL.total);
  assert.ok(!(comL.itens || []).some((x) => x.valor === 999999999));

  const busc = ok(await req('GET', '/api/mercado/busca?q=' + encodeURIComponent('Teste Absurdo')), 'busca também esconde o absurdo');
  assert.ok(!(busc.imoveis || []).some((x) => [435000000, 2147483647, 639, 20000, 22000000, 930000, 270000, 999999999].includes(x.valor)));
  assert.ok((busc.imoveis || []).some((x) => x.valor === 15500000), 'a cobertura real aparece na busca');

  // ---------- fotos do anúncio no cartão (até 10, sem deixar a lista mais pesada no caso de uma foto) ----------
  assert.ok(l0.itens.every((x) => !x.fotos), 'uma foto só: o array fotos não vai no payload');
  const f3 = ['https://exemplo.com/a.jpg', 'https://exemplo.com/b.jpg', 'https://exemplo.com/c.jpg'];
  const f12 = Array.from({ length: 12 }, (_, i) => `https://exemplo.com/gal${i}.jpg`);
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('gal1','Apartamento','Rua Galeria','10','Cambuí','Campinas',1600000,90,'imobiliaria','novo',?)`, JSON.stringify(f3));
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('gal2','Apartamento','Rua Galeria','20','Cambuí','Campinas',1700000,100,'imobiliaria','novo',?)`, JSON.stringify(f12));
  // o mesmo imóvel em outro anúncio traz uma foto a mais: a lista junta, sem repetir
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('gal1b','Apartamento','Rua Galeria','10','Cambuí','Campinas',1600000,90,'imobiliaria','novo',?)`, JSON.stringify(['https://exemplo.com/a.jpg', 'https://exemplo.com/extra.jpg']));
  const gal = ok(await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&rua=galeria&ord=menor'), 'lista com álbum de fotos');
  const g10 = gal.itens.find((x) => x.numero === '10'), g20 = gal.itens.find((x) => x.numero === '20');
  assert.equal(g10.foto, f3[0]); assert.deepEqual(g10.fotos, [...f3, 'https://exemplo.com/extra.jpg'], 'junta as fotos dos anúncios iguais, sem repetir');
  assert.equal(g20.fotos.length, 10, 'no máximo 10 fotos por cartão'); assert.equal(g20.foto, f12[0]); assert.equal(g20.fotos[9], f12[9]);
  const galR = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos&min=0&rua=galeria&sem_capas=1'), 'resumo da rua da galeria');
  assert.equal(galR.total, gal.total, 'resumo e lista batem na rua da galeria');

  // ---------- com endereço completo (dá para localizar o dono) vem primeiro; a ordem escolhida vale dentro de cada grupo ----------
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('end1','Apartamento','Rua Com Numero','10','Jardim Teste Ordem','Campinas',2100000,80,'imobiliaria','novo',?)`, JSON.stringify(['https://exemplo.com/f.jpg']));
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,numero,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('end2','Apartamento','Rua Com Numero','20','Jardim Teste Ordem','Campinas',900000,70,'imobiliaria','novo',?)`, JSON.stringify(['https://exemplo.com/f.jpg']));
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,logradouro,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('sem1','Apartamento','Rua Sem Numero','Jardim Teste Ordem','Campinas',800000,60,'imobiliaria','novo',?)`, JSON.stringify(['https://exemplo.com/f.jpg']));
  run(`INSERT INTO fisguei_anuncios(fisgar_id,tipo,bairro,cidade,valor,area_util,anunciante_tipo,status,fotos)
    VALUES('sem2','Apartamento','Jardim Teste Ordem','Campinas',3000000,90,'imobiliaria','novo',?)`, JSON.stringify(['https://exemplo.com/f.jpg']));
  const taq = ok(await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&bairro=JARDIM%20TESTE%20ORDEM&ord=menor'), 'bairro isolado: localizáveis primeiro, menor preço dentro do grupo');
  assert.equal(taq.total, taq.itens.length);
  const taqR = ok(await req('GET', '/api/mercado/resumo?cat=apartamentos&min=0&bairro=JARDIM%20TESTE%20ORDEM&sem_capas=1'), 'resumo do bairro isolado');
  assert.equal(taqR.total, taq.total, 'resumo e lista batem');
  assert.equal(taq.localizaveis, 2);
  assert.deepEqual(taq.itens.map((x) => [!!(x.logradouro && x.numero), x.valor]), [[true, 900000], [true, 2100000], [false, 800000], [false, 3000000]], 'sem número fica depois, mesmo sendo mais barato');
  assert.ok(taq.itens.slice(0, taq.localizaveis).every((x) => x.situ && x.situ.estado !== 'sem_endereco'), 'os primeiros liberam Localizar proprietário');
  assert.ok(taq.itens.slice(taq.localizaveis).every((x) => x.situ && x.situ.estado === 'sem_endereco'), 'o resto é "sem número no anúncio"');
  const taqMaior = (await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&bairro=JARDIM%20TESTE%20ORDEM&ord=maior')).j;
  assert.deepEqual(taqMaior.itens.map((x) => [!!(x.logradouro && x.numero), x.valor]), [[true, 2100000], [true, 900000], [false, 3000000], [false, 800000]], 'maior preço também vale dentro de cada grupo');
  const p1 = (await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&bairro=JARDIM%20TESTE%20ORDEM&ord=menor&off=0&lim=2')).j;
  const p2 = (await req('GET', '/api/mercado/lista?cat=apartamentos&min=0&bairro=JARDIM%20TESTE%20ORDEM&ord=menor&off=2&lim=2')).j;
  assert.equal(p1.localizaveis, 2); assert.equal(p1.total, 4); assert.equal(p2.total, 4);
  const ids = [...p1.itens, ...p2.itens].map((x) => x.id);
  assert.equal(ids.length, 4); assert.equal(new Set(ids).size, 4, 'paginação não repete');
  assert.deepEqual(p1.itens.map((x) => x.valor), [900000, 2100000]);
  assert.deepEqual(p2.itens.map((x) => x.valor), [800000, 3000000], 'a 2ª página começa nos sem número, sem pular');

  srv.close();
  console.log('\nMercado: tudo certo.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
