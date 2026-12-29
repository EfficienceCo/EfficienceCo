'use client';

import Link from 'next/link';
import { StatusIcon, UploadIcon } from '../../../../components/icons/AutomacaoIcons';

export default function FolhaLandingPage() {
  return (
    <main className="space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Folha de pagamento mensal</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Envie a planilha da folha ou acompanhe o status do processamento mensal.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/dashboard/folha/upload"
          className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md"
        >
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-sky-50 text-sky-700 ring-1 ring-sky-100">
            <UploadIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Upload da folha</h2>
            <p className="mt-1 text-sm text-zinc-500">Envie a planilha preenchida para iniciar o processamento.</p>
          </div>
        </Link>

        <Link
          href="/dashboard/folha/status"
          className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md"
        >
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-sky-50 text-sky-700 ring-1 ring-sky-100">
            <StatusIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Status da folha</h2>
            <p className="mt-1 text-sm text-zinc-500">Acompanhe o processamento da folha enviada.</p>
          </div>
        </Link>
      </section>
    </main>
  );
}
