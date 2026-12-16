// Imóveis: cadastro inteligente, proprietário, arquivos, Drive, link interno e autorização de venda.
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const A = require('../auth');
const cfg = require('../config');
const { one, all, run, audit } = require('../db');
const { temColuna, falha, num, int, txt, imovelPermitido, cpfValido, fmtCpf, brl } = require('../util');
const endereco = require('../services/endereco');
const drive = require('../services/drive');
const match = require('../services/match');
const carteira = require('../services/carteira');
const modelos = require('../contratos/modelos');
const aprovacao = require('../services/aprovacao');

const r = express.Router();
r.use(A.exigeLogin);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 30, fields: 30, fieldNameSize: 100, fieldSize: 100000, parts: 70 } });

const PREFIXO = { 'Apartamento': 'AP', 'Cobertura': 'CB', 'Casa': 'CA', 'Casa em condomínio': 'CC', 'Sobrado': 'SO', 'Sala comercial': 'SL', 'Loja': 'LJ', 'Ponto comercial': 'PT', 'Prédio': 'PR', 'Hotel': 'HO', 'Galpão': 'GA', 'Terreno': 'TE', 'Chácara': 'CH', 'Flat': 'FL', 'Studio': 'ST', 'Kitnet': 'KT', 'Loft': 'LF', 'Salão': 'SA', 'Barracão': 'BA', 'Área': 'AR', 'Terreno em condomínio': 'TC', 'Sítio': 'SI' };
const TIPOS = Object.keys(PREFIXO);
const STATUS = ['captacao', 'aguardando_autorizacao', 'publicado', 'off_market', 'vendido', 'alugado', 'suspenso'];
const FINALIDADES = ['venda', 'locacao', 'venda_locacao'];
const MOTIVOS_INATIVO_LISTA = [['vendido_nos', 'Vendido por nós'], ['vendido_outra', 'Vendido por outra imobiliária'], ['proprietario_desistiu', 'Proprietário desistiu'], ['outro', 'Outro']];

function proximoCodigo(tipo) {
  const p = PREFIXO[tipo] || 'IM';
  const r0 = one("SELECT max(CAST(substr(codigo,3) AS INTEGER)) n FROM imoveis WHERE codigo LIKE ?", p + '%');
  return p + String((r0.n || 0) + 1).padStart(4, '0');
}

const SELECT = `SELECT i.*, c.nome condominio_nome, c.ano_construcao, c.lazer, c.administradora, u.nome corretor_nome
  FROM imoveis i LEFT JOIN condominios c ON c.id=i.condominio_id LEFT JOIN usuarios u ON u.id=i.corretor_id`;

r.get('/tipos', (req, res) => res.json({
  motivos_inativacao: MOTIVOS_INATIVO_LISTA, tipos: TIPOS, status: STATUS, finalidades: FINALIDADES, etapas: carteira.ETAPAS, origens: carteira.ORIGENS,
  colunas: {
    torre_bloco: temColuna('imoveis', 'torre_bloco'),
    aceita_fgts: temColuna('imoveis', 'aceita_fgts'),
    aceita_financiamento: temColuna('imoveis', 'aceita_financiamento'),
    aceita_permuta: temColuna('imoveis', 'aceita_permuta'),
    permuta_obs: temColuna('imoveis', 'permuta_obs'),
    vagas_detalhes: temColuna('imoveis', 'vagas_detalhes'),
  },
}));

r.get('/endereco', async (req, res) => res.json(await endereco.pesquisar(req.query)));

r.get('/', (req, res) => {
  const u = req.usuario; const p = []; let w = 'WHERE 1=1';
  // Nome e telefone do dono ficam visíveis para todo corretor autenticado. A edição continua restrita.
  if (req.query.status) { w += ' AND i.status=?'; p.push(req.query.status); }
  if (temColuna('imoveis', 'aprovacao') && req.query.aprovacao === 'pendente') w += " AND i.aprovacao IN ('pendente','ajuste')";
  else if (temColuna('imoveis', 'aprovacao') && req.query.aprovacao) { w += ' AND i.aprovacao=?'; p.push(String(req.query.aprovacao).slice(0, 20)); }
  if (req.query.neg === 'locacao') w += " AND i.finalidade IN ('locacao','venda_locacao')";
  else if (req.query.neg === 'venda') w += " AND i.finalidade IN ('venda','venda_locacao')";
  if (req.query.q) {
    // código, condomínio, rua, bairro, nome ou telefone do dono (o da ficha e quem a consulta trouxe para o endereço)
    const t = String(req.query.q).trim().slice(0, 80), q = `%${t}%`, qs = `%${require('../condominios/geo').semAcento(t)}%`;
    const d = t.replace(/\D/g, ''), tel = /^[\d\s().+-]+$/.test(t) && d.length >= 5 ? `%${d.replace(/^55(?=\d{10,11}$)/, '').slice(-9)}%` : null;
    const telSQL = (col) => `replace(replace(replace(replace(replace(coalesce(${col},''),'(',''),')',''),' ',''),'-',''),'+','')`;
    w += ` AND (i.codigo LIKE ? OR c.nome LIKE ? OR i.bairro LIKE ? OR i.logradouro LIKE ? OR i.unidade LIKE ?
      OR i.proprietario_id IN (SELECT pr.id FROM proprietarios pr WHERE pr.nome LIKE ? OR pr.nome LIKE ?${tel ? ` OR ${telSQL('pr.telefone')} LIKE ?` : ''})
      OR i.id IN (SELECT a.imovel_id FROM fisguei_anuncios a JOIN fisguei_pessoas x ON x.anuncio_id=a.id WHERE a.imovel_id IS NOT NULL AND (x.nome LIKE ? OR x.nome LIKE ?))
      ${tel ? `OR i.id IN (SELECT a.imovel_id FROM fisguei_anuncios a JOIN fisguei_pessoas x ON x.anuncio_id=a.id JOIN fisguei_contatos ct ON ct.pessoa_id=x.id WHERE a.imovel_id IS NOT NULL AND ${telSQL('ct.valor')} LIKE ?)` : ''})`;
    p.push(q, q, q, q, q, q, qs, ...(tel ? [tel] : []), q, qs, ...(tel ? [tel] : []));
  }
  const fotos = `${require('../services/fotos-internas').capaSQL('i')} capa,
    (SELECT count(*) FROM arquivos f WHERE f.imovel_id=i.id AND f.categoria='Fotos' AND f.mime LIKE 'image/%') n_fotos`;
  res.json(carteira.enriquece(all(`${SELECT.replace('SELECT i.*,', 'SELECT i.*, ' + fotos + ',')} ${w} ORDER BY i.atualizado_em DESC LIMIT 3000`, ...p).map(semDono)).map(({ descricao, ...i }) => ({ ...reservado(u, i), pode_editar: podeVerReservado(u, i) })));
});
const semDono = ({ drive_subpastas, ...i }) => i;

