-- Alerta de lead (prazo de 5 min) e ficha por tipo. Só schema house, aditivo e idempotente.
ALTER TABLE house.leads ADD COLUMN IF NOT EXISTS primeiro_contato_em text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS detalhes text;
