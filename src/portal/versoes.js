// Portal do cliente (a imobiliária) · as outras duas formas de ver os imóveis, além da vitrine:
//   /imoveis/revista              a revista mensal (50 páginas, um imóvel por página) e /imoveis/revista.pdf
//   /imoveis/signature            <cliente> Signature: a seleção acima de R$ 10 milhões, discreta
//   /imoveis/signature/<código>   uma residência da seleção
// A edição da revista é montada em ./revista.js; a curadoria Signature fica em ./edicoes.js.

const { SIGNATURE } = require('./edicoes');
const { montarEdicao } = require('./revista');
const { casca, cartao, fotoUrl, urlBase } = require('./paginas');
const og = require('../og');
const { cortar, dataPorExtenso } = require('../blog/texto');
const { nomeDaCategoria } = require('../blog/categorias');
const cfg = require('../config');
const tenant = require('../tenant');
const { getConfig } = require('../db');
// O nome da imobiliária (a marca na Revista e na Signature) vem da configuração.
const CLIENTE = cfg.CLIENTE_NOME;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reais = (v) => (v ? `R$ ${Math.round(v).toLocaleString('pt-BR')}` : null);
const metros = (v) => (v ? `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²` : null);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const lugar = (im) => [im.bairro, im.cidade].filter(Boolean).join(', ');
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Fotos com versão em alta definição (ampliadas a partir da original, em public/portal-assets/signature/<id>-1920.jpg e -2560.jpg; -640, -1280 e -blur para celular, WhatsApp e fundo).
const HD = new Set([5386]);
/** A imagem de fundo do topo: alta definição quando existe, senão a foto do banco. */
// A capa preenche o topo (sem faixas escuras nas laterais). Nos portais de demonstração usa a versão em alta e sem
// carimbo (rota /imoveis/foto/:id/capa) e avisa em texto, fora da foto, que a imagem é ilustrativa.
const DEMONSTRACAO = /^(1|sim|true)$/i.test(String(process.env.PORTAL_DEMONSTRACAO || ''));
function fundo(foto) {
  const hd = HD.has(foto) ? `/portal-assets/signature/${foto}` : null;
  // Celular baixa a de 640 px (~40 KB) em vez da de 1920 (540 KB): era o que levava o topo a 16 s no Lighthouse móvel.
  // O fundo desfocado usa uma miniatura (o desfoque esconde a diferença) e não disputa banda com a foto.
  const src = hd ? `${hd}-1280.jpg` : `/imoveis/foto/${foto}/capa?v=4`;
  const desfoque = hd ? `${hd}-blur.jpg` : src;
  const extra = hd ? ` srcset="${hd}-640.jpg 640w, ${hd}-1280.jpg 1280w, ${hd}-1920.jpg 1920w, ${hd}-2560.jpg 2560w" sizes="100vw" width="2560" height="1507"` : ' width="1920" height="1280"';
  return `<div class="s-hero-fundo" aria-hidden="true"><img class="s-hero-desfoque" src="${desfoque}" alt="" decoding="async"><img class="s-hero-foto" src="${src}"${extra} alt="" fetchpriority="high" decoding="async">${DEMONSTRACAO ? '<span class="s-hero-aviso">Imagem ilustrativa</span>' : ''}</div>`;
}

const ehSignature = (im) => !!(im && im.origem !== 'radar-demo' && im.finalidade !== 'locacao' && im.valor && im.valor >= tenant.signatureLimite());
const RESIDENCIAIS = new Set(['Casa', 'Casa em condomínio', 'Sobrado', 'Chácara', 'Sítio', 'Fazenda', 'Apartamento', 'Cobertura', 'Flat']);
const residencia = (im) => RESIDENCIAIS.has(im.tipo);

