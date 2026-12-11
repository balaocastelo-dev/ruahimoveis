// Publicar no portal exige aprovação do administrativo quando o anúncio
// foi cadastrado ou editado por um corretor. Imóvel antigo (aprovacao NULL)
// continua no ar até alguém da equipe mexer nele.
const A = require('../auth');
const { one, run } = require('../db');
const { temColuna, falha, txt } = require('../util');

const ligada = () => temColuna('imoveis', 'aprovacao');
const agora = () => one("SELECT datetime('now','localtime') t").t;
const AVISO = 'Imóvel enviado para aprovação do administrativo. Ele só entra no portal depois da aprovação.';

function marcaPendente(c) {
  c.aprovacao = 'pendente';
  c.aprovacao_obs = null;
  c.aprovacao_em = null;
  c.aprovacao_por = null;
}

// Muda o objeto de campos do imóvel. Devolve aviso para a tela, ou null.
function aplica(c, u, atual) {
  if (!ligada() || !c) return null;
  if (A.veTudo(u)) {
    if (c.status === 'publicado') {
      c.aprovacao = 'aprovado';
      c.aprovacao_obs = null;
      c.aprovacao_em = agora();
      c.aprovacao_por = u.id;
    }
    return null;
  }
  const eraPublico = !!(atual && atual.status === 'publicado');
  const querPublico = c.status === 'publicado';
  if (querPublico || eraPublico) c.status = 'captacao';
  marcaPendente(c);
  return AVISO;
}

function decidir(im, u, b) {
  if (!ligada()) falha(400, 'Aprovação ainda não está liberada neste banco.');
  if (!A.veTudo(u)) falha(403, 'Só o administrativo aprova anúncio.');
  const acao = b && b.acao;
  const obs = txt(b && b.obs, 500);
  if (acao === 'aprovar') {
    run(`UPDATE imoveis SET status='publicado', aprovacao='aprovado', aprovacao_obs=NULL, aprovacao_em=datetime('now','localtime'), aprovacao_por=?, atualizado_em=datetime('now','localtime') WHERE id=?`, u.id, im.id);
    return { aprovacao: 'aprovado', status: 'publicado' };
  }
  if (acao !== 'ajuste' && acao !== 'reprovar') falha(400, 'Ação inválida.');
  if (!obs) falha(400, 'Escreva a observação para o corretor.');
  const status = im.status === 'publicado' ? 'captacao' : im.status;
  const aprovacao = acao === 'ajuste' ? 'ajuste' : 'reprovado';
  run(`UPDATE imoveis SET status=?, aprovacao=?, aprovacao_obs=?, aprovacao_em=datetime('now','localtime'), aprovacao_por=?, atualizado_em=datetime('now','localtime') WHERE id=?`, status, aprovacao, obs, u.id, im.id);
  return { aprovacao, status };
}

module.exports = { ligada, aplica, decidir, AVISO };
