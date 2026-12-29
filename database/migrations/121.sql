-- LIMPEZA-1 (#823): tira de circulação três funções SECURITY DEFINER que nenhum código chama
-- (42.sql, 44.sql e 45.sql). O agente valida licença pela API, não pelo banco.
-- PUBLIC entra porque o Postgres libera EXECUTE para PUBLIC ao criar a função: revogar só de
-- anon não fecharia o acesso.
-- O DROP fica para outra migration, depois de um ciclo mensal sem erro nos logs.
--
-- Rollback:
--   GRANT EXECUTE ON FUNCTION validar_licenca(TEXT) TO PUBLIC, anon, authenticated;
--   GRANT EXECUTE ON FUNCTION obter_notificacoes_por_token(TEXT) TO PUBLIC, anon, authenticated;
--   GRANT EXECUTE ON FUNCTION criar_notificacao_por_token(TEXT, VARCHAR, TEXT) TO PUBLIC, anon, authenticated;
BEGIN;

REVOKE EXECUTE ON FUNCTION validar_licenca(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION obter_notificacoes_por_token(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION criar_notificacao_por_token(TEXT, VARCHAR, TEXT) FROM PUBLIC, anon, authenticated;

COMMIT;
