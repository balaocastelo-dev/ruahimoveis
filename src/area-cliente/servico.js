// Área do cliente da HOUSE. Sessão e senha separadas dos corretores.
// Toda leitura filtra pelo cliente da sessão. Sem a tabela, a função fica desligada
// e o portal continua abrindo (o SQL ainda não foi aplicado).
const { one, all, run, audit } = require('../db');
const A = require('../auth');
const { falha, txt, num, int, temColuna } = require('../util');
const storage = require('./storage');

const COOKIE = 'hh_cliente';
const SESSAO_HORAS = 12;
const PAPEIS = ['proprietario', 'locatario', 'comprador'];
const TIPOS_CONTRATO = ['locacao', 'compra'];
const STATUS_CONTRATO = ['rascunho', 'ativo', 'encerrado'];
const TIPOS_COBRANCA = ['boleto', 'extrato'];
const STATUS_COBRANCA = ['aberto', 'pago', 'cancelado'];
const STATUS_CHAMADO = ['aberto', 'em_andamento', 'resolvido'];
const CATEGORIAS = ['identidade', 'comprovante_residencia', 'comprovante_renda', 'matricula', 'iptu', 'contrato', 'outro'];
const CATEGORIAS_ADM = [...CATEGORIAS, 'boleto', 'extrato'];
const MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const PREFIXO = { 'Apartamento': 'AP', 'Cobertura': 'CB', 'Casa': 'CA', 'Casa em condomínio': 'CC', 'Sobrado': 'SO', 'Sala comercial': 'SL', 'Loja': 'LJ', 'Ponto comercial': 'PT', 'Prédio': 'PR', 'Hotel': 'HO', 'Galpão': 'GA', 'Terreno': 'TE', 'Chácara': 'CH', 'Flat': 'FL', 'Studio': 'ST', 'Kitnet': 'KT', 'Loft': 'LF', 'Salão': 'SA', 'Barracão': 'BA', 'Área': 'AR', 'Terreno em condomínio': 'TC', 'Sítio': 'SI' };
const TIPOS_IMOVEL = Object.keys(PREFIXO);
const FINALIDADES = ['venda', 'locacao', 'venda_locacao'];
const ORIENTACAO = 'Falta aplicar sql/house-area-cliente.sql no schema house. O portal e o painel continuam funcionando.';
const MSG_PREPARO = 'A área do cliente está em preparação. Se a imobiliária já lhe enviou um link, tente de novo em alguns minutos.';

let _ok;
function tabelaAusente(e) {
  const msg = String((e && e.message) || '');
  return (e && e.code === '42P01') || /does not exist|no such table/i.test(msg);
}
function disponivel() {
  if (_ok === true) return true;
  try {
    one('SELECT id FROM clientes LIMIT 0');
    _ok = true;
    return true;
  } catch (e) {
    if (tabelaAusente(e)) return false;
    throw e;
  }
}
function limpaDisponivel() { _ok = undefined; }
function exigeArea() {
  if (!disponivel()) falha(503, MSG_PREPARO);
}

function seguro() { return (process.env.VERCEL || /^(1|sim|true)$/i.test(String(process.env.COOKIE_SEGURO || '').trim())) ? '; Secure' : ''; }
function setCookie(res, token) {
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSAO_HORAS * 3600}${seguro()}`);
}
function limparCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${seguro()}`);
}

function porEmail(email) {
  return one('SELECT * FROM clientes WHERE lower(email)=lower(?)', String(email || '').trim());
}
function clienteDaSessao(req) {
  if (!disponivel()) return null;
  const token = A.lerCookie(req, COOKIE);
  if (!token) return null;
  return one(`SELECT c.id, c.nome, c.email, c.telefone, c.papel FROM cliente_sessoes s
    JOIN clientes c ON c.id=s.cliente_id
    WHERE s.token_hash=? AND s.expira_em>? AND c.ativo=1`, A.sha256(token), Date.now()) || null;
}
function criarSessao(clienteId) {
  const token = A.tokenAleatorio(32);
  run('DELETE FROM cliente_sessoes WHERE expira_em < ?', Date.now());
  run('INSERT INTO cliente_sessoes(token_hash,cliente_id,expira_em) VALUES(?,?,?)', A.sha256(token), clienteId, Date.now() + SESSAO_HORAS * 3600e3);
  return token;
}
function encerrarSessao(req) {
  const token = A.lerCookie(req, COOKIE);
  if (token) run('DELETE FROM cliente_sessoes WHERE token_hash=?', A.sha256(token));
}

