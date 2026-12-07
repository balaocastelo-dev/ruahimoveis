// Teste do Threads nas redes e publicações: conectar (token e diálogo), publicar foto única e carrossel, texto até 500,
// renovação do token, entrar nas postagens automáticas (agendados + cópias dos publicados, 1 por dia) e o aviso de desinstalação.
//   node test/social-threads.js
const os = require('os'), path = require('path'), fs = require('fs'), crypto = require('crypto');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-threads-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PLANO = 'profissional';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.META_APP_ID = '123'; process.env.META_APP_SECRET = 'segredo';
process.env.THREADS_APP_ID = '990'; process.env.THREADS_APP_SECRET = 'segredo-threads';
delete process.env.DATABASE_URL; delete process.env.PORTAL_DEMONSTRACAO;

const sharp = require('sharp');
const cfg = require('../src/config');
const { run, one, all } = require('../src/db');

const fetchReal = global.fetch;
const chamadas = [];
let contador = 0;
let refreshFalha = false;
global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('https://graph.threads.com/')) {
    const c = { u, m: op.method || 'GET', corpo: op.body ? String(op.body) : '' }; chamadas.push(c);
    if (/\/oauth\/access_token/.test(u)) return new Response(JSON.stringify({ access_token: 'curto-tk-' + 'a'.repeat(40), user_id: 4242 }));
    if (/\/access_token\?/.test(u) && /th_exchange_token/.test(u)) return new Response(JSON.stringify({ access_token: 'longo-tk-' + 'b'.repeat(40), expires_in: 5183944 }));
    if (/refresh_access_token/.test(u)) return refreshFalha ? new Response(JSON.stringify({ error: { message: 'token novo demais' } }), { status: 400 }) : new Response(JSON.stringify({ access_token: 'renovado-tk-' + 'c'.repeat(40), expires_in: 5183944 }));
    if (/\/v1\.0\/me\?/.test(u)) return new Response(JSON.stringify({ id: '4242', username: 'house.gestaoimobiliaria', name: 'HOUSE Gestão Imobiliária' }));
    if (/fields=status/.test(u)) return new Response(JSON.stringify({ status: 'FINISHED' }));
    if (/fields=permalink/.test(u)) return new Response(JSON.stringify({ permalink: 'https://www.threads.com/@house.gestaoimobiliaria/post/XYZ' }));
    if (/threads_publish/.test(u)) return new Response(JSON.stringify({ id: 'th-pub-1' }));
    if (/\/threads$/.test(u.split('?')[0])) return new Response(JSON.stringify({ id: `cont${++contador}` }));
    return new Response(JSON.stringify({ error: { message: 'rota simulada desconhecida' } }), { status: 400 });
  }
  if (u.startsWith('https://raw.githubusercontent.com/')) return new Response('', { status: 404 });
  return fetchReal(url, op);
};

