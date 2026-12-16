// Portal do cliente (a imobiliária) · os imóveis à venda, lidos do banco AO VIVO.
//
// Entra no portal o imóvel com status "publicado" e ao menos uma foto. Nunca
// saem daqui: endereço (rua, número, unidade, CEP, coordenadas), proprietário,
// documentos nem nada do CRM. A "versão" resume o que a página escrita usou
// (tipo, lugar, números, descrição do anúncio e as fotos): quando muda, a
// página entra na fila para ser reescrita. O preço NÃO entra na versão: ele
// aparece sempre da ficha, ao vivo, e muda sem precisar reescrever nada.

const crypto = require('crypto');
const cfg = require('../config');
const { one, all } = require('../db');
const { filtroTipoSql } = require('../catalogo-publico');
const { where: publicado } = require('./publicado');

// origem entrou no SELECT em 08/11 (0efc1ea) antes da coluna existir nos tenants.
// Postgres devolve 42703 e a página inteira caía. Se a coluna (ou finalidade /
// valor_locacao, no banco local de 06/11) não existe, a consulta repete sem ela.
const CAMPOS = `i.id, i.codigo, i.tipo, i.bairro, i.cidade, i.uf, i.quartos, i.suites, i.vagas, i.area_util, i.area_total,
  i.valor, i.valor_condominio, i.iptu, i.descricao, i.criado_em, i.atualizado_em,
  i.finalidade, i.valor_locacao, i.origem, i.aceita_fgts, i.aceita_financiamento, i.aceita_permuta,
  c.nome condominio, c.lazer, u.nome corretor_nome, u.telefone corretor_tel, u.perfil corretor_perfil`;

function colunaAusente(e) {
  const msg = String((e && e.message) || '');
  const falta = (e && e.code === '42703') || /no such column/i.test(msg) || /column .+ does not exist/i.test(msg);
  if (!falta) return null;
  const m = /column "?([a-z_][\w.]*)"? does not exist/i.exec(msg) || /no such column:\s*([a-z_][\w.]*)/i.exec(msg);
  return m ? m[1].split('.').pop() : null;
}

function tiraColuna(sql, coluna) {
  const c = String(coluna || '').split('.').pop().replace(/[^a-z0-9_]/gi, '');
  if (!c) return sql;
  return sql
    .replace(new RegExp(`,\\s*[a-z]\\.${c}\\b`, 'gi'), '')
    .replace(new RegExp(`\\b[a-z]\\.${c}\\s*,\\s*`, 'gi'), '');
}

function ler(fn, sql, params = []) {
  let q = sql;
  for (let i = 0; i < 12; i++) {
    try { return fn(q, ...params); }
    catch (e) {
      const col = colunaAusente(e);
      if (!col) throw e;
      const next = tiraColuna(q, col);
      if (next === q) throw e;
      q = next;
    }
  }
  throw new Error('consulta do portal');
}

function versaoDe(i, fotos) {
  const base = JSON.stringify([i.tipo, i.bairro, i.cidade, i.condominio, i.lazer, i.quartos, i.suites, i.vagas, i.area_util, i.area_total, (i.descricao || '').trim(), fotos, i.aceita_fgts === 'sim', i.aceita_financiamento === 'sim', i.aceita_permuta === 'sim']);
  return crypto.createHash('sha256').update(base).digest('hex').slice(0, 12);
}

function montar(i, fotos) {
  const area = (v) => (Number(v) > 0 ? Number(v) : null);
  const im = {
    id: i.id, codigo: i.codigo, tipo: i.tipo, bairro: i.bairro || null, cidade: i.cidade || cfg.CIDADE_PADRAO, uf: i.uf || cfg.UF_PADRAO,
    condominio: i.condominio && !/\(exemplo\)/i.test(i.condominio) ? i.condominio : null, lazer: i.lazer || null,
    quartos: i.quartos ?? null, suites: i.suites ?? null, vagas: i.vagas ?? null, area_util: area(i.area_util), area_total: area(i.area_total),
    valor: Number(i.valor) > 0 ? Number(i.valor) : null, valor_condominio: Number(i.valor_condominio) > 0 ? Number(i.valor_condominio) : null,
    iptu: Number(i.iptu) > 0 ? Number(i.iptu) : null, descricao: i.descricao || '',
    finalidade: i.finalidade || 'venda',
    valor_locacao: Number(i.valor_locacao) > 0 ? Number(i.valor_locacao) : null,
    origem: i.origem || null,
    aceita_fgts: i.aceita_fgts === 'sim' ? 'sim' : null,
    aceita_financiamento: i.aceita_financiamento === 'sim' ? 'sim' : null,
    aceita_permuta: i.aceita_permuta === 'sim' ? 'sim' : null,
    fotos, criado_em: i.criado_em, atualizado_em: i.atualizado_em,
    // Corretor só aparece com nome se é corretor de verdade e tem telefone; senão, "Equipe <cliente>" (cfg.CLIENTE_NOME).
    corretor: i.corretor_perfil === 'corretor' && i.corretor_tel ? { nome: i.corretor_nome, telefone: i.corretor_tel } : null,
  };
  im.versao = versaoDe(im, fotos);
  return im;
}

