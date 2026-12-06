// Leitura assíncrona do Postgres online, para as consultas grandes que não podem travar o servidor
// (o resto do sistema usa db.js, que espera cada resposta e para tudo enquanto espera).
// Só existe com DATABASE_URL; no SQLite do PC, quem chama usa o caminho de sempre.
const traduz = require('./sql-pg');

let POOL = null;
const ativo = () => !!(process.env.DATABASE_URL || require('./config').DATABASE_URL);

function pool() {
  if (POOL) return POOL;
  const { Pool, types } = require('pg');
  const url = process.env.DATABASE_URL || require('./config').DATABASE_URL;
  // mesmo que o worker de db-pg.js: contagens (bigint) e somas (numeric) chegam como número, não texto
  const tipos = { getTypeParser: (oid, fmt) => (oid === 20 || oid === 1700 ? (v) => (v === null ? null : Number(v)) : types.getTypeParser(oid, fmt)) };
  POOL = new Pool({
    connectionString: url.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
    max: Number(process.env.PG_POOL_ASYNC_MAX || 6), idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000, types: tipos,
  });
  POOL.on('error', () => {});
  return POOL;
}

async function todas(sql, ...params) {
  const t = traduz(sql);
  const p = params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  for (let tentativa = 0; ; tentativa++) {
    try {
      return (await pool().query(t.text, p)).rows;
    } catch (e) {
      const conexao = /ECONNRESET|ETIMEDOUT|terminat|Connection|socket/i.test(String(e.message)) && !e.code?.match(/^[0-9A-Z]{5}$/);
      if (!conexao || tentativa >= 1) throw e;
      try { await POOL.end(); } catch { /* já caiu */ }
      POOL = null;
    }
  }
}
const um = async (sql, ...params) => (await todas(sql, ...params))[0];

module.exports = { ativo, todas, um };
