// Base das chaves que cifram tokens guardados no banco (redes sociais, YouTube, Google Ads, assinatura das artes).
// Historicamente a chave vinha do DATABASE_URL. Quando o banco muda de endereço (migração para servidor próprio),
// CIFRA_ORIGEM guarda o DATABASE_URL antigo e os tokens já salvos continuam legíveis. Sem CIFRA_ORIGEM, nada muda.
const cfg = require('./config');
module.exports = function origemCifra() {
  return String(process.env.CIFRA_ORIGEM || '').trim() || process.env.DATABASE_URL || cfg.DATABASE_URL || cfg.SECRET_KEY;
};
