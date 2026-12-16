// Universidade HOUSE: trilha, prova e progresso. As tabelas nascem em
// sql/house-universidade.sql. Sem elas o painel continua: a rota avisa e não quebra.
const { one, all, run } = require('../db');
const { falha, txt } = require('../util');

const NOTA_MINIMA = 70;
let pronta = false;

function faltaTabela(e) {
  const m = String((e && e.message) || '');
  return !!(e && (e.code === '42P01' || /no such table|does not exist|não existe/i.test(m)));
}
function semPermissao(e) {
  const m = String((e && e.message) || '');
  return !!(e && (e.code === '42501' || /permission denied|permissão negada/i.test(m)));
}

function tabelasProntas() {
  if (pronta) return true;
  try {
    one('SELECT id FROM universidade_aulas LIMIT 0');
    pronta = true;
    return true;
  } catch (e) {
    if (faltaTabela(e)) return false;
    if (semPermissao(e)) falha(503, 'O papel house_app ainda não tem GRANT nas tabelas da Universidade. Rode de novo o final de sql/house-universidade.sql.');
    throw e;
  }
}

function indisponivel() {
  return {
    disponivel: false,
    concluida: false,
    aulas: [],
    prova: { total: 0, melhor_nota: null, aprovado: false, tentativas: 0 },
    aviso: 'A Universidade HOUSE ainda não está neste banco. Aplique sql/house-universidade.sql no schema house. O painel continua funcionando.',
  };
}

function escAttr(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Slides gravados pelo administrativo. Só tags de texto e imagem https ou do próprio site.
function htmlSeguro(entrada) {
  let s = String(entrada || '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta)[^>]*\/?\s*>/gi, '');
  s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/javascript:/gi, '');
  s = s.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (full, tag, attrs) => {
    const t = tag.toLowerCase();
    if (!['p', 'br', 'strong', 'b', 'em', 'ul', 'ol', 'li', 'h2', 'h3', 'img', 'span'].includes(t)) return '';
    if (t === 'br') return '<br>';
    if (t === 'img') {
      const src = /src\s*=\s*"([^"]+)"/i.exec(attrs) || /src\s*=\s*'([^']+)'/i.exec(attrs);
      const alt = /alt\s*=\s*"([^"]*)"/i.exec(attrs) || /alt\s*=\s*'([^']*)'/i.exec(attrs);
      if (!src) return '';
      const url = src[1].trim();
      if (!/^https:\/\//i.test(url) && !url.startsWith('/')) return '';
      return `<img src="${escAttr(url)}" alt="${escAttr(alt ? alt[1] : '')}">`;
    }
    if (full.startsWith('</')) return `</${t}>`;
    return `<${t}>`;
  });
  return s;
}

function videoUrl(v) {
  const s = txt(v, 500);
  if (!s) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (/^https:\/\/[^\s]+$/i.test(s)) return s;
  falha(400, 'A URL do vídeo precisa ser https, um arquivo em /public ou ficar vazia (vídeo em breve).');
}

