import { useCallback, useRef, useState } from 'react';
import { buscarEventoEsocial, listarEventosEsocial } from '../../../../services/esocial.service';
import { EVENTOS_COM_FORMULARIO } from './eventos';
import { completarVazios, escolherAdmissao, lerVinculo } from './eventos/vinculo';

// Guarda um formulário por evento e funcionário: trocar de evento e voltar não perde o que
// foi digitado, e os dados de uma pessoa nunca aparecem no evento de outra.
export function useFormularios() {
  const [formularios, setFormularios] = useState({});
  const abertos = useRef(new Set());

  const alterar = useCallback((chave, mudar) => {
    setFormularios((todos) => (todos[chave] ? { ...todos, [chave]: mudar(todos[chave]) } : todos));
  }, []);

  /** Abre o formulário; na primeira vez, completa com o cadastro e com o S-2200 aprovado. */
  async function abrir({ chave, tipoEvento, clienteId, funcionario }) {
    if (abertos.current.has(chave)) return;
    abertos.current.add(chave);

    const { formInicial, valoresDoCadastro } = EVENTOS_COM_FORMULARIO[tipoEvento];
    const doCadastro = { cpf: funcionario?.cpf, ...valoresDoCadastro?.(funcionario) };
    const form = funcionario ? completarVazios(formInicial(), doCadastro) : formInicial();
    setFormularios((todos) => ({
      ...todos,
      [chave]: { form, origem: funcionario ? { estado: 'carregando' } : null },
    }));
    if (!funcionario) return;

    try {
      const lista = await listarEventosEsocial({ clienteId, funcionarioId: funcionario.id, limit: 100 });
      const resumo = escolherAdmissao(lista?.data || []);
      const admissao = resumo ? await buscarEventoEsocial(resumo.id) : null;
      alterar(chave, (atual) => ({
        form: completarVazios(atual.form, lerVinculo(funcionario, admissao)),
        origem: admissao
          ? { estado: 'preenchido', em: admissao.aprovado_em || admissao.criado_em }
          : { estado: 'sem-admissao' },
      }));
    } catch {
      // Não impede de seguir: os campos continuam editáveis.
      alterar(chave, (atual) => ({ ...atual, origem: { estado: 'erro' } }));
    }
  }

  const setForm = useCallback(
    (chave, valor) =>
      alterar(chave, (atual) => ({
        ...atual,
        form: typeof valor === 'function' ? valor(atual.form) : valor,
      })),
    [alterar],
  );

  const limpar = useCallback(() => {
    abertos.current.clear();
    setFormularios({});
  }, []);

  return { formularios, abrir, setForm, limpar };
}
