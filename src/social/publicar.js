// Redes e publicações · o ciclo (chamado pelo agendador do Supabase a cada 10 minutos e pela tela):
//   1. planeja o calendário (no máximo uma vez por hora);
//   2. publica o que chegou a hora, em cada rede conectada.
// Sem conta conectada (ou portal de demonstração), o post fica "pronto para postar": a tela mostra as
// artes e a legenda para baixar e copiar. Post que falha tenta de novo (até 3 vezes, a cada 15 min).
const crypto = require('crypto');
const cfg = require('../config');
const { one, all, run, getConfig, setConfig, audit } = require('../db');
const tempo = require('./tempo');
const planos = require('./planos');
const gerar = require('./gerar');
const C = require('./conteudo');
const R = require('./redes');
const segmentos = require('./segmentos');
const LI = require('./redes/linkedin');

// um post por rodada: a função da Vercel é cortada aos 60 s e cada post gasta ~30 s (Instagram + Facebook + Telegram + Threads)
const MAX_POR_CICLO = 1;
const TENTATIVAS = 3;
const INTERVALO_MIN = 14;

// ------------------------------------------------------------------ endereços públicos
const base = () => String(cfg.PUBLIC_URL || cfg.LINK_ONLINE || cfg.BASE_URL || '').replace(/\/+$/, '');
const assinatura = (id, versao) => crypto.createHmac('sha256', crypto.createHash('sha256').update('herrera-arte:' + require('../cifra-origem')()).digest()).update(`${id}:${versao}`).digest('hex').slice(0, 16);
const confereAssinatura = (id, versao, s) => { const e = assinatura(id, versao); return typeof s === 'string' && s.length === e.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e)); };
/** Endereço público da arte (a Meta e o Google buscam a imagem nele). */
const arteUrl = (post, n, formato = 'feed', completo = true) => `${completo ? base() : ''}/social/arte/${post.id}/${n}.jpg?f=${formato}&v=${post.versao}&s=${assinatura(post.id, post.versao)}`;
/** Link rastreado (conta o clique e marca a origem do cliente): /r/<id><letra da rede>. */
const LETRA = { instagram: 'i', facebook: 'f', google: 'g', threads: 'h', linkedin: 'n', telegram: 't' , pinterest: 'p' };
const linkRastreado = (post, rede) => `${base()}/r/${post.id}${LETRA[rede] || ''}`;

