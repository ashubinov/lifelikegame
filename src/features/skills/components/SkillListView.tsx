import { Check, Lock } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildOutline, type OutlineNode } from '@/domain/skills/layout';
import type { SkillStatus } from '@/domain/skills/state';
import { cn } from '@/lib/cn';
import type { TreeView } from '../load';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi } from '../store';

interface SkillListViewProps {
  view: TreeView;
  statuses: ReadonlyMap<string, SkillStatus>;
}

/** The accessible alternative to the canvas: a nested list with progress bars. */
export function SkillListView({ view, statuses }: SkillListViewProps): ReactElement {
  const { t } = useTranslation('skills');
  const outline = buildOutline(view.skills, view.edges);

  if (outline.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-bg-sunken p-6 text-center text-[13px] text-text-muted">
        {t('canvas.empty')}
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto rounded-xl border border-border bg-bg-sunken p-2">
      <ul role="tree" aria-label={t('list.aria', { name: view.tree.name })}>
        {outline.map((node) => (
          <OutlineItem key={node.skill.id} node={node} statuses={statuses} depth={0} />
        ))}
      </ul>
    </div>
  );
}

function OutlineItem({
  node,
  statuses,
  depth,
}: {
  node: OutlineNode;
  statuses: ReadonlyMap<string, SkillStatus>;
  depth: number;
}): ReactElement | null {
  const { t } = useTranslation('skills');
  const selectedId = useSkillsUi((state) => state.selectedSkillId);
  const select = useSkillsUi((state) => state.select);
  const openSkillForm = useSkillsUi((state) => state.openSkillForm);
  const { skill } = node;
  const status = statuses.get(skill.id);
  if (!status) return null;
  const locked = status.state === 'locked';
  const selected = selectedId === skill.id;
  const percent = Math.round((locked ? 0 : status.info.progress01) * 100);

  return (
    <li
      role="treeitem"
      aria-expanded={node.children.length > 0 ? true : undefined}
      aria-selected={selected}
    >
      <button
        type="button"
        onClick={() => {
          select(skill.id);
        }}
        onDoubleClick={() => {
          openSkillForm({ mode: 'edit', skillId: skill.id });
        }}
        style={{ paddingLeft: 8 + depth * 20 }}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg py-2 pr-3 text-left transition-colors hover:bg-bg-hover',
          selected && 'bg-bg-active',
          locked && 'opacity-60',
        )}
      >
        <SkillIcon name={skill.icon} color={locked ? null : skill.color} size={28} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[13px] text-text">{skill.name}</span>
            {locked ? (
              <Lock
                size={12}
                strokeWidth={1.75}
                className="shrink-0 text-text-faint"
                aria-hidden="true"
              />
            ) : null}
            {status.state === 'mastered' ? (
              <Check
                size={13}
                strokeWidth={2.25}
                className="shrink-0 text-accent"
                aria-hidden="true"
              />
            ) : null}
          </span>
          <span className="tabular block text-[11px] text-text-faint">
            {locked
              ? t('node.banked', { xp: status.bankedXp })
              : t('node.level', { level: status.effectiveLevel, max: skill.maxLevel })}
            {node.otherPrerequisites.length > 0
              ? ` · ${t('list.also_needs', { names: node.otherPrerequisites.map((s) => s.name).join(', ') })}`
              : ''}
          </span>
        </span>
        <span
          className="h-1 w-28 shrink-0 overflow-hidden rounded-full bg-border"
          role="progressbar"
          aria-label={t('node.ring', { name: skill.name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            className="block h-full rounded-full bg-accent"
            style={{ width: `${String(percent)}%` }}
          />
        </span>
      </button>
      {node.children.length > 0 ? (
        <ul role="group">
          {node.children.map((child) => (
            <OutlineItem key={child.skill.id} node={child} statuses={statuses} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
