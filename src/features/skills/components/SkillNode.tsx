import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Check, Lock } from 'lucide-react';
import { memo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { LayoutDirection } from '@/domain/skills/layout';
import type { SkillState, SkillStatus } from '@/domain/skills/state';
import type { Skill } from '@/domain/skills/types';
import { cn } from '@/lib/cn';
import { ProgressRing } from '@/ui/ProgressRing';
import { Tooltip } from '@/ui/Tooltip';
import { SkillGlyph } from '../SkillIcon';
import { useSkillsUi } from '../store';

export interface SkillNodeData extends Record<string, unknown> {
  skill: Skill;
  status: SkillStatus;
  /** Names of the prerequisites that are still unmet, for the lock tooltip. */
  unmetNames: string[];
  direction: LayoutDirection;
  pulseAt: number | undefined;
}

export type SkillFlowNode = Node<SkillNodeData, 'skill'>;

const STATE_CLASS: Record<SkillState, string> = {
  locked: 'border-border opacity-55 saturate-0',
  available: 'border-border-strong',
  in_progress: 'border-accent/70',
  mastered:
    'border-accent bg-accent-soft shadow-[0_0_0_1px_var(--accent),0_0_20px_color-mix(in_srgb,var(--accent)_30%,transparent)]',
};

/** One skill on the canvas: a progress ring with the icon, the name, "Lv 3/10" and an XP bar. */
function SkillNodeView({ data, selected }: NodeProps<SkillFlowNode>): ReactElement {
  const { t } = useTranslation('skills');
  const clearPulse = useSkillsUi((state) => state.clearPulse);
  const { skill, status, direction } = data;
  const vertical = direction === 'TB';
  const locked = status.state === 'locked';
  const mastered = status.state === 'mastered';
  const { info } = status;

  const tooltip = locked
    ? t('node.locked_hint', { list: data.unmetNames.join(', ') })
    : mastered
      ? t('node.mastered_hint')
      : null;

  const node = (
    <div
      onAnimationEnd={() => {
        clearPulse(skill.id);
      }}
      data-state={status.state}
      aria-label={t('node.aria', {
        name: skill.name,
        state: t(`state.${status.state}`),
        level: status.effectiveLevel,
        max: skill.maxLevel,
      })}
      className={cn(
        'flex h-16 w-[190px] items-center gap-2.5 rounded-xl border bg-bg-elevated px-2.5',
        'transition-[border-color,box-shadow,opacity] duration-(--motion-base) ease-app',
        STATE_CLASS[status.state],
        selected && 'outline-2 outline-offset-2 outline-accent',
        data.pulseAt !== undefined && 'skill-pulse',
      )}
    >
      <Handle
        type="target"
        position={vertical ? Position.Top : Position.Left}
        isConnectableStart={false}
      />
      <ProgressRing
        value={locked ? 0 : mastered ? 1 : info.progress01}
        size={44}
        stroke={3}
        label={t('node.ring', { name: skill.name })}
      >
        {locked ? (
          <Lock size={15} strokeWidth={1.75} className="text-text-faint" aria-hidden="true" />
        ) : (
          <SkillGlyph
            name={skill.icon}
            size={17}
            style={skill.color ? { color: skill.color } : undefined}
            className={skill.color ? undefined : 'text-accent'}
          />
        )}
      </ProgressRing>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] leading-tight font-medium text-text">{skill.name}</div>
        <div className="tabular mt-0.5 flex items-center gap-1 text-[11px] text-text-muted">
          {locked ? (
            <span>{t('node.banked', { xp: status.bankedXp })}</span>
          ) : (
            <span>{t('node.level', { level: status.effectiveLevel, max: skill.maxLevel })}</span>
          )}
          {mastered ? (
            <Check size={11} strokeWidth={2.25} className="text-accent" aria-hidden="true" />
          ) : null}
        </div>
        <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${String(Math.round((locked ? 0 : info.progress01) * 100))}%` }}
          />
        </div>
      </div>
      <Handle
        type="source"
        position={vertical ? Position.Bottom : Position.Right}
        isConnectableEnd={false}
      />
    </div>
  );

  return tooltip ? (
    <Tooltip content={tooltip} side="top">
      {node}
    </Tooltip>
  ) : (
    node
  );
}

export const SkillNode = memo(SkillNodeView);
