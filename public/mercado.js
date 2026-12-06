/* Corretor do Futuro — Apartamentos, Casas, Terrenos e Salas comerciais/barracões: imóveis à venda já na base (Fisguei), agrupados por cidade e listados direto (bairro e rua são filtros opcionais) (carregado depois do fisguei.js) */
'use strict';
// As quatro vitrines da base (Apartamentos, Casas, Terrenos, Salas comerciais e barracões) + o atalho para Condomínios.
const MK_CATS = [
  ['apartamentos', 'Apartamentos', 'Os apartamentos e coberturas à venda que já estão na base. Para ver por prédio, use Condomínios.'],
  ['casas', 'Casas', 'Casas, sobrados, casas em condomínio e chácaras à venda que já estão na base.'],
  ['terrenos', 'Terrenos', 'Terrenos e lotes à venda, residenciais e comerciais. Metragem e R$/m² pela área do terreno.'],
  ['comerciais', 'Salas comerciais e barracões', 'Galpões, barracões, salas, lojas, prédios e casas de uso comercial à venda.'],
];
const MK_MIN = { apartamentos: '0', casas: '1000000', terrenos: '1000000', comerciais: '1000000' };
const mkLoc = () => MK.neg === 'locacao';
const mkPreco = (v) => (mkLoc() ? brl(v) + '/mês' : mkMi(v));
const mkMi = (v) => (v >= 1e6 ? 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : brl(v));
const mkArea = (v) => (v ? Math.round(v).toLocaleString('pt-BR') + ' m²' : '');
let MAPAS = null;
const mapasCfg = () => (MAPAS ? Promise.resolve(MAPAS) : api('GET', '/api/mapas/config').then((c) => (MAPAS = c)).catch(() => (MAPAS = {})));
// foto do anúncio primeiro; se não abrir, a fachada do Google; se não houver, o quadro "Foto em breve"
const mkFotoCadeia = (x, cfg) => [x.foto, cfg.fachada && x.lat ? (x.origem === 'op' ? (x.condominio_id ? `/api/fachada?ref=cd${x.condominio_id}` : null) : `/api/fachada?ref=fg${x.id}`) : null];
const mkFoto = (x, cfg, alt) => fotoCadeia(mkFotoCadeia(x, cfg), alt);
// galeria no cartão: setas e 1/8; uma foto só fica sem setas. A capa já veio no payload; as demais (até 10) também.
const mkFotosLista = (x) => [...new Set([...(x.fotos || []), x.foto].filter(Boolean))];
function mkFotoBox(x, alt) {
  const fotos = mkFotosLista(x);
  const img = fotoCadeia(fotos.length ? [fotos[0], ...mkFotoCadeia(x, MK.cfg).slice(1)] : mkFotoCadeia(x, MK.cfg), alt);
  const badges = `<span class="imst">${x.anunciante_tipo === 'particular' ? '<span class="pill ok">particular</span>' : x.anunciante_tipo === 'imobiliaria' ? '<span class="pill info">imobiliária</span>' : ''}${x.origem === 'op' ? '<span class="pill warn" title="Veio do Radar (portais)">Radar</span>' : ''}</span>${x.subtipo ? `<span class="imbadge"><span class="pill gold">${esc(x.subtipo)}</span></span>` : ''}`;
  if (fotos.length < 2) return `<div class="imfoto">${img}${badges}</div>`;
  return `<div class="imfoto" data-fotos="${esc(JSON.stringify(fotos))}" data-i="0">
    ${img}
    <button type="button" class="imfoto-btn prev" data-act="mk-foto" data-d="-1" aria-label="Foto anterior">‹</button>
    <button type="button" class="imfoto-btn next" data-act="mk-foto" data-d="1" aria-label="Próxima foto">›</button>
    <span class="imfoto-n" aria-live="polite">1/${fotos.length}</span>
    ${badges}</div>`;
}
const mkFotoPre = (url) => { if (!url) return; const i = new Image(); i.referrerPolicy = 'no-referrer'; i.decoding = 'async'; i.src = url; };
function mkFotoVai(box, dir) {
  let fotos; try { fotos = JSON.parse(box.dataset.fotos || '[]'); } catch { return; }
  if (fotos.length < 2) return;
  const i = (Number(box.dataset.i || 0) + dir + fotos.length) % fotos.length;
  box.dataset.i = String(i);
  const img = box.querySelector('img');
  if (img) { img.removeAttribute('data-cadeia'); img.src = fotos[i]; img.alt = `Foto ${i + 1} de ${fotos.length}`; }
  const n = box.querySelector('.imfoto-n'); if (n) n.textContent = `${i + 1}/${fotos.length}`;
  mkFotoPre(fotos[(i + 1) % fotos.length]); // só a próxima
}
ACT['mk-foto'] = (el, ev) => { if (ev) { ev.preventDefault(); ev.stopPropagation(); } const box = el.closest('.imfoto'); if (box) mkFotoVai(box, +el.dataset.d); };


// abas das vitrines + Condomínios (com a contagem de cada vitrine quando já se sabe)
function mkAbas(on, cats, neg) {
  MK.neg = neg || '';
  const qn = neg === 'locacao' ? '?neg=locacao' : '';
  const n = (k) => (cats && cats[k] ? ` <span class="mk-ab-n">${(cats[k].n || 0).toLocaleString('pt-BR')}</span>` : '');
  return `<div class="tabs mk-abas"><a href="#/condominios" class="${on === 'condominios' ? 'on' : ''}">Condomínios</a>${MK_CATS.map(([k, t]) => `<a href="#/${k}${qn}" class="${k === on ? 'on' : ''}">${esc(t)}${n(k)}</a>`).join('')}
    <a href="#/fisguei" class="${on === 'fisguei' ? 'on' : ''}" title="Sinais nos anúncios: queda de preço, particular, abaixo do bairro">Leitura da IA</a></div>
  ${mkBuscaCaixa()}`;
}

