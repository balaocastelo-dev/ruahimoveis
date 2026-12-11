// Condomínios · o índice público (/condominios): foto do dia no topo, busca, os condomínios onde a imobiliária
// tem imóvel no ar (com foto, contagem e faixa de preço) e o diretório A–Z de todos os condomínios com nome.
//
// Ligação imóvel → condomínio: o banco não tem condominio_id preenchido na carteira, então a ligação é feita aqui,
// em memória e só para leitura, com duas provas juntas: o ponto do imóvel fica a até 80 m do condomínio E a
// descrição/título do imóvel cita o nome próprio do condomínio. Nome genérico, nome com número, nome que é
// endereço ("Edifício na Rua X, 123") ou que é nome de bairro não liga nada. Nada de rua e número na página.
const { all } = require('../db');
const G = require('./geo');
const paginas = require('../portal/paginas');
const { fundoAgora } = require('../portal/fundos');
const { CLIENTE_NOME: CLIENTE } = require('../config');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const SLUG = /^[a-z0-9][a-z0-9-]{1,90}$/;
// nome que é endereço: "Edifício na Rua …", "… no Largo …"
const ENDERECO = /\b(NA|NO) (RUA|R|AVENIDA|AV|ALAMEDA|AL|TRAVESSA|TV|PRACA|LARGO|ESTRADA|RODOVIA|ROD)\b/;
const RAIO_M = 80;
// fichas com dado ruim conhecido (ex.: "33 quartos") ficam fora da contagem
const FICHAS_RUINS = new Set(['CA000195', 'CA000196', 'CA000197', 'CA000198']);
// ambientes que mostram o condomínio (fachada e área comum) antes da sala do apartamento
const AMB_CONDOMINIO = ['fachada', 'condominio', 'lazer', 'piscina', 'jardim', 'vista'];

const VERSAO = (() => {
  try {
    const fs = require('fs'), p = require('path'), h = require('crypto').createHash('sha1');
    for (const f of ['condominios.css', 'condominios.js']) h.update(fs.readFileSync(p.join(__dirname, '..', '..', 'public', 'portal-assets', f)));
    return h.digest('hex').slice(0, 10);
  } catch { return String(Date.now()); }
})();

/** Nome que pode aparecer no índice: tem nome próprio (não é "sem nome") e não é um endereço. */
const temNome = (c) => !Number(c.sem_nome) && c.nome && !ENDERECO.test(G.chave(c.nome)) && !/^edif[ií]cio na /i.test(c.nome);

function listarIndice() {
  return all(`SELECT id, nome, slug, bairro, tipo, andares, torres, unidades, ano_construcao, lat, lon, sem_nome
    FROM condominios
    WHERE slug IS NOT NULL AND slug <> '' AND lat IS NOT NULL AND coalesce(tipo,'') <> 'comercial'`)
    .filter((c) => SLUG.test(c.slug) && temNome(c));
}

