// Cliente da ponte persistente do WhatsApp (whatsapp-bridge/).
// A Vercel não segura a sessão. Sem WHATSAPP_BRIDGE_URL o restante do sistema segue.
const TIMEOUT_MS = 8000;

function urlBase() {
  return String(process.env.WHATSAPP_BRIDGE_URL || '').trim().replace(/\/$/, '');
}
function token() {
  return String(process.env.WHATSAPP_BRIDGE_TOKEN || '');
}
function configurada() {
  return !!urlBase();
}

async function chama(metodo, caminho, body) {
  const base = urlBase();
  if (!base) {
    const e = new Error('A ponte do WhatsApp não está configurada (WHATSAPP_BRIDGE_URL).');
    e.status = 503;
    throw e;
  }
  let r;
  try {
    r = await fetch(base + caminho, {
      method: metodo,
      headers: {
        Authorization: 'Bearer ' + token(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const err = new Error('Não consegui falar com a ponte do WhatsApp. Confira se o processo está no ar.');
    err.status = 503;
    err.causa = e && e.message;
    throw err;
  }
  const t = await r.text();
  let j = {};
  try { j = t ? JSON.parse(t) : {}; } catch { j = { erro: 'A ponte respondeu em um formato inesperado.' }; }
  if (!r.ok) {
    const err = new Error(j.erro || ('A ponte do WhatsApp respondeu ' + r.status + '.'));
    err.status = r.status === 401 ? 502 : 502;
    throw err;
  }
  return j;
}

function status() { return chama('GET', '/status'); }
function qr() { return chama('GET', '/qr'); }
function logout() { return chama('POST', '/logout', {}); }
function enviar(telefone, texto) { return chama('POST', '/send', { telefone, texto }); }

module.exports = { configurada, status, qr, logout, enviar };