/** As três formas de ver os imóveis, no topo de cada uma. */
function seletor(atual) {
  const v = [['vitrine', '/imoveis', 'Vitrine'], ['revista', '/imoveis/revista', 'Revista'], ['signature', '/imoveis/signature', 'Signature']];
  return `<nav class="p-versoes" aria-label="Formas de ver os imóveis">${v.map(([k, href, nome]) => `<a href="${href}"${k === atual ? ' aria-current="page"' : ''}${k === 'signature' ? ' class="p-versoes-sig"' : ''}>${nome}</a>`).join('')}</nav>`;
}

function specs(im) {
  const s = [];
  const area = im.area_util || im.area_total;
  if (area) s.push(metros(area));
  if (im.quartos) s.push(plural(im.quartos, 'quarto', 'quartos'));
  if (im.suites) s.push(plural(im.suites, 'suíte', 'suítes'));
  if (im.vagas) s.push(plural(im.vagas, 'vaga', 'vagas'));
  return s;
}

// ===================================================================== REVISTA
function destaque(x, n) {
  const { imovel: im, pagina: p } = x;
  return `<article class="r-dest${n % 2 ? ' r-dest-inv' : ''}" data-revelar>
<a class="r-dest-img" href="/imoveis/${p.slug}"><img src="${fotoUrl(p.capa.foto)}" alt="${esc(p.capa.alt)}" width="1280" height="853" loading="lazy" decoding="async"></a>
<div class="r-dest-t">
<h3><a href="/imoveis/${p.slug}">${esc(p.titulo)}</a></h3>
<p class="r-chapeu depois">${esc(im.tipo)} · ${esc(lugar(im))}</p>
<p class="r-dest-resumo">${esc(p.resumo)}</p>
<p class="r-dest-specs">${specs(im).map(esc).join('<span aria-hidden="true"> · </span>')}</p>
<p class="r-dest-preco">${im.valor ? esc(reais(im.valor)) : 'Valor sob consulta'}</p>
<a class="r-ler" href="/imoveis/${p.slug}">Conhecer o imóvel <span class="p-seta" aria-hidden="true"></span></a>
</div></article>`;
}

function capitulo(c, n, imoveis) {
  const [primeiro, ...outros] = imoveis;
  return `<section class="r-cap" id="${c.id}" aria-labelledby="${c.id}-t">
<header class="r-cap-cab" data-revelar>
<h2 id="${c.id}-t">${esc(c.titulo)}</h2>
<p class="r-chapeu depois">${esc(c.chapeu)}</p>
<p class="r-linha-fina">${esc(c.linhaFina)}</p>
</header>
<div class="r-ensaio" data-revelar>${c.paragrafos.map((t, i) => `<p${i === 0 ? ' class="r-capitular"' : ''}>${esc(t)}</p>`).join('')}</div>
<blockquote class="r-citacao" data-revelar><p>${esc(c.citacao)}</p></blockquote>
<div class="r-vitrine">
<p class="r-vitrine-t">${esc(c.vitrine)}</p>
${destaque(primeiro, n)}
${outros.length ? `<div class="p-grade r-grade">${outros.map((y) => cartao(y)).join('')}</div>` : ''}
</div>
</section>`;
}

function leituras(artigos) {
  if (!artigos.length) return '';
  return `<section class="r-sopro" aria-labelledby="sopro-t" data-revelar>
<h2 id="sopro-t">Leituras para a casa</h2>
<p class="r-chapeu depois">Do ${esc(cfg.BLOG_NOME)}</p>
<div class="r-sopro-grade">${artigos.map((a) => `<article class="r-art">
<a href="/blog/${esc(a.slug)}" class="r-art-img"><img src="${esc(require('../blog/capas').urlPublica(a.capa))}" alt="${esc((a.capa && a.capa.alt) || '')}" width="1600" height="900" loading="lazy" decoding="async"></a>
<h3><a href="/blog/${esc(a.slug)}">${esc(a.titulo)}</a></h3>
<p class="r-chapeu depois">${esc(nomeDaCategoria(a.categoria))}</p>
<p>${esc(cortar(a.resumo || '', 140))}</p>
<p class="r-art-meta">${esc(dataPorExtenso(a.publicadoEm))}${a.minutos ? `, ${a.minutos} min de leitura` : ''}</p>
</article>`).join('')}</div>
<a class="r-ler" href="/blog">Todos os textos do ${esc(cfg.BLOG_NOME)} <span class="p-seta" aria-hidden="true"></span></a>
</section>`;
}

