-- Inclui Gabriel Lorenzo (id 2) e Nayara Cuani (id 1) na fila Alto Padrão.
-- Só entra quem ainda é adm ativo. Não coloca ninguém na fila geral e não marca online:
-- o lead só sai quando a pessoa clicar em "Ficar online na campanha".
-- Aditivo e idempotente. Não altera RLS e não mexe em outras filas.

BEGIN;

INSERT INTO house.roleta_fila (campanha_id, usuario_id, ordem)
SELECT c.id, u.id,
  coalesce((SELECT max(f.ordem) FROM house.roleta_fila f WHERE f.campanha_id = c.id), -1)
  + row_number() OVER (ORDER BY CASE u.id WHEN 2 THEN 0 WHEN 1 THEN 1 ELSE 2 END)
FROM house.roleta_campanhas c
JOIN house.usuarios u ON u.id IN (2, 1) AND u.ativo = 1 AND u.perfil = 'adm'
WHERE c.slug = 'alto-padrao'
  AND NOT EXISTS (
    SELECT 1 FROM house.roleta_fila x WHERE x.campanha_id = c.id AND x.usuario_id = u.id
  );

COMMIT;

SELECT u.id, u.nome, u.perfil, f.ordem, c.slug
FROM house.roleta_fila f
JOIN house.usuarios u ON u.id = f.usuario_id
JOIN house.roleta_campanhas c ON c.id = f.campanha_id
WHERE c.slug = 'alto-padrao' AND u.id IN (1, 2)
ORDER BY f.ordem, u.id;
