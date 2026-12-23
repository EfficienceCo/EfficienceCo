# Validação do S-2206 contra o XSD oficial (#798)

Executada em 22/12/2026. Mesmo pacote e método de `validacao-s2230-xsd.md`,
arquivo `evtAltContratual.xsd`. Regras condicionais: leiaute S-1.3 NT 08/2026,
evento S-2206
(<https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-08-2026/index.html>).

Sete XML de `gerarXmlS2206` (CLT mínimo e completo, aprendiz, temporário,
doméstico, estatutário RPPS e RGPS), com assinatura sintética só para a checagem:
7 sem erro. A primeira rodada reprovou o aprendiz: o S-2206 não tem `clauAssec`.

## Limitações

- Só evento original; não emite `treiCap`.
- `acumCargo` é opcional aqui: a obrigatoriedade depende da natureza jurídica do declarante, não cadastrada.
- Nome do cargo é exigido de celetista; do estatutário, cargo ou função.
- O que depende do cadastro no eSocial (RET) é conferido pelo governo.
