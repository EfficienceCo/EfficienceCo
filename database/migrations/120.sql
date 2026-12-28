-- DOC-PEND (#803): cobrança dos documentos que faltam para fechar o mês.
-- Aqui `cliente_id` é o ESCRITÓRIO (tenant); a empresa atendida é `empresas_atendidas`.
-- Aplicar ANTES de publicar o backend. (117 e 118: PRs #810 e #811; 119: #812.)
BEGIN;

CREATE TABLE empresas_atendidas (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  nome       TEXT NOT NULL,
  documento  TEXT NOT NULL,   -- CNPJ ou CPF, só dígitos
  email      TEXT,
  telefone   TEXT,            -- só dígitos
  pasta      TEXT,            -- nome da pasta no agente; nulo = nome
  ativo      BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cliente_id, documento),
  UNIQUE (id, cliente_id)
);

CREATE TABLE documentos_esperados (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id    UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  empresa_id    UUID NOT NULL,
  tipo          TEXT NOT NULL CHECK (tipo IN ('cartao_cnpj', 'contrato_social', 'extrato_bancario',
                  'folha_pagamento', 'holerite', 'nota_fiscal', 'declaracao', 'recibo', 'outro')),
  descricao     TEXT NOT NULL,   -- o que o cliente lê
  identificador TEXT,            -- número da conta bancária, quando houver
  processo      TEXT NOT NULL CHECK (processo IN ('folha', 'conciliacao', 'escrituracao', 'apuracao', 'declaracao', 'outro')),
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, empresa_id, cliente_id),
  FOREIGN KEY (empresa_id, cliente_id) REFERENCES empresas_atendidas (id, cliente_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX documentos_esperados_sem_repetir
  ON documentos_esperados (empresa_id, tipo, lower(descricao), COALESCE(identificador, ''));

CREATE TABLE pendencias_documentos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id   UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  empresa_id   UUID NOT NULL,
  documento_id UUID NOT NULL,
  competencia  DATE NOT NULL CHECK (EXTRACT(DAY FROM competencia) = 1),
  status       TEXT NOT NULL DEFAULT 'aguardando'
                 CHECK (status IN ('aguardando', 'lembrete_enviado', 'recebido', 'aprovado')),
  recebido_em  TIMESTAMPTZ,
  arquivo_nome TEXT,
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (documento_id, competencia),
  FOREIGN KEY (documento_id, empresa_id, cliente_id)
    REFERENCES documentos_esperados (id, empresa_id, cliente_id) ON DELETE CASCADE
);

CREATE INDEX pendencias_documentos_competencia ON pendencias_documentos (cliente_id, competencia);

CREATE TABLE cobrancas_config (
  cliente_id      UUID PRIMARY KEY REFERENCES clientes(id) ON DELETE CASCADE,
  dia_solicitacao INTEGER NOT NULL DEFAULT 1,
  dia_lembrete    INTEGER NOT NULL DEFAULT 5,
  dia_alerta      INTEGER NOT NULL DEFAULT 10,
  email_resposta  TEXT,
  ativo           BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (dia_solicitacao >= 1 AND dia_solicitacao < dia_lembrete
         AND dia_lembrete < dia_alerta AND dia_alerta <= 28)
);

-- Registro de quem foi avisado, quando e por qual canal. Também é a fila de envio.
CREATE TABLE cobrancas_documentos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id     UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  empresa_id     UUID,
  competencia    DATE,
  etapa          TEXT NOT NULL CHECK (etapa IN ('solicitacao', 'lembrete', 'alerta', 'avulso', 'sem_email', 'confira')),
  canal          TEXT NOT NULL CHECK (canal IN ('email', 'whatsapp', 'interno')),
  status         TEXT NOT NULL CHECK (status IN
                   ('pendente', 'enviando', 'enviado', 'falha', 'nao_enviado', 'link_gerado', 'registrado')),
  repetir        BOOLEAN NOT NULL DEFAULT FALSE,  -- falha em que nada saiu: a próxima rodada tenta de novo
  destinatario   TEXT,
  itens          JSONB NOT NULL DEFAULT '[]',
  erro           TEXT,
  link           TEXT,
  chave          TEXT,          -- avulso: itens pedidos; confira: o arquivo
  solicitado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reservado_em   TIMESTAMPTZ,   -- preenchido enquanto o envio conta na cota do provedor
  enviado_em     TIMESTAMPTZ,
  FOREIGN KEY (empresa_id, cliente_id) REFERENCES empresas_atendidas (id, cliente_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX cobrancas_uma_por_etapa ON cobrancas_documentos (empresa_id, competencia, etapa)
  WHERE etapa IN ('solicitacao', 'lembrete', 'alerta', 'sem_email');
CREATE UNIQUE INDEX cobrancas_um_confira ON cobrancas_documentos (cliente_id, chave) WHERE etapa = 'confira';
CREATE INDEX cobrancas_cliente ON cobrancas_documentos (cliente_id, criado_em);
CREATE INDEX cobrancas_cota ON cobrancas_documentos (reservado_em) WHERE reservado_em IS NOT NULL;

-- Reserva o envio ('pendente' -> 'enviando') conferindo a cota do provedor, que é uma só para
-- todos os escritórios. Devolve: reservado | cota | ocupado.
CREATE OR REPLACE FUNCTION public.reservar_envio_cobranca(
  p_envio UUID, p_agora TIMESTAMPTZ, p_limite_dia INTEGER, p_limite_mes INTEGER)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_dia TIMESTAMPTZ := date_trunc('day', p_agora AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_mes TIMESTAMPTZ := date_trunc('month', p_agora AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_no_dia BIGINT;
  v_no_mes BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('cota_email'));
  PERFORM 1 FROM cobrancas_documentos
   WHERE id = p_envio AND (status = 'pendente' OR (status = 'falha' AND repetir)) FOR UPDATE;
  IF NOT FOUND THEN RETURN 'ocupado'; END IF;

  SELECT COUNT(*) FILTER (WHERE quando >= v_dia), COUNT(*) INTO v_no_dia, v_no_mes FROM (
    SELECT reservado_em AS quando FROM cobrancas_documentos WHERE reservado_em >= v_mes
    UNION ALL
    -- e-mails do reajuste de honorários (#802) saem pela mesma conta
    SELECT envio_iniciado_em FROM reajustes_honorarios
     WHERE envio_iniciado_em >= v_mes AND comunicacao_status IN ('enviando', 'enviada', 'falha')
  ) envios;

  IF (p_limite_dia > 0 AND v_no_dia >= p_limite_dia) OR (p_limite_mes > 0 AND v_no_mes >= p_limite_mes) THEN
    UPDATE cobrancas_documentos SET status = 'pendente', repetir = FALSE,
      erro = 'Limite de envios do provedor atingido; sai assim que a cota renovar'
     WHERE id = p_envio;
    RETURN 'cota';
  END IF;

  UPDATE cobrancas_documentos SET status = 'enviando', repetir = FALSE, erro = NULL, reservado_em = p_agora
   WHERE id = p_envio;
  RETURN 'reservado';
END $$;

-- Aviso interno ao contador e o registro dele na mesma transação, uma vez só (índices únicos).
CREATE OR REPLACE FUNCTION public.registrar_aviso_cobranca(p_registro JSONB, p_mensagem TEXT)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r cobrancas_documentos := jsonb_populate_record(NULL::cobrancas_documentos, p_registro);
BEGIN
  INSERT INTO cobrancas_documentos
    (cliente_id, empresa_id, competencia, etapa, canal, status, destinatario, itens, erro, link, chave)
  VALUES (r.cliente_id, r.empresa_id, r.competencia, r.etapa, r.canal, r.status, r.destinatario,
          COALESCE(r.itens, '[]'), r.erro, r.link, r.chave)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  INSERT INTO notificacoes (cliente_id, tipo, mensagem) VALUES (r.cliente_id, 'documento_pendente', p_mensagem);
  RETURN TRUE;
END $$;

-- Lembrete avulso. Clique repetido devolve o mesmo registro em vez de criar outro e-mail.
-- SECURITY INVOKER: o RLS do usuário vale aqui dentro.
CREATE OR REPLACE FUNCTION public.registrar_lembrete_avulso(p_empresa UUID, p_competencia DATE, p_chave TEXT)
RETURNS UUID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_empresa::text));
  SELECT id INTO v_id FROM cobrancas_documentos
   WHERE empresa_id = p_empresa AND competencia = p_competencia AND etapa = 'avulso' AND chave = p_chave
     AND (status IN ('pendente', 'enviando') OR (status = 'falha' AND repetir)
          OR (status = 'enviado' AND enviado_em > NOW() - INTERVAL '60 seconds'))
   LIMIT 1;
  IF FOUND THEN RETURN v_id; END IF;

  INSERT INTO cobrancas_documentos (cliente_id, empresa_id, competencia, etapa, canal, status, chave, solicitado_por)
  SELECT cliente_id, id, p_competencia, 'avulso', 'email', 'pendente', p_chave, auth.uid()
    FROM empresas_atendidas WHERE id = p_empresa
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.reservar_envio_cobranca(UUID, TIMESTAMPTZ, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_aviso_cobranca(JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_lembrete_avulso(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reservar_envio_cobranca(UUID, TIMESTAMPTZ, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_aviso_cobranca(JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_lembrete_avulso(UUID, DATE, TEXT) TO authenticated, service_role;

-- 'retorno_afastamento' é do #810 (117). Aplicar em ordem numérica, depois da 117: aplicada depois
-- desta, a 117 recria o CHECK sem 'documento_pendente' e os alertas passam a falhar.
ALTER TABLE notificacoes DROP CONSTRAINT IF EXISTS chk_tipo_notificacao;
ALTER TABLE notificacoes ADD CONSTRAINT chk_tipo_notificacao CHECK (tipo IN (
  'obrigacao_vencendo', 'processo_atrasado', 'arquivo_processado', 'arquivo_recebido',
  'arquivo_erro', 'certificado_vencendo', 'retorno_afastamento', 'documento_pendente'
));

-- RLS no padrão da 103/116. rls_pode_escrever não lista estas tabelas: só admins escrevem.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['empresas_atendidas', 'documentos_esperados', 'pendencias_documentos',
                           'cobrancas_config', 'cobrancas_documentos'] LOOP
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

GRANT SELECT, INSERT, UPDATE, DELETE ON empresas_atendidas, documentos_esperados, pendencias_documentos,
  cobrancas_config, cobrancas_documentos TO authenticated, service_role;

COMMIT;

-- Rollback (depois de reverter o backend; notificacoes do tipo novo precisam ser apagadas antes
-- de recriar o CHECK antigo):
-- DROP FUNCTION reservar_envio_cobranca(uuid, timestamptz, integer, integer),
--   registrar_aviso_cobranca(jsonb, text), registrar_lembrete_avulso(uuid, date, text);
-- DROP TABLE cobrancas_documentos, cobrancas_config, pendencias_documentos, documentos_esperados, empresas_atendidas;
