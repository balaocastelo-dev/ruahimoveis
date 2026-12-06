// A pagina inicial do portal -- segunda versao.
//
// A primeira abria com o painel da Caixa e empurrava a busca para baixo, com o
// argumento de que ninguem procura no vazio. O Thiago pediu o contrario, e esta
// certo: a lista da Caixa e um produto a parte e ja tem pagina propria; quem
// chega numa casa de alto padrao quer dizer onde quer morar, nao receber um
// leilao na cara.
//
// O desenho gasta ousadia num lugar so: a pergunta. Ela e o campo de busca sao
// a mesma coisa -- mesma serifa, tamanho de manchete, um fio dourado por baixo.
// Nao ha caixa de filtro com cinco cortinas: isso e cara de portal de anuncio.
// Os refinamentos ficam miudos sob o fio. O resto da pagina e fio, espaco e
// silencio: nenhum cartao com sombra, nenhuma foto de banco de imagem.
//
// O fundo da abertura nao e preto: e verde-tinta. Campinas e cidade de arvore, e
// ouro sobre verde e mais esta casa do que ouro sobre creme, que e o que todo
// site de alto padrao faz.

const cfg = require('../config');
const tenant = require('../tenant');
const C = require('./caixa');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLIENTE = cfg.CLIENTE_NOME;
const TEL = String(process.env.WHATSAPP_CLIENTE || '').replace(/\D/g, '');
const telBonito = (n) => (n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n);
const num = (n) => Number(n || 0).toLocaleString('pt-BR');

/** A chave do negocio. E a primeira decisao de quem chega: comprar ou alugar.
 *  Dois links, nao um seletor: o estado fica no endereco, da para mandar o link
 *  de locacao para alguem, e funciona sem JavaScript. */
function chave(q = {}) {
  const atual = q.negocio === 'locacao' ? 'locacao' : 'venda';
  const resto = Object.entries(q)
    .filter(([k, v]) => k !== 'negocio' && k !== 'pagina' && v)
    .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('');
  const um = (valor, rotulo) => `<a class="v-chave-op${atual === valor ? ' v-chave-on' : ''}"
      href="/imoveis?negocio=${valor}${resto}"${atual === valor ? ' aria-current="true"' : ''}>${rotulo}</a>`;
  return `<nav class="v-chave" aria-label="Comprar ou alugar">
    ${um('venda', 'Comprar')}${um('locacao', 'Alugar')}
  </nav>`;
}

function fotoDoHero(fundo) {
  if (!fundo || !fundo.src || !String(fundo.src).startsWith('/temas/')) return '';
  const webp = fundo.webp || '';
  const media = fundo.webpSempre ? '' : ' media="(min-width: 1400px) and (min-resolution: 1.25dppx), (min-width: 2000px)"';
  return `<div class="v-abrir-foto" aria-hidden="true"><picture>
    ${webp ? `<source type="image/webp" srcset="${esc(webp)}"${media}>` : ''}
    <img src="${esc(fundo.src)}"${fundo.srcsetJpeg || fundo.srcset ? ` srcset="${esc(fundo.srcsetJpeg || fundo.srcset)}"` : ''} sizes="100vw" alt="" width="${fundo.largura || 3840}" height="${fundo.altura || 2160}" fetchpriority="high" decoding="async">
  </picture></div>`;
}

