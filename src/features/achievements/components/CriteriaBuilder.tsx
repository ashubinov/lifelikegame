import { Plus, X } from 'lucide-react';
import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  GOAL_SIZES,
  MAX_CRITERIA_DEPTH,
  REVIEW_TYPES,
  type Criteria,
  type CriteriaType,
  type MetricFilter,
} from '@/domain/achievements/dsl';
import {
  METRICS,
  METRIC_NAMES,
  type FilterKey,
  type MetricName,
} from '@/domain/achievements/metrics';
import { DIFFICULTIES } from '@/domain/tasks/types';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { NativeSelect, TextInput } from '@/ui/Input';
import { defaultCriteria } from '../criteriaDefaults';
import { useGoalsSnapshot } from '../../goals/hooks';
import { useHabitsSnapshot } from '../../habits/hooks';
import { useSkillsSnapshot } from '../../skills/hooks';

const LEAF_TYPES: readonly CriteriaType[] = [
  'metric',
  'streak',
  'level',
  'skill_level',
  'skill_mastered',
  'goal_completed',
  'milestone_completed',
];

interface Options {
  goals: { id: string; title: string }[];
  milestones: { id: string; title: string; goalTitle: string }[];
  areas: { id: string; name: string }[];
  trees: { id: string; name: string }[];
  skills: { id: string; name: string; treeName: string }[];
  habits: { id: string; title: string }[];
}

/** The user's goals, skills, habits… the pickers list. */
function useOptions(): Options {
  const goals = useGoalsSnapshot();
  const skills = useSkillsSnapshot();
  const habits = useHabitsSnapshot();
  return useMemo(() => {
    const goalTitle = new Map((goals?.goals ?? []).map((g) => [g.id, g.title]));
    const treeName = new Map((skills?.trees ?? []).map((v) => [v.tree.id, v.tree.name]));
    return {
      goals: (goals?.goals ?? []).map((g) => ({ id: g.id, title: g.title })),
      milestones: (goals?.milestones ?? []).map((m) => ({
        id: m.id,
        title: m.title,
        goalTitle: goalTitle.get(m.goalId) ?? '',
      })),
      areas: (goals?.areas ?? []).map((a) => ({ id: a.id, name: a.name })),
      trees: (skills?.trees ?? []).map((v) => ({ id: v.tree.id, name: v.tree.name })),
      skills: (skills?.skills ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        treeName: treeName.get(s.treeId) ?? '',
      })),
      habits: [...(habits?.views ?? []), ...(habits?.archived ?? [])].map((v) => ({
        id: v.habit.id,
        title: v.habit.title,
      })),
    };
  }, [goals, skills, habits]);
}

interface NodeProps {
  value: Criteria;
  onChange: (next: Criteria) => void;
  onRemove?: (() => void) | undefined;
  depth: number;
  options: Options;
  idPrefix: string;
}

function NumberField({
  label,
  value,
  onChange,
  min = 0,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
}): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      <TextInput
        type="number"
        min={min}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => {
          onChange(Math.max(min, Math.floor(Number(event.target.value) || 0)));
        }}
        className="w-28"
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  children,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      <NativeSelect
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className={className ?? 'min-w-44'}
      >
        {children}
      </NativeSelect>
    </label>
  );
}

function FilterEditor({
  metric,
  filter,
  onChange,
  options,
}: {
  metric: MetricName;
  filter: MetricFilter;
  onChange: (next: MetricFilter | undefined) => void;
  options: Options;
}): ReactElement | null {
  const { t } = useTranslation('achievements');
  const allowed = METRICS[metric].filters;
  if (allowed.length === 0) return null;

  const set = (key: FilterKey, value: string): void => {
    const next: MetricFilter = Object.fromEntries(
      Object.entries({ ...filter, [key]: value }).filter(([, v]) => v !== ''),
    );
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  const any = <option value="">{t('builder.any_value')}</option>;

  return (
    <>
      {allowed.map((key) => {
        const value = filter[key] ?? '';
        switch (key) {
          case 'goalId':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_goal')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {options.goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </SelectField>
            );
          case 'skillId':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_skill')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {options.skills.map((s) => (
                  <option key={s.id} value={s.id}>{`${s.name} · ${s.treeName}`}</option>
                ))}
              </SelectField>
            );
          case 'treeId':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_tree')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {options.trees.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </SelectField>
            );
          case 'areaId':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_area')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {options.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </SelectField>
            );
          case 'habitId':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_habit')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {options.habits.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title}
                  </option>
                ))}
              </SelectField>
            );
          case 'difficulty':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_difficulty')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </SelectField>
            );
          case 'type':
            return (
              <SelectField
                key={key}
                label={t('builder.filter_type')}
                value={value}
                onChange={(v) => {
                  set(key, v);
                }}
              >
                {any}
                {REVIEW_TYPES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </SelectField>
            );
          case 'tag':
            return (
              <label key={key} className="flex flex-col gap-1">
                <span className="text-[12px] text-text-muted">{t('builder.filter_tag')}</span>
                <TextInput
                  value={value}
                  onChange={(event) => {
                    set(key, event.target.value);
                  }}
                  className="w-36"
                />
              </label>
            );
        }
      })}
    </>
  );
}

