import { Square } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { useSetting } from '../../settings/hooks';
import { focusActions } from '../actions';

/**
 * Stops the running session. With "strict" on, an early stop abandons the session (no XP), so
 * the first click asks for a second one.
 */
export function StopFocusButton({ size = 'sm' }: { size?: 'sm' | 'md' }): ReactElement {
  const { t } = useTranslation('focus');
  const strict = useSetting('focus.strict');
  const [confirming, setConfirming] = useState(false);
  if (strict && confirming) {
    return (
      <span className="flex items-center gap-1.5">
        <Button
          size={size}
          variant="danger"
          onClick={() => {
            setConfirming(false);
            void focusActions.stop();
          }}
        >
          {t('strict.confirm')}
        </Button>
        <Button
          size={size}
          variant="ghost"
          onClick={() => {
            setConfirming(false);
          }}
        >
          {t('strict.keep')}
        </Button>
      </span>
    );
  }
  return (
    <Button
      size={size}
      onClick={() => {
        if (strict) setConfirming(true);
        else void focusActions.stop();
      }}
      title={strict ? t('strict.hint') : undefined}
    >
      <Square size={13} strokeWidth={1.75} aria-hidden="true" />
      {t('stop')}
    </Button>
  );
}