/** A pergunta. O unico elemento grande da pagina: titulo e campo sao a mesma voz. */
function pergunta(f, conhece, fundo) {
  const { q = {}, grupos = [], bairros = [], faixas = [], reais } = f || {};
  const sel = (v, atual) => (String(v) === String(atual || '') ? ' selected' : '');
  const tipo = grupos.map((g) => `<option value="${esc(g.slug)}"${sel(g.slug, q.tipo)}>${esc(g.nome)}</option>`).join('');
  const bai = bairros.map(([b, n]) => `<option value="${esc(b)}"${sel(b, q.bairro)}>${esc(b)} (${n})</option>`).join('');
  const qua = [1, 2, 3, 4].map((n) => `<option value="${n}"${sel(n, q.quartos)}>${n} ou mais</option>`).join('');
  const ate = (faixas || []).map((v) => `<option value="${v}"${sel(v, q.ate)}>${esc(reais ? reais(v) : v)}</option>`).join('');

  const sabe = [];
  if (conhece && conhece.condominios) sabe.push(`${num(conhece.condominios)} condomínios`);
  if (conhece && conhece.bairros) sabe.push(`${num(conhece.bairros)} bairros`);

  return `<section class="v-abrir">
  ${fotoDoHero(fundo)}
  <div class="v-abrir-dentro">
    ${chave(q)}
    <h1 class="v-titulo">Onde você quer morar?</h1>
    <form class="v-busca" method="get" action="/imoveis" role="search">
      <input type="hidden" name="negocio" value="${esc(q.negocio === 'locacao' ? 'locacao' : 'venda')}">
      <div class="v-linha-busca">
        <label class="v-campo">
          <span class="oculto">Bairro, condomínio ou código do imóvel</span>
          <input type="search" name="q" value="${esc(q.q || '')}" placeholder="Cambuí, Sensia Parque Prado, AP-1042" autocomplete="off" enterkeyhint="search" spellcheck="false">
        </label>
        <button class="v-ir" type="submit">Procurar</button>
      </div>
      <div class="v-refino">
        <label><span>Tipo</span><select name="tipo"><option value="">Todos</option>${tipo}</select></label>
        <label><span>Bairro</span><select name="bairro"><option value="">Todos</option>${bai}</select></label>
        <label><span>Quartos</span><select name="quartos"><option value="">Qualquer</option>${qua}</select></label>
        <label><span>Até</span><select name="ate"><option value="">Qualquer valor</option>${ate}</select></label>
      </div>
    </form>
    ${sabe.length ? `<p class="v-sabe">${esc(sabe.join(' e '))} de Campinas e região, levantados um a um.</p>` : ''}
  </div>
</section>`;
}
/** O que a busca achou fora da carteira: bairro que a casa escreveu, predio que
 *  ela mapeou. E o que faz a busca valer alguma coisa enquanto a carteira enche. */
function alem(a) {
  if (!a) return '';
  const bs = a.bairros || [], cs = a.condominios || [];
  if (!bs.length && !cs.length) return '';
  const bloco = (titulo, itens) => itens.length ? `<div class="v-alem-bloco">
      <h3>${esc(titulo)}</h3>
      <ul class="v-alem-lista">${itens.join('')}</ul>
    </div>` : '';

  const lb = bs.slice(0, 6).map((b) => `<li><a href="/bairros/${esc(b.slug)}">
      <b>${esc(b.nome)}</b><span>${esc(b.resumo || 'Guia do bairro')}</span></a></li>`);
  const lc = cs.slice(0, 8).map((c) => `<li><a href="/condominio-3d.html?id=${esc(c.id)}">
      <b>${esc(c.nome)}</b><span>${esc([c.bairro, c.cidade].filter(Boolean).join(' · ') || 'Campinas')}</span></a></li>`);

  return `<section class="v-alem">
    <p class="v-alem-nota">Na carteira não há nada com esse nome ainda — mas a casa conhece estes:</p>
    ${bloco('Bairros', lb)}
    ${bloco('Prédios e condomínios', lc)}
  </section>`;
}

/** A faixa da Caixa. A lista inteira mora em /oportunidades: aqui fica so a porta. */
function faixaCaixa(oc) {
  if (!tenant.moduloCaixaLigado() || !oc || !oc.total) return '';
  const n = [['à venda na região', num(oc.total)]];
  if (oc.maiorDesconto > 0) n.push(['maior abatimento', C.pct(oc.maiorDesconto)]);
  if (oc.financiam > 0) n.push(['aceitam financiamento', num(oc.financiam)]);
  const nums = n.map(([rotulo, valor]) => `<div><dd>${esc(valor)}</dd><dt>${esc(rotulo)}</dt></div>`).join('');

  return `<section class="v-caixa">
    <div class="v-caixa-dizer">
      <h2>Imóveis que a Caixa retomou</h2>
      <p>Uma lista à parte, que muda todo dia e tem prazo para acabar. A casa lê o
      edital, confere dívida e ocupação, e diz se vale o lance — ou se é melhor
      deixar passar. O preço é o da Caixa; a assessoria aparece separada.</p>
      <a class="v-caixa-ir" href="/oportunidades">Ver a lista da região</a>
    </div>
    <dl class="v-caixa-n">${nums}</dl>
  </section>`;
}