function gravarConvite(id) {
  const token = A.tokenAleatorio(32);
  run(`UPDATE clientes SET convite_hash=?, convite_expira=datetime('now','localtime','+7 day'), atualizado_em=datetime('now','localtime') WHERE id=?`, A.sha256(token), id);
  return token;
}
function linkConvite(base, token) {
  const b = String(base || '').replace(/\/+$/, '');
  return `${b}/area-do-cliente?token=${encodeURIComponent(token)}`;
}
function papelOk(p) { return PAPEIS.includes(p); }
function emailOk(email) { return /^\S+@\S+\.\S+$/.test(email); }

function publico(c) {
  if (!c) return null;
  return { id: c.id, nome: c.nome, email: c.email, telefone: c.telefone || null, papel: c.papel };
}

function entrar(email, senha, ip) {
  exigeArea();
  const chave = `cliente|${ip}|${String(email || '').trim().toLowerCase()}`;
  if (!A.podeTentar(chave)) falha(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
  const c = porEmail(email);
  if (!c || !c.ativo || !c.senha_hash || !A.confereSenha(String(senha || ''), c.senha_hash)) {
    A.registraFalha(chave);
    falha(401, 'E-mail ou senha incorretos. Se você ainda não definiu a senha, use o link da imobiliária.');
  }
  A.limpaFalhas(chave);
  return { token: criarSessao(c.id), cliente: publico(c) };
}

function definirSenha(token, senha) {
  exigeArea();
  if (!A.senhaValida(senha)) falha(400, 'A senha precisa ter 8 caracteres ou mais, com letras e números.');
  const c = one(`SELECT id FROM clientes WHERE convite_hash=? AND ativo=1 AND convite_expira>=datetime('now','localtime')`, A.sha256(String(token || '')));
  if (!c) falha(400, 'Este link expirou ou já foi usado. Peça um novo link à imobiliária.');
  run(`UPDATE clientes SET senha_hash=?, convite_hash=NULL, convite_expira=NULL, pedido_senha_em=NULL, atualizado_em=datetime('now','localtime') WHERE id=?`, A.hashSenha(senha), c.id);
  run('DELETE FROM cliente_sessoes WHERE cliente_id=?', c.id);
  const cheio = one('SELECT id, nome, email, telefone, papel FROM clientes WHERE id=?', c.id);
  return { token: criarSessao(c.id), cliente: publico(cheio) };
}

function pedirNovaSenha(email) {
  if (!disponivel()) return;
  const c = porEmail(email);
  if (c && c.ativo) run(`UPDATE clientes SET pedido_senha_em=datetime('now','localtime'), atualizado_em=datetime('now','localtime') WHERE id=?`, c.id);
}

const ROTULO = { publicado: 'Publicado', alugado: 'Alugado', vendido: 'Vendido', suspenso: 'Inativo' };
function rotuloStatus(im) {
  return ROTULO[im.status] || 'Em captação';
}
function colsImovel() {
  const fin = temColuna('imoveis', 'finalidade') ? ', i.finalidade, i.valor_locacao' : '';
  const ap = temColuna('imoveis', 'aprovacao') ? ', i.aprovacao' : '';
  return `i.id, i.codigo, i.tipo, i.status, i.bairro, i.cidade, i.uf, i.quartos, i.suites, i.vagas, i.area_util, i.valor, i.logradouro, i.numero, i.unidade${fin}${ap}`;
}
function imovelCliente(row) {
  if (!row) return null;
  return {
    id: row.id, codigo: row.codigo, tipo: row.tipo, status: row.status, status_rotulo: rotuloStatus(row),
    aguardando_aprovacao: row.aprovacao === 'pendente' || row.aprovacao === 'ajuste',
    finalidade: row.finalidade || 'venda', bairro: row.bairro || null, cidade: row.cidade || null,
    quartos: row.quartos ?? null, suites: row.suites ?? null, vagas: row.vagas ?? null,
    area_util: row.area_util ?? null, valor: row.valor ?? null, valor_locacao: row.valor_locacao ?? null,
    logradouro: row.logradouro || null, numero: row.numero || null, unidade: row.unidade || null,
  };
}

function imoveisDo(clienteId) {
  return all(`SELECT ${colsImovel()} FROM cliente_imoveis ci JOIN imoveis i ON i.id=ci.imovel_id WHERE ci.cliente_id=? ORDER BY ci.id DESC`, clienteId).map(imovelCliente);
}
function contratosDo(clienteId) {
  return all(`SELECT ct.id, ct.tipo, ct.status, ct.inicio, ct.fim, ct.valor, ct.descricao, ct.imovel_id,
      i.codigo, i.tipo imovel_tipo, i.bairro, i.cidade, i.logradouro, i.numero, i.unidade
    FROM cliente_contratos ct LEFT JOIN imoveis i ON i.id=ct.imovel_id
    WHERE ct.cliente_id=? ORDER BY ct.id DESC`, clienteId).map((c) => ({
    id: c.id, tipo: c.tipo, status: c.status, inicio: c.inicio, fim: c.fim, valor: c.valor, descricao: c.descricao,
    imovel: c.imovel_id ? {
      id: c.imovel_id, codigo: c.codigo, tipo: c.imovel_tipo, bairro: c.bairro, cidade: c.cidade,
      logradouro: c.logradouro, numero: c.numero, unidade: c.unidade,
    } : null,
  }));
}
function documentosDo(clienteId) {
  return all(`SELECT id, categoria, nome, mime, tamanho, imovel_id, contrato_id, enviado_por, criado_em
    FROM cliente_documentos WHERE cliente_id=? ORDER BY id DESC`, clienteId);
}
function cobrancasDo(clienteId) {
  return all(`SELECT id, contrato_id, tipo, competencia, vencimento, valor, status, linha_digitavel, link, observacao, documento_id, criado_em
    FROM cliente_cobrancas WHERE cliente_id=? ORDER BY id DESC`, clienteId);
}
function chamadosDo(clienteId) {
  return all(`SELECT id, contrato_id, imovel_id, assunto, texto, status, resposta, criado_em, atualizado_em
    FROM cliente_chamados WHERE cliente_id=? ORDER BY id DESC`, clienteId);
}

function painel(cliente) {
  exigeArea();
  return {
    disponivel: true,
    cliente: publico(cliente),
    storage: storage.configurado(),
    tipos: TIPOS_IMOVEL,
    finalidades: FINALIDADES,
    categorias: CATEGORIAS,
    imoveis: imoveisDo(cliente.id),
    contratos: contratosDo(cliente.id),
    documentos: documentosDo(cliente.id),
    cobrancas: cobrancasDo(cliente.id),
    chamados: chamadosDo(cliente.id),
  };
}

function imovelDoCliente(clienteId, imovelId) {
  const row = one(`SELECT ${colsImovel()} FROM cliente_imoveis ci JOIN imoveis i ON i.id=ci.imovel_id WHERE ci.cliente_id=? AND i.id=?`, clienteId, imovelId);
  return row ? imovelCliente(row) : null;
}
function contratoDoCliente(clienteId, contratoId) {
  if (!contratoId) return null;
  return one('SELECT id FROM cliente_contratos WHERE id=? AND cliente_id=?', contratoId, clienteId);
}

function proximoCodigo(tipo) {
  const p = PREFIXO[tipo] || 'IM';
  const r0 = one('SELECT max(CAST(substr(codigo,3) AS INTEGER)) n FROM imoveis WHERE codigo LIKE ?', `${p}%`);
  return p + String((r0.n || 0) + 1).padStart(4, '0');
}
function cadastrarImovel(cliente, b) {
  exigeArea();
  if (cliente.papel !== 'proprietario') falha(403, 'Só o proprietário cadastra imóvel por aqui.');
  if (!TIPOS_IMOVEL.includes(b.tipo)) falha(400, 'Escolha o tipo do imóvel.');
  const bairro = txt(b.bairro, 80);
  if (!bairro) falha(400, 'Informe o bairro.');
  const logradouro = txt(b.logradouro, 150);
  const descricao = txt(b.descricao, 2000);
  if (descricao && logradouro && logradouro.length >= 4 && descricao.toLowerCase().includes(logradouro.toLowerCase())) {
    falha(400, 'Não escreva o endereço na descrição. Ele fica só na ficha interna.');
  }
  if (descricao && /(?:\(\d{2}\)|\b\d{2})\s*9?\d{4}-?\d{4}\b/.test(descricao)) falha(400, 'Não inclua telefone na descrição.');
  const finalidade = FINALIDADES.includes(b.finalidade) ? b.finalidade : 'venda';
  const c = {
    codigo: proximoCodigo(b.tipo),
    tipo: b.tipo,
    status: 'captacao',
    bairro,
    cidade: txt(b.cidade, 80) || require('../config').CIDADE_PADRAO,
    uf: txt(b.uf, 2) || require('../config').UF_PADRAO,
    logradouro,
    numero: txt(b.numero, 20),
    unidade: txt(b.unidade, 40),
    quartos: int(b.quartos),
    suites: int(b.suites),
    vagas: int(b.vagas),
    area_util: num(b.area_util),
    valor: num(b.valor),
    descricao,
  };
  if (temColuna('imoveis', 'finalidade')) {
    c.finalidade = finalidade;
    c.valor_locacao = num(b.valor_locacao);
  }
  if (temColuna('imoveis', 'aprovacao')) {
    c.aprovacao = 'pendente';
    c.aprovacao_obs = 'Cadastrado pelo proprietário na área do cliente. Aguardando aprovação.';
    c.aprovacao_em = null;
    c.aprovacao_por = null;
  }
  const cols = Object.keys(c);
  const id = Number(run(`INSERT INTO imoveis(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...cols.map((k) => c[k])).lastInsertRowid);
  run(`INSERT INTO cliente_imoveis(cliente_id,imovel_id,origem,criado_em) VALUES(?,?,?,datetime('now','localtime'))`, cliente.id, id, 'cadastro');
  audit(null, 'cliente_imovel', `${c.codigo} cliente ${cliente.id}`);
  return imovelDoCliente(cliente.id, id);
}

function magicOk(mime, buf) {
  if (!buf || buf.length < 12) return false;
  if (mime === 'application/pdf') return buf.slice(0, 4).toString() === '%PDF';
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}
function nomeArquivo(nome, mime) {
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime] || 'bin';
  const base = String(nome || 'arquivo').split(/[/\\]/).pop().replace(/[^\w.\- ]+/g, '').replace(/\s+/g, ' ').slice(0, 60) || 'arquivo';
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${ext}`;
}

async function guardarArquivo(clienteId, arquivo, meta) {
  if (!storage.configurado()) falha(503, 'O envio de arquivos ainda não está configurado. Avise a imobiliária.');
  if (!arquivo || !arquivo.buffer) falha(400, 'Escolha um arquivo PDF ou imagem.');
  const mime = String(arquivo.mimetype || '');
  if (!MIMES.has(mime) || !magicOk(mime, arquivo.buffer)) falha(400, 'Envie um PDF, JPG, PNG ou WEBP.');
  const nome = nomeArquivo(arquivo.originalname, mime);
  const seguro = nome.replace(/[^\w.\-]+/g, '').replace(/\.{2,}/g, '.');
  const caminho = `c${clienteId}/${require('crypto').randomBytes(9).toString('hex')}-${seguro || 'arquivo'}`;
  await storage.enviar(caminho, arquivo.buffer, mime);
  try {
    const id = Number(run(`INSERT INTO cliente_documentos(cliente_id,imovel_id,contrato_id,categoria,nome,mime,tamanho,storage_path,enviado_por,usuario_id,criado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,datetime('now','localtime'))`,
      clienteId, meta.imovelId || null, meta.contratoId || null, meta.categoria, nome, mime, arquivo.size || arquivo.buffer.length, caminho, meta.enviadoPor, meta.usuarioId || null).lastInsertRowid);
    return id;
  } catch (e) {
    throw e;
  }
}

async function enviarDocumento(cliente, arquivo, b) {
  exigeArea();
  const categoria = CATEGORIAS.includes(b.categoria) ? b.categoria : '';
  if (!categoria) falha(400, 'Escolha o tipo do documento.');
  const imovelId = int(b.imovel_id);
  const contratoId = int(b.contrato_id);
  if (imovelId && !imovelDoCliente(cliente.id, imovelId)) falha(404, 'Imóvel não encontrado.');
  if (contratoId && !contratoDoCliente(cliente.id, contratoId)) falha(404, 'Contrato não encontrado.');
  const id = await guardarArquivo(cliente.id, arquivo, { categoria, imovelId, contratoId, enviadoPor: 'cliente' });
  return one('SELECT id, categoria, nome, mime, tamanho, imovel_id, contrato_id, enviado_por, criado_em FROM cliente_documentos WHERE id=? AND cliente_id=?', id, cliente.id);
}

function abrirChamado(cliente, b) {
  exigeArea();
  const temContrato = one('SELECT count(*) n FROM cliente_contratos WHERE cliente_id=?', cliente.id).n > 0;
  if (cliente.papel === 'proprietario' && !temContrato) falha(403, 'Chamados ficam na área de locação e compra.');
  const assunto = txt(b.assunto, 120);
  const texto = txt(b.texto, 4000);
  if (!assunto || !texto) falha(400, 'Escreva o assunto e a mensagem.');
  const contratoId = int(b.contrato_id);
  const imovelId = int(b.imovel_id);
  if (contratoId && !contratoDoCliente(cliente.id, contratoId)) falha(404, 'Contrato não encontrado.');
  if (imovelId && !imovelDoCliente(cliente.id, imovelId)) falha(404, 'Imóvel não encontrado.');
  const id = Number(run(`INSERT INTO cliente_chamados(cliente_id,contrato_id,imovel_id,assunto,texto,status,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,'aberto',datetime('now','localtime'),datetime('now','localtime'))`, cliente.id, contratoId, imovelId, assunto, texto).lastInsertRowid);
  return one('SELECT id, contrato_id, imovel_id, assunto, texto, status, resposta, criado_em, atualizado_em FROM cliente_chamados WHERE id=? AND cliente_id=?', id, cliente.id);
}

async function linkDocumento(clienteId, docId, origem) {
  exigeArea();
  const d = one('SELECT id, storage_path, nome FROM cliente_documentos WHERE id=? AND cliente_id=?', docId, clienteId);
  if (!d) falha(404, 'Documento não encontrado.');
  const ass = await storage.assinar(d.storage_path, origem);
  return { url: ass.url, expira_em: ass.expira_em, nome: d.nome };
}

function resumoAdm() {
  if (!disponivel()) return { disponivel: false, orientacao: ORIENTACAO, clientes: [], contratos_ativos: 0, a_receber: 0, chamados_abertos: 0 };
  const clientes = all(`SELECT c.id, c.nome, c.email, c.telefone, c.papel, c.ativo, c.pedido_senha_em, c.criado_em,
      (SELECT count(*) FROM cliente_imoveis ci WHERE ci.cliente_id=c.id) n_imoveis,
      (SELECT count(*) FROM cliente_contratos ct WHERE ct.cliente_id=c.id AND ct.status='ativo') n_contratos,
      (SELECT coalesce(sum(cb.valor),0) FROM cliente_cobrancas cb WHERE cb.cliente_id=c.id AND cb.status='aberto') a_receber,
      (SELECT count(*) FROM cliente_chamados ch WHERE ch.cliente_id=c.id AND ch.status<>'resolvido') n_chamados
    FROM clientes c ORDER BY c.nome`);
  const contratos = one("SELECT count(*) n FROM cliente_contratos WHERE status='ativo'");
  const receber = one("SELECT coalesce(sum(valor),0) v FROM cliente_cobrancas WHERE status='aberto'");
  const chamados = one("SELECT count(*) n FROM cliente_chamados WHERE status<>'resolvido'");
  return {
    disponivel: true,
    orientacao: null,
    clientes,
    contratos_ativos: contratos.n,
    a_receber: Number(receber.v) || 0,
    chamados_abertos: chamados.n,
  };
}

function fichaAdm(id) {
  exigeArea();
  const c = one('SELECT id, nome, email, telefone, papel, ativo, pedido_senha_em, convite_expira, criado_em FROM clientes WHERE id=?', id);
  if (!c) falha(404, 'Cliente não encontrado.');
  return {
    ...c,
    convite_pendente: !!c.convite_expira,
    imoveis: imoveisDo(c.id),
    contratos: contratosDo(c.id),
    documentos: documentosDo(c.id),
    cobrancas: cobrancasDo(c.id),
    chamados: chamadosDo(c.id),
    storage: storage.configurado(),
  };
}

function convidar(usuario, b, base) {
  exigeArea();
  const nome = txt(b.nome, 120);
  const email = String(b.email || '').trim().toLowerCase();
  if (!nome) falha(400, 'Informe o nome do cliente.');
  if (!emailOk(email)) falha(400, 'Informe um e-mail válido.');
  if (!papelOk(b.papel)) falha(400, 'Escolha o papel: proprietário, locatário ou comprador.');
  if (porEmail(email)) falha(409, 'Já existe um cliente com este e-mail.');
  const id = Number(run(`INSERT INTO clientes(nome,email,telefone,papel,ativo,criado_em,atualizado_em) VALUES(?,?,?,?,1,datetime('now','localtime'),datetime('now','localtime'))`,
    nome, email, txt(b.telefone, 30), b.papel).lastInsertRowid);
  const token = gravarConvite(id);
  audit(usuario.id, 'cliente_convidado', email);
  const exp = one('SELECT convite_expira FROM clientes WHERE id=?', id);
  return { id, link: linkConvite(base, token), expira_em: exp.convite_expira };
}

function novoLink(usuario, id, base) {
  exigeArea();
  const c = one('SELECT id, email, ativo FROM clientes WHERE id=?', id);
  if (!c) falha(404, 'Cliente não encontrado.');
  if (!c.ativo) falha(400, 'Reative o cliente antes de gerar o link.');
  const token = gravarConvite(id);
  audit(usuario.id, 'cliente_novo_link', c.email);
  const exp = one('SELECT convite_expira FROM clientes WHERE id=?', id);
  return { link: linkConvite(base, token), expira_em: exp.convite_expira };
}

function atualizarCliente(usuario, id, b) {
  exigeArea();
  const c = one('SELECT * FROM clientes WHERE id=?', id);
  if (!c) falha(404, 'Cliente não encontrado.');
  const nome = b.nome !== undefined ? txt(b.nome, 120) : c.nome;
  if (!nome) falha(400, 'Informe o nome do cliente.');
  const email = b.email !== undefined ? String(b.email).trim().toLowerCase() : c.email;
  if (!emailOk(email)) falha(400, 'Informe um e-mail válido.');
  const outro = porEmail(email);
  if (outro && outro.id !== c.id) falha(409, 'Já existe um cliente com este e-mail.');
  const papel = b.papel !== undefined ? b.papel : c.papel;
  if (!papelOk(papel)) falha(400, 'Papel inválido.');
  const ativo = b.ativo !== undefined ? (b.ativo ? 1 : 0) : c.ativo;
  const telefone = b.telefone !== undefined ? txt(b.telefone, 30) : c.telefone;
  run(`UPDATE clientes SET nome=?, email=?, telefone=?, papel=?, ativo=?, atualizado_em=datetime('now','localtime') WHERE id=?`, nome, email, telefone, papel, ativo, c.id);
  if (!ativo) run('DELETE FROM cliente_sessoes WHERE cliente_id=?', c.id);
  audit(usuario.id, 'cliente_alterado', email);
  return fichaAdm(c.id);
}

function buscarImovel(q) {
  exigeArea();
  const t = String(q || '').trim().slice(0, 40);
  if (!t) return [];
  return all(`SELECT id, codigo, tipo, status, bairro, cidade FROM imoveis
    WHERE codigo LIKE ? OR bairro LIKE ? ORDER BY atualizado_em DESC LIMIT 15`, `%${t}%`, `%${t}%`).map((i) => ({
    id: i.id, codigo: i.codigo, tipo: i.tipo, status: i.status, status_rotulo: rotuloStatus(i), bairro: i.bairro, cidade: i.cidade,
  }));
}

function vincularImovel(usuario, clienteId, imovelId) {
  exigeArea();
  imovelId = int(imovelId);
  if (!imovelId) falha(400, 'Escolha o imóvel.');
  if (!one('SELECT id FROM clientes WHERE id=?', clienteId)) falha(404, 'Cliente não encontrado.');
  if (!one('SELECT id FROM imoveis WHERE id=?', imovelId)) falha(404, 'Imóvel não encontrado.');
  if (one('SELECT id FROM cliente_imoveis WHERE cliente_id=? AND imovel_id=?', clienteId, imovelId)) falha(409, 'Este imóvel já está vinculado.');
  run(`INSERT INTO cliente_imoveis(cliente_id,imovel_id,origem,criado_em) VALUES(?,?, 'vinculo', datetime('now','localtime'))`, clienteId, imovelId);
  audit(usuario.id, 'cliente_imovel_vinculo', `${clienteId}:${imovelId}`);
  return imoveisDo(clienteId);
}
function desvincularImovel(usuario, clienteId, imovelId) {
  exigeArea();
  const r = run('DELETE FROM cliente_imoveis WHERE cliente_id=? AND imovel_id=?', clienteId, imovelId);
  if (!r.changes) falha(404, 'Vínculo não encontrado.');
  audit(usuario.id, 'cliente_imovel_solto', `${clienteId}:${imovelId}`);
  return imoveisDo(clienteId);
}

function criarContrato(usuario, clienteId, b) {
  exigeArea();
  if (!one('SELECT id FROM clientes WHERE id=?', clienteId)) falha(404, 'Cliente não encontrado.');
  if (!TIPOS_CONTRATO.includes(b.tipo)) falha(400, 'Escolha locação ou compra.');
  const status = STATUS_CONTRATO.includes(b.status) ? b.status : 'ativo';
  const imovelId = int(b.imovel_id);
  if (imovelId && !one('SELECT id FROM imoveis WHERE id=?', imovelId)) falha(404, 'Imóvel não encontrado.');
  const id = Number(run(`INSERT INTO cliente_contratos(cliente_id,imovel_id,tipo,status,inicio,fim,valor,descricao,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,?,datetime('now','localtime'),datetime('now','localtime'))`,
    clienteId, imovelId, b.tipo, status, txt(b.inicio, 10), txt(b.fim, 10), num(b.valor), txt(b.descricao, 4000)).lastInsertRowid);
  audit(usuario.id, 'cliente_contrato', `${clienteId}:${id}`);
  return contratosDo(clienteId).find((c) => c.id === id);
}
function atualizarContrato(usuario, id, b) {
  exigeArea();
  const c = one('SELECT * FROM cliente_contratos WHERE id=?', id);
  if (!c) falha(404, 'Contrato não encontrado.');
  const status = b.status !== undefined ? b.status : c.status;
  if (!STATUS_CONTRATO.includes(status)) falha(400, 'Situação inválida.');
  run(`UPDATE cliente_contratos SET status=?, inicio=?, fim=?, valor=?, descricao=?, atualizado_em=datetime('now','localtime') WHERE id=?`,
    status, b.inicio !== undefined ? txt(b.inicio, 10) : c.inicio, b.fim !== undefined ? txt(b.fim, 10) : c.fim,
    b.valor !== undefined ? num(b.valor) : c.valor, b.descricao !== undefined ? txt(b.descricao, 4000) : c.descricao, c.id);
  audit(usuario.id, 'cliente_contrato_alterado', String(c.id));
  return contratosDo(c.cliente_id).find((x) => x.id === c.id);
}

function linkHttp(v) {
  const s = txt(v, 500);
  if (!s) return null;
  let u;
  try { u = new URL(s); } catch { falha(400, 'O link precisa começar com https://'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') falha(400, 'O link precisa começar com https://');
  return u.toString().slice(0, 500);
}

async function criarCobranca(usuario, clienteId, b, arquivo) {
  exigeArea();
  if (!one('SELECT id FROM clientes WHERE id=?', clienteId)) falha(404, 'Cliente não encontrado.');
  if (!TIPOS_COBRANCA.includes(b.tipo)) falha(400, 'Escolha boleto ou extrato.');
  const contratoId = int(b.contrato_id);
  if (contratoId && !one('SELECT id FROM cliente_contratos WHERE id=? AND cliente_id=?', contratoId, clienteId)) falha(404, 'Contrato não encontrado.');
  const linha = txt(b.linha_digitavel, 80);
  const link = linkHttp(b.link);
  if (!linha && !link && !(arquivo && arquivo.buffer)) falha(400, 'Anexe o PDF, informe a linha digitável ou um link.');
  let documentoId = null;
  if (arquivo && arquivo.buffer) {
    documentoId = await guardarArquivo(clienteId, arquivo, {
      categoria: b.tipo, contratoId, imovelId: null, enviadoPor: 'adm', usuarioId: usuario.id,
    });
  }
  const status = STATUS_COBRANCA.includes(b.status) ? b.status : 'aberto';
  const id = Number(run(`INSERT INTO cliente_cobrancas(cliente_id,contrato_id,documento_id,tipo,competencia,vencimento,valor,status,linha_digitavel,link,observacao,criado_em,atualizado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,datetime('now','localtime'),datetime('now','localtime'))`,
    clienteId, contratoId, documentoId, b.tipo, txt(b.competencia, 7), txt(b.vencimento, 10), num(b.valor), status, linha, link, txt(b.observacao, 500)).lastInsertRowid);
  audit(usuario.id, 'cliente_cobranca', `${clienteId}:${id}`);
  return one('SELECT id, contrato_id, tipo, competencia, vencimento, valor, status, linha_digitavel, link, observacao, documento_id, criado_em FROM cliente_cobrancas WHERE id=? AND cliente_id=?', id, clienteId);
}

function atualizarCobranca(usuario, id, b) {
  exigeArea();
  const c = one('SELECT * FROM cliente_cobrancas WHERE id=?', id);
  if (!c) falha(404, 'Cobrança não encontrada.');
  const status = b.status !== undefined ? b.status : c.status;
  if (!STATUS_COBRANCA.includes(status)) falha(400, 'Situação inválida.');
  run(`UPDATE cliente_cobrancas SET status=?, observacao=?, atualizado_em=datetime('now','localtime') WHERE id=?`,
    status, b.observacao !== undefined ? txt(b.observacao, 500) : c.observacao, c.id);
  audit(usuario.id, 'cliente_cobranca_alterada', String(c.id));
  return one('SELECT id, contrato_id, tipo, competencia, vencimento, valor, status, linha_digitavel, link, observacao, documento_id, criado_em FROM cliente_cobrancas WHERE id=?', c.id);
}

async function linkDocumentoAdm(docId, origem) {
  exigeArea();
  const d = one('SELECT id, cliente_id, storage_path, nome FROM cliente_documentos WHERE id=?', docId);
  if (!d) falha(404, 'Documento não encontrado.');
  const ass = await storage.assinar(d.storage_path, origem);
  return { url: ass.url, expira_em: ass.expira_em, nome: d.nome, cliente_id: d.cliente_id };
}

function atualizarChamado(usuario, id, b) {
  exigeArea();
  const c = one('SELECT * FROM cliente_chamados WHERE id=?', id);
  if (!c) falha(404, 'Chamado não encontrado.');
  const status = b.status !== undefined ? b.status : c.status;
  if (!STATUS_CHAMADO.includes(status)) falha(400, 'Situação inválida.');
  const resposta = b.resposta !== undefined ? txt(b.resposta, 4000) : c.resposta;
  run(`UPDATE cliente_chamados SET status=?, resposta=?, atualizado_em=datetime('now','localtime') WHERE id=?`, status, resposta, c.id);
  audit(usuario.id, 'cliente_chamado', `${c.id}:${status}`);
  return one('SELECT id, cliente_id, contrato_id, imovel_id, assunto, texto, status, resposta, criado_em, atualizado_em FROM cliente_chamados WHERE id=?', c.id);
}

function chamadosAdm() {
  if (!disponivel()) return [];
  return all(`SELECT ch.id, ch.cliente_id, ch.assunto, ch.status, ch.criado_em, c.nome cliente_nome
    FROM cliente_chamados ch JOIN clientes c ON c.id=ch.cliente_id
    WHERE ch.status<>'resolvido' ORDER BY ch.id DESC LIMIT 100`);
}

module.exports = {
  COOKIE, MSG_PREPARO, ORIENTACAO, CATEGORIAS, CATEGORIAS_ADM, TIPOS_IMOVEL,
  disponivel, limpaDisponivel, tabelaAusente,
  setCookie, limparCookie, clienteDaSessao, encerrarSessao, publico,
  entrar, definirSenha, pedirNovaSenha, painel,
  cadastrarImovel, enviarDocumento, abrirChamado, linkDocumento,
  resumoAdm, fichaAdm, convidar, novoLink, atualizarCliente, buscarImovel,
  vincularImovel, desvincularImovel, criarContrato, atualizarContrato,
  criarCobranca, atualizarCobranca, linkDocumentoAdm, atualizarChamado, chamadosAdm,
};
