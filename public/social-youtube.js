/* Redes e publicações · YouTube Shorts (cartão em #/redes/contas). Usa esc(), api(), ACT, comBotao(), veTudo() do app.js.
   O vídeo é montado fora do sistema (robô no GitHub Actions) e enviado ao canal conectado aqui. Desligado por padrão. */
'use strict';

const YT_ST = { fila: ['Na fila', 'info'], renderizando: ['Montando…', 'info'], publicado: ['Publicado', 'ok'], erro: ['Erro', 'bad'], cancelado: ['Cancelado', ''] };

async function rsYoutube(disp) {
  const alvo = document.getElementById('rs-youtube');
  if (!alvo) return;
  const y = await api('GET', '/api/social/youtube');
  const a = y.ajustes;
  const pode = veTudo() && !(disp && disp.demonstracao);
  const conta = y.conta;
  const est = (id) => (y.estilos.find((e) => e.id === id) || { nome: id }).nome;
  alvo.innerHTML = `<div class="card rs-conta" style="margin-top:16px">
    <div class="row"><span class="rs-r rs-r-youtube grande" style="background:#FF0000;color:#fff">Y</span><h2 style="margin:0">YouTube Shorts</h2><span class="sp"></span>
      ${conta ? '<span class="pill ok">conectado</span>' : '<span class="pill">não conectado</span>'}
      ${a.ligado ? '<span class="pill ok">ligado</span>' : '<span class="pill">desligado</span>'}</div>
    <p class="muted small">Vídeo vertical de 30 a 59 s de cada imóvel do portal: as fotos em movimento, legenda grande, o logo e uma narração bem-humorada
      (três estilos que se alternam: ${y.estilos.map((e) => esc(e.nome)).join(', ')}). O texto usa só o que está na ficha do imóvel, sem endereço e sem preço.
      O vídeo é montado pelo robô fora do sistema e enviado ao canal conectado.</p>
    ${conta ? `<div class="list"><div class="item"><div style="flex:1;min-width:0"><div class="t">${esc(conta.nome || conta.conta_id)} ${conta.usuario ? `<span class="muted">${esc(conta.usuario)}</span>` : ''}</div>
      <div class="muted small">conectado ${dataBR(conta.conectado_em)}${conta.ultimo_erro ? ` · <span class="bad-t">último erro: ${esc(conta.ultimo_erro)}</span>` : ''}</div></div></div></div>` : ''}
    ${pode ? `<div class="row" style="gap:10px;flex-wrap:wrap;margin:10px 0">
      <button class="btn pri" data-act="yt-conectar" ${y.disponivel ? '' : 'disabled'}>${conta ? 'Conectar outro canal' : 'Conectar o canal do YouTube'}</button>
      <label class="row" style="gap:6px"><input type="checkbox" id="yt-ligado" ${a.ligado ? 'checked' : ''} ${conta ? '' : 'disabled'}> Publicar Shorts sozinho</label>
      <label class="row" style="gap:6px">por dia <select id="yt-por-dia">${[0, 1, 2, 3, 4].map((n) => `<option ${n === a.por_dia ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="row" style="gap:6px">visibilidade <select id="yt-priv">${[['public', 'Público'], ['unlisted', 'Não listado'], ['private', 'Privado']].map(([v, t]) => `<option value="${v}" ${v === a.privacidade ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <button class="btn" data-act="yt-salvar">Salvar</button></div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><input id="yt-codigo" placeholder="Código do imóvel (ex.: CA000187)" style="max-width:240px">
        <select id="yt-estilo"><option value="">estilo automático</option>${y.estilos.map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select>
        <button class="btn sm" data-act="yt-roteiro">Ver roteiro</button><button class="btn sm" data-act="yt-fila">Pôr na fila</button></div>
      <div id="yt-previa"></div>` : ''}
    ${!y.disponivel ? '<div class="banner warn" style="margin-top:10px">Falta configurar o projeto do Google com a YouTube Data API (YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET).</div>' : ''}
    ${conta && !y.robo ? '<div class="banner warn" style="margin-top:10px">O robô de vídeo ainda não tem a chave dele: conecte o canal de novo para gerar.</div>' : ''}
    <p class="muted small" style="margin-top:10px">Fila: ${y.numeros.fila} · montando: ${y.numeros.renderizando} · publicados: ${y.numeros.publicados} · erros: ${y.numeros.erros}</p>
    ${y.ultimos.length ? `<div class="list">${y.ultimos.map((v) => `<div class="item"><div style="flex:1;min-width:0"><div class="t">${esc(v.codigo)} <span class="muted">${esc(est(v.estilo))}</span></div>
      <div class="muted small">${dataBR(v.publicado_em || v.criado_em)}${v.erro ? ` · <span class="bad-t">${esc(v.erro)}</span>` : ''}</div></div>
      <span class="pill ${(YT_ST[v.status] || ['', ''])[1]}">${esc((YT_ST[v.status] || [v.status])[0])}</span>${v.url ? ` <a class="btn sm" href="${esc(v.url)}" target="_blank" rel="noopener">Ver</a>` : ''}</div>`).join('')}</div>` : ''}
  </div>`;
}
ACT['yt-conectar'] = (el) => comBotao(el, async () => { const r = await api('GET', '/api/social/youtube/conectar'); location.href = r.url; });
ACT['yt-salvar'] = (el) => comBotao(el, async () => {
  const ligado = document.getElementById('yt-ligado').checked;
  if (ligado && !confirm('Ligar o YouTube? Os Shorts começam a ser montados e publicados sozinhos no canal conectado.')) return;
  await api('PUT', '/api/social/youtube', { ligado, por_dia: Number(document.getElementById('yt-por-dia').value), privacidade: document.getElementById('yt-priv').value });
  toast('Ajustes do YouTube salvos.'); rsYoutube();
});
ACT['yt-roteiro'] = (el) => comBotao(el, async () => {
  const c = document.getElementById('yt-codigo').value.trim().toUpperCase(); if (!c) return toast('Digite o código do imóvel.', true);
  const e = document.getElementById('yt-estilo').value;
  const r = await api('GET', `/api/social/youtube/roteiro/${encodeURIComponent(c)}${e ? `?estilo=${e}` : ''}`);
  document.getElementById('yt-previa').innerHTML = `<div class="card" style="margin-top:10px"><b>${esc(r.titulo)}</b><ol class="small">${r.cenas.map((x) => `<li>${esc(x.legenda)}</li>`).join('')}</ol><div class="muted small">voz ${esc(r.voz)} · ~${Math.round(r.palavras / 2.5)} s</div></div>`;
});
ACT['yt-fila'] = (el) => comBotao(el, async () => {
  const c = document.getElementById('yt-codigo').value.trim().toUpperCase(); if (!c) return toast('Digite o código do imóvel.', true);
  await api('POST', '/api/social/youtube/videos', { codigo: c, estilo: document.getElementById('yt-estilo').value || null });
  toast('Imóvel na fila do YouTube.'); rsYoutube();
});
