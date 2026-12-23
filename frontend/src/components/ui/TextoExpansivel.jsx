'use client';

import { useEffect, useId, useRef, useState } from 'react';

// Um único ResizeObserver para todos os textos da tela: uma lista pode ter
// centenas de linhas, e cada uma aparece duas vezes (card e tabela).
const callbacks = new WeakMap();
let observer = null;

function observar(elemento, callback) {
  if (typeof ResizeObserver === 'undefined') {
    callback();
    return () => {};
  }

  if (!observer) {
    observer = new ResizeObserver((entradas) => {
      entradas.forEach((entrada) => callbacks.get(entrada.target)?.());
    });
  }

  callbacks.set(elemento, callback);
  observer.observe(elemento);

  return () => {
    observer.unobserve(elemento);
    callbacks.delete(elemento);
  };
}

// Texto digitado pelo usuário (descrição, memo) em tabela ou card: quebra em
// qualquer ponto, para uma palavra longa sem espaços não alargar a tabela, e
// mostra só as primeiras linhas, com "Ver mais" quando o texto foi cortado.
// `[overflow-wrap:anywhere]` e não `break-words`: só o primeiro reduz a largura
// mínima da célula, que numa tabela é a da maior palavra.
export default function TextoExpansivel({ texto, className = '' }) {
  const textoRef = useRef(null);
  const id = useId();
  const [expandido, setExpandido] = useState(false);
  const [cortado, setCortado] = useState(false);

  useEffect(() => {
    const elemento = textoRef.current;
    // Aberto, o texto não está cortado: a medida volta ao recolher.
    if (!elemento || expandido) {
      return undefined;
    }

    return observar(elemento, () => {
      setCortado(elemento.scrollHeight > elemento.clientHeight + 1);
    });
  }, [expandido, texto]);

  return (
    <div className="min-w-0">
      <p
        id={id}
        ref={textoRef}
        className={`[overflow-wrap:anywhere] ${expandido ? '' : 'line-clamp-2'} ${className}`}
      >
        {texto}
      </p>
      {cortado ? (
        <button
          type="button"
          aria-expanded={expandido}
          aria-controls={id}
          onClick={() => setExpandido((valor) => !valor)}
          className="mt-1 rounded-sm text-xs font-medium text-sky-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          {expandido ? 'Ver menos' : 'Ver mais'}
        </button>
      ) : null}
    </div>
  );
}
