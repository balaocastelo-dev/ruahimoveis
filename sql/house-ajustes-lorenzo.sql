-- Ajustes pedidos pelo Lorenzo (09/12/2026). SÓ para o schema house. Tudo aditivo:
-- colunas novas (nulas) e a trava de etapas do lead passa a aceitar também 'visita_agendada' e 'visita_realizada'
-- (todas as etapas antigas continuam válidas). Idempotente.
BEGIN;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS chaves_local text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS captador_id integer REFERENCES house.usuarios(id);
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS inativo_motivo text;
ALTER TABLE house.imoveis ADD COLUMN IF NOT EXISTS inativo_em text;
ALTER TABLE house.visitas ADD COLUMN IF NOT EXISTS origem text;
ALTER TABLE house.leads DROP CONSTRAINT IF EXISTS leads_etapa_check;
ALTER TABLE house.leads ADD CONSTRAINT leads_etapa_check
  CHECK (etapa IN ('novo','qualificado','visita_agendada','visita_realizada','visita','proposta','escritura','perdido'));
COMMIT;