// ------------------------------------------------------------------ ligação imóvel → condomínio
let cache = null; // { quando, chave, valor }
function ligar(noAr, conds) {
  const chave = noAr.length + ':' + conds.length + ':' + (noAr[0] ? noAr[0].imovel.versao : '');
  if (cache && cache.chave === chave && Date.now() - cache.quando < 10 * 60e3) return cache.valor;
  const bairros = new Set(conds.map((c) => G.nucleo(c.bairro || '')).filter(Boolean));
  const ehBairro = (n) => bairros.has(n) || bairros.has(`JARDIM ${n}`) || bairros.has(`VILA ${n}`) || bairros.has(`PARQUE ${n}`);
  const grade = new Map();
  const cel = (la, lo) => `${Math.round(la * 1000)}|${Math.round(lo * 1000)}`;
  for (const c of conds) {
    if (/\d/.test(c.nome)) continue;
    const nu = G.nucleo(c.nome);
    if (nu.replace(/ /g, '').length < 5 || /CAMPINAS|PAULO/.test(nu) || ehBairro(nu)) continue;
    const k = cel(c.lat, c.lon);
    if (!grade.has(k)) grade.set(k, []);
    grade.get(k).push({ c, nu });
  }
  const pontos = new Map(all(`SELECT id, lat, lon FROM imoveis WHERE ${require('../portal/publicado').where('imoveis')} AND lat IS NOT NULL AND lon IS NOT NULL`).map((r) => [Number(r.id), r]));
  const porCond = new Map();
  for (const x of noAr) {
    const im = x.imovel;
    if (!im || FICHAS_RUINS.has(im.codigo) || (Number(im.quartos) || 0) > 10 || im.origem === 'radar-demo') continue;
    const pt = pontos.get(Number(im.id));
    if (!pt) continue;
    const la = Number(pt.lat), lo = Number(pt.lon);
    if (!la || !lo) continue;
    const texto = ` ${G.chave(`${im.descricao || ''} ${x.pagina.titulo || ''} ${x.pagina.resumo || ''}`)} `;
    const cand = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const y of grade.get(`${Math.round(la * 1000) + i}|${Math.round(lo * 1000) + j}`) || []) {
        if (G.distancia(la, lo, y.c.lat, y.c.lon) <= RAIO_M && texto.includes(` ${y.nu} `)) cand.push(y);
      }
    }
    if (!cand.length) continue;
    cand.sort((a, b) => b.nu.length - a.nu.length);
    if (cand.length > 1 && cand[0].nu.length === cand[1].nu.length && cand[0].c.id !== cand[1].c.id) continue; // empate: não arrisca
    const id = cand[0].c.id;
    if (!porCond.has(id)) porCond.set(id, []);
    porCond.get(id).push(x);
  }
  cache = { quando: Date.now(), chave, valor: porCond };
  return porCond;
}

/** Os imóveis no ar ligados a um condomínio (para a página do condomínio). */
async function imoveisDoCondominio(c) {
  try {
    const noAr = await require('../portal/fonte').noAr();
    return ligar(noAr, listarIndice()).get(c.id) || [];
  } catch { return []; }
}

