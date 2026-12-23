// Comportamento de modal acessível: foco entra no diálogo, Tab fica preso nele, Esc fecha,
// o resto da página fica inerte e, ao fechar, o foco volta a quem abriu.
//
// Uso: o overlay é o pai direto do elemento com `dialogRef` (role="dialog", aria-modal,
// tabIndex={-1}). Quem abre o modal grava o gatilho em `gatilhoRef.current`; se o gatilho
// sumiu da tela, o foco vai para `focusFallbackRef`.

import { useEffect, useRef } from 'react';

const SELETOR_FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const TAGS_SEM_CONTEUDO = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);

// Tudo o que não contém o overlay, do pai dele até o <body>. Só os vizinhos do overlay não
// bastam: a Sidebar e o cabeçalho do AppShell ficam fora do <div> da página, e o leitor de
// tela continuava chegando neles com o modal aberto.
function elementosForaDoModal(overlay) {
  const elementos = [];
  let atual = overlay;

  while (atual && atual.parentElement && atual !== document.body) {
    for (const irmao of atual.parentElement.children) {
      if (irmao !== atual && !TAGS_SEM_CONTEUDO.has(irmao.tagName)) {
        elementos.push(irmao);
      }
    }
    atual = atual.parentElement;
  }

  return elementos;
}

export default function useModalAcessivel(isAberto, fecharModal, { focusFallbackRef } = {}) {
  const dialogRef = useRef(null);
  const gatilhoRef = useRef(null);
  const fecharModalRef = useRef(fecharModal);

  useEffect(() => {
    fecharModalRef.current = fecharModal;
  }, [fecharModal]);

  useEffect(() => {
    if (!isAberto) {
      return undefined;
    }

    const gatilho = gatilhoRef.current;
    const dialog = dialogRef.current;
    const overlay = dialog?.parentElement;
    const estadosFundo = (overlay ? elementosForaDoModal(overlay) : []).map((elemento) => ({
      elemento,
      inert: elemento.inert,
      ariaHidden: elemento.getAttribute('aria-hidden'),
    }));

    estadosFundo.forEach(({ elemento }) => {
      elemento.inert = true;
      elemento.setAttribute('aria-hidden', 'true');
    });

    dialog?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        fecharModalRef.current();
        return;
      }

      if (event.key === 'Tab' && dialog) {
        const elementosFocaveis = Array.from(dialog.querySelectorAll(SELETOR_FOCAVEIS)).filter(
          (elemento) => !elemento.hasAttribute('hidden'),
        );

        if (elementosFocaveis.length === 0) {
          event.preventDefault();
          dialog.focus();
          return;
        }

        const primeiro = elementosFocaveis[0];
        const ultimo = elementosFocaveis[elementosFocaveis.length - 1];

        if (event.shiftKey && (document.activeElement === primeiro || document.activeElement === dialog)) {
          event.preventDefault();
          ultimo.focus();
        } else if (!event.shiftKey && document.activeElement === ultimo) {
          event.preventDefault();
          primeiro.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      estadosFundo.forEach(({ elemento, inert, ariaHidden }) => {
        elemento.inert = inert;
        if (ariaHidden === null) {
          elemento.removeAttribute('aria-hidden');
        } else {
          elemento.setAttribute('aria-hidden', ariaHidden);
        }
      });

      window.requestAnimationFrame(() => {
        const destinoFoco = gatilho?.isConnected ? gatilho : focusFallbackRef?.current;
        destinoFoco?.focus();
      });
    };
  }, [focusFallbackRef, isAberto]);

  return { dialogRef, gatilhoRef };
}
