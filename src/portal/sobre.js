// Página "Sobre" do portal (/sobre): um resumo factual da imobiliária que o Google e as IAs de busca
// possam citar. Só usa o que já é público no rodapé (nome, CRECI, CNPJ, WhatsApp) e os números ao vivo
// do portal. Nada é inventado: se o dado não existe na configuração, a linha não aparece.
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const tenant = require('../tenant');
const { empresaVisivel } = require('../catalogo-publico');
const paginas = require('./paginas');
const { enderecoEscritorio, atendimentoHouse } = require('./endereco-escritorio');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (v) => String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
function fmtTel(v) {
  const n = soDigitos(v);
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}
const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

/** Cidades com imóvel no ar, da que tem mais para a que tem menos. */
function cidadesDe(imoveis) {
  const cont = new Map();
  for (const x of imoveis) { const c = x.imovel && x.imovel.cidade; if (c) cont.set(c, (cont.get(c) || 0) + 1); }
  return [...cont.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

function logoDoTema(base) {
  const tema = String(cfg.TEMA || '').replace(/[^a-z0-9-]/gi, '');
  if (!tema) return null;
  const arq = path.join(__dirname, '..', '..', 'public', 'temas', tema, 'logo.svg');
  return fs.existsSync(arq) ? `${base}/temas/${tema}/logo.svg` : null;
}

/** A imobiliária em dados estruturados (RealEstateAgent): só o que já é público no rodapé. */
function agenteJson(base, cidades = []) {
  const nome = empresaVisivel();
  const r = tenant.rodape();
  const configurado = r.modo === 'configurado';
  const tel = configurado ? soDigitos(r.telefone) : '';
  const logo = logoDoTema(base);
  return {
    '@type': 'RealEstateAgent', '@id': `${base}/sobre#imobiliaria`, name: nome, url: base,
    ...(logo ? { logo, image: logo } : {}),
    ...(tel ? { telephone: `+55${tel}` } : {}),
    ...(configurado && r.creci ? { identifier: { '@type': 'PropertyValue', propertyID: 'CRECI', value: r.creci } } : {}),
    ...(configurado && r.cnpj ? { taxID: r.cnpj } : {}),
    areaServed: (cidades.length ? cidades.slice(0, 8) : ['Campinas']).map((c) => ({ '@type': 'City', name: c })),
    address: (() => { const end = enderecoEscritorio(); return end ? end.postalAddress : { '@type': 'PostalAddress', addressLocality: 'Campinas', addressRegion: 'SP', addressCountry: 'BR' }; })(),
    knowsLanguage: 'pt-BR',
    ...(atendimentoHouse() ? { openingHours: atendimentoHouse().openingHours, openingHoursSpecification: atendimentoHouse().openingHoursSpecification } : {}),
  };
}

function paginaSobre(req, { imoveis = [], bairros = [], artigos = [] } = {}) {
  const base = paginas.urlBase(req);
  const nome = empresaVisivel();
  const r = tenant.rodape();
  const cidades = cidadesDe(imoveis);
  const configurado = r.modo === 'configurado';
  const tel = configurado ? soDigitos(r.telefone) : '';

  const resumo = [`${nome} é uma imobiliária de venda de imóveis em Campinas (SP) e região.`];
  if (imoveis.length) resumo.push(`O portal publica hoje ${plural(imoveis.length, 'imóvel à venda', 'imóveis à venda')}${cidades.length ? `, em ${cidades.slice(0, 6).join(', ')}` : ''}, cada um com fotos, ficha e o valor.`);
  if (bairros.length) resumo.push(`Há ${plural(bairros.length, 'guia de bairro', 'guias de bairro')} de Campinas, com o que muda de um bairro para outro, e um blog sobre casa, arquitetura e mercado.`);
  // Meta description curta (o Google corta perto de 160 caracteres): quem somos, quanto há no portal.
  const partes = [`${nome}, imobiliária de venda em Campinas (SP) e região`];
  if (imoveis.length) partes.push(plural(imoveis.length, 'imóvel à venda', 'imóveis à venda'));
  if (bairros.length) partes.push(plural(bairros.length, 'guia de bairro', 'guias de bairro'));
  const descricao = `${partes.join(' · ')}.${configurado && r.creci ? ` CRECI ${r.creci}.` : ''} Contato e o que você encontra no site.`;

  const dados = [];
  dados.push(['Nome', esc(nome)]);
  if (configurado && r.creci) dados.push(['CRECI', esc(r.creci)]);
  if (configurado && r.cnpj) dados.push(['CNPJ', esc(r.cnpj)]);
  if (tel) dados.push(['WhatsApp', `<a href="tel:+55${tel}">${esc(fmtTel(tel))}</a>`]);
  const horas = atendimentoHouse();
  if (horas) dados.push(['Atendimento', esc(horas.texto)]);
  dados.push(['Atuação', 'Venda de imóveis: casas, apartamentos, terrenos e imóveis comerciais']);
  if (cidades.length) dados.push(['Cidades com imóveis no portal', esc(cidades.slice(0, 8).join(', '))]);
  const sede = enderecoEscritorio();
  if (sede) dados.push(['Endereço do escritório', `${esc(sede.linha1)}<br>${esc(sede.linha2)}<br>${esc(sede.linha3)} · <a href="${esc(sede.mapsUrl)}" target="_blank" rel="noopener">Como chegar</a>`]);
  dados.push(['Endereço dos imóveis', 'O endereço exato dos imóveis é informado pelo corretor no atendimento.']);

  const agente = agenteJson(base, cidades);
  const ld = [
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: `Sobre a ${nome}`, url: `${base}/sobre`, inLanguage: 'pt-BR', description: descricao, mainEntity: { '@id': `${base}/sobre#imobiliaria` } },
    { '@context': 'https://schema.org', ...agente },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Imóveis', item: `${base}/imoveis` },
      { '@type': 'ListItem', position: 2, name: 'Sobre', item: `${base}/sobre` },
    ] },
  ];

  const corpo = `<div class="p-legal">
<p class="p-legal-k depois">${esc(nome)}</p>
<h1>Sobre a ${esc(nome)}</h1>
<p class="p-legal-v">${esc(resumo.join(' '))}</p>
<div class="p-legal-grade"><div class="p-legal-texto">
<h2>Dados da empresa</h2>
<dl>${dados.map(([k, v]) => `<dt><strong>${esc(k)}</strong></dt><dd>${v}</dd>`).join('')}</dl>
<h2>O que você encontra no site</h2>
<ul>
<li><a href="/imoveis">Imóveis à venda</a>: casas, apartamentos, terrenos e comerciais, com fotos e ficha completa.</li>
<li><a href="/imoveis/signature">${esc(nome)} Signature</a>: imóveis de alto padrão.</li>
${bairros.length ? '<li><a href="/bairros">Bairros de Campinas</a>: guias de como é morar em cada bairro.</li>' : ''}
${artigos.length ? '<li><a href="/blog">Blog</a>: casa, arquitetura, bem-estar e mercado de imóveis.</li>' : ''}
</ul>
<h2>Como as informações são tratadas</h2>
<p>Valores, áreas e condições vêm da ficha de cada imóvel e podem mudar sem aviso; confirme com o corretor antes de decidir. Os textos das páginas são escritos a partir das fotos e da ficha. Os dados pessoais de quem entra em contato seguem a página de <a href="/privacidade">privacidade</a>.</p>
<h2>Fale com a ${esc(nome)}</h2>
<p>Use a página <a href="/fale-conosco">Fale Conosco</a>${tel ? ', o WhatsApp' : ''} ou o formulário de qualquer imóvel.</p>
</div></div>
</div>`;
  return paginas.casca(req, { titulo: `Sobre a ${nome} · imobiliária em Campinas`, descricao, caminho: '/sobre', ld, corpo, classe: 'p-pagina-legal' });
}

module.exports = { paginaSobre, agenteJson, cidadesDe };