// ------------------------------------------------------------------ números
const ehLocacao = (im) => String(im.finalidade || '') === 'locacao';
function curto(v) {
  if (!v) return null;
  if (v >= 1e6) return `R$ ${(Math.round(v / 1e5) / 10).toLocaleString('pt-BR')} mi`;
  if (v >= 1e3) return `R$ ${Math.round(v / 1e3).toLocaleString('pt-BR')} mil`;
  return `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
}
const faixa = (vals, sufixo = '') => {
  const v = vals.filter((n) => n > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const a = curto(v[0]), b = curto(v[v.length - 1]);
  return (a === b ? a : `${a} a ${b}`) + sufixo;
};
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function resumoDe(itens) {
  const venda = itens.filter((x) => !ehLocacao(x.imovel));
  const loc = itens.filter((x) => ehLocacao(x.imovel));
  const visiveis = venda.filter((x) => !paginas.reservado(x.imovel));
  const reservados = venda.length - visiveis.length;
  // foto: a de fachada ou área comum, se alguma página escrita marcou; senão a capa do imóvel mais novo
  let foto = null, alt = '';
  for (const x of itens) {
    const g = ((x.pagina && x.pagina.galeria) || []).find((f) => AMB_CONDOMINIO.includes(f.ambiente));
    if (g) { foto = g.foto; alt = g.legenda || ''; break; }
  }
  if (foto == null) {
    const x = itens.find((y) => y.pagina && y.pagina.capa && y.pagina.capa.foto != null) || itens.find((y) => (y.imovel.fotos || []).length);
    if (x) { foto = (x.pagina.capa && x.pagina.capa.foto) ?? x.imovel.fotos[0]; alt = (x.pagina.capa && x.pagina.capa.alt) || x.pagina.titulo || ''; }
  }
  return {
    venda: venda.length, locacao: loc.length,
    precoVenda: faixa(visiveis.map((x) => x.imovel.valor)),
    precoLoc: faixa(loc.map((x) => x.imovel.valor_locacao), '/mês'),
    reservados, foto, alt,
  };
}

// ------------------------------------------------------------------ apresentação
const TIPOS = { vertical: 'Prédio residencial', horizontal: 'Condomínio de casas' };
const tipoDe = (c) => TIPOS[c.tipo] || 'Condomínio residencial';
const letraDe = (c) => {
  const l = (G.nucleo(c.nome) || G.chave(c.nome)).charAt(0);
  return /[A-Z]/.test(l) ? l : '#';
};
function fatos(c) {
  const vertical = c.tipo !== 'horizontal';
  return [
    vertical && c.andares ? `${c.andares} andares` : null,
    c.unidades ? `${Number(c.unidades).toLocaleString('pt-BR')} ${vertical ? 'apartamentos' : 'casas'}` : null,
  ].filter(Boolean);
}

/** Grafia mais usada de cada bairro (o cadastro tem "Cambuí", "Cambui"…). */
function bairrosDe(lista) {
  const m = new Map();
  for (const c of lista) {
    if (!c.bairro) continue;
    const k = G.chave(c.bairro);
    if (!m.has(k)) m.set(k, { n: 0, grafias: new Map() });
    const b = m.get(k); b.n++; b.grafias.set(c.bairro, (b.grafias.get(c.bairro) || 0) + 1);
  }
  const nome = new Map([...m].map(([k, b]) => [k, [...b.grafias].sort((x, y) => y[1] - x[1] || /[áéíóúâêôãõç]/i.test(y[0]) - /[áéíóúâêôãõç]/i.test(x[0]))[0][0]]));
  return { nome, contagem: [...m].map(([k, b]) => ({ k, nome: nome.get(k), n: b.n })).sort((a, b) => b.n - a.n) };
}

const ICONE_BUSCA = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICONE_PREDIO = '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true" focusable="false"><path d="M10 42V12l14-6v36M24 42V18l14 5v19M6 42h36M15 16h4M15 22h4M15 28h4M15 34h4M29 26h4M29 32h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function fotoDoTopo(f) {
  if (!f || !f.src || !String(f.src).startsWith('/')) return '';
  return `<div class="cd-topo-foto" aria-hidden="true"><picture>
    ${f.webp ? `<source type="image/webp" srcset="${esc(f.webp)}" sizes="100vw">` : ''}
    <img src="${esc(f.src)}"${f.srcsetJpeg || f.srcset ? ` srcset="${esc(f.srcsetJpeg || f.srcset)}" sizes="100vw"` : ''} alt="" width="${f.largura || 2560}" height="${f.altura || 1440}" fetchpriority="high" decoding="async">
  </picture></div>`;
}

function cartao(c, r, bairro, i) {
  const contagem = [r.venda ? `${plural(r.venda, 'imóvel à venda', 'imóveis à venda')}` : null, r.locacao ? `${plural(r.locacao, 'para alugar', 'para alugar')}` : null].filter(Boolean).join(' · ');
  const precos = [r.precoVenda, r.precoLoc].filter(Boolean);
  if (!precos.length && r.reservados) precos.push(`${CLIENTE} Signature · valor para membros`);
  const img = r.foto != null
    ? `<img src="${esc(paginas.fotoUrl(r.foto))}" alt="${esc(r.alt ? `${c.nome}: ${r.alt}` : `Imóvel da ${CLIENTE} no ${c.nome}`)}" width="1280" height="853" loading="${i < 2 ? 'eager' : 'lazy'}" decoding="async">`
    : '';
  return `<li class="cd-card${i === 0 ? ' cd-card-1' : ''}" data-t="${esc(c.tipo || '')}" data-b="${esc(G.chave(c.bairro || ''))}">
<a href="/condominios/${esc(c.slug)}">
  <span class="cd-card-foto">${ICONE_PREDIO}${img}</span>
  <span class="cd-card-t">
    <span class="cd-card-nome">${esc(c.nome)}</span>
    <span class="cd-card-lugar">${esc([bairro, 'Campinas'].filter(Boolean).join(', '))} · ${esc(tipoDe(c))}</span>
    ${contagem ? `<span class="cd-card-conta">${esc(contagem)}</span>` : ''}
    ${precos.length ? `<span class="cd-card-preco">${esc(precos.join(' · '))}</span>` : ''}
  </span>
</a></li>`;
}

function linha(c, bairro, comImovel) {
  const f = fatos(c);
  // atributos curtos: são ~3 mil linhas. O texto da busca (nome + bairro) o script tira do próprio link.
  return `<li data-k="${esc(G.nucleo(c.nome) || G.chave(c.nome))}"${c.bairro ? ` data-b="${esc(G.chave(c.bairro))}"` : ''}${c.tipo ? ` data-t="${esc(c.tipo)}"` : ''}${Number(c.unidades) ? ` data-u="${Number(c.unidades)}"` : ''}${comImovel ? ' data-v' : ''}><a href="/condominios/${esc(c.slug)}"><span class="cd-l-nome">${esc(c.nome)}</span><span class="cd-l-info">${esc([bairro || 'Campinas', tipoDe(c), ...f].join(' · '))}</span>${comImovel ? `<span class="cd-l-selo">Com imóveis da ${esc(CLIENTE)}</span>` : ''}</a></li>`;
}

function filtrar(lista, q, bairrosNome) {
  let r = lista;
  const termo = G.chave(q.q || '');
  if (termo) {
    const partes = termo.split(' ').filter(Boolean);
    r = r.filter((c) => { const t = G.chave(`${c.nome} ${bairrosNome.get(G.chave(c.bairro || '')) || ''} ${c.bairro || ''} Campinas`); return partes.every((p) => t.includes(p)); });
  }
  if (q.tipo === 'vertical' || q.tipo === 'horizontal') r = r.filter((c) => c.tipo === q.tipo);
  if (q.bairro) { const b = G.chave(q.bairro); r = r.filter((c) => G.chave(c.bairro || '') === b); }
  return r;
}

function paginaIndice(req, lista, porCond) {
  const indexar = process.env.CONDOMINIOS_PUBLICOS === '1' && lista.length > 0;
  const descricao = `Condomínios e prédios de Campinas com página na ${CLIENTE}: estrutura, o que tem perto e imóveis à venda.`;
  const q = { q: String((req.query && req.query.q) || '').slice(0, 80), tipo: String((req.query && req.query.tipo) || ''), bairro: String((req.query && req.query.bairro) || '').slice(0, 80) };
  if (!lista.length) {
    const corpo = `<div class="p-vazio p-vazio-g"><h1>Condomínios</h1><p>As páginas dos condomínios chegam em breve.</p><a class="p-botao" href="/imoveis">Ver os imóveis à venda</a></div>`;
    return paginas.casca(req, { titulo: 'Condomínios em Campinas', descricao, caminho: '/condominios', corpo, classe: 'p-cd', semIndice: !indexar });
  }
  const { nome: bairroNome, contagem } = bairrosDe(lista);
  const nomeBairro = (c) => (c.bairro ? bairroNome.get(G.chave(c.bairro)) || c.bairro : '');
  const filtrado = !!(q.q || q.tipo || q.bairro);
  const achados = filtrado ? filtrar(lista, q, bairroNome) : lista;

  const destaques = lista.filter((c) => porCond.has(c.id)).map((c) => ({ c, r: resumoDe(porCond.get(c.id)) }))
    .filter((d) => d.r.foto != null)
    .sort((a, b) => (b.r.venda + b.r.locacao) - (a.r.venda + a.r.locacao) || a.c.nome.localeCompare(b.c.nome, 'pt-BR'));
  const destaquesVisiveis = filtrado ? destaques.filter((d) => achados.includes(d.c)) : destaques;
  const comImovel = new Set(destaques.map((d) => d.c.id));

  const ordenados = achados.slice().sort((a, b) => (G.nucleo(a.nome) || G.chave(a.nome)).localeCompare(G.nucleo(b.nome) || G.chave(b.nome), 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
  const grupos = new Map();
  for (const c of ordenados) { const l = letraDe(c); if (!grupos.has(l)) grupos.set(l, []); grupos.get(l).push(c); }
  const letras = [...grupos.keys()].sort((a, b) => (a === '#') - (b === '#') || a.localeCompare(b));
  const bairrosTop = contagem.filter((b) => b.n >= 8).slice(0, 10);
  const nTotal = lista.length.toLocaleString('pt-BR');
  const sel = (v, atual) => (v === atual ? ' aria-current="true"' : '');
  const linkFiltro = (extra) => { const u = new URLSearchParams(Object.entries({ ...q, ...extra }).filter(([, v]) => v)); const s = u.toString(); return `/condominios${s ? `?${s}` : ''}#todos`; };

  const corpo = `
<section class="cd-topo" aria-labelledby="cd-titulo">
  ${fotoDoTopo(fundoAgora(process.env.PORTAL_FUNDO, CLIENTE))}
  <div class="cd-topo-txt">
    <h1 id="cd-titulo">Condomínios em Campinas</h1>
    <p class="cd-topo-l">Prédios e condomínios de casas com página na ${esc(CLIENTE)}: o que tem perto, a visita em 3D e os imóveis à venda.</p>
    <form class="cd-busca" action="/condominios" method="get" role="search" data-cd-busca>
      <label class="cd-busca-campo"><span class="cd-sr">Buscar condomínio por nome, bairro ou cidade</span>${ICONE_BUSCA}
        <input type="search" name="q" value="${esc(q.q)}" placeholder="Nome do condomínio, bairro ou cidade" autocomplete="off" enterkeyhint="search" maxlength="80" data-cd-q>
      </label>
      ${q.tipo ? `<input type="hidden" name="tipo" value="${esc(q.tipo)}">` : ''}${q.bairro ? `<input type="hidden" name="bairro" value="${esc(q.bairro)}">` : ''}
      <button type="submit" class="cd-busca-ir">Buscar</button>
    </form>
    <p class="cd-topo-n"><span class="cd-num">${nTotal}</span> condomínios em Campinas${destaques.length ? ` · <a href="#com-imoveis"><span class="cd-num">${destaques.length}</span> com imóveis da ${esc(CLIENTE)} agora</a>` : ''}</p>
  </div>
</section>

${destaques.length ? `<section class="cd-sec" id="com-imoveis" aria-labelledby="cd-destaques-t"${filtrado && !destaquesVisiveis.length ? ' hidden' : ''} data-cd-destaques>
  <div class="cd-sec-cab">
    <h2 id="cd-destaques-t">Com imóveis da ${esc(CLIENTE)} agora</h2>
    <p class="cd-sec-l">Condomínios onde a ${esc(CLIENTE)} tem imóvel no ar. Fotos dos próprios imóveis; o endereço exato é passado pelo corretor.</p>
  </div>
  <ul class="cd-cards" role="list">${destaques.map((d, i) => cartao(d.c, d.r, nomeBairro(d.c), i).replace('<li class="cd-card', filtrado && !destaquesVisiveis.includes(d) ? '<li hidden class="cd-card' : '<li class="cd-card')).join('')}</ul>
</section>` : ''}

<section class="cd-sec cd-dir" id="todos" aria-labelledby="cd-todos-t" data-cd-dir>
  <div class="cd-sec-cab">
    <h2 id="cd-todos-t">Todos os condomínios</h2>
    <p class="cd-sec-l" role="status" aria-live="polite" data-cd-conta>${filtrado ? `${achados.length.toLocaleString('pt-BR')} de ${nTotal} condomínios${q.q ? ` para “${esc(q.q)}”` : ''}. <a href="/condominios#todos">Limpar a busca</a>` : `${nTotal} condomínios, de A a Z pelo nome.`}</p>
  </div>
  <div class="cd-ferr">
    <div class="cd-chips" role="group" aria-label="Tipo de condomínio">
      <a class="cd-chip" href="${esc(linkFiltro({ tipo: '' }))}" data-cd-tipo=""${sel('', q.tipo)}>Todos</a>
      <a class="cd-chip" href="${esc(linkFiltro({ tipo: 'vertical' }))}" data-cd-tipo="vertical"${sel('vertical', q.tipo)}>Prédios</a>
      <a class="cd-chip" href="${esc(linkFiltro({ tipo: 'horizontal' }))}" data-cd-tipo="horizontal"${sel('horizontal', q.tipo)}>Condomínios de casas</a>
      ${destaques.length ? `<button type="button" class="cd-chip" data-cd-so-imoveis aria-pressed="false" hidden>Com imóveis da ${esc(CLIENTE)}</button>` : ''}
    </div>
    <label class="cd-ordem">Ordenar por
      <select data-cd-ordem>
        <option value="nome">Nome (A–Z)</option>
        <option value="bairro">Bairro</option>
        <option value="unidades">Mais unidades</option>
      </select>
    </label>
  </div>
  ${bairrosTop.length ? `<div class="cd-bairros" role="group" aria-label="Bairros com mais condomínios"><span class="cd-bairros-r">Bairros:</span>${bairrosTop.map((b) => `<a class="cd-chip cd-chip-b" href="${esc(linkFiltro({ bairro: b.nome, q: '' }))}" data-cd-bairro="${esc(b.k)}"${sel(b.k, G.chave(q.bairro))}>${esc(b.nome)} <span class="cd-num">${b.n}</span></a>`).join('')}</div>` : ''}
  <nav class="cd-az" aria-label="Ir para a letra" data-cd-az${achados.length < 40 ? ' hidden' : ''}>${letras.map((l) => `<a href="#letra-${l === '#' ? 'num' : l.toLowerCase()}">${l}</a>`).join('')}</nav>
  <div class="cd-grupos" data-cd-grupos>
  ${letras.map((l) => `<section class="cd-grupo" id="letra-${l === '#' ? 'num' : l.toLowerCase()}" aria-labelledby="cd-g-${l === '#' ? 'num' : l.toLowerCase()}"><h3 class="cd-letra" id="cd-g-${l === '#' ? 'num' : l.toLowerCase()}">${l}</h3><ul class="cd-lista" role="list">${grupos.get(l).map((c) => linha(c, nomeBairro(c), comImovel.has(c.id))).join('')}</ul></section>`).join('\n')}
  </div>
  <p class="cd-vazio" data-cd-vazio${achados.length ? ' hidden' : ''}>Nenhum condomínio com esse nome ou bairro. Tente só uma parte do nome, como “Topázio”, ou <a href="/condominios">veja todos</a>.</p>
</section>`;

  const ld = destaques.length ? [{
    '@context': 'https://schema.org', '@type': 'ItemList', name: `Condomínios em Campinas com imóveis da ${CLIENTE}`,
    itemListElement: destaques.map((d, i) => ({ '@type': 'ListItem', position: i + 1, url: `${paginas.urlBase(req)}/condominios/${d.c.slug}`, name: d.c.nome })),
  }] : [];
  const folhaExtra = `<link rel="stylesheet" href="/portal-assets/condominios.css?v=${VERSAO}">`;
  const extraHead = `<script src="/portal-assets/condominios.js?v=${VERSAO}" defer></script>`;
  return paginas.casca(req, { titulo: 'Condomínios em Campinas', descricao, caminho: '/condominios', corpo, classe: 'p-cd cd-indice', semIndice: !indexar, ld, folhaExtra, extraHead });
}

async function indiceHtml(req) {
  const lista = listarIndice();
  let porCond = new Map();
  try { porCond = ligar(await require('../portal/fonte').noAr(), lista); } catch (e) { console.error('[condominios] ligação com a carteira:', e && e.message); }
  return paginaIndice(req, lista, porCond);
}

module.exports = { indiceHtml, imoveisDoCondominio, listarIndice, ligar, resumoDe, temNome, _json: json };
