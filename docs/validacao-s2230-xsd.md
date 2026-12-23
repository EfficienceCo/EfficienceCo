# Validação do S-2230 contra o XSD oficial (#798)

Executada em 22/12/2026. O código não carrega XSD em produção.

## Fontes

- Portal: <https://www.gov.br/esocial/pt-br/documentacao-tecnica>
- Pacote `2026-12-14_esquemas_xsd_v_s_01_03_00-2.zip` (NT 08/2026, produção em 14/12/2026)
  - SHA-256: `5629B7086BA2F59F482FDA1AA5A7C4400E09D4456725F7F3FF5A429729F8FD8D`
  - Arquivos: `evtAfastTemp.xsd`, `tipos.xsd`, `xmldsig-core-schema.xsd`
- Motivos e categorias: Tabelas 18 e 01 do leiaute S-1.3 NT 08/2026
  (<https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-08-2026/tabelas.html>)

## Método e resultado

Oito XML de `gerarXmlS2230` (início, início+término, retorno, sem matrícula, férias,
cessão, mandato sindical, mandato eletivo), com assinatura sintética anexada só para a
checagem, validados com `lxml.etree.XMLSchema`: 8 sem erro.

Não cobre assinatura real, transmissão nem regras do eSocial que dependem do histórico
(afastamento anterior em aberto, vínculo ativo, 60 dias do mesmo motivo).

## Fora deste gerador

- Retificação (`indRetif=2`, `infoRetif`), como nos demais geradores.
- Obrigatoriedade do mandato eletivo por natureza jurídica do declarante (não cadastrada).
- CNPJ alfanumérico (mesma limitação de `validacao-s2200-xsd.md`).
