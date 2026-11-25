'use client';

import { PageHeader } from '../../components/ui';

/** Shared heading block for workspace routes. */
export function PageHeading({ title, note }: { title: string; note: string }) {
  return (
    <section aria-label={title}>
      <PageHeader title={title} subtitle={note} />
    </section>
  );
}
