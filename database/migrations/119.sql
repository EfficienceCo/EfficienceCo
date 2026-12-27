-- REAJ-HON (#802): honorário cobrado pelo escritório de cada empresa atendida, e o reajuste anual.
-- Aqui `cliente_id` é o ESCRITÓRIO (tenant); a empresa atendida só existe dentro do Financeiro.
-- Aplicar ANTES de publicar o backend. (117 e 118 pertencem aos PRs #810 e #811.)
BEGIN;

CREATE TABLE honorarios (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id       UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  empresa_nome     TEXT NOT NULL,
  documento        TEXT NOT NULL,   -- CNPJ ou CPF, só dígitos
  email            TEXT,
  valor            NUMERIC(12,2) NOT NULL CHECK (valor > 0),
  data_base        DATE NOT NULL,   -- próximo reajuste
  indice           TEXT NOT NULL CHECK (indice IN ('IPCA', 'INPC', 'IGPM', 'FIXO')),
  percentual_fixo  NUMERIC(5,2) CHECK (percentual_fixo >= 0 AND percentual_fixo <= 100),
  contrato         TEXT,            -- identificação do contrato; nulo = sem aditivo
  ativo            BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((indice = 'FIXO') = (percentual_fixo IS NOT NULL)),
  UNIQUE (cliente_id, documento),
  UNIQUE (id, cliente_id)
);

-- Proposta (confirmado_em nulo) e histórico (confirmado) na mesma linha.
CREATE TABLE reajustes_honorarios (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id          UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  honorario_id        UUID NOT NULL,
  data_base           DATE NOT NULL,
  valor_antigo        NUMERIC(12,2) NOT NULL,
  indice              TEXT NOT NULL,
  percentual          NUMERIC(7,2) NOT NULL,  -- percentual real, mesmo negativo
  periodo_inicio      DATE,                   -- nulos quando FIXO
  periodo_fim         DATE,
  valor_calculado     NUMERIC(12,2) NOT NULL,
  valor_novo          NUMERIC(12,2) NOT NULL CHECK (valor_novo > 0),
  editado             BOOLEAN NOT NULL DEFAULT FALSE,
  calculado_em        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmado_em       TIMESTAMPTZ,
  confirmado_por      UUID REFERENCES usuarios(id),
  vigencia            DATE,
  -- Dados congelados na confirmação (e-mail e aditivo saem daqui).
  empresa_nome        TEXT,
  empresa_documento   TEXT,
  empresa_email       TEXT,
  contrato            TEXT,
  escritorio_nome     TEXT,
  escritorio_cnpj     TEXT,
  comunicacao_status  TEXT CHECK (comunicacao_status IN ('pendente', 'enviando', 'enviada', 'falha')),
  comunicacao_erro    TEXT,
  envio_iniciado_em   TIMESTAMPTZ,
  comunicado_em       TIMESTAMPTZ,
  UNIQUE (honorario_id, data_base),
  FOREIGN KEY (honorario_id, cliente_id) REFERENCES honorarios (id, cliente_id) ON DELETE CASCADE
);

CREATE INDEX reajustes_honorarios_cliente ON reajustes_honorarios (cliente_id, data_base);

-- Histórico confirmado não muda: só o andamento da comunicação.
CREATE OR REPLACE FUNCTION public.proteger_reajuste_confirmado()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  livres TEXT[] := ARRAY['comunicacao_status', 'comunicacao_erro', 'envio_iniciado_em', 'comunicado_em'];
BEGIN
  IF OLD.confirmado_em IS NOT NULL THEN
    IF TG_OP = 'UPDATE' THEN
      IF (to_jsonb(NEW) - livres) IS DISTINCT FROM (to_jsonb(OLD) - livres) THEN
        RAISE EXCEPTION 'reajuste_confirmado';
      END IF;
    -- A exclusão em cascata do escritório passa.
    ELSIF EXISTS (SELECT 1 FROM clientes WHERE id = OLD.cliente_id) THEN
      RAISE EXCEPTION 'reajuste_confirmado';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER reajustes_confirmado_imutavel
  BEFORE UPDATE OR DELETE ON reajustes_honorarios
  FOR EACH ROW EXECUTE FUNCTION public.proteger_reajuste_confirmado();

-- Confirmação atômica. SECURITY INVOKER: o RLS do usuário vale aqui dentro.
-- Devolve: confirmado | ja_confirmado | nao_encontrado | inativo | sem_email | desatualizado.
CREATE OR REPLACE FUNCTION public.confirmar_reajuste_honorario(p_reajuste UUID)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r reajustes_honorarios;
  h honorarios;
  -- Dia 1º do primeiro mês que começa pelo menos 30 dias depois de hoje.
  v_vigencia DATE := date_trunc('month',
    ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 30) + INTERVAL '1 month - 1 day')::date;
BEGIN
  SELECT * INTO r FROM reajustes_honorarios WHERE id = p_reajuste FOR UPDATE;
  IF NOT FOUND THEN RETURN 'nao_encontrado'; END IF;
  IF r.confirmado_em IS NOT NULL THEN RETURN 'ja_confirmado'; END IF;

  SELECT * INTO h FROM honorarios WHERE id = r.honorario_id FOR UPDATE;
  IF NOT h.ativo THEN RETURN 'inativo'; END IF;
  IF NULLIF(btrim(h.email), '') IS NULL THEN RETURN 'sem_email'; END IF;
  -- O cadastro mudou depois do cálculo.
  IF h.data_base <> r.data_base OR h.valor <> r.valor_antigo OR h.indice <> r.indice
     OR (h.indice = 'FIXO' AND h.percentual_fixo <> r.percentual) THEN
    RETURN 'desatualizado';
  END IF;

  UPDATE reajustes_honorarios SET
    confirmado_em = NOW(),
    confirmado_por = auth.uid(),
    vigencia = v_vigencia,
    empresa_nome = h.empresa_nome,
    empresa_documento = h.documento,
    empresa_email = h.email,
    contrato = h.contrato,
    (escritorio_nome, escritorio_cnpj) = (SELECT nome, cnpj FROM clientes WHERE id = r.cliente_id),
    comunicacao_status = 'pendente'
  WHERE id = r.id;

  UPDATE honorarios SET valor = r.valor_novo, data_base = (data_base + INTERVAL '1 year')::date
  WHERE id = h.id;

  RETURN 'confirmado';
END $$;

REVOKE ALL ON FUNCTION public.proteger_reajuste_confirmado() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirmar_reajuste_honorario(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirmar_reajuste_honorario(UUID) TO authenticated, service_role;

-- RLS no padrão da 103/116. rls_pode_escrever não lista estas tabelas: só admins escrevem.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['honorarios', 'reajustes_honorarios'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY rls_leitura ON public.%I FOR SELECT TO authenticated
         USING (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id())', t);
    EXECUTE format(
      'CREATE POLICY rls_escrita ON public.%I FOR ALL TO authenticated
         USING (public.rls_pode_escrever(%L)
                AND (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id()))
         WITH CHECK (public.rls_pode_escrever(%L)
                AND (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id()))', t, t, t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON honorarios, reajustes_honorarios TO authenticated, service_role;

COMMIT;

-- Rollback (depois de reverter o backend):
-- DROP FUNCTION confirmar_reajuste_honorario(uuid);
-- DROP TABLE reajustes_honorarios, honorarios;
-- DROP FUNCTION proteger_reajuste_confirmado();