// O que o Fisgar trouxe sobre o dono deste imóvel (pessoas, telefones e a conversa do robô)
r.get('/:id/fisgar', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  const an = all('SELECT id, status, anunciante_nome, anunciante_tipo, portal FROM fisguei_anuncios WHERE imovel_id=? ORDER BY id', req.params.id);
  const ids = an.map((a) => a.id);
  const pessoas = ids.length ? all(`SELECT p.id, p.anuncio_id, p.nome, p.relacao, p.unidade, p.idade, p.consultado, p.status FROM fisguei_pessoas p WHERE p.anuncio_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.consultado DESC, p.id`, ...ids) : [];
  const pids = pessoas.map((p) => p.id);
  const contatos = pids.length ? all(`SELECT pessoa_id, tipo, valor, envio FROM fisguei_contatos WHERE pessoa_id IN (${pids.map(() => '?').join(',')}) ORDER BY id`, ...pids) : [];
  const pedidos = ids.length ? all(`SELECT anuncio_id, status, creditos, erro, coalesce(concluido_em, criado_em) AS em FROM fisguei_pedidos WHERE anuncio_id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 5`, ...ids) : [];
  const ref = (id) => 'FG-' + String(id).padStart(5, '0');
  res.json({
    anuncios: an.map((a) => ({ ...a, ref: ref(a.id) })), pedidos,
    pessoas: pessoas.map((p) => ({ ...p, contatos: contatos.filter((c) => c.pessoa_id === p.id).map(({ pessoa_id, ...c }) => c) })),
  });
});

// "Localizar proprietário" direto da carteira: o imóvel já está em operação, então não precisa voltar às vitrines da base.
// Usa o anúncio da base ligado ao imóvel; se não houver, cria um registro só com o endereço (sem valor nem fotos: não aparece
// nas vitrines) e põe a busca na fila do Fisgar. Quando o Fisgar responde, o dono vai para a ficha (proprietário digitado
// pela equipe nunca é trocado).
function localizarDono(im, usuario) {
  if (!im.logradouro || !im.numero) return { erro: 'sem_endereco' };
  const P = require('../fisguei/pedidos');
  let an = one('SELECT id FROM fisguei_anuncios WHERE imovel_id=? ORDER BY id LIMIT 1', im.id);
  if (!an) {
    const F = require('../fisguei/base');
    const slug = String(cfg.CLIENTE_NOME || 'cliente').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const id = F.salvaAnuncio({ fisgar_id: `im:${slug}:${im.id}`, portal: 'Carteira', tipo: im.tipo, negocio: im.finalidade === 'locacao' ? 'Locação' : 'Venda',
      logradouro: im.logradouro, numero: im.numero, complemento: im.unidade || null, bairro: im.bairro, cidade: im.cidade || cfg.CIDADE_PADRAO, uf: im.uf || 'SP', cep: im.cep || null,
      lat: im.lat, lon: im.lon, quartos: im.quartos, suites: im.suites, vagas: im.vagas, area_util: im.area_util, area_total: im.area_total, anunciante_tipo: 'desconhecido' });
    run(`UPDATE fisguei_anuncios SET imovel_id=?, atualizado_em=datetime('now','localtime') WHERE id=?`, im.id, id);
    an = { id };
  }
  const out = P.pedeEndereco(an.id, usuario.id);
  if (out.erro) return { erro: 'sem_endereco' };
  return { ...out, anuncio_id: an.id };
}
const extrasFisgar = () => { const P = require('../fisguei/pedidos'); return { por_busca: 1 + P.limites().max_consultas, creditos: require('../fisguei/inteligencia').creditos(), extensao: P.resumo().extensao }; };
const SEM_END = 'Falta a rua e o número deste imóvel. A consulta de proprietários acha o dono pelo endereço: complete o endereço na ficha e tente de novo.';
r.post('/localizar-dono', async (req, res) => {
  const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map((x) => parseInt(x, 10)).filter(Number.isFinite).slice(0, 200);
  if (!ids.length) falha(400, 'Escolha ao menos um imóvel.');
  const out = { criados: 0, ja: 0, sem_endereco: 0 };
  for (const id of ids) {
    try { imovelPermitido(req.usuario, id); } catch { continue; }
    const im = one('SELECT * FROM imoveis WHERE id=?', id); if (!im) continue;
    const r0 = localizarDono(im, req.usuario);
    if (r0.erro) out.sem_endereco++; else if (r0.ja) out.ja++; else out.criados++;
  }
  audit(req.usuario.id, 'fisguei.buscar', `${out.criados} busca(s) de proprietário pela carteira`);
  const servidor = await require('../fisguei/servidor').processaFila();
  res.json({ ...out, servidor, ...extrasFisgar() });
});
r.post('/:id/localizar-dono', async (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  const im = one('SELECT * FROM imoveis WHERE id=?', req.params.id);
  const out = localizarDono(im, req.usuario);
  if (out.erro) falha(400, SEM_END);
  audit(req.usuario.id, 'fisguei.buscar', `${im.codigo}: localizar proprietário pela carteira`);
  const servidor = await require('../fisguei/servidor').processaFila();
  res.json({ ...out, criados: out.ja ? 0 : 1, servidor, ...extrasFisgar() });
});

