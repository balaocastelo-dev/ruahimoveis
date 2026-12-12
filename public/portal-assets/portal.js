// Portal do cliente (a imobiliária) · favoritos, filtros, galeria em tela cheia, fotos por ambiente,
// formulário de interesse e "compartilhar". Tudo funciona sem este arquivo
// (a página vem pronta do servidor); ele só deixa a navegação mais confortável.
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  // Nome da imobiliária (cliente): o servidor escreve no topo da página (.p-marca-n), vindo da configuração.
  var CLIENTE = ((document.querySelector('.p-marca-n') || {}).textContent || '').trim() || 'Imobiliária';
  var ATEND_24H = document.body.hasAttribute('data-atendimento-24h');
  var RESPONDE_EM_BREVE = ATEND_24H
    ? 'Recebemos seu contato. Um corretor da ' + CLIENTE + ' responde em breve. Atendimento 24 horas, todos os dias.'
    : 'Recebemos seu contato. Um corretor da ' + CLIENTE + ' responde em breve, em horário comercial.';

  // ------------------------------------------------------------ favoritos
  var CHAVE = 'hh-favoritos'; // identificador técnico (guarda os favoritos já salvos): não trocar
  function lerFavs() { try { var v = JSON.parse(localStorage.getItem(CHAVE) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function gravarFavs(l) { try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch (e) { /* aparelho sem armazenamento */ } }
  function pintarFavs() {
    var favs = lerFavs();
    $$('[data-fav]').forEach(function (b) {
      var on = favs.indexOf(b.getAttribute('data-fav')) !== -1;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (b.classList.contains('p-link')) b.textContent = on ? 'Nos seus favoritos' : 'Guardar nos favoritos';
    });
    $$('[data-fav-n]').forEach(function (n) { n.textContent = favs.length; n.hidden = !favs.length; });
    var area = $('[data-favoritos]');
    if (area) {
      var vistos = 0;
      $$('.p-cartao', area).forEach(function (c) { var on = favs.indexOf(c.getAttribute('data-codigo')) !== -1; c.hidden = !on; if (on) vistos += 1; });
      var vazio = $('[data-favoritos-vazio]', area);
      if (vazio) vazio.hidden = vistos > 0;
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-fav]');
    if (!b) return;
    e.preventDefault();
    var cod = b.getAttribute('data-fav'), favs = lerFavs(), i = favs.indexOf(cod);
    if (i === -1) favs.unshift(cod); else favs.splice(i, 1);
    gravarFavs(favs.slice(0, 100));
    pintarFavs();
  });
  pintarFavs();

  // ------------------------------------------------------------ filtros: trocar a opção já busca
  var filtros = $('[data-filtros]');
  if (filtros) $$('select', filtros).forEach(function (s) { s.addEventListener('change', function () { filtros.submit(); }); });

  // ------------------------------------------------------------ galeria em tela cheia
  var mos = $('[data-galeria]');
  var fotos = [];
  try { fotos = mos ? JSON.parse(mos.getAttribute('data-galeria')) : []; } catch (e) { fotos = []; }
  var luz, img, cont, leg, tiras, atual = 0, voltar = null, toque = null;
  function idDe(src) { var m = /(\d+)$/.exec(src); return m ? m[1] : ''; }
  function montar() {
    luz = document.createElement('div');
    luz.className = 'p-luz'; luz.hidden = true;
    luz.setAttribute('role', 'dialog'); luz.setAttribute('aria-modal', 'true'); luz.setAttribute('aria-label', 'Fotos do imóvel');
    luz.innerHTML = '<div class="p-luz-topo"><span class="p-luz-cont" aria-live="polite"></span><span class="p-luz-leg"></span><button type="button" class="p-luz-x" aria-label="Fechar (Esc)">✕</button></div>' +
      '<div class="p-luz-palco"><button type="button" class="p-luz-seta p-luz-ant" aria-label="Foto anterior">‹</button><img alt=""><button type="button" class="p-luz-seta p-luz-prox" aria-label="Próxima foto">›</button></div>' +
      '<div class="p-luz-tiras" role="group" aria-label="Miniaturas"></div>';
    document.body.appendChild(luz);
    img = $('img', luz); cont = $('.p-luz-cont', luz); leg = $('.p-luz-leg', luz); tiras = $('.p-luz-tiras', luz);
    tiras.innerHTML = fotos.map(function (f, i) { return '<button type="button" data-i="' + i + '" aria-label="Foto ' + (i + 1) + '"><img src="' + f.src + '" alt="" loading="lazy"></button>'; }).join('');
    $('.p-luz-x', luz).addEventListener('click', fechar);
    $('.p-luz-ant', luz).addEventListener('click', function () { vai(-1); });
    $('.p-luz-prox', luz).addEventListener('click', function () { vai(1); });
    tiras.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { atual = +b.getAttribute('data-i'); mostrar(); } });
    $('.p-luz-palco', luz).addEventListener('click', function (e) { if (e.target === e.currentTarget) fechar(); });
    luz.addEventListener('touchstart', function (e) { if (e.touches.length === 1) toque = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
    luz.addEventListener('touchend', function (e) {
      if (!toque) return;
      var dx = e.changedTouches[0].clientX - toque.x, dy = e.changedTouches[0].clientY - toque.y; toque = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) vai(dx < 0 ? 1 : -1);
      else if (dy > 90) fechar();
    });
    document.addEventListener('keydown', function (e) {
      if (luz.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); fechar(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); vai(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); vai(-1); }
    });
  }
  function mostrar() {
    var f = fotos[atual];
    img.classList.add('carregando');
    img.onload = function () { img.classList.remove('carregando'); };
    img.src = f.src; img.alt = f.legenda || ('Foto ' + (atual + 1));
    cont.textContent = (atual + 1) + ' / ' + fotos.length;
    leg.textContent = f.legenda || '';
    $$('button', tiras).forEach(function (b, i) { b.setAttribute('aria-current', i === atual ? 'true' : 'false'); });
    var t = tiras.children[atual]; if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'center' });
    [1, -1].forEach(function (d) { new Image().src = fotos[(atual + d + fotos.length) % fotos.length].src; });
  }
  function vai(d) { atual = (atual + d + fotos.length) % fotos.length; mostrar(); }
  function abrir(id) {
    if (!fotos.length) return;
    if (!luz) montar();
    var i = fotos.findIndex(function (f) { return idDe(f.src) === String(id); });
    atual = i < 0 ? 0 : i;
    voltar = document.activeElement;
    luz.hidden = false; document.body.classList.add('p-luz-aberta');
    mostrar();
    $('.p-luz-x', luz).focus();
  }
  function fechar() { luz.hidden = true; document.body.classList.remove('p-luz-aberta'); if (voltar && voltar.focus) voltar.focus(); }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-ver]'); if (b && fotos.length) { e.preventDefault(); abrir(b.getAttribute('data-ver')); } });

  // ------------------------------------------------------------ fotos por ambiente
  var amb = $('.p-amb');
  if (amb) amb.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var a = b.getAttribute('data-amb');
    $$('button', amb).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    $$('.p-galeria figure').forEach(function (f) { f.hidden = !!a && f.getAttribute('data-amb') !== a; });
  });

  // ------------------------------------------------------------ contato
  var form = $('[data-interesse]');
  var caixaVisita = form && $('[data-visita]', form);
  var camposVisita = form && $('[data-visita-campos]', form);
  function syncVisita() { if (camposVisita) camposVisita.hidden = !caixaVisita.checked; }
  if (caixaVisita) caixaVisita.addEventListener('change', syncVisita);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-contato]');
    if (!b || !form) return;
    e.preventDefault();
    if (caixaVisita) { caixaVisita.checked = b.getAttribute('data-contato') === 'visita'; syncVisita(); }
    var sec = $('#contato');
    sec.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    sec.classList.remove('p-contato-pisca'); void sec.offsetWidth; sec.classList.add('p-contato-pisca');
    setTimeout(function () { var n = $('[name=nome]', form); if (n) n.focus({ preventScroll: true }); }, 450);
  });
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('.p-form-msg', form), botao = $('button[type=submit]', form);
    var d = {};
    $$('input,select,textarea', form).forEach(function (c) { if (!c.name) return; d[c.name] = c.type === 'checkbox' ? c.checked : c.value; });
    var aviso = function (t, erro) { msg.hidden = false; msg.textContent = t; msg.classList.toggle('erro', !!erro); };
    if (!d.nome.trim()) return aviso('Diga seu nome.', true);
    if (d.telefone.replace(/\D/g, '').length < 10) return aviso('Confira o telefone, com DDD.', true);
    if (!d.aceite) return aviso('Marque que concorda com o uso dos dados para o contato.', true);
    botao.disabled = true; botao.textContent = 'Enviando…';
    fetch('/api/publico/portal/interesse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.j && r.j.erro || 'Não foi possível enviar.');
        form.closest('.p-contato').classList.add('enviado');
        aviso(d.visita ? 'Pedido de visita enviado. Um corretor da ' + CLIENTE + ' vai confirmar o dia e o horário com você.' : RESPONDE_EM_BREVE);
      })
      .catch(function (err) { aviso(err.message || 'Não foi possível enviar. Tente de novo ou fale pelo WhatsApp.', true); botao.disabled = false; botao.textContent = 'Enviar para o corretor'; });
  });

  // ------------------------------------------------------------ Fale Conosco
  var formF = $('[data-fale-conosco]');
  if (formF) formF.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('.p-form-msg', formF), botao = $('button[type=submit]', formF);
    var d = {};
    $$('input,select,textarea', formF).forEach(function (c) { if (!c.name) return; d[c.name] = c.type === 'checkbox' ? c.checked : c.value; });
    var aviso = function (t, erro) { msg.hidden = false; msg.textContent = t; msg.classList.toggle('erro', !!erro); };
    if (!d.nome.trim()) return aviso('Diga seu nome.', true);
    if (d.telefone.replace(/\D/g, '').length < 10) return aviso('Confira o telefone, com DDD.', true);
    if (!d.interesse) return aviso('Escolha o que você procura.', true);
    if (!d.aceite) return aviso('Marque que concorda com o uso dos dados para o contato.', true);
    botao.disabled = true; botao.textContent = 'Enviando…';
    fetch('/api/publico/portal/contato', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.j && r.j.erro || 'Não foi possível enviar.');
        formF.closest('.p-contato').classList.add('enviado');
        aviso(RESPONDE_EM_BREVE);
      })
      .catch(function (err) { aviso(err.message || 'Não foi possível enviar. Tente de novo ou fale pelo WhatsApp.', true); botao.disabled = false; botao.textContent = 'Enviar mensagem'; });
  });

  // ------------------------------------------------------------ guia de bairro: contato
  var formB = $('[data-bairro-contato]');
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-motivo]');
    if (!b || !formB) return;
    e.preventDefault();
    var sel = $('[name=motivo]', formB); if (sel) sel.value = b.getAttribute('data-motivo');
    var sec = $('#contato');
    sec.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    sec.classList.remove('p-contato-pisca'); void sec.offsetWidth; sec.classList.add('p-contato-pisca');
    setTimeout(function () { var n = $('[name=nome]', formB); if (n) n.focus({ preventScroll: true }); }, 450);
  });
  if (formB) formB.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('.p-form-msg', formB), botao = $('button[type=submit]', formB);
    var d = {};
    $$('input,select,textarea', formB).forEach(function (c) { if (!c.name) return; d[c.name] = c.type === 'checkbox' ? c.checked : c.value; });
    var aviso = function (t, erro) { msg.hidden = false; msg.textContent = t; msg.classList.toggle('erro', !!erro); };
    if (!d.nome.trim()) return aviso('Diga seu nome.', true);
    if (d.telefone.replace(/\D/g, '').length < 10) return aviso('Confira o telefone, com DDD.', true);
    if (!d.aceite) return aviso('Marque que concorda com o uso dos dados para o contato.', true);
    botao.disabled = true; botao.textContent = 'Enviando…';
    fetch('/api/publico/bairros/contato', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.j && r.j.erro || 'Não foi possível enviar.');
        formB.closest('.p-contato').classList.add('enviado');
        aviso(d.motivo === 'vender' ? 'Recebemos seu contato. Um corretor da ' + CLIENTE + ' vai falar com você sobre o seu imóvel.' : RESPONDE_EM_BREVE);
      })
      .catch(function (err) { aviso(err.message || 'Não foi possível enviar. Tente de novo.', true); botao.disabled = false; botao.textContent = 'Enviar para a ' + CLIENTE; });
  });

  // ------------------------------------------------------------ Clube Signature: pedir acesso aos valores
  var formS = $('[data-clube]');
  if (formS) formS.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('.p-form-msg', formS), botao = $('button[type=submit]', formS);
    var d = {};
    $$('input,select,textarea', formS).forEach(function (c) { if (!c.name) return; d[c.name] = c.type === 'checkbox' ? c.checked : c.value; });
    var aviso = function (t, erro) { msg.hidden = false; msg.textContent = t; msg.classList.toggle('erro', !!erro); };
    if (!d.nome.trim()) return aviso('Diga seu nome.', true);
    if (d.telefone.replace(/\D/g, '').length < 10) return aviso('Confira o telefone, com DDD.', true);
    if (!d.aceite) return aviso('Marque que concorda com o uso dos dados para o contato.', true);
    botao.disabled = true; botao.textContent = 'Enviando…';
    fetch('/api/publico/portal/signature', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.j && r.j.erro || 'Não foi possível enviar.');
        aviso('Bem-vindo ao Clube Signature. Liberando os valores…');
        setTimeout(function () { location.reload(); }, 900);
      })
      .catch(function (err) { aviso(err.message || 'Não foi possível enviar. Tente de novo.', true); botao.disabled = false; botao.textContent = 'Entrar para o Clube Signature'; });
  });

  // ------------------------------------------------------------ revelar ao rolar (revista e Signature)
  var revelar = $$('[data-revelar]');
  if (revelar.length && 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('js-revelar');
    var obs = new IntersectionObserver(function (es) {
      es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('visto'); obs.unobserve(x.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revelar.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight) el.classList.add('visto'); else obs.observe(el);
    });
  }

  // Guia de bairro no jeito do artigo: no celular o sumário começa fechado.
  var sumarioBairro = $('.b-leitura .sumario');
  if (sumarioBairro && window.matchMedia('(max-width: 1100px)').matches) sumarioBairro.open = false;

  // ------------------------------------------------------------ galeria no cartão da vitrine (setas e arraste, sem abrir o anúncio)
  function preFoto(url) {
    if (!url) return;
    var i = new Image();
    i.decoding = 'async';
    i.src = url;
  }
  function vaiFoto(box, dir) {
    var fotos;
    try { fotos = JSON.parse(box.getAttribute('data-fotos') || '[]'); } catch (e) { return; }
    if (fotos.length < 2) return;
    var i = (Number(box.getAttribute('data-i') || 0) + dir + fotos.length) % fotos.length;
    box.setAttribute('data-i', String(i));
    var img = box.querySelector('img');
    if (img) { img.src = fotos[i]; img.alt = 'Foto ' + (i + 1) + ' de ' + fotos.length; }
    var n = box.querySelector('.p-cartao-n');
    if (n) n.textContent = (i + 1) + '/' + fotos.length;
    preFoto(fotos[(i + 1) % fotos.length]);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-foto]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    var box = b.closest('.p-cartao-img');
    if (box) vaiFoto(box, +b.getAttribute('data-foto'));
  });
  var swipe = null;
  document.addEventListener('pointerdown', function (e) {
    var box = e.target.closest && e.target.closest('.p-cartao-img[data-fotos]');
    if (!box || e.button || (e.target.closest && e.target.closest('.p-cartao-seta, .p-fav, button'))) return;
    swipe = { box: box, x: e.clientX, y: e.clientY, ok: false };
  }, true);
  document.addEventListener('pointerup', function (e) {
    if (!swipe) return;
    var dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { swipe.ok = true; vaiFoto(swipe.box, dx < 0 ? 1 : -1); }
    var s = swipe; swipe = s.ok ? s : null;
  }, true);
  document.addEventListener('click', function (e) {
    if (!swipe || !swipe.ok) return;
    e.preventDefault();
    e.stopPropagation();
    swipe = null;
  }, true);

  // ------------------------------------------------------------ compartilhar
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-compartilhar]'); if (!b) return;
    var url = b.getAttribute('data-compartilhar'), titulo = b.getAttribute('data-titulo') || document.title;
    var texto = b.getAttribute('data-texto') || '';
    var msg = texto ? texto + '\n' + url : url;
    if (navigator.share) { navigator.share({ title: titulo, text: texto || titulo, url: url }).catch(function () {}); return; }
    var feito = function () { var t = b.textContent; b.textContent = 'Link copiado'; setTimeout(function () { b.textContent = t; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(msg).then(feito, function () {});
  });
})();

