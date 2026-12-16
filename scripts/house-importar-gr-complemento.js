#!/usr/bin/env node
// Completa torre, unidade, andar e condomínio a partir de um relatório do Gestão Real.
//
// Uso:
//   node scripts/house-importar-gr-complemento.js
//   node scripts/house-importar-gr-complemento.js caminho.csv
//   node scripts/house-importar-gr-complemento.js caminho.json --gravar
//
// Sem --gravar, só mostra a prévia. Com DATABASE_URL (Postgres), --gravar pede
// também --confirmo-producao. Nunca sobrescreve campo já preenchido.
// A lista de revisão (unidade com torre/bloco no texto) não é gravada.
const fs = require('fs');
const path = require('path');

const PADRAO = path.join(__dirname, 'dados', 'gr-complemento-2026-12-15.json');

function args(argv) {
  const out = { gravar: false, confirmo: false, revisao: true, arquivo: PADRAO };
  for (const a of argv.slice(2)) {
    if (a === '--gravar') out.gravar = true;
    else if (a === '--confirmo-producao') out.confirmo = true;
    else if (a === '--sem-revisao') out.revisao = false;
    else if (!a.startsWith('-')) out.arquivo = path.resolve(a);
  }
  return out;
}

function vazio(v) {
  return v == null || String(v).trim() === '';
}

function cidadeUf(s) {
  const [c, u] = String(s || '').split('/');
  return { cidade: (c || '').trim().slice(0, 80), uf: (u || '').trim().slice(0, 2).toUpperCase() };
}

function unidadeDe(row) {
  const apt = String(row.apartamento || '').trim();
  if (apt) return apt.slice(0, 40);
  const q = String(row.quadra || '').trim();
  const l = String(row.lote || '').trim();
  if (!q && !l) return '';
  return [q && `Quadra ${q}`, l && `Lote ${l}`].filter(Boolean).join(' ').slice(0, 40);
}

