// Segmentos das contas Meta da HOUSE. Cada imóvel sai em uma conta só.
// A ordem é: acima de R$ 2 milhões, Paulínia, casa, terreno/área/chácara, e o resto na principal.
// Dicas e bairros, e bastidores, são só conteúdo. Enquanto ninguém tiver segmento, as contas
// marcadas seguem recebendo os posts como hoje.
const ALTO_PADRAO = 2000000;
const SEGMENTOS = [
  { id: 'principal', nome: 'HOUSE: conta principal' },
  { id: 'dicas', nome: 'HOUSE Dicas e Bairros' },
  { id: 'select', nome: 'HOUSE Select Alto Padrão' },
  { id: 'paulinia', nome: 'HOUSE Paulínia e Região' },
  { id: 'casas', nome: 'HOUSE Casas' },
  { id: 'terrenos', nome: 'HOUSE Terrenos e Chácaras' },
  { id: 'bastidores', nome: 'HOUSE Bastidores' },
];
const IDS = new Set(SEGMENTOS.map((s) => s.id));
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function lerDados(conta) {
  let d = {};
  try { d = JSON.parse((conta && conta.dados) || '{}') || {}; } catch { d = {}; }
  const segmento = IDS.has(d.segmento) ? d.segmento : null;
  return { segmento, principal: !!(segmento && d.principal) };
}
const segmentoDeConta = (conta) => lerDados(conta).segmento;

function tipoDe(im) { return semAcento(im && im.tipo); }
function ehCasa(im) {
  const t = tipoDe(im);
  return /^casas?\b/.test(t) && !/comercial/.test(t);
}
function ehTerreno(im) {
  const t = tipoDe(im);
  return /\bterreno\b/.test(t) || /^area\b/.test(t) || /\bchacara\b/.test(t);
}
function emPaulinia(im) {
  return /\bpaulinia\b/.test(semAcento([im && im.cidade, im && im.bairro].filter(Boolean).join(' ')));
}
function acimaDoSelect(im) {
  return !!im && String(im.finalidade || '') !== 'locacao' && Number(im.valor) > ALTO_PADRAO;
}

/**
 * Segmento de um post. Imóvel: Select, Paulínia, casas, terrenos, principal.
 * Texto de dica ou bairro vai para Dicas e Bairros. Bastidor vai para Bastidores.
 */
function segmentoDe(post, v) {
  const tipo = post && post.tipo;
  if (tipo === 'bastidores' || (post && post.origem === 'bastidores')) return 'bastidores';
  if (tipo === 'blog' || tipo === 'bairro' || tipo === 'dica' || tipo === 'mitos' || tipo === 'engajamento') return 'dicas';
  if (tipo === 'novidades' || tipo === 'revista') return 'principal';
  if (tipo === 'imovel' || tipo === 'signature') {
    const im = v && v.x && v.x.imovel;
    if (acimaDoSelect(im) || (tipo === 'signature' && !(im && Number(im.valor) > 0 && Number(im.valor) <= ALTO_PADRAO))) return 'select';
    if (im && emPaulinia(im)) return 'paulinia';
    if (im && ehCasa(im)) return 'casas';
    if (im && ehTerreno(im)) return 'terrenos';
  }
  return 'principal';
}

/** Uma conta principal por segmento, nesta rede. Sem segmento em lugar nenhum, devolve a lista inteira. */
function escolherContas(contas, segmento, temSegmento) {
  if (!temSegmento) return contas;
  const doSeg = contas.filter((c) => segmentoDeConta(c) === segmento);
  if (!doSeg.length) return contas.filter((c) => !segmentoDeConta(c));
  const principais = doSeg.filter((c) => lerDados(c).principal);
  return (principais.length ? principais : doSeg).slice().sort((a, b) => a.id - b.id).slice(0, 1);
}

module.exports = { ALTO_PADRAO, SEGMENTOS, lerDados, segmentoDeConta, segmentoDe, escolherContas };