/* ---------------------------------------- contador das Oportunidades Caixa */
/* O prazo vem escrito no HTML com o fuso de Sao Paulo por extenso, entao o
   navegador nao tem o que adivinhar. Quando a data chega, o relogio para e diz
   que encerrou -- em vez de contar para tras. */
(function () {
  var alvos = document.querySelectorAll('[data-prazo]');
  if (!alvos.length) return;

  function escreve(el, ms) {
    var saida = el.querySelector('[data-conta]');
    if (!saida) return;
    if (ms <= 0) { saida.textContent = 'encerrado'; el.classList.remove('oc-urgente'); return true; }
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), seg = s % 60;
    var partes = [];
    if (d) partes.push(d + (d === 1 ? ' dia' : ' dias'));
    if (d || h) partes.push(h + 'h');
    partes.push(m + 'min');
    if (d === 0) partes.push(seg + 's');
    saida.textContent = partes.join(' ');
    el.classList.toggle('oc-urgente', s < 86400);
    el.classList.toggle('v-urgente', s < 86400);
    return false;
  }

  function tique() {
    var agora = Date.now();
    var acabou = true;
    for (var i = 0; i < alvos.length; i++) {
      var quando = Date.parse(alvos[i].getAttribute('data-prazo'));
      if (!isFinite(quando)) continue;
      if (!escreve(alvos[i], quando - agora)) acabou = false;
    }
    if (acabou) clearInterval(relogio);
  }
  tique();
  var relogio = setInterval(tique, 1000);
})();
// Abertura em faixas: "Mostrar mais" revela mais 12 cartões da faixa (todos já estão no HTML, escondidos).
(function () {
  'use strict';
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-faixa-mais]');
    if (!b) return;
    var faixa = b.closest('.v-faixa');
    if (!faixa) return;
    var passo = parseInt(b.getAttribute('data-faixa-mais'), 10) || 12;
    var escondidos = faixa.querySelectorAll('.v-extra[hidden]');
    for (var i = 0; i < escondidos.length && i < passo; i++) escondidos[i].hidden = false;
    var resta = faixa.querySelectorAll('.v-extra[hidden]').length;
    if (!resta) { b.hidden = true; return; }
    b.textContent = 'Mostrar mais ' + Math.min(passo, resta);
  });
})();
