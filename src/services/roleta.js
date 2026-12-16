// Roleta de leads da HOUSE: fila sequencial só com corretores logados na roleta,
// filas por campanha, repasse em 5 minutos, lembrete de 3 dias e arquivo em 30.
const A = require('../auth');
const { one, all, run } = require('../db');
const { temColuna, falha, txt } = require('../util');

const PRAZO_MIN = 5;
const LEMBRETE_DIAS = 3;
const ARQUIVO_DIAS = 30;
const PRESENCA_MIN = 15;

const PADRAO = [
  ['Fila geral', 'geral', '', 1],
  ['Minha Casa Minha Vida', 'minha-casa-minha-vida', 'minha casa minha vida, mcmv, casa verde e amarela', 0],
  ['Médio Padrão', 'medio-padrao', 'medio padrao, médio padrão', 0],
  ['Alto Padrão', 'alto-padrao', 'alto padrao, alto padrão, signature', 0],
];

// Um resultado negativo (tabela sem permissão, por exemplo) não fica preso para sempre:
// a instância quente da Vercel volta a checar depois de 60 s, sem precisar reiniciar.
let _ok;
let _okEm = 0;
const CACHE_FALSO_MS = 60 * 1000;
function ligada() {
  const agora = Date.now();
  if (_ok === true) return true;
  if (_ok === false && agora - _okEm < CACHE_FALSO_MS) return false;
  _okEm = agora;
  if (!temColuna('leads', 'roleta_em')) { _ok = false; return false; }
  try { one('SELECT id FROM roleta_campanhas LIMIT 0'); _ok = true; }
  catch { _ok = false; }
  return _ok;
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slugDe = (nome) => norm(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'campanha';
const nomeDe = (id) => (id ? (one('SELECT nome FROM usuarios WHERE id=?', id) || {}).nome : null) || 'a fila';

function relogio() {
  return one(`SELECT datetime('now','localtime') agora,
    datetime('now','localtime','-${PRAZO_MIN} minutes') m5,
    datetime('now','localtime','-${LEMBRETE_DIAS} day') d3,
    datetime('now','localtime','-${ARQUIVO_DIAS} day') d30,
    datetime('now','localtime','-${PRESENCA_MIN} minutes') off`);
}

function ultimaAtividade(l) {
  return [l.ultimo_andamento_em, l.ultimo_contato, l.primeiro_contato_em, l.criado_em].filter(Boolean).sort().pop() || '';
}

function enriquecer(l, ref) {
  if (!l || !ligada()) return l;
  const ult = ultimaAtividade(l);
  const aberto = !l.arquivado_em && !['perdido', 'escritura'].includes(l.etapa);
  l.lembrete = !!(aberto && l.primeiro_contato_em && ref && ult && ult <= ref.d3);
  l.arquivado = !!l.arquivado_em;
  if (l.lembrete) l.sugestao = require('./followup').sugestao(l);
  return l;
}

function garantirCampanhas() {
  if (!ligada()) return;
  for (const [nome, slug, palavras, padrao] of PADRAO) {
    if (!one('SELECT id FROM roleta_campanhas WHERE slug=?', slug)) {
      run('INSERT INTO roleta_campanhas(nome,slug,palavras,ativa,padrao) VALUES(?,?,?,1,?)', nome, slug, palavras, padrao);
    }
  }
}

function campanhaDoTexto(texto, origem) {
  garantirCampanhas();
  const blob = norm(`${texto || ''} ${origem || ''}`);
  const camps = all('SELECT * FROM roleta_campanhas WHERE ativa=1 AND coalesce(padrao,0)=0 ORDER BY id');
  for (const c of camps) {
    const palavras = String(c.palavras || '').split(/[,;\n]/).map((p) => norm(p.trim())).filter((p) => p.length >= 3);
    if (palavras.some((p) => blob.includes(p))) return c;
  }
  return one('SELECT * FROM roleta_campanhas WHERE padrao=1 ORDER BY id LIMIT 1');
}

// Fila de campanha: corretor ou adm marcado naquela fila e online.
// Fila geral: só corretor. Adm com linha em roleta_corretores (o online dele) não entra aqui.
function onlineNaFila(campanha) {
  if (campanha && !Number(campanha.padrao)) {
    return all(`SELECT u.id, u.nome FROM roleta_fila f
      JOIN roleta_corretores rc ON rc.usuario_id=f.usuario_id AND rc.online=1
      JOIN usuarios u ON u.id=f.usuario_id AND u.ativo=1 AND u.perfil IN ('corretor','adm')
      WHERE f.campanha_id=? ORDER BY f.ordem, u.id`, campanha.id);
  }
  return all(`SELECT u.id, u.nome FROM roleta_corretores rc
    JOIN usuarios u ON u.id=rc.usuario_id AND u.ativo=1 AND u.perfil='corretor'
    WHERE rc.online=1 ORDER BY rc.ordem, u.id`);
}

function chavePonteiro(campanha) {
  return campanha && !Number(campanha.padrao) ? campanha.id : 0;
}

function proximoDe(lista, campanha) {
  if (!lista.length) return null;
  const p = one('SELECT ultimo_usuario_id FROM roleta_ponteiro WHERE campanha_id=?', chavePonteiro(campanha));
  if (!p || !p.ultimo_usuario_id) return lista[0];
  const i = lista.findIndex((u) => u.id === p.ultimo_usuario_id);
  if (i === -1) return lista[0];
  return lista[(i + 1) % lista.length];
}

function seguinte(lista, atualId) {
  if (lista.length < 2) return null;
  const i = lista.findIndex((u) => u.id === atualId);
  if (i === -1) return lista[0].id === atualId ? null : lista[0];
  return lista[(i + 1) % lista.length];
}

function avancaPonteiro(campanha, usuarioId) {
  if (!usuarioId) return;
  run(`INSERT INTO roleta_ponteiro(campanha_id, ultimo_usuario_id, atualizado_em) VALUES(?,?,datetime('now','localtime'))
       ON CONFLICT(campanha_id) DO UPDATE SET ultimo_usuario_id=excluded.ultimo_usuario_id, atualizado_em=excluded.atualizado_em`,
  chavePonteiro(campanha), usuarioId);
}

function registra(leadId, deId, paraId, motivo, autorId, texto) {
  run(`INSERT INTO roleta_historico(lead_id, de_corretor_id, para_corretor_id, motivo, autor_id, em) VALUES(?,?,?,?,?,datetime('now','localtime'))`,
    leadId, deId || null, paraId || null, motivo, autorId || null);
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', leadId, 'roleta', texto, autorId || null);
}

function escolher(ctx = {}) {
  if (!ligada()) return { corretor_id: null, campanha: null };
  const campanha = ctx.campanha_id
    ? one('SELECT * FROM roleta_campanhas WHERE id=? AND ativa=1', ctx.campanha_id)
    : campanhaDoTexto(ctx.texto, ctx.origem);
  const lista = onlineNaFila(campanha);
  const prox = proximoDe(lista, campanha);
  return { corretor_id: prox ? prox.id : null, corretor_nome: prox ? prox.nome : null, campanha: campanha || null };
}

function textoDe(motivo, deId, paraId, campanha) {
  const de = nomeDe(deId), para = nomeDe(paraId);
  const fila = campanha && !Number(campanha.padrao) ? ` (${campanha.nome})` : '';
  if (motivo === 'sem_atendimento_5min') return `Roleta${fila}: ${de} não registrou o primeiro contato em 5 minutos. O lead passou para ${para}.`;
  if (motivo === 'sem_outro_online') return `Roleta${fila}: o prazo de 5 minutos estourou e não havia outro corretor logado. O lead continua com ${de}.`;
  if (motivo === 'aguardando_online') return `Roleta${fila}: nenhum corretor logado nesta fila. O lead espera até alguém entrar.`;
  if (motivo === 'retrabalho') return `Roleta${fila}: o administrativo retrabalhou o lead e encaminhou para ${para}.`;
  return `Roleta${fila}: lead atribuído a ${para}.`;
}

// Grava a escolha da roleta no lead (corretor, campanha e o momento da atribuição).
function aplicar(leadId, dest, motivo, autorId, deId) {
  if (!ligada()) return dest;
  const campanhaId = dest.campanha ? dest.campanha.id : null;
  if (!dest.corretor_id) {
    run(`UPDATE leads SET roleta_em=coalesce(roleta_em, datetime('now','localtime')), campanha_id=coalesce(?, campanha_id) WHERE id=?`, campanhaId, leadId);
    const h = one('SELECT motivo FROM roleta_historico WHERE lead_id=? ORDER BY id DESC LIMIT 1', leadId);
    if (!h || (h.motivo !== 'aguardando_online' && h.motivo !== 'sem_outro_online')) {
      registra(leadId, deId, null, 'aguardando_online', autorId, textoDe('aguardando_online', deId, null, dest.campanha));
    }
    return dest;
  }
  run(`UPDATE leads SET corretor_id=?, campanha_id=?, roleta_em=datetime('now','localtime') WHERE id=?`, dest.corretor_id, campanhaId, leadId);
  avancaPonteiro(dest.campanha, dest.corretor_id);
  registra(leadId, deId, dest.corretor_id, motivo, autorId, textoDe(motivo, deId, dest.corretor_id, dest.campanha));
  return dest;
}

function atribuirNovo(leadId, ctx) {
  const dest = escolher(ctx);
  return aplicar(leadId, dest, ctx.motivo || 'entrada', ctx.autorId || null, null);
}

function repassarUm(lead) {
  const campanha = lead.campanha_id ? one('SELECT * FROM roleta_campanhas WHERE id=?', lead.campanha_id) : one('SELECT * FROM roleta_campanhas WHERE padrao=1 ORDER BY id LIMIT 1');
  const prox = seguinte(onlineNaFila(campanha), lead.corretor_id);
  if (!prox) {
    const h = one('SELECT motivo FROM roleta_historico WHERE lead_id=? ORDER BY id DESC LIMIT 1', lead.id);
    if (!h || h.motivo !== 'sem_outro_online') {
      registra(lead.id, lead.corretor_id, lead.corretor_id, 'sem_outro_online', null, textoDe('sem_outro_online', lead.corretor_id, lead.corretor_id, campanha));
    }
    return false;
  }
  const r = run(`UPDATE leads SET corretor_id=?, campanha_id=?, roleta_em=datetime('now','localtime'), roleta_repasse=coalesce(roleta_repasse,0)+1
    WHERE id=? AND corretor_id=? AND primeiro_contato_em IS NULL AND arquivado_em IS NULL`,
  prox.id, campanha ? campanha.id : lead.campanha_id, lead.id, lead.corretor_id);
  if (!r.changes) return false;
  avancaPonteiro(campanha, prox.id);
  registra(lead.id, lead.corretor_id, prox.id, 'sem_atendimento_5min', null, textoDe('sem_atendimento_5min', lead.corretor_id, prox.id, campanha));
  return true;
}

function manutencao() {
  if (!ligada()) return { ligada: false, repassados: 0, arquivados: 0, atribuidos: 0 };
  garantirCampanhas();
  const ref = relogio();
  run(`UPDATE roleta_corretores SET online=0 WHERE online=1 AND coalesce(atualizado_em,'') <> '' AND atualizado_em < ?`, ref.off);
  let atribuidos = 0, repassados = 0, arquivados = 0;
  for (const l of all(`SELECT id, origem, nome, campanha_id FROM leads
      WHERE corretor_id IS NULL AND roleta_em IS NOT NULL AND arquivado_em IS NULL AND primeiro_contato_em IS NULL
        AND etapa NOT IN ('perdido','escritura') LIMIT 50`)) {
    const dest = escolher({ campanha_id: l.campanha_id, origem: l.origem });
    if (!dest.corretor_id) continue;
    aplicar(l.id, dest, 'entrada', null, null);
    atribuidos++;
  }
  for (const l of all(`SELECT id, corretor_id, campanha_id, roleta_em, nome FROM leads
      WHERE roleta_em IS NOT NULL AND roleta_em < ? AND primeiro_contato_em IS NULL AND arquivado_em IS NULL
        AND corretor_id IS NOT NULL AND etapa NOT IN ('perdido','escritura') LIMIT 100`, ref.m5)) {
    if (repassarUm(l)) repassados++;
  }
  for (const l of all(`SELECT id, ultimo_andamento_em, ultimo_contato, primeiro_contato_em, criado_em FROM leads
      WHERE arquivado_em IS NULL AND etapa NOT IN ('perdido','escritura')
        AND coalesce(ultimo_andamento_em, ultimo_contato, primeiro_contato_em, criado_em) < ? LIMIT 300`, ref.d30)) {
    const ult = ultimaAtividade(l);
    if (!ult || ult > ref.d30) continue;
    const r = run(`UPDATE leads SET arquivado_em=datetime('now','localtime') WHERE id=? AND arquivado_em IS NULL`, l.id);
    if (!r.changes) continue;
    run('INSERT INTO interacoes(lead_id,tipo,texto) VALUES(?,?,?)', l.id, 'sistema', 'Arquivado automaticamente: 30 dias sem contato ou atualização de andamento. O administrativo pode retrabalhar e redistribuir.');
    arquivados++;
  }
  return { ligada: true, repassados, arquivados, atribuidos };
}

function entrar(u) {
  if (!ligada()) falha(400, 'Roleta ainda não está liberada neste banco.');
  if (u.perfil !== 'corretor' && u.perfil !== 'adm') falha(400, 'Só corretores entram na fila geral.');
  if (u.perfil === 'adm') {
    const naCampanha = one(`SELECT 1 AS ok FROM roleta_fila f JOIN roleta_campanhas c ON c.id=f.campanha_id
      WHERE f.usuario_id=? AND coalesce(c.padrao,0)=0 LIMIT 1`, u.id);
    if (!naCampanha) falha(400, 'O administrativo só entra na roleta depois de ser incluído numa fila de campanha. A fila geral continua só com corretores.');
  }
  const ja = one('SELECT ordem FROM roleta_corretores WHERE usuario_id=?', u.id);
  if (!ja) {
    const max = one('SELECT coalesce(max(ordem),0) n FROM roleta_corretores').n;
    run(`INSERT INTO roleta_corretores(usuario_id, ordem, online, atualizado_em) VALUES(?,?,1,datetime('now','localtime'))`, u.id, max + 1);
  } else {
    run(`UPDATE roleta_corretores SET online=1, atualizado_em=datetime('now','localtime') WHERE usuario_id=?`, u.id);
  }
  return { online: true };
}

function sair(usuarioId) {
  if (!ligada()) return { online: false };
  run('UPDATE roleta_corretores SET online=0 WHERE usuario_id=?', usuarioId);
  return { online: false };
}

function presenca(usuarioId) {
  if (!ligada()) return { online: false, ligada: false };
  const r = run(`UPDATE roleta_corretores SET atualizado_em=datetime('now','localtime') WHERE usuario_id=? AND online=1`, usuarioId);
  return { online: !!r.changes, ligada: true };
}

function reordenar(ids) {
  ids.forEach((id, i) => {
    if (!one("SELECT id FROM usuarios WHERE id=? AND ativo=1 AND perfil='corretor'", id)) return;
    run(`INSERT INTO roleta_corretores(usuario_id, ordem, online, atualizado_em) VALUES(?,?,0,datetime('now','localtime'))
         ON CONFLICT(usuario_id) DO UPDATE SET ordem=excluded.ordem`, id, i);
  });
}

function salvarCampanha(id, b) {
  const c = one('SELECT * FROM roleta_campanhas WHERE id=?', id) || falha(404, 'Campanha não encontrada.');
  const nome = txt(b.nome, 80) || c.nome;
  const palavras = b.palavras === undefined ? c.palavras : txt(b.palavras, 300) || '';
  const ativa = b.ativa === undefined ? c.ativa : (b.ativa ? 1 : 0);
  if (Number(c.padrao) && !ativa) falha(400, 'A fila geral não pode ser desligada.');
  run('UPDATE roleta_campanhas SET nome=?, palavras=?, ativa=? WHERE id=?', nome, palavras, ativa, c.id);
  if (Array.isArray(b.corretores)) {
    const ids = b.corretores.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n));
    run('DELETE FROM roleta_fila WHERE campanha_id=?', c.id);
    const geral = !!Number(c.padrao);
    ids.forEach((uid, i) => {
      const ok = one(`SELECT id FROM usuarios WHERE id=? AND ativo=1 AND perfil IN (${geral ? "'corretor'" : "'corretor','adm'"})`, uid);
      if (!ok) return;
      run('INSERT INTO roleta_fila(campanha_id, usuario_id, ordem) VALUES(?,?,?)', c.id, uid, i);
    });
  }
  return one('SELECT * FROM roleta_campanhas WHERE id=?', c.id);
}

