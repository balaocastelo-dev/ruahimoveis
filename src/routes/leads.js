// CRM: leads, funil, histórico, match, visitas e WhatsApp.
const express = require('express');
const A = require('../auth');
const cfg = require('../config');
const { one, all, run, audit } = require('../db');
const { temColuna, falha, num, int, txt, leadPermitido, imovelPermitido } = require('../util');
// Etapas "visita agendada" e "visita realizada" só onde o banco já aceita (migração house-ajustes-lorenzo.sql).
const etapasVisita = () => temColuna('visitas', 'origem');
const match = require('../services/match');
const wa = require('../services/whatsapp');
const roleta = require('../services/roleta');

const r = express.Router();

const ETAPAS = ['novo', 'qualificado', 'visita_agendada', 'visita_realizada', 'visita', 'proposta', 'escritura', 'perdido'];
const TEMP = ['quente', 'morno', 'frio'];

function camposLead(b, u) {
  if (b.etapa && !etapasVisita() && /^visita_/.test(b.etapa)) falha(400, 'Etapa ainda não liberada neste banco.');
  if (b.etapa && !ETAPAS.includes(b.etapa)) falha(400, 'Etapa inválida.');
  if (b.temperatura && !TEMP.includes(b.temperatura)) falha(400, 'Temperatura inválida.');
  return {
    nome: txt(b.nome, 120), telefone: b.telefone ? wa.normTel(b.telefone) : null, email: txt(b.email, 120), origem: txt(b.origem, 60),
    etapa: b.etapa || 'novo', temperatura: b.temperatura || 'morno', busca: txt(b.busca, 500),
    tipo_desejado: txt(b.tipo_desejado, 60), quartos_min: int(b.quartos_min), vagas_min: int(b.vagas_min), valor_max: num(b.valor_max), bairros: txt(b.bairros, 300),
    nao_contatar: b.nao_contatar ? 1 : 0,
    corretor_id: A.veTudo(u) ? (int(b.corretor_id) || null) : u.id,
  };
}

