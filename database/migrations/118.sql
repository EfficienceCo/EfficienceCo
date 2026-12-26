-- GUIA-DAS (#801): guia de conferência do DAS e do DARF de IRRF, reabertura da apuração e pagamento.
-- Contrato: vault decisoes/2026-12-26-guia-das-darf-emissao-reabertura.md
-- Aplicar ANTES de publicar o backend. O número 117 é da #799 (PR #810).
BEGIN;

ALTER TABLE processamentos_folha ADD COLUMN data_pagamento DATE;

-- Alvo da FK composta: impede guia apontar para apuração de outro cliente.
ALTER TABLE apuracoes ADD CONSTRAINT apuracoes_id_cliente_key UNIQUE (id, cliente_id);

CREATE TABLE guias (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id              UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo                    TEXT NOT NULL CHECK (tipo IN ('das', 'darf_irrf')),
  cnpj                    TEXT NOT NULL CHECK (cnpj ~ '^[0-9]{14}$'),
  nome_contribuinte       TEXT NOT NULL,
  periodo_ano             INTEGER NOT NULL CHECK (periodo_ano >= 2020),
  periodo_mes             INTEGER NOT NULL CHECK (periodo_mes BETWEEN 1 AND 12),
  codigo_receita          TEXT,
  valor                   NUMERIC(15,2) NOT NULL CHECK (valor > 0),
  valor_diferido          NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (valor_diferido >= 0),
  valor_total             NUMERIC(15,2) GENERATED ALWAYS AS (valor + valor_diferido) STORED,
  vencimento              DATE NOT NULL,
  status                  TEXT NOT NULL CHECK (status IN ('pendente', 'paga', 'diferida', 'substituida')),
  apuracao_id             UUID,
  obrigacao_id            UUID REFERENCES obrigacoes(id) ON DELETE SET NULL,
  absorvida_por           UUID REFERENCES guias(id) ON DELETE SET NULL,
  memoria                 JSONB,
  aviso                   TEXT,
  documento_oficial_path  TEXT,
  documento_oficial_valor NUMERIC(15,2),
  documento_oficial_numero TEXT,
  comprovante_path        TEXT,
  pago_em                 DATE,
  paga_por                UUID,
  substituida_em          TIMESTAMPTZ,
  motivo_substituicao     TEXT,
  criado_em               TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  criado_por              UUID,
  CHECK (tipo <> 'das' OR apuracao_id IS NOT NULL),
  CHECK (status <> 'paga' OR pago_em IS NOT NULL),
  -- RESTRICT: apuração com histórico de guia nunca é apagada.
  FOREIGN KEY (apuracao_id, cliente_id) REFERENCES apuracoes (id, cliente_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX guias_vigente_competencia ON guias (cliente_id, tipo, cnpj, periodo_ano, periodo_mes)
  WHERE status <> 'substituida';
CREATE UNIQUE INDEX guias_vigente_apuracao ON guias (apuracao_id) WHERE status <> 'substituida';
CREATE INDEX guias_cliente_vencimento ON guias (cliente_id, vencimento);
CREATE INDEX guias_cliente_status ON guias (cliente_id, status, vencimento);
CREATE INDEX guias_apuracao ON guias (apuracao_id);
CREATE INDEX guias_obrigacao ON guias (obrigacao_id);
CREATE INDEX guias_absorvida_por ON guias (absorvida_por) WHERE absorvida_por IS NOT NULL;

-- RLS no padrão da 103/116. rls_pode_escrever não muda: funcionario não escreve em guias.
ALTER TABLE guias ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_leitura ON guias FOR SELECT TO authenticated
  USING (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id());
CREATE POLICY rls_escrita ON guias FOR ALL TO authenticated
  USING (public.rls_pode_escrever('guias')
         AND (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id()))
  WITH CHECK (public.rls_pode_escrever('guias')
         AND (public.rls_eh_staff() OR cliente_id = public.rls_cliente_id()));
GRANT SELECT, INSERT, UPDATE, DELETE ON guias TO authenticated, service_role;

INSERT INTO storage.buckets (id, name, public)
VALUES ('guias', 'guias', false) ON CONFLICT (id) DO NOTHING;

-- A diferida d ainda espera uma competência reaberta (ou reaprovada sem guia) anterior a p_ano/p_mes:
-- é nela que o valor entra primeiro, então não vai para as seguintes.
CREATE FUNCTION public.guia_reservada(d guias, p_ano INTEGER, p_mes INTEGER) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM guias s JOIN apuracoes a ON a.id = s.apuracao_id
     WHERE s.cliente_id = d.cliente_id AND s.tipo = d.tipo AND s.cnpj = d.cnpj
       AND (s.periodo_ano, s.periodo_mes) > (d.periodo_ano, d.periodo_mes)
       AND (s.periodo_ano, s.periodo_mes) < (p_ano, p_mes)
       AND (a.status = 'rascunho' OR COALESCE(a.valor_editado, a.valor_calculado) > 0)
       AND NOT EXISTS (SELECT 1 FROM guias v WHERE v.apuracao_id = a.id AND v.status <> 'substituida')
       AND NOT EXISTS (
         SELECT 1 FROM guias m
          WHERE m.cliente_id = d.cliente_id AND m.tipo = d.tipo AND m.cnpj = d.cnpj
            AND m.status IN ('pendente', 'paga')
            AND (m.periodo_ano, m.periodo_mes) > (d.periodo_ano, d.periodo_mes)
            AND (m.periodo_ano, m.periodo_mes) < (s.periodo_ano, s.periodo_mes)))
$$;

-- Diferidas sem absorvente, cada uma com a primeira guia posterior que pode recebê-la: pendente,
-- paga, ou outra diferida em que o saldo acumulado já chega a R$ 10,00.
CREATE FUNCTION public.guias_livres(p_cliente UUID, p_tipo TEXT, p_cnpj TEXT)
RETURNS TABLE (diferida_id UUID, destino_id UUID, destino_status TEXT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT d.id, m.id, m.status
    FROM guias d
   CROSS JOIN LATERAL (
     SELECT g.id, g.status, g.periodo_ano, g.periodo_mes FROM guias g
      WHERE g.cliente_id = d.cliente_id AND g.tipo = d.tipo AND g.cnpj = d.cnpj
        AND (g.periodo_ano, g.periodo_mes) > (d.periodo_ano, d.periodo_mes)
        AND (g.status IN ('pendente', 'paga') OR (g.status = 'diferida' AND g.absorvida_por IS NULL AND 10 <= (
          SELECT sum(x.valor) FROM guias x
           WHERE x.cliente_id = g.cliente_id AND x.tipo = g.tipo AND x.cnpj = g.cnpj
             AND x.status = 'diferida' AND x.absorvida_por IS NULL
             AND (x.periodo_ano, x.periodo_mes) <= (g.periodo_ano, g.periodo_mes)
             AND NOT public.guia_reservada(x, g.periodo_ano, g.periodo_mes)
             AND NOT EXISTS (
               SELECT 1 FROM guias y
                WHERE y.cliente_id = g.cliente_id AND y.tipo = g.tipo AND y.cnpj = g.cnpj
                  AND y.status IN ('pendente', 'paga')
                  AND (y.periodo_ano, y.periodo_mes) > (x.periodo_ano, x.periodo_mes)
                  AND (y.periodo_ano, y.periodo_mes) < (g.periodo_ano, g.periodo_mes)))))
      ORDER BY g.periodo_ano, g.periodo_mes LIMIT 1) m
   WHERE d.cliente_id = p_cliente AND d.tipo = p_tipo AND d.cnpj = p_cnpj
     AND d.status = 'diferida' AND d.absorvida_por IS NULL
     AND NOT public.guia_reservada(d, m.periodo_ano, m.periodo_mes)
$$;

-- Uso interno de emitir_guia e reabrir_apuracao. `p` é o rascunho da guia; p.valor é o apurado
-- da competência, sem diferido. Devolve a guia vigente, ou NULL se o valor for zero.
-- Ordem das travas em todas as funções: linha da apuração, depois a advisory.
CREATE FUNCTION public.guia_gravar(p guias, p_nome_obrigacao TEXT) RETURNS guias
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_antigas     UUID[];
  v_atual       guias;
  v_absorvedora guias;
  v_nova        guias;
  v_igual       BOOLEAN;
  v_somar       UUID[];
  v_soma        NUMERIC;
  v_perdidas    TEXT;
  v_aviso       TEXT;
  v_obrigacao   UUID;
  v_alvo        guias;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':', p.cliente_id, p.tipo, p.cnpj), 801));

  PERFORM 1 FROM guias g
   WHERE g.cliente_id = p.cliente_id AND g.status <> 'substituida'
     AND (g.apuracao_id = p.apuracao_id
          OR (g.tipo = p.tipo AND g.cnpj = p.cnpj AND g.periodo_ano = p.periodo_ano AND g.periodo_mes = p.periodo_mes))
     FOR UPDATE;
  SELECT COALESCE(array_agg(g.id), '{}') INTO v_antigas FROM guias g
   WHERE g.cliente_id = p.cliente_id AND g.status <> 'substituida'
     AND (g.apuracao_id = p.apuracao_id
          OR (g.tipo = p.tipo AND g.cnpj = p.cnpj AND g.periodo_ano = p.periodo_ano AND g.periodo_mes = p.periodo_mes));
  SELECT * INTO v_atual FROM guias WHERE id = ANY (v_antigas) ORDER BY (status = 'paga') DESC, criado_em DESC LIMIT 1;

  v_igual := cardinality(v_antigas) = 1
    AND v_atual.valor = p.valor AND v_atual.cnpj = p.cnpj AND v_atual.vencimento = p.vencimento
    AND v_atual.periodo_ano = p.periodo_ano AND v_atual.periodo_mes = p.periodo_mes;

  IF v_atual.status = 'paga' THEN
    IF v_igual THEN RETURN v_atual; END IF;
    RAISE EXCEPTION 'guia_paga';
  END IF;

  -- Diferida já somada em guia posterior: se mudar, a absorvente é recalculada no fim.
  IF v_atual.absorvida_por IS NOT NULL THEN
    IF v_igual THEN RETURN v_atual; END IF;
    SELECT * INTO v_absorvedora FROM guias WHERE id = v_atual.absorvida_por FOR UPDATE;
    IF v_absorvedora.status = 'paga' THEN RAISE EXCEPTION 'guia_paga'; END IF;
  END IF;

  -- Res. CGSN 140/2018, art. 44, e Lei 9.430/1996, art. 68: abaixo de R$ 10,00 soma à competência
  -- seguinte. Se já houve guia no meio sem o valor, ele precisa ser atualizado e não é somado.
  WITH anteriores AS (
    SELECT g.id, g.valor, g.periodo_ano, g.periodo_mes, g.absorvida_por,
           -- O que a guia substituída já somava continua somado.
           COALESCE(g.absorvida_por = ANY (v_antigas), false) AS mantida,
           public.guia_reservada(g, p.periodo_ano, p.periodo_mes) AS reservada,
           EXISTS (
             SELECT 1 FROM guias m
              WHERE m.cliente_id = g.cliente_id AND m.tipo = g.tipo AND m.cnpj = g.cnpj
                AND m.status IN ('pendente', 'paga')
                AND (m.periodo_ano, m.periodo_mes) > (g.periodo_ano, g.periodo_mes)
                AND (m.periodo_ano, m.periodo_mes) < (p.periodo_ano, p.periodo_mes)) AS perdida
      FROM guias g
     WHERE g.cliente_id = p.cliente_id AND g.tipo = p.tipo AND g.cnpj = p.cnpj AND g.status = 'diferida'
       AND (g.periodo_ano, g.periodo_mes) < (p.periodo_ano, p.periodo_mes)
       AND (g.absorvida_por IS NULL OR g.absorvida_por = ANY (v_antigas) OR g.absorvida_por = v_atual.absorvida_por)
  )
  SELECT COALESCE(array_agg(id) FILTER (WHERE mantida OR NOT (perdida OR reservada)), '{}'),
         COALESCE(sum(valor) FILTER (WHERE mantida OR NOT (perdida OR reservada)), 0),
         string_agg(format('%s/%s (R$ %s)', lpad(periodo_mes::text, 2, '0'), periodo_ano, replace(valor::text, '.', ',')),
                    ', ' ORDER BY periodo_ano, periodo_mes)
           FILTER (WHERE perdida AND NOT reservada AND absorvida_por IS NULL)
    INTO v_somar, v_soma, v_perdidas
    FROM anteriores;

  v_nova := p;
  v_nova.status := CASE WHEN p.valor + v_soma < 10 THEN 'diferida' ELSE 'pendente' END;
  v_nova.valor_diferido := CASE WHEN v_nova.status = 'pendente' THEN v_soma ELSE 0 END;
  IF v_nova.status = 'diferida' OR p.valor = 0 THEN v_somar := '{}'; END IF;

  IF v_perdidas IS NOT NULL THEN
    v_aviso := 'Valor diferido não somado, precisa ser atualizado: ' || v_perdidas || '.';
  END IF;
  IF EXISTS (SELECT 1 FROM guias g
              WHERE g.cliente_id = p.cliente_id AND g.tipo = p.tipo AND g.documento_oficial_path IS NOT NULL
                AND g.periodo_ano = p.periodo_ano AND g.periodo_mes = p.periodo_mes AND g.cnpj = p.cnpj) THEN
    v_aviso := concat_ws(' ', v_aviso, 'O documento oficial anexado à guia anterior desta competência não vale para esta.');
  END IF;
  IF v_igual AND v_atual.status = v_nova.status AND v_atual.valor_diferido = v_nova.valor_diferido THEN
    UPDATE guias SET absorvida_por = v_atual.id WHERE id = ANY (v_somar) AND absorvida_por IS DISTINCT FROM v_atual.id;
    RETURN v_atual;
  END IF;

  UPDATE guias SET status = 'substituida', substituida_em = clock_timestamp(),
         motivo_substituicao = 'Reemitida com dados atualizados'
   WHERE id = ANY (v_antigas);
  UPDATE guias SET absorvida_por = NULL WHERE absorvida_por = ANY (v_antigas);

  -- A obrigação acompanha a competência, inclusive depois de uma reabertura.
  IF p.valor > 0 AND v_nova.status = 'pendente' THEN
    SELECT o.id INTO v_obrigacao FROM guias g JOIN obrigacoes o ON o.id = g.obrigacao_id
     WHERE g.cliente_id = p.cliente_id
       AND (g.apuracao_id = p.apuracao_id
            OR (g.tipo = p.tipo AND g.cnpj = p.cnpj AND g.periodo_ano = p.periodo_ano AND g.periodo_mes = p.periodo_mes))
     ORDER BY g.criado_em DESC LIMIT 1;
  END IF;
  DELETE FROM obrigacoes o
   WHERE o.cliente_id = p.cliente_id AND o.status <> 'concluida' AND o.id IS DISTINCT FROM v_obrigacao
     AND o.id IN (SELECT g.obrigacao_id FROM guias g
                   WHERE g.cliente_id = p.cliente_id
                     AND (g.apuracao_id = p.apuracao_id
                          OR (g.tipo = p.tipo AND g.cnpj = p.cnpj
                              AND g.periodo_ano = p.periodo_ano AND g.periodo_mes = p.periodo_mes)));

  IF p.valor = 0 THEN
    v_nova := NULL;
  ELSE
    IF v_nova.status = 'pendente' AND v_obrigacao IS NULL THEN
      INSERT INTO obrigacoes (cliente_id, nome, tipo, data_vencimento, recorrente, status)
      VALUES (p.cliente_id,
              COALESCE(p_nome_obrigacao, format('%s %s/%s%s', CASE p.tipo WHEN 'das' THEN 'DAS' ELSE 'DARF IRRF' END,
                                                lpad(p.periodo_mes::text, 2, '0'), p.periodo_ano,
                                                CASE p.tipo WHEN 'darf_irrf' THEN ' - ' || p.nome_contribuinte ELSE '' END)),
              'eventual', p.vencimento, false, 'pendente')
      RETURNING id INTO v_obrigacao;
    ELSIF v_nova.status = 'pendente' THEN
      UPDATE obrigacoes SET
        nome = COALESCE(p_nome_obrigacao, nome),
        ultimo_marco_alertado = CASE WHEN data_vencimento = p.vencimento THEN ultimo_marco_alertado END,
        data_vencimento = p.vencimento,
        status = 'pendente'
      WHERE id = v_obrigacao;
    END IF;

    INSERT INTO guias (cliente_id, tipo, cnpj, nome_contribuinte, periodo_ano, periodo_mes, codigo_receita,
                       valor, valor_diferido, vencimento, status, apuracao_id, obrigacao_id, memoria, aviso, criado_por)
    VALUES (p.cliente_id, p.tipo, p.cnpj, p.nome_contribuinte, p.periodo_ano, p.periodo_mes, p.codigo_receita,
            p.valor, v_nova.valor_diferido, p.vencimento, v_nova.status, p.apuracao_id, v_obrigacao, p.memoria,
            v_aviso, p.criado_por)
    RETURNING * INTO v_nova;
    UPDATE guias SET absorvida_por = v_nova.id WHERE id = ANY (v_somar);
  END IF;

  -- Recalcula a absorvente; sem ela, a primeira guia não paga que ainda pode receber diferida livre.
  -- A recursão termina: o alvo pendente mantém o que já somava e soma ao menos mais uma livre.
  v_alvo := v_absorvedora;
  IF v_alvo.id IS NULL THEN
    SELECT g.* INTO v_alvo FROM guias_livres(p.cliente_id, p.tipo, p.cnpj) l JOIN guias g ON g.id = l.destino_id
     WHERE l.destino_status <> 'paga' ORDER BY g.periodo_ano, g.periodo_mes LIMIT 1;
  END IF;
  IF v_alvo.id IS NOT NULL THEN
    PERFORM guia_gravar(v_alvo, NULL);
  END IF;

  -- Guia paga não muda: a diferida que dependia dela fica com o aviso.
  UPDATE guias g SET aviso = concat_ws(' ', g.aviso, 'Já existe guia de competência posterior sem este valor.')
    FROM guias_livres(p.cliente_id, p.tipo, p.cnpj) l
   WHERE g.id = l.diferida_id AND l.destino_status = 'paga'
     AND strpos(COALESCE(g.aviso, ''), 'competência posterior') = 0;

  IF v_nova.id IS NOT NULL THEN
    SELECT * INTO v_nova FROM guias WHERE id = v_nova.id;
  END IF;
  RETURN v_nova;
