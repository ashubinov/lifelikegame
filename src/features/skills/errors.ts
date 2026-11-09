export type SkillErrorCode =
  | 'not_found'
  | 'tree_not_found'
  | 'goal_not_found'
  | 'cycle'
  | 'duplicate'
  | 'self'
  | 'cross_tree'
  | 'skill_locked'
  | 'invalid_resource';

/** A skill rule was broken (a loop, a locked skill under strict locks, a missing record…). */
export class SkillError extends Error {
  constructor(
    readonly code: SkillErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SkillError';
  }
}
