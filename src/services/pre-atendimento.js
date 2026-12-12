// Pré-atendimento de leads no WhatsApp QR da imobiliária, antes da roleta.
// A IA conversa aqui. A gestão entrega o lead. O corretor da vez atende no próprio celular.
const cfg = require('../config');
const { one, run } = require('../db');
const { temColuna, falha } = require('../util');
const { normTel } = require('./whatsapp');

function nomeEmpresa() {
  if (cfg.EMPRESA && cfg.EMPRESA !== 'Imobiliária') return cfg.EMPRESA;
  if (cfg.CLIENTE_NOME && cfg.CLIENTE_NOME !== 'Imobiliária') return cfg.CLIENTE_NOME;
  return 'HOUSE Gestão Imobiliária';
}

function resposta(qtdEntradas) {
  const empresa = nomeEmpresa();
  if (qtdEntradas <= 1) {
    return `Olá! Aqui é o atendimento da ${empresa}. Recebi sua mensagem. Para o corretor te chamar no celular dele, me conta rapidinho: que tipo de imóvel você procura e em qual bairro?`;
  }
  return `Anotado, obrigado. Vou deixar seu contato com a equipe da ${empresa}. Um corretor segue a conversa no WhatsApp do próprio celular. Se quiser, já pode adiantar a faixa de valor.`;
}

async function receber({ telefone, nome, texto, wa_id }) {
  const t = normTel(telefone);
  if (!t || t.length < 12) return { tratado: false, vinculado: false };
  if (wa_id && one('SELECT id FROM mensagens WHERE wa_id=?', wa_id)) return { tratado: true, vinculado: true, duplicada: true };
  let lead = one('SELECT * FROM leads WHERE telefone=? ORDER BY id DESC', t);
  const novo = !lead;
  if (!lead) {
    const id = Number(run(`INSERT INTO leads(nome,telefone,origem,etapa,temperatura,corretor_id,ultimo_contato) VALUES(?,?,?,?,?,?,datetime('now','localtime'))`,
      nome || `WhatsApp ${t.slice(-4)}`, t, 'WhatsApp QR', 'novo', 'morno', null).lastInsertRowid);
    lead = one('SELECT * FROM leads WHERE id=?', id);
    if (temColuna('leads', 'pre_atendimento')) run(`UPDATE leads SET pre_atendimento='ia' WHERE id=?`, id);
    run('INSERT INTO interacoes(lead_id,tipo,texto) VALUES(?,?,?)', id, 'sistema', 'Lead no pré-atendimento da IA, pelo WhatsApp QR da imobiliária. Ainda não entrou na roleta.');
    lead = one('SELECT * FROM leads WHERE id=?', id);
  }
  run('INSERT INTO mensagens(lead_id,telefone,direcao,texto,status,wa_id,autor) VALUES(?,?,?,?,?,?,?)',
    lead.id, t, 'entrada', String(texto || '').slice(0, 4000), 'recebida', wa_id || null, nome || 'Cliente');
  run(`UPDATE leads SET ultimo_contato=datetime('now','localtime') WHERE id=?`, lead.id);

  const pre = temColuna('leads', 'pre_atendimento') ? (one('SELECT pre_atendimento FROM leads WHERE id=?', lead.id) || {}).pre_atendimento : null;
  if (lead.nao_contatar || pre === 'entregue') return { tratado: true, vinculado: true, lead_id: lead.id, respondido: false, tipo: 'pre' };
  if (/^\s*(parar|pare|sair|stop)\s*$/i.test(texto || '')) {
    run('UPDATE leads SET nao_contatar=1 WHERE id=?', lead.id);
    run('INSERT INTO interacoes(lead_id,tipo,texto) VALUES(?,?,?)', lead.id, 'sistema', 'Cliente pediu para não receber mensagens no pré-atendimento.');
    return { tratado: true, vinculado: true, lead_id: lead.id, respondido: false, parado: true, tipo: 'pre' };
  }
  // Lead que já está com corretor (roleta antiga) só registra a mensagem. Quem atende é o corretor, no celular dele.
  if (lead.corretor_id && pre !== 'ia' && pre !== 'pronto') {
    return { tratado: true, vinculado: true, lead_id: lead.id, respondido: false, tipo: 'pre' };
  }
  const qtd = one(`SELECT count(*) n FROM mensagens WHERE lead_id=? AND direcao='entrada'`, lead.id).n;
  const textoIa = resposta(qtd);
  const env = await require('./captacao-ia-wa').enviarTexto(t, textoIa);
  run('INSERT INTO mensagens(lead_id,telefone,direcao,texto,status,wa_id,autor) VALUES(?,?,?,?,?,?,?)',
    lead.id, t, 'saida', textoIa, env.modo === 'qr' ? 'enviado' : 'simulado', env.wa_id, 'IA de pré-atendimento');
  if (temColuna('leads', 'pre_atendimento')) {
    run(`UPDATE leads SET pre_atendimento=? WHERE id=? AND coalesce(pre_atendimento,'') <> 'entregue'`, qtd >= 2 ? 'pronto' : 'ia', lead.id);
  }
  return { tratado: true, vinculado: true, lead_id: lead.id, respondido: true, novo, tipo: 'pre', modo: env.modo };
}

function entregar(leadId, usuario) {
  if (!temColuna('leads', 'pre_atendimento')) falha(400, 'Aplique sql/house-captacao-ia-whatsapp.sql no schema house para entregar o lead à roleta.');
  const l = one('SELECT * FROM leads WHERE id=?', leadId) || falha(404, 'Lead não encontrado.');
  if (l.pre_atendimento === 'entregue' && l.corretor_id) return resumo(one('SELECT * FROM leads WHERE id=?', l.id), true);
  const roleta = require('./roleta');
  const ultima = one(`SELECT texto FROM mensagens WHERE lead_id=? AND direcao='entrada' ORDER BY id DESC LIMIT 1`, l.id);
  if (roleta.ligada()) roleta.atribuirNovo(l.id, { texto: ultima && ultima.texto, origem: l.origem || 'WhatsApp QR', motivo: 'pre_atendimento', autorId: usuario && usuario.id });
  run(`UPDATE leads SET pre_atendimento='entregue' WHERE id=?`, l.id);
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', l.id, 'sistema',
    `${usuario ? usuario.nome : 'A gestão'} entregou o lead pré-atendido para a roleta. O corretor atende no próprio celular. A gestão acompanha pelo CRM e pelo funil.`,
    usuario && usuario.id);
  return resumo(one('SELECT * FROM leads WHERE id=?', l.id), false);
}

function resumo(l, ja) {
  const u = l.corretor_id ? one('SELECT id, nome, telefone FROM usuarios WHERE id=?', l.corretor_id) : null;
  const dig = String(l.telefone || '').replace(/\D/g, '');
  const link = dig ? `https://wa.me/${dig.startsWith('55') ? dig : '55' + dig}` : null;
  return {
    ok: true,
    ja: !!ja,
    lead_id: l.id,
    corretor_id: l.corretor_id || null,
    corretor: u ? u.nome : null,
    corretor_telefone: u ? u.telefone : null,
    link_celular: link,
    aviso: u
      ? `${u.nome} recebeu o lead na roleta e atende no próprio celular. A gestão acompanha pelo card do CRM e pelo funil, sem a conversa particular do corretor.`
      : 'Nenhum corretor está logado na roleta agora. O lead espera na fila e cai para quem entrar. O atendimento será no celular do corretor.',
  };
}

module.exports = { receber, entregar, nomeEmpresa };
