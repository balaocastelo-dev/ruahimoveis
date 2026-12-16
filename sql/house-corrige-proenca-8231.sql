-- Corrige o condomínio 8231 (Moriah Proença), gravado com a normalização
-- errada: a tabela do translate tinha um "o" a mais e "Proença" virou "PROENYA".
-- Só este registro. Não apaga dado, não mexe em RLS e não altera outras linhas.
-- Idempotente: rodar de novo não muda o que já estiver certo.
--
-- nome_busca é recalculado a partir do nome, com ç -> C.
-- slug e os campos de endereço só trocam a sílaba errada (proenya / Proenya / PROENYA).

BEGIN;

UPDATE house.condominios c
SET nome_busca = CASE
      WHEN c.nome IS NULL OR btrim(c.nome) = '' THEN c.nome_busca
      ELSE btrim(regexp_replace(upper(translate(c.nome,
        'áàâãäåéèêëíìîïóòôõöúùûüýÿçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÝŸÇÑ',
        'aaaaaaeeeeiiiiooooouuuuyycnAAAAAAEEEEIIIIOOOOOUUUUYYCN')),
        '[^A-Z0-9]+', ' ', 'g'))
    END,
    slug = CASE
      WHEN c.slug LIKE '%proenya%'
        AND NOT EXISTS (
          SELECT 1 FROM house.condominios o
          WHERE o.id <> c.id AND o.slug = replace(c.slug, 'proenya', 'proenca')
        )
      THEN replace(c.slug, 'proenya', 'proenca')
      ELSE c.slug
    END,
    logradouro = replace(replace(replace(logradouro, 'PROENYA', 'PROENCA'), 'Proenya', 'Proença'), 'proenya', 'proenca'),
    bairro = replace(replace(replace(bairro, 'PROENYA', 'PROENCA'), 'Proenya', 'Proença'), 'proenya', 'proenca'),
    cidade = replace(replace(replace(cidade, 'PROENYA', 'PROENCA'), 'Proenya', 'Proença'), 'proenya', 'proenca')
WHERE id = 8231;

COMMIT;

SELECT id, nome, nome_busca, slug, logradouro, bairro, cidade
FROM house.condominios
WHERE id = 8231;
