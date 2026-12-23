# Validação do S-2298 contra o XSD oficial (#798)

Executada em 22/12/2026. Mesmo pacote e método de `validacao-s2230-xsd.md`,
arquivo `evtReintegr.xsd`. Regras condicionais: leiaute S-1.3 NT 08/2026,
evento S-2298
(<https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-08-2026/index.html>).

Três XML (decisão judicial, anistia, outros), com assinatura sintética: 3 sem erro.
`nrLeiAnistia` segue o padrão `\w{5,13}` do XSD: número e ano sem pontuação.

## Limitações

- Só evento original.
- Os tipos 3 a 6 exigem declarante da administração pública; a natureza jurídica
  não é cadastrada, quem confere é o governo.

## Assinatura real (corrigida na #798)

`assinarXmlEvento` punha `<Signature>` dentro do evento e referenciava o `Id`.
O Manual de Orientação do Desenvolvedor v1.16, §6.7
(<https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/996775-manualorientacaodesenvolvedoresocialv1-16.pdf>),
e o XSD pedem a assinatura depois do evento, dentro de `<eSocial>`, com `URI=""`.

Depois da correção, 26 XML dos eventos (S-1200, S-2200, S-2205, S-2206, S-2230,
S-2298, S-2299) assinados com certificado de teste passam no XSD, sem assinatura
sintética. Falta confirmar a transmissão em Produção Restrita.
