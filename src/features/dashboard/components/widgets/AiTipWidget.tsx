import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { useAiConfigured } from '../../../ai/hooks';
import { ensureTip } from '../../../ai/tip';
import { WidgetEmpty, WidgetLoading } from './parts';

/** One short, data-grounded insight a day; refreshable; asks the AI only when there is none yet. */
export function AiTipWidget(): ReactElement {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const configured = useAiConfigured();
  // Each press of "another tip" moves to a new key, which asks for a fresh tip exactly once.
  // (The key is not under the `ai` root, so ordinary conversation events never refetch it.)
  const [nonce, setNonce] = useState(0);
  const tip = useQuery({
    queryKey: ['ai-tip', nonce],
    enabled: configured === true,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: () => ensureTip(nonce > 0),
  });

  if (configured === false) {
    return (
      <WidgetEmpty text={t('tip.no_provider')}>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigate({ to: '/settings', hash: 'ai' });
          }}
        >
          {t('tip.connect')}
        </Button>
      </WidgetEmpty>
    );
  }
  if (tip.isError) {
    return (
      <WidgetEmpty text={t('tip.failed')}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setNonce((value) => value + 1);
          }}
        >
          {t('tip.refresh')}
        </Button>
      </WidgetEmpty>
    );
  }
  if (tip.data === undefined) return <WidgetLoading />;
  return (
    <figure className="flex h-full items-center gap-3 px-1">
      <p className="min-w-0 flex-1 text-[14px] leading-snug text-text">{tip.data}</p>
      <IconButton
        label={t('tip.refresh')}
        disabled={tip.isFetching}
        icon={
          <RefreshCw
            size={14}
            strokeWidth={1.75}
            className={tip.isFetching ? 'animate-spin' : undefined}
          />
        }
        onClick={() => {
          setNonce((value) => value + 1);
        }}
      />
    </figure>
  );
}