function imovelExiste(id) {
  const im = one('SELECT * FROM imoveis WHERE id=?', id);
  if (!im) falha(404, 'Imóvel não encontrado.');
  return im;
}
function donoVisivel(u, im, dono) {
  if (!dono) return null;
  if (podeVerReservado(u, im)) return dono;
  return { id: dono.id, nome: dono.nome, telefone: dono.telefone, nao_contatar: dono.nao_contatar };
}
r.get('/:id', (req, res) => {
  imovelExiste(req.params.id);
  const im = one(`${SELECT} WHERE i.id=?`, req.params.id);
  const dono = im.proprietario_id ? one('SELECT * FROM proprietarios WHERE id=?', im.proprietario_id) : null;
  const proprias = all("SELECT id,nome FROM arquivos WHERE imovel_id=? AND categoria='Fotos' AND mime LIKE 'image/%' ORDER BY id", im.id);
  // sem foto própria: as fotos internas (do anúncio de origem) aparecem com o selo "interna"; nunca saem do sistema
  const internas = all("SELECT id,nome FROM arquivos WHERE imovel_id=? AND categoria='Fotos internas' ORDER BY id", im.id).map((f) => ({ ...f, interna: true }));
  const fotos = [...proprias, ...internas];
  const [extra] = carteira.enriquece([{ ...im, n_fotos: proprias.length }]);
  const pode = podeVerReservado(req.usuario, im);
  res.json({ ...reservado(req.usuario, semDono(im)), pode_editar: pode, dono_completo: pode, captador_nome: im.captador_id ? (one('SELECT nome FROM usuarios WHERE id=?', im.captador_id) || {}).nome || null : null, etapa: extra.etapa, origem: extra.origem, ficha: extra.ficha, fisguei_ids: extra.fisguei_ids, busca_dono: extra.busca_dono, proprietario: donoVisivel(req.usuario, im, dono), fotos, drive_link: im.drive_pasta_id && A.veTudo(req.usuario) ? `https://drive.google.com/drive/folders/${im.drive_pasta_id}` : null });
});

