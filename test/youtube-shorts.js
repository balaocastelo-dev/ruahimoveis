// Teste dos YouTube Shorts: o roteiro (só o que a ficha tem, sem endereço nem preço, chamada final, tamanho)
// e a fila no servidor (desligado por padrão, token do robô, resultado e teste do robô) e o link OAuth (upload, readonly e force-ssl).
//   node test/youtube-shorts.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-yt-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
delete process.env.DATABASE_URL; delete process.env.PORTAL_DEMONSTRACAO;
for (const k of ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[k];

const { roteiro, recursos, ESTILOS, capa, valorCurto } = require('../src/video/roteiro');

// ================================================================== roteiro
const casa = {
  codigo: 'CA9001', tipo: 'Casa em condomínio', bairro: 'Vale do Itamaracá', cidade: 'Valinhos', quartos: 5, suites: 4, vagas: 6, area_util: 410, area_total: 1018,
  iptu: 12000, logradouro: 'Rua Secreta', numero: '77', valor: 5900000,
  descricao: 'Casa com piscina aquecida, área gourmet com churrasqueira, banheira de hidromassagem, canil e energia fotovoltaica. Rua Secreta, 77.',
};
const ap = { codigo: 'AP9002', tipo: 'Apartamento', bairro: 'Cambuí', cidade: 'Campinas', quartos: 2, suites: 1, vagas: 1, area_util: 68, descricao: 'Apartamento com varanda e preparação para energia fotovoltaica.' };
const vazio = { codigo: 'TE9003', tipo: 'Casa', cidade: 'Campinas', descricao: '' };

// ================================================================== capa (primeiros 1,5 s e miniatura)
{
  assert.strictEqual(valorCurto(2500000), 'R$ 2,5 MILHÕES');
  assert.strictEqual(valorCurto(1000000), 'R$ 1 MILHÃO');
  assert.strictEqual(valorCurto(850000), 'R$ 850 MIL');
  const c1 = capa(casa, { preco: casa.valor });
  assert.strictEqual(c1.gancho, 'CASA DE R$ 5,9 MILHÕES EM VALINHOS?', 'bairro comprido: usa a cidade');
  assert.strictEqual(c1.preco, 'R$ 5.900.000');
  assert.strictEqual(capa(ap, { preco: 950000 }).gancho, 'APARTAMENTO DE R$ 950 MIL NO CAMBUÍ?');
  assert.strictEqual(capa({ tipo: 'Cobertura', bairro: 'Centro', cidade: 'Campinas' }, { preco: 4500, locacao: true }).preco, 'R$ 4.500/mês');
  assert.match(capa({ tipo: 'Cobertura', bairro: 'Centro', cidade: 'Campinas' }, { preco: 4500, locacao: true }).gancho, /PRA ALUGAR NO CENTRO\?$/);
  // sem preço: outro gancho, escolhido pelo tipo; sem inventar valor
  const semPreco = capa({ tipo: 'Cobertura', bairro: 'Cambuí', cidade: 'Campinas' });
  assert.strictEqual(semPreco.gancho, 'VEJA ESSA COBERTURA');
  assert.strictEqual(semPreco.preco, null);
  assert.strictEqual(capa(ap).gancho, 'VEJA ESSE APARTAMENTO');
  assert.strictEqual(capa({ tipo: 'Casa', cidade: 'Valinhos', descricao: 'com piscina' }).gancho, 'CASA COM PISCINA EM VALINHOS');
  // nunca endereço nem telefone: o objeto da capa só tem estes campos
  assert.deepStrictEqual(Object.keys(c1).sort(), ['bairro', 'cidade', 'gancho', 'preco', 'tipo']);
  assert.ok(!JSON.stringify(c1).includes('Secreta') && !JSON.stringify(c1).includes('77'), 'sem endereço');
}

assert.strictEqual(recursos(ap).fotovoltaica, false, '"preparação para fotovoltaica" não é ter placas');
assert.strictEqual(recursos(ap).piscina, false);
assert.strictEqual(recursos(casa).piscina_aquecida, true);
assert.strictEqual(recursos(casa).hidro, true);

for (const im of [casa, ap, vazio]) {
  ESTILOS.forEach((e, i) => {
    const r = roteiro(im, e);
    assert.strictEqual(r.estilo, e);
    assert.strictEqual(roteiro(im, i).estilo, e, 'índice alterna os estilos');
    const tudo = r.cenas.map((c) => `${c.fala} ${c.legenda}`).join(' ') + ` ${r.titulo} ${r.descricao}`;
    assert.ok(!/Rua Secreta|\b77\b/.test(tudo), `${im.codigo}/${e}: endereço vazou`);
    assert.ok(!/R\$|5\.900\.000|milh(ão|ões) de reais/.test(tudo), `${im.codigo}/${e}: preço não entra`);
    if (!recursos(im).piscina) assert.ok(!/piscina/i.test(tudo), `${im.codigo}/${e}: inventou piscina`);
    if (!recursos(im).hidro) assert.ok(!/banheira|hidromassagem/i.test(tudo), `${im.codigo}/${e}: inventou banheira`);
    if (!recursos(im).fotovoltaica) assert.ok(!/fotovoltaic|energia solar/i.test(tudo), `${im.codigo}/${e}: inventou placas`);
    const fim = r.cenas[r.cenas.length - 1];
    assert.ok(/link na descrição|link pra agendar a visita está na descrição/i.test(fim.legenda), 'chamada para o link');
    assert.ok(fim.legenda.includes('house.corretordofuturo.app') && !fim.legenda.includes(' ponto '), 'legenda mostra o domínio');
    assert.ok(fim.fala.includes('ponto app'), 'a voz lê o domínio por extenso');
    assert.ok(r.palavras <= 130, `${im.codigo}/${e}: longo demais (${r.palavras})`);
    assert.ok(r.titulo.length <= 100 && r.titulo.includes('#Shorts'));
    assert.ok(/^pt-BR-/.test(r.voz));
    assert.ok(r.cenas.every((c) => !/ metros quadrados/.test(c.legenda)), 'legenda usa m²');
  });
}
assert.ok(roteiro(casa, 'sincerao').cenas[0].fala.includes('IPTU'), 'IPTU alto (dado da ficha) entra na piada');
assert.ok(!roteiro(ap, 'sincerao').cenas[0].fala.includes('IPTU'), 'sem IPTU alto, sem piada de IPTU');
assert.ok(roteiro(casa, 'documentario').cenas[0].fala.includes('no Vale do Itamaracá, em Valinhos'));

// ================================================================== fila no servidor
const { run, setConfig } = require('../src/db');
const Y = require('../src/social/redes/youtube');
const R = require('../src/social/redes');
(async () => {
  assert.strictEqual(Y.ajustes().ligado, false, 'YouTube começa DESLIGADO');
  assert.strictEqual(Y.disponivel(), false);
  assert.strictEqual((await Y.ciclo()).youtube, 'desligado');
  process.env.YOUTUBE_CLIENT_ID = 'yt-client-teste';
  process.env.YOUTUBE_CLIENT_SECRET = 'yt-secret-teste';
  const oauth = new URL(Y.link(7));
  const escopo = oauth.searchParams.get('scope') || '';
  assert.ok(escopo.includes('https://www.googleapis.com/auth/youtube.upload'), 'mantém youtube.upload');
  assert.ok(escopo.includes('https://www.googleapis.com/auth/youtube.readonly'), 'mantém youtube.readonly');
  assert.ok(escopo.includes('https://www.googleapis.com/auth/youtube.force-ssl'), 'pede youtube.force-ssl');
  assert.strictEqual(oauth.searchParams.get('include_granted_scopes'), 'true', 'reconexão soma o escopo novo sem dropar os atuais');
  assert.strictEqual(oauth.searchParams.get('access_type'), 'offline');
  assert.strictEqual(oauth.searchParams.get('client_id'), 'yt-client-teste');
  delete process.env.YOUTUBE_CLIENT_ID;
  delete process.env.YOUTUBE_CLIENT_SECRET;
  assert.strictEqual(Y.disponivel(), false);
  assert.strictEqual(Y.confereRobo('qualquer'), false, 'sem token do robô, nada entra');
  const sem = await Y.paraRobo();
  assert.deepStrictEqual(sem.trabalhos, []);
  // canal conectado + ligado: ainda assim o robô só recebe o que está na fila
  R.salvarConta({ rede: 'youtube', conta_id: 'UC123', nome: 'HOUSE', refresh: 'r', ativo: true }, null);
  Y.salvaAjustes({ ligado: true, por_dia: 2, privacidade: 'unlisted' });
  setConfig('social_ajustes', JSON.stringify({ pausado: false }));
  const t = Y.tokenRobo({ criar: true });
  assert.ok(t && t.length === 48 && Y.confereRobo(t) && !Y.confereRobo(t.slice(0, 47) + 'x'));
  const v = Y.enfileirar('CA9001', { estilo: 'documentario', motivo: 'manual' });
  assert.ok(v && v.status === 'fila' && v.estilo === 'documentario');
  assert.strictEqual(Y.enfileirar('CA9001'), null, 'não duplica');
  run("UPDATE social_videos SET status='renderizando', tentativas=1 WHERE id=?", v.id);
  assert.strictEqual(Y.resultado(v.id, { ok: false, teste: true }).status, 'fila', 'teste do robô devolve à fila');
  assert.strictEqual(Y.resultado(v.id, { ok: true, youtube_id: 'abcDEF12345', segundos: 52 }).status, 'publicado');
  assert.strictEqual(Y.situacao().numeros.publicados, 1);
  assert.strictEqual(Y.resultado(v.id, { ok: false, erro: 'repetido' }).status, 'publicado', 'resposta repetida não desfaz o publicado');
  const w = Y.enfileirar('AP9002');
  run("UPDATE social_videos SET status='renderizando', tentativas=1 WHERE id=?", w.id);
  assert.strictEqual(Y.resultado(w.id, { ok: true, youtube_id: 'x" onerror=1' }).status, 'fila', 'id inválido não publica');
  assert.strictEqual((await Y.ciclo()).youtube.startsWith('nada') || (await Y.ciclo()).youtube === 'cota do dia', true);
  console.log('youtube-shorts: ok');
})().catch((e) => { console.error(e); process.exit(1); });