END $$;

-- p_guia: {tipo, cnpj, nome_contribuinte, periodo_ano, periodo_mes, codigo_receita, vencimento,
--          memoria, apuracao_id (das), valor (só darf_irrf), nome_obrigacao}
CREATE FUNCTION public.emitir_guia(p_cliente UUID, p_guia JSONB, p_usuario UUID) RETURNS guias
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_guia     guias;
  v_apuracao apuracoes;
BEGIN
  IF current_user = 'authenticated' AND NOT public.rls_pode_escrever('guias') THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501';
  END IF;

  v_guia.cliente_id        := p_cliente;
  v_guia.tipo              := p_guia->>'tipo';
  v_guia.cnpj              := p_guia->>'cnpj';
  v_guia.nome_contribuinte := p_guia->>'nome_contribuinte';
  v_guia.codigo_receita    := p_guia->>'codigo_receita';
  v_guia.vencimento        := (p_guia->>'vencimento')::date;
  v_guia.memoria           := p_guia->'memoria';
  v_guia.criado_por        := p_usuario;

  IF v_guia.tipo = 'das' THEN
    -- NO KEY UPDATE: trava edições sem travar a checagem de FK das guias (evita deadlock).
    SELECT * INTO v_apuracao FROM apuracoes
     WHERE id = (p_guia->>'apuracao_id')::uuid AND cliente_id = p_cliente
       FOR NO KEY UPDATE;
    IF v_apuracao.status IS DISTINCT FROM 'aprovado' THEN
      RAISE EXCEPTION 'apuracao_nao_aprovada';
    END IF;
    v_guia.apuracao_id := v_apuracao.id;
    v_guia.periodo_ano := v_apuracao.periodo_ano;
    v_guia.periodo_mes := v_apuracao.periodo_mes;
    v_guia.valor       := COALESCE(v_apuracao.valor_editado, v_apuracao.valor_calculado);
  ELSE
    v_guia.periodo_ano := (p_guia->>'periodo_ano')::integer;
    v_guia.periodo_mes := (p_guia->>'periodo_mes')::integer;
    v_guia.valor       := round((p_guia->>'valor')::numeric, 2);
  END IF;
  IF v_guia.valor IS NULL OR v_guia.valor < 0 THEN
    RAISE EXCEPTION 'valor_invalido';
  END IF;

  RETURN public.guia_gravar(v_guia, p_guia->>'nome_obrigacao');