// ---- alerta de lead novo: prazo de 5 minutos para o primeiro contato ----
const temPrimeiro = () => temColuna('leads', 'primeiro_contato_em');
r.get('/leads/alertas', (req, res) => {
  if (!temPrimeiro()) return res.json({ ligado: false, leads: [] });
  if (roleta.ligada()) { try { roleta.manutencao(); } catch { /* o alerta continua mesmo se a roleta falhar */ } }
  const u = req.usuario;
  // adm/gestor: todos (inclusive sem corretor); corretor: os seus
  const w = A.veTudo(u) ? '' : ' AND l.corretor_id=' + Number(u.id);
  const desde = roleta.ligada() ? 'coalesce(l.roleta_em, l.criado_em)' : 'l.criado_em';
  const extra = roleta.ligada() ? ', l.roleta_repasse' : '';
  const leads = all(`SELECT l.id, l.nome, l.origem, l.etapa, l.criado_em, ${desde} desde, l.corretor_id, us.nome corretor_nome${extra} FROM leads l LEFT JOIN usuarios us ON us.id=l.corretor_id
    WHERE l.primeiro_contato_em IS NULL AND l.etapa NOT IN ('perdido') AND ${desde} >= datetime('now','localtime','-7 day')${roleta.ligada() ? ' AND l.arquivado_em IS NULL' : ''}${w} ORDER BY ${desde} DESC LIMIT 50`);
  res.json({ ligado: true, prazo_min: 5, agora: one("SELECT datetime('now','localtime') t").t, leads });
});
r.post('/leads/:id/primeiro-contato', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  if (!temPrimeiro()) falha(400, 'Recurso ainda não liberado neste banco.');
  if (!l.primeiro_contato_em) {
    run("UPDATE leads SET primeiro_contato_em=datetime('now','localtime'), ultimo_contato=datetime('now','localtime'), corretor_id=coalesce(corretor_id, ?) WHERE id=?", req.usuario.id, l.id);
    const como = txt(req.body && req.body.como, 60);
    run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'contato', `Primeiro contato registrado${como ? ' (' + como + ')' : ''}.`, req.usuario.id);
  }
  res.json({ ok: true });
});
r.get('/leads', (req, res) => {
  const u = req.usuario; const p = []; let w = 'WHERE 1=1';
  if (!A.veTudo(u)) { w += ' AND l.corretor_id=?'; p.push(u.id); }
  if (roleta.ligada()) {
    if (req.query.arquivados === '1') w += ' AND l.arquivado_em IS NOT NULL';
    else w += ' AND l.arquivado_em IS NULL';
  }
  if (req.query.aguardando === '1') w += " AND (SELECT m.direcao FROM mensagens m WHERE m.lead_id=l.id AND m.direcao!='sugestao' ORDER BY m.id DESC LIMIT 1)='entrada'";
  if (req.query.q) { w += ' AND (l.nome LIKE ? OR l.telefone LIKE ? OR l.busca LIKE ?)'; const q = `%${req.query.q}%`; p.push(q, q, q); }
  const joinCamp = roleta.ligada() ? ' LEFT JOIN roleta_campanhas rc ON rc.id=l.campanha_id' : '';
  const colCamp = roleta.ligada() ? ', rc.nome campanha_nome' : '';
  const ref = roleta.ligada() ? roleta.relogio() : null;
  let lista = all(`SELECT l.*, u.nome corretor_nome${colCamp},
      (SELECT texto FROM mensagens m WHERE m.lead_id=l.id AND m.direcao!='sugestao' ORDER BY id DESC LIMIT 1) ultima_msg
      FROM leads l LEFT JOIN usuarios u ON u.id=l.corretor_id${joinCamp} ${w} ORDER BY coalesce(l.ultimo_contato,l.criado_em) DESC LIMIT 1000`, ...p);
  if (ref) lista = lista.map((l) => roleta.enriquecer(l, ref));
  if (req.query.lembretes === '1') lista = lista.filter((l) => l.lembrete);
  res.json(lista);
});

r.post('/leads', (req, res) => {
  const c = camposLead(req.body || {}, req.usuario);
  if (!c.nome) falha(400, 'Informe o nome do cliente.');
  if (c.telefone && one('SELECT id FROM leads WHERE telefone=?', c.telefone)) falha(409, 'Já existe um lead com este telefone.');
  const cols = Object.keys(c);
  const id = Number(run(`INSERT INTO leads(${cols.join(',')},ultimo_contato) VALUES(${cols.map(() => '?').join(',')},datetime('now','localtime'))`, ...cols.map((k) => c[k])).lastInsertRowid);
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', id, 'sistema', `Lead cadastrado por ${req.usuario.nome}.`, req.usuario.id);
  res.json({ id });
});

r.get('/leads/:id', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  const interacoes = all('SELECT i.*, u.nome autor FROM interacoes i LEFT JOIN usuarios u ON u.id=i.autor_id WHERE lead_id=? ORDER BY i.id DESC LIMIT 100', l.id);
  const ref = roleta.ligada() ? roleta.relogio() : null;
  res.json({
    ...roleta.enriquecer({ ...l }, ref),
    corretor_nome: l.corretor_id ? one('SELECT nome FROM usuarios WHERE id=?', l.corretor_id).nome : null,
    campanha_nome: l.campanha_id && roleta.ligada() ? (one('SELECT nome FROM roleta_campanhas WHERE id=?', l.campanha_id) || {}).nome || null : null,
    interacoes,
    andamentos: interacoes.filter((i) => i.tipo === 'andamento'),
    visitas: all("SELECT v.*, i.codigo, (SELECT f.id FROM arquivos f WHERE f.imovel_id=i.id AND f.categoria IN ('Fotos','Fotos internas') AND f.mime LIKE 'image/%' ORDER BY CASE WHEN f.categoria='Fotos' THEN 0 ELSE 1 END, f.id LIMIT 1) capa FROM visitas v JOIN imoveis i ON i.id=v.imovel_id WHERE v.lead_id=? ORDER BY v.data_hora DESC", l.id),
    imoveis: match.imoveisParaLead(l.id),
    whatsapp: { modo: wa.modo(), numero: wa.numeroExibicao(), link: l.telefone ? `https://wa.me/${String(l.telefone).replace(/\D/g, '')}` : null },
  });
});

