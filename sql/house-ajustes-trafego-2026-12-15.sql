-- HOUSE: ajustes do grupo Tráfego House (testes de 09 a 15/12/2026).
-- Aditivo e idempotente. Não apaga dado, não altera RLS e não mexe
-- na migração do schema antigo nem em sql/plataforma.sql.
--
-- Ordem de aplicação no schema house:
--   1. sql/house-roleta-aprovacao.sql
--      (os GRANTs da roleta já foram aplicados em produção em 15/12/2026;
--       o arquivo agora os inclui para o próximo ambiente)
--   2. este arquivo
--   3. sql/house-complemento-gr-2026-12-15.sql
--
-- O painel continua no ar antes deste arquivo: os campos novos ficam ocultos
-- até as colunas existirem. Não há tabela nova, então não há GRANT extra:
-- house_app já tem privilégio em house.imoveis e a coluna herda o da tabela.
--
-- aceita_* guarda 'sim', 'nao' ou NULL (não informado). Sem CHECK, para não
-- recusar uma linha antiga se algum valor diferente já estiver gravado.
-- vagas_detalhes é JSON texto:
--   {"itens":[{"numero":"12","cobertura":"coberta","tipo":"livre","rotativa":true}],"obs":"..."}

BEGIN;

ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS torre_bloco text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS aceita_fgts text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS aceita_financiamento text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS aceita_permuta text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS permuta_obs text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS vagas_detalhes text;

CREATE OR REPLACE FUNCTION pg_temp.detalhe_texto(t text, chave text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE j jsonb;
BEGIN
  IF t IS NULL OR btrim(t) = '' THEN RETURN NULL; END IF;
  j := t::jsonb;
  RETURN nullif(btrim(j->>chave), '');
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

-- Copia detalhes.torre para torre_bloco só quando a coluna nova está vazia.
UPDATE house.imoveis
SET torre_bloco = left(pg_temp.detalhe_texto(detalhes, 'torre'), 40)
WHERE (torre_bloco IS NULL OR btrim(torre_bloco) = '')
  AND pg_temp.detalhe_texto(detalhes, 'torre') IS NOT NULL;

COMMIT;

-- Prévia, não grava. Textos de unidade que citam torre ou bloco, com torre_bloco
-- ainda vazio. A HOUSE aprova antes de qualquer UPDATE. Quadra e lote ficam em unidade.
SELECT id, codigo, unidade, torre_bloco
FROM house.imoveis
WHERE (torre_bloco IS NULL OR btrim(torre_bloco) = '')
  AND coalesce(unidade, '') ~* '(torre|bloco|unid)'
ORDER BY codigo;