function chamadaSignature() {
  const lim = tenant.signatureLimitePorExtenso();
  const valores = tenant.signatureOcultarValor()
    ? 'Os valores ficam com os membros do Clube Signature.'
    : 'Os valores aparecem em cada imóvel.';
  return `<section class="r-sig" aria-labelledby="r-sig-t" data-revelar>
<h2 id="r-sig-t">Para o que não se anuncia</h2>
<p class="r-sig-marca depois">${esc(CLIENTE)} <span>Signature</span></p>
<p>Uma seleção de imóveis de alto padrão acima de ${esc(lim)}, apresentadas com poucas fotos e muita intenção. ${esc(valores)}</p>
<a class="p-botao" href="/imoveis/signature">Conhecer a Signature</a>
</section>`;
}

function fotosRev(item, max = 6) {
  const ids = [];
  const visto = new Set();
  for (const id of (item.fotos || [])) {
    if (id == null || visto.has(String(id))) continue;
    visto.add(String(id));
    ids.push(id);
    if (ids.length >= max) break;
  }
  return ids;
}
function gradeFotos(item, { eager = false, max = 6 } = {}) {
  const ids = fotosRev(item, max);
  const alt = esc(item.titulo);
  const imgs = ids.map((id, i) => `<img src="${fotoUrl(id)}" alt="${alt}" width="1280" height="853" loading="${eager && i === 0 ? 'eager' : 'lazy'}" decoding="async"${eager && i === 0 ? ' fetchpriority="high"' : ''}>`);
  if (!imgs.length) return '';
  return `<div class="r2-fotos r2-fotos-${esc(item.layout || 'a')}"><a class="r2-hero" href="/imoveis/${esc(item.slug)}">${imgs[0]}</a>${imgs.slice(1).length ? `<div class="r2-minis">${imgs.slice(1).map((im, i) => `<a href="/imoveis/${esc(item.slug)}">${im}</a>`).join('')}</div>` : ''}</div>`;
}
function fichaRev(item) {
  const itens = (item.ficha || []).map((f) => `<li><span>${esc(f.rotulo)}</span><b>${esc(f.valor)}</b></li>`).join('');
  return itens ? `<ul class="r2-ficha">${itens}</ul>` : '';
}
function blocoImovel(item, { eager = false } = {}) {
  const selo = item.signature ? 'Signature' : (item.locacao ? 'Locação' : item.imovel.tipo);
  return `<article class="r2-im r2-im-${esc(item.layout || 'a')}${item.destaque ? ' r2-im-dest' : ''}" id="im-${esc(item.codigo.toLowerCase())}" data-revelar>
${gradeFotos(item, { eager, max: item.destaque ? 6 : 5 })}
<div class="r2-im-t">
<p class="r-chapeu depois">${esc(selo)} · ${esc(item.lugar)} · ${esc(item.codigo)}</p>
<h2><a href="/imoveis/${esc(item.slug)}">${esc(item.titulo)}</a></h2>
<p class="r2-preco">${esc(item.preco.texto)}</p>
<p class="r2-texto">${esc(item.texto)}</p>
${fichaRev(item)}
<a class="r-ler" href="/imoveis/${esc(item.slug)}">Ver a ficha completa <span class="p-seta" aria-hidden="true"></span></a>
</div></article>`;
}

