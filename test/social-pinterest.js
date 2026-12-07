// Teste do Pinterest nas redes e publicações: conectar (OAuth), Trial (conecta mas fica desligada) e Standard (liga a rede),
// boards por tipo e cidade, um pin por imóvel (sem repetir), link /r/<id>p com UTM, trava de pins por dia, renovação do token
// e os posts antigos ganhando o pin sem rajada. O Pinterest é simulado.
//   node test/social-pinterest.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-pin-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PLANO = 'profissional';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.PINTEREST_APP_ID = '1234567'; process.env.PINTEREST_APP_SECRET = 'segredo-do-app';
delete process.env.PINTEREST_ACESSO; delete process.env.PINTEREST_SANDBOX; delete process.env.PINTEREST_MAX_DIA;
delete process.env.DATABASE_URL;
delete process.env.PORTAL_DEMONSTRACAO;

const sharp = require('sharp');
const cfg = require('../src/config');
const { run, one, all } = require('../src/db');

// ---- Pinterest simulado
const fetchReal = global.fetch;
const chamadas = [];
let boardsNoPinterest = [];
let seq = 100;
global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.pinterest.com/v5/')) {
    const caminho = u.replace('https://api.pinterest.com/v5', '');
    const corpo = op.body ? String(op.body) : '';
    chamadas.push({ m: op.method || 'GET', caminho, corpo, auth: (op.headers || {}).Authorization });
    const ok = (j) => new Response(JSON.stringify(j));
    if (caminho === '/oauth/token') {
      if (/grant_type=refresh_token/.test(corpo)) return ok({ access_token: 'pina-renovado', refresh_token: 'pinr-novo', expires_in: 2592000 });
      return ok({ access_token: 'pina-acesso-secreto', refresh_token: 'pinr-refresh-secreto', expires_in: 2592000, scope: 'boards:read boards:write pins:read pins:write user_accounts:read' });
    }
    if (caminho === '/user_account') return ok({ account_type: process.env.TESTE_PIN_PESSOAL ? 'PINNER' : 'BUSINESS', username: 'househouse', business_name: 'HOUSE Gestão Imobiliária', id: '99' });
    if (/^\/boards\?/.test(caminho)) return ok({ items: boardsNoPinterest });
    if (caminho === '/boards' && op.method === 'POST') { const j = JSON.parse(corpo); const b = { id: `b${++seq}`, name: j.name }; boardsNoPinterest.push(b); return ok(b); }
    if (caminho === '/pins' && op.method === 'POST') return ok({ id: `pin${++seq}` });
    return new Response(JSON.stringify({ code: 1, message: 'rota simulada desconhecida' }), { status: 404 });
  }
  if (u.startsWith('https://raw.githubusercontent.com/')) return new Response('', { status: 404 });
  return fetchReal(url, op);
};

