import type { Criteria, CriteriaType } from '@/domain/achievements/dsl';

/** A fresh node of a type, with sensible defaults. */
export function defaultCriteria(type: CriteriaType): Criteria {
  switch (type) {
    case 'metric':
      return { type: 'metric', metric: 'tasks_completed', gte: 10 };
    case 'streak':
      return { type: 'streak', scope: 'global', gte: 7, which: 'best' };
    case 'level':
      return { type: 'level', gte: 5 };
    case 'skill_level':
      return { type: 'skill_level', skillId: '', gte: 3 };
    case 'skill_mastered':
      return { type: 'skill_mastered', treeId: '', count: 'all' };
    case 'goal_completed':
      return { type: 'goal_completed' };
    case 'milestone_completed':
      return { type: 'milestone_completed', milestoneId: '' };
    case 'all':
      return { type: 'all', of: [defaultCriteria('metric')] };
    case 'any':
      return { type: 'any', of: [defaultCriteria('metric')] };
    case 'manual':
      return { type: 'manual' };
  }
}

/** Does the tree still have an unfilled pick (a skill, tree or milestone that was never chosen)? */
export function hasEmptyReference(criteria: Criteria): boolean {
  switch (criteria.type) {
    case 'skill_level':
      return criteria.skillId === '';
    case 'skill_mastered':
      return (criteria.skillId ?? criteria.treeId ?? '') === '';
    case 'milestone_completed':
      return criteria.milestoneId === '';
    case 'streak':
      return typeof criteria.scope === 'object' && criteria.scope.habitId === '';
    case 'all':
    case 'any':
      return criteria.of.some(hasEmptyReference);
    default:
      return false;
  }
}