function paginaRevista(req, lista, artigos = []) {
  const ed = montarEdicao(lista, artigos);
  const { edicao, capa, editorial, destaques, simples, imoveis, arquivo } = ed;
  const corpo = `
${seletor('revista')}
<header class="r-mastro">
  <h1>Revista <i>${esc(CLIENTE)}</i></h1>
  <p class="r-mastro-ed depois">${esc(edicao)}</p>
  <p class="r-mastro-l">Uma seleção da carteira, em Campinas e região: cada imóvel com a sua página, fotos e ficha.</p>
  <p class="r-mastro-acoes"><a class="p-botao r-baixar" href="/imoveis/revista.pdf" download="${esc(arquivo)}.pdf">Baixar revista em PDF</a></p>
</header>
${capa ? `<section class="r-capa" aria-label="Capa da edição">
  <a class="r-capa-img" href="/imoveis/${esc(capa.slug)}"><img src="${fotoUrl(capa.fotos[0])}" alt="${esc(capa.titulo)}" width="1280" height="853" fetchpriority="high" decoding="async"></a>
  <div class="r-capa-t">
    <p class="r-chapeu">Nesta edição</p>
    <ol class="r-indice">${destaques.map((d, i) => `<li><a href="#im-${esc(d.codigo.toLowerCase())}"><span>${String(i + 1).padStart(2, '0')}</span>${esc(d.titulo)}</a></li>`).join('')}<li><a href="#r2-colecao"><span>+</span>${simples.length} imóveis da coleção</a></li></ol>
    <p class="r-capa-cred">Na capa: <a href="/imoveis/${esc(capa.slug)}">${esc(capa.titulo)}</a></p>
  </div>
</section>` : ''}
<section class="r-carta r2-editorial" aria-labelledby="carta-t" data-revelar>
  <h2 id="carta-t">${esc(editorial.titulo)}</h2>
  ${(editorial.paragrafos || []).map((p) => `<p>${esc(p)}</p>`).join('')}
  <p class="r-carta-ass">Equipe ${esc(CLIENTE)}</p>
</section>
<section class="r2-dest-sec" aria-labelledby="r2-dest-t">
  <h2 id="r2-dest-t" class="r2-sec-t">Destaques da edição</h2>
  ${destaques.map((d, i) => blocoImovel(d, { eager: i === 0 })).join('\n')}
</section>
<section class="r2-colecao" id="r2-colecao" aria-labelledby="r2-col-t">
  <h2 id="r2-col-t" class="r2-sec-t">A coleção</h2>
  ${simples.map((d) => blocoImovel(d)).join('\n')}
</section>
<section class="r-carta" data-revelar>
  <div class="r-carta-acoes"><a class="p-botao" href="/imoveis">Ver todos os imóveis na vitrine</a><a class="p-botao sec" href="/imoveis/revista.pdf" download="${esc(arquivo)}.pdf">Baixar revista em PDF</a><a class="p-botao sec" href="/bairros">Guias dos bairros</a></div>
</section>`;

  const base = urlBase(req);
  const ld = [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Revista ${CLIENTE} · ${edicao}`, url: `${base}/imoveis/revista`,
    description: `A revista da ${CLIENTE}: uma seleção de imóveis à venda e para locação em Campinas e região, cada um com a sua página.`,
    mainEntity: { '@type': 'ItemList', itemListElement: imoveis.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/imoveis/${x.slug}`, name: x.titulo })) },
  }];
  const capaOg = capa && capa.fotos && capa.fotos[0] ? og.metaFotoPortal(capa.fotos[0]) : {};
  return casca(req, {
    titulo: `Revista ${CLIENTE} · casas, apartamentos e terrenos em Campinas`,
    descricao: `A revista da ${CLIENTE}: ${imoveis.length} imóveis selecionados em Campinas e região, cada um com fotos, ficha e um caminho para o anúncio.`,
    caminho: '/imoveis/revista', imagem: capaOg.caminho, imagemLargura: capaOg.largura, imagemAltura: capaOg.altura, imagemTipo: capaOg.tipo,
    ld, corpo, classe: 'p-vitrine p-revista p-revista-v2',
  });
}

