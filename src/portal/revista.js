// A edição da revista do portal: os mesmos capítulos, imóveis e capa da
// página /imoveis/revista, usados também no PDF.

const { CAPITULOS, CARTA } = require('./edicoes');
const cfg = require('../config');
const tenant = require('../tenant');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const ehSignature = (im) => !!(im && im.origem !== 'radar-demo' && im.finalidade !== 'locacao' && im.valor && im.valor >= tenant.signatureLimite());

function chaveEdicao(agora = new Date()) {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}

function rotuloEdicao(agora = new Date()) {
  return `Edição de ${MESES[agora.getMonth()]} de ${agora.getFullYear()}`;
}

function slugArquivo(agora = new Date()) {
  return `revista-house-${MESES[agora.getMonth()]}-${agora.getFullYear()}`;
}

/** Mesma escolha da página da revista: até 3 imóveis por capítulo, os mais fotogênicos primeiro; Signature fica de fora. */
function montarEdicao(lista, artigos = [], agora = new Date()) {
  const edicao = rotuloEdicao(agora);
  const chave = chaveEdicao(agora);
  const comuns = (lista || []).filter((x) => x && x.imovel && x.pagina && !ehSignature(x.imovel));
  const usados = new Set();
  const caps = CAPITULOS.map((c) => {
    const ims = comuns.filter((x) => c.tipos.includes(x.imovel.tipo) && !usados.has(x.imovel.codigo))
      .sort((a, b) => Math.min(b.imovel.fotos.length, 20) - Math.min(a.imovel.fotos.length, 20) || (b.imovel.valor || 0) - (a.imovel.valor || 0))
      .slice(0, 3);
    ims.forEach((x) => usados.add(x.imovel.codigo));
    return { c, ims };
  }).filter((k) => k.ims.length);
  const capa = caps.map((k) => k.ims[0]).sort((a, b) => Math.min(b.imovel.fotos.length, 20) - Math.min(a.imovel.fotos.length, 20) || (b.imovel.valor || 0) - (a.imovel.valor || 0))[0] || comuns[0] || null;
  const blog = (artigos || []).slice(0, 3);
  const destaques = caps.flatMap((k) => k.ims);
  return {
    edicao,
    chave,
    arquivo: slugArquivo(agora),
    capa,
    caps,
    blog,
    carta: CARTA,
    comuns,
    restantes: comuns.length - usados.size,
    destaques,
    cliente: cfg.CLIENTE_NOME,
  };
}

module.exports = { montarEdicao, chaveEdicao, rotuloEdicao, slugArquivo, ehSignature, MESES };