r.post('/leads/:id/andamento', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  if (!temColuna('leads', 'ultimo_andamento_em')) falha(400, 'Andamento ainda não está liberado neste banco.');
  const t = txt(req.body.texto, 2000) || falha(400, 'Escreva o andamento.');
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'andamento', t, req.usuario.id);
  run(`UPDATE leads SET ultimo_andamento_em=datetime('now','localtime'), ultimo_contato=datetime('now','localtime')${temPrimeiro() ? ", primeiro_contato_em=coalesce(primeiro_contato_em, datetime('now','localtime'))" : ''} WHERE id=?`, l.id);
  res.json({ ok: true });
});

r.post('/leads/:id/retrabalhar', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  res.json({ ok: true, ...roleta.retrabalhar(l, req.usuario, req.body || {}) });
});

r.put('/leads/:id', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  const c = camposLead({ ...l, ...req.body }, req.usuario);
  if (!A.veTudo(req.usuario)) c.corretor_id = l.corretor_id;
  if (!c.nome) falha(400, 'Informe o nome do cliente.');
  const cols = Object.keys(c);
  run(`UPDATE leads SET ${cols.map((k) => k + '=?').join(',')} WHERE id=?`, ...cols.map((k) => c[k]), l.id);
  if (c.etapa !== l.etapa) run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'etapa', `Etapa: ${l.etapa} → ${c.etapa}`, req.usuario.id);
  if (c.corretor_id !== l.corretor_id) run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'sistema', 'Lead transferido de corretor.', req.usuario.id);
  res.json({ ok: true });
});

r.patch('/leads/:id/etapa', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  if (!ETAPAS.includes(req.body.etapa)) falha(400, 'Etapa inválida.');
  if (/^visita_/.test(req.body.etapa) && !etapasVisita()) falha(400, 'Etapa ainda não liberada neste banco.');
  if (req.body.etapa !== l.etapa) {
    run('UPDATE leads SET etapa=? WHERE id=?', req.body.etapa, l.id);
    run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'etapa', `Etapa: ${l.etapa} → ${req.body.etapa}`, req.usuario.id);
  }
  res.json({ ok: true });
});

r.post('/leads/:id/nota', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.id);
  const t = txt(req.body.texto, 2000) || falha(400, 'Escreva a anotação.');
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'nota', t, req.usuario.id);
  res.json({ ok: true });
});

