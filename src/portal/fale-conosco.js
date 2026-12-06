// Página pública "Fale Conosco" (/fale-conosco e /contato): os contatos oficiais
// da imobiliária e um formulário que vira lead no CRM. Só entra o que já é público
// (rodapé, e-mail, Instagram, Facebook) ou, no tema House, os canais oficiais da
// HOUSE. Sem telefone de corretor ou proprietário. O endereço de rua, quando aparece, é só o do escritório.
const cfg = require('../config');
const tenant = require('../tenant');
const { empresaVisivel } = require('../catalogo-publico');
const paginas = require('./paginas');
const { agenteJson, cidadesDe } = require('./sobre');
const { enderecoEscritorio, atendimentoHouse } = require('./endereco-escritorio');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (v) => String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
function fmtTel(v) {
  const n = soDigitos(v);
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}
const envDe = (...nomes) => { for (const n of nomes) { const v = String(process.env[n] || '').trim(); if (v) return v; } return ''; };
const ehHouse = () => String(cfg.TEMA || '').toLowerCase() === 'house' || /\bhouse\b/i.test(String(cfg.CLIENTE_NOME || ''));

const INTERESSES = [
  { valor: 'comprar', rotulo: 'Comprar um imóvel' },
  { valor: 'alugar', rotulo: 'Alugar um imóvel' },
  { valor: 'vender', rotulo: 'Vender ou anunciar meu imóvel' },
  { valor: 'outro', rotulo: 'Outro assunto' },
];

const MSG_WHATS = (nome) => `Olá! Vim pela página Fale Conosco da ${nome} e gostaria de falar com a equipe.`;

