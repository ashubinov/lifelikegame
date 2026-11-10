/**
 * A large, realistic proposal for tests (docs/ai/tools-and-proposals.md acceptance criteria):
 * a goal, 5 milestones, 15 tasks, a tree of 12 skills with prerequisites and 6 achievements.
 * Dates are chosen for a clock at 2026-11-07.
 */
export function bigProposal(): Record<string, unknown>[] {
  const ops: Record<string, unknown>[] = [
    { op: 'create_area', name: 'Learning' },
    {
      op: 'create_goal',
      tempId: '$g1',
      title: 'Learn Rust for a backend job',
      why: 'Change careers',
      areaName: 'Learning',
      size: 'large',
      targetDate: '2027-05-31',
      progressMode: 'tasks',
    },
    ...[
      ['$m1', 'Syntax and tooling', '2026-12-01'],
      ['$m2', 'Ownership and borrowing', '2027-01-15'],
      ['$m3', 'Traits and generics', '2027-02-20'],
      ['$m4', 'Async and Tokio', '2027-04-01'],
      ['$m5', 'A deployed service', '2027-05-15'],
    ].map(([tempId, title, dueDate], index) => ({
      op: 'create_milestone',
      tempId,
      goalRef: '$g1',
      title,
      dueDate,
      order: index + 1,
    })),
    { op: 'create_skill_tree', tempId: '$tr1', name: 'Rust Backend', goalRef: '$g1', icon: 'code' },
  ];

  const skills = [
    '$s1:Syntax',
    '$s2:Cargo',
    '$s3:Ownership',
    '$s4:Borrowing',
    '$s5:Structs and enums',
    '$s6:Traits',
    '$s7:Generics',
    '$s8:Error handling',
    '$s9:Async',
    '$s10:Tokio',
    '$s11:Axum',
    '$s12:Testing',
  ];
  for (const entry of skills) {
    const [tempId, name] = entry.split(':');
    ops.push({
      op: 'create_skill',
      tempId,
      treeRef: '$tr1',
      name,
      masteryCriteria: `Can use ${name} without looking it up`,
      maxLevel: 5,
      icon: 'not-a-real-icon',
      resources: [{ title: 'The Rust Programming Language', kind: 'book' }],
    });
  }
  const edges: [string, string][] = [
    ['$s1', '$s3'],
    ['$s2', '$s3'],
    ['$s3', '$s4'],
    ['$s1', '$s5'],
    ['$s4', '$s6'],
    ['$s5', '$s6'],
    ['$s6', '$s7'],
    ['$s5', '$s8'],
    ['$s7', '$s9'],
    ['$s8', '$s9'],
    ['$s9', '$s10'],
    ['$s10', '$s11'],
    ['$s8', '$s12'],
    ['$s11', '$s12'],
  ];
  for (const [fromRef, toRef] of edges) ops.push({ op: 'create_skill_edge', fromRef, toRef });

  for (let i = 1; i <= 15; i += 1) {
    const day = String(7 + i).padStart(2, '0');
    ops.push({
      op: 'create_task',
      tempId: `$t${String(i)}`,
      title: `Study chapter ${String(i)} of the Rust book`,
      difficulty: 'medium',
      estimateMinutes: 60,
      scheduledDate: `2026-11-${day}`,
      goalRef: '$g1',
      milestoneRef: i <= 8 ? '$m1' : '$m2',
      skillRefs: [{ ref: i <= 8 ? '$s1' : '$s3', weight: 1 }],
      ...(i === 15 ? { parentRef: '$t14' } : {}),
    });
  }

  ops.push(
    {
      op: 'create_achievement',
      title: 'Rustacean',
      description: 'Finish the goal',
      rarity: 'epic',
      icon: 'trophy',
      criteria: { type: 'goal_completed', goalId: '$g1' },
    },
    {
      op: 'create_achievement',
      title: 'Whole tree',
      description: 'Master every skill',
      rarity: 'legendary',
      hidden: true,
      criteria: { type: 'skill_mastered', treeId: '$tr1', count: 'all' },
    },
    {
      op: 'create_achievement',
      title: 'Ten chapters',
      description: 'Ten tasks of the goal',
      rarity: 'uncommon',
      criteria: { type: 'metric', metric: 'tasks_completed', gte: 10, filter: { goalId: '$g1' } },
    },
    {
      op: 'create_achievement',
      title: 'Two weeks',
      description: 'A 14 day streak',
      rarity: 'rare',
      criteria: { type: 'streak', scope: 'global', gte: 14 },
    },
    {
      op: 'create_achievement',
      title: 'Borrow checker',
      description: 'Ownership at level 3',
      rarity: 'common',
      criteria: { type: 'skill_level', skillId: '$s3', gte: 3 },
    },
    {
      op: 'create_achievement',
      title: 'Level five',
      description: 'Reach level 5',
      rarity: 'common',
      criteria: { type: 'level', gte: 5 },
    },
  );
  return ops;
}
