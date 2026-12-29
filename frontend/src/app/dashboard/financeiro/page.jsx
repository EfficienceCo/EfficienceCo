'use client';

import AreaPage from '../../../components/dashboard/AreaPage';
import {
  ComprovanteIcon,
  DocumentoIcon,
  GraficoIcon,
  PessoaIcon,
  TelefoneIcon,
} from '../../../components/icons/AutomacaoIcons';

const AUTOMACOES = [
  {
    icon: ComprovanteIcon,
    nome: 'Emissão de honorários e boletos',
    descricao: 'Gera os boletos de honorários mensais dos clientes.',
    status: 'planejado',
  },
  {
    icon: TelefoneIcon,
    nome: 'Cobrança de inadimplentes',
    descricao: 'Régua de cobrança para honorários em atraso.',
    status: 'planejado',
  },
  {
    icon: GraficoIcon,
    nome: 'Reajuste de honorários',
    descricao: 'Calcula e aplica o reajuste anual de honorários.',
    status: 'planejado',
  },
  {
    icon: DocumentoIcon,
    nome: 'Renovação de contratos',
    descricao: 'Alerta e gera a renovação de contratos de prestação de serviço.',
    status: 'planejado',
  },
  {
    icon: PessoaIcon,
    nome: 'Folha dos funcionários do escritório',
    descricao: 'Processa a folha interna do próprio escritório.',
    status: 'planejado',
  },
];

export default function FinanceiroAreaPage() {
  return (
    <AreaPage
      titulo="Financeiro"
      descricao="Automações financeiras do próprio escritório de contabilidade."
      automacoes={AUTOMACOES}
    />
  );
}