const semTelefone = (t) => String(t || '').replace(/(\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[-\s]?\d{4}/g, '').replace(/[ \t]+\n/g, '\n');

/** Textos próprios de cada rede (posts do calendário editorial): ficam no primeiro slide. */
function textosDe(post) {
  const s0 = slidesDe(post)[0];
  const t = s0 && s0.textos;
  return t && typeof t.instagram === 'string' && typeof t.facebook === 'string' && typeof t.google === 'string' ? t : null;
}
const CHAMADA_FB = { blog: 'Leia o texto completo', revista: 'Leia a revista', bairro: 'Veja o guia completo', novidades: 'Veja os imóveis novos', dica: 'Saiba mais', engajamento: 'Veja os imóveis', mitos: 'Saiba mais' };

/** A legenda de cada rede. */
const preencher = (t, v) => String(t || '').replace(/\{\{valor\}\}/g, () => C.valorTexto(v && v.x ? v.x.imovel : null));
function legendas(post, legenda, tags, v = null) {
  legenda = preencher(legenda, v);
  const t0 = textosDe(post);
  const tx = t0 && { instagram: preencher(t0.instagram, v), facebook: preencher(t0.facebook, v), google: preencher(t0.google, v) };
  if (tx) {
    const curtas6 = String(tags || '').split(' ').filter(Boolean).slice(0, 6).join(' ');
    return {
      instagram: `${tx.instagram}\n\n${tags || ''}`.trim().slice(0, 2150),
      facebook: `${tx.facebook}\n\n${CHAMADA_FB[post.tipo] || 'Veja todas as fotos e agende a visita'}: ${linkRastreado(post, 'facebook')}\n\n${curtas6}`.trim(),
      google: semTelefone(tx.google).replace(/#\S+/g, '').trim().slice(0, 1450),
      telegram: semTelefone(`${tx.telegram || tx.facebook || tx.instagram}\n\n${linkRastreado(post, 'telegram')}\n\n${curtas6}`).trim().slice(0, 1024),
    };
  }
  const site = `${base().replace(/^https?:\/\//, '')}/links`;
  const ig = `${legenda}\n\nMais fotos e todos os detalhes: link na bio (${site}).\n\n${tags}`.trim().slice(0, 2150);
  const curtas = tags.split(' ').slice(0, 6).join(' ');
  const fb = `${legenda}\n\n${post.tipo === 'blog' ? 'Leia o texto completo' : post.tipo === 'revista' ? 'Leia a revista' : post.tipo === 'bairro' ? 'Veja o guia completo' : 'Veja todas as fotos e agende a visita'}: ${linkRastreado(post, 'facebook')}\n\n${curtas}`.trim();
  const google = semTelefone(legenda).replace(/#\S+/g, '').trim();
  const telegram = semTelefone(`${legenda}\n\n${post.tipo === 'blog' ? 'Leia o texto completo' : post.tipo === 'revista' ? 'Leia a revista' : post.tipo === 'bairro' ? 'Veja o guia completo' : 'Veja todas as fotos e agende a visita'}: ${linkRastreado(post, 'telegram')}\n\n${curtas}`).trim().slice(0, 1024);
  return { instagram: ig, facebook: fb, google, telegram };
}

const resultadoDe = (p) => { try { return JSON.parse(p.resultado || '{}'); } catch { return {}; } };
const redesDe = (p) => { try { return JSON.parse(p.redes || '[]'); } catch { return []; } };
const slidesDe = (p) => { try { return JSON.parse(p.slides || '[]'); } catch { return []; } };

function agrupar(alvos) {
  const m = new Map();
  for (const [rede, conta] of alvos) { if (!m.has(rede)) m.set(rede, []); m.get(rede).push(conta); }
  return m;
}
/** Contas que este post deve alcançar agora. Meta com segmento: só a conta principal daquele segmento. */
function contasAlvo(post, v) {
  const aj = planos.ajustes();
  const segmento = segmentos.segmentoDe(post, v);
  const divide = R.temSegmento();
  const lista = [];
  for (const rede of redesDe(post).filter((r) => aj.redes[r] !== false)) {
    let contas = R.varias(rede) ? R.contasAtivas(rede) : [R.contaAtiva(rede)].filter(Boolean);
    if (R.varias(rede)) contas = segmentos.escolherContas(contas, segmento, divide);
    for (const c of contas) lista.push([rede, c]);
  }
  return lista;
}
/**
 * O que já saiu nesta conta. Resultado antigo (uma chave por rede) vale para a conta do mesmo nome,
 * ou para a única conta da rede quando o registro não guardou o nome.
 */
function lerEstado(res, rede, conta, contasDaRede) {
  const bloco = res && res[rede];
  if (!bloco || typeof bloco !== 'object') return null;
  if (bloco.contas && typeof bloco.contas === 'object') return bloco.contas[String(conta.conta_id)] || null;
  if (!R.varias(rede)) return bloco;
  if (bloco.conta_id && String(bloco.conta_id) !== String(conta.conta_id)) return null;
  if (bloco.conta && bloco.conta !== conta.nome && bloco.conta !== conta.usuario) return null;
  if (!bloco.conta_id && !bloco.conta && (!contasDaRede || contasDaRede.length !== 1)) return null;
  return bloco;
}
function migrarLegado(res, alvos) {
  for (const [rede, contas] of agrupar(alvos)) {
    if (!R.varias(rede)) continue;
    const bloco = res[rede];
    if (bloco && bloco.contas && typeof bloco.contas === 'object') continue;
    const mapa = {};
    if (bloco && typeof bloco === 'object') {
      for (const c of contas) {
        const est = lerEstado({ [rede]: bloco }, rede, c, contas);
        if (est && (est.ok || est.erro || est.tentativas || est.adiar_ate)) mapa[String(c.conta_id)] = { ...est, conta_id: String(c.conta_id), conta: est.conta || c.nome || c.usuario || String(c.conta_id) };
      }
    }
    res[rede] = { contas: mapa };
  }
}
const encerrada = (est) => !!(est && (est.ok || (est.tentativas || 0) >= TENTATIVAS));
const adiada = (est, agora = new Date()) => !!(est && !est.ok && est.adiar_ate && tempo.instante(est.adiar_ate).getTime() > agora.getTime());
async function aindaFalta(p, agora = new Date()) {
  const res = resultadoDe(p);
  let v = null;
  try { v = await C.vivo(p); } catch { v = null; }
  const alvos = contasAlvo(p, v);
  const porRede = agrupar(alvos);
  return alvos.some(([rede, conta]) => { const est = lerEstado(res, rede, conta, porRede.get(rede)); return !encerrada(est) && !adiada(est, agora); });
}
function resumir(res, alvos) {
  for (const [rede, contas] of agrupar(alvos)) {
    if (!R.varias(rede)) continue;
    const mapa = (res[rede] && res[rede].contas) || {};
    const oks = contas.map((c) => mapa[String(c.conta_id)]).filter((d) => d && d.ok);
    const erros = contas.map((c) => mapa[String(c.conta_id)]).filter((d) => d && !d.ok && d.erro);
    const primeiro = oks[0];
    res[rede] = {
      ok: contas.length > 0 && contas.every((c) => mapa[String(c.conta_id)] && mapa[String(c.conta_id)].ok),
      ...(primeiro ? { id: primeiro.id, url: primeiro.url, em: primeiro.em, conta: primeiro.conta, conta_id: primeiro.conta_id } : {}),
      ...(erros.length ? { erro: erros.map((d) => `${d.conta || d.conta_id}: ${d.erro}`).join(' | '), tentativas: Math.max(...erros.map((d) => d.tentativas || 0)) } : {}),
      contas: mapa,
    };
  }
}
const limiteDia = (rede) => {
  if (!R.varias(rede)) return Infinity;
  const n = Number(process.env.META_LIMITE_DIA);
  return Number.isFinite(n) && n >= 0 ? n : 50; // Instagram Content Publishing: 50 posts / 24 h por conta
};
function publicados24h(rede, contaId) {
  const desde = tempo.local(new Date(Date.now() - 24 * 3600e3));
  const id = String(contaId).replace(/[%_\\]/g, '');
  if (!id) return 0;
  let n = 0;
  for (const row of all(`SELECT resultado FROM social_posts WHERE coalesce(publicado_em, atualizado_em) >= ? AND resultado LIKE ? LIMIT 300`, desde, `%"${id}"%`)) {
    let res; try { res = JSON.parse(row.resultado || '{}'); } catch { continue; }
    const det = res[rede] && res[rede].contas && res[rede].contas[id];
    if (det && det.ok && det.em && det.em >= desde) n++;
  }
  return n;
}
const orcamentoMs = () => { const n = Number(process.env.META_ORCAMENTO_MS); return Number.isFinite(n) && n >= 0 ? n : 45000; };

/**
 * Publica um post agora (o ciclo chama quando chega a hora; a tela, no "Publicar agora").
 * Devolve o post atualizado.
 */
async function publicar(post, { forcar = false } = {}) {
  // pega o post para si (outra rodada pode estar no mesmo post)
  const pegou = run(`UPDATE social_posts SET status='publicando', atualizado_em=datetime('now','localtime') WHERE id=? AND status IN ('agendado','erro','parcial','pronto_manual'${forcar ? ",'aguardando'" : ''})`, post.id);
  if (!pegou.changes) return one('SELECT * FROM social_posts WHERE id=?', post.id);
  const voltar = (status, extra = {}) => {
    run(`UPDATE social_posts SET status=?, resultado=?, motivo=?, publicado_em=coalesce(?, publicado_em), legenda=coalesce(?, legenda), hashtags=coalesce(?, hashtags), atualizado_em=datetime('now','localtime') WHERE id=?`,
      status, JSON.stringify(extra.resultado || resultadoDe(post)), extra.motivo ?? null, extra.publicado_em || null, extra.legenda || null, extra.hashtags || null, post.id);
    return one('SELECT * FROM social_posts WHERE id=?', post.id);
  };
  try {
    const v = await C.vivo(post);
    if (!v) { gerar.liberar(post, post.tipo === 'imovel' ? 'O imóvel saiu do portal (vendido, retirado ou sem foto).' : 'O conteúdo saiu do ar.'); return one('SELECT * FROM social_posts WHERE id=?', post.id); }
    const legenda = post.editado ? post.legenda : v.legenda;
    const tags = post.editado ? (post.hashtags || '') : v.hashtags;
    const n = Math.max(1, v.slides.length);
    const imagensFeed = Array.from({ length: n }, (_, i) => arteUrl(post, i, 'feed')); // Instagram 4:5, margem da grade
    const imagensFacebook = Array.from({ length: n }, (_, i) => arteUrl(post, i, 'facebook')); // Facebook 4:5, a peça desenhada para a Página
    const imagensQuadrado = Array.from({ length: n }, (_, i) => arteUrl(post, i, 'quadrado')); // LinkedIn: 1:1, nada cortado na grade
    const L = legendas(post, legenda, tags, v);
    const res = resultadoDe(post);
    const alvos = R.disponivel().demonstracao ? [] : contasAlvo(post, v);
    // calendário editorial: sem conta ainda, o post espera como agendado (nada vira "pronto para postar" por falta de conexão);
    // quem passar de 24 h parado vai para "pronto para postar" no começo do ciclo.
    if (!alvos.length && post.origem === 'calendario' && !R.disponivel().demonstracao) return voltar('agendado', { motivo: 'Aguardando a conexão do Facebook e do Instagram.' });
    if (!alvos.length) return voltar('pronto_manual', { motivo: R.disponivel().demonstracao ? 'Portal de demonstração: nada vai para as redes de verdade.' : 'Nenhuma conta conectada: baixe as artes e poste à mão.', legenda: post.editado ? null : legenda, hashtags: post.editado ? null : tags });
    // aquece o cache das artes uma vez (a Meta tem pouca paciência com a primeira renderização)
    await Promise.all([...new Set([...imagensFeed, ...imagensFacebook, ...imagensQuadrado])].slice(0, 12).map((u) => fetch(u, { signal: AbortSignal.timeout(25000) }).then((r) => r.arrayBuffer()).catch(() => null)));
    const porRede = agrupar(alvos);
    migrarLegado(res, alvos);
    const guardar = () => { resumir(res, alvos); run('UPDATE social_posts SET resultado=? WHERE id=?', JSON.stringify(res), post.id); };
    const uma = async (rede, conta) => {
      const est = lerEstado(res, rede, conta, porRede.get(rede));
      if (est && est.ok) return { tentou: false, parar: false };
      if ((est && est.tentativas || 0) >= TENTATIVAS) return { tentou: false, parar: false }; // esgotou: não martela a API
      if (adiada(est)) return { tentou: false, parar: false };
      const id = String(conta.conta_id);
      if (R.varias(rede) && publicados24h(rede, id) >= limiteDia(rede)) {
        if (!res[rede] || !res[rede].contas) res[rede] = { contas: {} };
        const mapa = res[rede].contas;
        mapa[id] = { ok: false, erro: `Limite de publicações da Meta nesta conta (${limiteDia(rede)} em 24 h). As outras contas seguem.`, tentativas: (est && est.tentativas) || 0, adiar_ate: tempo.local(new Date(Date.now() + 60 * 60e3)), conta_id: id, conta: conta.nome || conta.usuario || id, em: tempo.local() };
        run('UPDATE social_contas SET ultimo_erro=? WHERE id=?', `${tempo.local()} · ${mapa[id].erro}`.slice(0, 400), conta.id);
        guardar();
        return { tentou: false, parar: false };
      }
      const tent = ((est && est.tentativas) || 0) + 1;
      try {
        let r;
        if (rede === 'instagram') r = await R.publicarInstagram(conta, { imagens: imagensFeed, legenda: L.instagram });
        else if (rede === 'facebook') r = await R.publicarFacebook(conta, { imagens: imagensFacebook, legenda: L.facebook });
        else if (rede === 'threads') r = await R.publicarThreads(conta, { imagens: imagensFeed, texto: R.textoThreads(L.google, linkRastreado(post, 'threads')) });
        else if (rede === 'linkedin') r = await LI.publicar(conta, { imagens: imagensQuadrado, texto: LI.texto({ resumo: L.google, link: linkRastreado(post, 'linkedin'), tags }), alt: post.titulo });
        else if (rede === 'google') r = await R.publicarGoogle(conta, { imagem: arteUrl(post, 0, 'google'), resumo: L.google, link: linkRastreado(post, 'google') });
        else if (rede === 'pinterest') r = await R.pinterest.publicar(conta, { post, v, imagem: arteUrl(post, 0, 'pinterest'), legenda: L.google, tags: String(tags || '').split(' ').filter(Boolean).slice(0, 6).join(' '), link: linkRastreado(post, 'pinterest'), alt: (slidesDe(post)[0] || {}).alt || null });
        else if (rede === 'telegram') r = await R.publicarTelegram(conta, { imagens: imagensFeed, legenda: L.telegram });
        else throw new Error(`Rede não suportada: ${rede}`);
        const feito = { ok: true, id: r.id, url: r.url, em: tempo.local(), conta: conta.nome, conta_id: id, ...(r.pulado ? { pulado: r.pulado } : {}) };
        if (R.varias(rede)) res[rede].contas[id] = feito; else res[rede] = feito;
        run('UPDATE social_contas SET ultimo_erro=NULL WHERE id=?', conta.id);
        guardar(); // se a função for cortada, a próxima rodada não repete esta conta
        return { tentou: true, parar: false };
      } catch (e) {
        const lim = R.varias(rede) ? R.erroDeLimite(e) : null;
        const det = { ok: false, erro: e.message, em: tempo.local(), tentativas: lim ? ((est && est.tentativas) || 0) : tent, conta: conta.nome, conta_id: id, ...(lim ? { adiar_ate: tempo.local(new Date(Date.now() + 30 * 60e3)) } : {}) };
        if (R.varias(rede)) res[rede].contas[id] = det; else res[rede] = det;
        run('UPDATE social_contas SET ultimo_erro=? WHERE id=?', `${tempo.local()} · ${e.message}`.slice(0, 400), conta.id);
        guardar();
        return { tentou: true, parar: !!(lim && lim.app) };
      }
    };
    const meta = alvos.filter(([rede]) => R.varias(rede));
    const outrasP = Promise.all(alvos.filter(([rede]) => !R.varias(rede)).map(([rede, conta]) => uma(rede, conta)));
    const t0 = Date.now(); let fezMeta = 0; let pararMeta = false;
    for (const [rede, conta] of meta) {
      if (pararMeta) break;
      if (fezMeta > 0 && Date.now() - t0 >= orcamentoMs()) break; // cabe na função da Vercel; o resto fica para a próxima rodada
      const passo = await uma(rede, conta);
      if (passo && passo.tentou) fezMeta++;
      if (passo && passo.parar) pararMeta = true;
    }
    await outrasP;
    resumir(res, alvos);
    const estados = alvos.map(([rede, conta]) => lerEstado(res, rede, conta, porRede.get(rede)));
    const oks = estados.filter((e) => e && e.ok);
    const status = oks.length === alvos.length ? 'publicado' : oks.length ? 'parcial' : 'erro';
    const motivo = status === 'publicado' ? null : alvos.flatMap(([rede, conta]) => {
      const est = lerEstado(res, rede, conta, porRede.get(rede));
      if (!est || est.ok || !est.erro) return [];
      const quem = R.varias(rede) ? `${rede} (${conta.nome || conta.usuario || conta.conta_id})` : rede;
      return [`${quem}: ${est.erro}`];
    }).join(' | ');
    const final = voltar(status, { resultado: res, publicado_em: oks.length ? tempo.local() : null, legenda: post.editado ? null : legenda, hashtags: post.editado ? null : tags, motivo: motivo || null });
    audit(null, 'social_publicacao', `#${post.id} ${post.tipo} ${post.ref || ''} → ${status} (${alvos.map(([rede, conta]) => `${rede}${R.varias(rede) ? ':' + (conta.nome || conta.conta_id) : ''} ${lerEstado(res, rede, conta, porRede.get(rede)) && lerEstado(res, rede, conta, porRede.get(rede)).ok ? 'ok' : 'erro'}`).join(', ')})`.slice(0, 900));
    return final;
  } catch (e) {
    return voltar('erro', { motivo: e.message });
  }
}

/** O ciclo inteiro. */
async function ciclo({ forcarPlano = false, agora = tempo.local() } = {}) {
  const saida = { em: agora, planejado: null, publicados: [], pausado: false };
  if (getConfig('plataforma_suspensa') === '1') return { ...saida, suspensa: true };
  const ult = getConfig('social_planejado_em');
  if (forcarPlano || !ult || tempo.instante(agora) - tempo.instante(ult) > 50 * 60e3) {
    try { saida.planejado = await gerar.planejar({ agora }); } catch (e) { saida.erroPlano = e.message; console.error('[redes] planejar', e); }
  }
  const aj = planos.ajustes();
  if (aj.pausado) return { ...saida, pausado: true };
  // passou mais de 24 h sem sair (sistema parado, conta suspensa…): não publica atrasado, fica para postar à mão
  run(`UPDATE social_posts SET status='pronto_manual', motivo='Passou do horário sem publicar (mais de 24 h).' WHERE status='agendado' AND agendado_para < ?`, tempo.local(new Date(tempo.instante(agora).getTime() - 24 * 3600e3)));
  // a função pode ser cortada no meio (prazo da Vercel): post preso em "publicando" por mais de 10 min volta para nova tentativa
  run(`UPDATE social_posts SET status='erro', motivo='Interrompido no meio da publicação; tentando de novo.' WHERE status='publicando' AND atualizado_em < ?`, tempo.local(new Date(tempo.instante(agora).getTime() - 10 * 60e3)));
  const devidos = all(`SELECT * FROM social_posts WHERE agendado_para <= ? AND (status='agendado' OR (status IN ('erro','parcial') AND atualizado_em <= ?)) ORDER BY agendado_para LIMIT 20`,
    agora, tempo.local(new Date(tempo.instante(agora).getTime() - 15 * 60e3)).replace(/(\d{2}:\d{2})$/, '$1:00'));
  // ritmo: o limite de chamadas do app na Meta é baixo (~4 carrosséis por hora): no mínimo 14 min entre um post e o próximo
  const ultimo = getConfig('social_publicou_em');
  if (ultimo && tempo.instante(agora) - tempo.instante(ultimo) < INTERVALO_MIN * 60e3) { setConfig('social_ciclo_em', agora); return { ...saida, aguardando: 'ritmo' }; }
  for (const p of devidos) {
    if (saida.publicados.length >= MAX_POR_CICLO) break;
    if (p.status !== 'agendado' && !(await aindaFalta(p))) continue; // conta já publicada, esgotada ou no limite não segura a fila
    setConfig('social_publicou_em', agora);
    const r = await publicar(p);
    saida.publicados.push({ id: p.id, status: r && r.status });
  }
  setConfig('social_ciclo_em', agora);
  return saida;
}

module.exports = { ciclo, publicar, arteUrl, linkRastreado, legendas, preencher, textosDe, confereAssinatura, base, slidesDe, redesDe, resultadoDe, aindaFalta, lerEstado, contasAlvo };
