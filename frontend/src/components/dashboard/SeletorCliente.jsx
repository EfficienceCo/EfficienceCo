'use client';

import { useCallback, useEffect, useState } from 'react';
import ErroComRetentativa from '../ui/ErroComRetentativa';
import { listarClientes } from '../../services/clientes.service';
import { obterMensagemErro } from '../../app/dashboard/contabil/conciliacao/mensagens-conciliacao';

// Só para admin_efficience: os demais perfis já têm o cliente no token.
export default function SeletorCliente({ valor, onChange }) {
  const [clientes, setClientes] = useState([]);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    setErro('');
    try {
      setClientes(await listarClientes());
    } catch (error) {
      setErro(obterMensagemErro(error, 'Não foi possível carregar os clientes.'));
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  return (
    <>
      <label className="block max-w-sm space-y-2">
        <span className="text-sm font-medium text-zinc-700">Cliente</span>
        <select
          value={valor}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
        >
          <option value="">Selecione um cliente</option>
          {clientes.map((cliente) => (
            <option key={cliente.id} value={cliente.id}>
              {cliente.nome}
            </option>
          ))}
        </select>
      </label>
      {erro ? <ErroComRetentativa mensagem={erro} onTentarDeNovo={carregar} className="" /> : null}
    </>
  );
}
