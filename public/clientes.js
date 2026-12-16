/* Painel do administrativo: clientes, vínculos, boletos, extratos e chamados. */
const PAPEL_CLI = { proprietario: 'Proprietário', locatario: 'Locatário', comprador: 'Comprador' };
const dinheiroCli = (v) => (v || v === 0 ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—');

async function telaClientes() {
  if (!veTudo()) { $('#main').innerHTML = '<div class="empty">Só o administrativo acessa os clientes.</div>'; return; }
  const d = await api('GET', '/api/clientes');
  if (!d.disponivel) {
    $('#main').innerHTML = `<h1>Clientes</h1><div class="banner warn"><b>Área do cliente ainda não ativada.</b><p style="margin:8px 0 0">${esc(d.orientacao)}</p></div>`;
    return;
  }
  $('#main').innerHTML = `<div class="row" style="justify-content:space-between;gap:12px;flex-wrap:wrap"><h1 style="margin:0">Clientes</h1>
    <button class="btn pri" type="button" data-act="cliente-convidar">Convidar cliente</button></div>
    <div class="row" style="gap:10px;margin:14px 0;flex-wrap:wrap">
      <span class="pill ok">${d.contratos_ativos} contrato(s) ativo(s)</span>
      <span class="pill warn">A receber ${dinheiroCli(d.a_receber)}</span>
      <span class="pill">${d.chamados_abertos} chamado(s) em aberto</span>
    </div>
    ${d.clientes.length ? `<div class="card"><div class="tbl"><table><thead><tr><th>Nome</th><th>Papel</th><th>Imóveis</th><th>Contratos</th><th>A receber</th><th>Chamados</th></tr></thead><tbody>
      ${d.clientes.map((c) => `<tr class="click" data-act="ir" data-href="#/clientes/${c.id}"><td><b>${esc(c.nome)}</b><br><span class="muted small">${esc(c.email)}</span>${c.pedido_senha_em ? '<br><span class="pill warn">pediu nova senha</span>' : ''}${c.ativo ? '' : ' <span class="pill bad">inativo</span>'}</td>
        <td>${esc(PAPEL_CLI[c.papel] || c.papel)}</td><td>${c.n_imoveis}</td><td>${c.n_contratos}</td><td>${dinheiroCli(c.a_receber)}</td><td>${c.n_chamados || ''}</td></tr>`).join('')}
    </tbody></table></div></div>` : '<div class="card"><div class="empty">Nenhum cliente ainda. Convide o proprietário, o locatário ou o comprador.</div></div>'}`;
}

function formConvite(id) {
  return `<form data-form="cliente-convite" class="grid" style="gap:12px">
    ${id ? '' : `<label class="f">Nome<input name="nome" required></label>
    <label class="f">E-mail<input name="email" type="email" required></label>
    <label class="f">Telefone<input name="telefone"></label>
    <label class="f">Papel<select name="papel"><option value="proprietario">Proprietário</option><option value="locatario">Locatário</option><option value="comprador">Comprador</option></select></label>`}
    <p class="muted small" style="margin:0">O link define a senha e vale 7 dias. Não há envio automático de e-mail: copie e mande pelo canal da imobiliária.</p>
    <div class="row"><span class="sp"></span><button type="button" class="btn" data-fecha>Cancelar</button><button class="btn pri" type="submit">${id ? 'Gerar link' : 'Criar e gerar link'}</button></div>
  </form>`;
}
ACT['cliente-convidar'] = () => modal(`<h2>Convidar cliente</h2>${formConvite()}`);
FORM['cliente-convite'] = async (f) => {
  const r = await api('POST', '/api/clientes', formJSON(f));
  modal(`<h2>Link de acesso</h2><p>Copie o link e envie ao cliente. Ele não aparece de novo.</p>
    <p class="mono" style="word-break:break-all">${esc(r.link)}</p>
    <p class="muted small">Válido até ${esc(r.expira_em || '')}.</p>
    <div class="row"><span class="sp"></span><button class="btn" type="button" data-act="copiar" data-txt="${esc(r.link)}">Copiar</button><button class="btn pri" type="button" data-act="cliente-abrir" data-href="#/clientes/${r.id}">Abrir ficha</button></div>`);
};

async function telaCliente(id) {
  if (!veTudo()) { $('#main').innerHTML = '<div class="empty">Só o administrativo acessa os clientes.</div>'; return; }
  const c = await api('GET', '/api/clientes/' + id);
  const cat = { identidade: 'Identidade', comprovante_residencia: 'Residência', comprovante_renda: 'Renda', matricula: 'Matrícula', iptu: 'IPTU', contrato: 'Contrato', outro: 'Outro', boleto: 'Boleto', extrato: 'Extrato' };
  $('#main').innerHTML = `<a class="btn sm" href="#/clientes">← Clientes</a>
    <div class="row" style="justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px"><div><h1 style="margin:0">${esc(c.nome)}</h1>
      <p class="muted" style="margin:4px 0">${esc(c.email)} · ${esc(PAPEL_CLI[c.papel] || c.papel)}${c.telefone ? ' · ' + esc(c.telefone) : ''}${c.ativo ? '' : ' · inativo'}${c.pedido_senha_em ? ' · pediu nova senha' : ''}</p></div>
      <div class="row" style="gap:8px"><button class="btn" type="button" data-act="cliente-link" data-id="${c.id}">Novo link de senha</button>
      <button class="btn" type="button" data-act="cliente-editar" data-id="${c.id}">Editar</button></div></div>
    <div class="card"><h2>Imóveis</h2>
      ${c.imoveis.length ? `<ul class="list">${c.imoveis.map((im) => `<li class="item"><div><b>${esc(im.codigo)}</b> · ${esc(im.tipo)} · ${esc(im.status_rotulo)}${im.aguardando_aprovacao ? ' · aguardando aprovação' : ''}<div class="muted small">${esc([im.bairro, im.cidade].filter(Boolean).join(', '))}</div></div>
        <button class="btn sm" type="button" data-act="cliente-desvincular" data-id="${c.id}" data-imovel="${im.id}">Desvincular</button></li>`).join('')}</ul>` : '<p class="muted">Nenhum imóvel vinculado.</p>'}
      <form data-form="cliente-busca" data-id="${c.id}" class="row" style="gap:8px;margin-top:12px"><input name="q" placeholder="Código ou bairro" required><button class="btn" type="submit">Buscar</button></form>
      <div id="cliente-busca"></div>
    </div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Contratos</h2><button class="btn sm" type="button" data-act="cliente-contrato" data-id="${c.id}">Novo contrato</button></div>
      ${c.contratos.length ? `<div class="tbl" style="margin-top:12px"><table><thead><tr><th>Tipo</th><th>Situação</th><th>Valor</th><th>Período</th><th></th></tr></thead><tbody>
        ${c.contratos.map((ct) => `<tr><td>${ct.tipo === 'compra' ? 'Compra' : 'Locação'}${ct.imovel ? '<br><span class="muted small">' + esc(ct.imovel.codigo || '') + '</span>' : ''}</td>
          <td>${esc(ct.status)}</td><td>${dinheiroCli(ct.valor)}</td><td>${esc(ct.inicio || '—')} a ${esc(ct.fim || '—')}</td>
          <td>${ct.status === 'ativo' ? `<button class="btn sm" type="button" data-act="cliente-encerrar" data-id="${ct.id}" data-cli="${c.id}">Encerrar</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Nenhum contrato.</p>'}
    </div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Boletos e extratos</h2><button class="btn sm" type="button" data-act="cliente-cobranca" data-id="${c.id}">Anexar</button></div>
      ${c.cobrancas.length ? `<div class="tbl" style="margin-top:12px"><table><thead><tr><th>Tipo</th><th>Competência</th><th>Valor</th><th>Situação</th><th></th></tr></thead><tbody>
        ${c.cobrancas.map((cb) => `<tr><td>${cb.tipo === 'extrato' ? 'Extrato' : 'Boleto'}</td><td>${esc(cb.competencia || '—')}<br><span class="muted small">${esc(cb.vencimento || '')}</span></td>
          <td>${dinheiroCli(cb.valor)}</td><td>${esc(cb.status)}</td>
          <td>${cb.documento_id ? `<button class="btn sm" type="button" data-act="cliente-baixar" data-id="${cb.documento_id}">PDF</button>` : ''}
            ${cb.status === 'aberto' ? `<button class="btn sm" type="button" data-act="cliente-pago" data-id="${cb.id}" data-cli="${c.id}">Marcar pago</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Nenhuma cobrança. Anexe o PDF ou informe a linha digitável.</p>'}
      <p class="muted small">Em aberto nesta ficha: ${dinheiroCli(c.cobrancas.filter((x) => x.status === 'aberto').reduce((s, x) => s + (Number(x.valor) || 0), 0))}.</p>
    </div>
    <div class="card"><h2>Documentos enviados</h2>
      ${c.documentos.length ? `<ul class="list">${c.documentos.map((doc) => `<li class="item"><div><b>${esc(doc.nome)}</b><div class="muted small">${esc(cat[doc.categoria] || doc.categoria)} · ${doc.enviado_por === 'adm' ? 'equipe' : 'cliente'}</div></div>
        <button class="btn sm" type="button" data-act="cliente-baixar" data-id="${doc.id}">Baixar</button></li>`).join('')}</ul>` : '<p class="muted">Nenhum documento.</p>'}
      ${c.storage ? '' : '<p class="muted small">O armazenamento ainda não está configurado: dá para registrar linha digitável e link, mas o PDF espera o bucket.</p>'}
    </div>
    <div class="card"><h2>Chamados</h2>
      ${c.chamados.length ? c.chamados.map((ch) => `<div class="item" style="flex-wrap:wrap"><div style="flex:1"><b>${esc(ch.assunto)}</b> <span class="pill">${esc(ch.status)}</span><p style="margin:6px 0">${esc(ch.texto)}</p>${ch.resposta ? `<p class="muted">Resposta: ${esc(ch.resposta)}</p>` : ''}</div>
        ${ch.status !== 'resolvido' ? `<button class="btn sm" type="button" data-act="cliente-chamado" data-id="${ch.id}" data-cli="${c.id}">Responder</button>` : ''}</div>`).join('') : '<p class="muted">Nenhum chamado.</p>'}
    </div>`;
  window._clienteFicha = c;
}

ACT['cliente-abrir'] = (el) => { fechaModal(); navega(el.dataset.href); };
ACT['cliente-link'] = async (el) => {
  const r = await api('POST', '/api/clientes/' + el.dataset.id + '/convite', {});
  modal(`<h2>Novo link de senha</h2><p class="mono" style="word-break:break-all">${esc(r.link)}</p><p class="muted small">Válido até ${esc(r.expira_em || '')}. O link anterior deixa de funcionar.</p>
    <div class="row"><span class="sp"></span><button class="btn" type="button" data-act="copiar" data-txt="${esc(r.link)}">Copiar</button><button class="btn pri" data-fecha>Fechar</button></div>`);
};
ACT['cliente-editar'] = (el) => {
  const c = window._clienteFicha;
  if (!c) return;
  modal(`<h2>Editar cliente</h2><form data-form="cliente-editar" data-id="${c.id}" class="grid" style="gap:12px">
    <label class="f">Nome<input name="nome" required value="${esc(c.nome)}"></label>
    <label class="f">E-mail<input name="email" type="email" required value="${esc(c.email)}"></label>
    <label class="f">Telefone<input name="telefone" value="${esc(c.telefone || '')}"></label>
    <label class="f">Papel<select name="papel">${['proprietario', 'locatario', 'comprador'].map((p) => `<option value="${p}"${c.papel === p ? ' selected' : ''}>${PAPEL_CLI[p]}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" name="ativo"${c.ativo ? ' checked' : ''}> Ativo</label>
    <div class="row"><span class="sp"></span><button type="button" class="btn" data-fecha>Cancelar</button><button class="btn pri" type="submit">Salvar</button></div>
  </form>`);
};
FORM['cliente-editar'] = async (f) => {
  const d = formJSON(f);
  d.ativo = !!d.ativo;
  await api('PATCH', '/api/clientes/' + f.dataset.id, d);
  fechaModal();
  toast('Cliente atualizado');
  await telaCliente(+f.dataset.id);
};
FORM['cliente-busca'] = async (f) => {
  const q = new FormData(f).get('q');
  const lista = await api('GET', '/api/clientes/imoveis?q=' + encodeURIComponent(q));
  $('#cliente-busca').innerHTML = lista.length ? `<div class="list" style="margin-top:8px">${lista.map((im) => `<div class="item"><div><b>${esc(im.codigo)}</b> · ${esc(im.tipo)} · ${esc(im.status_rotulo)}<div class="muted small">${esc([im.bairro, im.cidade].filter(Boolean).join(', '))}</div></div>
    <button class="btn sm" type="button" data-act="cliente-vincular" data-id="${f.dataset.id}" data-imovel="${im.id}">Vincular</button></div>`).join('')}</div>` : '<p class="muted">Nenhum imóvel com esse código ou bairro.</p>';
};
ACT['cliente-vincular'] = async (el) => {
  await api('POST', '/api/clientes/' + el.dataset.id + '/imoveis', { imovel_id: +el.dataset.imovel });
  toast('Imóvel vinculado');
  await telaCliente(+el.dataset.id);
};
ACT['cliente-desvincular'] = async (el) => {
  await api('DELETE', '/api/clientes/' + el.dataset.id + '/imoveis/' + el.dataset.imovel);
  toast('Vínculo removido');
  await telaCliente(+el.dataset.id);
};
ACT['cliente-contrato'] = (el) => modal(`<h2>Novo contrato</h2><form data-form="cliente-contrato" data-id="${el.dataset.id}" class="grid" style="gap:12px">
  <label class="f">Tipo<select name="tipo"><option value="locacao">Locação</option><option value="compra">Compra</option></select></label>
  <label class="f">Situação<select name="status"><option value="ativo">Ativo</option><option value="rascunho">Rascunho</option></select></label>
  <label class="f">Imóvel (id, opcional)<input name="imovel_id" inputmode="numeric"></label>
  <label class="f">Início<input name="inicio" placeholder="AAAA-MM-DD"></label>
  <label class="f">Fim<input name="fim" placeholder="AAAA-MM-DD"></label>
  <label class="f">Valor<input name="valor" inputmode="decimal" placeholder="3500"></label>
  <label class="f">Descrição<textarea name="descricao" rows="3"></textarea></label>
  <div class="row"><span class="sp"></span><button type="button" class="btn" data-fecha>Cancelar</button><button class="btn pri" type="submit">Salvar</button></div>
</form>`);
FORM['cliente-contrato'] = async (f) => {
  await api('POST', '/api/clientes/' + f.dataset.id + '/contratos', formJSON(f));
  fechaModal();
  toast('Contrato salvo');
  await telaCliente(+f.dataset.id);
};
ACT['cliente-encerrar'] = async (el) => {
  await api('PATCH', '/api/clientes/contratos/' + el.dataset.id, { status: 'encerrado' });
  toast('Contrato encerrado');
  await telaCliente(+el.dataset.cli);
};
ACT['cliente-cobranca'] = (el) => {
  const c = window._clienteFicha;
  const ops = (c && c.contratos || []).map((ct) => `<option value="${ct.id}">${ct.tipo === 'compra' ? 'Compra' : 'Locação'} ${ct.imovel ? esc(ct.imovel.codigo || '') : ''}</option>`).join('');
  modal(`<h2>Boleto ou extrato</h2><form data-form="cliente-cobranca" data-id="${el.dataset.id}" class="grid" style="gap:12px">
    <label class="f">Tipo<select name="tipo"><option value="boleto">Boleto</option><option value="extrato">Extrato</option></select></label>
    <label class="f">Contrato<select name="contrato_id"><option value="">Sem contrato</option>${ops}</select></label>
    <label class="f">Competência<input name="competencia" placeholder="AAAA-MM"></label>
    <label class="f">Vencimento<input name="vencimento" placeholder="AAAA-MM-DD"></label>
    <label class="f">Valor<input name="valor" inputmode="decimal"></label>
    <label class="f">Linha digitável<input name="linha_digitavel" maxlength="80"></label>
    <label class="f">Link<input name="link" type="url" placeholder="https://"></label>
    <label class="f">PDF<input name="arquivo" type="file" accept="application/pdf,image/jpeg,image/png,image/webp"></label>
    <label class="f">Observação<input name="observacao"></label>
    <div class="row"><span class="sp"></span><button type="button" class="btn" data-fecha>Cancelar</button><button class="btn pri" type="submit">Salvar</button></div>
  </form>`);
};
FORM['cliente-cobranca'] = async (f) => {
  await api('POST', '/api/clientes/' + f.dataset.id + '/cobrancas', new FormData(f), true);
  fechaModal();
  toast('Cobrança registrada');
  await telaCliente(+f.dataset.id);
};
ACT['cliente-pago'] = async (el) => {
  await api('PATCH', '/api/clientes/cobrancas/' + el.dataset.id, { status: 'pago' });
  toast('Marcado como pago');
  await telaCliente(+el.dataset.cli);
};
ACT['cliente-baixar'] = async (el) => {
  const r = await api('GET', '/api/clientes/documentos/' + el.dataset.id + '/link');
  location.assign(r.url);
};
ACT['cliente-chamado'] = (el) => modal(`<h2>Responder chamado</h2><form data-form="cliente-chamado" data-id="${el.dataset.id}" data-cli="${el.dataset.cli}" class="grid" style="gap:12px">
  <label class="f">Situação<select name="status"><option value="em_andamento">Em andamento</option><option value="resolvido">Resolvido</option><option value="aberto">Aberto</option></select></label>
  <label class="f">Resposta<textarea name="resposta" rows="4" required></textarea></label>
  <div class="row"><span class="sp"></span><button type="button" class="btn" data-fecha>Cancelar</button><button class="btn pri" type="submit">Salvar</button></div>
</form>`);
FORM['cliente-chamado'] = async (f) => {
  await api('PATCH', '/api/clientes/chamados/' + f.dataset.id, formJSON(f));
  fechaModal();
  toast('Chamado atualizado');
  await telaCliente(+f.dataset.cli);
};