// ---------- busca em toda a base (todas as vitrines + carteira): nome, código, dono, telefone, rua e número, condomínio ----------
function mkBuscaCaixa() {
  if (MK.buscaQ) setTimeout(() => { const i = $('[data-mkbusca]'); if (i && !MK.buscando) mkBusca(MK.buscaQ); }, 0);
  return `<div class="mk-busca" role="search" aria-label="Buscar na base"><span class="mk-busca-i" aria-hidden="true">⌕</span><input type="search" class="inp" data-mkbusca autocomplete="off" value="${esc(MK.buscaQ || '')}"
    placeholder="Buscar na base: nome, código (FG-…, OP-…, AP0029), dono, telefone, rua e número, condomínio" aria-label="Buscar imóvel na base">
    ${MK.buscaQ ? '<button type="button" class="btn sm" data-act="mk-busca-fecha">Limpar</button>' : ''}</div><div id="mk-busca-res"></div>`;
}
let mkBuscaT = null, mkBuscaSeq = 0;
document.addEventListener('input', (e) => {
  if (!e.target || !e.target.matches || !e.target.matches('[data-mkbusca]')) return;
  clearTimeout(mkBuscaT);
  const q = e.target.value.trim();
  mkBuscaT = setTimeout(() => mkBusca(q), 350);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target && e.target.matches && e.target.matches('[data-mkbusca]')) ACT['mk-busca-fecha'](); });
ACT['mk-busca-fecha'] = () => { MK.buscaQ = ''; MK.busca = null; const i = $('[data-mkbusca]'); if (i) i.value = ''; const b = $('#mk-busca-res'); if (b) b.innerHTML = ''; };
async function mkBusca(q) {
  MK.buscaQ = q;
  const box = $('#mk-busca-res'); if (!box) return;
  if (q.length < 2) { MK.busca = null; box.innerHTML = ''; return; }
  const seq = ++mkBuscaSeq;
  box.innerHTML = '<div class="card mk-busca-res"><p class="muted small" style="margin:0">Procurando em toda a base…</p></div>';
  MK.buscando = true;
  try {
    const [r, cfg] = await Promise.all([api('GET', '/api/mercado/busca?' + new URLSearchParams({ q, neg: MK.neg || '' })), mapasCfg()]);
    if (seq !== mkBuscaSeq) return;
    MK.busca = r; MK.cfg = MK.cfg && Object.keys(MK.cfg).length ? MK.cfg : cfg;
    mkDesenhaBusca();
  } catch (er) { if (seq === mkBuscaSeq) box.innerHTML = `<div class="card mk-busca-res"><p class="small" style="margin:0">${esc(er.message)}</p></div>`; } finally { MK.buscando = false; }
}
const MK_VITRINE = { apartamentos: 'Apartamentos', casas: 'Casas', terrenos: 'Terrenos', comerciais: 'Salas e barracões' };
function mkDesenhaBusca() {
  const box = $('#mk-busca-res'), r = MK.busca; if (!box || !r) return;
  const cart = r.carteira || [], im = r.imoveis || [];
  const nada = !cart.length && !im.length;
  box.innerHTML = `<div class="card mk-busca-res"><div class="row" style="justify-content:space-between;gap:8px"><b>${nada ? 'Nada encontrado' : `${(r.total + cart.length).toLocaleString('pt-BR')} resultado${r.total + cart.length > 1 ? 's' : ''}`} para “${esc(r.q)}”</b><button type="button" class="btn sm" data-act="mk-busca-fecha">Fechar</button></div>
    ${nada ? '<p class="muted small" style="margin:6px 0 0">Tente parte do nome do dono, o telefone, o código (FG-01234, OP-0012, AP0029) ou a rua com o número.</p>' : ''}
    ${cart.length ? `<h3 class="mk-busca-h">Na carteira</h3><div class="mk-lista">${cart.map((i) => `<div class="mk-linha"><a href="#/imoveis/${i.id}" style="display:flex;gap:10px;align-items:center;flex:1;min-width:0;color:inherit;text-decoration:none"><span class="mono small muted">${esc(i.codigo)}</span><div style="flex:1;min-width:0"><b>${esc(i.tipo)}${i.condominio_nome ? ' · ' + esc(i.condominio_nome) : ''}</b><div class="muted small">${esc([[i.logradouro, i.numero].filter(Boolean).join(', '), i.unidade, i.bairro].filter(Boolean).join(' · '))}</div>${i.dono ? `<div class="small">Dono: <b>${esc(i.dono.nome)}</b>${i.dono.telefone ? ' · ' + esc(tel(i.dono.telefone)) : ''}</div>` : ''}</div>${typeof etapaPill === 'function' ? etapaPill(i.etapa) : ''}</a>${typeof cartAcoes === 'function' ? cartAcoes(i) : ''}</div>`).join('')}</div>` : ''}
    ${im.length ? `<h3 class="mk-busca-h">Na base${r.total > im.length ? ` <span class="muted small">(os ${im.length} mais próximos de ${r.total.toLocaleString('pt-BR')})</span>` : ''}</h3><div class="imcards">${im.map(mkCartao).join('')}</div>` : ''}</div>`;
}

