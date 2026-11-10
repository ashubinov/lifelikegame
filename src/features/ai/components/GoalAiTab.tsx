import { BarChart3, Network, RefreshCw, Trophy } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { useFormatters } from '@/ui/useFormatters';
import { aiActions, openAiPanel } from '../actions';
import { aiEntries } from '../entries';
import { useConversations } from '../hooks';

/** The "ИИ" tab of a goal: ready-made questions about it, and the conversations held about it. */
export function GoalAiTab({ goal }: { goal: { id: string; title: string } }): ReactElement {
  const { t } = useTranslation('ai');
  const fmt = useFormatters();
  const conversations = (useConversations() ?? []).filter(
    (conversation) => conversation.contextType === 'goal' && conversation.contextId === goal.id,
  );

  const actions = [
    {
      icon: BarChart3,
      label: t('goal_tab.analyse'),
      hint: t('goal_tab.analyse_hint'),
      run: () => aiEntries.analyseGoal(goal),
    },
    {
      icon: RefreshCw,
      label: t('goal_tab.replan'),
      hint: t('goal_tab.replan_hint'),
      run: () => aiEntries.analyseGoal(goal, true),
    },
    {
      icon: Network,
      label: t('goal_tab.tree'),
      hint: t('goal_tab.tree_hint'),
      run: () => {
        aiEntries.buildTree(goal);
      },
    },
    {
      icon: Trophy,
      label: t('goal_tab.achievements'),
      hint: t('goal_tab.achievements_hint'),
      run: () => aiEntries.suggestAchievements({ kind: 'goal', id: goal.id, title: goal.title }),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {actions.map(({ icon: Icon, label, hint, run }) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => {
                run();
              }}
              className="flex h-full w-full items-start gap-3 rounded-lg border border-border bg-bg-elevated p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft"
            >
              <Icon
                size={16}
                className="mt-0.5 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                <span className="block text-[13px] text-text">{label}</span>
                <span className="mt-0.5 block text-[12px] text-text-muted">{hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <section>
        <h3 className="mb-2 text-[13px] text-text">{t('goal_tab.history')}</h3>
        {conversations.length === 0 ? (
          <p className="text-[13px] text-text-muted">{t('goal_tab.no_history')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Button
                  variant="ghost"
                  className="h-auto w-full justify-between py-1.5"
                  onClick={() => {
                    aiActions.open(conversation.id);
                    openAiPanel();
                  }}
                >
                  <span className="truncate">
                    {conversation.title || t('conversations.untitled')}
                  </span>
                  <span className="text-[11px] text-text-faint">
                    {fmt.timestampDate(conversation.updatedAt)}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
