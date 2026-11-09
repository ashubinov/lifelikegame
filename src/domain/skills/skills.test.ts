import { describe, expect, it } from 'vitest';
import { diffSkillStatuses } from './changes';
import {
  ancestorsOf,
  computeTiers,
  descendantsOf,
  topologicalOrder,
  wouldCreateCycle,
} from './graph';
import {
  DEFAULT_SKILL_CURVE,
  skillLevelFromXp,
  skillLevelInfo,
  skillXpForLevel,
  skillXpToNext,
} from './levels';
import { matchSkills, resolveSkill } from './match';
import {
  computeSkillStatuses,
  nextRecommendedSkills,
  skillState,
  treeProgress,
  treeStats,
  unmetPrerequisites,
} from './state';
import { expandTemplate, SKILL_TEMPLATES } from './templates';
import { normalizeLinks, type Skill, type SkillEdge } from './types';

const curve = DEFAULT_SKILL_CURVE;
const edge = (from: string, to: string, requiredLevel = 1): SkillEdge => ({
  id: `${from}>${to}`,
  fromSkillId: from,
  toSkillId: to,
  requiredLevel,
});
const skill = (id: string, maxLevel = 10) => ({ id, maxLevel });

describe('skill level curve (docs/04-gamification.md §3)', () => {
  it('needs roundTo5(50 × 1.3^k) XP per level', () => {
    expect(skillXpToNext(0)).toBe(50);
    expect(skillXpToNext(1)).toBe(65);
    expect(skillXpToNext(4)).toBe(145);
    expect(skillXpToNext(9)).toBe(530);
  });

  it('reaches level 10 after about 2,130 XP', () => {
    const total = skillXpForLevel(10);
    expect(total).toBeGreaterThan(2100);
    expect(total).toBeLessThan(2160);
  });

  it('walks the curve: boundaries belong to the higher level', () => {
    expect(skillLevelFromXp(0, 10)).toBe(0);
    expect(skillLevelFromXp(49, 10)).toBe(0);
    expect(skillLevelFromXp(50, 10)).toBe(1);
    expect(skillLevelFromXp(114, 10)).toBe(1);
    expect(skillLevelFromXp(115, 10)).toBe(2);
  });

  it('reports progress inside the level', () => {
    const info = skillLevelInfo(75, 10);
    expect(info).toMatchObject({
      level: 1,
      xpIntoLevel: 25,
      xpForNext: 65,
      xpRemaining: 40,
      mastered: false,
    });
    expect(info.progress01).toBeCloseTo(25 / 65);
  });

  it('masters at max level and keeps the surplus as overflow', () => {
    const need = skillXpForLevel(3);
    expect(skillLevelInfo(need, 3)).toMatchObject({ level: 3, mastered: true, overflow: 0 });
    expect(skillLevelInfo(need + 40, 3)).toMatchObject({
      level: 3,
      mastered: true,
      overflow: 40,
      progress01: 1,
      xpRemaining: 0,
    });
  });

  it('treats negative XP as zero and honours a custom curve', () => {
    expect(skillLevelFromXp(-30, 10)).toBe(0);
    expect(skillXpToNext(0, { base: 100, growth: 2 })).toBe(100);
    expect(skillXpToNext(2, { base: 100, growth: 2 })).toBe(400);
  });
});

