// Teste do LinkedIn: nasce desligado, modo perfil (padrão) e pagina, credenciais do app da Página,
// conexão (OAuth e token), post com imagem (Images API + Posts API) no perfil e na Página,
// escape do texto, calendário (incluir a rede nos programados e cópias dos antigos, no máximo 3 por dia) e liberação ao conectar.
//   node test/social-linkedin.js
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-li-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.PLANO = 'profissional';
process.env.PORTAL_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.BLOG_DIARIO_URL = 'http://127.0.0.1:9/nada';
process.env.BAIRROS_CONTEUDO_URL = 'http://127.0.0.1:9/nada';
process.env.LINKEDIN_CLIENT_ID = 'cid'; process.env.LINKEDIN_CLIENT_SECRET = 'csegredo';
delete process.env.LINKEDIN_MODO; delete process.env.LINKEDIN_PAGE_CLIENT_ID; delete process.env.LINKEDIN_PAGE_CLIENT_SECRET; delete process.env.LINKEDIN_ESCOPOS;
delete process.env.DATABASE_URL; delete process.env.PORTAL_DEMONSTRACAO;

const sharp = require('sharp');
const cfg = require('../src/config');
const { run, one, all } = require('../src/db');
const tempo = require('../src/social/tempo');
const planos = require('../src/social/planos');
const R = require('../src/social/redes');
const L = require('../src/social/redes/linkedin');
const P = require('../src/social/publicar');