// ---- visitas ----
r.get('/etapas', (req, res) => res.json({ visita_detalhada: etapasVisita() }));
r.get('/visitas', (req, res) => {
  const u = req.usuario;
  res.json(all(`SELECT v.*, l.nome lead, l.telefone, i.codigo, i.logradouro, i.numero, c.nome condominio, us.nome corretor, (SELECT f.id FROM arquivos f WHERE f.imovel_id=i.id AND f.categoria IN ('Fotos','Fotos internas') AND f.mime LIKE 'image/%' ORDER BY CASE WHEN f.categoria='Fotos' THEN 0 ELSE 1 END, f.id LIMIT 1) capa FROM visitas v
     JOIN leads l ON l.id=v.lead_id JOIN imoveis i ON i.id=v.imovel_id LEFT JOIN condominios c ON c.id=i.condominio_id LEFT JOIN usuarios us ON us.id=v.corretor_id
     WHERE date(v.data_hora) >= date('now','localtime','-30 day') ${A.veTudo(u) ? '' : 'AND v.corretor_id=' + Number(u.id)} ORDER BY v.data_hora`));
});
r.post('/visitas', (req, res) => {
  const l = leadPermitido(req.usuario, req.body.lead_id);
  const im = one('SELECT * FROM imoveis WHERE id=?', req.body.imovel_id) || falha(404, 'Imóvel não encontrado.');
  const dh = txt(req.body.data_hora, 16);
  if (!dh || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dh)) falha(400, 'Informe data e hora da visita.');
  const corretor = A.veTudo(req.usuario) ? (int(req.body.corretor_id) || l.corretor_id || req.usuario.id) : req.usuario.id;
  const id = Number(run('INSERT INTO visitas(lead_id,imovel_id,corretor_id,data_hora) VALUES(?,?,?,?)', l.id, im.id, corretor, dh.replace('T', ' ')).lastInsertRowid);
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'visita', `Visita ao ${im.codigo} agendada para ${dh.replace('T', ' ')}.`, req.usuario.id);
  if (!etapasVisita()) { if (['novo', 'qualificado'].includes(l.etapa)) run("UPDATE leads SET etapa='visita' WHERE id=?", l.id); }
  else if (['novo', 'qualificado', 'visita'].includes(l.etapa)) {
    run("UPDATE leads SET etapa='visita_agendada' WHERE id=?", l.id);
    run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'etapa', `Etapa: ${l.etapa} → visita_agendada`, req.usuario.id);
  }
  res.json({ id });
});
r.patch('/visitas/:id', (req, res) => {
  const v = one('SELECT * FROM visitas WHERE id=?', req.params.id) || falha(404, 'Visita não encontrada.');
  if (!A.veTudo(req.usuario) && v.corretor_id !== req.usuario.id) falha(403, 'Visita de outro corretor.');
  const st = req.body.status;
  if (st && !['agendada', 'confirmada', 'realizada', 'cancelada'].includes(st)) falha(400, 'Status inválido.');
  run('UPDATE visitas SET status=coalesce(?,status), avaliacao=coalesce(?,avaliacao) WHERE id=?', st || null, txt(req.body.avaliacao, 500), v.id);
  if (st) run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', v.lead_id, 'visita', `Visita ${st}${req.body.avaliacao ? ': ' + req.body.avaliacao : ''}.`, req.usuario.id);
  // pedido do portal sem corretor: quem confirma assume a visita
  if (st && !v.corretor_id) run('UPDATE visitas SET corretor_id=? WHERE id=?', req.usuario.id, v.id);
  if (st === 'realizada' && etapasVisita()) {
    const l = one('SELECT etapa FROM leads WHERE id=?', v.lead_id);
    if (l && ['novo', 'qualificado', 'visita', 'visita_agendada'].includes(l.etapa)) {
      run("UPDATE leads SET etapa='visita_realizada' WHERE id=?", v.lead_id);
      run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', v.lead_id, 'etapa', `Etapa: ${l.etapa} → visita_realizada`, req.usuario.id);
    }
  }
  res.json({ ok: true });
});

