// Google Ads · "Anunciar no Google" na ficha do imóvel: prévia, edição e criação da campanha (sempre PAUSADA).
// Carregado sob demanda pelo app.js (carrega('ads')). Usa as funções globais do app: api, modal, toast, esc, copiar, ME.
/* global api, modal, fechaModal, toast, esc, copiar, comBotao, ACT, ME, $ */
let ADS = null; // { id, previa }

const adsBr = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function adsConta(t, max) { const n = String(t || '').length; return `<span class="ads-cont${n > max ? ' over' : ''}">${n}/${max}</span>`; }

function adsParametros() {
  const f = document.getElementById('ads-form');
  if (!f) return {};
  const v = (n) => (f.elements[n] ? f.elements[n].value : '');
  return {
    negocio: v('negocio') || undefined, orcamento: v('orcamento'), cpcMax: v('cpcMax'), raioKm: v('raioKm'),
    titulos: [...f.querySelectorAll('[name=titulo]')].map((i) => i.value.trim()).filter(Boolean),
    descricoes: [...f.querySelectorAll('[name=descricao]')].map((i) => i.value.trim()).filter(Boolean),
  };
}
function adsQuery(p, comTextos) {
  const q = new URLSearchParams();
  for (const k of ['negocio', 'orcamento', 'cpcMax', 'raioKm']) if (p[k]) q.set(k, p[k]);
  if (comTextos) { (p.titulos || []).forEach((t) => q.append('titulos', t)); (p.descricoes || []).forEach((t) => q.append('descricoes', t)); }
  return q.toString();
}

function adsPreviaHtml(a) {
  const t = a.titulos; const d = a.descricoes;
  return `<div class="ads-serp" aria-label="Prévia do anúncio na pesquisa do Google">
    <div class="ads-serp-top"><span class="ads-serp-ico" aria-hidden="true">H</span><div><b>HOUSE Gestão Imobiliária</b><div class="ads-serp-url">${esc(a.dominio)} › ${esc(a.caminho1)} › ${esc(a.caminho2)}</div></div></div>
    <div class="ads-serp-pat">Patrocinado</div>
    <div class="ads-serp-tit">${esc(t.slice(0, 3).join(' | '))}</div>
    <div class="ads-serp-desc">${esc(d.slice(0, 2).join(' '))}</div>
  </div>
  <p class="small muted" style="margin:6px 0 0">O Google combina os títulos e as descrições sozinho; esta é uma das combinações.</p>`;
}

