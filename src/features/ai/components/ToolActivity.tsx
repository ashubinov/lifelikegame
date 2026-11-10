import { Check, ChevronRight, Loader2, TriangleAlert } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { ToolRun } from '../transcript';

const KNOWN_TOOLS = new Set([
  'get_overview',
  'list_goals',
  'get_goal',
  'list_tasks',
  'list_habits',
  'list_skill_trees',
  'get_stats',
  'list_achievements',
  'search_notes',
  'get_reviews',
  'get_settings_for_planning',
  'propose_create_goal',
  'propose_create_milestones',
  'propose_create_tasks',
  'propose_update_task',
  'propose_complete_or_cancel_task',
  'propose_create_habit',
  'propose_create_skill_tree',
  'propose_create_skills',
  'propose_create_achievements',
  'propose_update_goal',
  'propose_create_note',
  'propose_memory_update',
]);

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** The compact "Смотрю твои цели…" lines of a tool round; each one opens to show the data. */
export function ToolActivity({ runs }: { runs: ToolRun[] }): ReactElement {
  const { t } = useTranslation('ai');
  const [open, setOpen] = useState(false);
  const running = runs.some((run) => run.state === 'running');
  const label = (name: string): string =>
    KNOWN_TOOLS.has(name) ? (t as unknown as (key: string) => string)(`tools.${name}`) : name;

  return (
    <div className="rounded-md border border-border/70 bg-bg-sunken/60 px-2.5 py-1.5 text-[12px] text-text-muted">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
        className="flex w-full items-center gap-1.5 text-left hover:text-text"
      >
        <ChevronRight
          size={12}
          className={cn('shrink-0 transition-transform', open && 'rotate-90')}
        />
        <span className="min-w-0 flex-1 truncate">
          {running
            ? label(runs.findLast((run) => run.state === 'running')?.name ?? '')
            : t('tools.done', { count: runs.length })}
        </span>
        {running ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
      </button>
      {open ? (
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {runs.map((run) => (
            <li key={run.id}>
              <div className="flex items-center gap-1.5">
                {run.state === 'running' ? (
                  <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                ) : run.state === 'ok' ? (
                  <Check size={11} className="text-success" aria-hidden="true" />
                ) : (
                  <TriangleAlert size={11} className="text-warning" aria-hidden="true" />
                )}
                <span className="text-text">{label(run.name)}</span>
              </div>
              {run.result ? (
                <pre className="mt-1 max-h-40 overflow-auto rounded bg-bg p-2 font-mono text-[11px] whitespace-pre-wrap text-text-muted">
                  {prettyJson(run.result)}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