describe('prerequisite graph', () => {
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('a', 'd')];

  it('detects cycles before they are written', () => {
    expect(wouldCreateCycle(edges, 'c', 'a')).toBe(true); // c → a closes a → b → c
    expect(wouldCreateCycle(edges, 'b', 'a')).toBe(true);
    expect(wouldCreateCycle(edges, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(edges, 'd', 'c')).toBe(false);
    expect(wouldCreateCycle(edges, 'a', 'c')).toBe(false); // a shortcut is fine
    expect(wouldCreateCycle([], 'x', 'y')).toBe(false);
  });

  it('finds ancestors and descendants', () => {
    expect([...descendantsOf(edges, 'a')].sort()).toEqual(['b', 'c', 'd']);
    expect([...ancestorsOf(edges, 'c')].sort()).toEqual(['a', 'b']);
    expect(descendantsOf(edges, 'c').size).toBe(0);
  });

  it('orders prerequisites first and computes layers', () => {
    const order = topologicalOrder(['c', 'd', 'b', 'a'], edges);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('c'));
    expect(computeTiers(['a', 'b', 'c', 'd'], edges)).toEqual(
      new Map([
        ['a', 0],
        ['b', 1],
        ['c', 2],
        ['d', 1],
      ]),
    );
  });

  it('does not lose skills of a corrupted cycle', () => {
    const cyclic = [edge('a', 'b'), edge('b', 'a')];
    expect(topologicalOrder(['a', 'b', 'c'], cyclic).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('skill states', () => {
  const skills = [skill('rust'), skill('own', 5), skill('traits')];
  const edges = [edge('rust', 'own', 2), edge('own', 'traits', 3)];

  it('derives the four states', () => {
    expect(skillState({ unmet: [{}], xp: 500, mastered: true })).toBe('locked');
    expect(skillState({ unmet: [], xp: 0, mastered: false })).toBe('available');
    expect(skillState({ unmet: [], xp: 1, mastered: false })).toBe('in_progress');
    expect(skillState({ unmet: [], xp: 9999, mastered: true })).toBe('mastered');
  });

  it('lists unmet prerequisites with the current level', () => {
    const levels = new Map([['rust', 1]]);
    expect(unmetPrerequisites('own', edges, levels)).toEqual([
      { fromSkillId: 'rust', requiredLevel: 2, currentLevel: 1 },
    ]);
    expect(unmetPrerequisites('own', edges, new Map([['rust', 2]]))).toEqual([]);
    expect(unmetPrerequisites('rust', edges, levels)).toEqual([]);
  });

  it('locks dependents and keeps their XP banked', () => {
    const statuses = computeSkillStatuses(skills, edges, new Map([['own', 200]]), curve);
    expect(statuses.get('rust')?.state).toBe('available');
    const own = statuses.get('own');
    expect(own?.state).toBe('locked');
    expect(own?.bankedXp).toBe(200);
    expect(own?.effectiveLevel).toBe(0);
    expect(own?.unmet).toEqual([{ fromSkillId: 'rust', requiredLevel: 2, currentLevel: 0 }]);
  });

  it('unlocks when the prerequisite reaches the level and the banked XP counts at once', () => {
    const xp = new Map([
      ['rust', skillXpForLevel(2)],
      ['own', 200],
    ]);
    const statuses = computeSkillStatuses(skills, edges, xp, curve);
    const own = statuses.get('own');
    expect(own?.state).toBe('in_progress');
    expect(own?.bankedXp).toBe(0);
    expect(own?.effectiveLevel).toBe(skillLevelFromXp(200, 5));
    expect(own?.effectiveLevel).toBeGreaterThan(0);
  });

  it('a locked skill counts as level 0 for what depends on it', () => {
    // traits needs own at level 3, but own is itself locked: its banked XP must not unlock traits.
    const xp = new Map([
      ['own', skillXpForLevel(5)],
      ['traits', 80],
    ]);
    const statuses = computeSkillStatuses(skills, edges, xp, curve);
    expect(statuses.get('own')?.state).toBe('locked');
    expect(statuses.get('traits')?.state).toBe('locked');
    expect(statuses.get('traits')?.bankedXp).toBe(80);
  });

  it('is evaluated in dependency order regardless of the input order', () => {
    const xp = new Map([
      ['rust', skillXpForLevel(2)],
      ['own', skillXpForLevel(3)],
      ['traits', 10],
    ]);
    const statuses = computeSkillStatuses([...skills].reverse(), edges, xp, curve);
    expect(statuses.get('own')?.state).toBe('in_progress');
    expect(statuses.get('traits')?.state).toBe('in_progress');
  });

  it('computes tree progress from unlocked levels', () => {
    const xp = new Map([
      ['rust', skillXpForLevel(5)],
      ['own', skillXpForLevel(5)], // mastered once unlocked (max 5)
    ]);
    const statuses = computeSkillStatuses(skills, edges, xp, curve);
    // rust 5/10 + own 5/5 + traits 0/10 = 10 / 25
    expect(treeProgress(skills, statuses)).toBeCloseTo(10 / 25);
    // own is mastered, so traits (needs own at level 3) is open.
    expect(treeStats(skills, statuses)).toMatchObject({
      total: 3,
      mastered: 1,
      inProgress: 1,
      available: 1,
      locked: 0,
    });
    expect(treeProgress([], new Map())).toBe(0);
  });

  it('counts banked XP for nothing in tree progress', () => {
    const statuses = computeSkillStatuses(skills, edges, new Map([['own', 500]]), curve);
    expect(treeProgress(skills, statuses)).toBe(0);
  });
});

describe('changes between two states', () => {
  const skills = [skill('a'), skill('b')];
  const edges = [edge('a', 'b', 1)];

  it('reports level-ups, mastery and unlocks', () => {
    const before = computeSkillStatuses(skills, edges, new Map([['b', 60]]), curve);
    const after = computeSkillStatuses(
      skills,
      edges,
      new Map([
        ['a', 60],
        ['b', 60],
      ]),
      curve,
    );
    const changes = diffSkillStatuses(before, after);
    expect(changes.unlocked).toEqual(['b']);
    expect(changes.levelUps).toEqual([{ skillId: 'a', from: 0, to: 1 }]);
    expect(changes.mastered).toEqual([]);
  });

  it('reports mastery', () => {
    const one = [skill('a', 2)];
    const before = computeSkillStatuses(one, [], new Map([['a', 100]]), curve);
    const after = computeSkillStatuses(one, [], new Map([['a', 115]]), curve);
    expect(diffSkillStatuses(before, after)).toEqual({
      levelUps: [{ skillId: 'a', from: 1, to: 2 }],
      mastered: ['a'],
      unlocked: [],
    });
  });

  it('reports nothing when nothing crossed a boundary', () => {
    const before = computeSkillStatuses(skills, edges, new Map([['a', 10]]), curve);
    const after = computeSkillStatuses(skills, edges, new Map([['a', 20]]), curve);
    expect(diffSkillStatuses(before, after)).toEqual({ levelUps: [], mastered: [], unlocked: [] });
  });
});

describe('recommendations', () => {
  it('puts the skill that unlocks a dependent soonest first', () => {
    const skills = [skill('a'), skill('b'), skill('c'), skill('d')];
    const edges = [edge('a', 'c', 2), edge('b', 'd', 1)];
    const xp = new Map([['a', 60]]);
    const statuses = computeSkillStatuses(skills, edges, xp, curve);
    const result = nextRecommendedSkills(skills, edges, statuses, curve);
    // a needs 115 for level 2 (55 left); b needs 50 for level 1 (50 left).
    expect(result.map((r) => r.skillId)).toEqual(['b', 'a']);
    expect(result[0]).toMatchObject({ unlocks: ['d'], xpToUnlock: 50 });
    expect(result[1]).toMatchObject({ unlocks: ['c'], xpToUnlock: 55 });
  });

  it('ignores dependents that still miss another prerequisite', () => {
    const skills = [skill('a'), skill('b'), skill('c')];
    const edges = [edge('a', 'c', 1), edge('b', 'c', 1)];
    const statuses = computeSkillStatuses(skills, edges, new Map(), curve);
    const result = nextRecommendedSkills(skills, edges, statuses, curve);
    expect(result.every((r) => r.xpToUnlock === null)).toBe(true);
  });

  it('skips locked and mastered skills; in-progress comes before untouched', () => {
    const skills = [skill('a', 1), skill('b'), skill('c'), skill('d')];
    const edges = [edge('b', 'd', 5)];
    const xp = new Map([
      ['a', 50],
      ['c', 10],
    ]);
    const statuses = computeSkillStatuses(skills, edges, xp, curve);
    const result = nextRecommendedSkills(skills, edges, statuses, curve);
    const ids = result.map((r) => r.skillId);
    expect(ids).not.toContain('a'); // mastered
    expect(ids).not.toContain('d'); // locked
    expect(ids[0]).toBe('b'); // it unlocks d
    expect(ids.indexOf('c')).toBeGreaterThan(-1);
  });

  it('honours the limit', () => {
    const skills = [skill('a'), skill('b'), skill('c')];
    const statuses = computeSkillStatuses(skills, [], new Map(), curve);
    expect(nextRecommendedSkills(skills, [], statuses, curve, 2)).toHaveLength(2);
  });
});

describe('matching', () => {
  const list = [{ name: 'Ownership' }, { name: 'Traits & generics' }, { name: 'Async' }];
  it('finds by prefix, word prefix and hyphenated words', () => {
    expect(resolveSkill('own', list)?.name).toBe('Ownership');
    expect(resolveSkill('generics', list)?.name).toBe('Traits & generics');
    expect(matchSkills('', list)).toHaveLength(3);
    expect(resolveSkill('zzz', list)).toBeUndefined();
  });

  it('ignores case and ё/е', () => {
    expect(resolveSkill('ЕЖ', [{ name: 'Ёжик' }])?.name).toBe('Ёжик');
  });
});

describe('links and templates', () => {
  it('normalises links: duplicates collapse, the weight defaults to 1', () => {
    expect(
      normalizeLinks([{ skillId: 'a' }, { skillId: 'b', weight: 2 }, { skillId: 'a', weight: 3 }]),
    ).toEqual([
      { skillId: 'a', weight: 3 },
      { skillId: 'b', weight: 2 },
    ]);
    expect(() => normalizeLinks([{ skillId: 'a', weight: 0 }])).toThrow();
  });

  it('every template is a valid DAG with known keys', () => {
    expect(SKILL_TEMPLATES).toHaveLength(6);
    for (const template of SKILL_TEMPLATES) {
      const expanded = expandTemplate(template, (key) => key);
      expect(expanded.skills.length).toBeGreaterThanOrEqual(5);
      expect(expanded.edges).toHaveLength(template.edges.length);
      const edges = expanded.edges.map((e) => ({
        fromSkillId: String(e.from),
        toSkillId: String(e.to),
      }));
      const built: typeof edges = [];
      for (const e of edges) {
        expect(wouldCreateCycle(built, e.fromSkillId, e.toSkillId)).toBe(false);
        built.push(e);
      }
      const keys = new Set(template.skills.map((s) => s.key));
      expect(keys.size).toBe(template.skills.length);
    }
  });
});

describe('layout and outline', () => {
  const full = (id: string, name = id): Skill => ({
    id,
    treeId: 't',
    name,
    description: null,
    icon: null,
    color: null,
    maxLevel: 10,
    tier: 0,
    posX: null,
    posY: null,
    resources: [],
    masteryCriteria: null,
    notePath: null,
    source: 'user',
    proposalId: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
  });

  it('puts every skill on its tier, top-to-bottom or left-to-right', async () => {
    const { tierLayout, NODE_WIDTH } = await import('./layout');
    const skills = [full('a'), full('b'), full('c'), full('d')];
    const edges = [edge('a', 'b'), edge('a', 'c'), edge('b', 'd'), edge('c', 'd')];
    const down = tierLayout(skills, edges, 'TB');
    expect(down.get('a')?.y).toBeLessThan(down.get('b')?.y ?? 0);
    expect(down.get('b')?.y).toBe(down.get('c')?.y);
    expect(down.get('b')?.x).not.toBe(down.get('c')?.x);
    expect(down.get('d')?.y).toBeGreaterThan(down.get('b')?.y ?? 0);
    // a single skill above two is centred over them
    expect((down.get('a')?.x ?? 0) + NODE_WIDTH / 2).toBeCloseTo(
      ((down.get('b')?.x ?? 0) + (down.get('c')?.x ?? 0) + NODE_WIDTH) / 2,
    );
    const right = tierLayout(skills, edges, 'LR');
    expect(right.get('a')?.x).toBeLessThan(right.get('b')?.x ?? 0);
    expect(right.get('b')?.x).toBe(right.get('c')?.x);
  });

  it('nests each skill once, under its shallowest prerequisite', async () => {
    const { buildOutline } = await import('./layout');
    const skills = [full('a'), full('b'), full('c'), full('d'), full('lone')];
    const edges = [edge('a', 'b'), edge('b', 'c'), edge('a', 'c'), edge('c', 'd'), edge('b', 'd')];
    const outline = buildOutline(skills, edges);
    expect(outline.map((n) => n.skill.id)).toEqual(['a', 'lone']);
    const a = outline[0];
    // c needs a (tier 0) and b (tier 1): it nests under a; b under a too
    expect(a?.children.map((n) => n.skill.id)).toEqual(['b', 'c']);
    expect(a?.children[1]?.otherPrerequisites.map((s) => s.id)).toEqual(['b']);
    // d needs b (tier 1) and c (tier 2): nests under b
    expect(a?.children[0]?.children.map((n) => n.skill.id)).toEqual(['d']);
    const count = (nodes: typeof outline): number =>
      nodes.reduce((sum, n) => sum + 1 + count(n.children), 0);
    expect(count(outline)).toBe(5);
  });
});
