// Condomínios · índice público: busca na hora, filtros por tipo/bairro, "só com imóveis", ordenação e A–Z.
// Sem JavaScript a página funciona igual pela busca do servidor (?q=, ?tipo=, ?bairro=).
(function () {
  var raiz = document.querySelector('[data-cd-dir]');
  if (!raiz) return;
  var chave = function (s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  var campo = document.querySelector('[data-cd-q]');
  var form = document.querySelector('[data-cd-busca]');
  var grupos = raiz.querySelector('[data-cd-grupos]');
  var az = raiz.querySelector('[data-cd-az]');
  var conta = raiz.querySelector('[data-cd-conta]');
  var vazio = raiz.querySelector('[data-cd-vazio]');
  var ordemSel = raiz.querySelector('[data-cd-ordem]');
  var soBtn = raiz.querySelector('[data-cd-so-imoveis]');
  var destaques = document.querySelector('[data-cd-destaques]');
  var cards = destaques ? [].slice.call(destaques.querySelectorAll('.cd-card')) : [];
  var itens = [].slice.call(grupos.querySelectorAll('li'));
  var total = itens.length;
  var url = new URL(location.href);
  var estado = {
    q: campo ? campo.value : '',
    tipo: url.searchParams.get('tipo') || '',
    bairro: chave(url.searchParams.get('bairro') || ''),
    so: false,
    ordem: 'nome'
  };
  // o servidor já filtrou por ?q/?tipo/?bairro: com JS a lista completa volta e o filtro roda aqui
  var filtradoNoServidor = !!(url.searchParams.get('q') || url.searchParams.get('tipo') || url.searchParams.get('bairro'));
  if (soBtn) soBtn.hidden = false;
  var fmt = function (n) { return n.toLocaleString('pt-BR'); };
  var letraDe = function (li) { var l = (li.getAttribute('data-k') || '').charAt(0); return /[A-Z]/.test(l) ? l : '#'; };
  var idLetra = function (l) { return l === '#' ? 'num' : l.toLowerCase(); };

  // texto de busca de cada item: nome + bairro + tipo, tirado do próprio link (uma vez só)
  var textos = new WeakMap();
  var textoDe = function (el) {
    var t = textos.get(el);
    if (t == null) { var a = el.querySelector('a'); t = chave((a ? a.textContent : el.textContent) + ' Campinas'); textos.set(el, t); }
    return t;
  };
  var bairroDe = function (li) { var i = li.querySelector('.cd-l-info'); return li.hasAttribute('data-b') && i ? i.textContent.split(' · ')[0] : ''; };
  function passa(el, partes) {
    var n = textoDe(el);
    for (var i = 0; i < partes.length; i++) if (n.indexOf(partes[i]) < 0) return false;
    if (estado.tipo && el.getAttribute('data-t') !== estado.tipo) return false;
    if (estado.bairro && el.getAttribute('data-b') !== estado.bairro) return false;
    if (estado.so && !el.hasAttribute('data-v') && !el.classList.contains('cd-card')) return false;
    return true;
  }

  function desenhar() {
    var partes = chave(estado.q).split(' ').filter(Boolean);
    var vis = itens.filter(function (li) { return passa(li, partes); });
    var mapa = new Map(), ordem = [];
    var cmpNome = function (a, b) { return (a.getAttribute('data-k') || '').localeCompare(b.getAttribute('data-k') || '', 'pt-BR'); };
    if (estado.ordem === 'bairro') {
      vis.sort(function (a, b) { var x = bairroDe(a), y = bairroDe(b); return (!x) - (!y) || x.localeCompare(y, 'pt-BR') || cmpNome(a, b); });
      vis.forEach(function (li) { var g = bairroDe(li) || 'Sem bairro informado'; if (!mapa.has(g)) { mapa.set(g, []); ordem.push(g); } mapa.get(g).push(li); });
    } else if (estado.ordem === 'unidades') {
      vis.sort(function (a, b) { return (+b.getAttribute('data-u') || 0) - (+a.getAttribute('data-u') || 0) || cmpNome(a, b); });
      mapa.set('', vis); ordem.push('');
    } else {
      vis.sort(cmpNome);
      vis.forEach(function (li) { var l = letraDe(li); if (!mapa.has(l)) { mapa.set(l, []); ordem.push(l); } mapa.get(l).push(li); });
      ordem.sort(function (a, b) { return (a === '#') - (b === '#') || a.localeCompare(b); });
    }
    var frag = document.createDocumentFragment();
    ordem.forEach(function (g, i) {
      var sec = document.createElement('section');
      sec.className = 'cd-grupo';
      var ul = document.createElement('ul');
      ul.className = 'cd-lista'; ul.setAttribute('role', 'list');
      if (g) {
        var h = document.createElement('h3');
        h.className = 'cd-letra';
        h.textContent = g;
        var id = estado.ordem === 'nome' ? 'letra-' + idLetra(g) : 'grupo-' + i;
        sec.id = id; h.id = 'cd-g-' + id; sec.setAttribute('aria-labelledby', h.id);
        sec.appendChild(h);
      }
      mapa.get(g).forEach(function (li) { ul.appendChild(li); });
      sec.appendChild(ul);
      frag.appendChild(sec);
    });
    grupos.replaceChildren(frag);
    if (az) {
      az.hidden = estado.ordem !== 'nome' || vis.length < 40;
      az.replaceChildren.apply(az, ordem.filter(function () { return estado.ordem === 'nome'; }).map(function (l) {
        var a = document.createElement('a'); a.href = '#letra-' + idLetra(l); a.textContent = l; return a;
      }));
    }
    var nCards = 0;
    cards.forEach(function (c) { var ok = passa(c, partes); c.hidden = !ok; if (ok) nCards++; });
    if (destaques) destaques.hidden = nCards === 0;
    vazio.hidden = vis.length > 0;
    var filtrando = partes.length || estado.tipo || estado.bairro || estado.so;
    conta.textContent = filtrando
      ? fmt(vis.length) + ' de ' + fmt(total) + ' condomínios' + (estado.q.trim() ? ' para “' + estado.q.trim() + '”' : '') + '.'
      : fmt(total) + ' condomínios, ' + (estado.ordem === 'nome' ? 'de A a Z pelo nome.' : estado.ordem === 'bairro' ? 'por bairro.' : 'dos maiores para os menores.');
    raiz.querySelectorAll('[data-cd-tipo]').forEach(function (a) { if (a.getAttribute('data-cd-tipo') === estado.tipo) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    raiz.querySelectorAll('[data-cd-bairro]').forEach(function (a) { if (a.getAttribute('data-cd-bairro') === estado.bairro) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    if (soBtn) soBtn.setAttribute('aria-pressed', estado.so ? 'true' : 'false');
    // o endereço acompanha a busca (dá para compartilhar e voltar), sem recarregar
    var u = new URL(location.href);
    ['q', 'tipo', 'bairro'].forEach(function (k) { u.searchParams.delete(k); });
    if (estado.q.trim()) u.searchParams.set('q', estado.q.trim());
    if (estado.tipo) u.searchParams.set('tipo', estado.tipo);
    if (estado.bairro) { var b = raiz.querySelector('[data-cd-bairro="' + estado.bairro + '"]'); u.searchParams.set('bairro', b ? b.firstChild.textContent.trim() : estado.bairro); }
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  // com o servidor tendo filtrado, a lista do HTML é parcial: busca a completa uma vez
  function completar(depois) {
    if (!filtradoNoServidor) return depois();
    fetch('/condominios', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : Promise.reject(); }).then(function (t) {
      var doc = new DOMParser().parseFromString(t, 'text/html');
      var novos = [].slice.call(doc.querySelectorAll('[data-cd-grupos] li'));
      if (novos.length) { itens = novos.map(function (li) { return document.importNode(li, true); }); total = itens.length; }
      var novosCards = [].slice.call(doc.querySelectorAll('[data-cd-destaques] .cd-card'));
      if (novosCards.length && destaques) {
        var ul = destaques.querySelector('.cd-cards');
        cards = novosCards.map(function (c) { return document.importNode(c, true); });
        ul.replaceChildren.apply(ul, cards);
      }
      filtradoNoServidor = false; depois();
    }).catch(function () { depois(); });
  }

  var t = null;
  if (campo) campo.addEventListener('input', function () {
    clearTimeout(t);
    t = setTimeout(function () { estado.q = campo.value; completar(desenhar); }, 120);
  });
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault(); estado.q = campo.value;
    completar(function () { desenhar(); raiz.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
  });
  raiz.addEventListener('click', function (e) {
    var a = e.target.closest('[data-cd-tipo],[data-cd-bairro],[data-cd-so-imoveis]');
    if (!a) return;
    e.preventDefault();
    if (a.hasAttribute('data-cd-tipo')) estado.tipo = a.getAttribute('data-cd-tipo');
    else if (a.hasAttribute('data-cd-bairro')) { var b = a.getAttribute('data-cd-bairro'); estado.bairro = estado.bairro === b ? '' : b; if (estado.bairro) { estado.q = ''; if (campo) campo.value = ''; } }
    else estado.so = !estado.so;
    completar(desenhar);
  });
  if (ordemSel) ordemSel.addEventListener('change', function () { estado.ordem = ordemSel.value; completar(desenhar); });
})();
