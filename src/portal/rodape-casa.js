// Rodapé da HOUSE: colunas centralizadas, endereço em linhas próprias,
// atendimento 24 horas e faixa com CRECI, CNPJ e copyright.
// Só entra com o tema/nome HOUSE. Outros tenants mantêm o rodapé antigo.
const { enderecoEscritorio, atendimentoHouse, ehHouse } = require('./endereco-escritorio');
const tenant = require('../tenant');
const { empresaVisivel } = require('../catalogo-publico');
const cfg = require('../config');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (v) => String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
function fmtTel(v) {
  const n = soDigitos(v);
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}
const envDe = (...nomes) => { for (const n of nomes) { const v = String(process.env[n] || '').trim(); if (v) return v; } return ''; };

const ICO = {
  pin: '<path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.2"/>',
  relogio: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  zap: '<path d="M19.1 12.7A7.2 7.2 0 0 1 6.4 18.2L4.5 20l1.5-3.6A7.2 7.2 0 1 1 19.1 12.7z"/><path d="M9.4 9.3c.2-.5.3-.5.6-.5h.5c.2 0 .3.1.4.3l.7 1.6c.1.2 0 .4-.1.5l-.4.5c-.1.1-.1.3 0 .4.3.5.8 1 1.3 1.3.2.1.3.1.4 0l.5-.4c.2-.1.4-.2.5-.1l1.6.7c.2.1.3.2.3.4v.5c0 .3 0 .4-.5.6A5 5 0 0 1 11 15.4 5 5 0 0 1 9.4 9.3z"/>',
  email: '<path d="M4 7.5h16v9H4z"/><path d="m4.5 8 7.5 5.2L19.5 8"/>',
  instagram: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><circle cx="12" cy="12" r="3.4"/><circle cx="16.6" cy="7.4" r=".8" fill="currentColor" stroke="none"/>',
  facebook: '<path fill="currentColor" stroke="none" d="M14 8.2h2.2V5.5H14c-2.4 0-4 1.5-4 4.1v1.6H7.8v2.8H10V21h3.2v-7h2.3l.5-2.8h-2.8V9.7c0-.7.3-1.5 1.8-1.5z"/>',
};

function ico(nome) {
  return `<svg class="casa-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[nome]}</svg>`;
}

function anoAtual() {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());
}

