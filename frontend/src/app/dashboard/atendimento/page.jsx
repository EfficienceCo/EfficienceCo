'use client';

import AreaPage from '../../../components/dashboard/AreaPage';
import {
  DocumentoIcon,
  EntradaIcon,
  EnvelopeIcon,
  GraficoIcon,
} from '../../../components/icons/AutomacaoIcons';

const AUTOMACOES = [
  {
    icon: EnvelopeIcon,
    nome: 'Cobrança de documentação pendente',
    descricao: 'Lembra clientes com documentos pendentes de envio.',
    status: 'planejado',
  },
  {
    icon: GraficoIcon,
    nome: 'Envio de relatórios periódicos',
    descricao: 'Envia relatórios e resultados para o cliente.',
    status: 'planejado',
  },
  {
    icon: DocumentoIcon,
    nome: 'Renovação de contratos',
    descricao: 'Alerta sobre vencimento e renovação de contratos com clientes.',
    status: 'planejado',
  },
  {
    icon: EntradaIcon,
    nome: 'Onboarding de novo cliente',
    descricao: 'Conduz parte da coleta de dados e documentos na entrada de um novo cliente.',
    status: 'planejado',
    observacao: 'Parcial',
  },
];

export default function AtendimentoAreaPage() {
  return (
    <AreaPage
      titulo="Atendimento"
      descricao="Automações de relacionamento e comunicação com o cliente."
      automacoes={AUTOMACOES}
    />
  );
}