function leOpcoes(bruto) {
  if (Array.isArray(bruto)) return bruto.map((x) => txt(x, 300)).filter(Boolean);
  try {
    const j = JSON.parse(String(bruto || '[]'));
    return Array.isArray(j) ? j.map((x) => txt(x, 300)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function corrigir(perguntas, respostas) {
  const mapa = respostas && typeof respostas === 'object' ? respostas : {};
  let acertos = 0;
  const detalhe = [];
  for (const p of perguntas) {
    const marcada = mapa[String(p.id)];
    const n = marcada === 0 || marcada === '0' ? 0 : (parseInt(marcada, 10));
    const ok = Number.isInteger(n) && n === Number(p.correta);
    if (ok) acertos++;
    detalhe.push({ id: p.id, marcada: Number.isInteger(n) ? n : null, correta: Number(p.correta), ok });
  }
  const total = perguntas.length;
  const nota = total ? Math.round((acertos / total) * 100) : 0;
  return { acertos, total, nota, aprovado: nota >= NOTA_MINIMA, detalhe };
}

function perguntasAtivas() {
  return all('SELECT * FROM universidade_perguntas WHERE ativa=1 ORDER BY ordem, id').map((p) => ({
    ...p, opcoes: leOpcoes(p.opcoes),
  }));
}

function resumoProva(usuarioId) {
  const total = one('SELECT count(*) n FROM universidade_perguntas WHERE ativa=1').n;
  const tentativas = one('SELECT count(*) n FROM universidade_tentativas WHERE usuario_id=?', usuarioId).n;
  const melhor = one('SELECT max(nota) n FROM universidade_tentativas WHERE usuario_id=?', usuarioId);
  const ultima = one('SELECT nota, aprovado FROM universidade_tentativas WHERE usuario_id=? ORDER BY id DESC LIMIT 1', usuarioId);
  return {
    total,
    tentativas,
    melhor_nota: melhor && melhor.n != null ? melhor.n : null,
    ultima_nota: ultima ? ultima.nota : null,
    aprovado: !!(ultima && Number(ultima.aprovado) === 1) || (!total && false),
    nota_minima: NOTA_MINIMA,
  };
}

function concluidaDe(usuarioId) {
  const total = one('SELECT count(*) n FROM universidade_aulas WHERE ativo=1').n;
  const feitas = one(`SELECT count(*) n FROM universidade_progresso p
    JOIN universidade_aulas a ON a.id=p.aula_id AND a.ativo=1 WHERE p.usuario_id=?`, usuarioId).n;
  const prova = resumoProva(usuarioId);
  const passou = prova.total === 0 ? true : !!one('SELECT id FROM universidade_tentativas WHERE usuario_id=? AND aprovado=1 LIMIT 1', usuarioId);
  return { aulas_total: total, aulas_feitas: feitas, concluida: total > 0 && feitas >= total && passou, prova };
}

function lista(usuario) {
  if (!tabelasProntas()) return indisponivel();
  const aulas = all(`SELECT a.id, a.slug, a.ordem, a.titulo, a.resumo, a.video_url,
      (SELECT count(*) FROM universidade_passos p WHERE p.aula_id=a.id) n_passos,
      (SELECT concluida_em FROM universidade_progresso g WHERE g.aula_id=a.id AND g.usuario_id=?) concluida_em
    FROM universidade_aulas a WHERE a.ativo=1 ORDER BY a.ordem, a.id`, usuario.id);
  const andamento = concluidaDe(usuario.id);
  if (!aulas.length) {
    return {
      disponivel: true, concluida: false, aulas: [], prova: andamento.prova,
      aviso: 'Nenhuma aula ainda. Aplique sql/house-universidade.sql no schema house: ele grava a trilha e a prova.',
    };
  }
  return {
    disponivel: true,
    concluida: andamento.concluida,
    aulas: aulas.map((a) => ({ ...a, concluida: !!a.concluida_em, video_url: a.video_url || null })),
    prova: andamento.prova,
    aviso: null,
  };
}

function aula(usuario, id) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const a = one('SELECT * FROM universidade_aulas WHERE id=? AND ativo=1', id) || falha(404, 'Aula não encontrada.');
  const passos = all('SELECT id, aula_id, ordem, titulo, html, imagem_url FROM universidade_passos WHERE aula_id=? ORDER BY ordem, id', a.id)
    .map((p) => ({ ...p, html: htmlSeguro(p.html) }));
  const prog = one('SELECT concluida_em FROM universidade_progresso WHERE usuario_id=? AND aula_id=?', usuario.id, a.id);
  return { aula: { ...a, video_url: a.video_url || null }, passos, concluida: !!prog, concluida_em: prog ? prog.concluida_em : null };
}

function concluir(usuario, id) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const a = one('SELECT id FROM universidade_aulas WHERE id=? AND ativo=1', id) || falha(404, 'Aula não encontrada.');
  run(`INSERT INTO universidade_progresso(usuario_id, aula_id, concluida_em) VALUES(?,?,datetime('now','localtime'))
    ON CONFLICT(usuario_id, aula_id) DO UPDATE SET concluida_em=excluded.concluida_em`, usuario.id, a.id);
  return { ok: true, ...concluidaDe(usuario.id) };
}

function prova(usuario) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const perguntas = perguntasAtivas().map((p) => ({ id: p.id, ordem: p.ordem, enunciado: p.enunciado, opcoes: p.opcoes }));
  return { perguntas, ...resumoProva(usuario.id), nota_minima: NOTA_MINIMA };
}

function responder(usuario, respostas) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const perguntas = perguntasAtivas();
  if (!perguntas.length) falha(400, 'A prova ainda não tem perguntas. Aplique sql/house-universidade.sql.');
  for (const p of perguntas) {
    const marcada = respostas && respostas[String(p.id)];
    const n = marcada === 0 || marcada === '0' ? 0 : parseInt(marcada, 10);
    if (!Number.isInteger(n) || n < 0 || n >= p.opcoes.length) falha(400, 'Responda todas as perguntas antes de enviar.');
  }
  const r = corrigir(perguntas, respostas);
  const id = Number(run(`INSERT INTO universidade_tentativas(usuario_id, nota, acertos, total, aprovado, respostas, criada_em)
    VALUES(?,?,?,?,?,?,datetime('now','localtime'))`,
    usuario.id, r.nota, r.acertos, r.total, r.aprovado ? 1 : 0, JSON.stringify(respostas || {})).lastInsertRowid);
  return { id, ...r, nota_minima: NOTA_MINIMA, ...concluidaDe(usuario.id) };
}