function adsTela(r) {
  const a = r.anuncio; const e = r.estado;
  const podeConectar = ME && ['adm', 'gestor'].includes(ME.perfil);
  const bloqueio = a.problemas.length ? a.problemas.join(' ') : a.erros.length ? a.erros.join(' ') : null;
  const motivoApi = !e.appPronto ? `Falta configurar no servidor: ${e.faltam.join('; ')}.` : !e.conectado ? 'O Google Ads ainda não está conectado.' : null;
  const titulos = Array.from({ length: 15 }, (_, i) => a.titulos[i] || '');
  const descs = Array.from({ length: 4 }, (_, i) => a.descricoes[i] || '');
  const mensal = a.orcamentoDiario * 30.4;
  return `<div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px"><div><h2 style="margin:0">Anunciar no Google</h2>
      <div class="muted small mono">${esc(a.codigo)} · ${esc(r.titulo || '')}</div></div>
      <span class="pill ${e.conectado ? 'ok' : 'warn'}">${e.conectado ? `Google Ads ${esc(e.conta)} conectado` : `Google Ads ${esc(e.conta)} não conectado`}</span></div>
    <div class="banner" style="margin:12px 0">A campanha nasce <b>pausada</b>: nada roda e nada é cobrado. Para ativar, alguém liga a campanha no Google Ads depois de cadastrar a forma de pagamento.</div>
    ${bloqueio ? `<div class="banner warn" style="margin:0 0 12px"><b>Não dá para anunciar ainda.</b> ${esc(bloqueio)}</div>` : ''}
    <form id="ads-form" class="ads-grade">
      <div>
        <h3>Orçamento e alcance</h3>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <label class="f" style="flex:1;min-width:120px">Orçamento diário (R$)<input class="inp" name="orcamento" inputmode="decimal" value="${esc(adsBr(a.orcamentoDiario))}"></label>
          <label class="f" style="flex:1;min-width:120px">CPC máximo (R$)<input class="inp" name="cpcMax" inputmode="decimal" value="${esc(adsBr(a.cpcMax))}"></label>
          <label class="f" style="flex:1;min-width:100px">Raio (km)<input class="inp" name="raioKm" inputmode="numeric" value="${esc(a.geo.raioKm)}"></label>
          <label class="f" style="flex:1;min-width:120px">Negócio<select class="inp" name="negocio"><option value="venda" ${a.negocio === 'venda' ? 'selected' : ''}>Venda</option><option value="locacao" ${a.negocio === 'locacao' ? 'selected' : ''}>Aluguel</option></select></label>
        </div>
        <p class="small muted" style="margin:6px 0 0">Sugerido: R$ ${adsBr(a.sugestao.diario)} por dia e CPC até R$ ${adsBr(a.sugestao.cpcMax)}. Teto de cerca de R$ ${adsBr(mensal)} por mês, só depois de ativar. Lance CPC manual, só na Pesquisa do Google, raio de ${esc(a.geo.raioKm)} km do ${esc(a.geo.origem)} (${esc(a.geo.cidade)}), em português.</p>
        <button type="button" class="btn sm" data-act="ads-atualiza" style="margin-top:8px">Atualizar prévia</button>
        <h3 style="margin-top:16px">Títulos (até 30 caracteres)</h3>
        <div class="ads-lista">${titulos.map((t, i) => `<label class="ads-campo"><span class="muted small">${i + 1}</span><input class="inp" name="titulo" maxlength="30" value="${esc(t)}" data-max="30">${adsConta(t, 30)}</label>`).join('')}</div>
        <h3 style="margin-top:16px">Descrições (até 90 caracteres)</h3>
        <div class="ads-lista">${descs.map((t, i) => `<label class="ads-campo"><span class="muted small">${i + 1}</span><textarea class="inp" name="descricao" maxlength="90" rows="2" data-max="90">${esc(t)}</textarea>${adsConta(t, 90)}</label>`).join('')}</div>
      </div>
      <div>
        <h3>Prévia</h3>
        <div id="ads-previa">${adsPreviaHtml(a)}</div>
        <p class="small" style="margin:10px 0 0"><b>URL final:</b> <a href="${esc(a.urlFinal)}" target="_blank" rel="noopener" class="mono" style="word-break:break-all">${esc(a.urlFinal)}</a></p>
        <h3 style="margin-top:16px">Palavras-chave (${a.palavras.length})</h3>
        <div class="ads-chips">${a.palavras.map((p) => `<span class="ads-chip" title="${p.correspondencia === 'EXACT' ? 'Correspondência exata' : 'Correspondência de frase'}">${p.correspondencia === 'EXACT' ? `[${esc(p.texto)}]` : `"${esc(p.texto)}"`}</span>`).join('')}</div>
        <details style="margin-top:12px"><summary><b>Palavras negativas (${a.negativas.length})</b> <span class="muted small">evitam cliques que não viram cliente</span></summary>
          <div class="ads-chips" style="margin-top:8px">${a.negativas.map((n) => `<span class="ads-chip neg">−${esc(n)}</span>`).join('')}</div></details>
        ${r.historico && r.historico.length ? `<h3 style="margin-top:16px">Histórico deste imóvel</h3><div class="list">${r.historico.map((h) => `<div class="item"><div><div class="small"><span class="pill ${h.status === 'pausada' ? 'ok' : h.status === 'erro' ? 'bad' : ''}">${esc(h.status)}</span> ${esc(String(h.criado_em || '').slice(0, 16))}${h.campanha_id ? ` · campanha <span class="mono">${esc(h.campanha_id)}</span>` : ''}</div>${h.erro ? `<div class="small muted">${esc(h.erro)}</div>` : ''}</div></div>`).join('')}</div>` : ''}
      </div>
    </form>
    <div class="row" style="margin-top:16px;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn pri" data-act="ads-criar" ${bloqueio || motivoApi ? 'disabled' : ''} title="${esc(motivoApi || bloqueio || 'Cria a campanha, o grupo, o anúncio e as palavras, tudo pausado')}">Criar campanha pausada no Google Ads</button>
      <button type="button" class="btn" data-act="ads-csv" ${a.problemas.length ? 'disabled' : ''}>Baixar CSV (Google Ads Editor)</button>
      <button type="button" class="btn" data-act="ads-copiar">Copiar texto</button>
      ${podeConectar && e.appPronto && !e.conectado ? '<button type="button" class="btn" data-act="ads-conectar">Conectar Google Ads</button>' : ''}
      <span class="sp"></span><button type="button" class="btn" data-fecha>Fechar</button>
    </div>
    ${motivoApi ? `<p class="small muted" style="margin:8px 0 0">${esc(motivoApi)} Enquanto isso, o CSV abre no Google Ads Editor (Arquivo › Importar) e o texto pode ser colado no Google Ads.</p>` : ''}
    <div id="ads-resultado"></div>`;
}