// =================================================================== SIGNATURE
/** Os imóveis da seleção (todos os à venda acima do limite), do mais valioso para o menos. */
function selecao(imoveis) {
  return imoveis.filter(ehSignature).sort((a, b) => b.valor - a.valor).map((im) => {
    const c = SIGNATURE.curadoria[im.codigo] || {};
    const existe = new Set(im.fotos);
    let fotos = (c.fotos || []).filter(([id]) => existe.has(id)).map(([foto, legenda]) => ({ foto, legenda }));
    if (!fotos.length && (residencia(im) || !tenant.signatureOcultarValor())) fotos = (im.fotos || []).slice(0, 4).map((foto) => ({ foto, legenda: `${im.tipo} · ${im.bairro || im.cidade}` }));
    return {
      im, fotos,
      titulo: c.titulo || `${im.tipo}${im.bairro ? ` · ${im.bairro}` : ''}`,
      local: c.local || lugar(im),
      frase: c.frase || '',
      detalhes: c.detalhes || [],
      residencia: residencia(im),
      href: `/imoveis/signature/${im.codigo.toLowerCase()}`,
    };
  });
}

function numeros(im) {
  const n = [];
  if (im.area_util) n.push([metros(im.area_util), 'construídos']);
  if (im.area_total && im.area_total !== im.area_util) n.push([metros(im.area_total), im.area_util ? 'de terreno' : 'de área']);
  if (im.suites) n.push([im.suites, im.suites === 1 ? 'suíte' : 'suítes']);
  else if (im.quartos) n.push([im.quartos, im.quartos === 1 ? 'quarto' : 'quartos']);
  if (im.vagas) n.push([im.vagas, im.vagas === 1 ? 'vaga' : 'vagas']);
  return n;
}

function preco(s, membro) {
  if (membro || !tenant.signatureOcultarValor()) return `<p class="s-preco"><span>Valor</span>${s.im.valor ? esc(reais(s.im.valor)) : 'Sob consulta'}</p>`;
  return `<p class="s-preco s-preco-fechado"><span>Valor</span><a href="#clube">Reservado aos membros do Clube Signature</a></p>`;
}

function textosSignature() {
  const lim = tenant.signatureLimitePorExtenso();
  if (!tenant.signatureOcultarValor()) {
    return {
      linhaFina: `Uma seleção de imóveis de alto padrão acima de ${lim}, apresentados com a discrição que eles pedem. Os valores aparecem em cada imóvel.`,
      descricao: `${CLIENTE} Signature: imóveis de alto padrão acima de ${lim} em Campinas e região, com valores à vista.`,
      ativos: 'Terrenos e imóveis corporativos de grande porte, com valores à vista.',
    };
  }
  return {
    linhaFina: `Uma seleção reservada de propriedades acima de ${lim}, apresentadas com a discrição que elas pedem. Valores e visitas, só para membros do Clube Signature.`,
    descricao: `${CLIENTE} Signature: uma seleção reservada de residências acima de ${lim} em Campinas e região, com valores e visitas para membros do Clube Signature.`,
    ativos: 'Terrenos e imóveis corporativos de grande porte, apresentados apenas para membros e investidores. Fotos, documentos e estudos de viabilidade, em conversa reservada.',
  };
}

function formClube(codigo = '') {
  return `<form class="p-form s-form" data-clube novalidate>
  ${codigo ? `<input type="hidden" name="codigo" value="${esc(codigo)}">` : ''}
  <label class="p-armadilha" aria-hidden="true">Empresa<input name="empresa" tabindex="-1" autocomplete="off"></label>
  <label class="p-campo"><span>Nome</span><input name="nome" required autocomplete="name" maxlength="120"></label>
  <label class="p-campo"><span>WhatsApp ou telefone</span><input name="telefone" required inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(19) 99999-9999"></label>
  <label class="p-campo p-largo"><span>E-mail <i>(opcional)</i></span><input name="email" type="email" autocomplete="email" maxlength="120"></label>
  <label class="p-check p-largo"><input type="checkbox" name="aceite" value="1" required> Concordo que a ${esc(CLIENTE)} use estes dados só para falar comigo sobre imóveis. Posso pedir para sair a qualquer momento.</label>
  <button class="p-botao p-largo" type="submit">Entrar para o Clube Signature</button>
  <p class="p-form-msg p-largo" role="status" aria-live="polite" hidden></p>
</form>`;
}

