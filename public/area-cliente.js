/* Área do cliente no visual do portal. Sem dado de imóvel no HTML: a ficha chega depois do login. */
(function () {
  const raiz = document.getElementById('area-cliente');
  if (!raiz) return;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (v) => (v || v === 0 ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—');
  const PAPEL = { proprietario: 'Proprietário', locatario: 'Locatário', comprador: 'Comprador' };
  const CAT = { identidade: 'Identidade', comprovante_residencia: 'Comprovante de residência', comprovante_renda: 'Comprovante de renda', matricula: 'Matrícula', iptu: 'IPTU', contrato: 'Contrato', outro: 'Outro', boleto: 'Boleto', extrato: 'Extrato' };
  const ST_CON = { rascunho: 'Rascunho', ativo: 'Ativo', encerrado: 'Encerrado' };
  const ST_COB = { aberto: 'Em aberto', pago: 'Pago', cancelado: 'Cancelado' };
  const ST_CH = { aberto: 'Aberto', em_andamento: 'Em andamento', resolvido: 'Resolvido' };
  const TIPO_CON = { locacao: 'Locação', compra: 'Compra' };

  async function api(method, url, body, form) {
    const r = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: form ? {} : { 'Content-Type': 'application/json' },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    let j = null;
    try { j = await r.json(); } catch { j = null; }
    if (!r.ok) throw new Error((j && j.erro) || 'Não foi possível concluir.');
    return j;
  }
  function msg(texto, erro) {
    return `<p class="ac-msg${erro ? ' erro' : ''}" role="status">${esc(texto)}</p>`;
  }
  function campo(nome, rotulo, extra) {
    return `<label class="p-campo">${rotulo}<input name="${nome}" ${extra || ''}></label>`;
  }

  function renderPreparacao() {
    raiz.innerHTML = `<header class="ac-cab"><p class="ac-kicker">Área do cliente</p><h1>Em preparação</h1></header>
      <p>A área do cliente está em preparação. Se a imobiliária já lhe enviou um link, tente de novo em alguns minutos.</p>`;
  }

  function renderLogin(aviso) {
    raiz.innerHTML = `<header class="ac-cab"><p class="ac-kicker">Área do cliente</p><h1>Entrar</h1>
      <p>Use o e-mail e a senha da sua conta. Esta entrada é só de clientes, separada da equipe.</p></header>
      ${aviso ? msg(aviso, true) : ''}
      <form class="ac-form" data-ac="login">
        ${campo('email', 'E-mail', 'type="email" required autocomplete="username"')}
        ${campo('senha', 'Senha', 'type="password" required autocomplete="current-password"')}
        <button class="p-botao" type="submit">Entrar</button>
      </form>
      <button class="ac-link" type="button" data-ac="mostrar-esqueci">Esqueci a senha</button>
      <form class="ac-form" data-ac="esqueci" hidden>
        <p>Não enviamos e-mail automático. A imobiliária gera um novo link para você definir a senha.</p>
        ${campo('email', 'E-mail', 'type="email" required autocomplete="username"')}
        <button class="p-botao sec" type="submit">Pedir novo link</button>
      </form>`;
  }

  function renderDefinir(token) {
    raiz.innerHTML = `<header class="ac-cab"><p class="ac-kicker">Área do cliente</p><h1>Definir senha</h1>
      <p>Crie uma senha com pelo menos 8 caracteres, letras e números. O link vale por 7 dias e só funciona uma vez.</p></header>
      <form class="ac-form" data-ac="definir">
        <input type="hidden" name="token" value="${esc(token)}">
        ${campo('senha', 'Nova senha', 'type="password" required minlength="8" autocomplete="new-password"')}
        ${campo('senha2', 'Repita a senha', 'type="password" required minlength="8" autocomplete="new-password"')}
        <button class="p-botao" type="submit">Salvar e entrar</button>
      </form>`;
  }

  function endereco(im) {
    return [im.logradouro, im.numero, im.unidade, im.bairro, im.cidade].filter(Boolean).join(', ');
  }

  function renderPainel(d) {
    const eu = d.cliente;
    const dono = eu.papel === 'proprietario';
    const veImoveis = dono || d.imoveis.length;
    const veLocacao = !dono || d.contratos.length || d.cobrancas.length || d.chamados.length;
    const tipos = d.tipos.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    const fins = [['venda', 'Venda'], ['locacao', 'Locação'], ['venda_locacao', 'Venda e locação']];
    raiz.innerHTML = `<header class="ac-cab"><p class="ac-kicker">${esc(PAPEL[eu.papel] || 'Cliente')}</p><h1>${esc(eu.nome)}</h1>
      <p>${esc(eu.email)}</p>
      <button class="ac-link" type="button" data-ac="sair">Sair</button></header>
      <nav class="ac-abas" aria-label="Seções">${[
        veImoveis ? ['imoveis', 'Meus imóveis'] : '',
        dono ? ['novo', 'Cadastrar imóvel'] : '',
        ['docs', 'Documentos'],
        veLocacao ? ['contrato', 'Contrato'] : '',
        veLocacao ? ['boletos', 'Extratos e boletos'] : '',
        veLocacao ? ['chamados', 'Chamados'] : '',
      ].filter(Boolean).map(([id, rot], i) => `<button type="button" data-ac="aba" data-aba="${id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${rot}</button>`).join('')}</nav>
      <div data-painel="imoveis" ${veImoveis ? '' : 'hidden'}>
        ${d.imoveis.length ? `<ul class="ac-lista">${d.imoveis.map((im) => `<li><strong>${esc(im.tipo)}</strong> <span class="ac-codigo">${esc(im.codigo)}</span>
          <span class="ac-status">${esc(im.status_rotulo)}</span>
          ${im.aguardando_aprovacao ? '<span class="ac-nota">Aguardando aprovação da imobiliária</span>' : ''}
          <p>${esc(endereco(im))}</p></li>`).join('')}</ul>` : '<p>Nenhum imóvel vinculado ainda.</p>'}
      </div>
      <div data-painel="novo" hidden>
        <p>O imóvel entra como captação e só vai ao portal depois que a imobiliária aprovar. Rua, número, telefone e chaves não aparecem no site público.</p>
        <form class="ac-form" data-ac="imovel">
          <label class="p-campo">Tipo<select name="tipo" required>${tipos}</select></label>
          <label class="p-campo">Negócio<select name="finalidade">${fins.map(([v, r]) => `<option value="${v}">${r}</option>`).join('')}</select></label>
          ${campo('bairro', 'Bairro', 'required maxlength="80"')}
          ${campo('cidade', 'Cidade', 'maxlength="80"')}
          ${campo('logradouro', 'Rua', 'maxlength="150" autocomplete="off"')}
          ${campo('numero', 'Número', 'maxlength="20"')}
          ${campo('unidade', 'Unidade', 'maxlength="40"')}
          ${campo('quartos', 'Quartos', 'inputmode="numeric"')}
          ${campo('area_util', 'Área útil (m²)', 'inputmode="decimal"')}
          ${campo('valor', 'Valor de venda', 'inputmode="decimal" placeholder="1500000"')}
          ${campo('valor_locacao', 'Valor do aluguel', 'inputmode="decimal" placeholder="3500"')}
          <label class="p-campo p-largo">Descrição do anúncio<textarea name="descricao" maxlength="2000" placeholder="Sem endereço e sem telefone."></textarea></label>
          <button class="p-botao" type="submit">Enviar para aprovação</button>
        </form>
      </div>
      <div data-painel="docs" ${veImoveis ? 'hidden' : ''}>
        ${d.storage ? '' : msg('O envio de arquivos ainda não está configurado. Avise a imobiliária.', true)}
        <form class="ac-form" data-ac="doc">
          <label class="p-campo">Tipo do documento<select name="categoria" required>${d.categorias.map((c) => `<option value="${esc(c)}">${esc(CAT[c] || c)}</option>`).join('')}</select></label>
          ${d.imoveis.length ? `<label class="p-campo">Imóvel<select name="imovel_id"><option value="">Não vincular</option>${d.imoveis.map((im) => `<option value="${im.id}">${esc(im.codigo)} · ${esc(im.tipo)}</option>`).join('')}</select></label>` : ''}
          ${d.contratos.length ? `<label class="p-campo">Contrato<select name="contrato_id"><option value="">Não vincular</option>${d.contratos.map((c) => `<option value="${c.id}">${esc(TIPO_CON[c.tipo] || c.tipo)} ${c.imovel ? '· ' + esc(c.imovel.codigo) : ''}</option>`).join('')}</select></label>` : ''}
          <label class="p-campo">Arquivo (PDF, JPG, PNG ou WEBP, até 15 MB)<input name="arquivo" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp"></label>
          <button class="p-botao" type="submit">Enviar documento</button>
        </form>
        ${d.documentos.length ? `<ul class="ac-lista">${d.documentos.map((doc) => `<li><strong>${esc(doc.nome)}</strong> <span>${esc(CAT[doc.categoria] || doc.categoria)}</span>
          <button class="ac-link" type="button" data-ac="baixar" data-id="${doc.id}">Baixar</button></li>`).join('')}</ul>` : '<p>Nenhum documento enviado.</p>'}
      </div>
      <div data-painel="contrato" hidden>
        ${d.contratos.length ? `<ul class="ac-lista">${d.contratos.map((c) => `<li><strong>${esc(TIPO_CON[c.tipo] || c.tipo)}</strong> <span class="ac-status">${esc(ST_CON[c.status] || c.status)}</span>
          <p>${c.imovel ? esc(endereco(c.imovel)) : 'Sem imóvel vinculado'}${c.imovel && c.imovel.codigo ? ' · ' + esc(c.imovel.codigo) : ''}</p>
          <p>${c.inicio || '—'} a ${c.fim || '—'}${c.valor ? ' · ' + brl(c.valor) : ''}</p>
          ${c.descricao ? `<p>${esc(c.descricao)}</p>` : ''}</li>`).join('')}</ul>` : '<p>Nenhum contrato vinculado.</p>'}
      </div>
      <div data-painel="boletos" hidden>
        ${d.cobrancas.length ? `<ul class="ac-lista">${d.cobrancas.map((c) => `<li><strong>${c.tipo === 'extrato' ? 'Extrato' : 'Boleto'}</strong>
          <span class="ac-status">${esc(ST_COB[c.status] || c.status)}</span>
          <p>${esc(c.competencia || '')} ${c.vencimento ? '· venc. ' + esc(c.vencimento) : ''} ${c.valor ? '· ' + brl(c.valor) : ''}</p>
          ${c.linha_digitavel ? `<p class="ac-linha">Linha digitável: <span>${esc(c.linha_digitavel)}</span> <button class="ac-link" type="button" data-ac="copiar" data-txt="${esc(c.linha_digitavel)}">Copiar</button></p>` : ''}
          ${c.link ? `<p><a href="${esc(c.link)}" target="_blank" rel="noopener">Abrir link</a></p>` : ''}
          ${c.documento_id ? `<button class="ac-link" type="button" data-ac="baixar" data-id="${c.documento_id}">Baixar PDF</button>` : ''}
          ${c.observacao ? `<p>${esc(c.observacao)}</p>` : ''}</li>`).join('')}</ul>` : '<p>Nenhum boleto ou extrato disponível.</p>'}
      </div>
      <div data-painel="chamados" hidden>
        <form class="ac-form" data-ac="chamado">
          ${campo('assunto', 'Assunto', 'required maxlength="120"')}
          <label class="p-campo p-largo">Mensagem<textarea name="texto" required maxlength="4000"></textarea></label>
          <button class="p-botao" type="submit">Abrir chamado</button>
        </form>
        ${d.chamados.length ? `<ul class="ac-lista">${d.chamados.map((c) => `<li><strong>${esc(c.assunto)}</strong> <span class="ac-status">${esc(ST_CH[c.status] || c.status)}</span>
          <p>${esc(c.texto)}</p>${c.resposta ? `<p><b>Resposta:</b> ${esc(c.resposta)}</p>` : ''}</li>`).join('')}</ul>` : ''}
      </div>`;
  }

  function mostrarAba(id) {
    raiz.querySelectorAll('[data-painel]').forEach((el) => { el.hidden = el.dataset.painel !== id; });
    raiz.querySelectorAll('[data-ac="aba"]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.aba === id ? 'true' : 'false'));
  }

  async function carregar() {
    const d = await api('GET', '/api/publico/cliente/painel');
    renderPainel(d);
  }

  raiz.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ac]');
    if (!b) return;
    if (b.dataset.ac === 'mostrar-esqueci') {
      const f = raiz.querySelector('[data-ac="esqueci"]');
      if (f) f.hidden = !f.hidden;
    }
    if (b.dataset.ac === 'aba') mostrarAba(b.dataset.aba);
    if (b.dataset.ac === 'sair') {
      await api('POST', '/api/publico/cliente/logout', {});
      renderLogin();
    }
    if (b.dataset.ac === 'copiar') {
      try { await navigator.clipboard.writeText(b.dataset.txt); b.textContent = 'Copiado'; } catch { b.textContent = b.dataset.txt; }
    }
    if (b.dataset.ac === 'baixar') {
      b.disabled = true;
      try {
        const r = await api('GET', '/api/publico/cliente/documentos/' + b.dataset.id + '/link');
        location.assign(r.url);
      } catch (err) { alert(err.message); }
      finally { b.disabled = false; }
    }
  });

  raiz.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-ac]');
    if (!f) return;
    e.preventDefault();
    const botao = f.querySelector('button[type=submit]');
    if (botao) botao.disabled = true;
    const dados = {};
    new FormData(f).forEach((v, k) => { if (typeof v === 'string') dados[k] = v; });
    try {
      if (f.dataset.ac === 'login') {
        await api('POST', '/api/publico/cliente/login', dados);
        await carregar();
      } else if (f.dataset.ac === 'esqueci') {
        const r = await api('POST', '/api/publico/cliente/esqueci', dados);
        f.insertAdjacentHTML('beforebegin', msg(r.mensagem));
        f.hidden = true;
      } else if (f.dataset.ac === 'definir') {
        if (dados.senha !== dados.senha2) throw new Error('As senhas não conferem.');
        await api('POST', '/api/publico/cliente/definir-senha', { token: dados.token, senha: dados.senha });
        history.replaceState(null, '', '/area-do-cliente');
        await carregar();
      } else if (f.dataset.ac === 'imovel') {
        await api('POST', '/api/publico/cliente/imoveis', dados);
        await carregar();
        mostrarAba('imoveis');
      } else if (f.dataset.ac === 'doc') {
        const fd = new FormData(f);
        await api('POST', '/api/publico/cliente/documentos', fd, true);
        await carregar();
        mostrarAba('docs');
      } else if (f.dataset.ac === 'chamado') {
        await api('POST', '/api/publico/cliente/chamados', dados);
        await carregar();
        mostrarAba('chamados');
      }
    } catch (err) {
      let aviso = f.previousElementSibling;
      if (!aviso || !aviso.classList.contains('ac-msg')) {
        f.insertAdjacentHTML('beforebegin', msg(err.message, true));
      } else aviso.outerHTML = msg(err.message, true);
    } finally {
      if (botao && document.body.contains(botao)) botao.disabled = false;
    }
  });

  if (raiz.dataset.disponivel !== '1') renderPreparacao();
  else if (raiz.dataset.token) renderDefinir(raiz.dataset.token);
  else api('GET', '/api/publico/cliente/eu').then((r) => {
    if (!r.disponivel) renderPreparacao();
    else if (r.cliente) carregar().catch((e) => renderLogin(e.message));
    else renderLogin();
  }).catch((e) => renderLogin(e.message));
})();