function salvarCondominio(b) {
  const G = require('../condominios/geo');
  const { FONTE_CASA, fonteDaCasa } = require('../condominios/fonte');
  // Reconhecido pela base de condomínios (pesquisa de endereço): usa direto e só completa o que faltar.
  const escolhido = int(b.condominio_id);
  if (escolhido && one('SELECT id FROM condominios WHERE id=?', escolhido)) {
    run('UPDATE condominios SET ano_construcao=coalesce(ano_construcao,?), lazer=coalesce(lazer,?), administradora=coalesce(administradora,?), lat=coalesce(lat,?), lon=coalesce(lon,?) WHERE id=?',
      txt(b.ano_construcao, 10), txt(b.lazer, 300), txt(b.administradora, 120), num(b.lat), num(b.lon), escolhido);
    return escolhido;
  }
  const nome = txt(b.condominio_nome, 120);
  if (!nome) return null;
  const cep = endereco.soDigitos(b.cep) || null, numero = txt(b.numero, 20);
  const existe = cep && numero ? one('SELECT id, fontes FROM condominios WHERE cep=? AND numero=?', cep, numero) : one('SELECT id, fontes FROM condominios WHERE lower(nome)=lower(?)', nome);
  if (existe) {
    const daBase = existe.fontes && !fonteDaCasa(existe.fontes); // nome oficial (CNPJ/mapa) não é trocado pelo cadastro
    run(`UPDATE condominios SET ${daBase ? '' : 'nome=?, nome_busca=?, '}ano_construcao=coalesce(?,ano_construcao), lazer=coalesce(?,lazer), administradora=coalesce(?,administradora), lat=coalesce(lat,?), lon=coalesce(lon,?) WHERE id=?`,
      ...(daBase ? [] : [nome, G.chave(nome)]), txt(b.ano_construcao, 10), txt(b.lazer, 300), txt(b.administradora, 120), num(b.lat), num(b.lon), existe.id);
    return existe.id;
  }
  let sl = G.slug(nome); if (one('SELECT 1 FROM condominios WHERE slug=?', sl)) sl = `${sl}-${Date.now().toString(36)}`;
  const id = Number(run(`INSERT INTO condominios(nome,cep,logradouro,numero,bairro,cidade,uf,ano_construcao,lazer,administradora,lat,lon,nome_busca,slug,fontes,tipo,geo_fonte)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  nome, cep, txt(b.logradouro, 150), numero, txt(b.bairro, 80), txt(b.cidade, 80), txt(b.uf, 2), txt(b.ano_construcao, 10), txt(b.lazer, 300), txt(b.administradora, 120), num(b.lat), num(b.lon),
  G.chave(nome), sl, FONTE_CASA, /casa|sobrado|ch[áa]cara|terreno/i.test(b.tipo || '') ? 'horizontal' : 'vertical', num(b.lat) ? 'cadastro' : null).lastInsertRowid);
  require('../condominios/base').limpaCache();
  return id;
}

function salvarProprietario(p, atualId) {
  if (!p || !txt(p.nome)) return atualId || null;
  if (p.cpf && !cpfValido(p.cpf)) falha(400, 'CPF do proprietário inválido.');
  const vals = [txt(p.nome, 120), p.cpf ? fmtCpf(p.cpf) : null, txt(p.telefone, 180), txt(p.email, 120), txt(p.origem_dado, 120) || 'Informado pelo proprietário', p.nao_contatar ? 1 : 0];
  if (atualId) { run('UPDATE proprietarios SET nome=?,cpf=?,telefone=?,email=?,origem_dado=?,nao_contatar=? WHERE id=?', ...vals, atualId); return atualId; }
  return Number(run('INSERT INTO proprietarios(nome,cpf,telefone,email,origem_dado,nao_contatar) VALUES(?,?,?,?,?,?)', ...vals).lastInsertRowid);
}

function simNao(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'sim' || s === 's') return 'sim';
  if (s === 'nao' || s === 'não' || s === 'n') return 'nao';
  return null;
}
function normalizaVagas(v) {
  let o = v;
  if (v == null || v === '') return null;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const itens = (Array.isArray(o.itens) ? o.itens : []).slice(0, 3).map((it) => {
    if (!it || typeof it !== 'object') return null;
    const numero = txt(it.numero, 40);
    const cobertura = it.cobertura === 'coberta' || it.cobertura === 'descoberta' ? it.cobertura : null;
    const tipo = it.tipo === 'livre' || it.tipo === 'gaveta' ? it.tipo : null;
    const rotativa = it.rotativa === true || it.rotativa === 1 || it.rotativa === '1' || it.rotativa === 'sim';
    if (!numero && !cobertura && !tipo && !rotativa) return null;
    const item = {};
    if (numero) item.numero = numero;
    if (cobertura) item.cobertura = cobertura;
    if (tipo) item.tipo = tipo;
    if (rotativa) item.rotativa = true;
    return item;
  }).filter(Boolean);
  const obs = txt(o.obs, 300);
  if (!itens.length && !obs) return null;
  return JSON.stringify(obs ? { itens, obs } : { itens });
}
function campos(b, u) {
  if (b.tipo && !TIPOS.includes(b.tipo)) falha(400, 'Tipo de imóvel inválido.');
  if (b.status && !STATUS.includes(b.status)) falha(400, 'Status inválido.');
  if (b.finalidade === 'locacao' && !num(b.valor_locacao) && b.status === 'publicado') falha(400, 'Informe o valor do aluguel.');
  const corretor = A.veTudo(u) ? (int(b.corretor_id) || u.id) : u.id;
  const c = {
    tipo: b.tipo, status: b.status || 'captacao', cep: endereco.soDigitos(b.cep) || null, logradouro: txt(b.logradouro, 150), numero: txt(b.numero, 20), unidade: txt(b.unidade, 40),
    bairro: txt(b.bairro, 80), cidade: txt(b.cidade, 80) || cfg.CIDADE_PADRAO, uf: txt(b.uf, 2) || cfg.UF_PADRAO, lat: num(b.lat), lon: num(b.lon),
    quartos: int(b.quartos), suites: int(b.suites), vagas: int(b.vagas), area_util: num(b.area_util), area_total: num(b.area_total),
    finalidade: FINALIDADES.includes(b.finalidade) ? b.finalidade : 'venda', valor_locacao: num(b.valor_locacao),
    valor: num(b.valor), valor_condominio: num(b.valor_condominio), iptu: num(b.iptu), descricao: txt(b.descricao, 5000),
    exclusivo: b.exclusivo ? 1 : 0, exclusivo_ate: txt(b.exclusivo_ate, 10), corretor_id: corretor,
  };
  if (temColuna('imoveis', 'torre_bloco')) c.torre_bloco = txt(b.torre_bloco, 40);
  if (temColuna('imoveis', 'aceita_fgts')) c.aceita_fgts = simNao(b.aceita_fgts);
  if (temColuna('imoveis', 'aceita_financiamento')) c.aceita_financiamento = simNao(b.aceita_financiamento);
  if (temColuna('imoveis', 'aceita_permuta')) c.aceita_permuta = simNao(b.aceita_permuta);
  if (temColuna('imoveis', 'permuta_obs')) c.permuta_obs = txt(b.permuta_obs, 300);
  if (temColuna('imoveis', 'vagas_detalhes') && b.vagas_detalhes !== undefined) c.vagas_detalhes = normalizaVagas(b.vagas_detalhes);
  return c;
}

// Campos próprios de cada tipo de imóvel (andar, torre, pavimentos, frente, topografia…) ficam em detalhes (JSON).
// Só as chaves conhecidas são gravadas; o que não veio no envio continua como estava.
const DETALHES = { andar: 10, torre: 40, elevador: 3, banheiros: 3, salas: 3, pavimentos: 3, area_terreno: 12, area_construida: 12, frente: 12, fundos: 12, topografia: 20, zoneamento: 40, pe_direito: 12, docas: 3, energia: 30, posicao: 20, mobiliado: 3 };
function detalhesDe(b, atual) {
  if (!temColuna('imoveis', 'detalhes') || b.detalhes === undefined) return {};
  let antes = {}; try { antes = JSON.parse((atual && atual.detalhes) || '{}') || {}; } catch {}
  const veio = typeof b.detalhes === 'string' ? (() => { try { return JSON.parse(b.detalhes); } catch { return {}; } })() : (b.detalhes || {});
  const d = { ...antes };
  for (const [k, max] of Object.entries(DETALHES)) if (veio[k] !== undefined) { const v = String(veio[k] ?? '').trim().slice(0, max); if (v) d[k] = v; else delete d[k]; }
  return { detalhes: Object.keys(d).length ? JSON.stringify(d) : null };
}

// Local das chaves: todo corretor autenticado vê. Só o adm/gestor e o corretor do imóvel editam.
// O captador só pode ser escolhido por adm/gestor. Campo ausente no envio = mantém o que já estava.
const podeVerReservado = (u, im) => A.veTudo(u) || (im && (im.captador_id === u.id || im.corretor_id === u.id));
function chavesCaptador(b, u, atual) {
  const out = {};
  if (!temColuna('imoveis', 'chaves_local')) return out;
  if (b.chaves_local !== undefined && podeVerReservado(u, atual || { corretor_id: u.id })) out.chaves_local = txt(b.chaves_local, 300);
  const podeLimpar = A.veTudo(u) || !atual || atual.captador_id === u.id || atual.corretor_id === u.id;
  if (b.sem_captador && podeLimpar) out.captador_id = null;
  else if (b.captador_id !== undefined && A.veTudo(u)) {
    const id = int(b.captador_id) || null;
    if (id && !one('SELECT id FROM usuarios WHERE id=?', id)) falha(400, 'Corretor da captação inválido.');
    out.captador_id = id;
  } else if (!atual && !A.veTudo(u)) out.captador_id = u.id; // corretor que cadastra é o captador, salvo se marcar sem captador
  return out;
}
// Não esconde chaves_local: a leitura é da equipe inteira. O portal público não seleciona essa coluna.
const reservado = (u, im) => im;

// Completa a foto de quem já está na carteira sem nenhuma: fotos do anúncio de origem ou a fachada real da rua.
r.post('/completar-fotos', A.exigePerfil('adm', 'gestor'), (req, res) => res.json(require('../services/fotos-internas').completaCarteira()));

r.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.tipo) falha(400, 'Escolha o tipo do imóvel.');
  const c = campos(b, req.usuario);
  c.condominio_id = salvarCondominio(b);
  c.proprietario_id = salvarProprietario(b.proprietario);
  Object.assign(c, chavesCaptador(b, req.usuario, null), detalhesDe(b, null));
  c.codigo = proximoCodigo(c.tipo);
  const aprovacaoAviso = aprovacao.aplica(c, req.usuario, null);
  const cols = Object.keys(c);
  const id = Number(run(`INSERT INTO imoveis(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...cols.map((k) => c[k])).lastInsertRowid);
  audit(req.usuario.id, 'imovel_criado', c.codigo);
  // Nenhum imóvel entra na carteira sem foto. A foto da fachada depende da coordenada:
  // quando o corretor não usou a busca de endereço, ela é procurada aqui, antes das fotos.
  if (!c.lat && (c.logradouro || c.cep)) {
    try {
      const e = await endereco.pesquisar({ cep: c.cep, logradouro: c.logradouro, numero: c.numero, cidade: c.cidade, uf: c.uf });
      if (e && e.campos && e.campos.lat) run('UPDATE imoveis SET lat=?, lon=? WHERE id=?', e.campos.lat, e.campos.lon, id);
    } catch { /* endereços online fora do ar: o imóvel é salvo do mesmo jeito */ }
  }
  try { require('../services/fotos-internas').garante(id); } catch { /* a foto é um extra: nunca impede o cadastro */ }
  let aviso = null;
  if (drive.conectado()) { try { await drive.garantePastaImovel(id); } catch (e) { aviso = 'Imóvel salvo, mas a pasta no Drive não foi criada: ' + e.message; } }
  res.json({ id, codigo: c.codigo, aviso, aprovacao: c.aprovacao || null, aprovacao_aviso: aprovacaoAviso, compradores: match.leadsParaImovel(id, 5) });
});

