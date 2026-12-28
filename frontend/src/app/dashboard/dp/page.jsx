'use client';

import AreaPage from '../../../components/dashboard/AreaPage';
import {
  CalendarioIcon,
  CifraoIcon,
  ComprovanteIcon,
  CruzMedicaIcon,
  DocumentoIcon,
  GuiaIcon,
  OnibusIcon,
  PessoaIcon,
  RelogioIcon,
  TransmissaoIcon,
} from '../../../components/icons/AutomacaoIcons';

const AUTOMACOES = [
  {
    icon: ComprovanteIcon,
    nome: 'Folha de pagamento mensal',
    descricao: 'Processa a planilha de folha enviada e faz os cálculos do mês.',
    status: 'disponivel',
    href: '/dashboard/dp/folha',
  },
  {
    icon: TransmissaoIcon,
    nome: 'eSocial (todos os eventos)',
    descricao: 'Gera, revisa e aprova os eventos obrigatórios do eSocial.',
    status: 'disponivel',
    href: '/dashboard/dp/esocial',
  },
  {
    icon: CalendarioIcon,
    nome: 'Férias',
    descricao: 'Calcula e agenda as férias dos funcionários.',
    status: 'planejado',
  },
  {
    icon: CifraoIcon,
    nome: '13º salário',
    descricao: 'Calcula a primeira e a segunda parcela do 13º.',
    status: 'planejado',
  },
  {
    icon: GuiaIcon,
    nome: 'FGTS e guias (GRF, GRRF)',
    descricao: 'Gera as guias de FGTS do período.',
    status: 'planejado',
  },
  {
    icon: DocumentoIcon,
    nome: 'INSS (GPS)',
    descricao: 'Calcula e emite a guia de recolhimento do INSS.',
    status: 'planejado',
  },
  {
    icon: PessoaIcon,
    nome: 'Admissão de funcionário',
    descricao: 'Preenche a documentação de admissão.',
    status: 'planejado',
  },
  {
    icon: CruzMedicaIcon,
    nome: 'Atestados médicos',
    descricao: 'Registra e calcula os afastamentos por atestado.',
    status: 'planejado',
  },
  {
    icon: RelogioIcon,
    nome: 'Horas extras e adicionais',
    descricao: 'Calcula horas extras e adicionais legais do período.',
    status: 'planejado',
  },
  {
    icon: OnibusIcon,
    nome: 'Vale-transporte e vale-refeição',
    descricao: 'Calcula os benefícios de VT e VR por funcionário.',
    status: 'planejado',
  },
];

export default function DpAreaPage() {
  return (
    <AreaPage
      titulo="DP"
      descricao="Automações de departamento pessoal e folha de pagamento."
      automacoes={AUTOMACOES}
    />
  );
}