/** Os bairros que a casa escreveu. Conhecimento da cidade e o que ela tem de proprio. */
function faixaBairros(lista) {
  if (!lista || !lista.length) return '';
  const itens = lista.slice(0, 6).map((b) => `<a class="v-bairro" href="/bairros/${esc(b.slug)}">
      <b>${esc(b.nome)}</b>
      ${b.resumo ? `<span>${esc(b.resumo)}</span>` : ''}
    </a>`).join('');
  return `<section class="v-bairros">
    <div class="v-cab">
      <h2>Os bairros, por dentro</h2>
      <a class="v-mais" href="/bairros">Todos os bairros</a>
    </div>
    <p class="v-cab-l">O que se ouve da rua, o que custa o metro quadrado, onde ficam escola,
    mercado e parque. Escrito bairro a bairro, não copiado de portal.</p>
    <div class="v-bairros-grade">${itens}</div>
  </section>`;
}
/** As ultimas do blog. A capa é sempre um endereço deste site (/blog/capa/…). */
function faixaBlog(posts, cortar) {
  if (!posts || !posts.length) return '';
  const { urlPublica } = require('../blog/capas');
  const itens = posts.slice(0, 3).map((p) => `<a class="v-post" href="/blog/${esc(p.slug)}">
      <img src="${esc(urlPublica(p.capa))}" alt="" loading="lazy" decoding="async">
      <h3>${esc(p.titulo)}</h3>
      ${p.resumo ? `<p>${esc(cortar ? cortar(p.resumo, 120) : p.resumo)}</p>` : ''}
    </a>`).join('');
  return `<section class="v-blog">
    <div class="v-cab"><h2>Do blog</h2><a class="v-mais" href="/blog">Todas as matérias</a></div>
    <div class="v-blog-grade">${itens}</div>
  </section>`;
}

/** A carteira propria: o resultado da busca, ou o estado honesto de quando nao ha nada. */
function carteira({ achados, daPagina, pagina, paginas, filtrado, proprios, q, ferramentas, alemDaCasa, negocio = 'venda' }) {
  const { cartao, link } = ferramentas;

  if (daPagina && daPagina.length) {
    const nav = paginas > 1 ? `<nav class="v-paginas" aria-label="Páginas">
        ${pagina > 1 ? `<a href="${esc(link(pagina - 1))}" rel="prev">Anterior</a>` : ''}
        <span>Página ${pagina} de ${paginas}</span>
        ${pagina < paginas ? `<a href="${esc(link(pagina + 1))}" rel="next">Próxima</a>` : ''}
      </nav>` : '';
    return `<section class="v-carteira" id="resultado">
      <div class="v-cab">
        <h2>${num(achados.length)} ${achados.length === 1 ? 'imóvel' : 'imóveis'} ${negocio === 'locacao' ? 'para alugar' : 'à venda'}</h2>
        ${filtrado ? '<a class="v-mais" href="/imoveis">Limpar a busca</a>' : ''}
      </div>
      <div class="p-grade">${daPagina.map((x) => cartao(x)).join('')}</div>
      ${nav}
    </section>`;
  }

  if (filtrado) {
    return `<section class="v-carteira" id="resultado">
      <div class="v-cab"><h2>Nada na carteira com esse pedido</h2><a class="v-mais" href="/imoveis">Limpar a busca</a></div>
      ${alem(alemDaCasa)}
    </section>`;
  }

  // SEM-LOCACAO: a chave existe desde o primeiro dia, a carteira de aluguel nao.
  // Pagina muda seria pior do que dizer que ainda nao tem.
  if (negocio === 'locacao') {
    return `<section class="v-carteira" id="resultado">
      <div class="v-cab"><h2>Ainda não há imóvel para alugar</h2>
        <a class="v-mais" href="/imoveis?negocio=venda">Ver os que estão à venda</a></div>
      <p class="v-carteira-l">A casa começou pela venda. A locação entra quando houver imóvel que valha a pena
      administrar &mdash; e não antes, porque alugar mal é pior para o proprietário do que não alugar.</p>
      <p class="v-carteira-acao">Tem imóvel para alugar e quer conversar?
      <a href="tel:+55${esc(TEL)}">${esc(telBonito(TEL))}</a></p>
    </section>`;
  }

  if (!proprios) {
    return `<section class="v-carteira" id="resultado">
      <div class="v-cab"><h2>A carteira está sendo montada</h2></div>
      <p class="v-carteira-l">Esta casa é de um corretor só, e cada imóvel entra aqui depois de visitado,
      fotografado e com a documentação conferida — não por importação de anúncio alheio. Enquanto a
      carteira enche, o que ela tem de próprio é o que sabe da cidade: os bairros escritos um a um e a
      base de prédios de Campinas, cada um com a vista do andar em 3D.</p>
      <p class="v-carteira-acao">Tem imóvel para vender ou alugar?
      <a href="tel:+55${esc(TEL)}">${esc(telBonito(TEL))}</a> — falo direto, sem atendente.</p>
    </section>`;
  }
  return '';
}