r.put('/:id', (req, res) => {
  const atual = imovelPermitido(req.usuario, req.params.id);
  const b = req.body || {};
  const c = campos({ tipo: atual.tipo, finalidade: atual.finalidade, ...b }, req.usuario);
  if (b.valor_locacao === undefined) c.valor_locacao = atual.valor_locacao;
  if (!A.veTudo(req.usuario)) { c.corretor_id = atual.corretor_id; c.tipo = atual.tipo; }
  c.condominio_id = salvarCondominio(b) ?? atual.condominio_id;
  c.proprietario_id = salvarProprietario(b.proprietario, atual.proprietario_id);
  Object.assign(c, chavesCaptador(b, req.usuario, atual), detalhesDe(b, atual));
  const aprovacaoAviso = aprovacao.aplica(c, req.usuario, atual);
  const cols = Object.keys(c);
  run(`UPDATE imoveis SET ${cols.map((k) => k + '=?').join(',')}, atualizado_em=datetime('now','localtime') WHERE id=?`, ...cols.map((k) => c[k]), atual.id);
  audit(req.usuario.id, 'imovel_alterado', atual.codigo);
  res.json({ ok: true, aprovacao: c.aprovacao || null, aprovacao_aviso: aprovacaoAviso });
});

r.patch('/:id/status', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  if (!STATUS.includes(req.body.status)) falha(400, 'Status inválido.');
  if (!A.veTudo(req.usuario) && req.body.status === 'publicado' && aprovacao.ligada()) {
    const status = im.status === 'publicado' ? 'captacao' : im.status;
    run(`UPDATE imoveis SET status=?, aprovacao='pendente', aprovacao_obs=NULL, aprovacao_em=NULL, aprovacao_por=NULL, atualizado_em=datetime('now','localtime') WHERE id=?`, status, im.id);
    audit(req.usuario.id, 'imovel_aprovacao', `${im.codigo} → pendente`);
    return res.json({ ok: true, aprovacao: 'pendente', status, aprovacao_aviso: aprovacao.AVISO });
  }
  const ativo = ['captacao', 'aguardando_autorizacao', 'publicado', 'off_market'].includes(req.body.status);
  const aprova = A.veTudo(req.usuario) && req.body.status === 'publicado' && aprovacao.ligada();
  run(`UPDATE imoveis SET status=?, ${aprova ? "aprovacao='aprovado', aprovacao_obs=NULL, aprovacao_em=datetime('now','localtime'), aprovacao_por=" + Number(req.usuario.id) + ", " : ''}${ativo && temColuna('imoveis', 'inativo_motivo') ? 'inativo_motivo=NULL, inativo_em=NULL, ' : ''}atualizado_em=datetime('now','localtime') WHERE id=?`, req.body.status, im.id);
  audit(req.usuario.id, 'imovel_status', `${im.codigo} → ${req.body.status}`);
  res.json({ ok: true, status: req.body.status, aprovacao: aprova ? 'aprovado' : undefined });
});

r.post('/:id/aprovacao', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const r0 = aprovacao.decidir(im, req.usuario, req.body || {});
  audit(req.usuario.id, 'imovel_aprovacao', `${im.codigo} → ${r0.aprovacao}${req.body && req.body.obs ? ': ' + String(req.body.obs).slice(0, 120) : ''}`);
  res.json({ ok: true, ...r0 });
});

