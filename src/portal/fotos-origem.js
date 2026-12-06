// Origem das fotos da carteira da HOUSE no portal e nos links públicos.
//
// As URLs no banco apontam para o servidor do ProLiant (Tailscale Funnel:
// https://house-fotos.tailb0ecdc.ts.net/<CÓDIGO>/<NN>.jpg?origem=house). Quando
// aquele computador está desligado, o portal busca a foto, falha e responde 502 —
// o visitante vê o imóvel sem imagem. A cópia estável (mesma pasta e o mesmo
// nome, já com a marca da HOUSE) fica no Vercel Blob. Só reescrevemos esse
// endereço antigo; qualquer outra origem segue como está. FOTOS_BASE troca a
// base nova, se um dia ela mudar.
const ANTIGA = 'https://house-fotos.tailb0ecdc.ts.net';
const PADRAO = 'https://c7cyc7zhsfeljmmq.public.blob.vercel-storage.com';

function urlFotoExterna(url) {
  const u = String(url || '');
  const nova = String(process.env.FOTOS_BASE || PADRAO).replace(/\/+$/, '');
  if (nova && u.startsWith(ANTIGA)) return nova + u.slice(ANTIGA.length);
  return u;
}

module.exports = { urlFotoExterna, ANTIGA, PADRAO };