(async () => {
  const PASTA = path.join(cfg.DATA_DIR, 'teste-threads');
  fs.mkdirSync(PASTA, { recursive: true });
  let fid = 9700;
  for (const [codigo, tipo, bairro, valor] of [['CA9701', 'Casa em condomínio', 'Gramado', 2350000], ['AP9702', 'Apartamento', 'Cambuí', 980000]]) {
    const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,valor,descricao)
      VALUES(?,?,'publicado','Rua Secreta','77',?,'Campinas','SP',3,1,2,180,?,'')`, codigo, tipo, bairro, valor).lastInsertRowid);
    for (let k = 0; k < 3; k++) {
      const buf = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 40 + k * 40, g: 90, b: 140 } } }).jpeg().toBuffer();
      fs.writeFileSync(path.join(PASTA, `${codigo}-${k}.jpg`), buf);
      run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', ++fid, id, 'Fotos', `${codigo}-${k}.jpg`, 'image/jpeg', buf.length, `teste-threads/${codigo}-${k}.jpg`);
    }
  }
  const app = require('../server');
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body, extra = {}) => {
    const r = await fetchReal(base + url, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', cookie, ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && /hh_sessao/.test(sc)) cookie = sc.split(';')[0];
    const t = await r.text(); let j = t; try { j = JSON.parse(t); } catch { /* texto */ }
    return { s: r.status, j, h: r.headers };
  };
  try {
    const st = await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' });
    assert.ok(st.s < 400, JSON.stringify(st.j));
    const tempo = require('../src/social/tempo');
    const planos = require('../src/social/planos');
    const R = require('../src/social/redes');
    const P = require('../src/social/publicar');
    const T = require('../src/social/redes/threads');
    await req('GET', '/api/social'); // planeja o calendário

    // ---- entra desligado
    assert.equal(planos.ajustes().redes.threads, false, 'Threads entra desligado');
    assert.ok(planos.REDES.includes('threads'));
    const novo = one(`SELECT * FROM social_posts WHERE status='agendado' LIMIT 1`);
    assert.ok(!P.redesDe(novo).includes('threads'), 'post novo não leva o Threads enquanto desligado');
    const d0 = await req('GET', '/api/social');
    assert.equal(d0.j.disponivel.threads, true);
    assert.equal(d0.j.contas.filter((c) => c.rede === 'threads').length, 0);
    console.log('ok · Threads entra desligado (ajustes, posts novos e conexão)');

    // ---- diálogo de autorização
    const lk = await req('GET', '/api/social/conectar/threads');
    assert.equal(lk.s, 200, JSON.stringify(lk.j));
    const url = new URL(lk.j.url);
    assert.equal(url.origin + url.pathname, 'https://threads.com/oauth/authorize');
    assert.equal(url.searchParams.get('client_id'), '990');
    assert.equal(url.searchParams.get('scope'), 'threads_basic,threads_content_publish');
    assert.ok(/\/redes\/retorno\/threads$/.test(url.searchParams.get('redirect_uri')));
    // volta do diálogo: código → token curto → longo → perfil → liberar
    const volta = await req('GET', `/redes/retorno/threads?code=AQBx123%23_&state=${encodeURIComponent(url.searchParams.get('state'))}`);
    assert.equal(volta.s, 302); assert.ok(/conexao=ok/.test(volta.h.get('location')), volta.h.get('location'));
    const trocaCodigo = chamadas.find((c) => /oauth\/access_token/.test(c.u));
    assert.ok(/grant_type=authorization_code/.test(trocaCodigo.corpo) && /code=AQBx123(&|$)/.test(trocaCodigo.corpo) && trocaCodigo.m === 'POST', trocaCodigo.corpo);
    const conta = R.contaAtiva('threads');
    assert.ok(conta && conta.conta_id === '4242' && conta.usuario === '@house.gestaoimobiliaria' && conta.expira_em, 'conta do Threads ativa, com validade');
    assert.ok(!JSON.stringify(all('SELECT token FROM social_contas')).includes('longo-tk'), 'token cifrado no banco');
    assert.equal(R.decifra(conta.token).startsWith('longo-tk-'), true, 'guardou o token longo');
    const ruim = await req('GET', `/redes/retorno/threads?code=x&state=errado`);
    assert.ok(/expirou/.test(decodeURIComponent(ruim.h.get('location'))));
    console.log('ok · conectar pelo diálogo do Threads (código, token longo, perfil, state assinado)');

    // ---- entrou nas postagens automáticas
    assert.equal(planos.ajustes().redes.threads, true);
    const futuros = all(`SELECT * FROM social_posts WHERE status='agendado' AND origem<>'threads'`);
    assert.ok(futuros.length > 30 && futuros.every((p) => P.redesDe(p).includes('threads')), 'todos os agendados levam o Threads');
    const ig = P.redesDe(futuros[0]); assert.deepEqual(ig, ['instagram', 'facebook', 'google', 'threads']);
    console.log(`ok · ao conectar, ${futuros.length} agendados passam a incluir o Threads`);

    // ---- publicar: foto única e carrossel
    const imovelPost = all(`SELECT * FROM social_posts WHERE tipo='imovel' AND status='agendado' ORDER BY agendado_para`)[0];
    assert.ok(imovelPost);
    chamadas.length = 0;
    let r = await P.publicar(imovelPost);
    assert.equal(r.status, 'publicado', r.motivo);
    const res = JSON.parse(r.resultado);
    assert.ok(res.threads && res.threads.ok && /threads\.com/.test(res.threads.url), JSON.stringify(res));
    const itens = chamadas.filter((c) => /\/threads$/.test(c.u.split('?')[0]) && c.m === 'POST');
    assert.ok(itens.filter((c) => /is_carousel_item=true/.test(c.corpo)).length >= 3, 'um contêiner por foto');
    const car = itens.find((c) => /media_type=CAROUSEL/.test(c.corpo));
    assert.ok(car && /children=cont\d+%2Ccont\d+/.test(car.corpo), 'carrossel com os filhos');
    assert.ok(itens.filter((c) => /image_url=/.test(c.corpo)).every((c) => /social%2Farte%2F\d+%2F\d+\.jpg/.test(c.corpo) && /f%3Dfeed/.test(c.corpo)), 'artes 4:5 no endereço público (mesma URL do feed)');
    const txt = decodeURIComponent((car.corpo.match(/text=([^&]*)/) || [])[1] || '').replace(/\+/g, ' ');
    assert.ok(txt.length > 20 && txt.length <= 500 && /\/r\/\d+h/.test(txt) && !/#\S/.test(txt), `texto do carrossel: ${txt}`);
    assert.ok(!/Rua Secreta|\b77\b/.test(txt), 'sem endereço exato');
    assert.ok(chamadas.some((c) => /threads_publish/.test(c.u) && /creation_id=cont/.test(c.corpo)));
    console.log('ok · publica carrossel no Threads (artes originais, texto até 500, link rastreado /r/<id>h)');

    // foto única e texto puro
    chamadas.length = 0;
    await T.publicar(R.contaAtiva('threads'), { imagens: ['https://x.test/a.jpg'], texto: 'oi' });
    assert.ok(chamadas.some((c) => /media_type=IMAGE/.test(c.corpo) && !/is_carousel_item/.test(c.corpo) && /image_url=https%3A%2F%2Fx.test%2Fa.jpg/.test(c.corpo)), 'foto única');
    chamadas.length = 0;
    await T.publicar(R.contaAtiva('threads'), { imagens: [], texto: 'só texto' });
    assert.ok(chamadas.some((c) => /media_type=TEXT/.test(c.corpo)), 'texto puro');
    // limite de 500 (emoji conta 4), link sempre inteiro
    const longo = 'Casa linda em condomínio com piscina, quatro suítes e muito espaço para a família toda. '.repeat(12) + '🏡'.repeat(30);
    const t = T.texto(longo, 'https://house.corretordofuturo.app/r/12h');
    let n = 0; for (const ch of t) n += ch.codePointAt(0) > 0xffff ? 4 : 1;
    assert.ok(n <= 500 && t.endsWith('/r/12h') && /…\n\nVeja os detalhes:/.test(t), `limite 500: ${n}`);
    console.log('ok · foto única, texto puro e limite de 500 (emoji = 4)');

    // ---- renovação do token (faltam menos de 10 dias)
    run(`UPDATE social_contas SET expira_em=?, dados=NULL WHERE rede='threads'`, tempo.local(new Date(Date.now() + 3 * 864e5)));
    chamadas.length = 0;
    await T.publicar(R.contaAtiva('threads'), { imagens: [], texto: 'renova' });
    assert.ok(chamadas.some((c) => /refresh_access_token/.test(c.u)), 'renovou o token');
    const renovada = R.contaAtiva('threads');
    assert.ok(R.decifra(renovada.token).startsWith('renovado-tk-') && tempo.instante(renovada.expira_em) - Date.now() > 50 * 864e5, 'novo token e nova validade');
    chamadas.length = 0;
    run(`UPDATE social_contas SET expira_em=? WHERE rede='threads'`, tempo.local(new Date(Date.now() + 3 * 864e5)));
    await T.publicar(R.contaAtiva('threads'), { imagens: [], texto: 'de novo' });
    assert.ok(!chamadas.some((c) => /refresh_access_token/.test(c.u)), 'no máximo 1 tentativa por dia');
    console.log('ok · renova o token longo sozinho (1 tentativa por dia)');

    // ---- cópias dos já publicados: 1 por dia, horários livres
    const n0 = all(`SELECT * FROM social_posts WHERE origem='threads'`);
    assert.equal(n0.length, 0, 'no momento de conectar não havia publicado (cópia)');
    // simula 5 publicados no Instagram/Facebook e liga o Threads de novo
    const pubs = all(`SELECT * FROM social_posts WHERE status='agendado' AND origem<>'threads' ORDER BY agendado_para LIMIT 5`);
    pubs.forEach((p) => run(`UPDATE social_posts SET status='publicado', redes=?, resultado=?, publicado_em=? WHERE id=?`, JSON.stringify(['instagram', 'facebook']), JSON.stringify({ instagram: { ok: true } }), tempo.local(), p.id));
    const lib = await req('POST', '/api/social/threads/liberar');
    assert.equal(lib.s, 200, JSON.stringify(lib.j)); assert.equal(lib.j.copias, 5);
    const copias = all(`SELECT * FROM social_posts WHERE origem='threads' ORDER BY agendado_para`);
    assert.equal(copias.length, 5);
    assert.ok(copias.every((c) => c.status === 'agendado' && c.redes === '["threads"]' && c.chave.endsWith('#threads') && c.agendado_para > tempo.local()));
    assert.equal(new Set(copias.map((c) => c.agendado_para.slice(0, 10))).size, 5, 'uma cópia por dia, nunca em rajada');
    assert.ok(copias.every((c) => !['07:00', '13:00', '17:00'].includes(c.agendado_para.slice(11, 16))), 'fora dos horários do calendário');
    const porDia = all(`SELECT substr(agendado_para,1,10) d, count(*) n FROM social_posts WHERE status<>'cancelado' AND redes LIKE '%"threads"%' GROUP BY 1`);
    assert.ok(porDia.every((x) => x.n <= 4), 'no máximo 4 por dia no Threads');
    const lib2 = await req('POST', '/api/social/threads/liberar');
    assert.equal(lib2.j.copias, 0, 'rodar de novo não duplica');
    console.log('ok · cópias dos publicados no Threads: 1 por dia, horários livres, sem duplicar');

    // a cópia vencida publica só no Threads
    run(`UPDATE social_posts SET agendado_para=? WHERE id=?`, tempo.local(new Date(Date.now() - 60e3)), copias[0].id);
    chamadas.length = 0;
    const antes = all(`SELECT id FROM social_posts WHERE status='publicado'`).length;
    r = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', copias[0].id));
    assert.equal(r.status, 'publicado', r.motivo);
    assert.deepEqual(Object.keys(JSON.parse(r.resultado)), ['threads']);
    assert.ok(chamadas.every((c) => c.u.startsWith('https://graph.threads.com/')), 'só o Threads');
    assert.equal(all(`SELECT id FROM social_posts WHERE status='publicado'`).length, antes + 1);
    console.log('ok · a cópia sai só no Threads, na hora marcada');

    // ---- falha do Threads: parcial/erro só nele
    const ant = global.fetch;
    global.fetch = async (u, o) => (String(u).includes('/threads_publish') ? new Response(JSON.stringify({ error: { message: 'limite diário' } }), { status: 400 }) : ant(u, o));
    run(`UPDATE social_posts SET agendado_para=? WHERE id=?`, tempo.local(new Date(Date.now() - 60e3)), copias[1].id);
    r = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', copias[1].id));
    assert.equal(r.status, 'erro'); assert.ok(/threads: limite diário/.test(r.motivo));
    global.fetch = ant;
    console.log('ok · falha do Threads aparece no post e tenta de novo depois');

    // ---- conectar colando o token (gerador do app)
    const curto = await req('POST', '/api/social/conectar-threads-token', { token: 'curto' });
    assert.equal(curto.s, 400);
    const ct = await req('POST', '/api/social/conectar-threads-token', { token: 'gerado-tk-' + 'd'.repeat(40) });
    assert.equal(ct.s, 200, JSON.stringify(ct.j)); assert.ok(!JSON.stringify(ct.j).includes('gerado-tk'), 'nunca devolve o token');
    assert.ok(R.decifra(R.contaAtiva('threads').token).startsWith('renovado-tk-'), 'conectou e já renovou para 60 dias');
    console.log('ok · conectar colando o token');

    // ---- avisos do app (desinstalar / apagar dados)
    const sr = (obj, segredo) => { const pay = Buffer.from(JSON.stringify(obj)).toString('base64url'); return `${crypto.createHmac('sha256', segredo).update(pay).digest('base64url')}.${pay}`; };
    const form = (signed_request) => fetchReal(`${base}/redes/threads/desinstalar`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request }) });
    assert.equal((await form(sr({ user_id: '4242' }, 'outro-segredo'))).status, 400, 'assinatura falsa é recusada');
    assert.ok(R.contaAtiva('threads'));
    assert.equal((await form(sr({ user_id: '4242' }, 'segredo-threads'))).status, 200);
    assert.equal(R.contaAtiva('threads'), null, 'desinstalou: conta desligada');
    const ex = await fetchReal(`${base}/redes/threads/excluir`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request: sr({ user_id: '4242' }, 'segredo-threads') }) });
    const exj = await ex.json(); assert.ok(exj.confirmation_code && /\/privacidade$/.test(exj.url), JSON.stringify(exj));
    console.log('ok · avisos de desinstalação e de apagar dados (assinados)');
    console.log('\nTudo certo: Threads.');
  } finally {
    srv.close();
    setTimeout(() => process.exit(process.exitCode || 0), 200);
  }
})().catch((e) => { console.error(e); process.exit(1); });
