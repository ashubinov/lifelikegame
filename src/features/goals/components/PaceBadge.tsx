import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Pace } from '@/domain/goals/pace';
import { Chip } from '@/ui/Chip';

const TONE = { on_track: 'success', slightly_behind: 'warning', behind: 'danger' } as const;

/** "В графике" / "Немного отстаёт" / "Отстаёт" (docs/features/goals.md "Pace indicator"). */
export function PaceBadge({ pace }: { pace: Pace }): ReactElement {
  const { t } = useTranslation('goals');
  return (
    <Chip
      tone={TONE[pace.status]}
      title={t('pace.detail', {
        progress: Math.round(pace.progress * 100),
        expected: Math.round(pace.expected * 100),
      })}
    >
      {t(`pace.${pace.status}`)}
    </Chip>
  );
}