function tentativas(usuarioId) {
  if (!tabelasProntas()) return [];
  return all('SELECT id, nota, acertos, total, aprovado, criada_em FROM universidade_tentativas WHERE usuario_id=? ORDER BY id DESC LIMIT 30', usuarioId);
}

function equipe() {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const total = one('SELECT count(*) n FROM universidade_aulas WHERE ativo=1').n;
  const temProva = one('SELECT id FROM universidade_perguntas WHERE ativa=1 LIMIT 1');
  const corretores = all(`SELECT u.id, u.nome, u.email, u.ativo,
      (SELECT count(*) FROM universidade_progresso p JOIN universidade_aulas a ON a.id=p.aula_id AND a.ativo=1 WHERE p.usuario_id=u.id) feitas,
      (SELECT nota FROM universidade_tentativas t WHERE t.usuario_id=u.id ORDER BY t.id DESC LIMIT 1) ultima_nota,
      (SELECT aprovado FROM universidade_tentativas t WHERE t.usuario_id=u.id ORDER BY t.id DESC LIMIT 1) aprovado,
      (SELECT count(*) FROM universidade_tentativas t WHERE t.usuario_id=u.id) tentativas,
      (SELECT max(nota) FROM universidade_tentativas t WHERE t.usuario_id=u.id) melhor_nota
    FROM usuarios u WHERE u.perfil='corretor' ORDER BY u.ativo DESC, u.nome`);
  return {
    aulas_total: total,
    nota_minima: NOTA_MINIMA,
    corretores: corretores.map((c) => ({
      ...c,
      concluida: total > 0 && Number(c.feitas) >= total && (!temProva || Number(c.aprovado) === 1),
    })),
  };
}

function editarAula(id, body) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const a = one('SELECT * FROM universidade_aulas WHERE id=?', id) || falha(404, 'Aula não encontrada.');
  const titulo = txt(body && body.titulo, 160) || falha(400, 'A aula precisa de um título.');
  const video = videoUrl(body && body.video_url);
  run('UPDATE universidade_aulas SET titulo=?, video_url=? WHERE id=?', titulo, video, a.id);
  const passos = Array.isArray(body && body.passos) ? body.passos : null;
  if (passos) {
    for (const p of passos) {
      const atual = one('SELECT id FROM universidade_passos WHERE id=? AND aula_id=?', p.id, a.id);
      if (!atual) continue;
      const tit = txt(p.titulo, 160) || falha(400, 'Cada passo precisa de um título.');
      const html = htmlSeguro(txt(p.html, 8000) || '');
      if (!html) falha(400, 'Cada passo precisa de um texto.');
      const img = txt(p.imagem_url, 500);
      if (img && !/^https:\/\//i.test(img) && !img.startsWith('/')) falha(400, 'A imagem do passo precisa ser https ou um arquivo do site.');
      run('UPDATE universidade_passos SET titulo=?, html=?, imagem_url=? WHERE id=?', tit, html, img || null, atual.id);
    }
  }
  return aula({ id: 0 }, a.id);
}

function editarPergunta(id, body) {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  const p = one('SELECT * FROM universidade_perguntas WHERE id=?', id) || falha(404, 'Pergunta não encontrada.');
  const enunciado = txt(body && body.enunciado, 500) || falha(400, 'Escreva o enunciado.');
  const opcoes = leOpcoes(body && body.opcoes);
  if (opcoes.length < 2 || opcoes.length > 6) falha(400, 'A pergunta precisa de 2 a 6 alternativas.');
  const correta = parseInt(body && body.correta, 10);
  if (!Number.isInteger(correta) || correta < 0 || correta >= opcoes.length) falha(400, 'Marque qual alternativa está certa.');
  run('UPDATE universidade_perguntas SET enunciado=?, opcoes=?, correta=? WHERE id=?', enunciado, JSON.stringify(opcoes), correta, p.id);
  return { id: p.id, enunciado, opcoes, correta };
}

function perguntasAdm() {
  if (!tabelasProntas()) falha(400, indisponivel().aviso);
  return perguntasAtivas().map((p) => ({ id: p.id, ordem: p.ordem, enunciado: p.enunciado, opcoes: p.opcoes, correta: Number(p.correta), aula_slug: p.aula_slug || null }));
}

module.exports = {
  NOTA_MINIMA, faltaTabela, htmlSeguro, corrigir, tabelasProntas,
  lista, aula, concluir, prova, responder, tentativas, equipe, editarAula, editarPergunta, perguntasAdm,
};
