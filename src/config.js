// Carrega o arquivo .env (sem dependências externas) e expõe a configuração.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const envPath = path.join(ROOT, '.env');

if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const env = (k, d = '') => (process.env[k] ?? d).trim();
// "Cadê meu AP ?" gravado com espaço antes do ponto de interrogação volta a "Cadê meu AP?".
const aperta = (s) => String(s || '').replace(/\s+([?!.,])/g, '$1').replace(/[ \t]+/g, ' ').trim();

const PORT = parseInt(env('PORT', '3333'), 10);
const CLIENTE_NOME = aperta(env('CLIENTE_NOME', 'Imobiliária')); // nome curto da imobiliária (cliente desta instalação)

module.exports = {
  ROOT,
  // Na Vercel só /tmp aceita gravação (cache temporário); no PC continua em data/.
  DATA_DIR: process.env.VERCEL ? '/tmp/hh-data' : path.join(ROOT, 'data'),
  DATABASE_URL: env('DATABASE_URL'), // Postgres online (Supabase). Vazio = banco local SQLite.
  PORT,
  BASE_URL: env('BASE_URL', process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${PORT}`),
  PUBLIC_URL: env('PUBLIC_URL', ''), // URL pública (túnel) para links de assinatura, off-market e webhook
  SECRET_KEY: env('SECRET_KEY'),
  // Nome do sistema (o produto) e do cliente que usa esta instalação (a imobiliária).
  SISTEMA_NOME: env('SISTEMA_NOME', 'Corretor do Futuro'),
  CLIENTE_NOME,                                                   // nome curto da imobiliária (marca no portal, blog, mensagens)
  EMPRESA: aperta(env('EMPRESA', 'Imobiliária')),              // razão/nome completo da imobiliária
  // Identidade visual da imobiliária (opcional): logo e tema (pasta public/temas/<TEMA>, com tema.css, logo.svg e icone.svg)
  TEMA: env('TEMA').replace(/[^a-z0-9-]/gi, ''),
  get LOGO_URL() { return env('LOGO_URL') || (this.TEMA ? `/temas/${this.TEMA}/logo.svg` : ''); },
  get ICONE_URL() { return env('ICONE_URL') || (this.TEMA ? `/temas/${this.TEMA}/icone.svg` : ''); },
  // Nome do blog: o da imobiliária + "Blog"; BLOG_NOME troca.
  get BLOG_NOME() { return aperta(env('BLOG_NOME') || `${CLIENTE_NOME} Blog`); },
  CIDADE_PADRAO: env('CIDADE_PADRAO', 'Campinas'),
  UF_PADRAO: env('UF_PADRAO', 'SP'),

  // Google Drive
  GOOGLE_CLIENT_ID: env('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: env('GOOGLE_CLIENT_SECRET'),
  DRIVE_ROOT_FOLDER_ID: env('DRIVE_ROOT_FOLDER_ID'), // opcional: ID de uma pasta ou Drive compartilhado
  DRIVE_ROOT_NAME: env('DRIVE_ROOT_NAME', `${CLIENTE_NOME} Imóveis`),

  // WhatsApp Cloud API (oficial). Os nomes WHATSAPP_* são os documentados;
  // WA_* continua valendo para instalações que já usavam o nome antigo.
  WA_TOKEN: env('WHATSAPP_ACCESS_TOKEN') || env('WA_TOKEN'),
  WA_PHONE_ID: env('WHATSAPP_PHONE_NUMBER_ID') || env('WA_PHONE_ID'),
  WA_VERIFY_TOKEN: env('WHATSAPP_VERIFY_TOKEN') || env('WA_VERIFY_TOKEN'),
  WA_APP_SECRET: env('WHATSAPP_APP_SECRET') || env('WA_APP_SECRET'),
  // Número de WhatsApp da imobiliária impresso no QR code das cartas (com DDD). Vazio = usa o celular do corretor.
  WHATSAPP_CLIENTE: env('WHATSAPP_CLIENTE'),
  CUSTO_MATRICULA: parseFloat(env('CUSTO_MATRICULA', '0')) || 0,
  CUSTO_BIRO: parseFloat(env('CUSTO_BIRO', '0')) || 0,

  // Radar automático: e-mail que recebe os alertas de busca dos portais (Gmail com senha de app)
  RADAR_EMAIL: env('RADAR_EMAIL'),
  RADAR_EMAIL_SENHA: env('RADAR_EMAIL_SENHA'),
  RADAR_EMAIL_PASTA: env('RADAR_EMAIL_PASTA', 'INBOX'),
  RADAR_INTERVALO_MIN: env('RADAR_INTERVALO_MIN', '10'),
  RADAR_ALERTA_MAX_HORAS: env('RADAR_ALERTA_MAX_HORAS', '24'),
  RADAR_PORTAIS: env('RADAR_PORTAIS', '1'),            // monitor direto dos portais (0 desliga)
  RADAR_PORTAIS_MIN: env('RADAR_PORTAIS_MIN', '60'),   // de quantos em quantos minutos (mínimo 30)
  RADAR_BAIRROS: env('RADAR_BAIRROS', ''),             // bairros vigiados, separados por vírgula (vazio = os 11 bairros padrão do cliente)

  // Fisguei: robô Thiago (WhatsApp pelo QR code). Roda só no PC; 0 desliga.
  FISGUEI_ROBO: env('FISGUEI_ROBO', '1'),

  // Escritório virtual (9 agentes robôs com WhatsApp próprio). Roda só no PC; 0 desliga.
  ESCRITORIO: env('ESCRITORIO', '1'),
  LINK_ONLINE: env('LINK_ONLINE', ''), // links das mensagens dos agentes quando não há PUBLIC_URL

  // IA local (Ollama)
  OLLAMA_URL: env('OLLAMA_URL', 'http://127.0.0.1:11434'),
  OLLAMA_MODEL: env('OLLAMA_MODEL', 'qwen3:14b'),
  IA_MODO: env('IA_MODO', 'sugerir'), // desligado | sugerir | automatico
};
