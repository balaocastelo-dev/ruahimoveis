// Telegram (Bot API): testar conexão (getChat, sem postar), conectar com token cifrado,
// publicação com sendPhoto/sendMediaGroup, calendário (agendados + repasse pausado até conectar)
// e o link rastreado /r/<id>t.
//   node test/social-telegram.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-tg-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PLANO = 'profissional';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.META_APP_ID = '123'; process.env.META_APP_SECRET = 'segredo';
delete process.env.DATABASE_URL;
delete process.env.PORTAL_DEMONSTRACAO;

const sharp = require('sharp');
const cfg = require('../src/config');
const { run, one, all } = require('../src/db');

const TOKEN_FAKE = '123456789:AAHtokenDeTesteSemSegredo1234567890';
const fetchReal = global.fetch;
const chamadas = [];
let cenario = 'ok'; // ok | unauthorized | notadmin | notchannel | curl

function metodoDe(url) {
  const s = String(url).replace(/\/bot[^/]+\//, '/bot***/');
  return (s.split('/bot***/')[1] || '').split('?')[0];
}
function json(obj, status = 200) { return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } }); }

global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.telegram.org/')) {
    assert.ok(!u.includes(TOKEN_FAKE) || /\/bot[^/]+\//.test(u), 'URL da API no formato esperado');
    const metodo = metodoDe(u);
    let corpo = '';
    if (typeof op.body === 'string') corpo = op.body;
    else if (op.body) corpo = '[form]';
    chamadas.push({ metodo, corpo, segura: u.replace(/\/bot[^/]+\//, '/bot***/') });
    if (cenario === 'unauthorized') return json({ ok: false, error_code: 401, description: 'Unauthorized' }, 401);
    if (metodo === 'getMe') return json({ ok: true, result: { id: 990, is_bot: true, username: 'house_bot', first_name: 'HOUSE' } });
    if (metodo === 'getChat') {
      if (cenario === 'notchannel') return json({ ok: true, result: { id: -100222, title: 'Grupo', type: 'supergroup' } });
      return json({ ok: true, result: { id: -100111, title: 'HOUSE Gestão Imobiliária', username: 'housegestaoimobiliaria', type: 'channel' } });
    }
    if (metodo === 'getChatMember') {
      if (cenario === 'notadmin') return json({ ok: true, result: { status: 'member', user: { id: 990 } } });
      return json({ ok: true, result: { status: 'administrator', can_post_messages: true, user: { id: 990 } } });
    }
    if (metodo === 'sendPhoto') return json({ ok: true, result: { message_id: 42, chat: { id: -100111 } } });
    if (cenario === 'curl' && typeof op.body === 'string' && /sendMediaGroup|sendPhoto/.test(metodo)) return json({ ok: false, error_code: 400, description: 'Bad Request: failed to send message #1 with the error message "WEBPAGE_CURL_FAILED"' }, 400);
    if (metodo === 'sendMediaGroup') return json({ ok: true, result: [{ message_id: 43 }, { message_id: 44 }] });
    return json({ ok: false, description: 'rota simulada desconhecida' }, 400);
  }
  return fetchReal(url, op);
};

(async () => {
  const PASTA = path.join(cfg.DATA_DIR, 'teste-social-tg');
  fs.mkdirSync(PASTA, { recursive: true });
  const buf = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 40, g: 90, b: 140 } } }).jpeg().toBuffer();
  fs.writeFileSync(path.join(PASTA, 'CA9201-0.jpg'), buf);
  const idIm = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,valor,descricao)
    VALUES('CA9201','Casa em condomínio','publicado','Rua Secreta','77','Gramado','Campinas','SP',4,1,2,180,2350000,'')`).lastInsertRowid);
  run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', 9601, idIm, 'Fotos', 'CA9201-0.jpg', 'image/jpeg', buf.length, 'teste-social-tg/CA9201-0.jpg');

  const app = require('../server');
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body, extra = {}) => {
    const r = await fetchReal(base + url, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', cookie, ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && /hh_sessao/.test(sc)) cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    const corpo = /image\//.test(tipo) ? Buffer.from(await r.arrayBuffer()) : await r.text();
    let j = corpo; if (typeof corpo === 'string') { try { j = JSON.parse(corpo); } catch { j = corpo; } }
    const texto = typeof corpo === 'string' ? corpo : '';
    return { s: r.status, j, h: r.headers, texto };
  };
  const semSegredo = (x) => {
    const t = typeof x === 'string' ? x : JSON.stringify(x);
    assert.ok(!t.includes(TOKEN_FAKE), 'o token do bot não pode aparecer na resposta');
  };

  try {
    const st = await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' });
    assert.ok(st.s < 400, JSON.stringify(st.j));

    const planos = require('../src/social/planos');
    assert.strictEqual(planos.ajustes().redes.telegram, false, 'Telegram nasce desligado');
    const disp = await req('GET', '/api/social/contas');
    assert.equal(disp.s, 200);
    assert.equal(disp.j.disponivel.telegram, true);
    semSegredo(disp.j);
    console.log('ok · Telegram disponível no painel e desligado por padrão');

    // token curto / canal inválido
    assert.equal((await req('POST', '/api/social/telegram/testar', { token: 'curto', canal: '@housegestaoimobiliaria' })).s, 400);
    assert.equal((await req('POST', '/api/social/telegram/testar', { token: TOKEN_FAKE, canal: '??' })).s, 400);

    cenario = 'unauthorized';
    const bad = await req('POST', '/api/social/telegram/testar', { token: TOKEN_FAKE, canal: '@housegestaoimobiliaria' });
    assert.equal(bad.s, 400); assert.match(String(bad.j.erro || bad.j), /token/i); semSegredo(bad.j);

    cenario = 'notadmin';
    const mem = await req('POST', '/api/social/telegram/testar', { token: TOKEN_FAKE, canal: '@housegestaoimobiliaria' });
    assert.equal(mem.s, 400); assert.match(String(mem.j.erro || mem.j), /administrador/i);

    cenario = 'notchannel';
    const naoCanal = await req('POST', '/api/social/telegram/testar', { token: TOKEN_FAKE, canal: '@housegestaoimobiliaria' });
    assert.equal(naoCanal.s, 400); assert.match(String(naoCanal.j.erro || naoCanal.j), /canal/i);

    cenario = 'ok';
    chamadas.length = 0;
    const ok = await req('POST', '/api/social/telegram/testar', { token: TOKEN_FAKE, canal: 'https://t.me/housegestaoimobiliaria' });
    assert.equal(ok.s, 200, JSON.stringify(ok.j));
    assert.equal(ok.j.nome, 'HOUSE Gestão Imobiliária');
    assert.equal(ok.j.usuario, '@housegestaoimobiliaria');
    assert.equal(ok.j.bot, '@house_bot');
    semSegredo(ok.j);
    assert.deepEqual(chamadas.map((c) => c.metodo).sort(), ['getChat', 'getChatMember', 'getMe']);
    assert.ok(chamadas.every((c) => !/sendPhoto|sendMediaGroup|sendMessage/.test(c.metodo)), 'testar não publica');
    assert.equal(all('SELECT * FROM social_contas WHERE rede=?', 'telegram').length, 0, 'testar não grava a conta');
    console.log('ok · testar conexão: getChat, sem postar e sem gravar o token');

    // posts de calendário e um já publicado, para o preparo ao conectar
    const tempo = require('../src/social/tempo');
    const amanha = tempo.somaDias(tempo.hoje(), 10) + ' 07:00';
    run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem)
      VALUES('cal:1','imovel','CA9201','Casa teste','Legenda da casa','#campinas','/imoveis/casa-teste','[]',?,'agendado',?,'calendario')`,
      amanha, JSON.stringify(['instagram', 'facebook', 'google']));
    run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem,publicado_em)
      VALUES('cal:0','imovel','CA9201','Casa já posta','Legenda publicada','#campinas','/imoveis/casa-teste','[]',?,'publicado',?,'calendario',?)`,
      '2026-12-06 19:01', JSON.stringify(['instagram', 'facebook', 'google']), '2026-12-06 19:01');

    chamadas.length = 0;
    const con = await req('POST', '/api/social/telegram/conectar', { token: TOKEN_FAKE, canal: '@housegestaoimobiliaria' });
    assert.equal(con.s, 200, JSON.stringify(con.j));
    semSegredo(con.j);
    assert.equal(con.j.usuario, '@housegestaoimobiliaria');
    assert.ok(con.j.agendados >= 1, 'inclui a rede nos agendados');
    assert.ok(con.j.repasses >= 1, 'cria o repasse do post já publicado');
    assert.ok(con.j.ativados >= 1, 'libera o repasse ao conectar');
    assert.ok(!chamadas.some((c) => /sendPhoto|sendMediaGroup/.test(c.metodo)), 'conectar também não publica');

    const conta = one('SELECT * FROM social_contas WHERE rede=? AND ativo=1', 'telegram');
    assert.ok(conta, 'conta gravada');
    assert.notEqual(conta.token, TOKEN_FAKE, 'token cifrado no banco');
    assert.ok(conta.token && conta.token.includes('.'), 'token no formato cifrado');
    assert.equal(conta.usuario, '@housegestaoimobiliaria');
    const lista = await req('GET', '/api/social/contas');
    semSegredo(lista.j);
    assert.ok(lista.j.contas.some((c) => c.rede === 'telegram' && c.usuario === '@housegestaoimobiliaria' && c.token == null && c.ativo));
    assert.strictEqual(planos.ajustes().redes.telegram, true, 'ao conectar, a rede é ligada');

    const ag = one(`SELECT redes FROM social_posts WHERE chave='cal:1'`);
    assert.ok(JSON.parse(ag.redes).includes('telegram'));
    const rp = one(`SELECT * FROM social_posts WHERE chave='repasse:telegram:' || (SELECT id FROM social_posts WHERE chave='cal:0')`);
    // SQLite || in parameter might not work that way — fetch by origem
    const rep = one(`SELECT * FROM social_posts WHERE origem='repasse-telegram'`);
    assert.ok(rep, 'repasse criado');
    assert.equal(rep.status, 'agendado');
    assert.deepEqual(JSON.parse(rep.redes), ['telegram']);
    assert.ok(['08:30', '15:30', '20:30'].includes(rep.agendado_para.slice(11, 16)));
    assert.ok(rep.agendado_para >= '2026-12-08 00:00', 'repasse depois da apresentação');
    console.log('ok · conectar cifra o token, liga a rede, inclui nos agendados e libera o repasse');

    // publicação: um post agendado só no Telegram, com o imóvel vivo
    const C = require('../src/social/conteudo');
    const x = (await C.imoveis()).find((i) => i.imovel.codigo === 'CA9201');
    const slides = C.slidesImovel(x);
    const idPost = Number(run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem)
      VALUES('man:tg','imovel','CA9201',?,?,?,?,?,?,'agendado',?,'manual')`,
      x.pagina.titulo, 'Casa pronta para o canal', '#campinas', `/imoveis/${x.pagina.slug}`, JSON.stringify(slides),
      tempo.local(), JSON.stringify(['telegram'])).lastInsertRowid);
    chamadas.length = 0;
    const pub = await req('POST', `/api/social/posts/${idPost}/publicar`);
    assert.equal(pub.s, 200, JSON.stringify(pub.j));
    const res = pub.j.resultado || {};
    assert.ok(res.telegram && res.telegram.ok, JSON.stringify(res));
    assert.equal(res.telegram.url, 'https://t.me/housegestaoimobiliaria/43'); // carrossel (várias artes) → sendMediaGroup, 1ª mensagem 43
    assert.ok(chamadas.some((c) => c.metodo === 'sendMediaGroup'), chamadas.map((c) => c.metodo).join(','));
    assert.ok(chamadas.every((c) => !c.segura.includes(TOKEN_FAKE)));
    const grp = chamadas.find((c) => c.metodo === 'sendMediaGroup');
    assert.ok(grp && /caption/.test(grp.corpo) && /\/r\/\d+t/.test(grp.corpo), 'álbum com legenda e link rastreado');
    semSegredo(pub.j);
    console.log('ok · publicar no Telegram: sendMediaGroup com legenda, link /r/<id>t e foto em alta (arte do publicador)');

    // Telegram não conseguiu baixar a arte (WEBPAGE_CURL_FAILED): o sistema baixa e envia o arquivo (upload)
    {
      const T = require('../src/social/redes/telegram'); const R = require('../src/social/redes');
      const conta = R.contaAtiva('telegram');
      cenario = 'curl'; chamadas.length = 0;
      const antes = global.fetch;
      global.fetch = async (u, o) => (String(u).startsWith('https://arte.test/') ? new Response(await sharp({ create: { width: 20, height: 25, channels: 3, background: '#888' } }).jpeg().toBuffer(), { headers: { 'Content-Type': 'image/jpeg' } }) : antes(u, o));
      const r = await T.publicar(conta, { imagens: ['https://arte.test/1.jpg', 'https://arte.test/2.jpg'], legenda: 'x' });
      global.fetch = antes; cenario = 'ok';
      assert.ok(r.id, 'publicou por upload');
      assert.equal(chamadas.filter((c) => c.metodo === 'sendMediaGroup').length, 2, 'primeiro por URL (falhou), depois por upload');
      console.log('ok · WEBPAGE_CURL_FAILED cai no envio por upload');
    }

    const lk = await req('GET', `/r/${idPost}t`);
    assert.equal(lk.s, 302);
    assert.ok(/utm_source=telegram/.test(lk.h.get('location')), lk.h.get('location'));
    console.log('ok · link rastreado /r/<id>t marca Telegram');

    // desligada: não chama a API mesmo com a conta conectada
    planos.salvaAjustes({ redes: { telegram: false } });
    const idPost2 = Number(run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem)
      VALUES('man:tg2','imovel','CA9201',?,?,?,?,?,?,'agendado',?,'manual')`,
      x.pagina.titulo, 'Não deve sair', '#campinas', `/imoveis/${x.pagina.slug}`, JSON.stringify(slides),
      tempo.local(), JSON.stringify(['telegram'])).lastInsertRowid);
    chamadas.length = 0;
    const pub2 = await req('POST', `/api/social/posts/${idPost2}/publicar`);
    assert.equal(pub2.s, 200, JSON.stringify(pub2.j));
    assert.ok(!chamadas.some((c) => /sendPhoto|sendMediaGroup/.test(c.metodo)), 'rede desligada não publica');
    console.log('ok · com a rede desligada, nada é enviado ao Telegram');

  } finally {
    srv.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tmp */ }
  }
})().catch((e) => { console.error(e); process.exit(1); });