// ---- WhatsApp ----
function metaWhats() {
  let conexao = null, iaCaptacao = null;
  try { conexao = require('../services/captacao-ia-wa').estado(); } catch { conexao = null; }
  try { iaCaptacao = require('../services/captacao-ia').estadoIa(); } catch { iaCaptacao = null; }
  return {
    modo: wa.modo(), ia: cfg.IA_MODO,
    numero: wa.numeroExibicao(), numero_oficial: wa.numeroOficial(),
    teste: wa.modo() !== 'oficial',
    variaveis: ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'],
    canal: 'qr',
    conexao,
    ia_captacao: iaCaptacao,
    aviso: 'O WhatsApp da HOUSE é por QR code da imobiliária, não pela API oficial da Meta. A IA faz o pré-atendimento. Depois da roleta, cada corretor atende no próprio celular. A gestão acompanha pelo CRM e pelo funil.',
  };
}
r.get('/whats', (req, res) => {
  const u = req.usuario;
  const fila = req.query.fila === 'captacao' ? 'captacao' : (req.query.fila === 'pre' ? 'pre' : '');
  if (fila === 'captacao') {
    const conversas = require('../services/captacao-ia').listarConversas();
    return res.json({ ...metaWhats(), fila, conversas });
  }
  const p = [];
  let w = A.veTudo(u) ? 'WHERE 1=1' : 'WHERE l.corretor_id=' + Number(u.id);
  if (A.veTudo(u) && req.query.corretor_id) { w += ' AND l.corretor_id=?'; p.push(parseInt(req.query.corretor_id, 10)); }
  if (req.query.situacao === 'aguardando') w += " AND m.direcao='entrada'";
  if (req.query.situacao === 'atendendo' && temPrimeiro()) w += ' AND l.primeiro_contato_em IS NOT NULL';
  if (fila === 'pre' && temColuna('leads', 'pre_atendimento')) w += " AND l.pre_atendimento IN ('ia','pronto','entregue')";
  const conversas = all(`SELECT l.id, l.nome, l.telefone, l.temperatura, l.nao_contatar, l.agente, l.corretor_id, ${temColuna('leads', 'pre_atendimento') ? 'l.pre_atendimento,' : ''} us.nome corretor, m.texto ultima, m.direcao, m.criado_em,
       EXISTS(SELECT 1 FROM mensagens s WHERE s.lead_id=l.id AND s.direcao='sugestao') tem_sugestao
       FROM leads l JOIN mensagens m ON m.id=(SELECT max(id) FROM mensagens WHERE lead_id=l.id AND direcao!='sugestao')
       LEFT JOIN usuarios us ON us.id=l.corretor_id ${w} ORDER BY m.id DESC LIMIT 200`, ...p)
    .map((c) => ({ ...c, tipo: 'lead', link_whatsapp: c.telefone ? `https://wa.me/${String(c.telefone).replace(/\D/g, '')}` : null }));
  res.json({ ...metaWhats(), fila: fila || 'todas', conversas });
});
// ---- Conversas do WhatsApp conectado (tabela). Só a gestão vê. Telefones ficam no painel, nunca em relatório.
function normTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 10 && /[6-9]/.test(d[2])) d = d.slice(0, 2) + '9' + d.slice(2);
  return d.length >= 10 ? d : '';
}
function statusPorTelefone() {
  const mapa = new Map();
  const pre = temColuna('leads', 'pre_atendimento');
  const arq = temColuna('leads', 'arquivado_em');
  const leads = all('SELECT l.id, l.nome, l.telefone, l.etapa, l.corretor_id, ' + (pre ? 'l.pre_atendimento' : 'NULL AS pre_atendimento') + ', ' + (arq ? 'l.arquivado_em' : 'NULL AS arquivado_em') + ', u.nome AS corretor'
    + ' FROM leads l LEFT JOIN usuarios u ON u.id=l.corretor_id WHERE l.telefone IS NOT NULL ORDER BY l.id');
  for (const l of leads) { const k = normTel(l.telefone); if (k) mapa.set(k, { lead: l }); }
  try {
    const caps = all('SELECT id, imovel_id, telefone_norm, status, ia_ativa FROM captacao_ia_numeros ORDER BY id');
    for (const c of caps) { const k = normTel(c.telefone_norm); if (!k) continue; const v = mapa.get(k) || {}; v.captacao = c; mapa.set(k, v); }
  } catch { /* captação não aplicada */ }
  return mapa;
}
function rotuloStatus(v) {
  if (!v) return { tipo: 'sem', rotulo: 'Fora do CRM' };
  if (v.lead) {
    const l = v.lead;
    if (l.arquivado_em) return { tipo: 'arquivado', rotulo: 'Lead arquivado', lead_id: l.id, corretor: l.corretor || null };
    if (l.pre_atendimento === 'ia') return { tipo: 'pre', rotulo: 'Pré-atendimento da IA', lead_id: l.id, corretor: l.corretor || null };
    if (l.pre_atendimento === 'pronto') return { tipo: 'pronto', rotulo: 'Pronto para a roleta', lead_id: l.id, corretor: l.corretor || null };
    if (l.corretor_id) return { tipo: 'corretor', rotulo: (l.pre_atendimento === 'entregue' ? 'Passado para a roleta' : 'Com corretor') + (l.etapa ? ' · ' + l.etapa : ''), lead_id: l.id, corretor: l.corretor || null };
    return { tipo: 'roleta', rotulo: l.pre_atendimento === 'entregue' ? 'Na roleta, sem corretor' : 'Lead sem corretor', lead_id: l.id, corretor: null };
  }
  if (v.captacao) return { tipo: 'captacao', rotulo: 'Captação de proprietário' + (v.captacao.status ? ' · ' + v.captacao.status : ''), captacao_id: v.captacao.id, imovel_id: v.captacao.imovel_id };
  return { tipo: 'sem', rotulo: 'Fora do CRM' };
}
const ponteWa = () => require('../services/whatsapp-ponte');
function soGestao(req) { if (!A.veTudo(req.usuario)) falha(403, 'Só a gestão vê todas as conversas do WhatsApp.'); }
const JID_OK = /^[0-9]+@(s\.whatsapp\.net|lid)$/;
r.get('/whats-conversas', async (req, res) => {
  soGestao(req);
  if (!ponteWa().configurada()) return res.json({ ponte: false, total: 0, conversas: [], aviso: 'A ponte do WhatsApp não está configurada (WHATSAPP_BRIDGE_URL).' });
  let d;
  try { d = await ponteWa().conversas({ limite: int(req.query.limite) || 300, busca: txt(req.query.busca) || '' }); }
  catch (e) { return res.json({ ponte: true, total: 0, conversas: [], aviso: e.message }); }
  const mapa = statusPorTelefone();
  const conversas = (d.conversas || []).map((c) => ({
    jid: c.jid, nome: c.nome || null, telefone: c.telefone || null, lid: !!c.lid,
    ultima_texto: c.ultima_texto ? String(c.ultima_texto).slice(0, 140) : '', ultima_em: c.ultima_em || null, ultima_direcao: c.ultima_direcao || null,
    total: c.total || 0, status: rotuloStatus(c.telefone ? mapa.get(normTel(c.telefone)) : null),
  }));
  res.json({ ponte: true, total: d.total || conversas.length, conversas });
});
r.get('/whats-conversas/mensagens', async (req, res) => {
  soGestao(req);
  const jid = String(req.query.jid || '').slice(0, 80);
  if (!JID_OK.test(jid)) falha(400, 'Conversa inválida.');
  let d;
  try { d = await ponteWa().mensagens(jid, int(req.query.limite) || 300); } catch (e) { falha(e.status === 400 ? 400 : 502, e.message); }
  const c = d.conversa || {};
  const st = rotuloStatus(c.telefone ? statusPorTelefone().get(normTel(c.telefone)) : null);
  res.json({ conversa: { jid, nome: c.nome || null, telefone: c.telefone || null, total: c.total || 0, status: st }, mensagens: (d.mensagens || []).map((m) => ({ wa_id: m.wa_id, direcao: m.direcao, texto: m.texto, tipo: m.tipo, em: m.em, origem: m.origem })) });
});
r.post('/whats-conversas/historico', async (req, res) => {
  soGestao(req);
  const jid = String((req.body && req.body.jid) || '').slice(0, 80);
  if (!JID_OK.test(jid)) falha(400, 'Conversa inválida.');
  let d;
  try { d = await ponteWa().historico(jid); } catch (e) { falha(/não está conectado|Ainda não há/.test(e.message) ? 409 : 502, e.message); }
  res.json(d);
});

