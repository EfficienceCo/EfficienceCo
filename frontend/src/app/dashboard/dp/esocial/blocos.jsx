// Seções iguais na admissão (S-2200) e nas alterações (S-2205 e S-2206). `campo` vem de
// ligarCampos e usa os caminhos de eventos/blocos.js.
import {
  GRAU_INSTRUCAO,
  IND_APRENDIZ,
  MES_DATA_BASE,
  NAT_ATIVIDADE,
  RACA_COR,
  SEXO,
  SIM_NAO,
  TMP_PARCIAL,
  TP_CONTRATO,
  TP_DEPENDENTE,
  TP_INSC,
  TP_REG_JOR,
  UFS,
  UNIDADE_SALARIO,
  jornadasNaData,
} from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset, ToggleGrupo } from './campos';
import { partesDoLocal } from './eventos/blocos';

const DATA = 'dd/mm/aaaa';
export const TP_INSC_LOCAL = TP_INSC.filter((tipo) => tipo.value !== '2');
export const TP_INSC_CNPJ_CPF = TP_INSC.filter((tipo) => tipo.value === '1' || tipo.value === '2');

export function Aviso({ children }) {
  return (
    <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">{children}</p>
  );
}

export function CamposEndereco({ campo, base = 'endereco' }) {
  return (
    <>
      <Campo {...campo(`${base}.tipoLogradouro`, 'Tipo de logradouro')} placeholder="R, AV, TV..." />
      <Campo {...campo(`${base}.logradouro`, 'Logradouro')} obrigatorio />
      <Campo {...campo(`${base}.numero`, 'Número')} obrigatorio />
      <Campo {...campo(`${base}.complemento`, 'Complemento')} />
      <Campo {...campo(`${base}.bairro`, 'Bairro')} />
      <Campo {...campo(`${base}.cep`, 'CEP')} obrigatorio placeholder="8 dígitos" />
      <Campo {...campo(`${base}.codMunicipio`, 'Código do município (IBGE)')} obrigatorio placeholder="7 dígitos" />
      <CampoSelect {...campo(`${base}.uf`, 'UF')} obrigatorio opcoes={UFS} />
    </>
  );
}

export function CamposPessoais({ campo }) {
  return (
    <>
      <Campo {...campo('nome', 'Nome completo')} obrigatorio />
      <Campo {...campo('nomeSocial', 'Nome social')} />
      <CampoSelect {...campo('sexo')} obrigatorio opcoes={SEXO} />
      <CampoSelect {...campo('racaCor')} obrigatorio opcoes={RACA_COR} />
      <CampoSelect {...campo('grauInstr')} obrigatorio opcoes={GRAU_INSTRUCAO} />
    </>
  );
}

export function SecaoContato({ campo, ativo, onToggle }) {
  return (
    <ToggleGrupo titulo="Contato" ativo={ativo} onToggle={onToggle}>
      <Fieldset titulo="Contato">
        <Campo {...campo('contato.telefone', 'Telefone')} placeholder="Somente números" />
        <Campo {...campo('contato.email', 'E-mail')} type="email" />
      </Fieldset>
    </ToggleGrupo>
  );
}

