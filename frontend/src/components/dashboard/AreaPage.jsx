import AutomacaoCard from './AutomacaoCard';

/** Página de uma área do escritório: título, descrição e os cartões das automações. */
export default function AreaPage({ titulo, descricao, automacoes }) {
  return (
    <main className="space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">{titulo}</h1>
        <p className="mt-1 text-sm text-zinc-500">{descricao}</p>
      </header>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {automacoes.map((automacao) => (
          <AutomacaoCard key={automacao.nome} {...automacao} />
        ))}
      </section>
    </main>
  );
}
