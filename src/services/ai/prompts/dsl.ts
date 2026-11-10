import { FILTER_KEYS, METRICS, METRIC_NAMES } from '@/domain/achievements/metrics';

/**
 * A compact description of the achievement criteria DSL for the prompt. The metric list is
 * generated from the registry, so the prompt can never name a metric the evaluator rejects.
 */
export function dslSummary(): string {
  const metrics = METRIC_NAMES.map((name) => {
    const def = METRICS[name];
    const filters = def.filters.length > 0 ? ` [filter: ${def.filters.join(', ')}]` : '';
    const window = def.windowRequired ? ' [window required]' : def.windowable ? ' [window ok]' : '';
    return `  - ${name}${filters}${window}`;
  }).join('\n');
  return [
    'Achievement criteria are ONE JSON object of these node types:',
    '  {"type":"metric","metric":<name>,"gte":<number>,"filter"?:{...},"window"?:{"days":N}|{"period":"day"|"week"|"month"}}',
    '  {"type":"streak","scope":"global"|"any_habit"|{"habitId":<id>},"gte":<days>}',
    '  {"type":"level","gte":<level>}',
    '  {"type":"skill_level","skillId":<id>,"gte":<level>}',
    '  {"type":"skill_mastered","skillId":<id>}  or  {"type":"skill_mastered","treeId":<id>,"count":N|"all"}',
    '  {"type":"goal_completed","goalId"?:<id>}',
    '  {"type":"milestone_completed","milestoneId":<id>}',
    '  {"type":"all","of":[...]} (AND)   {"type":"any","of":[...]} (OR)',
    `Filter keys: ${FILTER_KEYS.join(', ')}. A filter must be one the metric accepts. Nest at most 4 levels. Do NOT use "manual".`,
    'Metrics:',
    metrics,
    'Use temp ids ("$g1", "$s2") for goals, skills and trees you create in the same proposal.',
  ].join('\n');
}
