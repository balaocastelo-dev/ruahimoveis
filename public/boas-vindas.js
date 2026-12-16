// Boas-vindas do administrativo: resumo do dia e QR code do WhatsApp da HOUSE.
// Sem a ponte, a tela mostra o aviso e segue. Corretor não vê este cartão.

let _bvTimer = null;

function boasVindasPara() {
  clearInterval(_bvTimer);
  _bvTimer = null;
}

function bvPulado() {
  try { return sessionStorage.getItem('hh-bv-pular') === '1'; } catch { return false; }
}

async function boasVindasTalvez(forcar) {
  if (!ME || ME.perfil !== 'adm') return;
  if (typeof EMBUTIDO !== 'undefined' && EMBUTIDO) return;
  if (!forcar && bvPulado()) return;
  if (document.getElementById('bv')) return;
  const velo = document.createElement('div');
  velo.id = 'bv';
  velo.className = 'bv-velo';
  velo.innerHTML = '<div class="bv-caixa card" role="dialog" aria-modal="true" aria-labelledby="bv-t"><p class="muted">Carregando…</p></div>';
  document.body.appendChild(velo);
  await bvDesenha();
  boasVindasPara();
  _bvTimer = setInterval(bvDesenha, 4000);
}

function bvFecha(pular) {
  boasVindasPara();
  const el = document.getElementById('bv');
  if (el) el.remove();
  if (pular) { try { sessionStorage.setItem('hh-bv-pular', '1'); } catch { /* sessão privada: só fecha agora */ } }
}

function bvQr(w) {
  if (!w) return '';
  if (w.aviso) return `<div class="banner warn">${esc(w.aviso)}</div>`;
  if (w.estado === 'conectado') {
    return `<div class="banner" style="background:var(--ok-bg)"><b>WhatsApp conectado</b>${w.numero ? ` · ${esc(tel(w.numero) || w.numero)}` : ''}</div>` + '<p><a class="btn sm" href="#/whats/conversas?fila=todas" data-act="bv-ir">Ver as conversas do WhatsApp</a></p>';
  }
  const img = w.qr && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(w.qr)
    ? `<p><img class="bv-qr" src="${w.qr}" width="280" height="280" alt="QR code para conectar o WhatsApp da HOUSE"></p>`
    : '<div class="banner info">O QR code aparece aqui assim que a ponte gerar. Esta tela atualiza sozinha.</div>';
  return `${img}<p class="small">No celular: <b>WhatsApp &gt; Aparelhos conectados &gt; Conectar aparelho</b>.</p>${w.orientacao ? `<p class="small">${esc(w.orientacao)}</p>` : ''}`;
}

function bvNum(n) { return n == null ? '—' : Number(n).toLocaleString('pt-BR'); }

async function bvDesenha() {
  const velo = document.getElementById('bv');
  if (!velo) { boasVindasPara(); return; }
  let d;
  try { d = await api('GET', '/api/boas-vindas'); }
  catch (e) {
    const caixa = velo.querySelector('.bv-caixa');
    if (caixa) caixa.innerHTML = `<h1 id="bv-t">Bem-vindo(a) à HOUSE</h1><div class="banner warn">${esc(e.message)}</div><div class="row"><span class="sp"></span><button type="button" class="btn" data-act="bv-pular">Pular por agora</button></div>`;
    return;
  }
  const dia = d.dia || {};
  const links = dia.links || {};
  const casa = 'HOUSE';
  const card = (href, n, rotulo) => `<a class="card kpi" href="${esc(href || '#/painel')}" data-act="bv-ir"><div class="n">${bvNum(n)}</div><div class="l">${esc(rotulo)}</div></a>`;
  const caixa = velo.querySelector('.bv-caixa');
  if (!caixa) return;
  const sig = JSON.stringify({
    nome: d.nome,
    leads: dia.leads_novos, sem: dia.sem_contato, vis: dia.visitas_hoje, pend: dia.imoveis_pendentes,
    estado: d.whatsapp && d.whatsapp.estado, qr: d.whatsapp && d.whatsapp.qr, numero: d.whatsapp && d.whatsapp.numero, aviso: d.whatsapp && d.whatsapp.aviso,
  });
  if (velo.dataset.sig === sig) return;
  velo.dataset.sig = sig;
  const foco = document.activeElement && caixa.contains(document.activeElement) ? document.activeElement.dataset.act : '';
  caixa.innerHTML = `<h1 id="bv-t">Bem-vindo(a) à ${esc(casa)}, ${esc(d.nome || ME.nome)}</h1>
    <p class="eyebrow depois">${dia.data ? new Date(dia.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : ''}</p>
    <div class="grid g4" style="margin:12px 0">
      ${card(links.leads_novos, dia.leads_novos, 'Leads novos')}
      ${card(links.sem_contato, dia.sem_contato, 'Sem contato')}
      ${card(links.visitas_hoje, dia.visitas_hoje, 'Visitas de hoje')}
      ${card(links.imoveis_pendentes, dia.imoveis_pendentes, 'Imóveis pendentes de aprovação')}
    </div>
    <h2>WhatsApp da HOUSE</h2>
    ${bvQr(d.whatsapp)}
    <div class="row" style="margin-top:12px;gap:8px">
      <button type="button" class="btn danger" data-act="bv-desconectar">Desconectar</button>
      <span class="sp"></span>
      <button type="button" class="btn" data-act="bv-pular">Pular por agora</button>
    </div>`;
  if (foco) { const b = caixa.querySelector(`[data-act="${foco}"]`); if (b) b.focus(); }
}

ACT['bv-pular'] = () => bvFecha(true);
ACT['bv-ir'] = (el) => { bvFecha(false); if (el && el.getAttribute('href')) navega(el.getAttribute('href')); };
ACT['bv-desconectar'] = (el) => comBotao(el, async () => {
  if (!confirm('Desconectar o WhatsApp da HOUSE? O QR code volta para parear de novo.')) return;
  await api('POST', '/api/boas-vindas/desconectar', {});
  toast('WhatsApp desconectado');
  await bvDesenha();
});
ACT['boas-vindas'] = () => {
  try { sessionStorage.removeItem('hh-bv-pular'); } catch { /* ignora */ }
  const velho = document.getElementById('bv');
  if (velho) velho.remove();
  boasVindasTalvez(true);
};
