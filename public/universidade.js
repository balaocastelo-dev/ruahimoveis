// Universidade HOUSE. Carregado em #/universidade e no painel do corretor (o banner).

function uniVideo(url) {
  const u = String(url || '').trim();
  if (!u) return '<div class="banner info">Vídeo em breve</div>';
  let m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
  if (m) return `<div class="uni-video"><iframe src="https://www.youtube-nocookie.com/embed/${esc(m[1])}" title="Vídeo da aula" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
  m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (m) return `<div class="uni-video"><iframe src="https://player.vimeo.com/video/${esc(m[1])}" title="Vídeo da aula" allowfullscreen></iframe></div>`;
  if (/^https:\/\//i.test(u) || u.startsWith('/')) return `<video class="uni-video" controls src="${esc(u)}"></video>`;
  return '<div class="banner warn">URL de vídeo não reconhecida. Use YouTube, Vimeo ou um arquivo .mp4.</div>';
}

async function uniDepoisDaRota() {
  if (!ME || ME.perfil !== 'corretor') return;
  const path = (location.hash || '#/painel').split('?')[0];
  if (path && path !== '#/painel' && path !== '#/') return;
  const main = document.getElementById('main');
  if (!main || document.getElementById('uni-banner')) return;
  let r;
  try { r = await api('GET', '/api/universidade'); } catch { return; }
  if (!r || !r.disponivel || r.concluida || !(r.aulas && r.aulas.length)) return;
  const html = `<div class="banner info" id="uni-banner"><b>Comece pela Universidade HOUSE</b> — a trilha ensina o painel, do cadastro do imóvel à roleta. <a href="#/universidade">Abrir a trilha</a></div>`;
  const h = main.querySelector('h1');
  if (h) h.insertAdjacentHTML('afterend', html);
  else main.insertAdjacentHTML('afterbegin', html);
}

async function telaUniversidade(p1, p2) {
  if (p1 === 'prova') return telaUniProva();
  if (p1 === 'equipe') return telaUniEquipe();
  if (p1 === 'aula' && p2) return telaUniAula(p2);
  return telaUniTrilha();
}

async function telaUniTrilha() {
  const d = await api('GET', '/api/universidade');
  const prova = d.prova || {};
  $('#main').innerHTML = `<h1>Universidade HOUSE</h1>
  <p class="lead">Trilha para quem está começando no painel. Cada aula tem um vídeo, o passo a passo e um jeito de marcar como concluída. No fim, a prova pede ${esc(prova.nota_minima || 70)}% para aprovação. Dá para refazer.</p>
  ${d.aviso ? `<div class="banner warn">${esc(d.aviso)}</div>` : ''}
  ${d.concluida ? '<div class="banner" style="background:var(--ok-bg)">Trilha concluída. A prova está aprovada. Você pode rever as aulas quando quiser.</div>' : ''}
  <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <a class="btn pri" href="#/universidade/prova">Prova${prova.ultima_nota != null ? ` · última nota ${esc(prova.ultima_nota)}` : ''}</a>
    ${veTudo() ? '<a class="btn" href="#/universidade/equipe">Progresso da equipe</a>' : ''}
  </div>
  ${d.aulas && d.aulas.length ? `<div class="list uni-trilha">${d.aulas.map((a, i) => `<a class="item" href="#/universidade/aula/${a.id}"><span class="mono">${i + 1}</span><div style="flex:1"><b>${esc(a.titulo)}</b><div class="muted small">${esc(a.resumo || '')}${a.n_passos ? ` · ${a.n_passos} passos` : ''}${a.video_url ? '' : ' · vídeo em breve'}</div></div>${a.concluida ? '<span class="pill ok">concluída</span>' : '<span class="pill info">a fazer</span>'}</a>`).join('')}</div>` : '<div class="card"><div class="empty">Nenhuma aula para mostrar ainda.</div></div>'}`;
}

function uniSlide(passos, i) {
  const p = passos[i];
  if (!p) return '';
  const img = p.imagem_url && (/^https:\/\//i.test(p.imagem_url) || p.imagem_url.startsWith('/'))
    ? `<p><img src="${esc(p.imagem_url)}" alt="${esc(p.titulo)}" style="max-width:100%;border-radius:12px"></p>` : '';
  return `<div class="uni-slide"><h3 style="margin-top:0">${esc(p.titulo)}</h3><div class="uni-html">${p.html || ''}</div>${img}</div>
    <div class="row" style="margin-top:12px"><button type="button" class="btn" data-act="uni-passo" data-i="${i - 1}" ${i === 0 ? 'disabled' : ''}>Anterior</button>
    <span class="muted small">${i + 1} de ${passos.length}</span>
    <button type="button" class="btn" data-act="uni-passo" data-i="${i + 1}" ${i === passos.length - 1 ? 'disabled' : ''}>Próximo</button></div>`;
}

async function telaUniAula(id) {
  const d = await api('GET', `/api/universidade/aulas/${id}`);
  const a = d.aula;
  window._uni = { id: a.id, passos: d.passos || [], i: 0, edit: false };
  const desenha = () => {
    const box = $('#uni-slide');
    if (box) box.innerHTML = uniSlide(window._uni.passos, window._uni.i);
  };
  window._uniDesenha = desenha;
  $('#main').innerHTML = `<a class="btn sm" href="#/universidade">← Trilha</a>
  <h1>${esc(a.titulo)}</h1>
  ${a.resumo ? `<p class="lead">${esc(a.resumo)}</p>` : ''}
  ${uniVideo(a.video_url)}
  <div class="card" id="uni-slide" style="margin-top:12px"></div>
  <div class="row" style="margin-top:12px;gap:8px">
    <button type="button" class="btn pri" data-act="uni-concluir" data-id="${a.id}">${d.concluida ? 'Concluída · marcar de novo' : 'Marcar como concluída'}</button>
    ${veTudo() ? `<button type="button" class="btn" data-act="uni-editar" data-id="${a.id}">Editar aula</button>` : ''}
  </div>
  <div id="uni-edit"></div>`;
  desenha();
}

ACT['uni-passo'] = (el) => {
  if (!window._uni) return;
  const i = +el.dataset.i;
  if (i < 0 || i >= window._uni.passos.length) return;
  window._uni.i = i;
  window._uniDesenha();
};
ACT['uni-concluir'] = (el) => comBotao(el, async () => {
  const r = await api('POST', `/api/universidade/aulas/${el.dataset.id}/concluir`, {});
  toast(r.concluida ? 'Aula concluída. A trilha está completa.' : 'Aula marcada como concluída');
  rota();
});
ACT['uni-editar'] = async (el) => {
  const d = await api('GET', `/api/universidade/aulas/${el.dataset.id}`);
  const a = d.aula;
  $('#uni-edit').innerHTML = `<form class="card grid" data-form="uni-aula" data-id="${a.id}" style="gap:10px;margin-top:12px"><h2 style="margin:0">Editar aula</h2>
    <label class="f">Título<input name="titulo" required value="${esc(a.titulo)}"></label>
    <label class="f">URL do vídeo <span class="muted small">(vazio = vídeo em breve)</span><input name="video_url" value="${esc(a.video_url || '')}" placeholder="https://www.youtube.com/watch?v=…"></label>
    ${(d.passos || []).map((p) => `<fieldset><legend>Passo ${p.ordem}</legend>
      <input type="hidden" name="passo_id" value="${p.id}">
      <label class="f">Título do passo<input name="passo_titulo" required value="${esc(p.titulo)}"></label>
      <label class="f">Texto do passo (HTML simples: p, strong, ul, li)<textarea name="passo_html" rows="5" required>${esc(p.html || '')}</textarea></label>
      <label class="f">URL da imagem do passo<input name="passo_imagem" value="${esc(p.imagem_url || '')}" placeholder="https://… ou /arquivo.png"></label>
    </fieldset>`).join('')}
    <div><button class="btn pri" type="submit">Salvar aula</button></div></form>`;
};
FORM['uni-aula'] = async (f) => {
  const ids = [...f.querySelectorAll('[name=passo_id]')].map((el) => el.value);
  const tits = [...f.querySelectorAll('[name=passo_titulo]')].map((el) => el.value);
  const htmls = [...f.querySelectorAll('[name=passo_html]')].map((el) => el.value);
  const imgs = [...f.querySelectorAll('[name=passo_imagem]')].map((el) => el.value);
  await api('PATCH', `/api/universidade/aulas/${f.dataset.id}`, {
    titulo: f.elements.titulo.value,
    video_url: f.elements.video_url.value,
    passos: ids.map((id, i) => ({ id, titulo: tits[i], html: htmls[i], imagem_url: imgs[i] })),
  });
  toast('Aula salva');
  rota();
};

async function telaUniProva() {
  const [d, hist] = await Promise.all([api('GET', '/api/universidade/prova'), api('GET', '/api/universidade/tentativas')]);
  const perguntas = d.perguntas || [];
  $('#main').innerHTML = `<a class="btn sm" href="#/universidade">← Trilha</a>
  <h1>Prova da Universidade HOUSE</h1>
  <p class="lead">${perguntas.length} perguntas sobre as aulas. Aprovação a partir de ${esc(d.nota_minima)}%. ${d.aprovado ? 'Sua última tentativa foi aprovada.' : 'Você pode refazer quantas vezes quiser.'} ${d.melhor_nota != null ? `Melhor nota: <b>${esc(d.melhor_nota)}</b>.` : ''}</p>
  ${perguntas.length ? `<form class="grid" data-form="uni-prova" style="gap:12px">${perguntas.map((p, n) => `<fieldset class="card"><legend>${n + 1}. ${esc(p.enunciado)}</legend>
    ${p.opcoes.map((o, i) => `<label class="chk"><input type="radio" name="q${p.id}" value="${i}" required> ${esc(o)}</label>`).join('')}</fieldset>`).join('')}
    <div><button class="btn pri" type="submit">${d.tentativas ? 'Refazer a prova' : 'Enviar prova'}</button></div></form>` : '<div class="banner warn">A prova ainda não tem perguntas.</div>'}
  <h2>Histórico de tentativas</h2>
  ${hist.length ? `<div class="tbl"><table><thead><tr><th>Quando</th><th>Nota</th><th>Acertos</th><th>Resultado</th></tr></thead><tbody>${hist.map((t) => `<tr><td>${esc(dataBR(t.criada_em))}</td><td>${esc(t.nota)}</td><td>${esc(t.acertos)}/${esc(t.total)}</td><td>${Number(t.aprovado) ? '<span class="pill ok">aprovado</span>' : '<span class="pill bad">abaixo de 70%</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nenhuma tentativa ainda.</p>'}
  ${veTudo() ? `<div id="uni-perg" style="margin-top:18px"></div>` : ''}`;
  if (veTudo()) {
    const adm = await api('GET', '/api/universidade/perguntas');
    const box = $('#uni-perg');
    if (box) box.innerHTML = `<h2>Editar perguntas</h2>${adm.map((p) => `<form class="card grid" data-form="uni-pergunta" data-id="${p.id}" style="gap:8px;margin-bottom:10px">
      <label class="f">Enunciado<textarea name="enunciado" required>${esc(p.enunciado)}</textarea></label>
      ${p.opcoes.map((o, i) => `<label class="f">Alternativa ${i + 1}<input name="op${i}" value="${esc(o)}" required></label>`).join('')}
      <label class="f">Alternativa correta (1 a ${p.opcoes.length})<input name="correta" type="number" min="1" max="${p.opcoes.length}" value="${Number(p.correta) + 1}" required></label>
      <div><button class="btn" type="submit">Salvar pergunta</button></div></form>`).join('')}`;
  }
}
FORM['uni-prova'] = async (f) => {
  const respostas = {};
  [...f.querySelectorAll('input[type=radio]:checked')].forEach((el) => { respostas[el.name.slice(1)] = Number(el.value); });
  const r = await api('POST', '/api/universidade/prova', { respostas });
  const erros = (r.detalhe || []).filter((x) => !x.ok).length;
  toast(r.aprovado ? `Aprovado com ${r.nota}%` : `Nota ${r.nota}%. Abaixo de ${r.nota_minima}%. ${erros} resposta(s) para rever.`, !r.aprovado);
  rota();
};
FORM['uni-pergunta'] = async (f) => {
  const opcoes = [...f.querySelectorAll('input[name^=op]')].map((el) => el.value);
  await api('PATCH', `/api/universidade/perguntas/${f.dataset.id}`, {
    enunciado: f.elements.enunciado.value,
    opcoes,
    correta: Number(f.elements.correta.value) - 1,
  });
  toast('Pergunta salva');
};

async function telaUniEquipe() {
  if (!veTudo()) { $('#main').innerHTML = '<div class="empty">Só o administrativo vê o progresso da equipe.</div>'; return; }
  const d = await api('GET', '/api/universidade/equipe');
  $('#main').innerHTML = `<a class="btn sm" href="#/universidade">← Trilha</a>
  <h1>Progresso da equipe</h1>
  <p class="lead">${esc(d.aulas_total)} aulas na trilha. Aprovação na prova a partir de ${esc(d.nota_minima)}%.</p>
  <div class="tbl"><table><thead><tr><th>Corretor</th><th>Aulas</th><th>Última nota</th><th>Melhor nota</th><th>Tentativas</th><th>Situação</th></tr></thead><tbody>
  ${(d.corretores || []).map((c) => `<tr><td>${esc(c.nome)}${c.ativo === 0 ? ' <span class="pill bad">inativo</span>' : ''}</td><td>${esc(c.feitas)}/${esc(d.aulas_total)}</td><td>${c.ultima_nota == null ? '—' : esc(c.ultima_nota)}</td><td>${c.melhor_nota == null ? '—' : esc(c.melhor_nota)}</td><td>${esc(c.tentativas)}</td><td>${c.concluida ? '<span class="pill ok">concluiu</span>' : '<span class="pill info">em andamento</span>'}</td></tr>`).join('') || '<tr><td colspan="6">Nenhum corretor cadastrado.</td></tr>'}
  </tbody></table></div>`;
}