const MK_FAIXAS_V = [['0', '', 'Qualquer valor'], ['0', '500000', 'Até R$ 500 mil'], ['500000', '1000000', 'R$ 500 mil a 1 mi'], ['1000000', '2000000', 'R$ 1 a 2 mi'], ['2000000', '3000000', 'R$ 2 a 3 mi'], ['3000000', '5000000', 'R$ 3 a 5 mi'], ['5000000', '', 'Acima de R$ 5 mi']];
const MK_FAIXAS_L = [['0', '', 'Qualquer aluguel'], ['0', '3000', 'Até R$ 3 mil/mês'], ['3000', '5000', 'R$ 3 a 5 mil/mês'], ['5000', '10000', 'R$ 5 a 10 mil/mês'], ['10000', '20000', 'R$ 10 a 20 mil/mês'], ['20000', '', 'Acima de R$ 20 mil/mês']];
const MK_ORDENS = [['recentes', 'Mais recentes'], ['menor', 'Menor preço'], ['maior', 'Maior preço'], ['area', 'Maior área'], ['m2', 'Menor R$/m²'], ['quartos', 'Mais quartos']];
const MK_PAG = 24;

// ---------- lista por cidade: os cartões aparecem já na abertura; "mostrar mais" (ou a rolagem) traz as próximas páginas ----------
function mkTopbar() {
  const b = $('#mk-topbar'); if (!b) return;
  const livres = MK.l.filter((x) => mkLivre(x) && x.situ && x.situ.estado !== 'sem_endereco');
  const naCart = MK.l.filter((x) => x.situ && x.situ.estado === 'carteira').length;
  const total = MK.secs.reduce((n, s) => n + (s.total || 0), 0);
  b.innerHTML = `${livres.length ? `<button type="button" class="btn sm" data-act="mk-todos">${livres.every((x) => MK.sel.has(x.id)) ? 'Desmarcar todos' : `Selecionar os ${livres.length} sem dono`}</button>` : ''}
    <span class="muted small">${MK.l.length.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} imóve${total > 1 ? 'is' : 'l'} na tela${naCart ? ` · ${naCart} já na carteira` : ''}</span>`;
}
function mkSecMais(i) {
  const s = MK.secs[i], box = $('#mk-m-' + i); if (!box) return;
  const resta = Math.max(0, (s.total || 0) - s.itens.length);
  box.innerHTML = s.erro ? `<p class="small" style="margin:0 0 8px">${esc(s.erro)}</p><button type="button" class="btn" data-act="mk-mais" data-i="${i}">Tentar de novo</button>`
    : s.carregando ? '<p class="muted small" style="margin:8px 0">Carregando imóveis…</p>'
    : resta ? `<button type="button" class="btn" data-act="mk-mais" data-i="${i}">Mostrar mais ${Math.min(resta, MK_PAG)} · restam ${resta.toLocaleString('pt-BR')}</button>`
    : s.itens.length ? `<p class="muted small" style="margin:8px 0">Fim da lista de ${esc(s.nome)}.</p>` : '<div class="empty">Nenhum imóvel com esses filtros. Tente "Qualquer valor" ou limpe o bairro e a rua.</div>';
  const b = box.querySelector('[data-act="mk-mais"]');
  if (b && MK.secs.length === 1 && !s.erro && 'IntersectionObserver' in window) { // uma cidade só: rolagem infinita
    const ob = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { ob.disconnect(); mkCarrega(i); } }, { rootMargin: '600px' }); ob.observe(b);
  }
}
async function mkCarrega(i) {
  const s = MK.secs[i], tok = MK.tok; if (!s || s.carregando || (s.total !== null && s.itens.length >= s.total)) return;
  s.carregando = true; s.erro = ''; mkSecMais(i);
  try {
    const lim = s.itens.length ? MK_PAG : (MK.secs.length > 1 ? 12 : MK_PAG);
    const r = await api('GET', '/api/mercado/lista?' + new URLSearchParams({ ...MK.qlista, cidade: s.k, ord: MK.ord, off: s.itens.length, lim }));
    if (tok !== MK.tok) return;
    const ja = new Set(s.itens.map((x) => x.id)), novos = r.itens.filter((x) => !ja.has(x.id));
    const de = s.itens.length;
    s.itens.push(...novos); s.total = r.total; s.localizaveis = r.localizaveis; s.carregando = false; MK.l = MK.secs.flatMap((y) => y.itens);
    const g = $('#mk-g-' + i); if (g) g.insertAdjacentHTML('beforeend', mkFaixaHtml(s, de));
    const h = $('#mk-n-' + i); if (h) h.textContent = `${r.total.toLocaleString('pt-BR')} imóve${r.total > 1 ? 'is' : 'l'}`;
    mkSecMais(i); mkTopbar();
  } catch (er) { if (tok !== MK.tok) return; s.carregando = false; s.erro = er.message || 'Não foi possível carregar.'; mkSecMais(i); }
}
ACT['mk-mais'] = (el) => mkCarrega(+el.dataset.i);
function mkDesenhaCards() {
  const box = $('#mk-cards'); if (!box) return;
  MK.l = MK.secs.flatMap((s) => s.itens);
  MK.secs.forEach((s, i) => { const g = $('#mk-g-' + i); if (g) g.innerHTML = mkFaixaHtml(s, 0); });
  mkTopbar(); mkBarra();
}
function mkIniciaLista() {
  MK.tok = (MK.tok || 0) + 1;
  MK.secs.forEach((s) => { s.itens = []; s.total = null; s.localizaveis = null; s.carregando = false; s.erro = ''; });
  MK.l = []; MK.sel = new Set(); mkBarra();
  MK.secs.forEach((s, i) => { const g = $('#mk-g-' + i); if (g) g.innerHTML = ''; mkCarrega(i); });
  mkTopbar();
}
function mkOrdBarra() {
  return `<div class="ord-barra" role="group" aria-label="Ordenar"><span class="ord-r">Ordenar por</span>${MK_ORDENS.map(([k, t]) => `<button type="button" class="ord-b${MK.ord === k ? ' on' : ''}" data-act="mk-ordem" data-k="${k}" aria-pressed="${MK.ord === k}">${esc(t)}</button>`).join('')}</div>`;
}
ACT['mk-ordem'] = (el) => {
  const k = el.dataset.k; if (k === MK.ord) return;
  MK.ord = k; ordGravar('mk.lista', { k });
  try { const [cam, q = ''] = location.hash.split('?'); const ps = new URLSearchParams(q); ps.set('ord', k); history.replaceState(null, '', cam + '?' + ps.toString()); } catch {}
  const o = $('#mk-ord'); if (o) o.innerHTML = mkOrdBarra();
  mkIniciaLista();
};

