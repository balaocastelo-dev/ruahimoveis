// Várias Páginas e Instagrams da Meta no mesmo post: busca nos portfólios, marca quem recebe,
// resultado por conta, falha isolada, limite por conta e arte no formato de cada rede.
//   node test/social-meta-contas.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-meta-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PLANO = 'profissional';
process.env.PUBLIC_URL = 'http://127.0.0.1:9';
process.env.META_APP_ID = '123'; process.env.META_APP_SECRET = 'segredo';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
delete process.env.DATABASE_URL;
delete process.env.PORTAL_DEMONSTRACAO;
delete process.env.META_LIMITE_DIA;
delete process.env.META_ORCAMENTO_MS;

const { run, one, all, setConfig } = require('../src/db');
const tempo = require('../src/social/tempo');
const arte = require('../src/social/arte');

const fetchReal = global.fetch;
const chamadas = [];
let modo = 'portfolios';
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
const erro = (message, code, status = 400) => json({ error: { message, code } }, status);

global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1:9')) return new Response('no', { status: 404 });
  if (u.startsWith('http://127.0.0.1:') || u.startsWith('http://localhost:')) return fetchReal(url, op);
  if (!u.startsWith('https://graph.facebook.com/')) return new Response('fora', { status: 404 });
  const parsed = new URL(u);
  const pathName = parsed.pathname;
  chamadas.push({ path: pathName, corpo: op.body ? String(op.body) : '' });
  const partes = pathName.split('/').filter(Boolean);
  const ultimo = partes[partes.length - 1];
  const penultimo = partes[partes.length - 2];
  const id = ['photos', 'media', 'media_publish', 'feed', 'accounts', 'businesses', 'owned_pages', 'client_pages', 'owned_instagram_accounts', 'instagram_accounts', 'me'].includes(ultimo) ? penultimo : ultimo;
  if (pathName.endsWith('/me/accounts')) {
    if (modo === 'vazio' || modo === 'perfil' || modo === 'pagina') return json({ data: [] });
    if (parsed.searchParams.get('after') === 'p2') {
      return json({ data: [{ id: '333', name: 'Página Casas', access_token: 'tk-333', instagram_business_account: { id: '3003', username: 'house.casas', name: 'Casas' } }] });
    }
    return json({
      data: [
        { id: '111', name: 'HOUSE Gestão Imobiliária', access_token: 'tk-111', instagram_business_account: { id: '1001', username: 'house.gestaoimobiliaria', name: 'HOUSE' } },
        { id: '222', name: 'Rafael Lorenzo Garcia', access_token: 'tk-222', instagram_business_account: { id: '2002', username: 'rafael.lorenzo_', name: 'Rafael Lorenzo' } },
      ],
      paging: { next: 'https://graph.facebook.com/v24.0/me/accounts?after=p2' },
    });
  }
  if (pathName.endsWith('/me/businesses')) {
    if (modo === 'sem-portfolio') return erro('(#200) Requires business_management permission', 200);
    if (modo === 'perfil' || modo === 'pagina' || modo === 'vazio') return json({ data: [] });
    return json({ data: [{ id: 'bm1', name: 'BM - House' }, { id: 'bm2', name: 'HOUSE Gestão Imobiliária' }] });
  }
  if (pathName.endsWith('/owned_pages')) {
    if (pathName.includes('/bm2/')) return json({ data: [{ id: '111', name: 'HOUSE Gestão Imobiliária', access_token: 'tk-111', instagram_business_account: { id: '1001', username: 'house.gestaoimobiliaria' } }] });
    return json({ data: [
      { id: '444', name: 'Página Terrenos', access_token: 'tk-444', instagram_business_account: { id: '4004', username: 'house.terrenos', name: 'Terrenos' } },
      { id: '555', name: 'Página Paulínia' },
      { id: '888', name: 'Sem Acesso' },
    ] });
  }
  if (pathName.endsWith('/client_pages')) {
    return json({ data: [{ id: '666', name: 'L7 Select imóveis', access_token: 'tk-666', portfolio: 'BM - House' }] });
  }
  if (pathName.endsWith('/owned_instagram_accounts')) {
    return json({ data: [{ id: '4004', username: 'house.terrenos' }, { id: '7777', username: 'gabriel.lorenzo', name: 'Gabriel Lorenzo' }] });
  }
  if (pathName.endsWith('/instagram_accounts')) return erro('(#10) permissão insuficiente', 10);
  if (pathName.endsWith('/me')) {
    if (modo === 'perfil') return json({ id: '999', name: 'Thiago', first_name: 'Thiago' });
    if (modo === 'pagina') return json({ id: '321', name: 'Página Token', category: 'Real Estate', instagram_business_account: { id: '654', username: 'house.pagina' } });
    return erro('não é página', 100);
  }
  if (id === '555') return json({ id: '555', name: 'Página Paulínia', access_token: 'tk-555', instagram_business_account: { id: '5005', username: 'house.paulinia' } });
  if (id === '666') return json({ id: '666', instagram_business_account: { id: '6006', username: 'l7.select', name: 'L7 Select' } });
  if (id === '888') return erro('(#200) Requires pages_manage_posts permission', 200);
  if (pathName.endsWith('/media') && id === '1001' && modo === 'limite-ig') return erro('Application request limit reached', 4, 429);
  if (pathName.endsWith('/photos') && id === '444' && modo === 'falha-444') return erro('A Página recusou a foto', 100);
  if (pathName.endsWith('/photos') && id === '111' && modo === 'limite-app') return erro('Application request limit reached', 4, 429);
  if (pathName.endsWith('/photos') && id === '111' && modo === 'limite-pagina') return erro('Page request limit reached', 32, 429);
  if (pathName.endsWith('/photos')) return json({ id: `foto-${id}`, post_id: `${id}_post` });
  if (pathName.endsWith('/media')) return json({ id: `c-${id}` });
  if (pathName.endsWith('/media_publish')) return json({ id: `pub-${id}` });
  if (/status_code/.test(parsed.search)) return json({ status_code: 'FINISHED' });
  if (/permalink/.test(parsed.search)) return json({ permalink: `https://instagram.com/p/${id}` });
  return erro('rota simulada desconhecida', 1);
};

