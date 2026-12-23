# Validação do S-2205 contra o XSD oficial (#798)

Executada em 22/12/2026. Mesmo pacote e método de `validacao-s2230-xsd.md`
(SHA-256 `5629B7086BA2F59F482FDA1AA5A7C4400E09D4456725F7F3FF5A429729F8FD8D`), arquivo `evtAltCadastral.xsd`.
Regras condicionais: leiaute S-1.3 NT 08/2026, evento S-2205
(<https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-08-2026/index.html>).

Cinco XML de `gerarXmlS2205` (mínimo, completo, cota, imigrante, estatutário de
regime próprio), com assinatura sintética só para a checagem: 5 sem erro.

## Limitações

- Só evento original e só endereço no Brasil.
- Dependente exige `incTrab` mesmo com `tpRegPrev=4` (mesmo bloco do S-2200).
- O que depende do cadastro no eSocial (RET) é conferido pelo governo, não aqui.