// ---------- localizar proprietário (gasta crédito do Fisgar) ----------
let MK = { l: [], sel: new Set(), cfg: {}, ehLote: false, cred: null, ext: null, porBusca: 4, secs: [], ord: 'recentes', tok: 0 };
const MK_SITU = {
  fila: ['warn', 'Na fila do Fisgar'], buscando: ['warn', 'Buscando no Fisgar…'], sem_resultado: ['bad', 'O Fisgar não achou dono'],
  concluido: ['info', 'Fisgar respondeu'], erro: ['bad', 'A busca falhou'],
};
function mkAcoes(x) {
  const s = x.situ || { estado: 'livre' };
  if (s.estado === 'carteira') return `<a class="btn sm mk-cart" href="#/imoveis/${s.imovel_id}">✓ Na carteira · ${esc(s.codigo)}</a>`;
  if (s.estado === 'escolher') return `<a class="btn sm" href="#/fisguei/${s.anuncio_id}">Prédio: escolher quem consultar</a>`;
  if (s.estado === 'sem_endereco') return '<span class="muted small">Sem número no anúncio: o Fisgar precisa de rua e número.</span>';
  if (s.estado === 'livre' || s.estado === 'erro' || s.estado === 'sem_resultado') {
    const [c, t] = MK_SITU[s.estado] || [];
    return `${t ? `<span class="pill ${c}">${t}</span>` : ''}<button type="button" class="btn sm pri" data-act="mk-loc" data-id="${x.id}" title="Busca o dono no Fisgar: até ${MK.porBusca} créditos">${s.estado === 'livre' ? 'Localizar proprietário' : 'Tentar de novo'}</button>`;
  }
  if (s.estado === 'concluido') return `<a class="btn sm" href="#/fisguei/${s.anuncio_id}">Ver o que o Fisgar trouxe</a>`;
  const [c, t] = MK_SITU[s.estado] || ['info', s.estado];
  return `<span class="pill ${c}">${t}</span>`;
}
const mkLivre = (x) => !x.situ || ['livre', 'erro', 'sem_resultado'].includes(x.situ.estado);
// faixa da lista: no primeiro imóvel sem rua e número, uma linha discreta separa os dois grupos
function mkFaixaHtml(s, de) {
  const loc = s.localizaveis, itens = s.itens || [];
  return itens.slice(de).map((x, j) => {
    const i = de + j;
    const sep = (loc != null && i === loc && loc < (s.total != null ? s.total : itens.length))
      ? '<div class="mk-sep-end" role="separator">Sem número no anúncio</div>' : '';
    return sep + mkCartao(x);
  }).join('');
}
function mkCartao(x) {
  const m2txt = (v) => (v ? `R$ ${v.toLocaleString('pt-BR')}/m²` : '');
  const lote = x.vitrine ? x.vitrine === 'terrenos' : MK.ehLote;
  const specs = lote ? [x.area_util && `${mkArea(x.area_util)} de terreno`, x.valor && x.area_util ? m2txt(Math.round(x.valor / x.area_util)) : '']
    : [x.quartos && `${x.quartos} quartos`, x.suites && `${x.suites} suítes`, x.vagas && `${x.vagas} vagas`, x.area_util && mkArea(x.area_util)];
  const livre = mkLivre(x) && x.situ && x.situ.estado !== 'sem_endereco';
  return `<div class="imcardw com-acoes${MK.sel.has(x.id) ? ' mk-on' : ''}" data-mkid="${x.id}">${livre ? `<label class="mk-chk" title="Selecionar para localizar o dono"><input type="checkbox" data-mksel="${x.id}" ${MK.sel.has(x.id) ? 'checked' : ''} aria-label="Selecionar ${esc(x.ref)}"></label>` : ''}<a class="imcard" href="${x.href || '#/fisguei/' + x.id}">
    ${mkFotoBox(x, `${x.subtipo || x.tipo || 'Imóvel'} na ${x.logradouro || ''}`)}
    <div class="imcorpo"><div class="row" style="justify-content:space-between"><span class="mono small muted">${esc(x.ref)}</span><span class="small muted">${esc(x.publicado_em ? new Date(x.publicado_em + 'T12:00').toLocaleDateString('pt-BR') : '')}</span></div>
      <div class="imtit">${esc(x.subtipo || x.tipo || 'Imóvel')} · nº ${esc(x.numero || 's/n')}</div><div class="muted small">${esc(x.complemento || x.anunciante_nome || '')}</div>${x.vitrine || x.logradouro || x.bairro ? `<div class="muted small">${esc([x.vitrine && MK_VITRINE[x.vitrine], x.logradouro, x.bairro].filter(Boolean).join(' · '))}</div>` : ''}${x.motivo ? `<div class="mk-motivo small">${esc(x.motivo)}</div>` : ''}
      <div class="imspecs">${specs.filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      <div class="imvalor">${brl(x.valor)}${x.por_mes ? '<span class="muted small"> /mês</span>' : ''}</div>
      ${x.anuncios > 1 ? `<div class="mk-rep" title="${esc(x.outros.map((o) => `${brl(o.valor)} · ${o.anunciante || o.portal || ''}`).join('\n'))}">Anunciado ${x.anuncios} vezes${x.anunciantes > 1 ? ` por ${x.anunciantes} anunciantes` : ''}${x.valor_min !== x.valor_max ? ` · ${mkPreco(x.valor_min)} a ${mkPreco(x.valor_max)}` : ''}</div>` : ''}</div></a>
    <div class="imacoes">${mkAcoes(x)}</div></div>`;
}
function mkBarra() {
  let b = $('#mk-sel');
  if (!MK.sel.size) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'mk-sel'; b.className = 'mk-sel'; $('#main').appendChild(b); }
  const n = MK.sel.size, max = n * MK.porBusca;
  b.innerHTML = `<b>${n} selecionado${n > 1 ? 's' : ''}</b><span class="muted small">até ${max.toLocaleString('pt-BR')} crédito${max > 1 ? 's' : ''}${MK.cred ? ` · saldo ${MK.cred.saldo.toLocaleString('pt-BR')}` : ''}</span>
    <button type="button" class="btn sm" data-act="mk-limpa">Limpar</button><button type="button" class="btn pri" data-act="mk-loc-sel">Localizar proprietário</button>`;
}
function mkTopo() {
  const c = MK.cred, e = MK.ext || {};
  const ex = !e.vivo ? ['bad', 'Extensão sem contato'] : !e.fisgar_aberto ? ['warn', 'Abra o Fisgar no Chrome'] : ['ok', 'Fisgar aberto'];
  return `<a class="mk-cred" href="#/robos" title="Créditos e robôs"><span class="mk-cred-n">${c ? c.saldo.toLocaleString('pt-BR') : '—'}</span><span>créditos no Fisgar${c ? ` · ${c.gasto_hoje} hoje` : ''}</span><span class="fx-s ${ex[0]}"><i></i>${ex[1]}</span></a>`;
}
async function mkLocaliza(ids) {
  if (!ids.length) return;
  const max = ids.length * MK.porBusca;
  if (ids.length > 1 && !confirm(`Localizar o proprietário de ${ids.length} imóveis? Pode gastar até ${max} créditos do Fisgar (1 pela lista de pessoas do endereço e até ${MK.porBusca - 1} por pessoa consultada). Quem o Fisgar achar entra na carteira sozinho.`)) return;
  const r = await api('POST', '/api/fisguei/localizar', { ids });
  MK.porBusca = r.por_busca || MK.porBusca; MK.cred = r.creditos || MK.cred; MK.ext = r.extensao || MK.ext;
  const partes = [r.criados && `${r.criados} busca(s) na fila do Fisgar`, r.ja && `${r.ja} já estava(m) na fila`, r.na_carteira && `${r.na_carteira} já na carteira`, r.sem_endereco && `${r.sem_endereco} sem número`].filter(Boolean);
  toast(partes.join(' · ') + (r.criados ? '. Quando o dono voltar, o imóvel entra na carteira.' : ''));
  if (r.criados && !(r.extensao && r.extensao.vivo && r.extensao.fisgar_aberto)) toast('A busca acontece quando o Fisgar estiver aberto no Chrome com a extensão.', true);
  ids.forEach((id) => MK.sel.delete(id));
  for (const x of [...MK.l, ...((MK.busca && MK.busca.imoveis) || [])]) if (ids.includes(x.id) && mkLivre(x) && x.situ.estado !== 'sem_endereco') x.situ = { estado: 'fila' };
  mkDesenhaCards(); mkDesenhaBusca();
  const t = $('#mk-topo'); if (t) t.innerHTML = mkTopo();
}
ACT['mk-loc'] = (el) => mkLocaliza([+el.dataset.id]);
ACT['mk-loc-sel'] = () => mkLocaliza([...MK.sel]);
ACT['mk-limpa'] = () => { MK.sel.clear(); mkDesenhaCards(); };
ACT['mk-todos'] = () => {
  const livres = MK.l.filter((x) => mkLivre(x) && x.situ && x.situ.estado !== 'sem_endereco');
  if (livres.every((x) => MK.sel.has(x.id))) livres.forEach((x) => MK.sel.delete(x.id)); else livres.forEach((x) => MK.sel.add(x.id));
  mkDesenhaCards();
};
document.addEventListener('change', (e) => {
  const id = e.target && e.target.dataset && e.target.dataset.mksel; if (!id) return;
  if (e.target.checked) MK.sel.add(+id); else MK.sel.delete(+id);
  const w = e.target.closest('.imcardw'); if (w) w.classList.toggle('mk-on', e.target.checked);
  mkBarra();
});
// arrastar com o dedo (ou o mouse) troca a foto; o clique depois do gesto não abre o anúncio nem marca o checkbox
let mkSwipe = null;
document.addEventListener('pointerdown', (e) => {
  const box = e.target.closest && e.target.closest('.imfoto[data-fotos]');
  if (!box || e.button || (e.target.closest && e.target.closest('.imfoto-btn, .mk-chk, input, button'))) return;
  mkSwipe = { box, x: e.clientX, y: e.clientY, ok: false };
}, true);
document.addEventListener('pointerup', (e) => {
  if (!mkSwipe) return;
  const dx = e.clientX - mkSwipe.x, dy = e.clientY - mkSwipe.y;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { mkSwipe.ok = true; mkFotoVai(mkSwipe.box, dx < 0 ? 1 : -1); }
  const s = mkSwipe; mkSwipe = s.ok ? s : null;
}, true);
document.addEventListener('click', (e) => {
  if (!mkSwipe || !mkSwipe.ok) return;
  e.preventDefault(); e.stopPropagation();
  mkSwipe = null;
}, true);