// Inativar: tira o imóvel do portal (só "publicado" aparece lá) e guarda quando e por quê.
const MOTIVOS_INATIVO = Object.fromEntries(MOTIVOS_INATIVO_LISTA);
r.post('/:id/inativar', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const b = req.body || {};
  if (!MOTIVOS_INATIVO[b.motivo]) falha(400, 'Escolha o motivo da inativação.');
  const obs = txt(b.obs, 300);
  if (b.motivo === 'outro' && !obs) falha(400, 'Descreva o motivo.');
  const texto = MOTIVOS_INATIVO[b.motivo] + (obs ? ': ' + obs : '');
  if (!temColuna('imoveis', 'inativo_motivo')) falha(400, 'Inativação ainda não está liberada neste banco.');
  const st = b.motivo === 'vendido_nos' ? (im.finalidade === 'locacao' ? 'alugado' : 'vendido') : 'suspenso';
  run("UPDATE imoveis SET status=?, inativo_motivo=?, inativo_em=datetime('now','localtime'), atualizado_em=datetime('now','localtime') WHERE id=?", st, texto, im.id);
  audit(req.usuario.id, 'imovel_inativado', `${im.codigo} → ${st} (${MOTIVOS_INATIVO[b.motivo]})`);
  res.json({ ok: true, status: st });
});
r.post('/:id/reativar', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  if (!temColuna('imoveis', 'inativo_motivo')) falha(400, 'Inativação ainda não está liberada neste banco.');
  run("UPDATE imoveis SET status='captacao', inativo_motivo=NULL, inativo_em=NULL, atualizado_em=datetime('now','localtime') WHERE id=?", im.id);
  audit(req.usuario.id, 'imovel_reativado', im.codigo);
  res.json({ ok: true, status: 'captacao' });
});

// Completa só o endereço (rua, número, unidade, CEP) sem mexer no resto da ficha. Não consulta nada pago.
r.patch('/:id/endereco', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const b = req.body || {};
  const logradouro = txt(b.logradouro, 150), numero = txt(b.numero, 20);
  if (!logradouro || !numero) falha(400, 'Informe a rua e o número.');
  const cols = ['logradouro=?', 'numero=?', 'unidade=coalesce(?,unidade)', 'cep=coalesce(?,cep)'];
  const vals = [logradouro, numero, txt(b.unidade, 40), endereco.soDigitos(b.cep) || null];
  if (temColuna('imoveis', 'torre_bloco') && b.torre_bloco !== undefined) { cols.push('torre_bloco=coalesce(?,torre_bloco)'); vals.push(txt(b.torre_bloco, 40)); }
  run(`UPDATE imoveis SET ${cols.join(', ')}, atualizado_em=datetime('now','localtime') WHERE id=?`, ...vals, im.id);
  audit(req.usuario.id, 'imovel_alterado', `${im.codigo}: endereço completado`);
  res.json({ ok: true });
});

r.get('/:id/compradores', (req, res) => { imovelPermitido(req.usuario, req.params.id); res.json(match.leadsParaImovel(Number(req.params.id))); });

// ---- arquivos ----
r.get('/:id/arquivos', async (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const locais = all('SELECT id,categoria,nome,mime,tamanho,drive_id,drive_link,criado_em FROM arquivos WHERE imovel_id=? ORDER BY categoria, id', im.id);
  let soNoDrive = [], avisoDrive = null;
  if (drive.conectado() && im.drive_subpastas) {
    try {
      const sub = JSON.parse(im.drive_subpastas); const conhecidos = new Set(locais.map((a) => a.drive_id).filter(Boolean));
      for (const [cat, pid] of Object.entries(sub)) {
        for (const f of await drive.listarPasta(pid)) if (!conhecidos.has(f.id)) soNoDrive.push({ categoria: cat, nome: f.name, mime: f.mimeType, tamanho: Number(f.size) || null, drive_id: f.id, drive_link: f.webViewLink, so_drive: true });
      }
    } catch (e) { avisoDrive = e.message; }
  }
  res.json({ subpastas: drive.SUBPASTAS, arquivos: [...locais, ...soNoDrive], drive: drive.status(), aviso: avisoDrive });
});

r.post('/:id/arquivos', upload.array('arquivos', 30), async (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const categoria = req.body.categoria;
  if (!drive.SUBPASTAS.includes(categoria)) falha(400, 'Escolha a pasta de destino.');
  if (!req.files || !req.files.length) falha(400, 'Nenhum arquivo enviado.');
  const avisos = [];
  for (const f of req.files) {
    const nome = Buffer.from(f.originalname, 'latin1').toString('utf8');
    const r0 = await drive.salvarArquivo({ imovelId: im.id, categoria, nome, mime: f.mimetype, buffer: f.buffer, usuarioId: req.usuario.id });
    if (r0.aviso) avisos.push(r0.aviso);
  }
  audit(req.usuario.id, 'arquivos_enviados', `${im.codigo} · ${categoria} · ${req.files.length}`);
  res.json({ ok: true, enviados: req.files.length, aviso: avisos[0] || (drive.conectado() ? null : 'Arquivos guardados no PC. Conecte o Google Drive para enviá-los à pasta do imóvel.') });
});

r.post('/:id/drive/pasta', A.exigePerfil('adm', 'gestor'), async (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  if (!drive.conectado()) falha(400, 'Conecte o Google Drive em Configurações primeiro.');
  const p = await drive.garantePastaImovel(Number(req.params.id));
  res.json({ ok: true, link: `https://drive.google.com/drive/folders/${p.pasta}` });
});