function clube(membro, codigo = '') {
  const c = SIGNATURE.clube;
  return `<section class="s-clube" id="clube" aria-labelledby="clube-t">
<div class="s-clube-txt">
<h2 id="clube-t">${esc(c.titulo)}</h2>
<p class="s-sobre depois">Por convite</p>
${membro ? '<p>Você é membro do Clube Signature. Os valores aparecem em todas as residências da seleção, neste aparelho.</p><p>Para visitar uma residência, abra a página dela e escolha o melhor período: a ' + esc(CLIENTE) + ' confirma pessoalmente.</p>'
    : `<p>${esc(c.texto)}</p><ul class="s-beneficios">${c.beneficios.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`}
</div>
${membro ? '' : formClube(codigo)}
</section>`;
}

function paginaSignature(req, imoveis, membro) {
  const sel = selecao(imoveis);
  const casas = sel.filter((s) => s.residencia && s.fotos.length);
  const ativos = sel.filter((s) => !(s.residencia && s.fotos.length));
  const tx = textosSignature();
  const verValor = membro || !tenant.signatureOcultarValor();
  // A capa: a foto que a imobiliária escolheu (config 'signature_capa'); sem escolha, a padrão da edição.
  // Ela vale se a foto ainda pertence a uma residência da seleção (não precisa estar entre as 4 do cartão);
  // senão entra a primeira foto da primeira casa.
  let escolhida = SIGNATURE.capa;
  try { escolhida = Number(getConfig('signature_capa')) || SIGNATURE.capa; } catch { /* sem banco: fica a padrão */ }
  const nosCartoes = casas.flatMap((c) => c.fotos).find((f) => f.foto === escolhida);
  const noAcervo = casas.concat(ativos).find((c) => (c.im.fotos || []).includes(escolhida));
  const capa = nosCartoes || (noAcervo && { foto: escolhida, legenda: noAcervo.titulo }) || (casas[0] && casas[0].fotos[0]) || (ativos[0] && ativos[0].fotos[0]);
  const convite = tenant.signatureOcultarValor()
    ? (membro ? '<p class="s-status">Membro do Clube Signature</p>' : '<a class="s-convite" href="#clube">Solicitar acesso ao Clube</a>')
    : '';
  const corpo = `
${seletor('signature')}
<section class="s-hero">
  ${capa ? fundo(capa.foto) : ''}
  <div class="s-hero-txt">
    <h1>${esc(SIGNATURE.titulo)}</h1>
    <p class="s-marca depois">${esc(CLIENTE)} <span>Signature</span></p>
    <p class="s-hero-l">${esc(tx.linhaFina)}</p>
    ${convite}
  </div>
</section>
<section class="s-manifesto" data-revelar>${SIGNATURE.manifesto.map((t) => `<p>${esc(t)}</p>`).join('')}</section>
${casas.length ? `<section class="s-residencias" aria-label="Residências da seleção">
${casas.map((s, i) => `<article class="s-res${i % 2 ? ' s-res-inv' : ''}" data-revelar>
  <a class="s-res-fotos s-res-fotos-${Math.min(s.fotos.length, 3)}" href="${s.href}" aria-label="${esc(s.titulo)}">${s.fotos.slice(0, 3).map((f, k) => `<img src="${fotoUrl(f.foto)}" alt="${esc(f.legenda)}" width="1280" height="853" loading="${i === 0 && k === 0 ? 'eager' : 'lazy'}" decoding="async">`).join('')}</a>
  <div class="s-res-t">
    <h2><a href="${s.href}">${esc(s.titulo)}</a></h2>
    <p class="s-sobre depois">${esc(s.local)}</p>
    ${s.frase ? `<p class="s-frase">${esc(s.frase)}</p>` : ''}
    <p class="s-specs">${numeros(s.im).map(([v, r]) => `${esc(v)} ${esc(r)}`).join('<span aria-hidden="true"> · </span>')}</p>
    ${preco(s, verValor)}
    <a class="s-ler" href="${s.href}">Conhecer a residência <span class="p-seta" aria-hidden="true"></span></a>
  </div>
</article>`).join('')}
</section>` : '<p class="s-vazio">A seleção Signature está sendo preparada.</p>'}
${ativos.length ? `<section class="s-ativos" aria-labelledby="ativos-t" data-revelar>
  <h2 id="ativos-t">Áreas e ativos</h2>
  <p class="s-sobre depois">Patrimônio Signature</p>
  <p class="s-ativos-l">${esc(tx.ativos)}</p>
  <div class="s-ativos-grade">${ativos.map((s) => `<article class="s-ativo">
    ${s.fotos.length ? `<a class="s-ativo-img" href="${s.href}"><img src="${fotoUrl(s.fotos[0].foto)}" alt="${esc(s.titulo)}" width="1280" height="853" loading="lazy" decoding="async"></a>` : ''}
    <h3>${esc(s.titulo)}</h3>
    <p class="s-sobre depois">${esc(s.im.tipo)} · ${esc(s.local)}</p>
    <p class="s-ativo-area">${esc(metros(s.im.area_total || s.im.area_util) || '')}</p>
    ${s.frase ? `<p>${esc(s.frase)}</p>` : ''}
    ${preco(s, verValor)}
    <a class="s-ler" href="${s.href}">Detalhes <span class="p-seta" aria-hidden="true"></span></a>
  </article>`).join('')}</div>
</section>` : ''}
${tenant.signatureOcultarValor() ? clube(membro) : ''}`;
  const capaSig = capa && capa.foto ? (HD.has(capa.foto) ? { caminho: `/portal-assets/signature/${capa.foto}-1280.jpg`, largura: 1280, altura: 853, tipo: 'image/jpeg' } : og.metaFotoPortal(capa.foto)) : {};
  return casca(req, {
    titulo: `${CLIENTE} Signature · imóveis de alto padrão`,
    descricao: tx.descricao,
    caminho: '/imoveis/signature', imagem: capaSig.caminho, imagemLargura: capaSig.largura, imagemAltura: capaSig.altura, imagemTipo: capaSig.tipo,
    corpo, classe: 'p-sig',
  });
}

function paginaSignatureImovel(req, imoveis, codigo, membro) {
  const s = selecao(imoveis).find((x) => x.im.codigo === String(codigo).toUpperCase());
  if (!s) return null;
  const verValor = membro || !tenant.signatureOcultarValor();
  const { im } = s;
  const [primeira, ...resto] = s.fotos;
  const pares = [];
  for (let i = 0; i < resto.length; i += 3) pares.push(resto.slice(i, i + 3));
  const corpo = `
${seletor('signature')}
<nav class="p-trilha s-trilha" aria-label="Você está em"><a href="/imoveis/signature">${esc(CLIENTE)} Signature</a> <span aria-hidden="true">›</span> <span>${esc(s.titulo)}</span></nav>
<section class="s-hero s-hero-im">
  ${primeira ? fundo(primeira.foto) : ''}
  <div class="s-hero-txt">
    <h1>${esc(s.titulo)}</h1>
    <p class="s-sobre depois">${esc(im.tipo)} · ${esc(s.local)} · ${esc(CLIENTE)} Signature</p>
    ${s.frase ? `<p class="s-hero-l">${esc(s.frase)}</p>` : ''}
  </div>
</section>
${primeira ? `<p class="s-legenda-capa">${esc(primeira.legenda)}</p>` : ''}
<div class="s-im-corpo">
  <section class="s-im-ficha" data-revelar>
    <ul class="s-numeros">${numeros(im).map(([v, r]) => `<li><b>${esc(v)}</b><span>${esc(r)}</span></li>`).join('')}</ul>
    ${s.detalhes.length ? `<h2>Detalhes que fazem a diferença</h2><ul class="s-detalhes">${s.detalhes.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
  </section>
  <aside class="s-im-lado">
    ${preco(s, verValor)}
    <p class="s-cod">Cód. ${esc(im.codigo)}</p>
    ${verValor ? '<a class="p-botao" href="#contato" data-contato="visita">Agendar visita privada</a>' : '<a class="p-botao" href="#clube">Solicitar acesso</a>'}
  </aside>
</div>
${pares.length ? `<section class="s-galeria" aria-label="Fotos" data-galeria='${esc(JSON.stringify(s.fotos.map((f) => ({ src: fotoUrl(f.foto), legenda: f.legenda }))))}'>
${pares.map((g) => `<div class="s-galeria-l s-galeria-${g.length}" data-revelar>${g.map((f) => `<figure><button type="button" data-ver="${f.foto}" aria-label="Ampliar: ${esc(f.legenda)}"><img src="${fotoUrl(f.foto)}" alt="${esc(f.legenda)}" width="1280" height="853" loading="lazy" decoding="async"></button><figcaption>${esc(f.legenda)}</figcaption></figure>`).join('')}</div>`).join('')}
</section>` : ''}
<p class="s-mais">As demais fotos, a planta e a documentação são apresentadas pessoalmente, na visita.</p>
${verValor ? `<section class="p-contato s-contato" id="contato" aria-labelledby="contato-t">
<div class="p-contato-txt"><h2 id="contato-t">Visita privada</h2><p>Escolha o melhor período. A ${esc(CLIENTE)} confirma o dia e o horário pessoalmente, com toda a discrição.</p></div>
<form class="p-form" data-interesse novalidate>
  <input type="hidden" name="codigo" value="${esc(im.codigo)}">
  <label class="p-armadilha" aria-hidden="true">Empresa<input name="empresa" tabindex="-1" autocomplete="off"></label>
  <label class="p-campo"><span>Nome</span><input name="nome" required autocomplete="name" maxlength="120"></label>
  <label class="p-campo"><span>WhatsApp ou telefone</span><input name="telefone" required inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(19) 99999-9999"></label>
  <label class="p-campo p-largo"><span>Mensagem <i>(opcional)</i></span><textarea name="mensagem" rows="2" maxlength="1000">Visita privada · ${esc(CLIENTE)} Signature · ${esc(s.titulo)}</textarea></label>
  <label class="p-check p-largo" hidden><input type="checkbox" name="visita" value="1" data-visita checked> Visita</label>
  <div class="p-largo p-visita" data-visita-campos>
    <label class="p-campo"><span>Melhor dia</span><input type="date" name="dia"></label>
    <label class="p-campo"><span>Período</span><select name="periodo"><option value="">Tanto faz</option><option>Manhã</option><option>Tarde</option><option>Fim de semana</option></select></label>
  </div>
  <label class="p-check p-largo"><input type="checkbox" name="aceite" value="1" required> Concordo que a ${esc(CLIENTE)} use estes dados só para falar comigo sobre imóveis.</label>
  <button class="p-botao p-largo" type="submit">Pedir a visita</button>
  <p class="p-form-msg p-largo" role="status" aria-live="polite" hidden></p>
</form></section>` : clube(false, im.codigo)}
<p class="s-voltar"><a class="s-ler" href="/imoveis/signature"><span aria-hidden="true">←</span> Toda a seleção Signature</a></p>`;
  const ocultar = !verValor;
  const social = og.socialDeImovel(ocultar ? { ...im, valor: 0, valor_locacao: 0 } : im, { ocultarValor: ocultar });
  const capaIm = primeira ? og.metaFotoPortal(primeira.foto) : {};
  return casca(req, {
    titulo: `${s.titulo} · ${CLIENTE} Signature`,
    ogTitulo: social.titulo || `${s.titulo} · ${CLIENTE} Signature`,
    descricao: social.descricao || `${s.titulo}. ${s.frase}`.trim(),
    caminho: s.href, imagem: capaIm.caminho, imagemLargura: capaIm.largura, imagemAltura: capaIm.altura, imagemTipo: capaIm.tipo,
    corpo, classe: 'p-sig p-sig-im', semIndice: true,
  });
}

module.exports = { paginaRevista, paginaSignature, paginaSignatureImovel, selecao, ehSignature, seletor };