async function telaMercado(qs, cat = 'casas') {
  const C = MK_CATS.find((c) => c[0] === cat) || MK_CATS[1];
  const ehLote = cat === 'terrenos', ehCom = cat === 'comerciais';
  const neg = qs.get('neg') === 'locacao' ? 'locacao' : '';
  MK.neg = neg;
  const f = { neg, min: qs.get('min') ?? (neg ? '0' : MK_MIN[cat]), max: qs.get('max') || '', sub: qs.get('sub') || '', quartos: qs.get('quartos') || '', particular: qs.get('particular') || '',
    cidade: qs.get('cidade') || '', bairro: qs.get('bairro') || '', rua: qs.get('rua') || '' };
  MK.ord = MK_ORDENS.some(([k]) => k === qs.get('ord')) ? qs.get('ord') : (MK_ORDENS.some(([k]) => k === ordLer('mk.lista', {}).k) ? ordLer('mk.lista', {}).k : 'recentes');
  const filtros = Object.fromEntries(Object.entries({ cat, neg, min: f.min, max: f.max, sub: f.sub, quartos: ehLote || ehCom ? '' : f.quartos, particular: f.particular }).filter(([, v]) => v !== ''));
  const opcionais = Object.fromEntries(Object.entries({ cidade: f.cidade, bairro: f.bairro, rua: f.rua }).filter(([, v]) => v !== ''));
  const link = (o) => `#/${cat}?` + new URLSearchParams(Object.fromEntries(Object.entries({ ...f, ...o }).filter(([, v]) => v !== '' && v !== null && v !== undefined)));
  const [res, cfg, cred, pd] = await Promise.all([api('GET', '/api/mercado/resumo?' + new URLSearchParams({ ...filtros, ...opcionais, sem_capas: '1' })), mapasCfg(), api('GET', '/api/fisguei/creditos').catch(() => null), api('GET', '/api/fisguei/pedidos').catch(() => null)]);
  MK.cfg = cfg; MK.ehLote = ehLote; MK.cred = cred; MK.ext = pd && pd.extensao; if (pd && pd.limites) MK.porBusca = 1 + pd.limites.max_consultas;
  const m2txt = (v) => (v ? `R$ ${v.toLocaleString('pt-BR')}/m²` : '');
  MK.link = link;
  MK.qlista = { ...filtros, ...(f.bairro ? { bairro: f.bairro } : {}), ...(f.rua ? { rua: f.rua } : {}) };
  MK.secs = (f.cidade ? res.cidades.filter((c) => c.chave === f.cidade.toUpperCase()) : res.cidades).map((c) => ({ k: c.chave, nome: c.nome, n: c.n, itens: [], total: null, carregando: false, erro: '' }));
  MK.l = []; MK.sel = new Set();
  const cidadeNome = f.cidade && (res.cidades.find((c) => c.chave === f.cidade.toUpperCase()) || {}).nome;
  const bairroNome = f.bairro && ((res.bairros.find((b) => b.chave === f.bairro) || {}).nome || f.bairro);
  const faixas = neg ? MK_FAIXAS_L : MK_FAIXAS_V;
  const faixaOn = faixas.findIndex(([a, b]) => a === f.min && b === f.max);
  const faixaTxt = f.min !== '0' && f.max ? `${mkPreco(+f.min)} a ${mkPreco(+f.max)}` : f.max ? `Até ${mkPreco(+f.max)}` : `A partir de ${mkPreco(+f.min)}`;
  const chips = `<div class="mk-faixas" role="group" aria-label="${neg ? 'Faixa de aluguel' : 'Faixa de valor'}"><span class="ord-r">${neg ? 'Aluguel' : 'Valor'}</span>${faixas.map(([a, b, t], i) => `<a class="ord-b${i === faixaOn ? ' on' : ''}" href="${link({ min: a, max: b })}" ${i === faixaOn ? 'aria-current="true"' : ''}>${esc(t)}</a>`).join('')}${faixaOn < 0 ? `<a class="ord-b on" href="${link({})}" aria-current="true">${esc(faixaTxt)}</a>` : ''}</div>`;
  const tags = [cidadeNome && ['Cidade', cidadeNome, link({ cidade: '', bairro: '', rua: '' })], bairroNome && ['Bairro', bairroNome, link({ bairro: '', rua: '' })], f.rua && ['Rua', f.rua, link({ rua: '' })]].filter(Boolean);
  const migalha = tags.map(([k, v, h]) => `<a class="mk-tag" href="${h}" title="Tirar este filtro">${esc(k)}: ${esc(v)} <span aria-hidden="true">×</span></a>`).join('');
  const abas = mkAbas(cat, res.categorias, neg);
  const secoes = MK.secs.length ? MK.secs.map((s, i) => `<section class="mk-cid" aria-label="${esc(s.nome)}"><div class="mk-cid-h"><h2>${esc(s.nome)}</h2><span class="pill ok" id="mk-n-${i}">${s.n.toLocaleString('pt-BR')} imóve${s.n > 1 ? 'is' : 'l'}</span></div>
      <div class="imcards" id="mk-g-${i}"></div><div class="mk-mais" id="mk-m-${i}"></div></section>`).join('')
    : `<div class="empty">Nenhum imóvel nesta vitrine com esses filtros. Experimente "Qualquer valor", tire o bairro e a rua, ou puxe mais anúncios do Fisgar pela extensão (botão "Puxar a lista filtrada").</div>`;
  $('#main').innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end;gap:12px"><div><h1>${esc(C[1])}${neg ? ' para alugar' : ''}</h1><div class="eyebrow depois">Imóveis da base · ${esc(res.cidades.map((c) => c.nome).slice(0, 3).join(', ') || 'Campinas')} · ${neg ? 'locação' : 'venda'}</div></div><div class="row" style="gap:10px;align-items:center"><div class="seg mk-neg" role="group" aria-label="Venda ou locação"><a class="${neg ? '' : 'on'}" href="${link({ neg: '', min: MK_MIN[cat], max: '', bairro: '', rua: '' })}">Venda</a><a class="${neg ? 'on' : ''}" href="${link({ neg: 'locacao', min: '0', max: '', bairro: '', rua: '' })}">Locação</a></div><div id="mk-topo">${mkTopo()}</div></div></div>
  ${abas}
  <p class="muted small mk-lead">${esc(C[2])} Os imóveis aparecem direto, agrupados por cidade; bairro e rua são só filtros opcionais. Em cada imóvel, <b>Localizar proprietário</b> busca o dono no Fisgar e ele entra na <a href="#/imoveis">carteira</a>.</p>
  <div class="mk-resumo" aria-label="Resumo do filtro"><span><b>${res.total.toLocaleString('pt-BR')}</b> ${ehLote ? 'terrenos' : 'imóveis'} neste filtro${res.repetidos ? ` <span class="muted">(${res.repetidos.toLocaleString('pt-BR')} anúncios repetidos juntados)</span>` : ''}</span><span>${neg ? 'aluguel mediano' : 'valor mediano'} <b>${mkPreco(res.mediana)}</b>${res.m2 ? ` <span class="muted">· ${m2txt(res.m2)}${neg ? ' por mês' : ''}</span>` : ''}</span><span><b>${res.bairros.length.toLocaleString('pt-BR')}</b> bairros</span><span><b>${res.particulares.toLocaleString('pt-BR')}</b> de particular${res.total ? ` <span class="muted">(${Math.round((res.particulares / res.total) * 100)}%)</span>` : ''}</span></div>
  ${chips}
  <form class="row cd-filtros" data-form="mk-filtro" data-cat="${cat}">
    <input type="hidden" name="neg" value="${neg}"><input type="hidden" name="ord" value="${MK.ord}">
    <label class="mk-f">${neg ? 'Aluguel de' : 'Valor de'}<input name="min" type="number" min="0" step="1000" inputmode="numeric" value="${f.min === '0' ? '' : esc(f.min)}" placeholder="R$ mínimo" aria-label="${neg ? 'Aluguel mínimo' : 'Valor mínimo'}"></label>
    <label class="mk-f">até<input name="max" type="number" min="0" step="1000" inputmode="numeric" value="${esc(f.max)}" placeholder="R$ máximo" aria-label="${neg ? 'Aluguel máximo' : 'Valor máximo'}"></label>
    <select name="sub" aria-label="Tipo"><option value="">Todos os tipos</option>${res.subtipos.map((t) => `<option value="${esc(t.nome)}" ${f.sub === t.nome ? 'selected' : ''}>${esc(t.nome)} (${t.n})</option>`).join('')}${f.sub && !res.subtipos.some((t) => t.nome === f.sub) ? `<option selected value="${esc(f.sub)}">${esc(f.sub)}</option>` : ''}</select>
    ${ehLote || ehCom ? '' : `<select name="quartos" aria-label="Quartos"><option value="">Quartos</option>${[1, 2, 3, 4, 5].map((q) => `<option value="${q}" ${f.quartos === String(q) ? 'selected' : ''}>${q}+ quartos</option>`).join('')}</select>`}
    ${res.cidades.length > 1 || f.cidade ? `<select name="cidade" aria-label="Cidade"><option value="">Todas as cidades</option>${res.cidades.map((c) => `<option value="${esc(c.chave)}" ${f.cidade.toUpperCase() === c.chave ? 'selected' : ''}>${esc(c.nome)} (${c.n.toLocaleString('pt-BR')})</option>`).join('')}</select>` : ''}
    <select name="bairro" aria-label="Bairro (opcional)"><option value="">Todos os bairros</option>${res.bairros.slice(0, 400).map((b) => `<option value="${esc(b.chave)}" ${f.bairro === b.chave ? 'selected' : ''}>${esc(b.nome)} (${b.n.toLocaleString('pt-BR')})</option>`).join('')}${f.bairro && !res.bairros.some((b) => b.chave === f.bairro) ? `<option selected value="${esc(f.bairro)}">${esc(bairroNome)}</option>` : ''}</select>
    <input name="rua" type="search" value="${esc(f.rua)}" placeholder="Rua (opcional)" aria-label="Rua (opcional)" autocomplete="off">
    <label class="chk"><input type="checkbox" name="particular" ${f.particular ? 'checked' : ''}> Só particular</label>
    <button class="btn pri" type="submit">Filtrar</button>
  </form>
  <div id="mk-ord">${mkOrdBarra()}</div>
  <div class="row mk-mapa-bt"><button type="button" class="btn sm" data-act="mk-mapa" aria-expanded="false">Ver no mapa</button>${migalha}<span class="row" id="mk-topbar" style="gap:10px"></span></div>
  <div id="mk-mapa-w" class="mk-mapa-w" hidden><div id="mk-mapa" class="cd-mapa"></div><p class="small muted" style="margin:6px 2px 0"><span class="cd-dot" style="background:#2e7d4f"></span> particular <span class="cd-dot" style="background:#3b6ea8"></span> imobiliária · clique no ponto para abrir</p></div>
  <div id="mk-cards">${secoes}</div>`;
  MK.mapa = { qf: new URLSearchParams({ ...filtros, ...opcionais }).toString(), f, bairroAt: f.bairro && res.bairros.find((b) => b.chave === f.bairro), feito: false };
  mkIniciaLista();
  // enquanto houver busca de dono andando, atualiza a situação dos cartões (só as páginas onde ela está)
  poll = setInterval(async () => {
    if (!$('#mk-cards')) return;
    const tok = MK.tok; let mudou = false;
    try {
      for (const [i, s] of MK.secs.entries()) {
        const paginas = new Set(s.itens.map((x, j) => (x.situ && ['fila', 'buscando'].includes(x.situ.estado) ? Math.floor(j / 60) * 60 : -1)).filter((o) => o >= 0));
        for (const off of paginas) {
          const novo = await api('GET', '/api/mercado/lista?' + new URLSearchParams({ ...MK.qlista, cidade: s.k, ord: MK.ord, off, lim: 60 }));
          if (tok !== MK.tok) return;
          const mapa = new Map(novo.itens.map((x) => [x.id, x.situ]));
          for (const x of s.itens) { const s2 = mapa.get(x.id); if (s2 && JSON.stringify(s2) !== JSON.stringify(x.situ)) { x.situ = s2; mudou = true; } }
        }
      }
      if (mudou) mkDesenhaCards();
    } catch {}
  }, 15000);
}
ACT['mk-mapa'] = (el) => {
  const w = $('#mk-mapa-w'); if (!w) return;
  const abre = w.hidden; w.hidden = !abre; el.setAttribute('aria-expanded', String(abre)); el.textContent = abre ? 'Esconder o mapa' : 'Ver no mapa';
  if (abre && !MK.mapa.feito) { MK.mapa.feito = true; mapaMercado(MK.mapa.qf, MK.mapa.f, MK.mapa.bairroAt).catch(() => { MK.mapa.feito = false; }); }
  else if (abre && window.L && MK.mapaObj) setTimeout(() => MK.mapaObj.invalidateSize(), 50);
};
FORM['mk-filtro'] = async (fm) => {
  const d = formJSON(fm);
  if (d.min === '' || d.min === undefined) d.min = '0'; // vazio = qualquer valor (senão voltaria o mínimo padrão da vitrine)
  navega(`#/${fm.dataset.cat || 'casas'}?` + new URLSearchParams(Object.fromEntries(Object.entries({ ...d, rua: (d.rua || '').trim(), particular: d.particular ? '1' : '' }).filter(([, v]) => v !== '' && v !== undefined))));
};

