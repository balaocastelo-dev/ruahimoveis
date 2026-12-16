// Arquivos da área do cliente. Bucket privado no Supabase Storage.
// A URL assinada dura pouco e só sai depois que o backend confere o dono do documento.
// Sem SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY o envio avisa e o resto da área segue.
// CLIENTE_STORAGE=memoria guarda o arquivo neste processo (só teste e PC; a Vercel ignora).
// CLIENTE_STORAGE=local (ou STORAGE_DRIVER=local) guarda em disco, em CLIENTE_STORAGE_DIR
// (padrão: dados/cliente). É o modo do servidor próprio (ProLiant). A Vercel ignora.
// Sem nenhuma dessas variáveis, o comportamento continua o mesmo (Supabase Storage).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const EXPIRA_MS = 120000;
const BUCKET_PADRAO = 'house-cliente';
const memoria = new Map();

function bucket() {
  const nome = String(process.env.CLIENTE_STORAGE_BUCKET || BUCKET_PADRAO).trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(nome)) throw Object.assign(new Error('Nome do bucket inválido.'), { status: 500 });
  return nome;
}
function modo() {
  if (process.env.CLIENTE_STORAGE === 'memoria' && !process.env.VERCEL) return 'memoria';
  const driver = String(process.env.CLIENTE_STORAGE || process.env.STORAGE_DRIVER || '').trim().toLowerCase();
  if (driver === 'local' && !process.env.VERCEL) return 'local';
  if (String(process.env.SUPABASE_URL || '').trim() && String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) return 'supabase';
  return 'desligado';
}
function configurado() { return modo() !== 'desligado'; }

function baseSupabase() {
  return String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}
function chave() { return String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(); }

function pastaLocal() {
  return path.resolve(String(process.env.CLIENTE_STORAGE_DIR || '').trim() || path.join(process.cwd(), 'dados', 'cliente'));
}
function arquivoLocal(p) {
  const raiz = pastaLocal();
  const alvo = path.resolve(raiz, ...p.split('/'));
  if (!alvo.startsWith(raiz + path.sep)) throw Object.assign(new Error('Arquivo inválido.'), { status: 400 });
  return alvo;
}

function caminhoOk(caminho) {
  const p = String(caminho || '');
  if (!/^c\d+\/[a-z0-9][a-z0-9._-]{0,120}$/i.test(p) || p.includes('..')) {
    throw Object.assign(new Error('Arquivo inválido.'), { status: 400 });
  }
  return p;
}

function tokenMemoria(caminho, exp) {
  const segredo = require('../config').SECRET_KEY;
  if (!segredo || segredo.length < 32) throw Object.assign(new Error('SECRET_KEY ausente.'), { status: 500 });
  const corpo = `${caminho}|${exp}`;
  const sig = crypto.createHmac('sha256', segredo).update(corpo).digest('base64url');
  return `${Buffer.from(corpo).toString('base64url')}.${sig}`;
}
function lerTokenMemoria(token) {
  const segredo = require('../config').SECRET_KEY;
  const [corpoB64, sig] = String(token || '').split('.');
  if (!corpoB64 || !sig || !segredo) return null;
  const corpo = Buffer.from(corpoB64, 'base64url').toString('utf8');
  const esperado = crypto.createHmac('sha256', segredo).update(corpo).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const i = corpo.lastIndexOf('|');
  if (i < 1) return null;
  const caminho = corpo.slice(0, i);
  const exp = Number(corpo.slice(i + 1));
  if (!Number.isFinite(exp) || exp < Date.now()) return null;
  try { return caminhoOk(caminho); } catch { return null; }
}

async function enviar(caminho, buffer, mime) {
  const p = caminhoOk(caminho);
  const m = modo();
  if (m === 'desligado') {
    throw Object.assign(new Error('O envio de arquivos ainda não está configurado.'), { status: 503 });
  }
  if (m === 'memoria') {
    memoria.set(p, { buffer: Buffer.from(buffer), mime: mime || 'application/octet-stream' });
    return;
  }
  if (m === 'local') {
    const alvo = arquivoLocal(p);
    try {
      await fs.promises.mkdir(path.dirname(alvo), { recursive: true });
      await fs.promises.writeFile(alvo, Buffer.from(buffer), { flag: 'wx' }); // não sobrescreve (como x-upsert: false)
      await fs.promises.writeFile(alvo + '.mime', String(mime || 'application/octet-stream'), { flag: 'w' });
    } catch (e) {
      console.error(new Date().toLocaleString('pt-BR'), 'storage local', e.code || e.message);
      throw Object.assign(new Error('Não foi possível guardar o arquivo.'), { status: 502 });
    }
    return;
  }
  const url = `${baseSupabase()}/storage/v1/object/${bucket()}/${p.split('/').map(encodeURIComponent).join('/')}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${chave()}`,
      'content-type': mime || 'application/octet-stream',
      'x-upsert': 'false',
    },
    body: buffer,
  });
  if (!r.ok) {
    console.error(new Date().toLocaleString('pt-BR'), 'storage upload', r.status);
    throw Object.assign(new Error('Não foi possível guardar o arquivo.'), { status: 502 });
  }
}

async function assinar(caminho, origem) {
  const p = caminhoOk(caminho);
  const exp = Date.now() + EXPIRA_MS;
  const m = modo();
  if (m === 'desligado') throw Object.assign(new Error('O arquivo não está disponível para download.'), { status: 503 });
  if (m === 'memoria' || m === 'local') {
    const existe = m === 'memoria' ? memoria.has(p) : fs.existsSync(arquivoLocal(p));
    if (!existe) throw Object.assign(new Error('Arquivo não encontrado.'), { status: 404 });
    const base = String(origem || '').replace(/\/+$/, '');
    return { url: `${base}/api/publico/cliente/arquivo?t=${encodeURIComponent(tokenMemoria(p, exp))}`, expira_em: new Date(exp).toISOString() };
  }
  const url = `${baseSupabase()}/storage/v1/object/sign/${bucket()}/${p.split('/').map(encodeURIComponent).join('/')}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${chave()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn: Math.round(EXPIRA_MS / 1000) }),
  });
  if (!r.ok) {
    console.error(new Date().toLocaleString('pt-BR'), 'storage sign', r.status);
    throw Object.assign(new Error('Não foi possível abrir o arquivo.'), { status: 502 });
  }
  const j = await r.json();
  const assinada = j.signedURL || j.signedUrl || '';
  if (!assinada) throw Object.assign(new Error('Não foi possível abrir o arquivo.'), { status: 502 });
  const absoluta = /^https?:\/\//i.test(assinada) ? assinada : `${baseSupabase()}/storage/v1${assinada.startsWith('/') ? '' : '/'}${assinada}`;
  return { url: absoluta, expira_em: new Date(exp).toISOString() };
}

function lerMemoria(token) {
  const caminho = lerTokenMemoria(token);
  if (!caminho) return null;
  if (modo() === 'local') {
    try {
      const alvo = arquivoLocal(caminho);
      const buffer = fs.readFileSync(alvo);
      let mime = 'application/octet-stream';
      try { mime = fs.readFileSync(alvo + '.mime', 'utf8').trim() || mime; } catch {}
      return { buffer, mime };
    } catch { return null; }
  }
  return memoria.get(caminho) || null;
}

module.exports = { configurado, modo, enviar, assinar, lerMemoria, bucket: BUCKET_PADRAO, EXPIRA_MS };