function contatosCasa() {
  const r = tenant.rodape() || {};
  const tel = soDigitos(r.telefone) || soDigitos(cfg.WHATSAPP_CLIENTE) || '19983751535';
  const email = envDe('CLIENTE_EMAIL', 'EMAIL_CLIENTE') || 'housegestaoimobiliaria@gmail.com';
  let instagram = envDe('INSTAGRAM_CLIENTE') || 'https://www.instagram.com/house.gestaoimobiliaria/';
  let facebook = envDe('FACEBOOK_CLIENTE') || 'https://www.facebook.com/profile.php?id=61597404926116';
  if (instagram && !/^https?:\/\//i.test(instagram)) instagram = `https://www.instagram.com/${instagram.replace(/^@/, '')}/`;
  if (facebook && !/^https?:\/\//i.test(facebook)) facebook = `https://www.facebook.com/${facebook.replace(/^@/, '')}`;
  const creci = r.creci || process.env.BLOG_CRECI || '47917-J';
  const cnpj = r.cnpj || '57.637.658/0001-26';
  return { tel, telFmt: fmtTel(tel), zap: `https://wa.me/55${tel}`, email, instagram, facebook, creci, cnpj };
}

function col(titulo, corpo) {
  return `<div class="casa-rodape-col"><h2 class="casa-rodape-k">${esc(titulo)}</h2>${corpo}</div>`;
}

/** HTML completo do <footer> da HOUSE (portal ou blog). */
function nomeCasa(nome) {
  const r = tenant.rodape() || {};
  const candidatos = [nome, r.nome, process.env.RODAPE_NOME, process.env.CLIENTE_NOME, cfg.CLIENTE_NOME, empresaVisivel()];
  for (const c of candidatos) {
    const v = String(c || '').trim();
    if (v && !/^imobili[aá]ria$/i.test(v)) return v;
  }
  return 'HOUSE Gestão Imobiliária';
}

function linkNav(a) {
  return `<a href="${esc(a.href)}"${a.blank ? ' target="_blank" rel="noopener"' : ''}${a.nofollow ? ' rel="nofollow"' : ''}>${esc(a.rotulo)}</a>`;
}

function footerCasa({ logo = '', nome = '', nav = [], legal = [], disclaimer = '', demo = '', aviso = '' } = {}) {
  if (!ehHouse()) return '';
  const casa = nomeCasa(nome);
  const sede = enderecoEscritorio();
  const horas = atendimentoHouse();
  const c = contatosCasa();
  const linhas = (sede && sede.linhasRodape) || [];
  const marca = `<div class="casa-rodape-col casa-rodape-marca">${logo || `<p class="casa-rodape-n">${esc(casa)}</p>`}<p class="casa-rodape-desc">Imobiliária de venda e locação em Campinas e região.</p></div>`;
  const endereco = sede ? col('Endereço', `<address class="casa-rodape-end">${linhas.map((l) => `<span class="casa-rodape-l">${esc(l)}</span>`).join('')}<a class="casa-rodape-item" href="${esc(sede.mapsUrl)}" target="_blank" rel="noopener">${ico('pin')}<span>Como chegar</span></a></address>`) : '';
  const atend = horas ? col('Atendimento', `<div class="casa-rodape-lista">
      <p class="casa-rodape-item casa-rodape-solido">${ico('relogio')}<span>24 horas, todos os dias</span></p>
      ${c.tel ? `<a class="casa-rodape-item" href="${esc(c.zap)}" target="_blank" rel="noopener">${ico('zap')}<span>WhatsApp ${esc(c.telFmt)}</span></a>` : ''}
      ${c.email ? `<a class="casa-rodape-item" href="mailto:${esc(c.email)}">${ico('email')}<span>${esc(c.email)}</span></a>` : ''}
    </div>`) : '';
  const navegacao = nav.length ? col('Navegação', `<nav class="casa-rodape-nav" aria-label="${esc(casa)}">${nav.map(linkNav).join('')}</nav>`) : '';
  const redes = col('Redes', `<nav class="casa-rodape-redes casa-rodape-lista" aria-label="Redes sociais">
      <a class="casa-rodape-item" href="${esc(c.instagram)}" target="_blank" rel="noopener">${ico('instagram')}<span>Instagram</span></a>
      <a class="casa-rodape-item" href="${esc(c.facebook)}" target="_blank" rel="noopener">${ico('facebook')}<span>Facebook</span></a>
    </nav>`);
  const creditos = [c.creci ? `CRECI ${esc(c.creci)}` : '', c.cnpj ? `CNPJ ${esc(c.cnpj)}` : ''].filter(Boolean).join(' · ');
  const legalHtml = legal.length ? `<p class="casa-rodape-legal">${legal.map(linkNav).join('<span aria-hidden="true"> · </span>')}</p>` : '';
  return `<footer class="p-rodape rodape casa-rodape">
  <div class="casa-rodape-caixa">
    <div class="casa-rodape-grade">${marca}${endereco}${atend}${navegacao}${redes}</div>
    ${disclaimer ? `<p class="casa-rodape-p">${disclaimer}</p>` : ''}
    ${demo}
    ${aviso}
  </div>
  <div class="casa-rodape-faixa"><p>${creditos}${creditos ? ' · ' : ''}© ${esc(anoAtual())} ${esc(casa)}</p>${legalHtml}</div>
</footer>`;
}

module.exports = { footerCasa, ehHouse, anoAtual };
