import {
  GRAU_EXPOSICAO,
  IND_REMUN_APOS_DESLIGAMENTO,
  PENSAO_ALIMENTICIA,
  SIM_NAO,
  TP_REG_PREV,
  dataParaIso,
} from '../../../../lib/esocial-tabelas';
import { SecaoObservacoes, TP_INSC_CNPJ_CPF } from './blocos';
import { Campo, CampoSelect, Fieldset, ToggleGrupo, ligarCampos } from './campos';
import { AjudaRubricas, CamposEstabelecimento, DiasTrabalhados, Grade, Lista, Rubricas } from './demonstrativos';
import { novoIdentificador } from './eventos/demonstrativos';
import {
  camposVisiveis,
  motivosDaCategoria,
  novoDemonstrativo,
  novoEstabelecimento,
  rotulo,
} from './eventos/s2299';
import FieldsetVinculo from './FieldsetVinculo';

const DATA = 'dd/mm/aaaa';

export default function FormularioS2299(props) {
  const { form, setForm } = props;
  const campo = ligarCampos({ ...props, rotulo });
  const alternar = (nome) => (valor) => setForm((atual) => ({ ...atual, [nome]: valor }));
  const visivel = camposVisiveis(form);

  return (
    <>
      <FieldsetVinculo campo={campo} comCategoria>
        <CampoSelect {...campo('tpRegPrev')} obrigatorio opcoes={TP_REG_PREV} />
      </FieldsetVinculo>

      <Fieldset titulo="Desligamento">
        <Campo {...campo('data')} obrigatorio placeholder={DATA} />
        <CampoSelect
          {...campo('motivo')}
          obrigatorio
          opcoes={motivosDaCategoria(form.codCateg, form.motivo)}
          className="lg:col-span-2"
        />
        <Campo {...campo('dataAvisoPrevio')} placeholder={DATA} ajuda="Dia em que o aviso foi dado, se houve." />
        <CampoSelect {...campo('indPagtoAPI')} obrigatorio opcoes={SIM_NAO} />
        {visivel.projecaoAviso ? (
          <Campo {...campo('dataProjFimAPI')} obrigatorio placeholder={DATA} />
        ) : null}
        {visivel.pdv ? <CampoSelect {...campo('indPDV')} opcoes={SIM_NAO} placeholder="Não" /> : null}
        <Campo
          {...campo('nrProcTrab')}
          placeholder="20 dígitos"
          ajuda="Só se o desligamento veio de decisão judicial."
        />
      </Fieldset>

      {visivel.pensao ? (
        <Fieldset titulo="Pensão alimentícia">
          <CampoSelect {...campo('pensaoTipo')} obrigatorio opcoes={PENSAO_ALIMENTICIA} />
          {visivel.pensaoPercentual ? (
            <Campo {...campo('pensaoPercentual')} obrigatorio placeholder="Ex.: 30" />
          ) : null}
          {visivel.pensaoValor ? <Campo {...campo('pensaoValor')} obrigatorio placeholder="Ex.: 850,00" /> : null}
        </Fieldset>
      ) : null}

      {visivel.sucessora ? (
        <Fieldset titulo="Empresa sucessora">
          <CampoSelect {...campo('sucessoraTpInsc')} obrigatorio opcoes={TP_INSC_CNPJ_CPF} />
          <Campo {...campo('sucessoraNrInsc')} obrigatorio />
        </Fieldset>
      ) : null}
      {visivel.substituto ? (
        <Fieldset titulo="Novo empregador doméstico">
          <Campo {...campo('substitutoCpf')} obrigatorio />
          <Campo {...campo('substitutoNascimento')} obrigatorio placeholder={DATA} />
        </Fieldset>
      ) : null}
      {visivel.novoCpf ? (
        <Fieldset titulo="Mudança de CPF">
          <Campo {...campo('novoCpf')} obrigatorio />
        </Fieldset>
      ) : null}

      {visivel.intermitente ? (
        <DiasTrabalhados campo={campo} form={form} mes={dataParaIso(form.data).slice(0, 7)} />
      ) : null}

      {visivel.podeTerVerbas ? (
        <ToggleGrupo titulo="Verbas rescisórias" ativo={form.incluiVerbas} onToggle={alternar('incluiVerbas')}>
          <div className="space-y-3">
            <AjudaRubricas />
            <Lista
              campo={campo}
              caminho="demonstrativos"
              nome="Demonstrativo"
              novo={(itens) => novoDemonstrativo(novoIdentificador(itens, 'RESCISAO'))}
              maximo={50}
            >
              {(demonstrativo) => (
                <>
                  <Grade>
                    <Campo
                      {...campo(`${demonstrativo}.ideDmDev`, 'Identificador')}
                      obrigatorio
                      ajuda="Não pode repetir na mesma competência, nem na folha do mês."
                    />
                  </Grade>
                  <Lista
                    campo={campo}
                    caminho={`${demonstrativo}.estabelecimentos`}
                    nome="Estabelecimento"
                    novo={novoEstabelecimento}
                    maximo={24}
                  >
                    {(estabelecimento) => (
                      <>
                        <Grade>
                          <CamposEstabelecimento campo={campo} base={estabelecimento} />
                          {visivel.grauExposicao ? (
                            <CampoSelect
                              {...campo(`${estabelecimento}.grauExp`, 'Grau de exposição a agentes nocivos')}
                              obrigatorio
                              opcoes={GRAU_EXPOSICAO}
                            />
                          ) : null}
                        </Grade>
                        <Rubricas campo={campo} base={estabelecimento} comApuracaoIR={visivel.apuracaoIR} />
                      </>
                    )}
                  </Lista>
                </>
              )}
            </Lista>
          </div>
        </ToggleGrupo>
      ) : null}

      <ToggleGrupo
        titulo="Remuneração após o desligamento"
        ativo={form.incluiRemunApos}
        onToggle={alternar('incluiRemunApos')}
      >
        <Fieldset titulo="Remuneração após o desligamento">
          <CampoSelect
            {...campo('indRemun')}
            obrigatorio
            opcoes={IND_REMUN_APOS_DESLIGAMENTO}
            className="lg:col-span-2"
          />
          <Campo
            {...campo('dataFimRemun')}
            obrigatorio
            placeholder={DATA}
            ajuda="Fim da quarentena ou, nos outros casos, o último dia trabalhado."
          />
        </Fieldset>
      </ToggleGrupo>

      <SecaoObservacoes campo={campo} caminho="observacoes" />
    </>
  );
}
