import {
  CATEGORIAS_ESTATUTARIAS,
  CATEGORIAS_S2200,
  ESTADO_CIVIL,
  GRAU_INSTRUCAO,
  IND_ADMISSAO,
  IND_APRENDIZ,
  MES_DATA_BASE,
  MOTIVOS_AFASTAMENTO,
  MOTIVOS_DESLIGAMENTO,
  NAT_ATIVIDADE,
  RACA_COR,
  SEXO,
  SIM_NAO,
  TP_ADMISSAO,
  TP_CONTRATO,
  TP_DEPENDENTE,
  TP_INSC,
  TP_PLANO_RP,
  TP_PROVIMENTO,
  TP_REG_JOR,
  TP_REG_PREV,
  TP_REG_TRAB,
  TMP_PARCIAL,
  UFS,
  UNIDADE_SALARIO,
  dataParaIso,
  jornadasNaData,
} from '../../../../lib/esocial-tabelas';
import { PAISES } from '../../../../lib/esocial-paises';
import { Campo, CampoSelect, Fieldset, ToggleGrupo } from './campos';

export default function FormularioS2200({ form, setForm }) {
  function atualizarFuncionario(campo, valor) {
    setForm((atual) => ({ ...atual, funcionario: { ...atual.funcionario, [campo]: valor } }));
  }
  function atualizarFuncionarioAninhado(grupo, campo, valor) {
    setForm((atual) => ({
      ...atual,
      funcionario: {
        ...atual.funcionario,
        [grupo]: { ...atual.funcionario[grupo], [campo]: valor },
      },
    }));
  }
  function atualizarAdmissao(campo, valor) {
    setForm((atual) => ({ ...atual, dadosAdmissao: { ...atual.dadosAdmissao, [campo]: valor } }));
  }
  function atualizarAdmissaoAninhado(grupo, campo, valor) {
    setForm((atual) => ({
      ...atual,
      dadosAdmissao: {
        ...atual.dadosAdmissao,
        [grupo]: { ...atual.dadosAdmissao[grupo], [campo]: valor },
      },
    }));
  }
  function atualizarToggle(campo, valor) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
  }

  function handleSelecionarCategoria(valor) {
    setForm((atual) => ({
      ...atual,
      dadosAdmissao: {
        ...atual.dadosAdmissao,
        codCateg: valor,
        // deriva o regime trabalhista da categoria (o gerador rejeita divergência)
        tpRegTrab: CATEGORIAS_ESTATUTARIAS.has(valor) ? '2' : '1',
      },
    }));
  }

  function adicionarDependente() {
    setForm((atual) => ({
      ...atual,
      funcionario: {
        ...atual.funcionario,
        dependentes: [
          ...atual.funcionario.dependentes,
          { tipo: '', nome: '', dataNascimento: '', cpf: '', sexo: '', depIRRF: '', depSF: '', incTrab: '', descricao: '' },
        ],
      },
    }));
  }
  function removerDependente(indice) {
    setForm((atual) => ({
      ...atual,
      funcionario: {
        ...atual.funcionario,
        dependentes: atual.funcionario.dependentes.filter((_, i) => i !== indice),
      },
    }));
  }
  function atualizarDependente(indice, campo, valor) {
    setForm((atual) => ({
      ...atual,
      funcionario: {
        ...atual.funcionario,
        dependentes: atual.funcionario.dependentes.map((dep, i) =>
          i === indice ? { ...dep, [campo]: valor } : dep,
        ),
      },
    }));
  }

  const f = form.funcionario;
  const a = form.dadosAdmissao;
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(a.codCateg);

  return (
    <>
        {/* Trabalhador */}
        <Fieldset titulo="Trabalhador">
          <Campo label="CPF" obrigatorio value={f.cpf} onChange={(v) => atualizarFuncionario('cpf', v)} placeholder="Somente números" />
          <Campo label="Nome completo" obrigatorio value={f.nome} onChange={(v) => atualizarFuncionario('nome', v)} />
          <Campo label="Nome social" value={f.nomeSocial} onChange={(v) => atualizarFuncionario('nomeSocial', v)} />
          <CampoSelect label="Sexo" obrigatorio opcoes={SEXO} value={f.sexo} onChange={(v) => atualizarFuncionario('sexo', v)} />
          <CampoSelect label="Raça/cor" obrigatorio opcoes={RACA_COR} value={f.racaCor} onChange={(v) => atualizarFuncionario('racaCor', v)} />
          <CampoSelect label="Grau de instrução" obrigatorio opcoes={GRAU_INSTRUCAO} value={f.grauInstr} onChange={(v) => atualizarFuncionario('grauInstr', v)} />
          <Campo label="Data de nascimento" obrigatorio placeholder="dd/mm/aaaa" value={f.dataNascimento} onChange={(v) => atualizarFuncionario('dataNascimento', v)} />
          <CampoSelect label="Estado civil" opcoes={ESTADO_CIVIL} value={f.estadoCivil} onChange={(v) => atualizarFuncionario('estadoCivil', v)} />
          <CampoSelect
            label="País de nascimento"
            opcoes={PAISES}
            value={f.paisNascimento}
            onChange={(v) => atualizarFuncionario('paisNascimento', v)}
            placeholder="105 — Brasil"
            ajuda="Nesta versão só é possível admitir trabalhador nascido no Brasil."
          />
          <CampoSelect label="País de nacionalidade" opcoes={PAISES} value={f.paisNacionalidade} onChange={(v) => atualizarFuncionario('paisNacionalidade', v)} placeholder="105 — Brasil" />
        </Fieldset>

        {/* Endereço */}
        <Fieldset titulo="Endereço">
          <Campo label="Tipo de logradouro" placeholder="R, AV, TV..." value={f.endereco.tipoLogradouro} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'tipoLogradouro', v)} />
          <Campo label="Logradouro" obrigatorio value={f.endereco.logradouro} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'logradouro', v)} />
          <Campo label="Número" obrigatorio value={f.endereco.numero} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'numero', v)} />
          <Campo label="Complemento" value={f.endereco.complemento} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'complemento', v)} />
          <Campo label="Bairro" value={f.endereco.bairro} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'bairro', v)} />
          <Campo label="CEP" obrigatorio placeholder="8 dígitos" value={f.endereco.cep} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'cep', v)} />
          <Campo label="Código do município (IBGE)" obrigatorio placeholder="7 dígitos" value={f.endereco.codMunicipio} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'codMunicipio', v)} />
          <CampoSelect label="UF" obrigatorio opcoes={UFS} value={f.endereco.uf} onChange={(v) => atualizarFuncionarioAninhado('endereco', 'uf', v)} />
        </Fieldset>

        {/* Contato */}
        <ToggleGrupo
          titulo="Contato"
          ativo={form.incluiContato}
          onToggle={(v) => atualizarToggle('incluiContato', v)}
        >
          <Fieldset titulo="Contato">
            <Campo label="Telefone" placeholder="Somente números" value={f.contato.telefone} onChange={(v) => atualizarFuncionarioAninhado('contato', 'telefone', v)} />
            <Campo label="E-mail" type="email" value={f.contato.email} onChange={(v) => atualizarFuncionarioAninhado('contato', 'email', v)} />
          </Fieldset>
        </ToggleGrupo>

        {/* Dependentes */}
        <div className="rounded-lg border border-zinc-200 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-zinc-800">Dependentes</p>
            <button
              type="button"
              onClick={adicionarDependente}
              className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
            >
              Adicionar dependente
            </button>
          </div>
          {f.dependentes.length === 0 ? (
            <p className="mt-2 text-xs text-zinc-500">Nenhum dependente informado.</p>
          ) : (
            <div className="mt-3 space-y-4">
              {f.dependentes.map((dep, indice) => (
                <div key={indice} className="rounded-md border border-zinc-200 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-zinc-700">Dependente {indice + 1}</p>
                    <button
                      type="button"
                      onClick={() => removerDependente(indice)}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Remover
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <CampoSelect label="Tipo" obrigatorio opcoes={TP_DEPENDENTE} value={dep.tipo} onChange={(v) => atualizarDependente(indice, 'tipo', v)} />
                    <Campo label="Nome" obrigatorio value={dep.nome} onChange={(v) => atualizarDependente(indice, 'nome', v)} />
                    <Campo label="Data de nascimento" obrigatorio placeholder="dd/mm/aaaa" value={dep.dataNascimento} onChange={(v) => atualizarDependente(indice, 'dataNascimento', v)} />
                    <Campo label="CPF" value={dep.cpf} onChange={(v) => atualizarDependente(indice, 'cpf', v)} />
                    <CampoSelect label="Sexo" opcoes={SEXO} value={dep.sexo} onChange={(v) => atualizarDependente(indice, 'sexo', v)} />
                    <CampoSelect label="Dependente de IRRF" obrigatorio opcoes={SIM_NAO} value={dep.depIRRF} onChange={(v) => atualizarDependente(indice, 'depIRRF', v)} />
                    <CampoSelect label="Dependente de salário-família" obrigatorio opcoes={SIM_NAO} value={dep.depSF} onChange={(v) => atualizarDependente(indice, 'depSF', v)} />
                    <CampoSelect label="Incapacidade para o trabalho" obrigatorio opcoes={SIM_NAO} value={dep.incTrab} onChange={(v) => atualizarDependente(indice, 'incTrab', v)} />
                    <Campo label="Descrição" value={dep.descricao} onChange={(v) => atualizarDependente(indice, 'descricao', v)} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Vínculo */}
        <Fieldset titulo="Vínculo">
          <CampoSelect label="Empregador — tipo de inscrição" obrigatorio opcoes={TP_INSC} value={a.empregador.tpInsc} onChange={(v) => atualizarAdmissaoAninhado('empregador', 'tpInsc', v)} />
          <Campo label="Empregador — número de inscrição" obrigatorio placeholder="CNPJ/CPF" value={a.empregador.nrInsc} onChange={(v) => atualizarAdmissaoAninhado('empregador', 'nrInsc', v)} />
          <Campo label="Matrícula" obrigatorio value={a.matricula} onChange={(v) => atualizarAdmissao('matricula', v)} />
          <CampoSelect label="Categoria do trabalhador" obrigatorio opcoes={CATEGORIAS_S2200} value={a.codCateg} onChange={handleSelecionarCategoria} />
          <CampoSelect
            label="Regime trabalhista"
            obrigatorio
            disabled
            opcoes={TP_REG_TRAB}
            value={a.tpRegTrab}
            onChange={(v) => atualizarAdmissao('tpRegTrab', v)}
            ajuda="Definido automaticamente pela categoria selecionada."
          />
          <Campo label="Data de admissão" obrigatorio placeholder="dd/mm/aaaa" value={a.dataAdmissao} onChange={(v) => atualizarAdmissao('dataAdmissao', v)} />
          <CampoSelect label="Regime previdenciário" obrigatorio opcoes={TP_REG_PREV} value={a.tpRegPrev} onChange={(v) => atualizarAdmissao('tpRegPrev', v)} />
          <CampoSelect label="Cadastramento inicial (cadIni)" obrigatorio opcoes={SIM_NAO} value={a.cadIni} onChange={(v) => atualizarAdmissao('cadIni', v)} />
        </Fieldset>

        {/* Regime celetista */}
        {!estatutaria ? (
          <Fieldset titulo="Regime CLT (infoCeletista)">
            <CampoSelect label="Tipo de admissão" obrigatorio opcoes={TP_ADMISSAO} value={a.tpAdmissao} onChange={(v) => atualizarAdmissao('tpAdmissao', v)} />
            <CampoSelect label="Indicativo de admissão" obrigatorio opcoes={IND_ADMISSAO} value={a.indAdmissao} onChange={(v) => atualizarAdmissao('indAdmissao', v)} />
            {a.indAdmissao === '3' ? (
              <Campo label="Processo trabalhista" obrigatorio placeholder="20 dígitos" value={a.nrProcTrab} onChange={(v) => atualizarAdmissao('nrProcTrab', v)} />
            ) : null}
            <CampoSelect label="Regime de jornada" obrigatorio opcoes={TP_REG_JOR} value={a.tpRegJor} onChange={(v) => atualizarAdmissao('tpRegJor', v)} />
            <CampoSelect label="Natureza da atividade" obrigatorio opcoes={NAT_ATIVIDADE} value={a.natAtividade} onChange={(v) => atualizarAdmissao('natAtividade', v)} />
            <CampoSelect label="Mês da data-base" opcoes={MES_DATA_BASE} value={a.dtBase} onChange={(v) => atualizarAdmissao('dtBase', v)} />
            <Campo label="CNPJ do sindicato da categoria" obrigatorio value={a.cnpjSindCategProf} onChange={(v) => atualizarAdmissao('cnpjSindCategProf', v)} />
          </Fieldset>
        ) : (
          <Fieldset titulo="Regime estatutário (infoEstatutario)">
            <CampoSelect label="Tipo de provimento" obrigatorio opcoes={TP_PROVIMENTO} value={a.estatutario.tpProv} onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'tpProv', v)} />
            <Campo label="Data de exercício" obrigatorio placeholder="dd/mm/aaaa" value={a.estatutario.dataExercicio} onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'dataExercicio', v)} />
            {a.tpRegPrev === '2' ? (
              <>
                <CampoSelect
                  label="Indicador de teto do RGPS"
                  obrigatorio
                  opcoes={SIM_NAO}
                  value={a.estatutario.indTetoRGPS}
                  onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'indTetoRGPS', v)}
                />
                <CampoSelect label="Tipo de plano de RP" opcoes={TP_PLANO_RP} value={a.estatutario.tpPlanRP} onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'tpPlanRP', v)} />
                <CampoSelect label="Indicador de abono permanência" opcoes={SIM_NAO} value={a.estatutario.indAbonoPerm} onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'indAbonoPerm', v)} />
                <Campo label="Data de início do abono" placeholder="dd/mm/aaaa" value={a.estatutario.dataInicioAbono} onChange={(v) => atualizarAdmissaoAninhado('estatutario', 'dataInicioAbono', v)} />
              </>
            ) : null}
          </Fieldset>
        )}

        {/* FGTS e aprendiz (celetista) */}
        {!estatutaria ? (
          <>
            <ToggleGrupo titulo="Opção pelo FGTS" ativo={form.incluiFgts} onToggle={(v) => atualizarToggle('incluiFgts', v)}>
              <Fieldset titulo="FGTS">
                <Campo label="Data de opção pelo FGTS" placeholder="dd/mm/aaaa" value={a.fgts.dataOpcao} onChange={(v) => atualizarAdmissaoAninhado('fgts', 'dataOpcao', v)} />
              </Fieldset>
            </ToggleGrupo>

            <ToggleGrupo titulo="Aprendiz" ativo={form.incluiAprendiz} onToggle={(v) => atualizarToggle('incluiAprendiz', v)}>
              <Fieldset titulo="Aprendiz">
                <CampoSelect label="Indicador de aprendiz" obrigatorio opcoes={IND_APRENDIZ} value={a.aprendiz.indAprend} onChange={(v) => atualizarAdmissaoAninhado('aprendiz', 'indAprend', v)} />
                <Campo label="CNPJ da entidade qualificadora" value={a.aprendiz.cnpjEntQual} onChange={(v) => atualizarAdmissaoAninhado('aprendiz', 'cnpjEntQual', v)} />
                <CampoSelect label="Tipo de inscrição (prática)" opcoes={TP_INSC} value={a.aprendiz.tpInsc} onChange={(v) => atualizarAdmissaoAninhado('aprendiz', 'tpInsc', v)} />
                <Campo label="Número de inscrição (prática)" value={a.aprendiz.nrInsc} onChange={(v) => atualizarAdmissaoAninhado('aprendiz', 'nrInsc', v)} />
                <Campo label="CNPJ do estabelecimento de prática" value={a.aprendiz.cnpjPrat} onChange={(v) => atualizarAdmissaoAninhado('aprendiz', 'cnpjPrat', v)} />
              </Fieldset>
            </ToggleGrupo>
          </>
        ) : null}

        {/* infoContrato */}
        <Fieldset titulo="Cargo">
          <Campo label="Nome do cargo" obrigatorio value={a.cargo.nome} onChange={(v) => atualizarAdmissaoAninhado('cargo', 'nome', v)} />
          <Campo label="CBO do cargo" obrigatorio value={a.cargo.cbo} onChange={(v) => atualizarAdmissaoAninhado('cargo', 'cbo', v)} />
          <Campo label="Data de ingresso no cargo" placeholder="dd/mm/aaaa" value={a.cargo.dataIngresso} onChange={(v) => atualizarAdmissaoAninhado('cargo', 'dataIngresso', v)} />
        </Fieldset>

        <ToggleGrupo titulo="Função" ativo={form.incluiFuncao} onToggle={(v) => atualizarToggle('incluiFuncao', v)}>
          <Fieldset titulo="Função">
            <Campo label="Nome da função" obrigatorio value={a.funcao.nome} onChange={(v) => atualizarAdmissaoAninhado('funcao', 'nome', v)} />
            <Campo label="CBO da função" obrigatorio value={a.funcao.cbo} onChange={(v) => atualizarAdmissaoAninhado('funcao', 'cbo', v)} />
          </Fieldset>
        </ToggleGrupo>

        {/* Remuneração e duração só existem para o regime celetista — o gerador
            rejeita esses grupos quando a categoria é estatutária (tpRegTrab=2). */}
        {!estatutaria ? (
          <>
            <Fieldset titulo="Remuneração">
              <Campo label="Salário fixo" obrigatorio placeholder="Ex.: 2500,00" value={a.remuneracao.valorSalarioFixo} onChange={(v) => atualizarAdmissaoAninhado('remuneracao', 'valorSalarioFixo', v)} />
              <CampoSelect label="Unidade do salário fixo" obrigatorio opcoes={UNIDADE_SALARIO} value={a.remuneracao.unidadeSalarioFixo} onChange={(v) => atualizarAdmissaoAninhado('remuneracao', 'unidadeSalarioFixo', v)} />
              <Campo label="Descrição do salário variável" value={a.remuneracao.descricaoSalarioVariavel} onChange={(v) => atualizarAdmissaoAninhado('remuneracao', 'descricaoSalarioVariavel', v)} />
            </Fieldset>

            <Fieldset titulo="Duração do contrato">
              <CampoSelect
                label="Tipo de contrato"
                obrigatorio
                opcoes={TP_CONTRATO}
                value={a.duracao.tpContr}
                onChange={(v) => {
                  atualizarAdmissaoAninhado('duracao', 'tpContr', v);
                  if (v === '1') {
                    // prazo indeterminado não tem campos de prazo determinado — limpa pra não sujar o payload
                    atualizarAdmissaoAninhado('duracao', 'dataTermino', '');
                    atualizarAdmissaoAninhado('duracao', 'clausulaAssecuratoria', '');
                    atualizarAdmissaoAninhado('duracao', 'objetoDeterminante', '');
                  }
                }}
              />
              {a.duracao.tpContr !== '1' ? (
                <>
                  <Campo label="Data de término" placeholder="dd/mm/aaaa" value={a.duracao.dataTermino} onChange={(v) => atualizarAdmissaoAninhado('duracao', 'dataTermino', v)} />
                  <CampoSelect label="Cláusula assecuratória" opcoes={SIM_NAO} value={a.duracao.clausulaAssecuratoria} onChange={(v) => atualizarAdmissaoAninhado('duracao', 'clausulaAssecuratoria', v)} />
                  <Campo label="Objeto determinante (contrato por obra)" value={a.duracao.objetoDeterminante} onChange={(v) => atualizarAdmissaoAninhado('duracao', 'objetoDeterminante', v)} />
                </>
              ) : null}
            </Fieldset>
          </>
        ) : null}

        <Fieldset titulo="Local de trabalho">
          <CampoSelect label="Tipo de inscrição" obrigatorio opcoes={TP_INSC} value={a.localTrabalho.tpInsc} onChange={(v) => atualizarAdmissaoAninhado('localTrabalho', 'tpInsc', v)} />
          <Campo label="Número de inscrição" obrigatorio value={a.localTrabalho.nrInsc} onChange={(v) => atualizarAdmissaoAninhado('localTrabalho', 'nrInsc', v)} />
          <Campo label="Descrição complementar" value={a.localTrabalho.descricaoComplementar} onChange={(v) => atualizarAdmissaoAninhado('localTrabalho', 'descricaoComplementar', v)} />
        </Fieldset>

        <Fieldset titulo="Horário contratual">
          <Campo label="Quantidade de horas semanais" obrigatorio={a.codCateg !== '111'} value={a.horContratual.qtdHrsSem} onChange={(v) => atualizarAdmissaoAninhado('horContratual', 'qtdHrsSem', v)} />
          <CampoSelect label="Tipo de jornada" obrigatorio opcoes={jornadasNaData(dataParaIso(a.dataAdmissao), a.horContratual.tpJornada)} value={a.horContratual.tpJornada} onChange={(v) => atualizarAdmissaoAninhado('horContratual', 'tpJornada', v)} />
          <CampoSelect label="Tempo parcial" obrigatorio opcoes={TMP_PARCIAL} value={a.horContratual.tmpParc} onChange={(v) => atualizarAdmissaoAninhado('horContratual', 'tmpParc', v)} />
          <CampoSelect label="Trabalho noturno" obrigatorio={a.codCateg !== '111'} opcoes={SIM_NAO} value={a.horContratual.horarioNoturno} onChange={(v) => atualizarAdmissaoAninhado('horContratual', 'horarioNoturno', v)} />
          <Campo label="Descrição da jornada" obrigatorio value={a.horContratual.descricaoJornada} onChange={(v) => atualizarAdmissaoAninhado('horContratual', 'descricaoJornada', v)} className="lg:col-span-2" />
        </Fieldset>

        <div className="rounded-lg border border-zinc-200 p-4">
          <label className="space-y-1.5">
            <span className="block text-sm font-semibold text-zinc-800">Observações do contrato</span>
            <span className="block text-xs text-zinc-500">Uma observação por linha.</span>
            <textarea
              rows={3}
              value={a.observacoesContrato}
              onChange={(evento) => atualizarAdmissao('observacoesContrato', evento.target.value)}
              className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
            />
          </label>
        </div>

        {/* Afastamento / desligamento */}
        <ToggleGrupo titulo="Afastamento" ativo={form.incluiAfastamento} onToggle={(v) => atualizarToggle('incluiAfastamento', v)}>
          <Fieldset titulo="Afastamento">
            <Campo label="Data de início" obrigatorio placeholder="dd/mm/aaaa" value={a.afastamento.dataInicio} onChange={(v) => atualizarAdmissaoAninhado('afastamento', 'dataInicio', v)} />
            <CampoSelect label="Motivo" obrigatorio opcoes={MOTIVOS_AFASTAMENTO} value={a.afastamento.codMotivo} onChange={(v) => atualizarAdmissaoAninhado('afastamento', 'codMotivo', v)} />
          </Fieldset>
        </ToggleGrupo>

        <ToggleGrupo titulo="Desligamento" ativo={form.incluiDesligamento} onToggle={(v) => atualizarToggle('incluiDesligamento', v)}>
          <Fieldset titulo="Desligamento">
            <Campo label="Data" obrigatorio placeholder="dd/mm/aaaa" value={a.desligamento.data} onChange={(v) => atualizarAdmissaoAninhado('desligamento', 'data', v)} />
            <CampoSelect label="Motivo" obrigatorio opcoes={MOTIVOS_DESLIGAMENTO} value={a.desligamento.motivo} onChange={(v) => atualizarAdmissaoAninhado('desligamento', 'motivo', v)} />
          </Fieldset>
        </ToggleGrupo>
    </>
  );
}