const fetchReal = global.fetch;
const chamadas = [];
let jpg;
global.fetch = async (url, op = {}) => {
  const u = String(url);
  if (u.startsWith('https://www.linkedin.com/oauth/v2/accessToken')) {
    chamadas.push({ u, corpo: String(op.body) });
    return new Response(JSON.stringify({ access_token: 'li-acesso-secreto', expires_in: 5184000, refresh_token: 'li-refresh-secreto', refresh_token_expires_in: 31536000 }));
  }
  if (u.startsWith('https://api.linkedin.com/rest/organizationAcls')) return new Response(JSON.stringify({ elements: [
    { role: 'ADMINISTRATOR', organization: 'urn:li:organization:5515715', state: 'APPROVED' },
    { role: 'LEAD_GEN_FORMS_MANAGER', organization: 'urn:li:organization:999', state: 'APPROVED' }] }));
  if (u.startsWith('https://api.linkedin.com/v2/userinfo')) { chamadas.push({ u }); return new Response(JSON.stringify({ sub: 'abc-sub', name: 'Gabriel Lorenzo' })); }
  if (u.startsWith('https://api.linkedin.com/v2/organizations/')) return new Response(JSON.stringify({ localizedName: 'HOUSE Gestão Imobiliária', vanityName: 'house-gestao' }));
  if (u.startsWith('https://api.linkedin.com/rest/images?action=initializeUpload')) {
    chamadas.push({ u, h: op.headers, corpo: String(op.body) });
    const n = chamadas.filter((c) => /initializeUpload/.test(c.u)).length;
    return new Response(JSON.stringify({ value: { uploadUrl: `https://www.linkedin.com/dms-uploads/img${n}`, image: `urn:li:image:IMG${n}` } }));
  }
  if (u.startsWith('https://www.linkedin.com/dms-uploads/')) { chamadas.push({ u, put: true, bytes: op.body && op.body.length, h: op.headers }); return new Response('', { status: 201 }); }
  if (u.startsWith('https://api.linkedin.com/rest/posts')) {
    chamadas.push({ u, h: op.headers, corpo: String(op.body) });
    if (global.__liFalha) return new Response(JSON.stringify({ message: 'Not enough permissions to access: partnerApiPostsExternal.CREATE.20260101' }), { status: 403 });
    return new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:700123' } });
  }
  if (/\/social\/arte\//.test(u)) return new Response(jpg, { headers: { 'content-type': 'image/jpeg' } });
  return fetchReal(url, op);
};

(async () => {
  jpg = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 10, g: 90, b: 140 } } }).jpeg().toBuffer();

  // ---- nasce desligado
  assert.equal(planos.ajustes().redes.linkedin, false, 'LinkedIn desligado por padrão');
  assert.ok(planos.REDES.includes('linkedin'));
  assert.equal(L.estado().ligado, false);
  console.log('ok · o LinkedIn nasce desligado');

  // ---- texto: escape do formato "little", sem telefone nem hashtag solta, hashtags de verdade
  const t = L.texto({ resumo: 'Casa (4 suítes) no Gramado_Campinas #casa\nLigue 19 99999-9999 {já}', link: 'https://house.corretordofuturo.app/r/12n', tags: '#imoveis #casa_campinas #campinas #luxo #extra #mais' });
  assert.ok(t.includes('Casa \\(4 suítes\\) no Gramado\\_Campinas'), t);
  assert.ok(t.includes('\\{já\\}'), t);
  assert.ok(!/(^|\s)#casa(\s|$)/.test(t.split('\n\n')[0]), 'hashtag solta do texto fica de fora');
  assert.ok(t.includes('/r/12n'), t);
  assert.equal((t.match(/\{hashtag\|\\#\|/g) || []).length, 4, 'no máximo 4 hashtags');
  assert.ok(!t.includes('casa_campinas'), 'hashtag com sublinhado é descartada');
  assert.ok(L.texto({ resumo: 'x'.repeat(5000), link: 'https://a.b/r/1n', tags: '' }).length <= 3000);
  console.log('ok · texto com caracteres reservados escapados, hashtags de verdade, limite de 3000');

  // ---- modo padrão é perfil (escopos do app Share on LinkedIn + OpenID); pagina é explícito
  assert.equal(L.modoPadrao(), 'perfil');
  assert.equal(L.estado().modo, 'perfil');
  assert.equal(L.estado().aviso, L.AVISO_PERFIL);
  assert.equal(L.estado().escopos, 'openid profile w_member_social');
  assert.equal(L.estado().appPagina, false);
  const url = new URL(L.link(7));
  assert.equal(url.origin + url.pathname, 'https://www.linkedin.com/oauth/v2/authorization');
  assert.equal(url.searchParams.get('client_id'), 'cid');
  const escopoPadrao = url.searchParams.get('scope');
  assert.ok(/openid/.test(escopoPadrao) && /profile/.test(escopoPadrao) && /w_member_social/.test(escopoPadrao) && !/w_organization_social/.test(escopoPadrao), escopoPadrao);
  assert.equal(url.searchParams.get('redirect_uri'), `${R.retorno('linkedin')}`);
  assert.equal(L.modoDoEstado(url.searchParams.get('state'), 7), 'perfil');
  assert.equal(L.modoDoEstado(url.searchParams.get('state'), 8), null, 'state de outro usuário não vale');
  const pagina = new URL(L.link(7, 'pagina'));
  assert.ok(/w_organization_social/.test(pagina.searchParams.get('scope')) && !/w_member_social/.test(pagina.searchParams.get('scope')));
  assert.equal(L.modoDoEstado(pagina.searchParams.get('state'), 7), 'pagina');
  const perfil = new URL(L.link(7, 'perfil'));
  assert.ok(/w_member_social/.test(perfil.searchParams.get('scope')) && !/w_organization_social/.test(perfil.searchParams.get('scope')));
  assert.equal(L.modoDoEstado(perfil.searchParams.get('state'), 7), 'perfil');

  // LINKEDIN_MODO e segundo par de credenciais (app Community Management), sem quebrar o app do perfil
  process.env.LINKEDIN_MODO = 'pagina';
  assert.equal(L.modoPadrao(), 'pagina');
  assert.equal(L.estado().aviso, null);
  assert.equal(new URL(L.link(7)).searchParams.get('client_id'), 'cid', 'sem PAGE_* ainda usa o app atual');
  assert.ok(/w_organization_social/.test(new URL(L.link(7)).searchParams.get('scope')));
  process.env.LINKEDIN_PAGE_CLIENT_ID = 'pagecid';
  process.env.LINKEDIN_PAGE_CLIENT_SECRET = 'pagesegredo';
  assert.equal(L.estado().appPagina, true);
  assert.equal(new URL(L.link(7)).searchParams.get('client_id'), 'pagecid');
  assert.equal(L.credenciais('pagina').id, 'pagecid');
  process.env.LINKEDIN_MODO = 'perfil';
  assert.equal(new URL(L.link(7)).searchParams.get('client_id'), 'cid', 'modo perfil continua no app atual');
  assert.equal(new URL(L.link(7, 'pagina')).searchParams.get('client_id'), 'pagecid');
  process.env.LINKEDIN_MODO = 'qualquer-coisa';
  assert.equal(L.modoPadrao(), 'perfil');
  delete process.env.LINKEDIN_MODO;
  delete process.env.LINKEDIN_PAGE_CLIENT_ID;
  delete process.env.LINKEDIN_PAGE_CLIENT_SECRET;
  assert.equal(L.modoPadrao(), 'perfil');
  assert.equal(L.estado().appPagina, false);
  console.log('ok · modo padrão perfil, escopos certos, e LINKEDIN_PAGE_CLIENT_* só no modo pagina');

  // falha do OAuth da Página (produto em análise) vira mensagem amigável; cancelar e erros do perfil continuam claros
  assert.equal(L.mensagemFalhaOAuth({ error: 'unauthorized_scope_error', error_description: 'Scope w_organization_social is not authorized', modo: 'pagina' }), L.AVISO_APROVACAO);
  assert.equal(L.mensagemFalhaOAuth({ error: 'access_denied', modo: 'pagina' }), L.AVISO_APROVACAO);
  assert.equal(L.mensagemFalhaOAuth({ message: 'O LinkedIn negou a permissão (partnerApiPostsExternal). Confira se o app tem o produto Community Management API aprovado.', modo: 'pagina', status: 403 }), L.AVISO_APROVACAO);
  assert.equal(L.mensagemFalhaOAuth({ error: 'user_cancelled_authorize', modo: 'pagina' }), 'Conexão cancelada no LinkedIn.');
  assert.equal(L.mensagemFalhaOAuth({ message: 'Nenhuma Página do LinkedIn apareceu. Confira se você é administrador da página "HOUSE Gestão Imobiliária" e se o app foi verificado por ela.', modo: 'pagina' }), 'Nenhuma Página do LinkedIn apareceu. Confira se você é administrador da página "HOUSE Gestão Imobiliária" e se o app foi verificado por ela.');
  assert.ok(/não autorizou: something went wrong/.test(L.mensagemFalhaOAuth({ error: 'server_error', error_description: 'something went wrong', modo: 'perfil' })));

  // ---- calendário antes de conectar: 6 programados (3 por dia), 1 publicado, 2 prontos para postar
  const agora = tempo.local();
  const base0 = tempo.somaDias(agora.slice(0, 10), 1);
  const ins = (chave, dia, hora, status, redes = ['instagram', 'facebook', 'google']) => run(`INSERT INTO social_posts(chave,tipo,ref,titulo,legenda,hashtags,link,slides,agendado_para,status,redes,origem) VALUES(?,?,?,?,?,?,?,?,?,?,?,'calendario')`,
    chave, 'blog', chave, `Post ${chave}`, 'Legenda', '#campinas', '/blog/x', '[{"k":"capa"}]', `${dia} ${hora}`, status, JSON.stringify(redes));
  ['07:00', '13:00', '17:00'].forEach((h, i) => { ins(`f1-${i}`, base0, h, 'agendado'); ins(`f2-${i}`, tempo.somaDias(base0, 1), h, 'agendado'); });
  ins('p-publicado', tempo.somaDias(base0, -1), '19:01', 'publicado');
  ins('p-manual-1', tempo.somaDias(base0, -3), '09:00', 'pronto_manual');
  ins('p-manual-2', tempo.somaDias(base0, -2), '09:00', 'pronto_manual');
  ins('p-cancelado', tempo.somaDias(base0, 5), '09:00', 'cancelado');

  // Depois das 17h o dia de hoje não tem mais vaga: as cópias dos posts antigos só cabem
  // depois dos dois dias já lotados (07:00, 13:00 e 17:00). Antes disso o horário livre
  // de hoje também entra, e o teste mudava de resultado conforme a hora.
  const agoraFixo = `${agora.slice(0, 10)} 18:00`;
  const sim = L.preparar({ simular: true, agora: agoraFixo });
  assert.equal(sim.incluidos, 6); assert.equal(sim.copias, 3);
  assert.equal(one(`SELECT count(*) n FROM social_posts WHERE redes LIKE '%linkedin%'`).n, 0, 'simulação não grava');
  const rp = L.preparar({ agora: agoraFixo });
  assert.equal(rp.incluidos, 6); assert.equal(rp.copias, 3);
  assert.equal(one(`SELECT count(*) n FROM social_posts WHERE status='agendado' AND redes LIKE '%"linkedin"%'`).n, 6, 'os programados incluem o LinkedIn');
  const copias = all(`SELECT * FROM social_posts WHERE chave LIKE '%#linkedin' ORDER BY agendado_para`);
  assert.equal(copias.length, 3);
  assert.ok(copias.every((c) => c.status === 'pausado' && c.redes === '["linkedin"]'), 'cópias guardadas, só do LinkedIn');
  assert.ok(copias.every((c) => c.agendado_para.slice(0, 10) > tempo.somaDias(base0, 1)), 'cópias em horário livre, depois dos programados');
  const porDia = all(`SELECT substr(agendado_para,1,10) d, count(*) n FROM social_posts WHERE redes LIKE '%"linkedin"%' AND status<>'cancelado' GROUP BY 1`);
  assert.ok(porDia.every((x) => x.n <= 3), 'no máximo 3 por dia: ' + JSON.stringify(porDia));
  assert.equal(new Set(all(`SELECT agendado_para FROM social_posts WHERE redes LIKE '%"linkedin"%'`).map((x) => x.agendado_para)).size, 9, 'nenhum horário repetido');
  assert.ok(!all(`SELECT chave FROM social_posts WHERE chave LIKE '%#linkedin'`).some((c) => /cancelado|p-cancelado/.test(c.chave)));
  const rp2 = L.preparar(); assert.equal(rp2.incluidos, 0); assert.equal(rp2.copias, 0);
  assert.equal(one(`SELECT count(*) n FROM social_posts WHERE chave LIKE '%#linkedin'`).n, 3, 'rodar de novo não duplica');
  // desligado e sem conta: o ciclo não publica nada no LinkedIn
  assert.equal(L.estado().copias_guardadas, 3); assert.equal(L.estado().agendados, 6);
  console.log('ok · calendário: programados incluem o LinkedIn, cópias dos antigos em horários livres (máx. 3/dia), sem duplicar');

  // ---- volta do OAuth: grava a Página, cifra o token, liga a rede e solta as cópias
  const ret = await L.retornoOAuth('codigo-x', null, 'pagina');
  assert.equal(ret.paginas, 1); assert.equal(ret.copias_liberadas, 3);
  const conta = R.contaAtiva('linkedin');
  assert.equal(conta.conta_id, 'urn:li:organization:5515715'); assert.equal(conta.nome, 'HOUSE Gestão Imobiliária');
  assert.ok(conta.expira_em > agora);
  const cru = JSON.stringify(all('SELECT token, refresh FROM social_contas'));
  assert.ok(!cru.includes('li-acesso-secreto') && !cru.includes('li-refresh-secreto'), 'tokens cifrados no banco');
  assert.equal(R.decifra(conta.token), 'li-acesso-secreto');
  assert.ok(/grant_type=authorization_code/.test(chamadas.find((c) => /accessToken/.test(c.u)).corpo));
  assert.equal(planos.ajustes().redes.linkedin, true, 'conectou: rede ligada');
  assert.equal(one(`SELECT count(*) n FROM social_posts WHERE chave LIKE '%#linkedin' AND status='agendado'`).n, 3, 'cópias liberadas');
  console.log('ok · conectar a Página: token cifrado, rede ligada, cópias liberadas');

  // ---- publicar: uma imagem e várias (Images API + Posts API)
  const c = R.contaAtiva('linkedin');
  const um = await L.publicar(c, { imagens: ['https://x.test/social/arte/1/0.jpg?f=facebook'], texto: 'Olá', alt: 'Casa no Gramado' });
  assert.equal(um.id, 'urn:li:share:700123'); assert.equal(um.url, 'https://www.linkedin.com/feed/update/urn:li:share:700123/');
  let post = JSON.parse(chamadas.filter((x) => /rest\/posts/.test(x.u)).pop().corpo);
  assert.equal(post.author, 'urn:li:organization:5515715'); assert.equal(post.lifecycleState, 'PUBLISHED'); assert.equal(post.visibility, 'PUBLIC');
  assert.equal(post.content.media.id, 'urn:li:image:IMG1'); assert.equal(post.content.media.altText, 'Casa no Gramado');
  const hdr = chamadas.filter((x) => /rest\/posts/.test(x.u)).pop().h;
  assert.ok(/^\d{6}$/.test(hdr['Linkedin-Version']) && hdr['X-Restli-Protocol-Version'] === '2.0.0' && hdr.Authorization === 'Bearer li-acesso-secreto');
  assert.ok(chamadas.some((x) => x.put && x.bytes === jpg.length), 'a arte inteira (alta resolução) sobe para o LinkedIn');
  const init = JSON.parse(chamadas.find((x) => /initializeUpload/.test(x.u)).corpo);
  assert.equal(init.initializeUploadRequest.owner, 'urn:li:organization:5515715');
  await L.publicar(c, { imagens: [1, 2, 3, 4].map((i) => `https://x.test/social/arte/1/${i}.jpg?f=facebook`), texto: 'Carrossel', alt: 'Casa' });
  post = JSON.parse(chamadas.filter((x) => /rest\/posts/.test(x.u)).pop().corpo);
  assert.equal(post.content.multiImage.images.length, 4); assert.ok(post.content.multiImage.images.every((i) => /^urn:li:image:/.test(i.id)));
  global.__liFalha = true;
  await assert.rejects(() => L.publicar(c, { imagens: ['https://x.test/social/arte/1/0.jpg'], texto: 'x' }), /negou a permissão.*Community Management/);
  global.__liFalha = false;
  console.log('ok · post com uma imagem e com várias (multiImage), cabeçalhos da API, erro de permissão explicado');

  // ---- renovação do token quando falta pouco
  run(`UPDATE social_contas SET expira_em=? WHERE id=?`, tempo.local(new Date(Date.now() + 86400e3)), c.id);
  const n0 = chamadas.length;
  assert.equal(await L.tokenValido(one('SELECT * FROM social_contas WHERE id=?', c.id)), 'li-acesso-secreto');
  assert.ok(/grant_type=refresh_token/.test(chamadas.slice(n0).find((x) => /accessToken/.test(x.u)).corpo), 'renova com o refresh token');
  assert.ok(one('SELECT expira_em FROM social_contas WHERE id=?', c.id).expira_em > tempo.local(new Date(Date.now() + 30 * 86400e3)));

  // ---- pelo ciclo do publicador: um post do calendário sai no LinkedIn (com a arte do Facebook, em alta resolução)
  const PASTA = path.join(cfg.DATA_DIR, 'teste-linkedin'); fs.mkdirSync(PASTA, { recursive: true });
  const imv = Number(run(`INSERT INTO imoveis(codigo,tipo,status,logradouro,numero,bairro,cidade,uf,quartos,suites,vagas,area_util,valor,descricao) VALUES('CA9201','Casa','publicado','Rua Secreta','77','Gramado','Campinas','SP',4,1,2,180,2350000,'')`).lastInsertRowid);
  for (let k = 0; k < 3; k++) { fs.writeFileSync(path.join(PASTA, `a${k}.jpg`), jpg); run('INSERT INTO arquivos(id,imovel_id,categoria,nome,mime,tamanho,caminho_local) VALUES(?,?,?,?,?,?,?)', 9700 + k, imv, 'Fotos', `a${k}.jpg`, 'image/jpeg', jpg.length, `teste-linkedin/a${k}.jpg`); }
  await require('../src/social/gerar').planejar();
  const alvo = one(`SELECT * FROM social_posts WHERE tipo='imovel' AND status='agendado' ORDER BY agendado_para LIMIT 1`);
  assert.ok(alvo, 'o planejador criou um post de imóvel');
  run(`UPDATE social_posts SET redes=? WHERE id=?`, '["linkedin"]', alvo.id);
  const r = await P.publicar(one('SELECT * FROM social_posts WHERE id=?', alvo.id));
  assert.equal(r.status, 'publicado', r.motivo);
  const res = JSON.parse(r.resultado); assert.ok(res.linkedin.ok && res.linkedin.url, JSON.stringify(res));
  const postFinal = JSON.parse(chamadas.filter((x) => /rest\/posts/.test(x.u)).pop().corpo);
  assert.ok(/\/r\/\d+n/.test(postFinal.commentary), 'link rastreado do LinkedIn (/r/<id>n)');
  assert.ok(!/Rua Secreta|\(\d{2}\)\s?9/.test(postFinal.commentary), 'sem endereço exato nem telefone');
  assert.ok(postFinal.content.multiImage || postFinal.content.media);
  // rede desligada: com a conta conectada mas o ajuste desligado, não publica
  planos.salvaAjustes({ redes: { linkedin: false } });
  const alvo2 = one(`SELECT * FROM social_posts WHERE tipo='imovel' AND status='agendado' AND id<>? ORDER BY agendado_para LIMIT 1`, alvo.id);
  run(`UPDATE social_posts SET redes=? WHERE id=?`, '["linkedin"]', alvo2.id);
  const n1 = chamadas.length;
  await P.publicar(one('SELECT * FROM social_posts WHERE id=?', alvo2.id));
  assert.ok(chamadas.slice(n1).every((x) => !/linkedin/.test(x.u)), 'desligado não publica');
  console.log('ok · o publicador manda o post para o LinkedIn (arte alta, link /r/<id>n, sem endereço) e respeita o interruptor');

  // ---- OAuth no perfil pessoal (fallback até a Página ser aprovada) e publicação no urn:li:person
  const nPerfil = chamadas.length;
  const retP = await L.retornoOAuth('codigo-perfil', null, 'perfil');
  assert.equal(retP.modo, 'perfil'); assert.equal(retP.perfil, 1);
  const contaP = R.contaAtiva('linkedin');
  assert.equal(contaP.conta_id, 'urn:li:person:abc-sub');
  assert.equal(contaP.nome, 'Gabriel Lorenzo');
  assert.equal(JSON.parse(contaP.dados).tipo, 'perfil');
  const trocaP = chamadas.slice(nPerfil).find((c) => /accessToken/.test(c.u));
  assert.ok(trocaP && /client_id=cid/.test(trocaP.corpo), 'perfil usa o app atual, não o da Página');
  assert.ok(chamadas.slice(nPerfil).some((c) => /userinfo/.test(c.u || '')), 'leu o perfil em /v2/userinfo');
  assert.ok(chamadas.slice(nPerfil).every((c) => !/organizationAcls/.test(c.u || '')), 'perfil não lista Páginas');
  const pubP = await L.publicar(contaP, { imagens: ['https://x.test/social/arte/1/0.jpg?f=facebook'], texto: 'Olá perfil', alt: 'Casa' });
  assert.equal(pubP.id, 'urn:li:share:700123');
  const postP = JSON.parse(chamadas.filter((x) => /rest\/posts/.test(x.u)).pop().corpo);
  assert.equal(postP.author, 'urn:li:person:abc-sub');
  console.log('ok · conectar e publicar no perfil pessoal (urn:li:person)');

  // ---- conexão por token + número da Página
  await assert.rejects(() => L.conectarComToken('curto', '123', 1), /acesso inteiro/);
  await assert.rejects(() => L.conectarComToken('t'.repeat(40), 'abc', 1), /número da Página/);
  const rt = await L.conectarComToken('t'.repeat(40), 'urn:li:organization:5515715', null);
  assert.equal(rt.paginas, 1);
  console.log('ok · conexão por token e número da Página');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
