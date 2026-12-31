import { useCallback, useRef, useState } from 'react';
import { buscarEventoEsocial, listarEventosEsocial } from '../../../../services/esocial.service';
import { EVENTOS_COM_FORMULARIO } from './eventos';
import { dadosDasFontes, escolherFontes, mesclar } from './eventos/preenchimento';

// Guarda um formulário por evento e funcionário: trocar de evento e voltar não perde o que
// foi digitado, e os dados de uma pessoa nunca aparecem no evento de outra.
export function useFormularios() {
  const [formularios, setFormularios] = useState({});
  const abertos = useRef(new Set());

  const alterar = useCallback((chave, mudar) => {
    setFormularios((todos) => (todos[chave] ? { ...todos, [chave]: mudar(todos[chave]) } : todos));
  }, []);

  /** Abre o formulário; na primeira vez, preenche com os eventos aprovados e o cadastro. */
  async function abrir({ chave, tipoEvento, clienteId, funcionario }) {
    if (abertos.current.has(chave)) return;
    abertos.current.add(chave);

    const { formInicial, FONTES, preencher } = EVENTOS_COM_FORMULARIO[tipoEvento];
    setFormularios((todos) => ({
      ...todos,
      [chave]: { form: formInicial(), origem: funcionario ? { estado: 'carregando' } : null },
    }));
    if (!funcionario) return;

    let eventos = [];
    let estado = 'pronto';
    try {
      const lista = await listarEventosEsocial({ clienteId, funcionarioId: funcionario.id, limit: 100 });
      const resumos = escolherFontes(lista?.data || [], FONTES);
      eventos = await Promise.all(resumos.map((resumo) => buscarEventoEsocial(resumo.id)));
    } catch {
      estado = 'erro'; // Não impede de seguir: sobra o cadastro, e os campos são editáveis.
    }
    const valores = preencher({ funcionario, ...dadosDasFontes(eventos) });
    alterar(chave, (atual) => ({
      form: mesclar(formInicial(), atual.form, valores),
      origem: { estado, eventos },
    }));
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
