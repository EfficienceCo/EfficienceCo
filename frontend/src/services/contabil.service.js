// Plano de contas e balancete (#817). GET usa clienteId na query; POST usa cliente_id no body.
import api from './api';
import { converterBlobDeErroParaJson } from './http-erro.util';
import { obterNomeArquivoDownload } from './http-header.util';

export async function listarPlanoContas(clienteId) {
  const response = await api.get('/plano-contas', { params: { clienteId } });
  return response.data;
}

export async function aplicarPlanoPadrao(clienteId) {
  const response = await api.post('/plano-contas/padrao', { cliente_id: clienteId });
  return response.data;
}

export async function criarConta({ clienteId, codigo, nome, analitica }) {
  const response = await api.post('/plano-contas', { cliente_id: clienteId, codigo, nome, analitica });
  return response.data;
}

export async function listarBalancetes(clienteId) {
  const response = await api.get('/balancetes', { params: { clienteId } });
  return response.data;
}

export async function gerarBalancete({ clienteId, mes, ano, percentualVariacao }) {
  const response = await api.post('/balancetes', {
    cliente_id: clienteId,
    mes,
    ano,
    percentual_variacao: percentualVariacao,
  });
  return response.data;
}

export async function buscarBalancete(id) {
  const response = await api.get(`/balancetes/${id}`);
  return response.data;
}

export async function baixarBalancetePDF(id) {
  try {
    const response = await api.get(`/balancetes/${id}/pdf`, { responseType: 'blob' });
    return { blob: response.data, nomeArquivo: obterNomeArquivoDownload(response.headers) };
  } catch (error) {
    throw await converterBlobDeErroParaJson(error);
  }
}

export async function reabrirBalancete(id, motivo) {
  const response = await api.post(`/balancetes/${id}/reabrir`, { motivo });
  return response.data;
}