END $$;

-- Guia paga bloqueia: a diferença é calculada pela Receita tributo a tributo (Manual do PGDAS-D, 6.10.3).
CREATE FUNCTION public.reabrir_apuracao(p_apuracao UUID, p_motivo TEXT, p_usuario TEXT) RETURNS apuracoes
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_apuracao    apuracoes;
  v_guia        guias;
  v_absorvedora guias;
BEGIN
  IF current_user = 'authenticated' AND NOT public.rls_pode_escrever('apuracoes') THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_apuracao FROM apuracoes WHERE id = p_apuracao FOR NO KEY UPDATE;
  IF v_apuracao.status IS DISTINCT FROM 'aprovado' THEN
    RAISE EXCEPTION 'apuracao_nao_aprovada';
  END IF;

  SELECT * INTO v_guia FROM guias WHERE apuracao_id = p_apuracao AND status <> 'substituida';
  IF v_guia.id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':', v_guia.cliente_id, v_guia.tipo, v_guia.cnpj), 801));
    SELECT * INTO v_guia FROM guias WHERE apuracao_id = p_apuracao AND status <> 'substituida' FOR UPDATE;
    IF v_guia.absorvida_por IS NOT NULL THEN
      SELECT * INTO v_absorvedora FROM guias WHERE id = v_guia.absorvida_por FOR UPDATE;
    END IF;
    IF v_guia.status = 'paga' OR v_absorvedora.status = 'paga' THEN
      RAISE EXCEPTION 'guia_paga';
    END IF;
    -- A obrigação fica em aberto, para o prazo não sumir do calendário.
    UPDATE guias SET status = 'substituida', substituida_em = clock_timestamp(),
           motivo_substituicao = p_motivo, absorvida_por = NULL
     WHERE id = v_guia.id;
    UPDATE guias SET absorvida_por = NULL WHERE absorvida_por = v_guia.id;
    -- A competência reaberta segue sendo a primeira possível do que somava (guia_reservada).
    IF v_absorvedora.id IS NULL THEN
      SELECT g.* INTO v_absorvedora FROM guias_livres(v_guia.cliente_id, v_guia.tipo, v_guia.cnpj) l
        JOIN guias g ON g.id = l.destino_id
       WHERE l.destino_status <> 'paga' ORDER BY g.periodo_ano, g.periodo_mes LIMIT 1;
    END IF;
    IF v_absorvedora.id IS NOT NULL THEN
      PERFORM public.guia_gravar(v_absorvedora, NULL);
    END IF;
  END IF;

  UPDATE apuracoes SET
    status = 'rascunho',
    aprovado_por = NULL,
    aprovado_em = NULL,
    historico_edicoes = COALESCE(historico_edicoes, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'tipo', 'reabertura',
      'valor_anterior', COALESCE(valor_editado, valor_calculado),
      'valor_novo', COALESCE(valor_editado, valor_calculado),
      'motivo', p_motivo,
      'editado_por', p_usuario,
      'editado_em', now()))
  WHERE id = p_apuracao
  RETURNING * INTO v_apuracao;
  RETURN v_apuracao;
