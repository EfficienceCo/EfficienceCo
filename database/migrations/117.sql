-- DP-ATEST (#799): atestado recebido, afastamento confirmado e pendências (S-2230, perícia).
-- Aplicar ANTES de publicar o backend.
BEGIN;

-- Alvo da FK composta: impede ligar afastamento a funcionário de outro cliente.
ALTER TABLE funcionarios ADD CONSTRAINT funcionarios_id_cliente_key UNIQUE (id, cliente_id);

-- Fato confirmado por uma pessoa. data_fim é o ÚLTIMO DIA afastado; o retorno é o dia seguinte.
-- Dias da empresa/INSS não são gravados: saem de afastamento.util.js a cada leitura.
CREATE TABLE afastamentos (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id              UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  funcionario_id          UUID NOT NULL,
  data_inicio             DATE NOT NULL,
  data_fim                DATE NOT NULL,
  anterior_id             UUID,          -- afastamento anterior pela MESMA doença
  retorno_confirmado_em   TIMESTAMPTZ,
  retorno_confirmado_por  UUID REFERENCES usuarios(id),
  retorno_alertado        DATE,          -- data_fim para a qual o alerta de retorno já saiu
  criado_em               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data_fim >= data_inicio),
  CHECK (anterior_id <> id),
  UNIQUE (id, cliente_id),
  FOREIGN KEY (funcionario_id, cliente_id) REFERENCES funcionarios (id, cliente_id),
  FOREIGN KEY (anterior_id, cliente_id) REFERENCES afastamentos (id, cliente_id)
);
CREATE INDEX afastamentos_funcionario ON afastamentos (funcionario_id, data_inicio);
CREATE INDEX afastamentos_retorno ON afastamentos (data_fim) WHERE retorno_confirmado_em IS NULL;

-- Documento recebido. CID e texto do atestado nunca são gravados (dado de saúde, LGPD).
CREATE TABLE atestados (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id               UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  status                   TEXT NOT NULL DEFAULT 'a_conferir'
                           CHECK (status IN ('a_conferir', 'confirmado', 'descartado')),
  arquivo_path             TEXT NOT NULL,
  arquivo_nome             TEXT NOT NULL,
  arquivo_hash             TEXT NOT NULL,
  empresa_pasta            TEXT,         -- empresa atendida; cliente_id é o escritório
  -- O que o agente leu: sugestão, sem efeito nenhum.
  nome_lido                TEXT,
  data_inicio_lida         DATE,
  dias_lidos               INTEGER CHECK (dias_lidos BETWEEN 1 AND 365),
  incertezas               TEXT[] NOT NULL DEFAULT '{}',
  funcionario_sugerido_id  UUID,
  -- O que a pessoa confirmou.
  data_inicio              DATE,
  dias                     INTEGER CHECK (dias BETWEEN 1 AND 365),
  afastamento_id           UUID,
  conferido_por            UUID REFERENCES usuarios(id),
  conferido_em             TIMESTAMPTZ,
  motivo_descarte          TEXT,
  criado_em                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cliente_id, arquivo_hash),
  FOREIGN KEY (funcionario_sugerido_id, cliente_id) REFERENCES funcionarios (id, cliente_id),
  FOREIGN KEY (afastamento_id, cliente_id) REFERENCES afastamentos (id, cliente_id),
  CHECK ((status = 'confirmado') = (afastamento_id IS NOT NULL))
);
CREATE INDEX atestados_cliente_status ON atestados (cliente_id, status, criado_em DESC);

CREATE TABLE afastamento_pendencias (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id         UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  afastamento_id     UUID NOT NULL,
  tipo               TEXT NOT NULL
                     CHECK (tipo IN ('s2230_inicio', 's2230_termino', 's2230_completo', 'pericia')),
  prazo              DATE NOT NULL,
  status             TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'concluida', 'dispensada')),
  evento_esocial_id  UUID REFERENCES eventos_esocial(id) ON DELETE SET NULL,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (afastamento_id, tipo),
  FOREIGN KEY (afastamento_id, cliente_id) REFERENCES afastamentos (id, cliente_id) ON DELETE CASCADE
);