/** A abertura em faixas: uma vitrine por tipo (casas, apartamentos, comerciais, terrenos), com os melhores primeiro. */
const VISIVEIS = 8; // os demais já estão no HTML (para o Google), escondidos até o "Mostrar mais"
function faixasDaAbertura(faixas, ferramentas, negocio = 'venda') {
  if (!faixas || !faixas.length) return '';
  const { cartao } = ferramentas;
  const loc = negocio === 'locacao';
  const qs = loc ? 'negocio=locacao&' : '';
  const nav = faixas.map((f) => `<a href="#faixa-${esc(f.slug)}"><b>${esc(f.nome)}</b><span>${num(f.total)}</span></a>`).join('');
  const secoes = faixas.map((f, n) => {
    const cartoes = f.itens.map((x, i) => {
      const c = cartao(x);
      return i < VISIVEIS ? c : c.replace('<article class="p-cartao"', '<article class="p-cartao v-extra" hidden');
    }).join('');
    const mais = f.itens.length - VISIVEIS;
    const recorte = f.total > f.itens.length ? `Uma seleção de ${num(f.itens.length)} entre ${num(f.total)}.` : `${num(f.itens.length)} ${f.itens.length === 1 ? 'imóvel' : 'imóveis'}.`;
    return `<section class="v-faixa" id="faixa-${esc(f.slug)}" aria-labelledby="faixa-${esc(f.slug)}-t">
      <div class="v-faixa-cab">
        <div>
          <p class="v-faixa-ord">${String(n + 1).padStart(2, '0')} · ${esc(f.nome)}</p>
          <h2 id="faixa-${esc(f.slug)}-t">${esc(f.titulo)}</h2>
          <p class="v-cab-l">${esc(f.chamada)} ${recorte}</p>
        </div>
        <a class="v-mais v-faixa-todos" href="/imoveis?${qs}tipo=${esc(f.slug)}#resultado">Ver todos os ${num(f.total)}</a>
      </div>
      <div class="p-grade v-faixa-grade">${cartoes}</div>
      ${mais > 0 ? `<p class="v-faixa-rodape"><button type="button" class="p-botao sec v-faixa-mais" data-faixa-mais="12" data-resto="${mais}">Mostrar mais ${mais > 12 ? 12 : mais}</button>
        <a class="v-mais" href="/imoveis?${qs}tipo=${esc(f.slug)}#resultado">Ver todos os ${num(f.total)}</a></p>` : ''}
    </section>`;
  }).join('\n');
  const total = faixas.reduce((s, f) => s + f.total, 0);
  const quantas = { 2: 'duas', 3: 'três', 4: 'quatro' }[faixas.length];
  const oferta = loc ? 'para alugar' : 'à venda';
  const cabeca = quantas ? `${num(total)} imóveis ${oferta}, em ${quantas} vitrines` : `${num(total)} ${total === 1 ? 'imóvel' : 'imóveis'} ${oferta}`;
  return `<section class="v-faixas-intro" id="resultado">
      <div class="v-cab"><h2>${cabeca}</h2>
        <a class="v-mais" href="/imoveis?${qs}ordem=menor-valor">Ver a lista completa, do menor valor ao maior</a></div>
      <nav class="v-faixas-nav v-faixas-nav-${faixas.length}" aria-label="Ir para um tipo de imóvel">${nav}</nav>
    </section>
    ${secoes}`;
}

function corpo(d) {
  const { oc = {}, doBlog = [], proprios = 0, achados = [], daPagina = [], paginas = 1, pagina = 1,
    filtrado = false, q = {}, ferramentas = {}, conhece = {}, bairrosGuia = [], alemDaCasa = null,
    negocio = 'venda' } = d;
  return [
    pergunta(ferramentas.filtros, conhece, d.fundo),
    d.faixas && d.faixas.length ? faixasDaAbertura(d.faixas, ferramentas, negocio) : carteira({ achados, daPagina, pagina, paginas, filtrado, proprios, q, ferramentas, alemDaCasa, negocio }),
    filtrado ? '' : faixaBairros(bairrosGuia),
    filtrado ? '' : faixaCaixa(oc),
    filtrado ? '' : faixaBlog(doBlog, ferramentas.cortar),
  ].filter(Boolean).join('\n');
}

module.exports = { corpo, pergunta, filtros: pergunta };