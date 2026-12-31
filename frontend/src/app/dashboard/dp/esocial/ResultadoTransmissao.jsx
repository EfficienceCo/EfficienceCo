// O que o eSocial respondeu: recibo, rejeição ou processamento pendente.
export default function ResultadoTransmissao({ evento }) {
  if (evento.status === 'transmitido' || evento.status === 'aceito') {
    return (
      <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <p className="font-semibold">Evento recebido pelo eSocial</p>
        <p className="mt-1">
          Recibo: <span className="font-mono">{evento.numero_recibo || 'não informado'}</span>
        </p>
      </div>
    );
  }

  if (evento.status === 'rejeitado') {
    return (
      <div role="status" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p className="font-semibold">Evento rejeitado pelo eSocial</p>
        <p className="mt-1 whitespace-pre-line">{evento.erro_rejeicao || 'O motivo não foi informado.'}</p>
        <p className="mt-2">Para corrigir, crie um novo evento com os dados certos.</p>
      </div>
    );
  }

  if (evento.status === 'transmitindo') {
    return (
      <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-semibold">O eSocial ainda não informou o resultado</p>
        {evento.protocoloEnvio ? (
          <p className="mt-1">
            Anote o protocolo, porque ele não fica guardado no sistema:{' '}
            <span className="font-mono font-semibold">{evento.protocoloEnvio}</span>
          </p>
        ) : null}
        <p className="mt-1">Consulte o resultado no portal do eSocial. Não envie o evento de novo.</p>
      </div>
    );
  }

  return null;
}
