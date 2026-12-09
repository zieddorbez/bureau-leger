import type { ReactNode } from 'react';

const TONS = { ok: 'bg-ok-doux text-ok', alerte: 'bg-alerte-doux text-alerte', crit: 'bg-crit-doux text-crit', neutre: 'bg-accent-doux text-accent' } as const;

export function Pastille({ ton, children }: { ton: keyof typeof TONS; children: ReactNode }) {
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${TONS[ton]}`}>{children}</span>;
}

export function Erreur({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{message}</p>;
}

export function Info({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{message}</p>;
}