// ---- link interno (off-market) ----
r.get('/:id/links', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(all(`SELECT k.*, l.nome lead, (SELECT count(*) FROM links_acessos a WHERE a.link_id=k.id) acessos,
      (SELECT max(em) FROM links_acessos a WHERE a.link_id=k.id) ultimo_acesso FROM links_internos k LEFT JOIN leads l ON l.id=k.lead_id WHERE k.imovel_id=? ORDER BY k.id DESC`, req.params.id)
    .map((k) => ({ ...k, url: `${cfg.PUBLIC_URL || cfg.BASE_URL}/v/${k.token}` })));
});
r.post('/:id/links', (req, res) => {
  const im = imovelPermitido(req.usuario, req.params.id);
  const dias = Math.min(Math.max(int(req.body.dias) || 7, 1), 60);
  const token = A.tokenAleatorio(12);
  run(`INSERT INTO links_internos(token,imovel_id,lead_id,mostrar_endereco,expira_em,criado_por) VALUES(?,?,?,?,datetime('now','localtime','+${dias} day'),?)`,
    token, im.id, int(req.body.lead_id), req.body.mostrar_endereco ? 1 : 0, req.usuario.id);
  if (int(req.body.lead_id)) run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', int(req.body.lead_id), 'link', `Link interno do ${im.codigo} gerado (${dias} dias).`, req.usuario.id);
  res.json({ url: `${cfg.PUBLIC_URL || cfg.BASE_URL}/v/${token}`, expira_dias: dias });
});
r.delete('/:id/links/:lid', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  run("UPDATE links_internos SET expira_em=datetime('now','localtime','-1 minute') WHERE id=? AND imovel_id=?", req.params.lid, req.params.id);
  res.json({ ok: true });
});

// ---- autorização de venda ----
function textoAutorizacao(im, dono, o) {
  const end = [im.logradouro, im.numero].filter(Boolean).join(', ') + (im.unidade ? `, ${im.unidade}` : '');
  const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  return [
    `AUTORIZAÇÃO DE VENDA ${o.exclusivo ? 'COM EXCLUSIVIDADE' : 'SEM EXCLUSIVIDADE'}`,
    '',
    `PROPRIETÁRIO(A): ${dono.nome}, CPF ${dono.cpf}${dono.telefone ? ', telefone ' + dono.telefone : ''}${dono.email ? ', e-mail ' + dono.email : ''}.`,
    `IMOBILIÁRIA: ${cfg.EMPRESA}.`,
    '',
    `IMÓVEL: ${im.tipo}${im.condominio_nome ? ' no condomínio ' + im.condominio_nome : ''}, situado em ${end}, bairro ${im.bairro || '—'}, ${im.cidade}-${im.uf}, CEP ${im.cep || '—'}${im.area_util ? ', área útil de ' + im.area_util + ' m²' : ''}${im.area_total ? ' e área total de ' + im.area_total + ' m²' : ''}${o.matricula ? ', matrícula nº ' + o.matricula : ''}. Código interno ${im.codigo}.`,
    '',
    `1. O(A) PROPRIETÁRIO(A) autoriza a IMOBILIÁRIA a promover a venda do imóvel acima pelo valor de ${brl(im.valor)}, podendo apresentar propostas em valor diferente para sua análise.`,
    `2. PRAZO: esta autorização vale por ${o.prazo_dias} dias a contar da assinatura${o.exclusivo ? ', período em que a venda será intermediada exclusivamente pela IMOBILIÁRIA, inclusive se realizada diretamente pelo(a) PROPRIETÁRIO(A) a comprador apresentado por qualquer meio' : ''}.`,
    `3. COMISSÃO: pela intermediação, o(a) PROPRIETÁRIO(A) pagará à IMOBILIÁRIA ${String(o.comissao_pct).replace('.', ',')}% sobre o valor efetivo da venda, devidos na assinatura do compromisso de compra e venda ou no recebimento do sinal, o que ocorrer primeiro. A comissão também é devida se a venda for concluída, mesmo após o prazo, com comprador apresentado pela IMOBILIÁRIA durante a vigência desta autorização.`,
    '4. DIVULGAÇÃO: fica autorizada a divulgação do imóvel no site da IMOBILIÁRIA, em portais imobiliários, redes sociais e anúncios pagos, com fotos, vídeos e descrição, sem divulgar o número da unidade.',
    '5. VISITAS: o(a) PROPRIETÁRIO(A) se compromete a facilitar as visitas agendadas pela IMOBILIÁRIA.',
    '6. DECLARAÇÕES: o(a) PROPRIETÁRIO(A) declara ser legítimo(a) titular do imóvel ou representante com poderes para esta autorização, e que as informações prestadas são verdadeiras.',
    '7. DADOS PESSOAIS: os dados pessoais informados serão tratados pela IMOBILIÁRIA somente para a execução desta intermediação e para o cumprimento de obrigações legais, nos termos da Lei 13.709/2018 (LGPD).',
    o.observacoes ? `8. OBSERVAÇÕES: ${o.observacoes}` : null,
    '',
    `${im.cidade}, ${hoje}.`,
  ].filter((l) => l !== null).join('\n');
}

r.get('/:id/autorizacoes', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  res.json(all("SELECT id,token,coalesce(tipo,'autorizacao') AS tipo,status,prazo_dias,comissao_pct,exclusivo,assinante_nome,assinado_em,pdf_arquivo_id,criado_em FROM assinaturas WHERE imovel_id=? ORDER BY id DESC", req.params.id)
    .map((a) => ({ ...a, url: a.status === 'pendente' ? `${cfg.PUBLIC_URL || cfg.BASE_URL}/assinar/${a.token}` : null, token: undefined })));
});

r.post('/:id/autorizacao', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  const im = one(`${SELECT} WHERE i.id=?`, req.params.id);
  const dono = im.proprietario_id && one('SELECT * FROM proprietarios WHERE id=?', im.proprietario_id);
  if (!dono || !dono.cpf) falha(400, 'Cadastre o proprietário com nome e CPF antes de gerar a autorização.');
  if (!im.valor) falha(400, 'Informe o valor de venda do imóvel.');
  const o = { prazo_dias: Math.min(Math.max(int(req.body.prazo_dias) || 180, 30), 720), comissao_pct: num(req.body.comissao_pct) || 6, exclusivo: req.body.exclusivo ? 1 : 0, matricula: txt(req.body.matricula, 40), observacoes: txt(req.body.observacoes, 800) };
  const conteudo = textoAutorizacao(im, dono, o);
  const token = A.tokenAleatorio(24);
  run("UPDATE assinaturas SET status='cancelado' WHERE imovel_id=? AND status='pendente'", im.id);
  run('INSERT INTO assinaturas(token,imovel_id,conteudo,conteudo_hash,prazo_dias,comissao_pct,exclusivo,criado_por) VALUES(?,?,?,?,?,?,?,?)',
    token, im.id, conteudo, A.sha256(conteudo), o.prazo_dias, o.comissao_pct, o.exclusivo, req.usuario.id);
  if (im.status === 'captacao') run("UPDATE imoveis SET status='aguardando_autorizacao' WHERE id=?", im.id);
  audit(req.usuario.id, 'autorizacao_gerada', im.codigo);
  res.json({ url: `${cfg.PUBLIC_URL || cfg.BASE_URL}/assinar/${token}`, conteudo, telefone: dono.telefone });
});