(async () => {
  const PASTA = path.join(cfg.DATA_DIR, 'teste-social');
  fs.mkdirSync(PASTA, { recursive: true });
  let fid = 9700;
  const imovel = async (codigo, tipo, bairro, valor, quartos, cidade = 'Campinas') => {
    const id = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,valor,descricao)
      VALUES(?,?,'publicado','Rua Secreta','77',?,?,'SP',?,1,2,180,?,'')`, codigo, tipo, bairro, cidade, quartos, valor).lastInsertRowid);
    for (let k = 0; k < 3; k++) {
      const buf = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 40 + k * 40, g: 90, b: 140 } } }).jpeg().toBuffer();
      fs.writeFileSync(path.join(PASTA, `${codigo}-${k}.jpg`), buf);
      run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', ++fid, id, 'Fotos', `${codigo}-${k}.jpg`, 'image/jpeg', buf.length, `teste-social/${codigo}-${k}.jpg`);
    }
  };
  await imovel('CA9301', 'Casa em condomínio', 'Gramado', 2350000, 4);
  await imovel('CA9302', 'Casa em condomínio', 'Swiss Park', 2100000, 4);
  await imovel('AP9303', 'Apartamento', 'Cambuí', 980000, 3);

  const app = require('../server');
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (m, url, body) => {
    const r = await fetchReal(base + url, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && /hh_sessao/.test(sc)) cookie = sc.split(';')[0];
    const t = await r.text(); let j = t; try { j = JSON.parse(t); } catch { /* texto */ }
    return { s: r.status, j, h: r.headers };
  };
  try {
    const st = await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' });
    assert.ok(st.s < 400, JSON.stringify(st.j));
    const R = require('../src/social/redes');
    const PIN = require('../src/social/redes/pinterest');
    const P = require('../src/social/publicar');
    const planos = require('../src/social/planos');
    const tempo = require('../src/social/tempo');
    await req('GET', '/api/social'); // planeja o calendário

    // ---------- nomes dos boards
    assert.equal(PIN.plural('Casa em condomínio'), 'Casas em condomínio');
    assert.equal(PIN.plural('Apartamento'), 'Apartamentos');
    assert.equal(PIN.plural('Sala comercial'), 'Salas comerciais');
    assert.equal(PIN.plural('Cobertura'), 'Coberturas');
    assert.equal(PIN.plural('Terreno em condomínio'), 'Terrenos em condomínio');
    assert.equal(PIN.boardDe({ tipo: 'imovel' }, { x: { imovel: { tipo: 'Casa em condomínio', cidade: 'Campinas', logradouro: 'Rua Secreta' } } }).nome, 'Casas em condomínio em Campinas');
    assert.ok(!/Secreta/.test(JSON.stringify(PIN.boardDe({ tipo: 'imovel' }, { x: { imovel: { tipo: 'Casa', cidade: 'Paulínia', logradouro: 'Rua Secreta' } } }))), 'board nunca traz endereço');
    console.log('ok · boards por tipo e cidade (plural, sem endereço)');

    // ---------- a rede nasce desligada
    assert.equal(planos.ajustes().redes.pinterest, false, 'Pinterest desligado por padrão');
    assert.ok(R.disponivel().pinterest, 'app do Pinterest configurado');
    const ctas = await req('GET', '/api/social/contas');
    assert.ok(ctas.j.retorno.pinterest.endsWith('/redes/retorno/pinterest'));
    const cn = await req('GET', '/api/social/conectar/pinterest');
    assert.equal(cn.s, 200, JSON.stringify(cn.j));
    const url = new URL(cn.j.url);
    assert.equal(url.origin + url.pathname, 'https://www.pinterest.com/oauth/');
    assert.equal(url.searchParams.get('client_id'), '1234567');
    assert.equal(url.searchParams.get('response_type'), 'code');
    for (const e of ['pins:write', 'boards:write', 'boards:read', 'pins:read']) assert.ok(url.searchParams.get('scope').split(',').includes(e), `escopo ${e}`);
    assert.ok(R.confereEstado(url.searchParams.get('state'), 'pinterest', 1), 'state assinado');
    console.log('ok · conectar: link do OAuth com os escopos, desligada por padrão');

    // ---------- Trial: conecta, mas fica desligada e não publica
    const volta = async (state) => req('GET', `/redes/retorno/pinterest?code=abc&state=${encodeURIComponent(state)}`);
    let v = await volta(url.searchParams.get('state'));
    assert.equal(v.s, 302);
    assert.ok(/conexao=Pinterest\+conectado\+em\+modo\+Trial/.test(v.h.get('location')), v.h.get('location'));
    let conta = one(`SELECT * FROM social_contas WHERE rede='pinterest'`);
    assert.ok(conta && conta.ativo === 0 && /Trial/.test(conta.ultimo_erro), 'Trial: conectada e desligada');
    assert.ok(!/pina-acesso-secreto|pinr-refresh-secreto/.test(JSON.stringify(conta)), 'tokens cifrados no banco');
    assert.equal(R.decifra(conta.token), 'pina-acesso-secreto');
    assert.equal(planos.ajustes().redes.pinterest, false);
    assert.ok(chamadas.find((c) => c.caminho === '/oauth/token').auth.startsWith('Basic '), 'troca do código com Basic auth');
    assert.ok(!R.contas().some((c) => JSON.stringify(c).includes('pina-')), 'a lista de contas nunca traz token');
    console.log('ok · Trial: conecta, token cifrado, conta desligada e rede desligada');

    // conta que não é comercial é recusada
    process.env.TESTE_PIN_PESSOAL = '1';
    v = await volta(R.pinterest.link(1).match(/state=([^&]+)/)[1]);
    assert.ok(/n%C3%A3o\+%C3%A9\+comercial/.test(v.h.get('location')), 'recusa conta pessoal');
    delete process.env.TESTE_PIN_PESSOAL;

    // ---------- posts de teste: um já publicado (antigo), os do calendário seguem agendados
    const ims = all(`SELECT * FROM social_posts WHERE tipo='imovel' AND status='agendado' ORDER BY agendado_para`);
    assert.ok(ims.length > 6);
    const antigo = ims[0];
    run(`UPDATE social_posts SET status='publicado', agendado_para=?, publicado_em=?, redes='["instagram"]', resultado=? WHERE id=?`, '2026-01-02 12:00', '2026-01-02 12:01', JSON.stringify({ instagram: { ok: true, id: '1' } }), antigo.id);

    // desligada: o publicador não chama o Pinterest
    run(`UPDATE social_posts SET redes='["pinterest"]' WHERE id=?`, ims[1].id);
    const antesN = chamadas.length;
    let r = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', ims[1].id), { forcar: true });
    assert.ok(!chamadas.slice(antesN).some((c) => c.caminho === '/pins'), 'conta desligada não publica');
    run(`UPDATE social_posts SET status='agendado', resultado='{}' WHERE id=?`, ims[1].id);
    console.log('ok · Trial: nenhum pin sai');

    // ---------- Standard: liga a rede, inclui os agendados e prepara os antigos
    process.env.PINTEREST_ACESSO = 'standard';
    const antesFuturos = all(`SELECT id, tipo, redes FROM social_posts WHERE status='agendado' AND agendado_para > ?`, tempo.local());
    v = await volta(R.pinterest.link(1).match(/state=([^&]+)/)[1]);
    assert.ok(/conexao=ok/.test(v.h.get('location')), v.h.get('location'));
    conta = one(`SELECT * FROM social_contas WHERE rede='pinterest'`);
    assert.equal(conta.ativo, 1, 'Standard: conta ligada');
    assert.equal(planos.ajustes().redes.pinterest, true, 'Standard: rede ligada nos ajustes');
    const futuros = all(`SELECT id, tipo, redes, agendado_para FROM social_posts WHERE status='agendado' AND origem<>'pinterest' AND agendado_para > ?`, tempo.local());
    const pinaveis = futuros.filter((p) => ['imovel', 'signature', 'blog', 'bairro', 'revista'].includes(p.tipo));
    assert.ok(pinaveis.length && pinaveis.every((p) => JSON.parse(p.redes).includes('pinterest')), 'agendados com página própria levam o Pinterest');
    assert.ok(futuros.filter((p) => !['imovel', 'signature', 'blog', 'bairro', 'revista'].includes(p.tipo)).every((p) => !JSON.parse(p.redes).includes('pinterest')), 'cartões sem página não vão para o Pinterest');
    assert.ok(antesFuturos.length > 0);
    const copia = one(`SELECT * FROM social_posts WHERE chave=?`, `pin:${antigo.id}`);
    assert.ok(copia && copia.origem === 'pinterest' && copia.status === 'agendado' && JSON.parse(copia.redes).join() === 'pinterest', 'o post antigo ganhou uma cópia só do Pinterest');
    assert.ok(copia.agendado_para > tempo.local() && PIN.HORAS_LIVRES.includes(copia.agendado_para.slice(11, 16)), 'horário livre do calendário');
    assert.ok(!['07:00', '13:00', '17:00'].includes(copia.agendado_para.slice(11, 16)));
    // rodar de novo não duplica
    const rr = await PIN.prepararRetroativos();
    assert.equal(rr.copias, 0, 'não duplica');
    assert.equal(all(`SELECT id FROM social_posts WHERE origem='pinterest'`).length, 1);
    // nunca mais que 3 por dia (calendário + cópias)
    const porDia = {};
    for (const p of all(`SELECT agendado_para FROM social_posts WHERE status<>'cancelado' AND (redes LIKE '%"pinterest"%')`)) porDia[p.agendado_para.slice(0, 10)] = (porDia[p.agendado_para.slice(0, 10)] || 0) + 1;
    assert.ok(Math.max(...Object.values(porDia)) <= 3, `no máximo 3 por dia (${Math.max(...Object.values(porDia))})`);
    const sim = await req('POST', '/api/social/pinterest/retroativos', { simular: true });
    assert.equal(sim.s, 200); assert.equal(sim.j.copias, 0);
    console.log('ok · Standard: conta e rede ligadas, agendados incluem o Pinterest, post antigo ganha cópia em horário livre, no máximo 3 por dia');

    // as cópias não atrapalham o rodízio do planejador
    const g = require('../src/social/gerar');
    assert.equal((await g.planejar()).criados, 0);

    // ---------- publicar de verdade (simulado)
    const post = (i) => one('SELECT * FROM social_posts WHERE id=?', i);
    chamadas.length = 0;
    run(`UPDATE social_posts SET redes='["pinterest"]' WHERE id IN (?,?,?)`, ims[1].id, ims[2].id, ims[3].id);
    r = await P.publicar(post(ims[1].id), { forcar: true });
    assert.equal(r.status, 'publicado', r.motivo);
    const res1 = P.resultadoDe(r).pinterest;
    assert.ok(res1.ok && /^pin\d+$/.test(res1.id) && res1.url.includes(`/pin/${res1.id}`), JSON.stringify(res1));
    const criou = chamadas.find((c) => c.caminho === '/boards' && c.m === 'POST');
    const pin = chamadas.find((c) => c.caminho === '/pins');
    assert.ok(criou && pin, 'listou, criou o board e o pin');
    const corpo = JSON.parse(pin.corpo);
    const alvo = JSON.parse(criou.corpo);
    assert.ok(/ em Campinas$/.test(alvo.name), `board por tipo e cidade: ${alvo.name}`);
    assert.equal(alvo.privacy, 'PUBLIC');
    assert.ok(pin.auth.startsWith('Bearer pina-acesso-secreto'));
    assert.ok(corpo.board_id.startsWith('b') && corpo.title.length <= 100 && corpo.description.length <= 800);
    assert.equal(corpo.link, `${P.base()}/r/${ims[1].id}p`, 'link rastreado do Pinterest');
    assert.equal(corpo.media_source.source_type, 'image_url');
    assert.ok(corpo.media_source.url.includes(`/social/arte/${ims[1].id}/0.jpg`) && corpo.media_source.url.includes('f=pinterest'), 'arte 2:3 do Pinterest (1000×1500, nada cortado)');
    assert.ok(!/\(?\d{2}\)?\s*9?\d{4}[-\s]?\d{4}/.test(corpo.description), 'sem telefone na descrição');
    assert.ok(!/Rua Secreta/.test(pin.corpo), 'sem endereço exato');
    // o link rastreado conta o clique e leva à página com utm_source=pinterest
    const clique = await req('GET', `/r/${ims[1].id}p`);
    assert.equal(clique.s, 302);
    assert.ok(/utm_source=pinterest&utm_medium=social&utm_campaign=imovel-/.test(clique.h.get('location')), clique.h.get('location'));
    assert.ok(/redes_origem=pinterest\./.test(clique.h.get('set-cookie')));
    assert.ok(one(`SELECT 1 x FROM social_cliques WHERE post_id=? AND rede='pinterest'`, ims[1].id), 'clique contado');

    // o mesmo tipo e cidade reaproveita o board (sem listar de novo)
    chamadas.length = 0;
    const ref1 = post(ims[1].id).ref;
    const outro = ims.slice(2, 8).find((p) => p.ref !== ref1 && p.id !== antigo.id);
    run(`UPDATE social_posts SET redes='["pinterest"]' WHERE id=?`, outro.id);
    r = await P.publicar(post(outro.id), { forcar: true });
    assert.equal(r.status, 'publicado', r.motivo);
    const novoAlvo = chamadas.filter((c) => c.caminho === '/boards' && c.m === 'POST');
    assert.ok(chamadas.filter((c) => /^\/boards/.test(c.caminho)).length <= 2, 'board lembrado: no máximo uma ida a /boards');
    void novoAlvo;

    // o mesmo imóvel de novo (rodízio): não vira outro pin
    let igual = ims.find((p) => p.ref === ref1 && p.id !== ims[1].id && p.id !== antigo.id);
    if (!igual) { // o rodízio ainda não repetiu nos próximos dias: cria a repetição à mão
      const o = post(ims[1].id);
      const id = Number(run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem) VALUES(?,?,?,?,?,?,?,?,?,'agendado','["pinterest"]','auto')`, 'dup:1', o.tipo, o.ref, o.titulo, o.legenda, o.hashtags, o.link, o.slides, '2027-03-01 12:00').lastInsertRowid);
      igual = post(id);
    }
    {
      chamadas.length = 0;
      run(`UPDATE social_posts SET redes='["pinterest"]' WHERE id=?`, igual.id);
      r = await P.publicar(post(igual.id), { forcar: true });
      assert.equal(r.status, 'publicado');
      assert.ok(!chamadas.some((c) => c.caminho === '/pins'), 'imóvel repetido não cria outro pin');
      assert.equal(P.resultadoDe(r).pinterest.id, null); assert.ok(P.resultadoDe(r).pinterest.pulado);
    }
    console.log('ok · publicar: board criado, pin com link /r/<id>p, arte do Facebook, sem telefone/endereço, board lembrado, sem pin repetido');

    // trava de pins por dia
    process.env.PINTEREST_MAX_DIA = '2';
    run(`UPDATE social_posts SET publicado_em=? WHERE id IN (?,?)`, `${tempo.hoje()} 10:00`, ims[1].id, outro.id);
    const terceiro = ims.slice(2).find((p) => p.ref !== ref1 && p.id !== outro.id && p.ref !== outro.ref && p.id !== antigo.id);
    run(`UPDATE social_posts SET redes='["pinterest"]' WHERE id=?`, terceiro.id);
    chamadas.length = 0;
    r = await P.publicar(post(terceiro.id), { forcar: true });
    assert.ok(!chamadas.some((c) => c.caminho === '/pins') && r.status !== 'publicado' && /Limite de 2 pins por dia/.test(r.motivo), 'trava do dia');
    delete process.env.PINTEREST_MAX_DIA;
    console.log('ok · trava de pins por dia');

    // ---------- renovação do token
    run(`UPDATE social_contas SET expira_em=? WHERE rede='pinterest'`, tempo.local(new Date(Date.now() + 3600e3)));
    chamadas.length = 0;
    const tk = await PIN.tokenDe(one(`SELECT * FROM social_contas WHERE rede='pinterest'`));
    assert.equal(tk, 'pina-renovado');
    assert.ok(/grant_type=refresh_token/.test(chamadas[0].corpo));
    assert.equal(R.decifra(one(`SELECT token FROM social_contas WHERE rede='pinterest'`).token), 'pina-renovado');
    console.log('ok · token renovado com o refresh token');

    // ---------- status (só leitura)
    const stt = await req('GET', '/api/social/pinterest/status');
    assert.equal(stt.s, 200);
    assert.ok(stt.j.conectada && stt.j.ativa && stt.j.acesso === 'standard' && !JSON.stringify(stt.j).includes('pina-'));
  } finally { srv.close(); }
  console.log('\nPinterest: tudo certo.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
