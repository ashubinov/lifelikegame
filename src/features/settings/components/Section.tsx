import type { ReactElement, ReactNode } from 'react';

/** A titled group of settings rows. */
export function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="mb-8">
      <h2 className="mb-1 text-[16px] text-text">{title}</h2>
      <div className="rounded-lg border border-border bg-bg-elevated px-4">{children}</div>
    </section>
  );
}