function criarCampanha(b) {
  const nome = txt(b.nome, 80) || falha(400, 'Dê um nome para a campanha.');
  let slug = slugDe(nome);
  if (one('SELECT id FROM roleta_campanhas WHERE slug=?', slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  const id = Number(run('INSERT INTO roleta_campanhas(nome,slug,palavras,ativa,padrao) VALUES(?,?,?,1,0)', nome, slug, txt(b.palavras, 300) || '').lastInsertRowid);
  if (Array.isArray(b.corretores)) salvarCampanha(id, { corretores: b.corretores });
  return one('SELECT * FROM roleta_campanhas WHERE id=?', id);
}

function retrabalhar(lead, autor, b) {
  if (!ligada()) falha(400, 'Roleta ainda não está liberada neste banco.');
  if (!A.veTudo(autor)) falha(403, 'Só o administrativo retrabalha lead arquivado.');
  run(`UPDATE leads SET arquivado_em=NULL, primeiro_contato_em=NULL, etapa='novo', ultimo_andamento_em=datetime('now','localtime') WHERE id=?`, lead.id);
  run('INSERT INTO interacoes(lead_id,tipo,texto,autor_id) VALUES(?,?,?,?)', lead.id, 'etapa', 'Lead retirado de Arquivados para retrabalho. Etapa: novo.', autor.id);
  const direto = parseInt(b.corretor_id, 10);
  if (direto) {
    const u = one("SELECT id, nome FROM usuarios WHERE id=? AND ativo=1 AND perfil='corretor'", direto) || falha(400, 'Escolha um corretor ativo.');
    const campanha = b.campanha_id ? one('SELECT * FROM roleta_campanhas WHERE id=?', parseInt(b.campanha_id, 10)) : null;
    run(`UPDATE leads SET corretor_id=?, campanha_id=?, roleta_em=datetime('now','localtime') WHERE id=?`, u.id, campanha ? campanha.id : lead.campanha_id, lead.id);
    if (campanha) avancaPonteiro(campanha, u.id);
    registra(lead.id, lead.corretor_id, u.id, 'retrabalho', autor.id, textoDe('retrabalho', lead.corretor_id, u.id, campanha));
    return { corretor_id: u.id };
  }
  const dest = escolher({ campanha_id: parseInt(b.campanha_id, 10) || lead.campanha_id || null, texto: b.texto, origem: lead.origem });
  aplicar(lead.id, dest, 'retrabalho', autor.id, lead.corretor_id);
  return { corretor_id: dest.corretor_id };
}

function estado(u) {
  if (!ligada()) return { ligada: false };
  manutencao();
  const ref = relogio();
  const eu = one('SELECT online, ordem FROM roleta_corretores WHERE usuario_id=?', u.id) || { online: 0, ordem: null };
  const corretores = all(`SELECT u.id, u.nome, u.perfil, coalesce(rc.online,0) online, rc.ordem, rc.atualizado_em
    FROM usuarios u LEFT JOIN roleta_corretores rc ON rc.usuario_id=u.id
    WHERE u.ativo=1 AND u.perfil='corretor' ORDER BY coalesce(rc.ordem, 9999), u.nome`);
  const adms = all(`SELECT u.id, u.nome, u.perfil, coalesce(rc.online,0) online
    FROM usuarios u LEFT JOIN roleta_corretores rc ON rc.usuario_id=u.id
    WHERE u.ativo=1 AND u.perfil='adm' ORDER BY u.nome`);
  const campanhas = all('SELECT * FROM roleta_campanhas ORDER BY padrao DESC, nome');
  for (const c of campanhas) {
    c.corretores = all(`SELECT u.id, u.nome, u.perfil, coalesce(rc.online,0) online, f.ordem
      FROM roleta_fila f JOIN usuarios u ON u.id=f.usuario_id
      LEFT JOIN roleta_corretores rc ON rc.usuario_id=u.id
      WHERE f.campanha_id=? ORDER BY f.ordem, u.nome`, c.id);
  }
  const abertos = all(`SELECT primeiro_contato_em, ultimo_andamento_em, ultimo_contato, criado_em, arquivado_em, etapa
    FROM leads WHERE arquivado_em IS NULL AND primeiro_contato_em IS NOT NULL AND etapa NOT IN ('perdido','escritura')`);
  return {
    ligada: true,
    prazo_min: PRAZO_MIN,
    lembrete_dias: LEMBRETE_DIAS,
    arquivo_dias: ARQUIVO_DIAS,
    eu: { online: !!eu.online, ordem: eu.ordem },
    corretores,
    adms,
    campanhas,
    lembretes: abertos.filter((l) => enriquecer(l, ref).lembrete).length,
    arquivados: (one('SELECT count(*) n FROM leads WHERE arquivado_em IS NOT NULL') || {}).n || 0,
    sem_corretor: (one(`SELECT count(*) n FROM leads WHERE corretor_id IS NULL AND roleta_em IS NOT NULL AND arquivado_em IS NULL AND primeiro_contato_em IS NULL AND etapa NOT IN ('perdido','escritura')`) || {}).n || 0,
  };
}

module.exports = {
  ligada, relogio, enriquecer, escolher, aplicar, atribuirNovo, manutencao, entrar, sair, presenca,
  reordenar, salvarCampanha, criarCampanha, retrabalhar, estado, garantirCampanhas, PRAZO_MIN,
};