END $$;

CREATE FUNCTION public.pagar_guia(p_guia UUID, p_comprovante TEXT, p_pago_em DATE, p_usuario UUID) RETURNS guias
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_guia guias;
BEGIN
  IF current_user = 'authenticated' AND NOT public.rls_pode_escrever('guias') THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_guia FROM guias WHERE id = p_guia FOR UPDATE;
  IF v_guia.status IS DISTINCT FROM 'pendente' THEN
    RAISE EXCEPTION 'guia_nao_pendente';
  END IF;

  UPDATE guias SET status = 'paga', comprovante_path = p_comprovante, pago_em = p_pago_em, paga_por = p_usuario
   WHERE id = p_guia
  RETURNING * INTO v_guia;
  UPDATE obrigacoes SET status = 'concluida' WHERE id = v_guia.obrigacao_id AND cliente_id = v_guia.cliente_id;
  RETURN v_guia;
END $$;

REVOKE ALL ON FUNCTION public.guia_reservada(guias, integer, integer), public.guias_livres(uuid, text, text),
  public.guia_gravar(guias, text), public.emitir_guia(uuid, jsonb, uuid),
  public.reabrir_apuracao(uuid, text, text), public.pagar_guia(uuid, text, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guia_reservada(guias, integer, integer), public.guias_livres(uuid, text, text),
  public.guia_gravar(guias, text), public.emitir_guia(uuid, jsonb, uuid),
  public.reabrir_apuracao(uuid, text, text), public.pagar_guia(uuid, text, date, uuid) TO authenticated, service_role;

COMMIT;

-- Rollback (depois de reverter o backend):
-- DROP FUNCTION emitir_guia(uuid, jsonb, uuid), reabrir_apuracao(uuid, text, text),
--   pagar_guia(uuid, text, date, uuid), guia_gravar(guias, text),
--   guias_livres(uuid, text, text), guia_reservada(guias, integer, integer);
-- DROP TABLE guias;
-- ALTER TABLE apuracoes DROP CONSTRAINT apuracoes_id_cliente_key;
-- ALTER TABLE processamentos_folha DROP COLUMN data_pagamento;
-- Esvaziar e apagar o bucket 'guias'. Obrigações criadas pelas guias permanecem no calendário.