function Leaf({
  value,
  onChange,
  options,
  idPrefix,
}: Omit<NodeProps, 'depth' | 'onRemove'>): ReactElement | null {
  const { t } = useTranslation('achievements');
  const pick = <option value="">{t('builder.pick')}</option>;

  switch (value.type) {
    case 'metric': {
      const range =
        value.window === undefined ? 'none' : 'days' in value.window ? 'days' : value.window.period;
      const def = METRICS[value.metric];
      return (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label={t('builder.metric')}
            value={value.metric}
            onChange={(next) => {
              const metric = next as MetricName;
              const nextDef = METRICS[metric];
              const filter = Object.fromEntries(
                Object.entries(value.filter ?? {}).filter(([key]) =>
                  nextDef.filters.includes(key as FilterKey),
                ),
              ) as MetricFilter;
              onChange({
                type: 'metric',
                metric,
                gte: value.gte,
                ...(Object.keys(filter).length > 0 ? { filter } : {}),
                ...(nextDef.windowable && (value.window || nextDef.windowRequired)
                  ? { window: value.window ?? { days: 7 } }
                  : {}),
              });
            }}
            className="min-w-64"
          >
            {METRIC_NAMES.map((name) => (
              <option key={name} value={name}>
                {t(`metric.${name}`)}
              </option>
            ))}
          </SelectField>
          <NumberField
            label={t('builder.threshold')}
            value={value.gte}
            onChange={(gte) => {
              onChange({ ...value, gte });
            }}
          />
          {def.windowable ? (
            <SelectField
              label={t('builder.window')}
              value={range}
              onChange={(next) => {
                const base = {
                  type: 'metric' as const,
                  metric: value.metric,
                  gte: value.gte,
                  ...(value.filter ? { filter: value.filter } : {}),
                };
                if (next === 'none') onChange(base);
                else if (next === 'days') onChange({ ...base, window: { days: 7 } });
                else onChange({ ...base, window: { period: next as 'day' | 'week' | 'month' } });
              }}
              className="min-w-40"
            >
              {!def.windowRequired ? (
                <option value="none">{t('builder.window_none')}</option>
              ) : null}
              <option value="days">{t('builder.window_days')}</option>
              <option value="day">{t('builder.window_day')}</option>
              <option value="week">{t('builder.window_week')}</option>
              <option value="month">{t('builder.window_month')}</option>
            </SelectField>
          ) : null}
          {value.window && 'days' in value.window ? (
            <NumberField
              label={t('builder.days')}
              min={1}
              value={value.window.days}
              onChange={(days) => {
                onChange({ ...value, window: { days } });
              }}
            />
          ) : null}
          <FilterEditor
            metric={value.metric}
            filter={value.filter ?? {}}
            options={options}
            onChange={(filter) => {
              const { filter: _drop, ...rest } = value;
              onChange(filter ? { ...rest, filter } : rest);
            }}
          />
        </div>
      );
    }

    case 'streak': {
      const scopeKind = typeof value.scope === 'object' ? 'habit' : value.scope;
      return (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label={t('builder.streak_scope')}
            value={scopeKind}
            onChange={(next) => {
              onChange({
                ...value,
                scope:
                  next === 'habit'
                    ? { habitId: options.habits[0]?.id ?? '' }
                    : (next as 'global' | 'any_habit'),
              });
            }}
          >
            <option value="global">{t('builder.scope_global')}</option>
            <option value="any_habit">{t('builder.scope_any_habit')}</option>
            <option value="habit">{t('builder.scope_habit')}</option>
          </SelectField>
          {typeof value.scope === 'object' ? (
            <SelectField
              label={t('builder.filter_habit')}
              value={value.scope.habitId}
              onChange={(habitId) => {
                onChange({ ...value, scope: { habitId } });
              }}
            >
              {pick}
              {options.habits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </SelectField>
          ) : null}
          <SelectField
            label={t('builder.streak_which')}
            value={value.which ?? 'best'}
            onChange={(which) => {
              onChange({ ...value, which: which as 'best' | 'current' });
            }}
            className="min-w-32"
          >
            <option value="best">{t('builder.which_best')}</option>
            <option value="current">{t('builder.which_current')}</option>
          </SelectField>
          <NumberField
            label={t('builder.threshold')}
            value={value.gte}
            onChange={(gte) => {
              onChange({ ...value, gte });
            }}
          />
        </div>
      );
    }

    case 'level':
      return (
        <NumberField
          label={t('builder.threshold')}
          min={1}
          value={value.gte}
          onChange={(gte) => {
            onChange({ ...value, gte });
          }}
        />
      );

    case 'skill_level':
      return (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label={t('builder.skill')}
            value={value.skillId}
            onChange={(skillId) => {
              onChange({ ...value, skillId });
            }}
            className="min-w-56"
          >
            {pick}
            {options.skills.map((s) => (
              <option key={s.id} value={s.id}>{`${s.name} · ${s.treeName}`}</option>
            ))}
          </SelectField>
          <NumberField
            label={t('builder.threshold')}
            min={1}
            value={value.gte}
            onChange={(gte) => {
              onChange({ ...value, gte });
            }}
          />
        </div>
      );

    case 'skill_mastered': {
      const mode =
        value.skillId !== undefined ? 'skill' : value.count === 'all' ? 'tree_all' : 'tree_n';
      return (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label={t('builder.mastered_target')}
            value={mode}
            onChange={(next) => {
              if (next === 'skill')
                onChange({ type: 'skill_mastered', skillId: options.skills[0]?.id ?? '' });
              else if (next === 'tree_all')
                onChange({
                  type: 'skill_mastered',
                  treeId: value.treeId ?? options.trees[0]?.id ?? '',
                  count: 'all',
                });
              else
                onChange({
                  type: 'skill_mastered',
                  treeId: value.treeId ?? options.trees[0]?.id ?? '',
                  count: 3,
                });
            }}
            className="min-w-52"
          >
            <option value="skill">{t('builder.mastered_skill')}</option>
            <option value="tree_n">{t('builder.mastered_tree_n')}</option>
            <option value="tree_all">{t('builder.mastered_tree_all')}</option>
          </SelectField>
          {mode === 'skill' ? (
            <SelectField
              label={t('builder.skill')}
              value={value.skillId ?? ''}
              onChange={(skillId) => {
                onChange({ type: 'skill_mastered', skillId });
              }}
              className="min-w-56"
            >
              {pick}
              {options.skills.map((s) => (
                <option key={s.id} value={s.id}>{`${s.name} · ${s.treeName}`}</option>
              ))}
            </SelectField>
          ) : (
            <SelectField
              label={t('builder.tree')}
              value={value.treeId ?? ''}
              onChange={(treeId) => {
                onChange({ ...value, treeId });
              }}
              className="min-w-48"
            >
              {pick}
              {options.trees.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </SelectField>
          )}
          {mode === 'tree_n' ? (
            <NumberField
              label={t('builder.count')}
              min={1}
              value={typeof value.count === 'number' ? value.count : 1}
              onChange={(count) => {
                onChange({ ...value, count });
              }}
            />
          ) : null}
        </div>
      );
    }

    case 'goal_completed': {
      const specific = value.goalId !== undefined;
      return (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label={t('criteria.goal_completed')}
            value={specific ? 'one' : 'any'}
            onChange={(next) => {
              onChange(
                next === 'one'
                  ? { type: 'goal_completed', goalId: options.goals[0]?.id ?? '' }
                  : { type: 'goal_completed' },
              );
            }}
            className="min-w-40"
          >
            <option value="any">{t('builder.goal_any')}</option>
            <option value="one">{t('builder.goal_specific')}</option>
          </SelectField>
          {specific ? (
            <SelectField
              label={t('builder.filter_goal')}
              value={value.goalId ?? ''}
              onChange={(goalId) => {
                onChange({ type: 'goal_completed', goalId });
              }}
              className="min-w-56"
            >
              {pick}
              {options.goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </SelectField>
          ) : (
            <>
              <SelectField
                label={t('builder.goal_size')}
                value={value.filter?.size ?? ''}
                onChange={(size) => {
                  const rest = { ...(value.filter ?? {}) };
                  if (size === '') delete rest.size;
                  else rest.size = size as (typeof GOAL_SIZES)[number];
                  onChange({
                    type: 'goal_completed',
                    ...(Object.keys(rest).length > 0 ? { filter: rest } : {}),
                  });
                }}
                className="min-w-36"
              >
                <option value="">{t('builder.any_value')}</option>
                {GOAL_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label={t('builder.filter_area')}
                value={value.filter?.areaId ?? ''}
                onChange={(areaId) => {
                  const rest = { ...(value.filter ?? {}) };
                  if (areaId === '') delete rest.areaId;
                  else rest.areaId = areaId;
                  onChange({
                    type: 'goal_completed',
                    ...(Object.keys(rest).length > 0 ? { filter: rest } : {}),
                  });
                }}
                className="min-w-40"
              >
                <option value="">{t('builder.any_value')}</option>
                {options.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </SelectField>
            </>
          )}
        </div>
      );
    }

    case 'milestone_completed':
      return (
        <SelectField
          label={t('builder.milestone')}
          value={value.milestoneId}
          onChange={(milestoneId) => {
            onChange({ ...value, milestoneId });
          }}
          className="min-w-64"
        >
          {pick}
          {options.milestones.map((m) => (
            <option key={m.id} value={m.id}>{`${m.title} · ${m.goalTitle}`}</option>
          ))}
        </SelectField>
      );

    case 'manual':
      return (
        <p id={`${idPrefix}-manual`} className="text-[12px] text-text-muted">
          {t('builder.manual_note')}
        </p>
      );

    case 'all':
    case 'any':
      return null;
  }
}

function Node({ value, onChange, onRemove, depth, options, idPrefix }: NodeProps): ReactElement {
  const { t } = useTranslation('achievements');
  const isGroup = value.type === 'all' || value.type === 'any';
  const canNest = depth < MAX_CRITERIA_DEPTH;
  const types: CriteriaType[] = [
    ...LEAF_TYPES,
    ...(canNest || isGroup ? (['all', 'any'] as const) : []),
    ...(depth === 1 ? (['manual'] as const) : []),
  ];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg-sunken/40 p-3">
      <div className="flex items-end gap-3">
        <SelectField
          label={t('builder.type')}
          value={value.type}
          onChange={(next) => {
            if (next === value.type) return;
            const type = next as CriteriaType;
            // Turning a leaf into a group keeps it as the group's first condition.
            if ((type === 'all' || type === 'any') && !isGroup) onChange({ type, of: [value] });
            else if (type === 'all' || type === 'any')
              onChange({ type, of: (value as { of: Criteria[] }).of });
            else onChange(defaultCriteria(type));
          }}
          className="min-w-56"
        >
          {types.map((type) => (
            <option key={type} value={type}>
              {t(`criteria.${type}`)}
            </option>
          ))}
        </SelectField>
        {onRemove ? (
          <IconButton
            label={t('builder.remove')}
            onClick={onRemove}
            icon={<X size={14} strokeWidth={1.75} />}
          />
        ) : null}
      </div>

      {value.type === 'all' || value.type === 'any' ? (
        <div className="flex flex-col gap-2 border-l-2 border-border pl-3">
          <p className="text-[12px] text-text-muted">
            {value.type === 'all' ? t('builder.group_all') : t('builder.group_any')}
          </p>
          {value.of.map((child, index) => (
            <Node
              key={index}
              value={child}
              depth={depth + 1}
              options={options}
              idPrefix={`${idPrefix}-${String(index)}`}
              onChange={(next) => {
                onChange({ ...value, of: value.of.map((item, i) => (i === index ? next : item)) });
              }}
              onRemove={
                value.of.length > 1
                  ? () => {
                      onChange({ ...value, of: value.of.filter((_, i) => i !== index) });
                    }
                  : undefined
              }
            />
          ))}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange({ ...value, of: [...value.of, defaultCriteria('metric')] });
              }}
            >
              <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
              {t('builder.add_condition')}
            </Button>
            {depth + 1 < MAX_CRITERIA_DEPTH ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onChange({ ...value, of: [...value.of, defaultCriteria('any')] });
                }}
              >
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                {t('builder.add_group')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <Leaf value={value} onChange={onChange} options={options} idPrefix={idPrefix} />
      )}
    </div>
  );
}

/**
 * The visual rule editor of the achievement DSL: pick a type, fill the fields from the lists of
 * the user's own goals, skills and habits, and nest AND / OR groups.
 */
export function CriteriaBuilder({
  value,
  onChange,
  idPrefix = 'criteria',
}: {
  value: Criteria;
  onChange: (next: Criteria) => void;
  idPrefix?: string;
}): ReactElement {
  const options = useOptions();
  return <Node value={value} onChange={onChange} depth={1} options={options} idPrefix={idPrefix} />;
}
