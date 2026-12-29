import api from './api';
import { montarParams } from './params.util';

export async function listarLancamentos({ clienteId, mes, ano } = {}) {
  const response = await api.get('/lancamentos-fiscais', {
    params: montarParams({ clienteId, mes, ano }),
  });

  return response.data;
}

export async function buscarResumoFiscal({ clienteId, mes, ano } = {}) {
  const response = await api.get('/lancamentos-fiscais/resumo', {
    params: montarParams({ clienteId, mes, ano }),
  });

  return response.data;
}
