// Respostas de contas pesadas guardadas por pouco tempo (só no servidor, na memória).
// Qualquer gravação feita pelo sistema (POST, PUT, PATCH, DELETE) limpa tudo na hora (ver server.js),
// então quem mexe vê o resultado novo; o prazo só vale para mudanças que vêm de fora (robô, sincronização).
const M = new Map();

function memo(chave, ms, fn) {
  const x = M.get(chave);
  if (x && Date.now() - x.t < ms) return x.v;
  const v = fn();
  M.set(chave, { t: Date.now(), v });
  return v;
}
const limpa = () => M.clear();

module.exports = { memo, limpa };
