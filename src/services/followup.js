// Aviso no painel quando um lead atribuído passa do prazo sem andamento,
// e sugestão de mensagem para clientes parados há mais de 3 dias.
// Só texto para o corretor copiar. Não envia WhatsApp, e-mail nem SMS.
const { all } = require('../db');
const { temColuna } = require('../util');
const cfg = require('../config');
const A = require('../auth');

const PRAZO_MIN = 5;
const DIAS = 3;

function sugestao(l) {
  const primeiro = String(l.nome || '').trim().split(/\s+/)[0] || '';
  const oi = primeiro ? `Olá, ${primeiro}!` : 'Olá!';
  const busca = [l.tipo_desejado, l.bairros, l.busca].map((x) => String(x || '').trim()).filter(Boolean);
  const meio = busca.length
    ? ` Passando para retomar nossa conversa sobre ${busca.join(', ')}.`
    : ' Passando para saber se ainda posso te ajudar a encontrar um imóvel.';
  return `${oi} Aqui é da ${cfg.CLIENTE_NOME}.${meio} Se quiser, me conta como prefere seguir.`;
}

function painel(u) {
  const vazio = { ligado: false, prazo_min: PRAZO_MIN, dias: DIAS, envio_automatico: false, sem_andamento: [], parados: [] };
  if (!u || !temColuna('leads', 'primeiro_contato_em')) return vazio;
  const dono = A.veTudo(u) ? '' : ' AND l.corretor_id=' + Number(u.id);
  const arq = temColuna('leads', 'arquivado_em') ? ' AND l.arquivado_em IS NULL' : '';
  const desdeNovo = temColuna('leads', 'roleta_em') ? 'coalesce(l.roleta_em, l.criado_em)' : 'l.criado_em';
  const ult = temColuna('leads', 'ultimo_andamento_em')
    ? 'coalesce(l.ultimo_andamento_em, l.ultimo_contato, l.primeiro_contato_em, l.criado_em)'
    : 'coalesce(l.ultimo_contato, l.primeiro_contato_em, l.criado_em)';
  const cols = `l.id, l.nome, l.busca, l.tipo_desejado, l.bairros, us.nome corretor_nome`;
  const sem = all(`SELECT ${cols}, ${desdeNovo} desde
    FROM leads l LEFT JOIN usuarios us ON us.id=l.corretor_id
    WHERE l.corretor_id IS NOT NULL AND l.primeiro_contato_em IS NULL
      AND l.etapa NOT IN ('perdido','escritura') ${arq}
      AND ${desdeNovo} < datetime('now','localtime','-${PRAZO_MIN} minutes') ${dono}
    ORDER BY desde LIMIT 30`);
  const parados = all(`SELECT ${cols}, ${ult} desde
    FROM leads l LEFT JOIN usuarios us ON us.id=l.corretor_id
    WHERE l.corretor_id IS NOT NULL
      AND l.etapa NOT IN ('perdido','escritura') ${arq}
      AND ${ult} < datetime('now','localtime','-${DIAS} day') ${dono}
    ORDER BY desde LIMIT 40`);
  const linha = (l) => ({ id: l.id, nome: l.nome, corretor_nome: l.corretor_nome || null, desde: l.desde });
  return {
    ligado: true,
    prazo_min: PRAZO_MIN,
    dias: DIAS,
    envio_automatico: false,
    sem_andamento: sem.map(linha),
    parados: parados.map((l) => ({ ...linha(l), sugestao: sugestao(l) })),
  };
}

module.exports = { sugestao, painel, PRAZO_MIN, DIAS };