/** Contatos que podem aparecer na página: configuração pública, com fallback só no tema House. */
function contatosPublicos() {
  const r = tenant.rodape();
  const house = ehHouse();
  const tel = soDigitos(r.telefone) || (house ? '19983751535' : '');
  const email = envDe('CLIENTE_EMAIL', 'EMAIL_CLIENTE') || (house ? 'housegestaoimobiliaria@gmail.com' : '');
  let instagram = envDe('INSTAGRAM_CLIENTE');
  let facebook = envDe('FACEBOOK_CLIENTE');
  if (house) {
    if (!instagram) instagram = 'https://www.instagram.com/house.gestaoimobiliaria/';
    if (!facebook) facebook = 'https://www.facebook.com/profile.php?id=61597404926116';
  }
  if (instagram && !/^https?:\/\//i.test(instagram)) instagram = `https://www.instagram.com/${instagram.replace(/^@/, '')}/`;
  if (facebook && !/^https?:\/\//i.test(facebook)) facebook = `https://www.facebook.com/${facebook.replace(/^@/, '')}`;
  return {
    nome: empresaVisivel(),
    tel,
    email,
    instagram,
    facebook,
    creci: (r.modo === 'configurado' && r.creci) ? r.creci : (house ? '47917-J' : ''),
    cnpj: (r.modo === 'configurado' && r.cnpj) ? r.cnpj : (house ? '57.637.658/0001-26' : ''),
    cidades: house ? ['Campinas', 'Valinhos', 'Paulínia'] : ['Campinas'],
    regiao: house ? 'Campinas, Valinhos, Paulínia e região' : 'Campinas e região',
  };
}

function paginaFaleConosco(req, { imoveis = [] } = {}) {
  const base = paginas.urlBase(req);
  const c = contatosPublicos();
  const cidadesPortal = cidadesDe(imoveis);
  const area = (cidadesPortal.length ? cidadesPortal.slice(0, 8) : c.cidades);
  const descricao = `Fale com a ${c.nome}, imobiliária em ${c.regiao}. WhatsApp${c.tel ? ` ${fmtTel(c.tel)}` : ''}${c.email ? `, e-mail ${c.email}` : ''} e formulário de contato.${c.creci ? ` CRECI ${c.creci}.` : ''}`.replace('WhatsApp, ', 'WhatsApp ').replace(/\s+/g, ' ').trim();
  const zap = c.tel ? `https://wa.me/55${c.tel}?text=${encodeURIComponent(MSG_WHATS(c.nome))}` : '';

  const cards = [];
  if (zap) cards.push(`<a class="p-fale-card p-fale-card-zap" href="${esc(zap)}" target="_blank" rel="noopener"><span class="p-fale-card-k">WhatsApp</span><strong>${esc(fmtTel(c.tel))}</strong><span>Chame agora, com a mensagem pronta</span></a>`);
  if (c.tel) cards.push(`<a class="p-fale-card" href="tel:+55${esc(c.tel)}"><span class="p-fale-card-k">Telefone</span><strong>${esc(fmtTel(c.tel))}</strong><span>Ligar para a ${esc(c.nome)}</span></a>`);
  if (c.email) cards.push(`<a class="p-fale-card" href="mailto:${esc(c.email)}"><span class="p-fale-card-k">E-mail</span><strong>${esc(c.email)}</strong><span>Escreva para a equipe</span></a>`);
  if (c.instagram) cards.push(`<a class="p-fale-card" href="${esc(c.instagram)}" target="_blank" rel="noopener"><span class="p-fale-card-k">Instagram</span><strong>@${esc((c.instagram.match(/instagram\.com\/([^/?#]+)/i) || [])[1] || 'Instagram')}</strong><span>Siga as novidades</span></a>`);
  if (c.facebook) cards.push(`<a class="p-fale-card" href="${esc(c.facebook)}" target="_blank" rel="noopener"><span class="p-fale-card-k">Facebook</span><strong>Página da ${esc(c.nome)}</strong><span>Acompanhe no Facebook</span></a>`);
  cards.push(`<a class="p-fale-card" href="/imoveis"><span class="p-fale-card-k">Portal</span><strong>Imóveis à venda e locação</strong><span>${esc(base.replace(/^https?:\/\//, ''))}</span></a>`);

  const dados = [];
  if (c.creci) dados.push(['CRECI', esc(c.creci)]);
  if (c.cnpj) dados.push(['CNPJ', esc(c.cnpj)]);
  dados.push(['Região de atuação', esc(c.regiao)]);
  const sede = enderecoEscritorio();
  if (sede) dados.push(['Endereço do escritório', `${esc(sede.linha1)}<br>${esc(sede.linha2)}<br>${esc(sede.linha3)}`]);
  const horas = atendimentoHouse();
  dados.push(['Atendimento', horas ? horas.dados : 'Em horário comercial, pelo WhatsApp, telefone, e-mail ou pelo formulário desta página.']);

  const agente = agenteJson(base, area);
  if (c.email) agente.email = c.email;
  const sameAs = [c.instagram, c.facebook].filter(Boolean);
  if (sameAs.length) agente.sameAs = sameAs;
  if (c.tel || c.email) {
    agente.contactPoint = {
      '@type': 'ContactPoint',
      contactType: 'sales',
      availableLanguage: 'Portuguese',
      ...(c.tel ? { telephone: `+55${c.tel}` } : {}),
      ...(c.email ? { email: c.email } : {}),
      url: `${base}/fale-conosco`,
    };
  }

  const ld = [
    { '@context': 'https://schema.org', '@type': 'ContactPage', name: `Fale Conosco · ${c.nome}`, url: `${base}/fale-conosco`, inLanguage: 'pt-BR', description: descricao, mainEntity: { '@id': `${base}/sobre#imobiliaria` } },
    { '@context': 'https://schema.org', ...agente },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Imóveis', item: `${base}/imoveis` },
      { '@type': 'ListItem', position: 2, name: 'Fale Conosco', item: `${base}/fale-conosco` },
    ] },
  ];

  const opcoes = INTERESSES.map((i) => `<option value="${esc(i.valor)}">${esc(i.rotulo)}</option>`).join('');
  const corpo = `<div class="p-fale">
<p class="p-legal-k depois">${esc(c.nome)}</p>
<h1>Fale Conosco</h1>
<p class="p-fale-lead">Quer comprar, alugar, vender ou anunciar o seu imóvel em ${esc(c.regiao)}? Fale com a equipe da ${esc(c.nome)}. ${horas ? esc(horas.texto) + '.' : 'Atendemos em horário comercial.'}</p>
<div class="p-fale-grade">
  <div class="p-fale-lado">
    <div class="p-fale-cards">${cards.join('')}</div>
    <dl class="p-fale-dados">${dados.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${sede ? `<div class="p-fale-mapa">
      <a class="p-fale-chegar" href="${esc(sede.mapsUrl)}" target="_blank" rel="noopener">Como chegar</a>
      <iframe title="Mapa do escritório da ${esc(c.nome)}" src="${esc(sede.embedUrl)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>
    </div>` : ''}
    <p class="p-fale-nota">${sede ? 'O endereço exato dos imóveis é informado no atendimento.' : 'O endereço do escritório e o endereço exato dos imóveis são informados no atendimento.'} Os dados que você enviar seguem a página de <a href="/privacidade">privacidade</a>.</p>
  </div>
  <section class="p-contato" id="contato" aria-labelledby="contato-t">
    <div class="p-contato-txt"><h2 id="contato-t">Envie uma mensagem</h2>
    <p>Deixe seu contato e um corretor da ${esc(c.nome)} responde${horas ? ' a qualquer hora. Atendimento 24 horas, todos os dias' : ' em horário comercial'}.</p></div>
    <form class="p-form" data-fale-conosco novalidate>
      <label class="p-armadilha" aria-hidden="true">Empresa<input name="empresa" tabindex="-1" autocomplete="off"></label>
      <label class="p-campo"><span>Nome</span><input name="nome" required autocomplete="name" maxlength="120"></label>
      <label class="p-campo"><span>WhatsApp ou telefone</span><input name="telefone" required inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(19) 99999-9999"></label>
      <label class="p-campo"><span>E-mail <i>(opcional)</i></span><input name="email" type="email" autocomplete="email" maxlength="120"></label>
      <label class="p-campo"><span>Interesse</span><select name="interesse" required><option value="">Selecione</option>${opcoes}</select></label>
      <label class="p-campo p-largo"><span>Mensagem</span><textarea name="mensagem" rows="4" maxlength="1000" placeholder="Conte o que você procura ou como podemos ajudar."></textarea></label>
      <label class="p-check p-largo"><input type="checkbox" name="aceite" value="1" required> Concordo que a ${esc(c.nome)} use estes dados só para falar comigo sobre imóveis. Posso pedir para sair a qualquer momento.</label>
      <button class="p-botao p-largo" type="submit">Enviar mensagem</button>
      <p class="p-form-msg p-largo" role="status" aria-live="polite" hidden></p>
    </form>
  </section>
</div>
</div>`;

  return paginas.casca(req, { titulo: `Fale Conosco · ${c.nome}`, descricao, caminho: '/fale-conosco', ld, corpo, classe: 'p-pagina-legal p-pagina-fale' });
}

module.exports = { paginaFaleConosco, contatosPublicos, INTERESSES, MSG_WHATS };
