#!/usr/bin/env node
// Agendador do servidor próprio (ProLiant): faz o papel dos crons da Vercel e do pg_cron do Supabase.
// Cada Tarefa Agendada do Windows chama:  node scripts/agendador-servidor.js <tarefa>
//
// Tarefas:
//   roleta        GET  /cron/roleta        (Authorization: Bearer CRON_SECRET)   a cada 5 min
//   aquece        GET  /cron/aquece                                              a cada 5 min
//   fisgar-sync   GET  /cron/fisgar-sync                                         06:30, 14:30, 22:30 (UTC na Vercel)
//   revista-pdf   GET  /cron/revista-pdf                                         08:15 (UTC na Vercel)
//   social-ciclo  POST /social-ciclo       (x-social-ciclo: token de <slug>.config)  a cada 10 min
//   banco-ciclo   POST /banco-ciclo        (x-banco-ciclo: token de plataforma.config) 07:30 e 23:30
//   banco-entrega SELECT plataforma.entregar_materias()                          08:00
//
// Variáveis (arquivo indicado em AGENDADOR_ENV ou no ambiente):
//   AGENDADOR_CRON_SECRET     o mesmo CRON_SECRET do .env da imobiliária
//   AGENDADOR_IMOB_URL        endereço local da imobiliária (ex.: http://127.0.0.1:3020)
//   AGENDADOR_IMOB_HOST       domínio público dela (ex.: house.corretordofuturo.app), vai no cabeçalho Host
//   AGENDADOR_IMOB_DB         conexão do papel da imobiliária (lê/grava <schema>.config)
//   AGENDADOR_PLATAFORMA_URL  endereço local da plataforma (ex.: http://127.0.0.1:3021)
//   AGENDADOR_PLATAFORMA_HOST domínio da plataforma (padrão corretordofuturo.app)
//   AGENDADOR_PLATAFORMA_DB   conexão do papel plataforma_app
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

function carregaEnv(arq) {
  if (!arq || !fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !linha.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

function pedido(metodo, base, caminho, { host, headers = {}, corpo, tempoMs = 120000 } = {}) {
  const u = new URL(caminho, base);
  const mod = u.protocol === 'https:' ? https : http;
  const h = { ...headers };
  if (host) h.host = host;
  if (corpo !== undefined) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(corpo); }
  return new Promise((resolve, reject) => {
    const r = mod.request(u, { method: metodo, headers: h, timeout: tempoMs }, (res) => {
      let t = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (t.length < 4000) t += c; });
      res.on('end', () => resolve({ status: res.statusCode, texto: t }));
    });
    r.on('timeout', () => r.destroy(new Error('tempo esgotado')));
    r.on('error', reject);
    if (corpo !== undefined) r.write(corpo);
    r.end();
  });
}

async function banco(url, fn) {
  const { Client } = require('pg');
  const c = new Client({ connectionString: String(url).replace(/[?&]sslmode=[^&]*/, ''), ssl: false });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

const env = (k, d = '') => String(process.env[k] ?? d).trim();

async function cron(caminho) {
  const seg = env('AGENDADOR_CRON_SECRET');
  if (!seg) throw new Error('falta AGENDADOR_CRON_SECRET');
  return pedido('GET', env('AGENDADOR_IMOB_URL'), caminho, { host: env('AGENDADOR_IMOB_HOST') || undefined, headers: { authorization: 'Bearer ' + seg } });
}

const TAREFAS = {
  roleta: () => cron('/cron/roleta'),
  aquece: () => cron('/cron/aquece'),
  'fisgar-sync': () => cron('/cron/fisgar-sync'),
  'revista-pdf': () => cron('/cron/revista-pdf'),
  'social-ciclo': async () => {
    // Igual a plataforma.social_ciclo(): cria o token se faltar e chama /social-ciclo com ele.
    const token = await banco(env('AGENDADOR_IMOB_DB'), async (c) => {
      await c.query("INSERT INTO config(chave, valor) VALUES ('social_ciclo_token', $1) ON CONFLICT (chave) DO NOTHING", [crypto.randomBytes(24).toString('hex')]);
      return (await c.query("SELECT valor FROM config WHERE chave = 'social_ciclo_token'")).rows[0].valor;
    });
    return pedido('POST', env('AGENDADOR_IMOB_URL'), '/social-ciclo', { host: env('AGENDADOR_IMOB_HOST') || undefined, headers: { 'x-social-ciclo': token }, corpo: '{}' });
  },
  'banco-ciclo': async () => {
    const token = await banco(env('AGENDADOR_PLATAFORMA_DB'), async (c) => ((await c.query("SELECT valor FROM config WHERE chave = 'banco_ciclo_token'")).rows[0] || {}).valor);
    if (!token) throw new Error('sem banco_ciclo_token em plataforma.config');
    return pedido('POST', env('AGENDADOR_PLATAFORMA_URL'), '/banco-ciclo', { host: env('AGENDADOR_PLATAFORMA_HOST', 'corretordofuturo.app'), headers: { 'x-banco-ciclo': token }, corpo: '{}' });
  },
  'banco-entrega': async () => {
    const r = await banco(env('AGENDADOR_PLATAFORMA_DB'), async (c) => (await c.query('SELECT plataforma.entregar_materias() AS r')).rows[0].r);
    return { status: 200, texto: JSON.stringify(r).slice(0, 4000) };
  },
};

async function main(nome) {
  carregaEnv(process.env.AGENDADOR_ENV);
  const f = TAREFAS[nome];
  if (!f) throw new Error('tarefa desconhecida: ' + nome + ' (use: ' + Object.keys(TAREFAS).join(', ') + ')');
  const r = await f();
  const linha = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' ' + nome + ' ' + r.status + ' ' + String(r.texto || '').replace(/\s+/g, ' ').slice(0, 300);
  console.log(linha);
  if (r.status >= 400) process.exitCode = 1;
  return r;
}

if (require.main === module) {
  main(process.argv[2]).catch((e) => { console.error(new Date().toISOString(), process.argv[2], 'erro:', e.message); process.exitCode = 1; });
}
module.exports = { TAREFAS, main, pedido };