r.post('/:id/autorizacoes/:aid/cancelar', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  run("UPDATE assinaturas SET status='cancelado' WHERE id=? AND imovel_id=? AND status='pendente'", req.params.aid, req.params.id);
  res.json({ ok: true });
});

// ---- contratos para o cliente: locacao, compra e venda, intermediacao ----
const TIPOS_CONTRATO = ['locacao', 'venda', 'intermediacao'];
const GARANTIAS = ['fiador', 'caucao', 'seguro', 'nenhuma'];

/** A outra parte do contrato vem do formulario: nao e o proprietario, e nao fica no cadastro dele. */
function outraParte(b, prefixo) {
  return {
    nome: txt(b[prefixo + '_nome'], 120),
    cpf: txt(b[prefixo + '_cpf'], 20),
    rg: txt(b[prefixo + '_rg'], 20),
    endereco: txt(b[prefixo + '_endereco'], 200),
    telefone: txt(b[prefixo + '_telefone'], 30),
    email: txt(b[prefixo + '_email'], 120),
  };
}

r.post('/:id/contrato', (req, res) => {
  imovelPermitido(req.usuario, req.params.id);
  const b = req.body || {};
  if (!TIPOS_CONTRATO.includes(b.tipo)) falha(400, 'Escolha o tipo de contrato.');
  const tipo = b.tipo;
  const im = one(`${SELECT} WHERE i.id=?`, req.params.id);
  if (!im) falha(404, 'Imovel nao encontrado.');
  const dono = im.proprietario_id ? one('SELECT * FROM proprietarios WHERE id=?', im.proprietario_id) : null;
  const cliente = outraParte(b, 'cliente');
  if (!cliente.nome || cliente.nome.split(/\s+/).length < 2) falha(400, 'Informe o nome completo de quem vai assinar.');

  const o = {
    matricula: txt(b.matricula, 40), observacoes: txt(b.observacoes, 800),
    prazo_meses: int(b.prazo_meses), prazo_dias: int(b.prazo_dias), dia_vencimento: int(b.dia_vencimento),
    aluguel: num(b.aluguel), indice: txt(b.indice, 20), inicio: txt(b.inicio, 10),
    condominio: b.condominio ? 1 : 0, iptu: b.iptu ? 1 : 0,
    garantia: GARANTIAS.includes(b.garantia) ? b.garantia : 'nenhuma',
    caucao_alugueis: int(b.caucao_alugueis), seguradora: txt(b.seguradora, 80),
    fiador_nome: txt(b.fiador_nome, 120), fiador_cpf: txt(b.fiador_cpf, 20), fiador_endereco: txt(b.fiador_endereco, 200),
    multa_pct: num(b.multa_pct), multa_rescisao_alugueis: int(b.multa_rescisao_alugueis),
    valor: num(b.valor), sinal: num(b.sinal), forma_pagamento: txt(b.forma_pagamento, 20), parcelas: int(b.parcelas),
    prazo_escritura_dias: int(b.prazo_escritura_dias), posse: txt(b.posse, 20),
    comissao_pct: num(b.comissao_pct), comissao_alugueis: num(b.comissao_alugueis),
    negocio: b.negocio === 'locacao' ? 'locacao' : 'venda', exclusivo: b.exclusivo ? 1 : 0,
  };
  if (tipo === 'locacao') {
    if (!dono || !dono.nome) falha(400, 'Cadastre o proprietario do imovel antes de gerar o contrato de locacao.');
    if (!(o.aluguel || im.valor_locacao)) falha(400, 'Informe o valor do aluguel.');
    if (o.garantia === 'fiador' && !o.fiador_nome) falha(400, 'Informe o nome do fiador.');
  }
  if (tipo === 'venda') {
    if (!dono || !dono.nome) falha(400, 'Cadastre o proprietario do imovel antes de gerar o compromisso de compra e venda.');
    if (!(o.valor || im.valor)) falha(400, 'Informe o valor da venda.');
  }

  const conteudo = tipo === 'locacao' ? modelos.textoLocacao(im, dono, cliente, o)
    : tipo === 'venda' ? modelos.textoVenda(im, dono, cliente, o)
      : modelos.textoIntermediacao(im, cliente, o);
  const token = A.tokenAleatorio(24);
  run("UPDATE assinaturas SET status='cancelado' WHERE imovel_id=? AND status='pendente' AND coalesce(tipo,'autorizacao')=?", im.id, tipo);
  run('INSERT INTO assinaturas(token,imovel_id,tipo,conteudo,conteudo_hash,prazo_dias,comissao_pct,exclusivo,criado_por) VALUES(?,?,?,?,?,?,?,?,?)',
    token, im.id, tipo, conteudo, A.sha256(conteudo), o.prazo_dias || (o.prazo_meses ? o.prazo_meses * 30 : 180), o.comissao_pct || 0, o.exclusivo, req.usuario.id);
  audit(req.usuario.id, 'contrato_gerado', `${modelos.TITULOS[tipo]} - ${im.codigo} - ${cliente.nome}`);
  res.json({ url: `${cfg.PUBLIC_URL || cfg.BASE_URL}/assinar/${token}`, conteudo, titulo: modelos.TITULOS[tipo], telefone: cliente.telefone });
});

module.exports = r;
module.exports.ajudantes = { proximoCodigo, salvarCondominio, TIPOS };
