import { useRef, useState } from 'react';
import Spinner from '../../../../components/ui/Spinner';
import { ehErroDeRede, obterMensagemErro } from '../../../../lib/erros';
import { buscarEventoEsocial, transmitirEventoEsocial } from '../../../../services/esocial.service';

const LIMITE_BYTES = 512 * 1024;

// O ambiente é decidido na geração do XML; a tela só mostra o que está nele.
function lerAmbiente(xml) {
  const tpAmb = /<tpAmb>(\d)<\/tpAmb>/.exec(xml || '')?.[1];
  if (tpAmb === '1') return { nome: 'Produção', detalhe: 'O envio tem efeito legal.', producao: true };
  if (tpAmb === '2') return { nome: 'Produção restrita (testes)', detalhe: 'O envio não tem efeito legal.' };
  return null;
}

function problemaNoArquivo(arquivo) {
  if (!arquivo) return 'Escolha o arquivo do certificado.';
  if (!/\.(pfx|p12)$/i.test(arquivo.name)) return 'O certificado precisa ser um arquivo .pfx ou .p12.';
  if (arquivo.size > LIMITE_BYTES) return 'O certificado passa do limite de 512 KB.';
  return '';
}

// Nestes casos o governo pode ter recebido o evento mesmo sem a resposta ter chegado.
function envioIncerto(error) {
  return (
    ehErroDeRede(error) ||
    error?.response?.status === 500 ||
    error?.response?.status === 504 ||
    error?.response?.data?.codigo === 'TRANSMISSAO_FALHOU'
  );
}

/** Envio de um evento aprovado. O certificado e a senha só existem durante a requisição. */
export default function Transmissao({ evento, enviando, setEnviando, onAtualizado }) {
  const arquivoRef = useRef(null);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(null);
  const ambiente = lerAmbiente(evento.xml_gerado);

  async function handleTransmitir(submit) {
    submit.preventDefault();
    if (enviando) return;
    const certificado = arquivoRef.current?.files?.[0];
    const problema = problemaNoArquivo(certificado) || (senha ? '' : 'Informe a senha do certificado.');
    if (problema) {
      setErro({ mensagem: problema });
      return;
    }

    setErro(null);
    setEnviando(true);
    try {
      onAtualizado(await transmitirEventoEsocial(evento.id, { certificado, senha }));
    } catch (error) {
      setErro({
        mensagem: obterMensagemErro(error, 'Não foi possível transmitir o evento.'),
        incerto: envioIncerto(error),
      });
      try {
        onAtualizado(await buscarEventoEsocial(evento.id));
      } catch {
        // Fica o erro da transmissão, que é o que importa aqui.
      }
    } finally {
      setSenha('');
      if (arquivoRef.current) arquivoRef.current.value = '';
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-4">
      {evento.status === 'aprovado' ? (
        <form onSubmit={handleTransmitir} className="rounded-lg border border-zinc-200 p-4" noValidate>
          <p className="text-sm font-semibold text-zinc-800">Transmitir ao eSocial</p>
          <p className="mt-1 text-xs text-zinc-500">
            O certificado e a senha são usados só neste envio e não ficam guardados.
          </p>
          {ambiente ? (
            <p
              className={`mt-3 rounded-md px-3 py-2 text-sm ring-1 ${
                ambiente.producao
                  ? 'bg-rose-50 text-rose-800 ring-rose-200'
                  : 'bg-sky-50 text-sky-900 ring-sky-200'
              }`}
            >
              Ambiente: <strong>{ambiente.nome}</strong>. {ambiente.detalhe}
            </p>
          ) : null}
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-zinc-700">Certificado A1 (.pfx ou .p12)</span>
              <input
                ref={arquivoRef}
                type="file"
                accept=".pfx,.p12"
                disabled={enviando}
                className="block w-full text-sm text-zinc-700"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-zinc-700">Senha do certificado</span>
              <input
                type="password"
                autoComplete="off"
                value={senha}
                disabled={enviando}
                onChange={(mudanca) => setSenha(mudanca.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={enviando}
            className="mt-4 inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enviando ? <Spinner cor="claro" /> : null}
            {enviando ? 'Transmitindo...' : 'Transmitir'}
          </button>
        </form>
      ) : null}

      {erro ? (
        <div role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-200">
          <p className="font-medium">{erro.mensagem}</p>
          {erro.incerto ? (
            <p className="mt-1">
              O eSocial pode ter recebido o evento mesmo assim. Confira no portal do eSocial antes de
              transmitir de novo, para não enviar em dobro.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