const R = require('../src/social/redes');
const P = require('../src/social/publicar');

const ativo = (rede, contaId) => one('SELECT ativo, nome, usuario FROM social_contas WHERE rede=? AND conta_id=?', rede, contaId);
const postDica = (redes, extra = {}) => {
  const id = Number(run(`INSERT INTO social_posts(chave,tipo,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem,resultado) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    `dica-${Date.now()}-${Math.random()}`, 'dica', 'Dica de visita', 'Um texto curto para o post.', '#campinas', '/imoveis',
    JSON.stringify([{ k: 'cartao', titulo: 'Dica', texto: 'Vale agendar a visita.' }]), tempo.local(), extra.status || 'agendado', JSON.stringify(redes), 'manual', extra.resultado || '{}').lastInsertRowid);
  return one('SELECT * FROM social_posts WHERE id=?', id);
};
const bateu = (id, sufixo) => chamadas.some((c) => c.path.endsWith(`/${id}/${sufixo}`));
const det = (post, rede, id) => { const r = JSON.parse(post.resultado); return r[rede] && r[rede].contas && r[rede].contas[id]; };

(async () => {
  try {
    assert.equal(arte.FORMATOS.feed[0], 1080); assert.equal(arte.FORMATOS.feed[1], 1350);
    assert.deepEqual(arte.FORMATOS.facebook, arte.FORMATOS.feed);
    assert.ok(arte.MARGEM_GRADE >= 34, 'a grade 3:4 do Instagram corta ~34 px de cada lado numa arte 4:5');
    assert.equal(R.contaPessoal({ nome: 'Rafael Lorenzo Garcia' }), true);
    assert.equal(R.contaPessoal({ usuario: '@rafael.lorenzo_' }), true);
    assert.equal(R.contaPessoal({ nome: 'Gabriel Lorenzo' }), true);
    assert.equal(R.contaPessoal({ nome: 'HOUSE Gestão Imobiliária', usuario: '@house.gestaoimobiliaria' }), false);
    assert.equal(R.contaPessoal({ nome: 'Página Paulínia' }), false);
    console.log('ok · pessoal do Rafael/Gabriel fica de fora; a arte 4:5 cabe na área segura');

    const tela = fs.readFileSync(path.join(__dirname, '../public/social.js'), 'utf8');
    assert.ok(tela.includes('Receber posts') && tela.includes('Parar de receber') && tela.includes('rafael.lorenzo_') && tela.includes('rs-segmento') && tela.includes('Principal deste segmento'));
    console.log('ok · a tela de contas marca e desmarca quem recebe posts');

    const r0 = await R.conectarComToken('EAAB-token-de-teste-bem-comprido-123456789', null);
    assert.equal(r0.paginas, 6, JSON.stringify(r0));
    assert.equal(r0.instagram, 6, JSON.stringify(r0));
    assert.ok(r0.sem_token >= 1);
    assert.ok(r0.instagram_sem_pagina >= 1);
    assert.ok(r0.avisos.some((a) => /gabriel\.lorenzo|sem Página/.test(a)));
    assert.ok(r0.avisos.some((a) => /instagram_accounts|permissão/.test(a)));
    assert.ok(!JSON.stringify(r0).includes('tk-') && !JSON.stringify(all('SELECT token FROM social_contas')).includes('tk-111'), 'token não volta e fica cifrado');
    for (const [rede, id, on] of [['facebook', '111', 0], ['facebook', '333', 0], ['facebook', '444', 0], ['facebook', '555', 0], ['facebook', '666', 0], ['facebook', '222', 0], ['instagram', '1001', 0], ['instagram', '3003', 0], ['instagram', '4004', 0], ['instagram', '5005', 0], ['instagram', '6006', 0], ['instagram', '2002', 0]]) {
      const c = ativo(rede, id);
      assert.ok(c, `${rede} ${id} não foi gravado`);
      assert.equal(c.ativo, on, `${rede} ${id} ativo=${c.ativo}, esperado ${on}`);
    }
    assert.equal(one('SELECT id FROM social_contas WHERE conta_id=?', '888'), undefined, 'página sem token não entra');
    assert.equal(one('SELECT id FROM social_contas WHERE conta_id=?', '7777'), undefined, 'Instagram sem Página não entra');
    assert.equal(one('SELECT count(*) n FROM social_contas WHERE rede=? AND conta_id=?', 'facebook', '111').n, 1, 'página repetida no portfólio não duplica');
    const casa = one('SELECT dados FROM social_contas WHERE conta_id=?', '444');
    assert.ok(JSON.parse(casa.dados).portfolio === 'BM - House');
    console.log('ok · traz Páginas e Instagrams do perfil e dos portfólios; conta nova nasce desmarcada');

    R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', '444').id, 'terrenos', true);
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id=?', 'instagram', '2002');
    await R.conectarComToken('EAAB-token-de-teste-bem-comprido-123456789', null);
    assert.equal(ativo('facebook', '111').ativo, 0, 'reconectar não liga conta nova nem quem estava desmarcada');
    assert.equal(ativo('instagram', '2002').ativo, 0, 'reconectar desliga de novo a conta pessoal');
    assert.equal(ativo('facebook', '222').ativo, 0, 'pessoal continua desmarcado');
    assert.equal(ativo('facebook', '444').ativo, 1, 'a conta que já recebia posts continua');
    assert.equal(JSON.parse(one('SELECT dados FROM social_contas WHERE conta_id=?', '444').dados).segmento, 'terrenos');
    R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', '444').id, null, false);
    console.log('ok · reconectar preserva a marca e o segmento');

    modo = 'sem-portfolio';
    const antes = one('SELECT count(*) n FROM social_contas').n;
    const r1 = await R.conectarComToken('EAAB-token-de-teste-bem-comprido-123456789', null);
    assert.ok(r1.paginas >= 1 && r1.avisos.some((a) => /business_management|Portfólios/.test(a)));
    assert.ok(one('SELECT count(*) n FROM social_contas').n >= antes);
    console.log('ok · sem permissão de portfólio, as Páginas do perfil continuam entrando');

    modo = 'perfil';
    await assert.rejects(() => R.conectarComToken('EAAB-token-de-teste-bem-comprido-perfil-123456', null), /perfil pessoal/);
    assert.equal(one('SELECT id FROM social_contas WHERE conta_id=?', '999'), undefined);
    modo = 'pagina';
    const rPag = await R.conectarComToken('EAAB-token-da-pagina-bem-comprido-123456', null);
    assert.equal(rPag.paginas, 1); assert.equal(ativo('facebook', '321').ativo, 0); assert.equal(ativo('instagram', '654').ativo, 0);
    modo = 'portfolios';
    console.log('ok · token de perfil pessoal não publica; token de Página grava a Página');

    R.salvarConta({ rede: 'google', conta_id: 'g1', nome: 'Um', refresh: 'a', ativo: 1 }, null);
    R.salvarConta({ rede: 'google', conta_id: 'g2', nome: 'Dois', refresh: 'b', ativo: 0 }, null);
    R.ativar(one('SELECT id FROM social_contas WHERE conta_id=?', 'g2').id);
    assert.equal(ativo('google', 'g1').ativo, 0); assert.equal(ativo('google', 'g2').ativo, 1);
    const fb1 = one('SELECT id FROM social_contas WHERE conta_id=?', '444').id;
    const fb2 = one('SELECT id FROM social_contas WHERE conta_id=?', '333').id;
    run('UPDATE social_contas SET ativo=1 WHERE id=?', fb2);
    R.ativar(fb1);
    assert.equal(ativo('facebook', '333').ativo, 1, 'ligar uma Página não desliga as outras');
    R.receber(fb2, false);
    assert.equal(ativo('facebook', '333').ativo, 0);
    R.receber(fb2, true);
    console.log('ok · Google segue com uma conta; Facebook acumula');

    run('UPDATE social_contas SET ativo=0 WHERE rede IN (?,?)', 'facebook', 'instagram');
    for (const id of ['111', '333', '444']) run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id=?', 'facebook', id);
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id=?', 'instagram', '1001');
    chamadas.length = 0;
    let post = postDica(['instagram', 'facebook']);
    modo = 'falha-444';
    let pub = await P.publicar(post);
    assert.equal(pub.status, 'parcial', pub.motivo);
    const res = JSON.parse(pub.resultado);
    assert.equal(res.instagram.url, 'https://instagram.com/p/pub-1001');
    assert.ok(det(pub, 'facebook', '111').ok && det(pub, 'facebook', '111').url.includes('111_post'));
    assert.ok(det(pub, 'facebook', '333').ok);
    assert.equal(det(pub, 'facebook', '444').ok, false);
    assert.ok(det(pub, 'facebook', '444').tentativas >= 1);
    assert.ok(!det(pub, 'facebook', '222') && !det(pub, 'instagram', '2002'), 'pessoal não recebe');
    assert.ok(chamadas.some((c) => /1001\/media/.test(c.path) && /f%3Dfeed/.test(c.corpo)), 'Instagram pede a arte feed');
    assert.ok(chamadas.some((c) => /111\/photos/.test(c.path) && /f%3Dfacebook/.test(c.corpo)), 'Facebook pede a arte facebook');
    assert.ok(!bateu('222', 'photos') && !bateu('2002', 'media'));
    const nFalhas = chamadas.filter((c) => /444\/photos/.test(c.path)).length;
    modo = 'portfolios';
    chamadas.length = 0;
    pub = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', post.id));
    assert.equal(pub.status, 'publicado', pub.motivo);
    assert.ok(det(pub, 'facebook', '444').ok && det(pub, 'facebook', '444').url);
    assert.equal(chamadas.filter((c) => /444\/photos/.test(c.path)).length, 1);
    assert.ok(!chamadas.some((c) => /\/(111|333)\/photos|\/1001\/media/.test(c.path)), 'não republica em quem já recebeu');
    assert.ok(nFalhas >= 1);
    console.log('ok · publica em cada conta marcada, isola a falha e não duplica');

    run('UPDATE social_posts SET status=?, resultado=? WHERE id=?', 'parcial', JSON.stringify({
      facebook: { ok: true, id: 'old', url: 'https://www.facebook.com/old', em: tempo.local(), conta: 'Página Casas' },
    }), post.id);
    run('UPDATE social_contas SET ativo=0 WHERE rede=?', 'instagram');
    run('UPDATE social_contas SET ativo=0 WHERE rede=? AND conta_id IN (?,?)', 'facebook', '111', '444');
    chamadas.length = 0;
    pub = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', post.id));
    assert.ok(!bateu('333', 'photos'), 'resultado antigo pelo nome da Página não duplica');
    assert.equal(pub.status, 'publicado');
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id IN (?,?)', 'facebook', '111', '444');
    console.log('ok · post que já saiu na conta antiga não é repetido nela');

    modo = 'limite-pagina';
    post = postDica(['facebook']);
    run('UPDATE social_contas SET ativo=0 WHERE rede=? AND conta_id=?', 'instagram', '1001');
    chamadas.length = 0;
    pub = await P.publicar(post);
    assert.equal(det(pub, 'facebook', '111').ok, false);
    assert.equal(det(pub, 'facebook', '111').tentativas || 0, 0, 'limite da Página não queima as 3 tentativas');
    assert.ok(det(pub, 'facebook', '111').adiar_ate);
    assert.ok(det(pub, 'facebook', '333').ok && det(pub, 'facebook', '444').ok, 'as outras Páginas seguem');
    chamadas.length = 0;
    await P.publicar(one('SELECT * FROM social_posts WHERE id=?', post.id));
    assert.ok(!bateu('111', 'photos'), 'não insiste na conta que está no limite');
    console.log('ok · limite de uma Página não trava as outras');

    modo = 'limite-app';
    post = postDica(['facebook']);
    chamadas.length = 0;
    pub = await P.publicar(post);
    assert.ok(det(pub, 'facebook', '111').adiar_ate);
    assert.ok(!det(pub, 'facebook', '333'), 'estoura o limite do app: as próximas contas ficam para a rodada seguinte, sem erro');
    assert.equal(await P.aindaFalta(pub), true);
    console.log('ok · limite do app adia o resto da rodada sem marcar erro');

    process.env.META_LIMITE_DIA = '1';
    modo = 'portfolios';
    run('UPDATE social_contas SET ativo=0 WHERE rede=?', 'facebook');
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id IN (?,?)', 'facebook', '555', '666');
    const semente = postDica(['facebook'], { status: 'publicado', resultado: JSON.stringify({ facebook: { ok: true, contas: { '555': { ok: true, em: tempo.local(), conta_id: '555', url: 'https://www.facebook.com/ja' } } } }) });
    run('UPDATE social_posts SET publicado_em=? WHERE id=?', tempo.local(), semente.id);
    post = postDica(['facebook']);
    chamadas.length = 0;
    pub = await P.publicar(post);
    assert.ok(!bateu('555', 'photos'), 'conta que já bateu o limite do dia não é chamada');
    assert.ok(/24 h/.test(det(pub, 'facebook', '555').erro));
    assert.ok(det(pub, 'facebook', '666').ok);
    assert.equal(await P.aindaFalta(pub), false, 'conta adiada pelo limite diário não segura a fila');
    delete process.env.META_LIMITE_DIA;
    run('UPDATE social_contas SET ativo=0 WHERE rede=? AND conta_id IN (?,?)', 'facebook', '555', '666');
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id IN (?,?,?)', 'facebook', '111', '333', '444');
    console.log('ok · limite diário é por conta e não segura as outras');

    process.env.META_ORCAMENTO_MS = '0';
    post = postDica(['facebook']);
    chamadas.length = 0;
    pub = await P.publicar(post);
    assert.ok(det(pub, 'facebook', '111').ok);
    assert.ok(!det(pub, 'facebook', '333'), 'passou do tempo: o restante fica para a próxima rodada');
    assert.equal(pub.status, 'parcial');
    delete process.env.META_ORCAMENTO_MS;
    chamadas.length = 0;
    pub = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', post.id));
    assert.ok(!bateu('111', 'photos') && bateu('333', 'photos') && det(pub, 'facebook', '444').ok);
    console.log('ok · o prazo da função não repete quem já recebeu e continua nas outras');

    setConfig('social_planejado_em', tempo.local());
    setConfig('social_publicou_em', null);
    run('UPDATE social_contas SET ativo=0 WHERE rede=?', 'facebook');
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id=?', 'facebook', '111');
    const presa = postDica(['facebook'], { status: 'parcial', resultado: JSON.stringify({ facebook: { contas: { '111': { ok: false, erro: 'limite', tentativas: 0, adiar_ate: tempo.local(new Date(Date.now() + 3600e3)), conta_id: '111' } } } }) });
    run('UPDATE social_posts SET agendado_para=?, atualizado_em=? WHERE id=?', tempo.local(new Date(Date.now() - 3600e3)), tempo.local(new Date(Date.now() - 3600e3)), presa.id);
    const segue = postDica(['facebook']);
    run('UPDATE social_posts SET agendado_para=? WHERE id=?', tempo.local(new Date(Date.now() - 60e3)), segue.id);
    chamadas.length = 0;
    const ciclo = await P.ciclo({ agora: tempo.local() });
    assert.ok(ciclo.publicados.some((x) => x.id === segue.id), JSON.stringify(ciclo));
    assert.ok(!ciclo.publicados.some((x) => x.id === presa.id));
    assert.equal(one('SELECT status FROM social_posts WHERE id=?', segue.id).status, 'publicado');
    console.log('ok · conta no limite não impede o próximo post');

    const S = require('../src/social/segmentos');
    const vivo = (im) => ({ x: { imovel: { finalidade: 'venda', tipo: 'Apartamento', valor: 900000, bairro: 'Cambuí', cidade: 'Campinas', ...im } } });
    assert.equal(S.segmentoDe({ tipo: 'blog' }, null), 'dicas');
    assert.equal(S.segmentoDe({ tipo: 'bairro' }, null), 'dicas');
    assert.equal(S.segmentoDe({ tipo: 'dica' }, null), 'dicas');
    assert.equal(S.segmentoDe({ tipo: 'novidades' }, null), 'principal');
    assert.equal(S.segmentoDe({ tipo: 'revista' }, null), 'principal');
    assert.equal(S.segmentoDe({ tipo: 'bastidores' }, null), 'bastidores');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({})), 'principal');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ valor: 2000000 })), 'principal', 'R$ 2 milhões ainda não é acima');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ valor: 2000001 })), 'select');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Casa', valor: 3500000, cidade: 'Paulínia' })), 'select', 'alto padrão vem antes da cidade');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Casa', valor: 800000, cidade: 'Paulínia' })), 'paulinia');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Terreno', valor: 800000, cidade: 'Paulínia' })), 'paulinia');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Casa em condomínio', valor: 1500000, cidade: 'Campinas' })), 'casas');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Terreno', valor: 900000 })), 'terrenos');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Chácara', valor: 2000000 })), 'terrenos');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Área', valor: 500000 })), 'terrenos');
    assert.equal(S.segmentoDe({ tipo: 'signature' }, vivo({ valor: 5000000 })), 'select');
    assert.equal(S.segmentoDe({ tipo: 'imovel' }, vivo({ tipo: 'Casa', finalidade: 'locacao', valor: 0 })), 'casas');
    const dupla = [
      { id: 1, dados: JSON.stringify({ segmento: 'casas', principal: true }) },
      { id: 2, dados: JSON.stringify({ segmento: 'casas', principal: false }) },
      { id: 3, dados: '{}' },
    ];
    assert.deepEqual(S.escolherContas(dupla, 'casas', true).map((c) => c.id), [1]);
    assert.deepEqual(S.escolherContas(dupla, 'dicas', true).map((c) => c.id), [3], 'segmento sem conta volta para quem não tem segmento');
    assert.equal(S.escolherContas(dupla, 'casas', false).length, 3, 'sem nenhum segmento, todas as marcadas recebem');
    console.log('ok · a conta do imóvel segue preço, Paulínia, casa, terreno e o resto');

    run('UPDATE social_contas SET ativo=0 WHERE rede IN (?,?)', 'facebook', 'instagram');
    run('UPDATE social_contas SET ativo=1 WHERE rede=? AND conta_id=?', 'facebook', '111');
    const id444 = one('SELECT id FROM social_contas WHERE conta_id=?', '444').id;
    const id333 = one('SELECT id FROM social_contas WHERE conta_id=?', '333').id;
    const id666 = one('SELECT id FROM social_contas WHERE conta_id=?', '666').id;
    R.definirSegmento(id444, 'terrenos', true);
    R.definirSegmento(id666, 'dicas', true);
    const idsDe = (tipo, v) => P.contasAlvo({ tipo, redes: '["facebook"]' }, v).map(([, c]) => c.conta_id);
    assert.deepEqual(idsDe('dica', null), ['666']);
    assert.deepEqual(idsDe('imovel', vivo({ valor: 2500000 })), ['111'], 'Select sem conta cai na HOUSE, que não tem segmento');
    R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', '555').id, 'select', true);
    assert.deepEqual(idsDe('imovel', vivo({ valor: 2500000 })), ['555']);
    assert.deepEqual(idsDe('imovel', vivo({ tipo: 'Casa', valor: 3500000 })), ['555'], 'casa acima de R$ 2 milhões não sai na conta de casas');
    R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', '555').id, 'paulinia', true);
    assert.deepEqual(idsDe('imovel', vivo({ tipo: 'Casa', cidade: 'Paulínia', valor: 900000 })), ['555']);
    R.definirSegmento(id333, 'casas', true);
    assert.deepEqual(idsDe('imovel', vivo({ tipo: 'Casa', valor: 900000, cidade: 'Campinas' })), ['333']);
    const id321 = one('SELECT id FROM social_contas WHERE conta_id=?', '321').id;
    R.definirSegmento(id321, 'casas', false);
    assert.deepEqual(idsDe('imovel', vivo({ tipo: 'Casa em condomínio', valor: 1800000 })), ['333'], 'a outra conta do mesmo segmento não repete o imóvel');
    assert.deepEqual(idsDe('imovel', vivo({ tipo: 'Terreno', valor: 400000 })), ['444']);
    assert.throws(() => R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', '222').id, 'principal', true), /pessoal/);
    R.salvarConta({ rede: 'facebook', conta_id: 'ramos', nome: 'A.RamosGrupo', token: 'tk-ramos-teste', ativo: 0 }, null);
    assert.throws(() => R.definirSegmento(one('SELECT id FROM social_contas WHERE conta_id=?', 'ramos').id, 'dicas', true), /decisão/);
    modo = 'portfolios';
    run('UPDATE social_contas SET ativo=0 WHERE rede=? AND conta_id<>?', 'facebook', '666');
    chamadas.length = 0;
    pub = await P.publicar(postDica(['facebook']));
    assert.equal(pub.status, 'publicado', pub.motivo);
    assert.ok(bateu('666', 'photos') && !bateu('111', 'photos') && !bateu('444', 'photos') && !bateu('333', 'photos'), 'a dica sai só na conta de conteúdo');
    console.log('ok · cada post sai só na conta principal do segmento');

    const app = require('../server');
    const srv = app.listen(0);
    const base = `http://127.0.0.1:${srv.address().port}`;
    let cookie = '';
    const req = async (m, url, body) => {
      const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc && /hh_sessao/.test(sc)) cookie = sc.split(';')[0];
      const t = await r.text(); let j = t; try { j = JSON.parse(t); } catch { /* html */ }
      return { s: r.status, j };
    };
    const st = await req('POST', '/api/setup', { nome: 'Thiago Adm', email: 'adm@exemplo.test', senha: 'Teste1234' });
    assert.ok(st.s < 400, JSON.stringify(st.j));
    const idPessoal = one('SELECT id FROM social_contas WHERE conta_id=?', '222').id;
    const off = await req('POST', `/api/social/contas/${idPessoal}/receber`, { ativo: false });
    assert.equal(off.s, 200); assert.equal(off.j.ativo, 0);
    const on = await req('POST', `/api/social/contas/${idPessoal}/receber`, { ativo: true });
    assert.equal(on.s, 400);
    const segPessoal = await req('POST', `/api/social/contas/${idPessoal}/segmento`, { segmento: 'principal', principal: true });
    assert.equal(segPessoal.s, 400);
    const idConteudo = one('SELECT id FROM social_contas WHERE conta_id=?', '666').id;
    const seg = await req('POST', `/api/social/contas/${idConteudo}/segmento`, { segmento: 'dicas', principal: true });
    assert.equal(seg.s, 200); assert.equal(seg.j.ativo, 1);
    const lista = await req('GET', '/api/social/contas');
    const pessoal = lista.j.contas.find((c) => c.conta_id === '222');
    assert.equal(pessoal.pessoal, true);
    assert.ok(lista.j.contas.some((c) => c.conta_id === '444' && c.portfolio === 'BM - House'));
    assert.ok(!JSON.stringify(lista.j).includes('tk-'));
    R.receber(idPessoal, false);
    srv.close();
    console.log('ok · a gestão liga e desliga o recebimento pela API');

    console.log('\nMeta, várias contas: tudo certo.');
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