/** `comSexo`: o sexo do dependente só é informado no regime próprio de previdência. */
export function SecaoDependentes({ campo, dependentes, onAdicionar, onRemover, comSexo }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-zinc-800">Dependentes</p>
        <button
          type="button"
          onClick={onAdicionar}
          className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          Adicionar dependente
        </button>
      </div>
      {dependentes.length === 0 ? (
        <p className="mt-2 text-xs text-zinc-500">Nenhum dependente informado.</p>
      ) : (
        <div className="mt-3 space-y-4">
          {dependentes.map((dependente, indice) => {
            const doDependente = (nome, label) => campo(`dependentes.${indice}.${nome}`, label);
            return (
              <div key={indice} className="rounded-md border border-zinc-200 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-zinc-700">Dependente {indice + 1}</p>
                  <button
                    type="button"
                    onClick={() => onRemover(indice)}
                    className="text-xs font-medium text-rose-600 hover:underline"
                  >
                    Remover
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <CampoSelect {...doDependente('tipo', 'Tipo')} obrigatorio opcoes={TP_DEPENDENTE} />
                  <Campo {...doDependente('nome', 'Nome')} obrigatorio />
                  <Campo {...doDependente('dataNascimento', 'Data de nascimento')} obrigatorio placeholder={DATA} />
                  <Campo {...doDependente('cpf', 'CPF')} obrigatorio={dependente.depIRRF === 'S'} />
                  {comSexo ? (
                    <CampoSelect {...doDependente('sexo', 'Sexo')} obrigatorio opcoes={SEXO} />
                  ) : null}
                  <CampoSelect {...doDependente('depIRRF', 'Dependente de IRRF')} obrigatorio opcoes={SIM_NAO} />
                  <CampoSelect {...doDependente('depSF', 'Dependente de salário-família')} obrigatorio opcoes={SIM_NAO} />
                  <CampoSelect {...doDependente('incTrab', 'Incapacidade para o trabalho')} obrigatorio opcoes={SIM_NAO} />
                  {dependente.tipo === '99' ? (
                    <Campo {...doDependente('descricao', 'Descrição')} obrigatorio />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CamposCeletista({ campo }) {
  return (
    <>
      <CampoSelect {...campo('tpRegJor', 'Regime de jornada')} obrigatorio opcoes={TP_REG_JOR} />
      <CampoSelect {...campo('natAtividade', 'Natureza da atividade')} obrigatorio opcoes={NAT_ATIVIDADE} />
      <CampoSelect {...campo('dtBase', 'Mês da data-base')} opcoes={MES_DATA_BASE} />
      <Campo {...campo('cnpjSindCategProf', 'CNPJ do sindicato da categoria')} obrigatorio />
    </>
  );
}

export function SecaoAprendiz({ campo }) {
  const { value: aprendiz } = campo('aprendiz');
  return (
    <Fieldset titulo="Aprendiz">
      <CampoSelect {...campo('aprendiz.indAprend', 'Indicador de aprendiz')} obrigatorio opcoes={IND_APRENDIZ} />
      {aprendiz.indAprend === '1' ? (
        <Campo {...campo('aprendiz.cnpjEntQual', 'CNPJ da entidade qualificadora')} obrigatorio />
      ) : null}
      {aprendiz.indAprend === '2' ? (
        <>
          <CampoSelect
            {...campo('aprendiz.tpInsc', 'Tipo de inscrição (prática)')}
            obrigatorio
            opcoes={TP_INSC_CNPJ_CPF}
          />
          <Campo {...campo('aprendiz.nrInsc', 'Número de inscrição (prática)')} obrigatorio />
        </>
      ) : null}
      <Campo {...campo('aprendiz.cnpjPrat', 'CNPJ do estabelecimento de prática')} />
    </Fieldset>
  );
}

export function SecaoFuncao({ campo, ativo, onToggle }) {
  return (
    <ToggleGrupo titulo="Função" ativo={ativo} onToggle={onToggle}>
      <Fieldset titulo="Função">
        <Campo {...campo('funcao.nome', 'Nome da função')} obrigatorio />
        <Campo {...campo('funcao.cbo', 'CBO da função')} obrigatorio />
      </Fieldset>
    </ToggleGrupo>
  );
}

export function SecaoRemuneracao({ campo }) {
  return (
    <Fieldset titulo="Remuneração">
      <Campo {...campo('remuneracao.valorSalarioFixo', 'Salário fixo')} obrigatorio placeholder="Ex.: 2500,00" />
      <CampoSelect {...campo('remuneracao.unidadeSalarioFixo', 'Unidade do salário fixo')} obrigatorio opcoes={UNIDADE_SALARIO} />
      <Campo {...campo('remuneracao.descricaoSalarioVariavel', 'Descrição do salário variável')} />
    </Fieldset>
  );
}

export function SecaoDuracao({ campo, comClausula = false }) {
  const { value: duracao, onChange: alterarDuracao } = campo('duracao');
  return (
    <Fieldset titulo="Duração do contrato">
      <CampoSelect
        {...campo('duracao.tpContr', 'Tipo de contrato')}
        obrigatorio
        opcoes={TP_CONTRATO}
        onChange={(tpContr) =>
          // Prazo indeterminado não tem os campos de prazo: limpa para não irem no payload.
          alterarDuracao(
            tpContr === '1'
              ? { ...duracao, tpContr, dataTermino: '', clausulaAssecuratoria: '', objetoDeterminante: '' }
              : { ...duracao, tpContr },
          )
        }
      />
      {duracao.tpContr !== '1' ? (
        <>
          <Campo
            {...campo('duracao.dataTermino', 'Data de término')}
            obrigatorio={duracao.tpContr === '2'}
            placeholder={DATA}
          />
          {comClausula ? (
            <CampoSelect
              {...campo('duracao.clausulaAssecuratoria', 'Cláusula assecuratória')}
              obrigatorio
              opcoes={SIM_NAO}
            />
          ) : null}
          {duracao.tpContr === '3' ? (
            <Campo
              {...campo('duracao.objetoDeterminante', 'Objeto determinante (obra, serviço, safra...)')}
              obrigatorio
            />
          ) : null}
        </>
      ) : null}
    </Fieldset>
  );
}

export function SecaoLocal({ campo, codCateg }) {
  const partes = partesDoLocal(codCateg);
  return (
    <>
      {partes.estabelecimento ? (
        <Fieldset titulo="Local de trabalho">
          <CampoSelect {...campo('localTrabalho.tpInsc', 'Tipo de inscrição')} obrigatorio opcoes={TP_INSC_LOCAL} />
          <Campo {...campo('localTrabalho.nrInsc', 'Número de inscrição')} obrigatorio />
          <Campo {...campo('localTrabalho.descricaoComplementar', 'Descrição complementar')} />
        </Fieldset>
      ) : null}
      {partes.endereco ? (
        <Fieldset titulo="Endereço do local de trabalho">
          <CamposEndereco campo={campo} base="localTrabalho.endereco" />
        </Fieldset>
      ) : null}
    </>
  );
}

/** `data`: a de admissão ou de alteração, em ISO, que define as jornadas oferecidas. */
export function SecaoHorario({ campo, codCateg, data, descricao, obrigatorio = true }) {
  const { value: horario } = campo('horContratual');
  const comHoras = obrigatorio && codCateg !== '111';
  return (
    <Fieldset titulo="Horário contratual" descricao={descricao}>
      <Campo {...campo('horContratual.qtdHrsSem', 'Quantidade de horas semanais')} obrigatorio={comHoras} />
      <CampoSelect
        {...campo('horContratual.tpJornada', 'Tipo de jornada')}
        obrigatorio={obrigatorio}
        opcoes={jornadasNaData(data, horario.tpJornada)}
      />
      <CampoSelect {...campo('horContratual.tmpParc', 'Tempo parcial')} obrigatorio={obrigatorio} opcoes={TMP_PARCIAL} />
      <CampoSelect {...campo('horContratual.horarioNoturno', 'Trabalho noturno')} obrigatorio={comHoras} opcoes={SIM_NAO} />
      <Campo {...campo('horContratual.descricaoJornada', 'Descrição da jornada')} obrigatorio={obrigatorio} className="lg:col-span-2" />
    </Fieldset>
  );
}

export function SecaoObservacoes({ campo, caminho = 'observacoesContrato' }) {
  const { label, value, onChange, erro, mostrarErro } = campo(caminho);
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <label className="space-y-1.5">
        <span className="block text-sm font-semibold text-zinc-800">{label}</span>
        <span className="block text-xs text-zinc-500">Uma observação por linha.</span>
        <textarea
          rows={3}
          value={value}
          onChange={(evento) => onChange(evento.target.value)}
          className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
        />
      </label>
      {mostrarErro && erro ? <p className="mt-1 text-xs text-rose-700">{erro}</p> : null}
    </div>
  );
}