async function mapaMercado(qf, f, bairroAt) {
  const [pts] = await Promise.all([api('GET', '/api/mercado/mapa?' + qf), carregaLeaflet()]);
  const el = $('#mk-mapa'); if (!el) return;
  const m = L.map(el, { preferCanvas: true }).setView([-22.9056, -47.0608], 12);
  MK.mapaObj = m;
  camadaMapa(m);
  const destaque = [];
  const chaveRua = (t) => t.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const [id, lat, lon, mil, part, rot] of pts) {
    const mk = L.circleMarker([lat, lon], { radius: 5.5, color: '#fff', weight: 1, fillColor: part ? '#2e7d4f' : '#3b6ea8', fillOpacity: 0.85 }).addTo(m);
    mk.bindTooltip(`${rot} · ${mkPreco(mil * 1000)}`); mk.on('click', () => navega(id < 0 ? `#/fisguei` : `#/fisguei/${id}`));
    if (f.rua && chaveRua(rot).includes(chaveRua(f.rua).split(' ').slice(-1)[0])) destaque.push([lat, lon]);
  }
  if (destaque.length) m.fitBounds(destaque, { padding: [40, 40], maxZoom: 17 });
  else if (bairroAt && bairroAt.lat) m.setView([bairroAt.lat, bairroAt.lon], 15);
}

