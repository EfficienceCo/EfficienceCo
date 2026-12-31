import {
  CATEGORIAS_REMUNERACAO,
  GRAU_EXPOSICAO,
  IND_APURACAO,
  IND_SIMPLES,
  NAT_ATIVIDADE,
} from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset, ligarCampos } from './campos';
import { AjudaRubricas, CamposEstabelecimento, DiasTrabalhados, Grade, Lista, Rubricas } from './demonstrativos';
import { novoIdentificador } from './eventos/demonstrativos';
import {
  camposDaCategoria,
  camposVisiveis,
  competenciaIso,
  novaRemuneracao,
  novoDemonstrativo,
  novoEstabelecimento,
  rotulo,
} from './eventos/s1200';
import FieldsetVinculo from './FieldsetVinculo';

export default function FormularioS1200(props) {
  const { form, setForm } = props;
  const campo = ligarCampos({ ...props, rotulo });
  const visivel = camposVisiveis(form);

  return (
    <>
      <FieldsetVinculo
        campo={campo}
        titulo="Trabalhador"
        descricao="Um evento por trabalhador e competência, com tudo o que ele recebeu nela."
        comMatricula={false}
      >
        <CampoSelect
          {...campo('indApuracao')}
          onChange={(indApuracao) =>
            // "03/2026" não serve para o 13º, nem "2026" para o mês.
            setForm((atual) => ({ ...atual, indApuracao: indApuracao || '1', perApur: '' }))
          }
          obrigatorio
          opcoes={IND_APURACAO}
        />
        <Campo {...campo('perApur')} obrigatorio placeholder={visivel.mensal ? 'mm/aaaa' : 'aaaa'} />
      </FieldsetVinculo>

      <div className="rounded-lg border border-zinc-200 p-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
          <input
            type="checkbox"
            checked={form.semCadastro}
            onChange={(evento) => campo('semCadastro').onChange(evento.target.checked)}
            className="h-4 w-4 shrink-0 rounded border-zinc-300"
          />
          O trabalhador não tem admissão (S-2200) nem início sem vínculo (S-2300) no eSocial
        </label>
        <p className="mt-1 text-xs text-zinc-500">É o caso do autônomo, por exemplo.</p>
        {form.semCadastro ? (
          <div className="mt-3">
            <Grade>
              <Campo {...campo('nome')} obrigatorio />
              <Campo {...campo('dataNascimento')} obrigatorio placeholder="dd/mm/aaaa" />
            </Grade>
          </div>
        ) : null}
      </div>

      {visivel.intermitente ? (
        <DiasTrabalhados campo={campo} form={form} mes={competenciaIso(form)} />
      ) : null}

      <Fieldset titulo="Demonstrativos de pagamento">
        <div className="space-y-3 sm:col-span-2 lg:col-span-3">
          <AjudaRubricas />
          <Lista
            campo={campo}
            caminho="demonstrativos"
            nome="Demonstrativo"
            novo={(itens) => novoDemonstrativo(novoIdentificador(itens, 'FOLHA'))}
            maximo={999}
          >
            {(demonstrativo, { codCateg }) => {
              const pede = camposDaCategoria(codCateg, form);
              return (
                <>
                  <Grade>
                    <Campo
                      {...campo(`${demonstrativo}.ideDmDev`, 'Identificador')}
                      obrigatorio
                      ajuda="Não pode repetir na mesma competência."
                    />
                    <CampoSelect
                      {...campo(`${demonstrativo}.codCateg`, 'Categoria do trabalhador')}
                      obrigatorio
                      opcoes={CATEGORIAS_REMUNERACAO}
                      ajuda="Servidor de regime próprio não usa este evento, e sim o S-1202."
                      className="lg:col-span-2"
                    />
                    {pede.ocupacao ? <Ocupacao campo={campo} base={demonstrativo} pede={pede} /> : null}
                  </Grade>
                  <Lista
                    campo={campo}
                    caminho={`${demonstrativo}.estabelecimentos`}
                    nome="Estabelecimento"
                    novo={novoEstabelecimento}
                    maximo={500}
                  >
                    {(estabelecimento) => (
                      <>
                        <Grade>
                          <CamposEstabelecimento campo={campo} base={estabelecimento} />
                          {pede.diasAvulso ? (
                            <Campo {...campo(`${estabelecimento}.qtdDiasAvulso`, 'Dias trabalhados')} obrigatorio />
                          ) : null}
                        </Grade>
                        <Lista
                          campo={campo}
                          caminho={`${estabelecimento}.remuneracoes`}
                          nome="Remuneração"
                          novo={novaRemuneracao}
                          maximo={8}
                        >
                          {(remuneracao) => (
                            <>
                              <Grade>
                                {pede.matricula ? (
                                  <Campo
                                    {...campo(`${remuneracao}.matricula`, 'Matrícula')}
                                    obrigatorio={pede.comVinculo}
                                  />
                                ) : null}
                                {pede.grauExposicao ? (
                                  <CampoSelect
                                    {...campo(`${remuneracao}.grauExp`, 'Grau de exposição a agentes nocivos')}
                                    obrigatorio={pede.grauObrigatorio}
                                    opcoes={GRAU_EXPOSICAO}
                                  />
                                ) : null}
                                <CampoSelect
                                  {...campo(`${remuneracao}.indSimples`, 'Contribuição no Simples Nacional')}
                                  opcoes={IND_SIMPLES}
                                  placeholder="Não se aplica"
                                  ajuda="Só para empresa do Simples com atividades nos dois regimes."
                                />
                              </Grade>
                              <Rubricas campo={campo} base={remuneracao} comApuracaoIR={visivel.apuracaoIR} />
                            </>
                          )}
                        </Lista>
                      </>
                    )}
                  </Lista>
                </>
              );
            }}
          </Lista>
        </div>
      </Fieldset>
    </>
  );
}

function Ocupacao({ campo, base, pede }) {
  const natureza = campo(`${base}.infoComplCont.natAtividade`, 'Natureza da atividade');
  return (
    <>
      <Campo {...campo(`${base}.infoComplCont.codCBO`, 'CBO')} obrigatorio={pede.ocupacaoObrigatoria} placeholder="6 dígitos" />
      <CampoSelect {...natureza} opcoes={NAT_ATIVIDADE} ajuda="Só para agroindústria e produtor rural." />
      {pede.diasTrabalhados && natureza.value === '2' ? (
        <Campo
          {...campo(`${base}.infoComplCont.qtdDiasTrab`, 'Dias trabalhados')}
          ajuda="Só quando o contratante é segurado especial."
        />
      ) : null}
    </>
  );
}
