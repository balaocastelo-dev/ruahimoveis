-- HOUSE: completa torre, unidade, andar e condomínio dos 45 imóveis importados
-- do Gestão Real (relatório de 15/12/2026, já sem endereço).
--
-- Aplicar DEPOIS de sql/house-ajustes-trafego-2026-12-15.sql.
-- Idempotente: só preenche campo vazio. Não troca unidade, torre, andar nem
-- condomínio que a equipe já tiver gravado. Não mexe em RLS.
--
-- Regras, casando por codigo:
--   apartamento        -> unidade
--   bloco              -> torre_bloco
--   quadra/lote        -> unidade ("Quadra X Lote Y") quando não há apartamento
--   andar              -> detalhes.andar
--   condominio + cidade -> house.condominios pelo nome normalizado (sem acento,
--                         maiúsculas) e cidade; se não existir, cria com as mesmas
--                         colunas de salvarCondominio (fontes = cadastro).
--
-- Conferência: os SELECTs do final listam o que ficou preenchido e o que
-- continua vazio mesmo com dado no relatório.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'house' AND table_name = 'imoveis' AND column_name = 'torre_bloco'
  ) THEN
    RAISE EXCEPTION 'Aplique antes sql/house-ajustes-trafego-2026-12-15.sql (falta house.imoveis.torre_bloco).';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.chave(s text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(upper(translate(coalesce(s, ''),
    'áàâãäåéèêëíìîïóòôõöúùûüýÿçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÝŸÇÑ',
    'aaaaaaeeeeiiiioooooouuuuyycnAAAAAAEEEEIIIIOOOOOUUUUYYCN')),
    '[^A-Z0-9]+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION pg_temp.json_ok(t text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF t IS NULL OR btrim(t) = '' THEN RETURN true; END IF;
  PERFORM t::jsonb;
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.detalhe_texto(t text, chave text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE j jsonb;
BEGIN
  IF t IS NULL OR btrim(t) = '' OR NOT pg_temp.json_ok(t) THEN RETURN NULL; END IF;
  j := t::jsonb;
  RETURN nullif(btrim(j->>chave), '');
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

CREATE TEMP TABLE gr_comp (
  codigo text PRIMARY KEY,
  apartamento text,
  bloco text,
  quadra text,
  lote text,
  andar text,
  condominio text,
  cidade text
) ON COMMIT DROP;

INSERT INTO gr_comp (codigo, apartamento, bloco, quadra, lote, andar, condominio, cidade) VALUES
  ('AP000156', '402', '1', NULL, NULL, '4', 'Residencial Topazio', 'Campinas/SP'),
  ('CA000195', 'Casa2', NULL, NULL, NULL, NULL, 'Condominio Turmalina', 'Campinas/SP'),
  ('CA000196', 'Casa4', NULL, NULL, NULL, NULL, 'Condominio Turmalina', 'Campinas/SP'),
  ('CA000197', 'Casa1', NULL, NULL, NULL, NULL, 'Condominio Turmalina', 'Campinas/SP'),
  ('CA000198', 'Casa3', NULL, NULL, NULL, NULL, 'Condominio Turmalina', 'Campinas/SP'),
  ('CA000199', NULL, NULL, NULL, NULL, NULL, 'Condomínio Residencial Jardim Chapadão', 'Campinas/SP'),
  ('CA000204', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('AP000260', NULL, NULL, NULL, NULL, NULL, 'Condominio Dona Elvira', 'Campinas/SP'),
  ('AP000264', NULL, NULL, NULL, NULL, '3', 'Condom Edificio Topazio', 'Campinas/SP'),
  ('AP000274', '301', 'bloco I', NULL, NULL, '3', 'Condominio Bandeirantes', 'Campinas/SP'),
  ('AP000277', '24', 'Edificio 1', NULL, NULL, '2', 'Condominio Resort Brisa da Mata', 'Campinas/SP'),
  ('ST000286', '3502', NULL, NULL, NULL, '35', 'Condomínio Sirius Patriani', 'Campinas/SP'),
  ('CA000287', NULL, NULL, NULL, NULL, NULL, 'Residencial Vale do Itamaracá', 'Valinhos/SP'),
  ('AP000290', NULL, NULL, NULL, NULL, '6', 'Villa Real - Orleans', 'Campinas/SP'),
  ('AP000294', '334', 'BL T 3A', NULL, NULL, '3', 'RESIDENCIAL BANDEIRANTES', 'Campinas/SP'),
  ('SL000295', NULL, NULL, NULL, NULL, NULL, NULL, 'Valinhos/SP'),
  ('TE000300', NULL, NULL, NULL, NULL, NULL, 'Alphaville Dom Pedro Zero', 'Campinas/SP'),
  ('TE000303', NULL, NULL, NULL, NULL, NULL, 'Residencial Vale do Itamaracá', 'Valinhos/SP'),
  ('CA000304', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('CA000309', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('CA000317', '132', NULL, NULL, NULL, NULL, 'Le Village Valinhos', 'Valinhos/SP'),
  ('CA000319', NULL, NULL, NULL, NULL, NULL, 'Haras Bela Vista', 'Campinas/SP'),
  ('AP000320', NULL, NULL, NULL, NULL, '2', 'Condomínio Edificio Junior´s', 'Campinas/SP'),
  ('CA000324', NULL, NULL, NULL, NULL, NULL, NULL, 'Itu/SP'),
  ('BA000327', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('CO000347', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('AP000348', NULL, NULL, NULL, NULL, NULL, 'Condomínio Penedos', 'Campinas/SP'),
  ('AP000349', '112', 'B', NULL, NULL, NULL, 'Dom Jose e Dona Yolanda', 'Campinas/SP'),
  ('AP000350', '102', 'Bloco A', NULL, NULL, NULL, 'Dom Jose e Dona Yolanda', 'Campinas/SP'),
  ('AP000351', '73', 'Bloco B', NULL, NULL, NULL, 'Dom Jose e Dona Yolanda', 'Campinas/SP'),
  ('AP000352', '74', 'Bloco B - Dom José/Dona Yolanda', NULL, NULL, NULL, 'Dom Jose e Dona Yolanda', 'Campinas/SP'),
  ('TE000353', NULL, NULL, '11', '12', NULL, NULL, 'Vinhedo/SP'),
  ('KI000370', '13', NULL, NULL, NULL, '1', 'Edifício Serra do Mar', 'Campinas/SP'),
  ('AR000372', NULL, NULL, NULL, NULL, NULL, NULL, 'Paulínia/SP'),
  ('AR000373', NULL, NULL, NULL, NULL, NULL, NULL, 'Paulínia/SP'),
  ('AP000377', NULL, NULL, NULL, NULL, NULL, 'Canto dos Bem te Vis', 'Campinas/SP'),
  ('SL000384', NULL, NULL, NULL, NULL, NULL, 'Cambui', 'Campinas/SP'),
  ('AP000398', NULL, NULL, NULL, NULL, NULL, 'Moriah Proença Patriani', 'Campinas/SP'),
  ('CA000406', NULL, NULL, NULL, '1', NULL, NULL, 'Sumaré/SP'),
  ('CA000407', NULL, NULL, NULL, '3', NULL, NULL, 'Sumaré/SP'),
  ('CA000408', NULL, NULL, NULL, '2', NULL, NULL, 'Sumaré/SP'),
  ('CA000465', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('AP000489', '175', 'T4', NULL, NULL, '17', 'Central View Residence', 'Campinas/SP'),
  ('PR000492', NULL, NULL, NULL, NULL, NULL, NULL, 'Campinas/SP'),
  ('AP000493', '81', NULL, NULL, NULL, '8', 'Exclusivo Cambui', 'Campinas/SP');

-- Nome normalizado + primeira palavra da cidade (Campinas/SP e "Campinas" casam).
CREATE TEMP TABLE gr_cond (
  nome text,
  cidade_nome text,
  uf text,
  nome_chave text,
  cidade_chave text,
  condominio_id integer,
  PRIMARY KEY (nome_chave, cidade_chave)
) ON COMMIT DROP;

INSERT INTO gr_cond (nome, cidade_nome, uf, nome_chave, cidade_chave)
SELECT DISTINCT ON (pg_temp.chave(condominio), pg_temp.chave(split_part(cidade, '/', 1)))
  btrim(condominio),
  btrim(split_part(cidade, '/', 1)),
  nullif(upper(btrim(split_part(coalesce(cidade, ''), '/', 2))), ''),
  pg_temp.chave(condominio),
  pg_temp.chave(split_part(cidade, '/', 1))
FROM gr_comp
WHERE condominio IS NOT NULL AND btrim(condominio) <> ''
ORDER BY pg_temp.chave(condominio), pg_temp.chave(split_part(cidade, '/', 1)), length(btrim(condominio)) DESC;

UPDATE gr_cond n
SET condominio_id = c.id
FROM (
  SELECT DISTINCT ON (n2.nome_chave, n2.cidade_chave) n2.nome_chave, n2.cidade_chave, c2.id
  FROM gr_cond n2
  JOIN house.condominios c2
    ON pg_temp.chave(c2.nome) = n2.nome_chave
   AND (
     c2.cidade IS NULL OR btrim(c2.cidade) = ''
     OR split_part(pg_temp.chave(c2.cidade), ' ', 1) = n2.cidade_chave
   )
  ORDER BY n2.nome_chave, n2.cidade_chave,
    CASE WHEN split_part(pg_temp.chave(coalesce(c2.cidade, '')), ' ', 1) = n2.cidade_chave THEN 0 ELSE 1 END,
    c2.id
) c
WHERE n.nome_chave = c.nome_chave AND n.cidade_chave = c.cidade_chave;

INSERT INTO house.condominios (nome, cidade, uf, nome_busca, slug, fontes, tipo)
SELECT n.nome,
  nullif(n.cidade_nome, ''),
  n.uf,
  n.nome_chave,
  CASE
    WHEN EXISTS (SELECT 1 FROM house.condominios x WHERE x.slug = s.slug) THEN left(s.slug, 72) || '-gr'
    ELSE s.slug
  END,
  'cadastro',
  CASE WHEN EXISTS (
    SELECT 1 FROM gr_comp g
    JOIN house.imoveis i ON i.codigo = g.codigo
    WHERE pg_temp.chave(g.condominio) = n.nome_chave
      AND pg_temp.chave(split_part(coalesce(g.cidade, ''), '/', 1)) = n.cidade_chave
      AND coalesce(i.tipo, '') ~* 'casa|sobrado|ch[áa]cara|s[íi]tio|terreno'
  ) THEN 'horizontal' ELSE 'vertical' END
FROM gr_cond n
CROSS JOIN LATERAL (
  SELECT left(trim(both '-' FROM regexp_replace(lower(translate(n.nome,
    'áàâãäåéèêëíìîïóòôõöúùûüýÿçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÝŸÇÑ',
    'aaaaaaeeeeiiiioooooouuuuyycnAAAAAAEEEEIIIIOOOOOUUUUYYCN')), '[^a-z0-9]+', '-', 'g')), 48)
    || '-' || lower((
      SELECT min(g.codigo) FROM gr_comp g
      WHERE pg_temp.chave(g.condominio) = n.nome_chave
        AND pg_temp.chave(split_part(coalesce(g.cidade, ''), '/', 1)) = n.cidade_chave
    )) AS slug
) s
WHERE n.condominio_id IS NULL;

UPDATE gr_cond n
SET condominio_id = c.id
FROM house.condominios c
WHERE n.condominio_id IS NULL
  AND pg_temp.chave(c.nome) = n.nome_chave
  AND (
    c.cidade IS NULL OR btrim(c.cidade) = ''
    OR split_part(pg_temp.chave(c.cidade), ' ', 1) = n.cidade_chave
  );

UPDATE house.imoveis i
SET
  unidade = CASE
    WHEN i.unidade IS NOT NULL AND btrim(i.unidade) <> '' THEN i.unidade
    WHEN g.apartamento IS NOT NULL AND btrim(g.apartamento) <> '' THEN left(btrim(g.apartamento), 40)
    WHEN (g.quadra IS NOT NULL AND btrim(g.quadra) <> '') OR (g.lote IS NOT NULL AND btrim(g.lote) <> '') THEN left(btrim(concat_ws(' ',
      CASE WHEN g.quadra IS NOT NULL AND btrim(g.quadra) <> '' THEN 'Quadra ' || btrim(g.quadra) END,
      CASE WHEN g.lote IS NOT NULL AND btrim(g.lote) <> '' THEN 'Lote ' || btrim(g.lote) END
    )), 40)
    ELSE i.unidade
  END,
  torre_bloco = CASE
    WHEN i.torre_bloco IS NOT NULL AND btrim(i.torre_bloco) <> '' THEN i.torre_bloco
    WHEN g.bloco IS NOT NULL AND btrim(g.bloco) <> '' THEN left(btrim(g.bloco), 40)
    ELSE i.torre_bloco
  END,
  condominio_id = coalesce(i.condominio_id, n.condominio_id),
  detalhes = CASE
    WHEN g.andar IS NULL OR btrim(g.andar) = '' THEN i.detalhes
    WHEN i.detalhes IS NOT NULL AND btrim(i.detalhes) <> '' AND NOT pg_temp.json_ok(i.detalhes) THEN i.detalhes
    WHEN pg_temp.detalhe_texto(i.detalhes, 'andar') IS NOT NULL THEN i.detalhes
    WHEN i.detalhes IS NULL OR btrim(i.detalhes) = '' THEN jsonb_build_object('andar', left(btrim(g.andar), 10))::text
    ELSE (i.detalhes::jsonb || jsonb_build_object('andar', left(btrim(g.andar), 10)))::text
  END
FROM gr_comp g
LEFT JOIN gr_cond n
  ON n.nome_chave = pg_temp.chave(g.condominio)
 AND n.cidade_chave = pg_temp.chave(split_part(coalesce(g.cidade, ''), '/', 1))
WHERE i.codigo = g.codigo
  AND (
    ((i.unidade IS NULL OR btrim(i.unidade) = '') AND (
      (g.apartamento IS NOT NULL AND btrim(g.apartamento) <> '')
      OR (g.quadra IS NOT NULL AND btrim(g.quadra) <> '')
      OR (g.lote IS NOT NULL AND btrim(g.lote) <> '')
    ))
    OR ((i.torre_bloco IS NULL OR btrim(i.torre_bloco) = '') AND g.bloco IS NOT NULL AND btrim(g.bloco) <> '')
    OR (i.condominio_id IS NULL AND n.condominio_id IS NOT NULL)
    OR (
      g.andar IS NOT NULL AND btrim(g.andar) <> ''
      AND pg_temp.detalhe_texto(i.detalhes, 'andar') IS NULL
      AND (i.detalhes IS NULL OR btrim(i.detalhes) = '' OR pg_temp.json_ok(i.detalhes))
    )
  );

-- Conferência. achou = o código existe na carteira.
SELECT g.codigo,
  (i.id IS NOT NULL) AS achou,
  i.unidade,
  i.torre_bloco,
  pg_temp.detalhe_texto(i.detalhes, 'andar') AS andar,
  c.nome AS condominio,
  CASE
    WHEN i.id IS NULL THEN 'código não está na carteira'
    WHEN g.apartamento IS NOT NULL AND btrim(g.apartamento) <> '' AND (i.unidade IS NULL OR btrim(i.unidade) = '') THEN 'unidade continua vazia'
    WHEN ((g.quadra IS NOT NULL AND btrim(g.quadra) <> '') OR (g.lote IS NOT NULL AND btrim(g.lote) <> ''))
      AND (g.apartamento IS NULL OR btrim(g.apartamento) = '')
      AND (i.unidade IS NULL OR btrim(i.unidade) = '') THEN 'unidade (quadra/lote) continua vazia'
    WHEN g.bloco IS NOT NULL AND btrim(g.bloco) <> '' AND (i.torre_bloco IS NULL OR btrim(i.torre_bloco) = '') THEN 'torre/bloco continua vazio'
    WHEN g.andar IS NOT NULL AND btrim(g.andar) <> '' AND pg_temp.detalhe_texto(i.detalhes, 'andar') IS NULL THEN 'andar continua vazio'
    WHEN g.condominio IS NOT NULL AND btrim(g.condominio) <> '' AND i.condominio_id IS NULL THEN 'condomínio continua vazio'
    ELSE NULL
  END AS pendencia
FROM gr_comp g
LEFT JOIN house.imoveis i ON i.codigo = g.codigo
LEFT JOIN house.condominios c ON c.id = i.condominio_id
ORDER BY g.codigo;

SELECT
  count(*) AS registros,
  count(i.id) AS achados,
  count(*) FILTER (WHERE g.apartamento IS NOT NULL AND btrim(g.apartamento) <> '' AND i.unidade IS NOT NULL AND btrim(i.unidade) <> '') AS com_unidade,
  count(*) FILTER (WHERE g.bloco IS NOT NULL AND btrim(g.bloco) <> '' AND i.torre_bloco IS NOT NULL AND btrim(i.torre_bloco) <> '') AS com_torre,
  count(*) FILTER (WHERE g.condominio IS NOT NULL AND btrim(g.condominio) <> '' AND i.condominio_id IS NOT NULL) AS com_condominio
FROM gr_comp g
LEFT JOIN house.imoveis i ON i.codigo = g.codigo;

COMMIT;
