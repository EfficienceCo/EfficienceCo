-- CONT-BAL (#800): plano de contas por cliente, lançamento em partida dobrada e balancete mensal.
-- Aplicar ANTES de publicar o backend.
BEGIN;

CREATE TABLE plano_contas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id  UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  codigo      TEXT NOT NULL,
  nome        TEXT NOT NULL,
  analitica   BOOLEAN NOT NULL,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cliente_id, codigo),
  UNIQUE (id, cliente_id)
);

-- Nulas: lançamento antigo fica sem conta até o contador classificar (tipo e conciliação não mudam).
-- A FK composta impede apontar para conta de outro cliente.
ALTER TABLE lancamentos_contabeis
  ADD COLUMN conta_debito_id  UUID,
  ADD COLUMN conta_credito_id UUID,
  ADD CONSTRAINT lancamentos_conta_debito_fk
    FOREIGN KEY (conta_debito_id, cliente_id) REFERENCES plano_contas (id, cliente_id),
  ADD CONSTRAINT lancamentos_conta_credito_fk
    FOREIGN KEY (conta_credito_id, cliente_id) REFERENCES plano_contas (id, cliente_id),
  ADD CONSTRAINT lancamentos_partida_dobrada CHECK (
    num_nulls(conta_debito_id, conta_credito_id) = 2
    OR (num_nulls(conta_debito_id, conta_credito_id) = 0 AND conta_debito_id <> conta_credito_id)
  );

CREATE TABLE balancetes (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id          UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  ano                 INTEGER NOT NULL,
  mes                 INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
  percentual_variacao NUMERIC(7,2) NOT NULL,
  linhas              JSONB,          -- NULL enquanto o fechamento está sendo gerado
  totais              JSONB,
  pdf_path            TEXT,
  gerado_em           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gerado_por          UUID REFERENCES usuarios(id),
  reaberto_em         TIMESTAMPTZ,
  reaberto_por        UUID REFERENCES usuarios(id),
  motivo_reabertura   TEXT
);

-- Um fechamento vigente por competência; os reabertos ficam como histórico.
CREATE UNIQUE INDEX balancetes_vigente ON balancetes (cliente_id, ano, mes) WHERE reaberto_em IS NULL;

-- Fechar a competência M trava todo lançamento datado até o fim de M: o saldo anterior
-- dos meses seguintes depende deles. Só o flag `conciliado` continua mudando.
CREATE OR REPLACE FUNCTION public.competencia_fechada(p_cliente UUID, p_data DATE)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM balancetes
    WHERE cliente_id = p_cliente AND reaberto_em IS NULL
      AND p_data < make_date(ano, mes, 1) + INTERVAL '1 month'
  )
$$;

CREATE OR REPLACE FUNCTION public.proteger_competencia_fechada()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'conciliado') = (to_jsonb(OLD) - 'conciliado') THEN
    RETURN NEW;
  END IF;
  -- Exclusão em cascata do cliente.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM clientes WHERE id = OLD.cliente_id) THEN
    RETURN OLD;
  END IF;
  IF (TG_OP <> 'INSERT' AND competencia_fechada(OLD.cliente_id, OLD.data_lancamento))
     OR (TG_OP <> 'DELETE' AND competencia_fechada(NEW.cliente_id, NEW.data_lancamento)) THEN
    RAISE EXCEPTION 'competencia_fechada';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lancamentos_competencia_fechada
  BEFORE INSERT OR UPDATE OR DELETE ON lancamentos_contabeis
  FOR EACH ROW EXECUTE FUNCTION public.proteger_competencia_fechada();

-- RLS no padrão da 103; funcionario (o contador) também escreve.
CREATE OR REPLACE FUNCTION public.rls_pode_escrever(tabela text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT public.rls_perfil() IN ('admin_cliente', 'admin_efficience')
    OR (public.rls_perfil() = 'funcionario' AND tabela IN (
      'lancamentos_contabeis', 'extratos_bancarios', 'transacoes_extrato',
      'conciliacoes', 'pares_conciliacao', 'processamentos_folha',
      'folha_calculos', 'folha_relatorios', 'processos', 'etapas',
      'plano_contas', 'balancetes'
    ))
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['plano_contas', 'balancetes'] LOOP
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

GRANT SELECT, INSERT, UPDATE, DELETE ON plano_contas, balancetes TO authenticated, service_role;

INSERT INTO storage.buckets (id, name, public)
VALUES ('balancetes', 'balancetes', false) ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Rollback (depois de reverter o backend):
-- DROP TRIGGER lancamentos_competencia_fechada ON lancamentos_contabeis;
-- DROP FUNCTION proteger_competencia_fechada(), competencia_fechada(uuid, date);
-- ALTER TABLE lancamentos_contabeis DROP COLUMN conta_debito_id, DROP COLUMN conta_credito_id;
-- DROP TABLE balancetes, plano_contas;