function semAcentoCab(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function lerTabela(arquivo) {
  const txt = fs.readFileSync(arquivo, 'utf8');
  if (/\.json$/i.test(arquivo)) {
    const j = JSON.parse(txt);
    if (!Array.isArray(j)) throw new Error('O JSON precisa ser uma lista de imóveis.');
    return j;
  }
  const linhas = txt.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (!linhas.length) return [];
  const sep = linhas[0].includes(';') ? ';' : ',';
  const head = linhas.shift().split(sep).map((h) => semAcentoCab(h).replace(/[^a-z0-9]+/g, ''));
  const col = (...nomes) => {
    const i = head.findIndex((h) => nomes.includes(h));
    return i;
  };
  const ix = {
    codigo: col('codigo', 'cod'),
    apartamento: col('apartamento', 'apto', 'unidade'),
    bloco: col('bloco', 'torre', 'torrebloco'),
    quadra: col('quadra'),
    lote: col('lote'),
    andar: col('andar'),
    condominio: col('condominio', 'condominionome'),
    cidade: col('cidade'),
  };
  if (ix.codigo < 0) throw new Error('O CSV precisa da coluna codigo.');
  return linhas.map((linha) => {
    const p = linha.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
    const pega = (i) => (i >= 0 ? p[i] || '' : '');
    return {
      codigo: pega(ix.codigo),
      apartamento: pega(ix.apartamento),
      bloco: pega(ix.bloco),
      quadra: pega(ix.quadra),
      lote: pega(ix.lote),
      andar: pega(ix.andar),
      condominio: pega(ix.condominio),
      cidade: pega(ix.cidade),
    };
  }).filter((r) => r.codigo);
}

function mesclaAndar(detalhes, andar) {
  const a = String(andar || '').trim().slice(0, 10);
  if (!a) return undefined;
  let d = {};
  if (!vazio(detalhes)) {
    try { d = JSON.parse(detalhes) || {}; }
    catch { return undefined; }
  }
  if (!vazio(d.andar)) return undefined;
  d.andar = a;
  return JSON.stringify(d);
}

function mesmaCidade(cadastrada, vinda) {
  const G = require('../src/condominios/geo');
  if (vazio(cadastrada)) return true;
  const a = G.chave(cadastrada).split(' ')[0];
  const b = G.chave(cidadeUf(vinda).cidade).split(' ')[0];
  return !b || a === b;
}

function inserirCondominio(nome, cidade, uf, tipo) {
  const G = require('../src/condominios/geo');
  const { one, run } = require('../src/db');
  const { FONTE_CASA } = require('../src/condominios/fonte');
  let sl = G.slug(nome) || 'condominio';
  if (one('SELECT 1 FROM condominios WHERE slug=?', sl)) sl = `${sl}-${Date.now().toString(36)}`.slice(0, 80);
  const horizontal = /casa|sobrado|ch[áa]cara|s[íi]tio|terreno/i.test(tipo || '');
  const id = Number(run(
    'INSERT INTO condominios(nome,cidade,uf,nome_busca,slug,fontes,tipo) VALUES(?,?,?,?,?,?,?)',
    nome, cidade || null, uf || null, G.chave(nome), sl, FONTE_CASA, horizontal ? 'horizontal' : 'vertical',
  ).lastInsertRowid);
  try { require('../src/condominios/base').limpaCache(); } catch { /* a ficha relê do banco */ }
  return id;
}

function garantirCondominio(nome, cidadeRaw, tipo, gravar, cache) {
  const G = require('../src/condominios/geo');
  const { all, one } = require('../src/db');
  const nomeLimpo = String(nome || '').trim().slice(0, 120);
  if (!nomeLimpo) return { id: null, acao: null };
  const { cidade, uf } = cidadeUf(cidadeRaw);
  const k = `${G.chave(nomeLimpo)}|${G.chave(cidade)}`;
  if (cache.has(k)) return cache.get(k);
  const achado = all('SELECT id, nome, cidade FROM condominios').find((c) => G.chave(c.nome) === G.chave(nomeLimpo) && mesmaCidade(c.cidade, cidadeRaw));
  if (achado) {
    const r = { id: achado.id, acao: 'existente', nome: achado.nome };
    cache.set(k, r);
    return r;
  }
  if (!gravar) {
    const r = { id: null, acao: 'criaria', nome: nomeLimpo };
    cache.set(k, r);
    return r;
  }
  const salvar = require('../src/routes/imoveis').ajudantes.salvarCondominio;
  let id = salvar({ condominio_nome: nomeLimpo, cidade, uf, tipo });
  const criado = id && one('SELECT id, nome, cidade FROM condominios WHERE id=?', id);
  if (!criado || G.chave(criado.nome) !== G.chave(nomeLimpo) || !mesmaCidade(criado.cidade, cidadeRaw)) {
    id = inserirCondominio(nomeLimpo, cidade, uf, tipo);
  }
  const r = { id, acao: 'criado', nome: nomeLimpo };
  cache.set(k, r);
  return r;
}

function revisar() {
  const { all } = require('../src/db');
  const { temColuna } = require('../src/util');
  if (!temColuna('imoveis', 'torre_bloco')) return [];
  return all(`SELECT codigo, unidade FROM imoveis
    WHERE (torre_bloco IS NULL OR trim(torre_bloco) = '')
      AND unidade IS NOT NULL AND trim(unidade) <> ''`)
    .filter((r) => /torre|bloco|unid/i.test(r.unidade || ''));
}

function aplicar(rows, { gravar = false } = {}) {
  const { one, run } = require('../src/db');
  const { temColuna } = require('../src/util');
  const cache = new Map();
  const temTorre = temColuna('imoveis', 'torre_bloco');
  const temDet = temColuna('imoveis', 'detalhes');
  const out = [];
  const resumo = { linhas: rows.length, achados: 0, unidades: 0, torres: 0, andares: 0, vinculos: 0, condominios_novos: 0, sem_codigo: [], ainda_vazios: [], gravou: !!gravar };
  for (const row of rows) {
    const codigo = String(row.codigo || '').trim();
    if (!codigo) continue;
    const im = one('SELECT * FROM imoveis WHERE codigo=?', codigo);
    if (!im) { resumo.sem_codigo.push(codigo); out.push({ codigo, achou: false, mudancas: [] }); continue; }
    resumo.achados++;
    const mudancas = [];
    const sets = [];
    const params = [];
    const un = unidadeDe(row);
    const bloco = String(row.bloco || '').trim().slice(0, 40);
    if (vazio(im.unidade) && un) { sets.push('unidade=?'); params.push(un); mudancas.push(`unidade ${un}`); resumo.unidades++; }
    else if (!vazio(row.apartamento) || !vazio(row.quadra) || !vazio(row.lote)) {
      if (vazio(im.unidade)) resumo.ainda_vazios.push(`${codigo} unidade`);
    }
    if (temTorre && vazio(im.torre_bloco) && bloco) { sets.push('torre_bloco=?'); params.push(bloco); mudancas.push(`torre/bloco ${bloco}`); resumo.torres++; }
    if (!temTorre && bloco) resumo.ainda_vazios.push(`${codigo} torre/bloco (coluna ainda não existe)`);
    if (temDet) {
      const det = mesclaAndar(im.detalhes, row.andar);
      if (det !== undefined) { sets.push('detalhes=?'); params.push(det); mudancas.push(`andar ${String(row.andar).trim()}`); resumo.andares++; }
      else if (!vazio(row.andar) && vazio((() => { try { return JSON.parse(im.detalhes || '{}').andar; } catch { return 'x'; } })())) {
        resumo.ainda_vazios.push(`${codigo} andar`);
      }
    }
    let cond = null;
    if (!vazio(row.condominio)) {
      cond = garantirCondominio(row.condominio, row.cidade, im.tipo, gravar, cache);
      if (vazio(im.condominio_id) && (cond.id || cond.acao === 'criaria')) {
        if (cond.id) { sets.push('condominio_id=?'); params.push(cond.id); }
        mudancas.push(`condomínio ${cond.nome} (${cond.acao})`);
        if ((cond.acao === 'criado' || cond.acao === 'criaria') && !cond.contado) { resumo.condominios_novos++; cond.contado = true; }
        if (cond.id) resumo.vinculos++;
      } else if (vazio(im.condominio_id)) resumo.ainda_vazios.push(`${codigo} condomínio`);
    }
    if (gravar && sets.length) run(`UPDATE imoveis SET ${sets.join(', ')} WHERE id=?`, ...params, im.id);
    out.push({ codigo, achou: true, mudancas, condominio: cond });
  }
  return { ...resumo, itens: out, revisao: revisar() };
}

function imprimir(r, gravar) {
  console.log(gravar ? 'Gravação (só campos que estavam vazios)' : 'Prévia — nada foi gravado. Use --gravar para aplicar.');
  console.log(`${r.linhas} linha(s), ${r.achados} código(s) na carteira, ${r.sem_codigo.length} sem código.`);
  for (const item of r.itens) {
    if (!item.achou) console.log(`  ${item.codigo}: código não está na carteira`);
    else if (!item.mudancas.length) console.log(`  ${item.codigo}: nada a preencher`);
    else console.log(`  ${item.codigo}: ${item.mudancas.join('; ')}`);
  }
  console.log(`Resumo: ${r.unidades} unidade(s), ${r.torres} torre(s)/bloco(s), ${r.andares} andar(es), ${r.vinculos} vínculo(s), ${r.condominios_novos} condomínio(s) ${gravar ? 'criado(s)' : 'a criar'}.`);
  if (r.ainda_vazios.length) console.log('Ainda vazios:\n  ' + r.ainda_vazios.join('\n  '));
  if (r.revisao.length) {
    console.log('Revisão (não gravada) — unidade cita torre/bloco e torre_bloco está vazio:');
    for (const x of r.revisao) console.log(`  ${x.codigo}: ${x.unidade}`);
  }
}

function main() {
  const op = args(process.argv);
  const cfg = require('../src/config');
  if (op.gravar && (process.env.DATABASE_URL || cfg.DATABASE_URL) && !op.confirmo) {
    console.error('DATABASE_URL está definido. Para gravar no Postgres, rode de novo com --gravar --confirmo-producao. Sem isso, nada é alterado.');
    process.exit(2);
  }
  const rows = lerTabela(op.arquivo);
  const r = aplicar(rows, { gravar: op.gravar });
  if (!op.revisao) r.revisao = [];
  imprimir(r, op.gravar);
}

if (require.main === module) main();

module.exports = { aplicar, unidadeDe, lerTabela, vazio, PADRAO };