r.get('/whats/:leadId', (req, res) => {
  const l = leadPermitido(req.usuario, req.params.leadId);
  res.json({ lead: l, mensagens: all('SELECT * FROM mensagens WHERE lead_id=? ORDER BY id', l.id) });
});
r.post('/whats/:leadId/enviar', async (req, res) => {
  const l = leadPermitido(req.usuario, req.params.leadId);
  const texto = txt(req.body.texto, 4000) || falha(400, 'Escreva a mensagem.');
  if (l.nao_contatar) falha(400, 'Este cliente pediu para não receber mensagens.');
  if (!l.telefone) falha(400, 'Lead sem telefone.');
  // Cliente atendido por um agente do escritório virtual: a mensagem sai pela linha de WhatsApp do agente (QR code).
  const E = require('../agentes/base');
  if (l.agente) run(`UPDATE agente_mensagens SET status='substituida' WHERE lead_id=? AND direcao='saida' AND status='aprovar'`, l.id);
  if (l.agente && E.POR_SLUG[l.agente]) {
    const linhaOk = E.estadoLinha(E.linhaDe(l.agente)).estado === 'conectado';
    if (linhaOk) {
      run(`INSERT INTO agente_mensagens(agente,linha,telefone,nome,direcao,texto,status,lead_id,autor,processada) VALUES(?,?,?,?,?,?,?,?,?,1)`,
        l.agente, E.linhaDe(l.agente), l.telefone, l.nome, 'saida', texto, 'fila', l.id, req.usuario.nome + (req.body.da_ia ? ` (aprovou ${E.ajustes(l.agente).nome})` : ''));
      run(`DELETE FROM mensagens WHERE lead_id=? AND direcao='sugestao'`, l.id);
      return res.json({ ok: true, status: 'na fila do ' + E.ajustes(l.agente).nome });
    }
  }
  const env = await wa.enviarTexto(l.telefone, texto);
  run(`DELETE FROM mensagens WHERE lead_id=? AND direcao='sugestao'`, l.id);
  run('INSERT INTO mensagens(lead_id,telefone,direcao,texto,status,wa_id,autor) VALUES(?,?,?,?,?,?,?)', l.id, l.telefone, 'saida', texto, env.status, env.wa_id, req.usuario.nome + (req.body.da_ia ? ' (aprovou IA)' : ''));
  run("UPDATE leads SET ultimo_contato=datetime('now','localtime') WHERE id=?", l.id);
  res.json({ ok: true, status: env.status });
});
r.post('/whats/:leadId/sugerir', async (req, res) => {
  const l = leadPermitido(req.usuario, req.params.leadId);
  const t = await wa.gerarSugestao(l.id);
  if (!t) falha(503, 'IA local indisponível. Abra o Ollama no PC e tente de novo.');
  res.json({ ok: true });
});
r.post('/whats/:leadId/entregar-roleta', (req, res) => {
  if (!A.veTudo(req.usuario)) falha(403, 'Só a gestão entrega o lead pré-atendido para a roleta.');
  leadPermitido(req.usuario, req.params.leadId);
  const out = require('../services/pre-atendimento').entregar(req.params.leadId, req.usuario);
  audit(req.usuario.id, 'whats.entregar_roleta', `lead ${req.params.leadId} → ${out.corretor || 'fila'}`);
  res.json(out);
});
r.post('/whats/pre-atendimento', async (req, res) => {
  const { telefone, nome, texto } = req.body || {};
  if (!txt(texto) || String(telefone || '').replace(/\D/g, '').length < 10) falha(400, 'Informe telefone com DDD e a mensagem.');
  const r0 = await require('../services/pre-atendimento').receber({ telefone, nome: txt(nome, 80), texto: txt(texto, 2000) });
  res.json({ lead_id: r0.lead_id, respondido: !!r0.respondido, modo: r0.modo || 'simulado' });
});
r.post('/whats/simular', async (req, res) => {
  if (wa.modo() !== 'simulado') falha(400, 'Simulação só funciona sem a API oficial configurada.');
  const { telefone, nome, texto } = req.body || {};
  if (!txt(texto) || String(telefone || '').replace(/\D/g, '').length < 10) falha(400, 'Informe telefone com DDD e a mensagem.');
  const lead = await wa.recebida({ telefone, nome: txt(nome, 80), texto: txt(texto, 2000) });
  res.json({ lead_id: lead.id });
});

module.exports = r;