-- Grava a conferência inteira em uma transação: atestado, afastamento e pendências de TODOS os
-- afastamentos do funcionário (a soma de 60 dias também obriga os anteriores).
-- p_conhecidos/p_ultima são o que o backend leu antes de calcular; se mudou, recusa.
CREATE OR REPLACE FUNCTION public.salvar_afastamento(
  p_cliente      UUID,
  p_funcionario  UUID,
  p_conhecidos   INTEGER,
  p_ultima       TIMESTAMPTZ,
  p_usuario      UUID,
  p_afastamento  JSONB,             -- {id, data_inicio, data_fim, anterior_id, retorno_confirmado}
  p_atestado     JSONB,             -- {id, data_inicio, dias} ou NULL
  p_pendencias   JSONB              -- [{afastamento_id, tipo, prazo}]
) RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_total  INTEGER;
  v_ultima TIMESTAMPTZ;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_funcionario::text, 799));

  SELECT count(*), max(atualizado_em) INTO v_total, v_ultima
    FROM afastamentos WHERE funcionario_id = p_funcionario AND cliente_id = p_cliente;
  IF v_total <> p_conhecidos OR v_ultima IS DISTINCT FROM p_ultima THEN
    RAISE EXCEPTION 'afastamento_desatualizado';
  END IF;

  INSERT INTO afastamentos AS a (
    id, cliente_id, funcionario_id, data_inicio, data_fim, anterior_id,
    retorno_confirmado_em, retorno_confirmado_por
  ) VALUES (
    (p_afastamento->>'id')::uuid, p_cliente, p_funcionario,
    (p_afastamento->>'data_inicio')::date, (p_afastamento->>'data_fim')::date,
    (p_afastamento->>'anterior_id')::uuid,
    CASE WHEN (p_afastamento->>'retorno_confirmado')::boolean THEN NOW() END,
    CASE WHEN (p_afastamento->>'retorno_confirmado')::boolean THEN p_usuario END
  )
  ON CONFLICT (id) DO UPDATE SET
    data_fim = EXCLUDED.data_fim,
    retorno_confirmado_em = EXCLUDED.retorno_confirmado_em,
    retorno_confirmado_por = EXCLUDED.retorno_confirmado_por,
    atualizado_em = clock_timestamp();

  IF p_atestado IS NOT NULL THEN
    UPDATE atestados SET
      status = 'confirmado',
      data_inicio = (p_atestado->>'data_inicio')::date,
      dias = (p_atestado->>'dias')::integer,
      afastamento_id = (p_afastamento->>'id')::uuid,
      conferido_por = p_usuario,
      conferido_em = NOW()
    WHERE id = (p_atestado->>'id')::uuid AND cliente_id = p_cliente AND status = 'a_conferir';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'atestado_ja_conferido';
    END IF;
  END IF;

  PERFORM sincronizar_pendencias_afastamento(p_cliente, p_funcionario, p_pendencias);
END $$;

-- Cria/reabre/atualiza o que é devido e dispensa o que deixou de ser. Pendência concluída ou com
-- evento gerado (e não rejeitado) não muda.
CREATE OR REPLACE FUNCTION public.sincronizar_pendencias_afastamento(
  p_cliente UUID, p_funcionario UUID, p_pendencias JSONB
) RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO afastamento_pendencias AS p (cliente_id, afastamento_id, tipo, prazo)
  SELECT p_cliente, d.afastamento_id, d.tipo, d.prazo
    FROM jsonb_to_recordset(p_pendencias) AS d(afastamento_id UUID, tipo TEXT, prazo DATE)
  ON CONFLICT (afastamento_id, tipo) DO UPDATE SET status = 'aberta', prazo = EXCLUDED.prazo
    WHERE p.status <> 'concluida' AND NOT EXISTS (
      SELECT 1 FROM eventos_esocial e WHERE e.id = p.evento_esocial_id AND e.status <> 'rejeitado');

  UPDATE afastamento_pendencias p SET status = 'dispensada'
    FROM afastamentos a
   WHERE a.id = p.afastamento_id AND a.funcionario_id = p_funcionario AND a.cliente_id = p_cliente
     AND p.status = 'aberta'
     AND NOT EXISTS (
       SELECT 1 FROM eventos_esocial e WHERE e.id = p.evento_esocial_id AND e.status <> 'rejeitado')
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_to_recordset(p_pendencias) AS d(afastamento_id UUID, tipo TEXT)
        WHERE d.afastamento_id = p.afastamento_id AND d.tipo = p.tipo
     );
END $$;

