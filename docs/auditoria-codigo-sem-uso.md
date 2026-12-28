# Auditoria de código sem uso e duplicado

Base: `origin/main` em `9795b47`, conferida em 2026-12-28. A auditoria em si não mudou código. A execução dos itens A e B veio depois, na issue #823; o resultado está na seção 6.

Quando o texto diz "PRs", são os abertos na data: #816, #812, #811, #810, #807, #787, #786, #783, #763 e #761. As branches remotas não mergeadas também foram consultadas.

## 1. Resumo

O backend tem pouco código morto. O que sobra de verdade é pequeno; o ganho maior está nas cópias da mesma regra, e algumas já dão resultados diferentes.

| Categoria | Itens | Linhas (estimativa) |
|---|---|---|
| A. Remover | 15 | cerca de 260; 160 são o `setup.py` e um log versionado, só 38 estão em `backend/src` |
| B. Unificar | 18 | cerca de 250 a 300 no backend e no agente; 700 a 900 no front |
| C. Aguardando tela | 5 | não remover |
| D. Dúvida | 12 | depende de decisão |

**A + B: entre 1.200 e 1.450 linhas**, a maior parte no front. O número de B é aproximado: vem da soma das cópias idênticas, descontando o que volta como import.

### O que decidir primeiro

São defeitos achados no caminho, mais importantes que a limpeza:

1. **O DAS pode sair 1 centavo menor.** O cálculo usa um arredondamento próprio, contra a decisão de 2026-10-24 (padrão único). Exemplo executado: Anexo III, RBT12 de R$ 150.000, receita de R$ 1.000,75: sai R$ 60,04 e o padrão dá R$ 60,05. Ver B16.
2. **`admin_cliente` consegue criar um `admin_efficience`.** `POST /usuarios` grava o `perfil` que vier no corpo (`usuarios.controller.js`, `criarUsuario`), enquanto a edição bloqueia a troca de perfil. Não há `CHECK` de perfil nas migrations. Já estava na auditoria de setembro (item B15 de lá) e continua aberto.
3. **Três funções do banco continuam liberadas para `anon`, sem ninguém usar.** Ver A15.
4. **Das 21h à meia-noite, algumas datas viram para o dia seguinte** se o servidor rodar em UTC. "Próximas obrigações" deixa de mostrar o que vence hoje. Ver B15.
5. **A ordem de merge dos PRs importa.** A migration 117 (#810) recria `chk_tipo_notificacao` sem `documento_pendente`, que a 120 (#816) inclui. Se a 117 rodar depois da 120, ela falha ou volta a proibir esse tipo.

### Correções aos pontos de partida

- `buscarLicenca` e `validarLicencaClienteLogado` **são usadas**, por `licencas.service.js` (dashboard e tela Efficience).
- `converterBlobDeErroParaJson` **é usada**, dentro dos services de conciliação, eSocial e folha.
- `calcularFolha` não é morta: o processamento automático da folha a chama. Só a rota HTTP não tem consumidor (D1).

## 2. Automação × funcionalidade × código

"Falta" lista o buraco. Automação sem linha de código é funcionalidade a construir, não sobra.

### Com código na `main`

| Automação ou tela | Funcionalidade | Código que atende | Falta |
|---|---|---|---|
| A1 Escrituração (NF-e) | ler XML, conferir assinatura, arquivar, registrar, cancelar | agente `processar_nfe.py`, `nfe_assinatura.py`; `/lancamentos-fiscais` | CSV do período, `numero_nf` e `serie` |
| A1 | listar notas e resumo | `lancamentos-fiscais.controller.js`; tela `fiscal/escrituracao` | cena de "caixa de entrada" da ficha |
| A2 Conciliação | importar OFX, casar, revisar, concluir, PDF | `/conciliacoes`, `ofx-parser.util.js`, `conciliacao-matching.util.js`; duas telas | reabrir conciliação; detectar transferência interna |
| A2 | lançamentos contábeis | `/lancamentos-contabeis`; tela da conciliação | editar lançamento e informar contas débito/crédito (C2) |
| A3 eSocial | gerar, revisar, aprovar e baixar XML | `/eventos-esocial`, `esocial-xml.util.js`; tela `dp/esocial` | formulário de 6 dos 7 eventos (C5) |
| A3 | transmitir ao governo | `POST /eventos-esocial/:id/transmitir` | botão (C3); acompanhar o evento que volta "em processamento" |
| A3 | cadastro de funcionário | `/funcionarios`, `esocial-funcionario.service.js` | tela (C4); aprovar S-2205/S-2206 não atualiza o cadastro |
| A4 Abertura | checklist, contrato social, pastas | `/processos`, agente `executar_etapas.py`, `gerar_contrato_social.py`; tela `processos` | alerta de etapa parada; estado "rejeitado"; sócio PJ ou estrangeiro |
| B3 Certificado | cadastrar, alertar em 60/30/7 dias, renovar | `/certificados`, `certificados-alertas.job.js`; tela `societario/certificados` | editar cadastro (D3) |
| B15 Balancete | plano de contas, gerar, PDF, reabrir | `/plano-contas`, `/balancetes` | tela inteira (C1) |
| B19 Admissão | S-2200 e criação do funcionário | A3 | contrato de trabalho, checklist de documentos, exame, entrada na folha |
| C7 Simples Nacional | calcular, recalcular, aprovar | `/apuracoes`, `simples-nacional.util.js`, agente `verificar_folha_fator_r.py`; tela `fiscal/apuracao` | anexo a partir do CNAE (D9) |
| C10 NCM/CFOP | extrair e sinalizar inconsistência | `ncm.util.js`, `lancamento-fiscal.util.js` | sugerir código, aceitar ou corrigir, regra por regime |
| Calendário fiscal | cadastro, recorrência, conclusão, alertas, atraso | `/obrigacoes` e dois jobs; tela `obrigacoes` | nada identificado |
| MVP-1 Documentos | classificar, renomear, mover, criar pastas | agente `organizar_arquivo.py`, `identificar_*.py`, `/regras`; telas `regras` e `logs` | novo classificador treinado (D11) |
| MVP-3 Folha | upload, cálculo, holerites, checklist mensal | `/folha`, `folha.service.js`, `folha-mensal.job.js`; telas `folha/upload` e `folha/status` | nada identificado além de B8 a B12 |
| Efficience | horas economizadas, licença, logs | `/eficiencia`, `/licenca`, `/eventos`; tela `efficience` | divisão por automação (o próprio código traz esse TODO) |
| Admin | clientes e usuários | `/clientes`, `/usuarios`; telas `admin`, `usuarios` | excluir cliente (D5); gerir licenças (D12) |
| Notificações | avisos internos | `/notificacoes`; sino e tela `comunicacao` | nada identificado |

### Com PR aberto

| Automação | PR | O que falta depois do merge |
|---|---|---|
| B7 Atestados | #810 | tela; aviso dentro da folha |
| C9 Guias DAS/DARF | #811 | tela; GNRE, ICMS e ISS |
| B5 Reajuste de honorários | #812 | tela |
| B6 Cobrança de documentos | #816 | tela |

### Sem código

| Área | Automações |
|---|---|
| Fiscal | B10 Retenções, B21 Revisão de notas, C1 SPED Fiscal, C2 SPED Contribuições, C3 EFD-Reinf, C4 DCTF/DCTFWeb, C8 Lucro Presumido, C11 Alerta de alíquota |
| Contábil | B13 Depreciação, B14 Relatórios gerenciais, B16 Conciliação de contas, C12 Encerramento |
| Pessoal | B1 Férias, B8 13º, B9 FGTS e INSS, B11 VT e VR, B12 Horas extras a partir do ponto (a folha só aceita a quantidade já pronta) |
| Societário | B2 Alvarás, B17 Alteração contratual, B18 Baixa, B20 Procurações, C5 Regularização cadastral |
| Financeiro e atendimento | A5 Honorários e cobrança, B4 Renovação de contratos, C6 Onboarding |

B17, B18, C5, C6 e C12 reaproveitam `processos`/`etapas`; B2, B4 e B20 reaproveitam obrigações e alertas. Por isso esses motores não devem ser enxugados além do que está em B.

## 3. Itens A e B, do menor para o maior risco

### Como cada item A foi procurado

- Alcançabilidade em cadeia por AST a partir das entradas reais (`server.js`, páginas do Next, scripts), repetida nas árvores dos PRs 816, 811, 810, 807 e 787. Nenhum passou a usar um item A.
- `git grep -nF "<nome>"` no repositório inteiro, incluindo SQL, JSON e agente, e o mesmo nos 10 PRs e nas branches não mergeadas.
- Imports dinâmicos: `git grep -nE "import\(|require\(|getattr\(|importlib|__import__|globals\(\)"`. Nenhum carrega um item A.
- Agente: vulture (Python) e `deadcode` (Go). Vault: busca pelo nome.

### Simulação das remoções

Em uma cópia descartável, removi A1, A2, A5, A6, A10, A12, A13 e A14:

- **Testes do backend** (lista do `backend/package.json`): as únicas falhas novas são três arquivos que importam `inferirMesAno` ou `metaCatalogoNcm`: `ofx-parser.test.js`, `conciliacao-dataset-qac.test.js` e `ncm.util.test.js`.
- **Build do front**: passou, com as 29 páginas geradas.
- A cópia sem alteração já tinha 24 falhas. 21 exigem o banco descartável; 3 são de `simples-nacional-cenarios-qa-f.test.js`, em asserções de cálculo da folha. Fiz a comparação contra essa base.

---

### Lote 1. Arquivos soltos (risco nulo)

**A1. `frontend/src/hooks/useApi.js:1`** (1 linha, só um comentário)
- Busca `useApi`: só `setup.py:78` e `docs/arquitetura.md:106`.
- Quebra: nada. Tirar também a linha da documentação.

**A2. `frontend/src/components/ui/Button.jsx`, `Input.jsx`, `Modal.jsx`, `Table.jsx`** (28 linhas)
- Busca `components/ui/` e imports relativos: só `ErroComRetentativa` e `TextoExpansivel`, da mesma pasta, têm uso.
- Quebra: nada (build conferido). Se preferirem adotar um kit de componentes, este é o lugar; hoje nenhuma decisão prevê isso.

**A3. `frontend/dev-out.log` e `frontend/dev-err.log`** (24 linhas)
- Saída de `next dev` versionada por engano. Nenhuma referência.
- Quebra: nada. Incluir no `.gitignore`.

**A4. `setup.py`** (136 linhas)
- Gerador do esqueleto inicial (2026-03-27). Citado só em `README.md:25,120` e `README.en.md:29,127`, que mandam rodá-lo.
- **É perigoso manter:** rodar `python setup.py` hoje regrava arquivos reais, como `backend/src/server.js`, com o esqueleto antigo.
- Quebra: nada. Corrigir os dois READMEs junto.

### Lote 2. Funções sem chamador nem teste (risco muito baixo)

**A5. `backend/src/controllers/conciliacoes.controller.js:582` `periodoObrigatorioDoBody`** (8 linhas)
- Busca: só a própria definição. A sessão do vault de 2026-08-12 registra que ela seria unificada em `periodoDoBody`.
- Quebra: nada.

**A6. `backend/src/services/esocial-transmissao.service.js:17,157` reexporte de `ErroRespostaESocial`** (2 linhas)
- Ninguém importa por esse caminho. A classe continua viva em `esocial-resposta.util.js`.
- Quebra: nada.

**A7. `agente/worker/automacoes/processar_nfe.py:514` `resolver_empresa_nfe`** (3 linhas)
- Casca de compatibilidade de `resolver_empresas_nfe`, que é a usada (linha 871). Busca: só a definição.
- Quebra: nada. O agente instalado leva o próprio código, então a versão antiga não depende desta.

**A8. `agente/worker/automacoes/rede/classificador.py:104` `classificar_documento_pdf`** (2 linhas)
- Apelido "para retrocompatibilidade". `core/identificar_tipo.py` já usa o nome novo. Busca: só a definição.
- Quebra: nada.

**A9. `agente/launcher/internal/agentctl/agentctl.go:55` `Controller.PID`** (10 linhas)
- `deadcode` a marca inalcançável em Windows e Linux; a busca `PID()` só acha a definição, sem teste.
- Quebra: nada esperado. Confirmar com `go build ./...`, que não rodei.

**A10. Três funções de services do front** (cerca de 14 linhas)
- `esocial.service.js:78` `urlDownloadEventoEsocial`: substituída por `baixarXmlEventoEsocial`; a URL direta não autentica.
- `processos.service.js:59` `listarProcessos`: só repassa para `listar`.
- `notificacoes.service.js:23` `listarNotificacoes`: apelido de `listar`.
- Os homônimos do backend são outras funções e têm uso. Quebra: nada (build conferido).

**A11. `agente/worker/main.py:8,23` variável `api`** (2 linhas)
- Recebe valor e nunca é lida. Quebra: nada.

### Lote 3. Usadas só por teste (risco baixo)

**A12. `backend/src/utils/ofx-parser.util.js:277` `inferirMesAno`** (6 linhas)
- Casca de `periodosDoExtrato`, que o controller usa. O vault já registra a limpeza como pendente (`state/efficience.yaml`, pendência 693).
- Quebra: `ofx-parser.test.js` e `conciliacao-dataset-qac.test.js`. Trocar por `periodosDoExtrato` e corrigir o comentário em `conciliacoes.controller.js:145`.

**A13. `backend/src/utils/ncm.util.js:13` `metaCatalogoNcm`** (8 linhas)
- Só `ncm.util.test.js:3,22`. Nenhuma ficha prevê mostrar a versão do catálogo.
- Quebra: esse teste. Risco: ele também confere o tamanho do catálogo; ler o JSON direto no teste mantém a checagem.

### Lote 4. Rota HTTP sem consumidor (risco baixo a médio)

**A14. `POST /processos/:id/etapas/:etapaId/concluir`**: `processos.routes.js:22` e `processos.controller.js:415` `concluirEtapaLicenca` (14 linhas)
- O front usa o `PATCH` da mesma etapa. O histórico git do agente mostra que ele **nunca** chamou esta rota, só `concluir-execucao`; agentes antigos não dependem dela.
- A reunião de 2026-05-29 decidiu que a rota é desnecessária ("remover ou simplificar"). A ficha A4 (l. 191) apenas a descreve.
- Quebra: `tests/helpers/matriz-acesso.js:37`, porque `rotas-acesso.test.js` exige que a matriz bata com o app. Atualizar também a ficha A4 e `arquitetura/endpoints.md:75`.
- Risco: um script externo que use o token de licença. Nenhum foi encontrado.

### Lote 5. Banco (exige migration e observação)

**A15. `validar_licenca` (`42.sql`), `obter_notificacoes_por_token` (`44.sql`), `criar_notificacao_por_token` (`45.sql`)**
- As três são `SECURITY DEFINER` com `GRANT EXECUTE ... TO anon`, e nenhuma migration posterior revoga.
- Busca: nenhuma chamada `.rpc(` para elas no repositório. O agente nunca teve cliente Supabase (`git log -S"supabase"` e `-S"/rpc/"` em `agente/`: vazio); ele valida a licença em `GET /licenca/validar`. O `validar_licenca` do Python é outra função.
- Caminho sugerido, sem `DROP` direto:
  1. Guardar a definição atual do banco com `pg_get_functiondef`.
  2. Migration com `REVOKE EXECUTE` de `PUBLIC`, `anon` e `authenticated`. Só `anon` não basta: o Postgres libera execução para `PUBLIC` por padrão. Rollback: `GRANT` de volta.
  3. Observar os logs da API por um ciclo mensal.
  4. Migration com `DROP FUNCTION`, trazendo no rollback o `CREATE FUNCTION` completo e **sem** o `GRANT` para `anon`.
- Quebra: nada conhecido. O passo 2 vale mesmo que o 4 nunca aconteça.

---

### Lote 6. Cópias equivalentes no backend e no agente (risco baixo)

**B1. Validações pequenas**
- `valorDeQueryInformado` e `valorInformado` (`conciliacoes.controller.js:38,136`), `campoPreenchido` (`regras.controller.js:48`), `valorInformado` (`periodo.util.js:48`): idênticas.
- `inteiroNaFaixa` (`conciliacoes.controller.js:140`) = `paraInteiroValido` (`periodo.util.js:5`): idênticas.
- `responderCamposInvalidos` (`conciliacoes.controller.js:179`, `lancamentos-contabeis.controller.js:107`): idênticas.
- `VALOR_MAXIMO` repetido em `apuracoes`, `lancamentos-contabeis` e `ofx-parser`.
- Fica: `comum.util.js`, que já é o lugar combinado. Quebra: nada; são funções internas.

**B2. Dono do registro**
- `ehAdminEfficience` (`eventos-esocial:39`, `folha:38`, `funcionarios:10`), `aplicarIsolamentoCliente` (`folha:46`, `funcionarios:18`) e a checagem "pertence ao cliente" (`folha:42`, `funcionarios:14`): idênticas.
- **Diverge:** a versão de `certificados:29` filtra por cliente também para o admin interno. Admin que chama `GET /certificados/:id` sem `clienteId` recebe 400; em `/funcionarios/:id` a busca funciona.
- Fica: um util novo ao lado de `permissao.middleware.js`. Manter os testes de isolamento entre escritórios. Risco: é código de segurança, revisar com calma.

**B3. Desenho de PDF**
- `documentoParaBuffer`, `desenharCelula`, `desenharLinhaCelulas`, cabeçalho e fechamento de tabela: idênticos em `conciliacao-relatorio.service.js:27-122` e `folha.service.js:984-1053` (50 linhas).
- **Diverge:** a linha da tabela. A conciliação calcula a altura e corta o excesso; a folha usa altura fixa, então um texto longo pode invadir a linha de baixo.
- Fica: a versão da conciliação, já usada pelo balancete e pelos PRs #811 e #812, movida para um `pdf.util.js`. Quebra: os testes que leem o PDF da folha; conferir um holerite a olho.
- Junto: o balancete imprime o CNPJ sem máscara (`balancete-pdf.service.js:23`), e o holerite usa `mascararCnpj`.

**B4. Agente**
- `_criar_pastas_regras` (`core/agendador.py:98` e `automacoes/monitorar_pasta.py:210`): muda só o prefixo do log. As duas rodam na partida.
- `_somente_digitos` (`nfe_assinatura.py:50`, `processar_nfe.py:144`).
- Fica: `core/utils.py`. Conferir se algum teste substitui essas funções pelo caminho atual.

**B5. Leitura de todas as páginas**
- `coletarPaginas` (`apuracoes.controller.js:32`) × `buscarTodasAsLinhas` (`paginacao.util.js:13`).
- **Diverge:** se o banco responder "Requested range not satisfiable", o que só pode ocorrer com um múltiplo exato de 1.000 linhas, a versão da apuração devolve erro e a outra encerra normalmente. Não reproduzi com banco real.
- Fica: `buscarTodasAsLinhas`. Quebra: rodar os testes de apuração com banco.

### Lote 7. Cópias no front (risco baixo, volume alto)

**B6. Componentes visuais**
- `Spinner` em 14 arquivos (duas variações), ícones de `LogCard` e `AgenteEventosWidget`, `UploadIcon`.
- As seis páginas de área (`AtendimentoAreaPage` e as outras) têm corpo idêntico, mudando a lista de cartões.
- Fica: um componente de cada em `components/`. Quebra: conferir as telas a olho.

**B7. Formatação e normalização**
- `formatarValor` (5), `formatarData` (3), `formatarDataHora` (7 iguais e mais 5 variações), `normalizar*` (cerca de 17), `obterIdCliente` e `obterNomeCliente` (8 cada).
- **Diverge:** data inválida vira `-`, texto vazio ou o próprio valor, conforme a tela; os logs mostram segundos e as outras não.
- Fica: `lib/formatadores.js` e `lib/clientes.js`.

**B8. `obterMensagemErro` em 21 arquivos**
- **Diverge, visível ao usuário:** sem conexão, conciliação, escrituração e as duas telas da folha dizem "Não foi possível falar com o servidor". A maioria das outras mostra "Network Error", em inglês.
- Fica: a de `mensagens-conciliacao.js`, movida para `lib/`. A apuração mantém a sua, que traduz códigos. Quebra: testes Playwright que esperam o texto antigo.

**B9. `montarParams` em 6 services**
- Iguais em `apuracao` e `fiscal`. **Diverge:** `certificados` descarta `null` e vazio; `esocial` só descarta `undefined`.
- `processos` envia `limit` e `offset`, que `GET /processos` **ignora** e devolve tudo.
- Fica: a de `certificados`. Risco: `obrigacoes` também valida mês e ano; manter essa parte.

### Lote 8. Regra parecida, resposta diferente (risco médio)

**B10. Upload: quatro envoltórios do multer**

| Rota | Arquivo acima do limite |
|---|---|
| conciliações | 413, mensagem em português |
| folha | 400, mensagem em português |
| obrigações e certificado do eSocial | 400 com `File too large`, em inglês |

- Fica: um middleware único com o comportamento da conciliação. Quebra: o agente trata o 400 da folha como arquivo rejeitado. **Se a folha passar a 413, ajustar `upload_folha.py` antes**, considerando agentes já instalados; o mais seguro é manter 400 na folha.

**B11. Paginação e id da rota**
- `eventos.controller.js:14,48` e `eventos-esocial.controller.js:179` usam `parseInt(limit) || 20`. Com `limit=-1`, o valor passa e o intervalo fica negativo. A conciliação responde 400 nesse caso, e o comentário dela explica que o banco devolveria 500.
- Id que não é UUID: 400 em conciliações, folha e balancetes; nas demais rotas o erro chega ao banco e vira 500 ou 404.
- Fica: `lerPaginacaoTransacoes` generalizada e `validarUuidParams` em todas as rotas com id. Quebra: testes que esperam 404 para id malformado.

**B12. Erros HTTP**
- `falhar` (balancetes, plano de contas e PRs #811, #812, #816), `exigirDados` e `ErroBalancete` (balancetes).
- O PR #810 já traz `utils/erro-http.util.js` com `ErroHttp`, `exigirDados` e `responder`.
- Fica: a do #810. **Fazer depois do merge** desses PRs para não gerar conflito.

**B13. Licença válida**
- A regra "ativa e dentro da validade" está escrita três vezes: `licenca.controller.js` (`calcularLicencaAtiva`) e `licenca.service.js` (`validarTokenLicenca`, `licencaAtivaParaCliente`). Hoje dão o mesmo resultado.
- O comentário de `licencaAtivaParaCliente` diz que não há `UNIQUE(cliente_id)`; a migration 64 criou essa restrição.
- 11 handlers repetem a leitura do token do agente, embora exista o middleware `exigirLicencaAgente`.
- Fica: o service, com o controller e as rotas do agente usando-o. Quebra: a mensagem e o status que o agente lê precisam ficar iguais.
- `resolverStatus` do front (`licencas.service.js:4`) é espelho do backend, que já devolve `status`.

**B14. Qual cliente a requisição usa**

| Implementação | Nomes aceitos do admin interno |
|---|---|
| `permissao.middleware.js` (compartilhada) | `clienteId` e `cliente_id`, corpo e query |
| `processos:137` e três trechos no mesmo arquivo, `notificacoes:4` | só `cliente_id` |
| `apuracoes:83,92`, `lancamentos-contabeis:141` | só `clienteId` |
| `lancamentos-fiscais:39` | os dois, só na query |
| `eventos-esocial:45` | o valor informado pelo handler |
| `plano-contas:11` | o valor informado; 404 se for de outro cliente |

- **Caso que mostra a divergência:** `GET /processos?clienteId=X` como admin interno devolve lista vazia, sem erro; `GET /obrigacoes?clienteId=X` funciona.
- Fica: a compartilhada. Risco médio: em corpo e query com valores diferentes, passa a valer a precedência dela. Rodar isolamento e matriz de acesso.

### Lote 9. Muda valor, data ou alerta (risco maior; PR próprio para cada um)

**B15. "Hoje" calculado de quatro jeitos**
- `hojeNoBrasil()` é a regra documentada em `periodo.util.js`. Ainda usam a data do servidor: `calcularDiasRestantes` (`prazo.util.js:5`), `dataLocalISO` (`apuracoes:221`, `lancamentos-fiscais:75`), `toISOString()` (`obrigacoes:31,325`, `esocial-funcionario:123`) e `periodoAtual` (`conciliacoes:93`).
- **Executado com servidor em UTC, às 22h30 de Brasília de 28/12:** para um vencimento em 31/12, `calcularDiasRestantes` dá 2 dias; o correto é 3.
- Efeitos nessa janela de três horas: "próximas obrigações" omite o que vence hoje, a faixa do certificado adianta um dia e uma nota com data de amanhã é aceita. Os alertas automáticos rodam às 3h de Brasília e não são afetados.
- Fica: `hojeNoBrasil`. Quebra: testes que injetam `hoje` no fuso local.

**B16. Arredondamento do DAS**
- `arredondarMoeda` (`simples-nacional.util.js:60`, usada na linha 151) × `arredondar` (`comum.util.js`).
- **Executado:** no Anexo III, 1ª faixa, 19.439 de 196.000 receitas testadas (de R$ 1.000 a R$ 50.000, a cada 25 centavos) divergem em 1 centavo, sempre para menos nos casos listados. No Anexo IV, 4.712.
- Fica: `arredondar`, como manda `decisoes/padrao-arredondamento.md`. Na cópia descartável, a troca não quebrou nenhum dos testes unitários do Simples.
- Risco: apurações gravadas são reconstruídas para conferência e podem mostrar 1 centavo de diferença. Decidir se as antigas são recalculadas.

**B17. Desligamento de funcionário**
- `desligarFuncionario` (`PATCH /funcionarios/:id/desligar`) × `desligarFuncionarioDeS2299` (`esocial-funcionario.service.js:112`).
- **Diverge:** a rota responde 409 para quem já foi desligado. O service sobrescreve a data e, se ela faltar ou for inválida, grava a de hoje.
- A criação também tem dois caminhos: a rota valida o CPF; o service confia que o gerador do S-2200 já validou.
- Fica: uma função de regra no service, chamada pelos dois. Quebra: `esocial-funcionario.service.test.js` pode esperar o comportamento atual.

**B18. Motor de alertas**
- `certificados-alertas.service.js` e `obrigacoes-alertas.service.js` repetem o fluxo: listar, calcular marco, reservar, registrar evento, notificar, desfazer se falhar. O #810 traz uma terceira versão.
- **Diverge:** as da `main` desfazem a reserva só se o evento falhar; a do #810 também quando a notificação falha. Hoje uma notificação perdida não é reenviada.
- Fica: um motor único com o comportamento do #810. É o de maior esforço e também a base de B2, B4 e B20; fazer depois dos merges.

### Espelhos propositais (não unificar)

- `soDigitos` e `validarCpf` no front, no backend e no agente: a #658 exige que concordem e há testes nos três.
- Checklist e faixas do certificado (`certificados/page.jsx:73,93`): cópia declarada do backend, usada se a resposta vier sem checklist.
- `TIMEOUT_ETAPA_PROCESSANDO_MS` no front e no backend, documentado nos dois.

## 4. Itens C e D

### C. Aguardando tela

| Item | Código | Quem espera |
|---|---|---|
| C1 | 5 rotas de `/balancetes` e 3 de `/plano-contas` | ficha B15, task #800: telas de balancete e plano de contas |
| C2 | `PATCH /lancamentos-contabeis/:id` e `conciliacao.service.js:30` | #800: conta débito e crédito no lançamento. Sem isso o balancete não fecha pela tela |
| C3 | `POST /eventos-esocial/:id/transmitir` e `esocial.service.js:104` | ficha A3: botão transmitir |
| C4 | `POST`, `GET /:id`, `PATCH` e `/desligar` de `/funcionarios`; `esocial.service.js:33` | fichas A3 e B19: tela de funcionários |
| C5 | geradores S-2205, S-2206, S-2230, S-2298, S-2299 e S-1200 | #798 e #648: formulários no `dp/esocial` |

As rotas novas dos PRs #810, #811, #812 e #816 entram nesta categoria quando forem mergeadas.

### D. Dúvida

**Decisão do João (2026-12-28):** nada aqui muda agora. Os 12 itens ficam documentados e voltam à pauta quando o MVP estiver finalizado.

| Item | O que é | O que falta saber |
|---|---|---|
| D1 | `POST /folha/:id/calcular` (`folha.routes.js:64`) | A função é usada; a rota, não. Serve para retomar uma folha presa em "pendente"? Se sim, falta o botão; se não, sai. Usada por quatro arquivos de teste e pela matriz |
| D2 | `GET /conciliacoes/extrato/:id/transacoes` e `conciliacao.service.js:67` | A ficha A2 descreve a rota, mas nenhuma tela prevê a lista |
| D3 | `GET` e `PATCH /certificados/:id`; `certificados.service.js:41,57` | A ficha B3 não prevê editar. Como corrigir um cadastro errado hoje? |
| D4 | `GET /clientes/:id` (`clientes.controller.js:129`) | O front lista todos e nunca busca um. O onboarding (C6) vai precisar? |
| D5 | `DELETE /clientes/:id` e `clientes.service.js:34` | Sem tela, e o vault registra erro 500 quando o cliente tem apuração. Excluir ou só inativar? |
| D6 | `validarCnpj` (`esocial-tabelas.js:317`) | Criada na #658, usada só em teste. Ligar no cadastro de cliente ou remover? |
| D7 | `components/layout/Header.jsx` | Esqueleto "a implementar", previsto em `arquitetura/design-system.md:220`. O plano continua? |
| D8 | tabela `tipos_documento` (`46.sql`) | Nenhum código usa; o agente lê um JSON. A task INFRA-TIPOS ainda vale? |
| D9 | coluna `clientes.cnae` (`71.sql`) | Nenhum código usa. As fichas C7 e C5 citam CNAE, sem task |
| D10 | `processamentos_folha.esocial_status` e `esocial_fechado_em` (`79.sql`) | Esperam o Grupo 4 do eSocial (comentário na `85.sql`). O S-1200 já existe e não as usa |
| D11 | `automacoes/classificador_documentos/` × `automacoes/rede/` | A decisão de 2026-09-29 mantém os dois até treinar com documentos reais. Depois, um sai |
| D12 | `admin/licencas/page.jsx` | "A implementar", mas o widget de licença do dashboard aponta para ela. Construir ou tirar o link? |

Se D8, D9 ou D10 virarem remoção: conferir se há dados, exportar, parar de expor, observar e só então remover por migration, com rollback que recrie a estrutura. O conteúdo só volta com a cópia exportada.

### Código de produção usado só por teste

- `nfe_assinatura.py:255,278` (`_XMLSignerTeste`, `assinar_nfe_xml`): o próprio código diz "uso de teste". Mover para `tests/`, cerca de 50 linhas.
- `processar_nfe.py:426` `parsear_evento_cancelamento`: casca usada em dois arquivos de teste.

### Outros achados, fora das categorias

- `package.json`: `dev:full` chama `agente/main.py`, que não existe; o caminho é `agente/worker/main.py`.
- `40.sql` cria um processo de abertura fictício no primeiro cliente do banco. `20.sql` cria usuários de teste e uma licença com token fixo, visível no repositório. **Não rodar as duas em produção.**
- O script `test` de `backend/package.json` lista arquivos à mão e deixa 36 de fora. O comando que vale é `npm test` na raiz.
- `AGENTS.md` é um link para um caminho absoluto da máquina de outra pessoa e não abre nas demais.
- Vários `export` só são usados no próprio arquivo, como `clienteDaRequisicao`. Tirar o `export` é cosmético.
- Certificado e obrigação usam faixas de cor diferentes para prazo (30/60 e 7/30 dias), embora `prazoUrgencia.js` diga que são o mesmo padrão. Faltando 45 dias, um fica âmbar e o outro verde.

## 5. O que não foi verificado

- **Banco real.** Funções, policies, colunas e dados foram lidos das migrations. O Supabase pode ter algo criado pelo painel ou migration não aplicada.
- **Suíte completa.** Sem Docker nesta máquina, os testes que usam o banco descartável não rodaram, incluindo a matriz de rotas. O efeito de A14 vem da leitura desse teste.
- **Agente e launcher.** Não rodei `pytest` nem `go build`; A7, A8, A9 e A11 se apoiam em análise estática e busca.
- **Playwright.** Não rodei. O impacto em testes de tela vem de busca.
- **Agentes instalados.** Não sei quais versões estão em uso. O histórico git foi a referência para rotas antigas.
- **Consumidores externos.** Scripts, Postman ou integrações fora do repositório não aparecem aqui, nem logs de acesso.
- **Fuso do servidor.** Os efeitos de B15 supõem UTC, como dizem os comentários do código.
- **Fichas do vault.** Li o passo a passo e as partes técnicas; as seções de interface e a base legal, só em parte.
- **`design-system/`.** Material de referência, fora da análise.
- **PRs.** Foram lidos na versão de 2026-12-28. Se mudarem, repetir a busca dos itens A antes de remover.

## 6. O que foi feito (issue #823)

As seções 1 a 5 descrevem a `main` antes desta limpeza e ficam como registro. Os itens C não foram tocados e os D aguardam o fim do MVP.

**A. Remover:** os 15 itens saíram. Exceção parcial: em A15, a migration `121.sql` só tira o acesso público das três funções do banco. O `DROP` fica para uma migration futura, depois de observar que nada as chama.

**B. Unificar:** os 18 itens foram feitos.

### O que muda para quem usa

| Item | Antes | Agora |
|---|---|---|
| B7 | "Próximas obrigações" e Efficience mostravam o dia anterior ao gravado | mostram a data gravada |
| B8 | várias telas diziam "Network Error" sem conexão | mensagem em português em todas |
| B3 | texto longo na folha invadia a linha de baixo; balancete com CNPJ sem máscara | a linha cresce; CNPJ com máscara |
| B10 | obrigações e certificado do eSocial: 400 `File too large` | 413, em português |
| B11 | `limit` negativo em eventos ia ao banco; id malformado dava 404 ou 500 | 400 nos dois casos |
| B14 | `GET /processos?clienteId=X` do admin interno vinha vazio | aceita `clienteId` e `cliente_id`, como as demais |
| B15 | das 21h à meia-noite, "hoje" podia ser amanhã | sempre o dia de Brasília |
| B16 | DAS podia sair 1 centavo menor | arredondamento padrão |
| B17 | o S-2299 trocava a data de quem já estava desligado e, sem data, gravava a de hoje | mantém a data existente; sem data válida, não grava e avisa |
| B18 | notificação que falhava não era reenviada | a reserva é desfeita e o alerta volta na próxima rodada |

### O que ficou diferente de propósito

- **Certificados** seguem exigindo o cliente do admin interno. A regra é mais restrita que a comum e foi mantida.
- **Folha** continua respondendo 400 para arquivo grande, porque os agentes instalados tratam esse código como arquivo rejeitado.
- **Apurações** mantêm 404 próprio para id malformado (BUG-APUR-13), e as rotas do agente não mudaram.
- **Tela de apuração** mantém o tradutor de códigos de erro, e **obrigações** a validação de mês e ano.
- **Apurações já gravadas** não foram recalculadas. Uma antiga pode diferir 1 centavo ao ser reconstruída.
- `conciliacao-relatorio.service.js` e `folha.service.js` reexportam funções que os PRs #811, #812 e #816 importam de lá. Podem sair depois desses merges.