// ---------- ficha do Fisguei: fachada do Google e botão do 3D ----------
async function fgFachada(id, a) {
  const cfg = await mapasCfg();
  const box = $('#fg-fachada'); if (!box) return;
  const temGeo = a.lat && a.lon;
  box.innerHTML = `<div class="fg-hero">
    <div class="fg-hero-foto">${cfg.fachada && temGeo ? `<img src="/api/fachada?ref=fg${id}" alt="Fachada do imóvel (Google Street View)" id="fg-fach-img"><span class="fg-hero-cred">Fachada: Google Street View</span>` : temGeo ? `<iframe title="Street View" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?layer=c&cbll=${encodeURIComponent(a.lat + ',' + a.lon)}&cbp=11,0,0,0,0&hl=pt-BR&output=svembed"></iframe>` : '<div class="noimg">Sem localização</div>'}</div>
    <div class="fg-hero-3d">${temGeo ? `<a class="cd-btn3d btn pri" href="/condominio-3d.html?fg=${id}" target="_blank" rel="noopener"><span aria-hidden="true">◈</span> Ver a rua em 3D</a>
      <p class="muted small">O imóvel aparece destacado entre os prédios e casas da rua, com a foto de satélite no chão.</p>
      ${a.condominio_id ? `<a class="btn" href="#/condominios/${a.condominio_id}">Abrir o condomínio</a>` : ''}` : ''}</div></div>`;
  api('GET', `/api/mercado/iguais/${id}`).then((l) => {
    if (!l.length || !$('#fg-fachada')) return;
    const d = document.createElement('div'); d.className = 'card mk-iguais';
    d.innerHTML = `<b>O mesmo imóvel em mais ${l.length} anúncio${l.length > 1 ? 's' : ''}</b>
      <div class="mk-lista">${l.map((o) => `<a class="mk-linha" href="#/fisguei/${o.id}"><span class="mono small muted">FG-${String(o.id).padStart(5, '0')}</span><div style="flex:1;min-width:0">${esc(o.anunciante || 'Sem nome')}<div class="muted small">${esc([o.portal, o.publicado_em && new Date(o.publicado_em + 'T12:00').toLocaleDateString('pt-BR')].filter(Boolean).join(' · '))}</div></div>${o.anunciante_tipo === 'particular' ? '<span class="pill ok">particular</span>' : ''}<b>${brl(o.valor)}</b></a>`).join('')}</div>`;
    $('#fg-fachada').after(d);
  }).catch(() => {});
  const img = $('#fg-fach-img');
  if (img) img.addEventListener('error', () => { img.parentElement.innerHTML = `<iframe title="Street View" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?layer=c&cbll=${encodeURIComponent(a.lat + ',' + a.lon)}&cbp=11,0,0,0,0&hl=pt-BR&output=svembed"></iframe>`; }, { once: true });
}
