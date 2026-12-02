-- Tratamento automático das fotos novas da carteira (02/12/2026).
-- Toda foto NOVA da pasta "Fotos" entra na fila (marca_status='pendente') por um gatilho no banco, venha de onde
-- vier (upload na ficha, mídia do WhatsApp, script, API). O robô "marca-house" no ProLiant tira a marca d'água de
-- origem quando reconhece uma, aplica o logo da casa no canto inferior direito e troca url_externa pela foto tratada.
-- Fotos que já existem ficam com marca_status NULL: o gatilho é só de INSERT, nada antigo é reprocessado.
-- Fica de fora: Fotos internas (anúncios de terceiros, nunca públicas), fachada do Street View, foto da Caixa
-- e foto que já chega tratada (?origem=house).
-- Aplicar por esquema de imobiliária (hoje só house). Idempotente.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['house'] LOOP
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_status text', s);
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_pedido_em timestamptz', s);
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_em timestamptz', s);
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_tentativas integer NOT NULL DEFAULT 0', s);
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_origem text', s);
    EXECUTE format('ALTER TABLE %I.arquivos ADD COLUMN IF NOT EXISTS marca_info text', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_arq_marca_fila ON %I.arquivos(marca_status, marca_pedido_em) WHERE marca_status IN (''pendente'',''processando'')', s);
    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %I.fotos_marca_pendente() RETURNS trigger LANGUAGE plpgsql AS $b$
      BEGIN
        IF NEW.marca_status IS NULL AND NEW.categoria = 'Fotos' AND coalesce(NEW.mime, '') LIKE 'image/%%'
           AND coalesce(NEW.url_externa, '') !~ '^/(api/fachada|oportunidades/)'
           AND coalesce(NEW.url_externa, '') !~ '[?&]origem=house' THEN
          NEW.marca_status := 'pendente';
          NEW.marca_pedido_em := now();
        END IF;
        RETURN NEW;
      END $b$ $f$, s);
    EXECUTE format('DROP TRIGGER IF EXISTS tg_fotos_marca ON %I.arquivos', s);
    EXECUTE format('CREATE TRIGGER tg_fotos_marca BEFORE INSERT ON %I.arquivos FOR EACH ROW EXECUTE FUNCTION %I.fotos_marca_pendente()', s, s);
  END LOOP;
END $$;
