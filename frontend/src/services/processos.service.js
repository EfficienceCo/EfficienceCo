import api from './api';
import { montarParams } from './params.util';

export async function listar({ status, tipo, limit, offset } = {}) {
  const response = await api.get('/processos', {
    params: montarParams({ status, tipo, limit, offset }),
  });

  return response.data;
}

export async function criar(dados) {
  const response = await api.post('/processos', dados);
  return response.data;
}

export async function concluirEtapa(processoId, etapaId, dados = {}) {
  const response = await api.patch(`/processos/${processoId}/etapas/${etapaId}`, dados);
  return response.data;
}

export async function executarAcaoEtapa(processoId, etapaId, dados = {}) {
  const response = await api.post(
    `/processos/${processoId}/etapas/${etapaId}/executar-acao`,
    dados,
  );
  return response.data;
}

export async function expirarExecucaoEtapa(processoId, etapaId, dados = {}) {
  const response = await api.post(
    `/processos/${processoId}/etapas/${etapaId}/expirar-execucao`,
    dados,
  );
  return response.data;
}

export async function listarProcessosEmAndamento({ tipo, limit, offset } = {}) {
  return listar({
    status: 'em_andamento',
    tipo,
    limit,
    offset,
  });
}
