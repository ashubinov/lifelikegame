import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/EmptyState';

export type SoonTabKind = 'skills' | 'habits' | 'notes' | 'ai';

/**
 * Tabs whose content belongs to a later milestone (skills M4, habits M3, notes M6, AI M8). They
 * are named in the page structure of docs/features/goals.md; until then they say what is coming.
 */
export function SoonTab({ kind }: { kind: SoonTabKind }): ReactElement {
  const { t } = useTranslation('goals');
  return <EmptyState title={t(`soon.${kind}_title`)} hint={t(`soon.${kind}_hint`)} />;
}