/** Todos os imóveis à venda com foto, do mais novo para o mais antigo. */
function imoveisAVenda() {
  const f = filtroTipoSql('i.tipo');
  const linhas = ler(all, `SELECT ${CAMPOS} FROM imoveis i LEFT JOIN condominios c ON c.id=i.condominio_id LEFT JOIN usuarios u ON u.id=i.corretor_id
    WHERE ${publicado('i')}${f.sql} ORDER BY i.id DESC`, f.params);
  if (!linhas.length) return [];
  const fotos = new Map();
  for (const f of all(`SELECT f.id, f.imovel_id FROM arquivos f JOIN imoveis i ON i.id=f.imovel_id
      WHERE ${publicado('i')} AND f.categoria='Fotos' AND f.mime LIKE 'image/%' ORDER BY f.imovel_id, f.id`)) {
    if (!fotos.has(f.imovel_id)) fotos.set(f.imovel_id, []);
    fotos.get(f.imovel_id).push(f.id);
  }
  return linhas.filter((i) => fotos.has(i.id)).map((i) => montar(i, fotos.get(i.id)));
}

/** Publicados sem nenhuma foto própria (só fotos internas ou nenhuma): ficam fora do portal; a tela Portal mostra por quê. */
function publicadosSemFoto() {
  const f = filtroTipoSql('i.tipo');
  return all(`SELECT i.codigo, i.tipo, i.bairro, i.cidade FROM imoveis i WHERE ${publicado('i')}
    AND NOT EXISTS (SELECT 1 FROM arquivos f WHERE f.imovel_id=i.id AND f.categoria='Fotos' AND f.mime LIKE 'image/%')${f.sql} ORDER BY i.id DESC`, ...f.params);
}

/** Um imóvel à venda pelo código, ou null. */
function imovelAVenda(codigo) {
  const f = filtroTipoSql('i.tipo');
  const i = ler(one, `SELECT ${CAMPOS} FROM imoveis i LEFT JOIN condominios c ON c.id=i.condominio_id LEFT JOIN usuarios u ON u.id=i.corretor_id
    WHERE i.codigo=? AND ${publicado('i')}${f.sql}`, [String(codigo), ...f.params]);
  if (!i) return null;
  const fotos = all("SELECT id FROM arquivos WHERE imovel_id=? AND categoria='Fotos' AND mime LIKE 'image/%' ORDER BY id", i.id).map((f) => f.id);
  return fotos.length ? montar(i, fotos) : null;
}

/** A foto, só se for de um imóvel à venda. */
function fotoPublica(id) {
  const f = filtroTipoSql('i.tipo');
  return one(`SELECT f.* FROM arquivos f JOIN imoveis i ON i.id=f.imovel_id
    WHERE f.id=? AND ${publicado('i')} AND f.categoria='Fotos' AND f.mime LIKE 'image/%'${f.sql}`, Number(id), ...f.params) || null;
}

/** O que a régua precisa da ficha. */
const fichaParaRegua = (im) => im && ({ codigo: im.codigo, tipo: im.tipo, quartos: im.quartos, suites: im.suites, vagas: im.vagas, area_util: im.area_util, area_total: im.area_total, fotos: im.fotos });

/** Imóvel de demonstração: entra na vitrine de locação, fora de sitemap, llms.txt, Signature e fotos de bairro/condomínio. */
function ehDemonstracao(im) {
  return !!(im && im.origem === 'radar-demo');
}

function condicoesPublicas(im) {
  if (!im) return [];
  const out = [];
  if (im.aceita_fgts === 'sim') out.push('Aceita FGTS');
  if (im.aceita_financiamento === 'sim') out.push('Aceita financiamento');
  if (im.aceita_permuta === 'sim') out.push('Aceita permuta');
  return out;
}

module.exports = { publicadosSemFoto, imoveisAVenda, imovelAVenda, fotoPublica, fichaParaRegua, versaoDe, colunaAusente, tiraColuna, ehDemonstracao, condicoesPublicas };
