// O que pode aparecer no portal e nas páginas públicas.
// Sem a coluna de aprovação (banco antigo), vale só o status "publicado".
// Com a coluna: NULL é o legado já no ar; "aprovado" passou pelo administrativo.
const { temColuna } = require('../util');

function where(alias = 'i') {
  const base = `${alias}.status='publicado'`;
  if (!temColuna('imoveis', 'aprovacao')) return base;
  return `${base} AND (${alias}.aprovacao IS NULL OR ${alias}.aprovacao='aprovado')`;
}

module.exports = { where };