-- Desfaz uma conferência errada: o atestado volta para "a conferir". Rascunho do S-2230 é apagado;
-- evento já aprovado exigiria retificação, então recusa.
CREATE OR REPLACE FUNCTION public.cancelar_afastamento(
  p_cliente UUID, p_funcionario UUID, p_afastamento UUID,
  p_conhecidos INTEGER, p_ultima TIMESTAMPTZ, p_pendencias JSONB
) RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_total  INTEGER;
  v_ultima TIMESTAMPTZ;
  v_eventos UUID[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_funcionario::text, 799));

  SELECT count(*), max(atualizado_em) INTO v_total, v_ultima
    FROM afastamentos WHERE funcionario_id = p_funcionario AND cliente_id = p_cliente;
  IF v_total <> p_conhecidos OR v_ultima IS DISTINCT FROM p_ultima THEN
    RAISE EXCEPTION 'afastamento_desatualizado';
  END IF;

  SELECT array_agg(evento_esocial_id) INTO v_eventos
    FROM afastamento_pendencias
   WHERE afastamento_id = p_afastamento AND cliente_id = p_cliente AND evento_esocial_id IS NOT NULL;
  DELETE FROM eventos_esocial WHERE id = ANY (v_eventos) AND cliente_id = p_cliente AND status = 'rascunho';
  IF EXISTS (SELECT 1 FROM eventos_esocial WHERE id = ANY (v_eventos) AND status <> 'rejeitado') THEN
    RAISE EXCEPTION 'afastamento_com_evento';
  END IF;

  UPDATE atestados SET
    status = 'a_conferir', data_inicio = NULL, dias = NULL, afastamento_id = NULL,
    conferido_por = NULL, conferido_em = NULL
  WHERE afastamento_id = p_afastamento AND cliente_id = p_cliente;

  DELETE FROM afastamentos WHERE id = p_afastamento AND cliente_id = p_cliente;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'afastamento_desatualizado';
  END IF;

  PERFORM sincronizar_pendencias_afastamento(p_cliente, p_funcionario, p_pendencias);
END $$;

-- RLS no padrão da 103/116; funcionario do escritório confere o atestado.
CREATE OR REPLACE FUNCTION public.rls_pode_escrever(tabela text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT public.rls_perfil() IN ('admin_cliente', 'admin_efficience')
    OR (public.rls_perfil() = 'funcionario' AND tabela IN (
      'lancamentos_contabeis', 'extratos_bancarios', 'transacoes_extrato',
      'conciliacoes', 'pares_conciliacao', 'processamentos_folha',
      'folha_calculos', 'folha_relatorios', 'processos', 'etapas',
      'plano_contas', 'balancetes',
      'atestados', 'afastamentos', 'afastamento_pendencias'
    ))
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['atestados', 'afastamentos', 'afastamento_pendencias'] LOOP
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

GRANT SELECT, INSERT, UPDATE, DELETE ON atestados, afastamentos, afastamento_pendencias
  TO authenticated, service_role;

-- Sem o tipo novo a notificação de retorno seria recusada pelo banco.
ALTER TABLE notificacoes DROP CONSTRAINT IF EXISTS chk_tipo_notificacao;
ALTER TABLE notificacoes ADD CONSTRAINT chk_tipo_notificacao CHECK (
  tipo IN (
    'obrigacao_vencendo', 'processo_atrasado', 'arquivo_processado', 'arquivo_recebido',
    'arquivo_erro', 'certificado_vencendo', 'retorno_afastamento'
  )
);

INSERT INTO storage.buckets (id, name, public)
VALUES ('atestados', 'atestados', false) ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Rollback (depois de reverter o backend):
-- DROP FUNCTION salvar_afastamento(uuid, uuid, integer, timestamptz, uuid, jsonb, jsonb, jsonb);
-- DROP FUNCTION cancelar_afastamento(uuid, uuid, uuid, integer, timestamptz, jsonb);
-- DROP FUNCTION sincronizar_pendencias_afastamento(uuid, uuid, jsonb);
-- DROP TABLE afastamento_pendencias, atestados, afastamentos;
-- ALTER TABLE funcionarios DROP CONSTRAINT funcionarios_id_cliente_key;
-- Esvaziar e apagar o bucket 'atestados'; rls_pode_escrever pode ficar (cita tabelas que não existem mais).
-- DELETE FROM notificacoes WHERE tipo = 'retorno_afastamento'; e recriar chk_tipo_notificacao da 87.
