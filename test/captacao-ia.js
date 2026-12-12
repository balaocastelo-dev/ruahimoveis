// Captação de proprietários por IA (WhatsApp QR) e pré-atendimento antes da roleta.
// Nenhuma mensagem sai de verdade: CAPTACAO_IA_ENVIAR fica vazio e o banco é temporário.
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-cap-'));
process.env.HOUSE_DB = path.join(tmp, 't.db');
process.env.SECRET_KEY = process.env.SECRET_KEY || 'x'.repeat(48);
process.env.IA_MODO = 'desligado';
process.env.TZ = 'America/Sao_Paulo';
process.env.CAPTACAO_IA_WHATSAPP = 'simulado';
process.env.CAPTACAO_IA_ENVIAR = '';
process.env.CAPTACAO_IA_INTERVALO_S = '0';
process.env.CAPTACAO_IA_USAR_MODELO = '';
process.env.CAPTACAO_IA_WEBHOOK_TOKEN = 'tok-teste-captacao';
delete process.env.GEMINI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;

const app = require('../server');
const assert = require('assert');
const { setConfig } = require('../src/db');
const cap = require('../src/services/captacao-ia');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '../sql/house-captacao-ia-whatsapp.sql'), 'utf8');
  assert.ok(!/^\s*DROP\b/im.test(sql), 'migração sem comando DROP');
  assert.ok(!/^\s*DELETE\s+FROM\b/im.test(sql), 'migração sem apagar linhas');
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS house.captacao_ia_numeros'));
  assert.ok(!/ENABLE ROW LEVEL SECURITY/i.test(sql));
  assert.ok(sql.includes('REVOKE ALL'));
  const tela = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  assert.ok(tela.includes('Disparar IA de captação (WhatsApp)'));
  assert.ok(tela.includes('Pré-atendimento de leads pela IA'));
  assert.ok(tela.includes('Captação de proprietários pela IA'));
  assert.ok(tela.includes('Entregar para a roleta'));
  assert.ok(tela.includes('Pausar IA e assumir'));
  const tels = cap.extrairTelefones('19 99999-0001 / (19) 98888-0002 e 1933330003');
  assert.equal(tels.length, 3, tels.join(','));
  assert.ok(!Object.keys(require.cache).some((k) => k.includes('baileys')));

  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, url, body, ck, headers) => {
    const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck || '', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j, t, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  assert.equal((await req('GET', '/api/imoveis/1/captacao-ia')).s, 401);
  assert.equal((await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: '19999990001', texto: 'oi' })).s, 401);

  const st = await req('POST', '/api/setup', { nome: 'Adm', email: 'adm@cap.test', senha: 'Teste1234', exemplo: true });
  assert.equal(st.s, 200, JSON.stringify(st.j));
  const adm = st.ck;
  const c1 = st.j.exemplo.corretores[0];
  const ck1 = (await req('POST', '/api/login', { email: c1.email, senha: c1.senha })).ck;
  await req('POST', '/api/roleta/entrar', {}, ck1);

  const im = await req('POST', '/api/imoveis', {
    tipo: 'Apartamento', bairro: 'Cambuí', condominio_nome: 'Edifício Solar',
    logradouro: 'Rua Sigilosa', numero: '999', valor: '800.000', status: 'captacao',
    proprietario: { nome: 'Dona Clara', telefone: '19 99999-0101 / (19) 98888-0102' },
  }, adm);
  assert.equal(im.s, 200, JSON.stringify(im.j));
  const id = im.j.id;
  const painel = await req('GET', `/api/imoveis/${id}/captacao-ia`, null, adm);
  assert.equal(painel.s, 200);
  assert.equal(painel.j.telefones.length, 2);
  assert.ok(painel.j.mensagem_inicial.includes('Apartamento'));
  assert.ok(painel.j.mensagem_inicial.includes('Edifício Solar') || painel.j.mensagem_inicial.includes('Cambuí'));
  assert.ok(!painel.j.mensagem_inicial.includes('Sigilosa'), painel.j.mensagem_inicial);
  assert.ok(!painel.j.mensagem_inicial.includes('999'));
  assert.ok(painel.j.conexao && painel.j.conexao.orientacao);
  assert.equal(painel.j.conexao.pode_enviar, false);
  assert.ok(painel.j.ia && painel.j.ia.orientacao);

  const visto = await req('GET', `/api/imoveis/${id}/captacao-ia`, null, ck1);
  assert.equal(visto.s, 200);
  assert.ok(String(visto.j.telefones[0].exibicao).includes('99999'));
  assert.equal((await req('POST', `/api/imoveis/${id}/captacao-ia/disparar`, { telefones: ['19999990101'] }, ck1)).s, 403);

  const disparo = await req('POST', `/api/imoveis/${id}/captacao-ia/disparar`, { telefones: ['19 99999-0101', '(19) 98888-0102', '19 99999-0101'] }, adm);
  assert.equal(disparo.s, 200, JSON.stringify(disparo.j));
  assert.equal(disparo.j.criados, 2);
  assert.equal(disparo.j.enviados, 2);
  assert.equal(disparo.j.conexao.pode_enviar, false);
  let f = (await req('GET', `/api/imoveis/${id}/captacao-ia`, null, adm)).j;
  assert.ok(f.numeros.every((n) => n.status === 'enviado'));
  assert.ok(f.numeros.every((n) => n.mensagens.some((m) => m.direcao === 'saida' && m.modo === 'simulado')));
  assert.ok(!f.numeros.some((n) => n.mensagens.some((m) => m.modo === 'qr')));

  const deNovo = await req('POST', `/api/imoveis/${id}/captacao-ia/disparar`, { telefones: ['19999990101', '19988880102'] }, adm);
  assert.equal(deNovo.s, 200);
  assert.equal(deNovo.j.criados, 0);
  assert.equal(deNovo.j.ignorados.length, 2);

  const pub = await req('GET', '/imoveis');
  assert.equal(pub.s, 200);
  assert.ok(!pub.t.includes('99999-0101') && !pub.t.includes('999990101'));
  const fichaPub = await req('GET', `/imoveis/${(await req('GET', `/api/imoveis/${id}`, null, adm)).j.codigo}`);
  assert.ok(!String(fichaPub.t).includes('999990101'));

  setConfig('captacao_ia_ultimo_envio', '0');
  process.env.CAPTACAO_IA_INTERVALO_S = '120';
  const im2 = await req('POST', '/api/imoveis', {
    tipo: 'Casa', bairro: 'Nova Campinas', valor: '500.000',
    proprietario: { nome: 'Seu Paulo', telefone: '19 97777-0201, 19 96666-0202' },
  }, adm);
  const id2 = im2.j.id;
  const d2 = await req('POST', `/api/imoveis/${id2}/captacao-ia/disparar`, { telefones: ['19977770201', '19966660202'] }, adm);
  assert.equal(d2.s, 200, JSON.stringify(d2.j));
  assert.equal(d2.j.enviados, 1);
  let p2 = (await req('GET', `/api/imoveis/${id2}/captacao-ia`, null, adm)).j;
  const enviado = p2.numeros.find((n) => n.status === 'enviado');
  const pendente = p2.numeros.find((n) => n.status === 'pendente');
  assert.ok(enviado && pendente);
  const wh = await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: enviado.telefone_norm, texto: 'Sim, sou o dono', wa_id: 'w1' }, '', { 'x-captacao-token': 'tok-teste-captacao' });
  assert.equal(wh.s, 200, JSON.stringify(wh.j));
  assert.equal(wh.j.vinculado, true);
  assert.equal(wh.j.tipo, 'captacao');
  assert.ok(!wh.t.includes('97777'));
  p2 = (await req('GET', `/api/imoveis/${id2}/captacao-ia`, null, adm)).j;
  assert.equal(p2.numeros.find((n) => n.id === enviado.id).status, 'confirmado_dono');
  assert.equal(p2.numeros.find((n) => n.id === pendente.id).status, 'interrompido');
  const wh2 = await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: '19977770201', texto: 'Autorizo o anúncio e a venda', wa_id: 'w2' }, '', { 'x-captacao-token': 'tok-teste-captacao' });
  assert.equal(wh2.s, 200);
  p2 = (await req('GET', `/api/imoveis/${id2}/captacao-ia`, null, adm)).j;
  const dono = p2.numeros.find((n) => n.id === enviado.id);
  assert.equal(dono.status, 'autorizado');
  assert.ok(dono.autorizado_em);
  assert.ok(/autorizo/i.test(dono.autorizado_trecho));
  assert.ok(p2.autorizacao && p2.autorizacao.telefone);

  process.env.CAPTACAO_IA_INTERVALO_S = '0';
  setConfig('captacao_ia_ultimo_envio', '0');
  const im3 = await req('POST', '/api/imoveis', {
    tipo: 'Terreno', bairro: 'Sousas', valor: '300.000',
    proprietario: { nome: 'Ana', telefone: '19 95555-0303' },
  }, adm);
  await req('POST', `/api/imoveis/${im3.j.id}/captacao-ia/disparar`, { telefones: ['19955550303'] }, adm);
  await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: '19955550303', texto: 'Não sou o dono, número errado', wa_id: 'w3' }, '', { 'x-captacao-token': 'tok-teste-captacao' });
  p3 = (await req('GET', `/api/imoveis/${im3.j.id}/captacao-ia`, null, adm)).j;
  assert.equal(p3.numeros[0].status, 'numero_errado');
  assert.ok(p3.numeros[0].mensagens.some((m) => /encerro o contato/.test(m.texto)));
  const saidas = p3.numeros[0].mensagens.filter((m) => m.direcao === 'saida').length;
  await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: '19955550303', texto: 'oi de novo', wa_id: 'w4' }, '', { 'x-captacao-token': 'tok-teste-captacao' });
  p3 = (await req('GET', `/api/imoveis/${im3.j.id}/captacao-ia`, null, adm)).j;
  assert.equal(p3.numeros[0].mensagens.filter((m) => m.direcao === 'saida').length, saidas);

  const im4 = await req('POST', '/api/imoveis', {
    tipo: 'Casa', bairro: 'Taquaral', valor: '700.000',
    proprietario: { nome: 'Bia', telefone: '19 94444-0404' },
  }, adm);
  await req('POST', `/api/imoveis/${im4.j.id}/captacao-ia/disparar`, { telefones: ['19944440404'] }, adm);
  let p4 = (await req('GET', `/api/imoveis/${im4.j.id}/captacao-ia`, null, adm)).j;
  const n4 = p4.numeros[0];
  assert.equal((await req('POST', `/api/imoveis/${im4.j.id}/captacao-ia/numeros/${n4.id}/assumir`, {}, adm)).s, 200);
  const antes = (await req('GET', `/api/imoveis/${im4.j.id}/captacao-ia`, null, adm)).j.numeros[0].mensagens.filter((m) => m.direcao === 'saida').length;
  await req('POST', '/webhook/captacao-ia-whatsapp', { telefone: '19944440404', texto: 'Pode anunciar', wa_id: 'w5' }, '', { 'x-captacao-token': 'tok-teste-captacao' });
  p4 = (await req('GET', `/api/imoveis/${im4.j.id}/captacao-ia`, null, adm)).j;
  assert.equal(p4.numeros[0].ia_ativa, 0);
  assert.equal(p4.numeros[0].mensagens.filter((m) => m.direcao === 'saida').length, antes);
  assert.ok(p4.numeros[0].mensagens.some((m) => m.direcao === 'entrada' && /anunciar/.test(m.texto)));

  const pre1 = await req('POST', '/api/whats/pre-atendimento', { telefone: '19933330011', nome: 'Cliente Novo', texto: 'Oi, quero comprar' }, adm);
  assert.equal(pre1.s, 200, JSON.stringify(pre1.j));
  assert.equal(pre1.j.modo, 'simulado');
  const pre2 = await req('POST', '/api/whats/pre-atendimento', { telefone: '19933330011', texto: 'Apartamento no Cambuí' }, adm);
  assert.equal(pre2.s, 200);
  const lead = (await req('GET', `/api/leads/${pre1.j.lead_id}`, null, adm)).j;
  assert.equal(lead.pre_atendimento, 'pronto');
  assert.equal(lead.corretor_id, null);
  const fila = (await req('GET', '/api/whats?fila=pre', null, adm)).j;
  assert.equal(fila.canal, 'qr');
  assert.ok(fila.conexao && fila.conexao.orientacao);
  assert.ok(fila.conversas.some((c) => c.id === pre1.j.lead_id));
  assert.equal((await req('POST', `/api/whats/${pre1.j.lead_id}/entregar-roleta`, {}, ck1)).s, 403);
  const ent = await req('POST', `/api/whats/${pre1.j.lead_id}/entregar-roleta`, {}, adm);
  assert.equal(ent.s, 200, JSON.stringify(ent.j));
  assert.ok(ent.j.corretor_id);
  assert.ok(ent.j.link_celular.includes('33330011'));
  assert.ok(/celular/.test(ent.j.aviso));
  const lead2 = (await req('GET', `/api/leads/${pre1.j.lead_id}`, null, adm)).j;
  assert.equal(lead2.pre_atendimento, 'entregue');
  assert.equal(lead2.corretor_id, ent.j.corretor_id);
  const caps = (await req('GET', '/api/whats?fila=captacao', null, adm)).j;
  assert.ok(caps.conversas.some((c) => c.tipo === 'captacao' && c.imovel_id === id2 && c.status === 'autorizado'));
  const legado = (await req('GET', '/api/whats', null, adm)).j;
  assert.equal(legado.modo, 'simulado');
  assert.equal(legado.teste, true);
  assert.ok(legado.variaveis.includes('WHATSAPP_ACCESS_TOKEN'));
  assert.ok(!Object.keys(require.cache).some((k) => k.includes(`${path.sep}baileys`) || k.includes('/baileys/')));
  console.log('ok · captação IA, pré-atendimento e roleta sem enviar WhatsApp');
  srv.close();
  console.log('\nTODOS OS TESTES PASSARAM');
  process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
