import { useNavigate, useRouterState } from '@tanstack/react-router';
import { CalendarCheck, ClipboardPaste, Network, Sparkles, Target, Trophy } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiContextType } from '@/domain/ai/types';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { Textarea } from '@/ui/Input';
import { useSetting } from '../../settings/hooks';
import { aiActions } from '../actions';
import { aiEntries } from '../entries';
import { PastePlanDialog } from './PastePlanDialog';
import { useAiConfigured } from '../hooks';

/** The context the person is looking at, so the conversation starts "on" it. */
function useAmbientContext(): { type: AiContextType; id: string } | null {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tree = useSetting('skills.selected_tree');
  const goal = /^\/goals\/([^/]+)$/.exec(pathname);
  if (goal?.[1]) return { type: 'goal', id: goal[1] };
  if (pathname.startsWith('/skills') && tree) return { type: 'skill_tree', id: tree };
  return null;
}

/** An empty conversation: ask anything, or pick one of the guided modes. */
export function StartScreen(): ReactElement {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const configured = useAiConfigured();
  const ambient = useAmbientContext();
  const [text, setText] = useState('');
  const [useContext, setUseContext] = useState(true);
  const [pasteOpen, setPasteOpen] = useState(false);

  const send = (): void => {
    const value = text.trim();
    if (value === '') return;
    setText('');
    void aiActions.start({
      mode: 'chat',
      text: value,
      ...(ambient && useContext ? { contextType: ambient.type, contextId: ambient.id } : {}),
    });
  };

  const shortcuts = [
    {
      icon: Target,
      label: t('start.new_goal'),
      run: () => {
        aiEntries.newGoal();
      },
    },
    {
      icon: CalendarCheck,
      label: t('start.plan_day'),
      run: () => {
        void aiEntries.planDay();
      },
    },
    {
      icon: Network,
      label: t('start.build_tree'),
      run: () => {
        aiEntries.buildTree();
      },
    },
    {
      icon: Trophy,
      label: t('start.achievements'),
      run: () => {
        void aiEntries.suggestAchievements();
      },
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-4 py-6">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
        <div className="text-center">
          <Sparkles
            className="mx-auto mb-2 text-accent"
            size={22}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <h2 className="text-[16px] text-text">{t('start.title')}</h2>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-text-muted">{t('start.hint')}</p>
        </div>

        {configured === false ? (
          <div className="rounded-lg border border-border bg-bg-elevated p-3 text-[13px]">
            <p className="text-text">{t('no_provider.title')}</p>
            <p className="mt-1 text-text-muted">{t('no_provider.hint')}</p>
            <Button
              className="mt-3"
              variant="primary"
              size="sm"
              onClick={() => {
                void navigate({ to: '/settings', hash: 'ai' });
              }}
            >
              {t('no_provider.action')}
            </Button>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          {shortcuts.map(({ icon: Icon, label, run }) => (
            <button
              key={label}
              type="button"
              onClick={run}
              className="flex items-center gap-2 rounded-lg border border-border bg-bg-elevated px-3 py-2.5 text-left text-[13px] text-text transition-colors hover:border-accent hover:bg-accent-soft"
            >
              <Icon
                size={15}
                className="shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPasteOpen(true);
            }}
            className="col-span-2 flex items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[12.5px] text-text-muted transition-colors hover:border-accent hover:text-text"
          >
            <ClipboardPaste size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('paste_plan.button')}
          </button>
        </div>
        <PastePlanDialog open={pasteOpen} onOpenChange={setPasteOpen} />

        <div className="flex flex-col gap-2">
          {ambient ? (
            <label className="flex items-center gap-2 text-[12px] text-text-muted">
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--accent)]"
                checked={useContext}
                onChange={(event) => {
                  setUseContext(event.target.checked);
                }}
              />
              <Chip tone="accent">{t(`context.kinds.${ambient.type}`)}</Chip>
              {t('start.use_context')}
            </label>
          ) : null}
          <Textarea
            rows={3}
            value={text}
            aria-label={t('input.label')}
            placeholder={t('start.placeholder')}
            onChange={(event) => {
              setText(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
          />
          <Button
            className="self-end"
            variant="primary"
            disabled={text.trim() === ''}
            onClick={send}
          >
            {t('input.send')}
          </Button>
        </div>
      </div>
    </div>
  );
}
