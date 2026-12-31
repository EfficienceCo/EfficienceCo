import { PAISES } from '../../../../lib/esocial-paises';
import {
  CONDICAO_INGRESSO,
  ESTADO_CIVIL,
  SIM_NAO,
  TEMPO_RESIDENCIA,
  TP_REG_PREV,
  TP_REG_TRAB,
} from '../../../../lib/esocial-tabelas';
import { Aviso, CamposEndereco, CamposPessoais, SecaoContato, SecaoDependentes } from './blocos';
import { Campo, CampoSelect, Fieldset, ToggleGrupo, ligarCampos } from './campos';
import { DEPENDENTE_VAZIO } from './eventos/blocos';
import { DEFICIENCIAS, camposVisiveis, rotulo } from './eventos/s2205';
import FieldsetVinculo from './FieldsetVinculo';

export default function FormularioS2205(props) {
  const { form, setForm } = props;
  const campo = ligarCampos({ ...props, rotulo });
  const pessoal = ligarCampos({ ...props, rotulo, raiz: 'funcionario' });
  const alternar = (nome) => (valor) => setForm((atual) => ({ ...atual, [nome]: valor }));
  const { dependentes } = form.funcionario;
  const { onChange: alterarDependentes } = pessoal('dependentes');
  const visivel = camposVisiveis(form);

  return (
    <>
      <Aviso>
        Este evento substitui todo o cadastro do trabalhador no eSocial. Mude o que mudou e confira o
        resto: dependente, contato ou deficiência que não estiver aqui deixa de constar.
      </Aviso>

      <FieldsetVinculo campo={campo} comMatricula={false}>
        <CampoSelect {...campo('tpRegTrab')} obrigatorio opcoes={TP_REG_TRAB} />
        <CampoSelect {...campo('tpRegPrev')} obrigatorio opcoes={TP_REG_PREV} />
      </FieldsetVinculo>

      <Fieldset titulo="Dados pessoais">
        <Campo {...campo('dataAlteracao')} obrigatorio placeholder="dd/mm/aaaa" />
        <CamposPessoais campo={pessoal} />
        <CampoSelect {...pessoal('estadoCivil')} opcoes={ESTADO_CIVIL} />
        <CampoSelect {...pessoal('paisNacionalidade')} opcoes={PAISES} placeholder="105 — Brasil" />
      </Fieldset>

      {visivel.imigrante ? (
        <Fieldset titulo="Trabalhador estrangeiro">
          <CampoSelect
            {...pessoal('imigrante.condicaoIngresso', 'Condição de ingresso')}
            obrigatorio
            opcoes={CONDICAO_INGRESSO}
            className="lg:col-span-2"
          />
          <CampoSelect
            {...pessoal('imigrante.tempoResidencia', 'Tempo de residência')}
            opcoes={TEMPO_RESIDENCIA}
            ajuda="Obrigatório para quem foi admitido a partir de 19/07/2021."
          />
        </Fieldset>
      ) : null}

      <Fieldset titulo="Endereço">
        <CamposEndereco campo={pessoal} />
      </Fieldset>

      {!visivel.militar ? (
        <SecaoContato campo={pessoal} ativo={form.incluiContato} onToggle={alternar('incluiContato')} />
      ) : null}

      <SecaoDependentes
        campo={pessoal}
        dependentes={dependentes}
        comSexo={form.tpRegPrev === '2'}
        onAdicionar={() => alterarDependentes([...dependentes, DEPENDENTE_VAZIO])}
        onRemover={(indice) => alterarDependentes(dependentes.filter((_, i) => i !== indice))}
      />

      {!visivel.militar ? (
        <ToggleGrupo titulo="Deficiência" ativo={form.incluiDeficiencia} onToggle={alternar('incluiDeficiencia')}>
          <Fieldset
            titulo="Pessoa com deficiência"
            descricao="Se uma deficiência já informada deixou de existir, mantenha o grupo e marque Não."
          >
            {Object.entries(DEFICIENCIAS).map(([nome, label]) => (
              <CampoSelect key={nome} {...pessoal(`deficiencia.${nome}`, label)} obrigatorio opcoes={SIM_NAO} />
            ))}
            {visivel.cota ? (
              <CampoSelect {...pessoal('deficiencia.cota', 'Conta para a cota')} obrigatorio opcoes={SIM_NAO} />
            ) : null}
            <Campo
              {...pessoal('deficiencia.observacao', 'Observação')}
              ajuda="Não informe CID, diagnóstico nem outro dado de saúde."
              className="sm:col-span-2"
            />
          </Fieldset>
        </ToggleGrupo>
      ) : null}
    </>
  );
}
