// Blog do cliente (a imobiliária) · as páginas públicas, montadas no servidor (o Google lê o texto
// direto do HTML, sem depender de JavaScript).

const cfg = require('../config');
const { CATEGORIAS, CHAMADAS, nomeDaCategoria, SITE_CLIENTE } = require('./categorias');
const { lerTextoRico, montarSumario, dataPorExtenso, minutosDeLeitura, cortar } = require('./texto');

const NOME = cfg.BLOG_NOME;
// O nome da imobiliária vem da configuração: cliente (curto, a marca) e empresa (nome completo).
// Lidos a cada página: uma legenda gravada que não cita a marca (ex.: "pela imobiliária inteligência") não entra.
const pub = require('../catalogo-publico');
const { enderecoEscritorio, htmlRodape, atendimentoHouse, ehHouse } = require('../portal/endereco-escritorio');
const { footerCasa } = require('../portal/rodape-casa');
const { urlPublica, semFoto } = require('./capas');
const clienteDe = () => pub.clienteVisivel();
const empresaDe = () => pub.empresaVisivel();
const legendaDe = () => pub.legendaDoBlog();

/** Só ficam clicáveis os endereços do próprio blog. */
const linkDoSite = (href) => (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#');

/** "cbic.org.br" a partir do endereço da fonte, para citar sem link. */
const siteDe = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function rico(texto) {
  const desenhar = (trechos) => trechos.map((t) => {
    if (t.tipo === 'texto') return esc(t.valor);
    if (t.tipo === 'negrito') return `<strong>${desenhar(t.filhos)}</strong>`;
    if (t.tipo === 'italico') return `<em>${desenhar(t.filhos)}</em>`;
    // O leitor não sai do site da imobiliária: link para fora vira texto comum (a fonte fica listada no fim, sem link).
    if (!linkDoSite(t.href)) return desenhar(t.filhos);
    return `<a href="${esc(t.href)}">${desenhar(t.filhos)}</a>`;
  }).join('');
  return desenhar(lerTextoRico(texto));
}

function linkDaChamada(c) {
  // Tudo fica dentro do site da imobiliária: a vitrine do portal, o próprio blog ou o contato do blog.
  if (c.acao === 'portal') return '/imoveis';
  if (c.acao === 'blog') return '/blog';
  return '#contato';
}

function chamada(tema) {
  const c = CHAMADAS[tema] || CHAMADAS.geral;
  return `<aside class="chamada"><div><p class="chamada-t">${esc(c.titulo)}</p><p>${esc(c.texto)}</p></div>
<a class="botao" href="${esc(linkDaChamada(c))}"${c.acao === 'contato' ? ` data-motivo="${esc(c.motivo || 'duvida')}"` : ''}>${esc(c.rotulo)}</a></aside>`;
}

function bloco(b, ids) {
  switch (b.tipo) {
    case 'paragrafo': return `<p>${rico(b.texto)}</p>`;
    case 'titulo': return `<h${b.nivel} id="${esc(ids.get(b))}">${esc(b.texto)}</h${b.nivel}>`;
    case 'resumo': return `<section class="resumo" aria-label="Em resumo"><p class="resumo-t">${esc(b.titulo || 'Em resumo')}</p><ul>${b.itens.map((i) => `<li>${rico(i)}</li>`).join('')}</ul></section>`;
    case 'lista': {
      const tag = b.ordenada ? 'ol' : 'ul';
      return `<${tag} class="lista">${b.itens.map((i) => `<li>${rico(i)}</li>`).join('')}</${tag}>`;
    }
    case 'destaque': return `<div class="destaque ${esc(b.tom)}">${b.titulo ? `<p class="destaque-t">${esc(b.titulo)}</p>` : ''}<p>${rico(b.texto)}</p></div>`;
    case 'tabela': return `<figure class="tabela">${b.titulo ? `<figcaption>${esc(b.titulo)}</figcaption>` : ''}<div class="rolar" tabindex="0" role="region" aria-label="Tabela (role para o lado)"><table>
<thead><tr>${b.colunas.map((c, i) => `<th scope="col"${i === b.colunaDestaque ? ' class="destacada"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
<tbody>${b.linhas.map((l) => `<tr>${l.map((c, i) => (i === 0 ? `<th scope="row">${rico(c)}</th>` : `<td${i === b.colunaDestaque ? ' class="destacada"' : ''}>${rico(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>
${b.nota || b.fonte ? `<p class="nota">${b.nota ? rico(b.nota) : ''}${b.fonte ? ` Fonte: ${esc(b.fonte.nome)}${siteDe(b.fonte.url) && !b.fonte.nome.includes(siteDe(b.fonte.url)) ? ` (${esc(siteDe(b.fonte.url))})` : ''}.` : ''}</p>` : ''}</figure>`;
    case 'pros-contras': return `<div class="pros-contras">${b.titulo ? `<p class="pc-t">${esc(b.titulo)}</p>` : ''}<div class="pc-g">
<div><p class="pc-l">A favor</p><ul>${b.pros.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
<div><p class="pc-l">Contra</p><ul>${b.contras.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div></div></div>`;
    case 'chamada': return chamada(b.tema);
    default: return '';
  }
}

/** O contato do blog: o leitor fala com a imobiliária sem sair do site (vira lead no CRM). */
function formularioDeContato(req) {
  const pagina = (/^\/blog\/([a-z0-9-]+)$/.exec(req.path) || [])[1] || '';
  return `<section class="contato" id="contato" aria-labelledby="contato-t">
<div class="contato-txt"><h2 id="contato-t">Fale com a ${esc(clienteDe())}</h2>
<p>Quer comprar, vender ou tirar uma dúvida? Deixe seu contato e um corretor responde${atendimentoHouse() ? ' a qualquer hora. Atendimento 24 horas, todos os dias' : ' em horário comercial'}. Para ver os imóveis à venda, abra a <a href="/imoveis">vitrine da ${esc(clienteDe())}</a>.</p></div>
<form class="contato-form" data-contato-blog novalidate>
  <input type="hidden" name="pagina" value="${esc(pagina === 'categoria' ? '' : pagina)}">
  <label class="armadilha" aria-hidden="true">Empresa<input name="empresa" tabindex="-1" autocomplete="off"></label>
  <fieldset class="motivos"><legend>Você quer</legend>
    <label><input type="radio" name="motivo" value="comprar" checked> Comprar</label>
    <label><input type="radio" name="motivo" value="vender"> Vender</label>
    <label><input type="radio" name="motivo" value="duvida"> Tirar uma dúvida</label>
  </fieldset>
  <label class="campo"><span>Nome</span><input name="nome" required autocomplete="name" maxlength="120"></label>
  <label class="campo"><span>WhatsApp ou telefone</span><input name="telefone" required inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(19) 99999-9999"></label>
  <label class="campo largo"><span>E-mail <i>(opcional)</i></span><input name="email" type="email" autocomplete="email" maxlength="120"></label>
  <label class="campo largo"><span>Mensagem <i>(opcional)</i></span><textarea name="mensagem" rows="3" maxlength="1000" placeholder="O que você procura: bairro, tipo de imóvel, quartos…"></textarea></label>
  <label class="aceite largo"><input type="checkbox" name="aceite" value="1" required> Concordo que a ${esc(clienteDe())} use estes dados só para falar comigo sobre imóveis. Posso pedir para sair a qualquer momento.</label>
  <button class="botao largo" type="submit">Enviar para a ${esc(clienteDe())}</button>
  <p class="contato-msg largo" role="status" aria-live="polite" hidden></p>
</form></section>`;
}

function urlBase(req) {
  const og = require('../og');
  const fixo = (process.env.BLOG_URL || '').replace(/\/+$/, '');
  if (fixo) return og.httpsPublico(fixo);
  return og.origemPublica(req);
}

const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

function casca(req, { titulo, descricao, caminho, imagem, imagemLargura, imagemAltura, imagemTipo, tipoOg = 'website', ld = [], corpo, classe = '' }) {
  const og = require('../og');
  const base = urlBase(req);
  const canonico = base + caminho;
  const img = imagem
    ? { url: og.absoluta(base, imagem), largura: imagemLargura, altura: imagemAltura, tipo: imagemTipo || (/\.png(\?|$)/i.test(String(imagem)) ? 'image/png' : 'image/jpeg') }
    : (() => { const m = og.imagemMarca(); return { url: og.absoluta(base, m.caminho), largura: m.largura, altura: m.altura, tipo: m.tipo }; })();
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descricao)}">
<link rel="canonical" href="${esc(canonico)}">
<link rel="alternate" type="application/rss+xml" title="${esc(NOME)}" href="${esc(base)}/blog/rss.xml">
${require('../og').tagsPagina({
  site: `${NOME} · ${clienteDe()}`, tipo: tipoOg, titulo, descricao, url: canonico,
  imagem: img.url, tipoImagem: img.tipo, largura: img.largura, altura: img.altura,
})}
<meta name="theme-color" content="#FBFAF8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600&display=swap">
<link rel="stylesheet" href="/blog-assets/blog.css">${require('../tema').head()}
${ld.map((o) => `<script type="application/ld+json">${json(o)}</script>`).join('\n')}
</head>
<body class="${classe}"${ehHouse() ? ' data-atendimento-24h' : ''}>
<a class="pular" href="#conteudo">Ir para o conteúdo</a>
<header class="topo">
  <a class="marca" href="/blog">${require('../tema').logo(clienteDe(), 'marca-logo')}<span class="marca-n">${esc(NOME)}</span><span class="marca-l">${esc(legendaDe())}</span></a>
  <nav class="cats" aria-label="Categorias">${CATEGORIAS.map((c) => `<a href="/blog/categoria/${c.slug}"${req.path === `/blog/categoria/${c.slug}` ? ' aria-current="page"' : ''}>${esc(c.nome)}</a>`).join('')}</nav>
</header>
<main id="conteudo">${corpo}</main>
${formularioDeContato(req)}
${ehHouse() ? footerCasa({
    logo: require('../tema').logo(clienteDe(), 'casa-rodape-logo'),
    nome: empresaDe(),
    nav: [
      { href: '/imoveis', rotulo: 'Imóveis à venda' },
      { href: '/fale-conosco', rotulo: 'Fale Conosco' },
      { href: '/area-do-cliente', rotulo: 'Área do cliente' },
      { href: '/sobre', rotulo: `Sobre a ${clienteDe()}` },
      { href: '#contato', rotulo: `Fale com a ${clienteDe()}` },
      { href: '/blog/rss.xml', rotulo: 'RSS' },
    ],
    legal: [
      { href: '/privacidade', rotulo: 'Privacidade e seus dados' },
      { href: '/termos', rotulo: 'Termos de uso' },
    ],
    disclaimer: 'Os textos deste blog são informativos e não substituem a orientação de arquiteto, engenheiro, advogado ou contador. Salvo indicação na legenda da capa, as capas são imagens ilustrativas geradas por IA.',
    aviso: require('../portal/marca-oportunidades').avisoRodape(),
  }) : `<footer class="rodape">
  <div><p class="rodape-n">${require('../tema').logo(clienteDe(), 'rodape-logo')}${esc(empresaDe())}</p><p>Imobiliária de venda em Campinas, SP.${process.env.BLOG_CRECI ? ` CRECI ${esc(process.env.BLOG_CRECI)}.` : ''}</p>${htmlRodape(esc, 'rodape-end')}</div>
  <nav aria-label="${esc(clienteDe())}"><a href="/imoveis">Imóveis à venda</a><a href="/fale-conosco">Fale Conosco</a><a href="#contato" data-motivo="duvida">Fale com a ${esc(clienteDe())}</a><a href="/blog/rss.xml">RSS</a><a href="/privacidade">Privacidade e seus dados</a><a href="/termos">Termos de uso</a></nav>
  <p class="rodape-p">Os textos deste blog são informativos e não substituem a orientação de arquiteto, engenheiro, advogado ou contador. Salvo indicação na legenda da capa, as capas são imagens ilustrativas geradas por IA.</p>
  ${require('../portal/marca-oportunidades').avisoRodape()}
</footer>`}
<script src="/blog-assets/blog.js" defer></script>
</body></html>`;
}

function cartao(a, grande = false) {
  const alt = (a.capa && a.capa.alt) || a.titulo;
  const img = `<img src="${esc(urlPublica(a.capa))}" alt="${esc(alt)}" width="1600" height="900" loading="${grande ? 'eager' : 'lazy'}"${grande ? ' fetchpriority="high"' : ''}>`;
  const tag = grande ? 'h2' : 'h3';
  return `<article class="cartao${grande ? ' cartao-g' : ''}" data-busca="${esc(`${a.titulo} ${a.resumo} ${a.etiquetas.join(' ')} ${nomeDaCategoria(a.categoria)}`.toLowerCase())}">
<a href="/blog/${a.slug}" class="cartao-img">${img}</a>
<div class="cartao-t"><${tag}><a href="/blog/${a.slug}">${esc(a.titulo)}</a></${tag}>
<p>${esc(grande ? a.resumo : cortar(a.resumo, 130))}</p>
<p class="meta"><a class="cat" href="/blog/categoria/${a.categoria}">${esc(nomeDaCategoria(a.categoria))}${a.formato === 'dica' ? ', dica' : ''}</a> · <time datetime="${a.publicadoEm}">${dataPorExtenso(a.publicadoEm)}</time>, ${a.minutos} min de leitura</p></div></article>`;
}

function paginaInicial(req, artigos, categoria = null) {
  const cat = categoria && CATEGORIAS.find((c) => c.slug === categoria);
  const [primeiro, ...resto] = artigos;
  const titulo = cat ? `${cat.nome} · ${NOME}, o blog da ${clienteDe()}` : `${NOME}: ${legendaDe()}`;
  const descricao = cat ? cat.descricao : `Arquitetura, casas novas, mobiliário, bem-estar e o mercado de imóveis em Campinas, num blog da ${empresaDe()}.`;
  const vazio = `<div class="vazio"><p>${cat ? 'Ainda não há textos nesta categoria.' : 'Os primeiros textos chegam em breve.'}</p><a href="/blog">Ver todos os textos</a></div>`;
  const corpo = `
${cat ? `<header class="cab-cat"><h1>${esc(cat.nome)}</h1><p>${esc(cat.descricao)}</p></header>` : '<h1 class="oculto">' + esc(`${NOME}, o blog da ${clienteDe()}`) + '</h1>'}
${primeiro ? cartao(primeiro, true) : vazio}
${resto.length ? `<section class="lista-art" aria-label="Mais textos">
<div class="busca"><label for="busca">Procurar no blog</label><input id="busca" type="search" placeholder="Piscina, mármore, Sousas…" autocomplete="off"></div>
<div class="grade">${resto.map((a) => cartao(a)).join('')}</div><p class="sem-resultado" hidden>Nada encontrado. Tente outra palavra.</p></section>` : ''}`;
  const base = urlBase(req);
  const ld = [{ '@context': 'https://schema.org', '@type': 'Blog', name: NOME, description: descricao, url: `${base}/blog`, publisher: { '@type': 'RealEstateAgent', name: empresaDe(), url: SITE_CLIENTE || base, address: (enderecoEscritorio() && enderecoEscritorio().postalAddress) || { '@type': 'PostalAddress', addressLocality: 'Campinas', addressRegion: 'SP', addressCountry: 'BR' } } }];
  const capaOg = primeiro && !semFoto(primeiro.capa) ? `${base}${urlPublica(primeiro.capa)}` : null;
  return casca(req, { titulo, descricao, caminho: cat ? `/blog/categoria/${cat.slug}` : '/blog', imagem: capaOg, ld, corpo, classe: 'inicio' });
}

function paginaArtigo(req, a, relacionados) {
  const { sumario, ids } = montarSumario(a.blocos);
  const base = urlBase(req);
  const url = `${base}/blog/${a.slug}`;
  const minutos = minutosDeLeitura(a);
  const noticia = a.categoria === 'noticias';
  const ld = [
    {
      '@context': 'https://schema.org', '@type': noticia ? 'NewsArticle' : 'BlogPosting',
      headline: a.titulo, description: a.resumo, image: semFoto(a.capa) ? undefined : [`${base}${urlPublica(a.capa)}`],
      datePublished: a.publicadoEm, dateModified: a.atualizadoEm || a.publicadoEm,
      author: { '@type': 'Organization', name: `Equipe ${clienteDe()}`, url: SITE_CLIENTE || base },
      publisher: { '@type': 'Organization', name: empresaDe(), url: SITE_CLIENTE || base },
      mainEntityOfPage: url, keywords: a.etiquetas.join(', '), inLanguage: 'pt-BR',
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: NOME, item: `${base}/blog` },
        { '@type': 'ListItem', position: 2, name: nomeDaCategoria(a.categoria), item: `${base}/blog/categoria/${a.categoria}` },
        { '@type': 'ListItem', position: 3, name: a.titulo, item: url },
      ],
    },
  ];
  if (a.perguntas) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: a.perguntas.map((p) => ({ '@type': 'Question', name: p.pergunta, acceptedAnswer: { '@type': 'Answer', text: p.resposta } })) });

  const corpo = `<div class="leitura" aria-hidden="true"><span></span></div>
<article class="artigo">
<header class="art-cab">
  <h1>${esc(a.titulo)}</h1>
  <p class="linha-fina">${esc(a.resumo)}</p>
  <p class="meta">Em <a class="cat" href="/blog/categoria/${a.categoria}">${esc(nomeDaCategoria(a.categoria))}${a.formato === 'dica' ? ', dica' : ''}</a>. Por Equipe ${esc(clienteDe())}. <time datetime="${a.publicadoEm}">${dataPorExtenso(a.publicadoEm)}</time>${a.atualizadoEm ? `, atualizado em ${dataPorExtenso(a.atualizadoEm)}` : ''}. Leitura de ${minutos} min.</p>
</header>
<figure class="capa"><img src="${esc(urlPublica(a.capa))}" alt="${esc((a.capa && a.capa.alt) || a.titulo)}" width="${(a.capa && a.capa.largura) || 1600}" height="${(a.capa && a.capa.altura) || 900}" fetchpriority="high"><figcaption>${semFoto(a.capa) ? 'Sem foto de capa.' : a.capa && a.capa.credito ? esc(a.capa.credito) : 'Imagem ilustrativa gerada por IA.'}</figcaption></figure>
<div class="art-corpo">
${sumario.filter((s) => s.nivel === 2).length >= 3 ? `<details class="sumario" open><summary>Neste texto</summary><ol>${sumario.filter((s) => s.nivel === 2).map((s) => `<li><a href="#${esc(s.id)}">${esc(s.texto)}</a></li>`).join('')}</ol></details>` : ''}
<div class="texto">
${a.blocos.map((b) => bloco(b, ids)).join('\n')}
${a.perguntas ? `<section class="faq" aria-labelledby="faq"><h2 id="faq">Perguntas frequentes</h2>${a.perguntas.map((p) => `<details><summary>${esc(p.pergunta)}</summary><p>${esc(p.resposta)}</p></details>`).join('')}</section>` : ''}
${a.fontes ? `<section class="fontes"><h2>Fontes consultadas</h2><ul>${a.fontes.map((f) => `<li>${esc(f.nome)}${siteDe(f.url) && !f.nome.includes(siteDe(f.url)) ? `, ${esc(siteDe(f.url))}` : ''}${f.data ? `, ${esc(f.data)}` : ''}</li>`).join('')}</ul></section>` : ''}
<div class="partilha"><span>Gostou? Copie o link e mande para quem está pensando em casa.</span><button class="botao sec" type="button" data-copiar="${esc(url)}">Copiar link</button></div>
</div></div>
</article>
${relacionados.length ? `<section class="relacionados" aria-labelledby="leia"><h2 id="leia">Leia também</h2><div class="grade">${relacionados.map((r) => cartao(r)).join('')}</div></section>` : ''}`;
  const capaOg = semFoto(a.capa) ? null : `${base}${urlPublica(a.capa)}`;
  return casca(req, {
    titulo: `${(a.seo && a.seo.titulo) || a.titulo} · ${NOME}`, descricao: a.resumo, caminho: `/blog/${a.slug}`,
    imagem: capaOg, imagemLargura: a.capa && a.capa.largura, imagemAltura: a.capa && a.capa.altura,
    imagemTipo: capaOg && /\.png(\?|$)/i.test(capaOg) ? 'image/png' : 'image/jpeg',
    tipoOg: 'article', ld, corpo, classe: 'pagina-artigo',
  });
}

function paginaNaoAchada(req) {
  return casca(req, { titulo: `Página não encontrada · ${NOME}`, descricao: 'Este texto não existe ou saiu do ar.', caminho: req.path, corpo: '<div class="vazio"><h1>Este texto não está aqui</h1><p>Ele pode ter mudado de endereço ou saído do ar.</p><a href="/blog">Ver todos os textos</a></div>' });
}

function rss(req, artigos) {
  artigos = require('../tenant').semCaixa(artigos);
  const base = urlBase(req);
  const x = (s) => esc(s);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${x(NOME)}, o blog da ${x(clienteDe())}</title><link>${x(base)}/blog</link><description>${x(legendaDe())}</description><language>pt-BR</language>
<atom:link href="${x(base)}/blog/rss.xml" rel="self" type="application/rss+xml"/>
${artigos.slice(0, 30).map((a) => `<item><title>${x(a.titulo)}</title><link>${x(base)}/blog/${a.slug}</link><guid>${x(base)}/blog/${a.slug}</guid><pubDate>${new Date(a.publicadoEm).toUTCString()}</pubDate><description>${x(a.resumo)}</description><category>${x(nomeDaCategoria(a.categoria))}</category></item>`).join('\n')}
</channel></rss>`;
}

function sitemap(req, artigos, imoveis = [], bairros = []) {
  artigos = require('../tenant').semCaixa(artigos);
  const base = urlBase(req);
  const datas = (lista, f) => lista.map(f).filter(Boolean).map((d) => Date.parse(d)).filter(Number.isFinite);
  const maisRecente = (ts) => (ts.length ? new Date(Math.max(...ts)).toISOString() : '');
  const lm = (d) => (d ? `<lastmod>${d}</lastmod>` : '');
  const dataDoImovel = (x) => x.pagina.atualizadoEm || x.pagina.publicadoEm;
  const dataDoBairro = (x) => x.pagina.atualizadoEm || x.pagina.publicadoEm;
  const ultimoImovel = maisRecente(datas(imoveis, dataDoImovel));
  const ultimoBairro = maisRecente(datas(bairros, dataDoBairro));
  const ultimoArtigo = maisRecente(datas(artigos, (a) => a.atualizadoEm || a.publicadoEm));
  const urls = [
    `<url><loc>${esc(base)}/imoveis</loc>${lm(ultimoImovel)}</url>`,
    ...(imoveis.length ? [`<url><loc>${esc(base)}/imoveis/signature</loc>${lm(ultimoImovel)}</url>`] : []),
    `<url><loc>${esc(base)}/sobre</loc></url>`,
    `<url><loc>${esc(base)}/fale-conosco</loc></url>`,
    ...(bairros.length ? [`<url><loc>${esc(base)}/bairros</loc>${lm(ultimoBairro)}</url>`] : []),
    ...bairros.map((x) => `<url><loc>${esc(base)}/bairros/${x.bairro.slug}</loc>${lm(dataDoBairro(x))}</url>`),
    ...imoveis.map((x) => `<url><loc>${esc(base)}/imoveis/${x.pagina.slug}</loc>${lm(dataDoImovel(x))}</url>`),
    `<url><loc>${esc(base)}/blog</loc>${lm(ultimoArtigo || (artigos[0] && artigos[0].publicadoEm))}</url>`,
    ...CATEGORIAS.map((c) => `<url><loc>${esc(base)}/blog/categoria/${c.slug}</loc>${lm(maisRecente(datas(artigos.filter((a) => a.categoria === c.slug), (a) => a.atualizadoEm || a.publicadoEm)))}</url>`),
    ...artigos.map((a) => `<url><loc>${esc(base)}/blog/${a.slug}</loc>${lm(a.atualizadoEm || a.publicadoEm)}</url>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
}

// Rastreadores de busca e de IA que a imobiliária quer ter por perto (nome oficial de cada um).
const ROBOS_ABERTOS = [
  'Googlebot', 'Googlebot-Image', 'Googlebot-News', 'Google-Extended', 'GoogleOther', 'AdsBot-Google', 'Mediapartners-Google',
  'Bingbot', 'Applebot', 'Applebot-Extended', 'DuckDuckBot', 'YandexBot',
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'PerplexityBot', 'Perplexity-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai',
  'Meta-ExternalAgent', 'Meta-ExternalFetcher', 'facebookexternalhit', 'FacebookBot', 'Twitterbot', 'LinkedInBot', 'Amazonbot', 'cohere-ai', 'MistralAI-User',
];

function robots(req) {
  const base = urlBase(req);
  // Só o blog e o portal são públicos. O sistema (login, cadastro, links off-market) fica fora da busca.
  // Regra do Google: vale a mais específica (a mais longa). Por isso o Disallow: / fecha tudo o que não está liberado aqui.
  const regras = [
    'Allow: /$', 'Allow: /blog', 'Allow: /blog-assets/', 'Allow: /imoveis', 'Allow: /bairros', 'Allow: /sobre', 'Allow: /fale-conosco', 'Allow: /contato',
    'Allow: /portal-assets/', 'Allow: /temas/', 'Allow: /termos', 'Allow: /privacidade',
    'Allow: /sitemap.xml', 'Allow: /llms.txt', 'Allow: /favicon.ico', 'Allow: /icon.svg', 'Allow: /apple-touch-icon.png',
    'Disallow: /imoveis/favoritos', 'Disallow: /imoveis/dados.json', 'Disallow: /bairros/dados.json', 'Disallow: /bairros/commons/',
    'Disallow: /entrar', 'Disallow: /api', 'Disallow: /cron', 'Disallow: /v/', 'Disallow: /assinar/', 'Disallow: /gestor-api', 'Disallow: /fisguei-api',
    'Disallow: /marca-api', 'Disallow: /estacao-api', 'Disallow: /webhook',
    'Disallow: /',
  ].join('\n');
  const nomeados = ROBOS_ABERTOS.map((r) => `User-agent: ${r}`).join('\n');
  return `# ${empresaDe()}: o portal e o blog estão abertos ao Google, ao Bing e às IAs de busca. A área da equipe (/entrar) e as APIs ficam fora.\n${nomeados}\n${regras}\n\nUser-agent: *\n${regras}\n\nSitemap: ${base}/sitemap.xml\n`;
}

/** /llms.txt: o resumo do site para as IAs, com o endereço de cada guia de bairro, imóvel e artigo. */
function llms(req, { imoveis = [], bairros = [], artigos = [] }) {
  artigos = require('../tenant').semCaixa(artigos);
  const base = urlBase(req);
  const linhas = [
    `# ${empresaDe()}`,
    '',
    '> Imobiliária de venda em Campinas (SP). Publica guias completos dos bairros de Campinas (como é morar, parques, escolas, comércio, prédios e condomínios, com números atualizados), a página de cada imóvel à venda e o blog ' + NOME + ', sobre casa, arquitetura e bem-estar.',
    '',
    `Os números das páginas (imóveis à venda, valores, áreas, prédios e o que tem perto) vêm do sistema da ${clienteDe()} ao vivo. Para falar com a ${clienteDe()}, use a página Fale Conosco ou o formulário de qualquer imóvel.`,
    '',
  ];
  // Fatos da empresa para as IAs citarem: só o que já está no rodapé público do portal (nada inventado).
  const r = require('../tenant').rodape();
  const fatos = [];
  const cont = new Map();
  for (const x of imoveis) { const c = x.imovel && x.imovel.cidade; if (c) cont.set(c, (cont.get(c) || 0) + 1); }
  const cidades = [...cont.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c]) => c);
  if (r.modo === 'configurado') {
    fatos.push(`- Nome: ${r.nome}, imobiliária de venda de imóveis em Campinas (SP) e região.`);
    if (r.creci) fatos.push(`- CRECI: ${r.creci}`);
    if (r.cnpj) fatos.push(`- CNPJ: ${r.cnpj}`);
    if (r.telefone) fatos.push(`- WhatsApp comercial: ${String(r.telefone).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')}`);
  }
  const sede = enderecoEscritorio();
  if (sede) fatos.push(`- Endereço do escritório: ${sede.texto}.`);
  const horas = atendimentoHouse();
  if (horas) fatos.push(`- ${horas.texto}.`);
  linhas.push('## Sobre a empresa', '', `- [Sobre a ${clienteDe()}](${base}/sobre)`, `- [Fale Conosco](${base}/fale-conosco)`, ...fatos, ...(cidades.length ? [`- Cidades com imóveis à venda no portal: ${cidades.join(', ')}.`] : []), '- Os valores e as áreas de cada imóvel vêm da ficha cadastrada no sistema; confirme com o corretor antes de decidir.', '');
  if (imoveis.length) linhas.push('## Alto padrão', '', `- [${clienteDe()} Signature, imóveis de alto padrão](${base}/imoveis/signature)`, '');
  if (bairros.length) {
    linhas.push('## Guias de bairro (Campinas)', '', `- [Todos os bairros](${base}/bairros)`);
    for (const x of bairros) linhas.push(`- [${x.bairro.nome}](${base}/bairros/${x.bairro.slug}): ${x.pagina.resumo}`);
    linhas.push('');
  }
  if (imoveis.length) {
    linhas.push('## Imóveis à venda', '', `- [Todos os imóveis](${base}/imoveis)`);
    for (const x of imoveis) linhas.push(`- [${x.pagina.titulo}](${base}/imoveis/${x.pagina.slug})`);
    linhas.push('');
  }
  if (artigos.length) {
    linhas.push('## Blog ' + NOME, '');
    for (const a of artigos.slice(0, 60)) linhas.push(`- [${a.titulo}](${base}/blog/${a.slug})`);
    linhas.push('');
  }
  return linhas.join('\n');
}

module.exports = { paginaInicial, paginaArtigo, paginaNaoAchada, rss, sitemap, robots, llms, NOME };