async function abrirAds(id, params) {
  const r = await api('GET', `/api/ads/imoveis/${id}/previa${params ? '?' + params : ''}`);
  ADS = { id, previa: r };
  modal(adsTela(r), { segura: true });
  const m = document.querySelector('#modal .modal'); if (m) m.classList.add('ads-modal');
}
window.abrirAds = abrirAds;

document.addEventListener('input', (e) => {
  const i = e.target.closest('#ads-form [data-max]');
  if (!i) return;
  const c = i.parentElement.querySelector('.ads-cont'); const max = Number(i.dataset.max);
  if (c) { c.textContent = `${i.value.length}/${max}`; c.classList.toggle('over', i.value.length > max); }
});

ACT['ads-atualiza'] = (el) => comBotao(el, async () => {
  const p = adsParametros();
  const r = await api('GET', `/api/ads/imoveis/${ADS.id}/previa?${adsQuery(p, true)}`);
  ADS.previa = r;
  const m = document.querySelector('#modal .modal'); m.innerHTML = adsTela(r);
});
ACT['ads-copiar'] = async () => {
  const p = adsParametros();
  const r = await api('GET', `/api/ads/imoveis/${ADS.id}/previa?${adsQuery(p, true)}`);
  copiar(r.texto);
};
ACT['ads-csv'] = (el) => comBotao(el, async () => {
  const p = adsParametros();
  const r = await fetch(`/api/ads/imoveis/${ADS.id}/csv?${adsQuery(p, true)}`, { credentials: 'same-origin' });
  if (!r.ok) { let j = null; try { j = await r.json(); } catch {} throw new Error((j && j.erro) || `Erro ${r.status}`); }
  const b = await r.blob();
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `google-ads-${String(ADS.previa.anuncio.codigo).toLowerCase()}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast('CSV baixado. No Google Ads Editor: Conta › Importar › Do arquivo.');
});
ACT['ads-criar'] = (el) => comBotao(el, async () => {
  const p = adsParametros();
  if (!window.confirm('Criar a campanha no Google Ads? Ela nasce PAUSADA: não roda e não gasta até alguém ativar lá.')) return;
  const r = await api('POST', `/api/ads/imoveis/${ADS.id}/criar`, { ...p, orcamento: p.orcamento, cpcMax: p.cpcMax });
  document.getElementById('ads-resultado').innerHTML = `<div class="sug" style="margin-top:12px"><b>Campanha criada e pausada.</b> ID <span class="mono">${esc(r.campanhaId)}</span> na conta ${esc(r.conta)}. ${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">Abrir no Google Ads</a>` : ''}</div>`;
  toast('Campanha criada pausada no Google Ads');
});
ACT['ads-conectar'] = (el) => comBotao(el, async () => { const r = await api('GET', '/api/ads/conectar'); location.href = r.url; });
