import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { applyMigrations, createTestDb, loadMigrationFiles } from '@tests/utils/sqlite';

/** docs/02-data-model.md — "The column lists below are the contract." */
const EXPECTED_COLUMNS: Record<string, string[]> = {
  profile: [
    'id',
    'display_name',
    'avatar_path',
    'avatar_frame_id',
    'title_id',
    'bio',
    'showcase_achievement_ids',
    'freeze_tokens',
    'best_streak',
    'onboarding_completed',
    'created_at',
    'updated_at',
  ],
  settings: ['key', 'value', 'updated_at'],
  themes: ['id', 'name', 'is_builtin', 'tokens', 'created_at', 'updated_at'],
  day_closures: ['date', 'closed_at', 'summary'],
  areas: ['id', 'name', 'color', 'icon', 'sort_order', 'archived_at', 'created_at', 'updated_at'],
  goals: [
    'id',
    'parent_goal_id',
    'area_id',
    'title',
    'description',
    'why',
    'status',
    'priority',
    'size',
    'progress_mode',
    'metric_unit',
    'metric_start',
    'metric_target',
    'metric_current',
    'manual_progress',
    'include_subgoals', // added by 0002_goals
    'start_date',
    'target_date',
    'completed_at',
    'color',
    'icon',
    'note_path',
    'source',
    'proposal_id',
    'sort_order',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  goal_metric_logs: ['id', 'goal_id', 'value', 'note', 'logged_at'],
  milestones: [
    'id',
    'goal_id',
    'title',
    'description',
    'sort_order',
    'status',
    'due_date',
    'completed_at',
    'xp_reward',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  goal_skills: ['goal_id', 'skill_id'],
  tasks: [
    'id',
    'parent_task_id',
    'goal_id',
    'milestone_id',
    'habit_id',
    'title',
    'description',
    'status',
    'priority',
    'difficulty',
    'xp_override',
    'estimate_minutes',
    'scheduled_date',
    'scheduled_time',
    'duration_minutes',
    'due_date',
    'recurrence',
    'recurrence_parent_id',
    'completed_at',
    'completed_date',
    'rollover_count',
    'source',
    'proposal_id',
    'note_path',
    'sort_order',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  task_skills: ['task_id', 'skill_id', 'weight'],
  tags: ['id', 'name', 'color'],
  task_tags: ['task_id', 'tag_id'],
  goal_tags: ['goal_id', 'tag_id'],
  habits: [
    'id',
    'title',
    'description',
    'kind',
    'target_value',
    'schedule',
    'difficulty',
    'goal_id',
    'skill_id',
    'reminder_time',
    'color',
    'icon',
    'freeze_tokens',
    'active',
    'source',
    'proposal_id',
    'start_date', // added by 0003_habits
    'sort_order',
    'created_at',
    'updated_at',
    'archived_at',
    'deleted_at',
  ],
  habit_logs: ['id', 'habit_id', 'date', 'value', 'status', 'note', 'created_at'],
  skill_trees: [
    'id',
    'name',
    'description',
    'icon',
    'color',
    'goal_id',
    'source',
    'proposal_id',
    'sort_order',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  skills: [
    'id',
    'tree_id',
    'name',
    'description',
    'icon',
    'color',
    'max_level',
    'tier',
    'pos_x',
    'pos_y',
    'resources',
    'mastery_criteria',
    'note_path',
    'source',
    'proposal_id',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  skill_edges: ['id', 'from_skill_id', 'to_skill_id', 'required_level'],
  xp_events: [
    'id',
    'amount',
    'reason',
    'source_type',
    'source_id',
    'skill_id',
    'counts_for_profile',
    'logical_date',
    'meta',
    'created_at',
    'reverted_at',
  ],
  level_history: ['id', 'level', 'reached_at', 'total_xp_at'],
  achievements: [
    'id',
    'key',
    'title',
    'description',
    'icon',
    'rarity',
    'category',
    'criteria',
    'hidden',
    'xp_reward',
    'reward_cosmetic_id',
    'goal_id',
    'skill_id',
    'tree_id',
    'source',
    'proposal_id',
    'progress_current',
    'progress_target',
    'unlocked_at',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  cosmetics: ['id', 'type', 'key', 'name', 'asset', 'unlock', 'unlocked_at'],
  notes: [
    'id',
    'path',
    'title',
    'kind',
    'entity_type',
    'entity_id',
    'frontmatter',
    'content_hash',
    'word_count',
    'file_mtime',
    'created_at',
    'updated_at',
    'deleted_at',
    'origin', // added by 0005_notes
  ],
  note_links: ['id', 'from_note_id', 'target_raw', 'to_note_id', 'kind'],
  note_tags: ['note_id', 'tag'],
  notes_fts: ['path', 'title', 'body'],
  entity_links: ['id', 'from_type', 'from_id', 'to_type', 'to_id', 'relation', 'created_at'],
  reviews: [
    'id',
    'type',
    'period_start',
    'period_end',
    'mood',
    'energy',
    'answers',
    'top3_next',
    'ai_summary',
    'note_path',
    'xp_event_id',
    'created_at',
    'updated_at',
  ],
  focus_sessions: [
    'id',
    'task_id',
    'skill_id',
    'planned_minutes',
    'started_at',
    'ended_at',
    'actual_minutes',
    'completed',
    'interrupted_reason',
  ],
  reminders: [
    'id',
    'entity_type',
    'entity_id',
    'title',
    'body',
    'fire_at',
    'repeat',
    'delivered_at',
    'snoozed_until',
    'created_at',
    'kind', // added by 0007_reminders
    'status', // added by 0007_reminders
    'dedupe_key', // added by 0007_reminders
    'payload', // added by 0007_reminders
  ],
  activity_log: ['id', 'type', 'payload', 'logical_date', 'created_at'],
  ai_providers: [
    'id',
    'name',
    'kind',
    'base_url',
    'model',
    'enabled',
    'priority',
    'supports_tools',
    'supports_json',
    'context_tokens',
    'rpm_limit',
    'rpd_limit',
    'tpm_limit',
    'extra_headers',
    'key_ref',
    'cooldown_until',
    'created_at',
    'updated_at',
  ],
  ai_usage: [
    'id',
    'provider_id',
    'model',
    'started_at',
    'latency_ms',
    'tokens_in',
    'tokens_out',
    'status',
    'logical_date',
  ],
  ai_conversations: [
    'id',
    'title',
    'context_type',
    'context_id',
    'created_at',
    'updated_at',
    'archived_at',
    'mode', // added by 0006_ai
  ],
  ai_messages: [
    'id',
    'conversation_id',
    'role',
    'content',
    'tool_calls',
    'tool_call_id',
    'provider_id',
    'proposal_id',
    'created_at',
    'model', // added by 0006_ai
    'prompt_version', // added by 0006_ai
  ],
  ai_proposals: [
    'id',
    'conversation_id',
    'title',
    'summary',
    'status',
    'operations',
    'apply_result',
    'created_at',
    'applied_at',
    'reverted_at',
  ],
  ai_memory: ['id', 'content', 'updated_at'],
};

function columnsOf(raw: Database.Database, table: string): string[] {
  const rows = raw.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {
    name: string;
  }[];
  return rows.map((row) => row.name);
}

describe('0001_init migration', () => {
  it('is the first migration file and applies cleanly to an empty database', () => {
    const files = loadMigrationFiles();
    expect(files[0]?.version).toBe(1);
    expect(files.map((f) => f.version)).toEqual(files.map((_, i) => i + 1));
    expect(() => createTestDb()).not.toThrow();
  });

  it('creates exactly the tables of the data model', () => {
    const { raw } = createTestDb();
    const rows = raw
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'notes_fts_%'`,
      )
      .all() as { name: string }[];
    expect(rows.map((r) => r.name).sort()).toEqual(Object.keys(EXPECTED_COLUMNS).sort());
  });

  it.each(Object.entries(EXPECTED_COLUMNS))(
    'table %s has exactly the documented columns',
    (table, expected) => {
      const { raw } = createTestDb();
      expect(columnsOf(raw, table).sort()).toEqual([...expected].sort());
    },
  );

  it('indexes every foreign-key column (as the first column of some index)', () => {
    const { raw } = createTestDb();
    const tables = Object.keys(EXPECTED_COLUMNS).filter((t) => t !== 'notes_fts');
    const missing: string[] = [];
    for (const table of tables) {
      const fks = raw
        .prepare(`SELECT "from" AS col FROM pragma_foreign_key_list('${table}')`)
        .all() as {
        col: string;
      }[];
      const indexes = raw.prepare(`SELECT name FROM pragma_index_list('${table}')`).all() as {
        name: string;
      }[];
      const leading = new Set(
        indexes.map(
          (index) =>
            (
              raw
                .prepare(`SELECT name FROM pragma_index_info('${index.name}') WHERE seqno = 0`)
                .get() as {
                name: string;
              }
            ).name,
        ),
      );
      for (const { col } of fks) if (!leading.has(col)) missing.push(`${table}.${col}`);
    }
    expect(missing).toEqual([]);
  });

  it('indexes the documented filter columns', () => {
    const { raw } = createTestDb();
    const indexed = (table: string, column: string): boolean => {
      const indexes = raw.prepare(`SELECT name FROM pragma_index_list('${table}')`).all() as {
        name: string;
      }[];
      return indexes.some(
        (index) =>
          (
            raw
              .prepare(`SELECT name FROM pragma_index_info('${index.name}') WHERE seqno = 0`)
              .get() as {
              name: string;
            }
          ).name === column,
      );
    };
    expect(indexed('tasks', 'scheduled_date')).toBe(true);
    expect(indexed('tasks', 'status')).toBe(true);
    expect(indexed('tasks', 'due_date')).toBe(true);
    expect(indexed('habit_logs', 'date')).toBe(true);
    expect(indexed('xp_events', 'logical_date')).toBe(true);
    expect(indexed('xp_events', 'created_at')).toBe(true);
    expect(indexed('activity_log', 'logical_date')).toBe(true);
    expect(indexed('goals', 'status')).toBe(true);
  });

  it('passes the foreign key integrity check', () => {
    const { raw } = createTestDb();
    expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('seeds exactly one profile row with id "me" and nothing else', () => {
    // Only 0001 applied: later migrations seed their own content (see the 0002 block below).
    const { raw } = createTestDb({ migrate: false });
    applyMigrations(raw, 1);
    const profiles = raw.prepare('SELECT * FROM profile').all() as Record<string, unknown>[];
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      id: 'me',
      display_name: '',
      onboarding_completed: 0,
      freeze_tokens: 0,
    });
    expect(profiles[0]?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    for (const table of ['settings', 'goals', 'tasks', 'xp_events', 'cosmetics', 'areas']) {
      expect(raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });

  it('refuses a second profile row', () => {
    const { raw } = createTestDb();
    expect(() => raw.prepare("INSERT INTO profile (id) VALUES ('other')").run()).toThrow(/CHECK/);
  });
});

describe('0002_goals migration', () => {
  it('seeds the six life areas in order, with colours and lucide icons', () => {
    const { raw } = createTestDb();
    const areas = raw.prepare('SELECT * FROM areas ORDER BY sort_order').all() as {
      id: string;
      name: string;
      color: string;
      icon: string;
      sort_order: number;
      archived_at: string | null;
    }[];
    expect(areas.map((area) => area.name)).toEqual([
      'Здоровье',
      'Карьера',
      'Обучение',
      'Финансы',
      'Отношения',
      'Разум/Хобби',
    ]);
    for (const area of areas) {
      expect(area.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(area.icon).toMatch(/^[a-z-]+$/);
      expect(area.archived_at).toBeNull();
    }
    expect(new Set(areas.map((area) => area.id)).size).toBe(6);
  });

  it('adds goals.include_subgoals (0/1, default 0) and keeps existing goals valid', () => {
    const { raw } = createTestDb({ migrate: false });
    applyMigrations(raw, 1);
    raw.prepare("INSERT INTO goals (id, title) VALUES ('old', 'Existing goal')").run();
    // An installation upgrading from M1: run only the new migration over the existing data.
    const second = loadMigrationFiles().find((file) => file.version === 2);
    raw.exec('BEGIN');
    raw.exec(second?.sql ?? '');
    raw.exec('COMMIT');
    const row = raw.prepare("SELECT include_subgoals FROM goals WHERE id = 'old'").get() as {
      include_subgoals: number;
    };
    expect(row.include_subgoals).toBe(0);
    expect(() =>
      raw.prepare("INSERT INTO goals (id, title, include_subgoals) VALUES ('bad', 'x', 2)").run(),
    ).toThrow(/CHECK/);
  });

  it('deleting an area keeps its goals (area_id becomes NULL)', () => {
    const { raw } = createTestDb();
    const area = raw.prepare('SELECT id FROM areas LIMIT 1').get() as { id: string };
    raw.prepare("INSERT INTO goals (id, title, area_id) VALUES ('g', 'x', ?)").run(area.id);
    raw.prepare('DELETE FROM areas WHERE id = ?').run(area.id);
    expect(raw.prepare("SELECT area_id FROM goals WHERE id = 'g'").get()).toEqual({
      area_id: null,
    });
  });

  it('cascades milestones and metric logs when a goal is hard-deleted', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO goals (id, title) VALUES ('g', 'x')").run();
    raw.prepare("INSERT INTO milestones (id, goal_id, title) VALUES ('m', 'g', 'step')").run();
    raw.prepare("INSERT INTO goal_metric_logs (id, goal_id, value) VALUES ('l', 'g', 1)").run();
    raw.prepare("DELETE FROM goals WHERE id = 'g'").run();
    expect(raw.prepare('SELECT COUNT(*) AS n FROM milestones').get()).toEqual({ n: 0 });
    expect(raw.prepare('SELECT COUNT(*) AS n FROM goal_metric_logs').get()).toEqual({ n: 0 });
  });
});

describe('0003_habits migration', () => {
  it('adds a nullable habits.start_date and keeps existing habits valid', () => {
    const { raw } = createTestDb({ migrate: false });
    applyMigrations(raw, 2);
    raw.prepare("INSERT INTO habits (id, title) VALUES ('old', 'Existing habit')").run();
    const third = loadMigrationFiles().find((file) => file.version === 3);
    raw.exec('BEGIN');
    raw.exec(third?.sql ?? '');
    raw.exec('COMMIT');
    expect(raw.prepare("SELECT start_date FROM habits WHERE id = 'old'").get()).toEqual({
      start_date: null,
    });
    raw.prepare("UPDATE habits SET start_date = '2026-11-01' WHERE id = 'old'").run();
    expect(raw.prepare("SELECT start_date FROM habits WHERE id = 'old'").get()).toEqual({
      start_date: '2026-11-01',
    });
  });

  it('keeps one log per habit and day', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO habits (id, title) VALUES ('h', 'x')").run();
    raw
      .prepare("INSERT INTO habit_logs (id, habit_id, date) VALUES ('a', 'h', '2026-11-07')")
      .run();
    expect(() =>
      raw
        .prepare("INSERT INTO habit_logs (id, habit_id, date) VALUES ('b', 'h', '2026-11-07')")
        .run(),
    ).toThrow(/UNIQUE/);
  });
});

describe('schema invariants', () => {
  it('rejects updating xp_events.amount but allows reverting', () => {
    const { raw } = createTestDb();
    raw
      .prepare(
        `INSERT INTO xp_events (id, amount, reason, logical_date) VALUES ('e1', 20, 'task', '2026-11-07')`,
      )
      .run();
    expect(() => raw.prepare("UPDATE xp_events SET amount = 999 WHERE id = 'e1'").run()).toThrow(
      /immutable/,
    );
    raw
      .prepare("UPDATE xp_events SET reverted_at = '2026-11-07T10:00:00.000Z' WHERE id = 'e1'")
      .run();
    expect(raw.prepare("SELECT amount, reverted_at FROM xp_events WHERE id = 'e1'").get()).toEqual({
      amount: 20,
      reverted_at: '2026-11-07T10:00:00.000Z',
    });
  });

  it('allows negative XP amounts (penalties)', () => {
    const { raw } = createTestDb();
    expect(() =>
      raw
        .prepare(
          `INSERT INTO xp_events (id, amount, reason, logical_date) VALUES ('p1', -25, 'penalty_overdue', '2026-11-07')`,
        )
        .run(),
    ).not.toThrow();
  });

  it('keeps one habit log per habit and date', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO habits (id, title) VALUES ('h1', 'Read')").run();
    raw
      .prepare("INSERT INTO habit_logs (id, habit_id, date) VALUES ('l1', 'h1', '2026-11-07')")
      .run();
    expect(() =>
      raw
        .prepare("INSERT INTO habit_logs (id, habit_id, date) VALUES ('l2', 'h1', '2026-11-07')")
        .run(),
    ).toThrow(/UNIQUE/);
    expect(() =>
      raw
        .prepare("INSERT INTO habit_logs (id, habit_id, date) VALUES ('l3', 'h1', '2026-11-08')")
        .run(),
    ).not.toThrow();
  });

  it('forbids skill self-loops and duplicate edges', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO skill_trees (id, name) VALUES ('t', 'Tree')").run();
    for (const id of ['a', 'b']) {
      raw.prepare("INSERT INTO skills (id, tree_id, name) VALUES (?, 't', ?)").run(id, id);
    }
    expect(() =>
      raw
        .prepare("INSERT INTO skill_edges (id, from_skill_id, to_skill_id) VALUES ('e0', 'a', 'a')")
        .run(),
    ).toThrow(/CHECK/);
    raw
      .prepare("INSERT INTO skill_edges (id, from_skill_id, to_skill_id) VALUES ('e1', 'a', 'b')")
      .run();
    expect(() =>
      raw
        .prepare("INSERT INTO skill_edges (id, from_skill_id, to_skill_id) VALUES ('e2', 'a', 'b')")
        .run(),
    ).toThrow(/UNIQUE/);
  });

  it('enforces foreign keys and their ON DELETE rules', () => {
    const { raw } = createTestDb();
    // Dangling reference is rejected.
    expect(() =>
      raw.prepare("INSERT INTO milestones (id, goal_id, title) VALUES ('m', 'nope', 'x')").run(),
    ).toThrow(/FOREIGN KEY/);

    raw.prepare("INSERT INTO goals (id, title) VALUES ('g', 'Goal')").run();
    raw.prepare("INSERT INTO milestones (id, goal_id, title) VALUES ('m', 'g', 'Step')").run();
    raw
      .prepare(
        "INSERT INTO tasks (id, title, goal_id, milestone_id) VALUES ('t', 'Task', 'g', 'm')",
      )
      .run();
    raw.prepare("INSERT INTO tasks (id, title, parent_task_id) VALUES ('sub', 'Sub', 't')").run();

    // goals -> milestones CASCADE; tasks.goal_id / milestone_id SET NULL.
    raw.prepare("DELETE FROM goals WHERE id = 'g'").run();
    expect(raw.prepare('SELECT COUNT(*) AS n FROM milestones').get()).toEqual({ n: 0 });
    expect(raw.prepare("SELECT goal_id, milestone_id FROM tasks WHERE id = 't'").get()).toEqual({
      goal_id: null,
      milestone_id: null,
    });

    // tasks -> subtasks CASCADE.
    raw.prepare("DELETE FROM tasks WHERE id = 't'").run();
    expect(raw.prepare('SELECT COUNT(*) AS n FROM tasks').get()).toEqual({ n: 0 });
  });

  it('validates boolean and range columns', () => {
    const { raw } = createTestDb();
    expect(() =>
      raw.prepare("INSERT INTO goals (id, title, priority) VALUES ('g', 'x', 9)").run(),
    ).toThrow(/CHECK/);
    expect(() =>
      raw
        .prepare("INSERT INTO ai_providers (id, name, base_url, enabled) VALUES ('p', 'x', 'u', 2)")
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      raw
        .prepare(
          "INSERT INTO reviews (id, type, period_start, period_end, mood) VALUES ('r','daily','a','b',6)",
        )
        .run(),
    ).toThrow(/CHECK/);
  });

  it('matches tag names case-insensitively', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO tags (id, name) VALUES ('1', 'Чтение')").run();
    // NOCASE only folds ASCII in SQLite, so check ASCII explicitly.
    raw.prepare("INSERT INTO tags (id, name) VALUES ('2', 'Rust')").run();
    expect(() => raw.prepare("INSERT INTO tags (id, name) VALUES ('3', 'rust')").run()).toThrow(
      /UNIQUE/,
    );
  });

  it('supports Russian full-text search with diacritics and case folding', () => {
    const { raw } = createTestDb();
    const insert = raw.prepare('INSERT INTO notes_fts (path, title, body) VALUES (?, ?, ?)');
    insert.run('a.md', 'Заметка про ёжиков', 'Ёж бежит по лесу');
    insert.run('b.md', 'Shopping', 'Buy café coffee');
    const find = (query: string) =>
      (
        raw.prepare('SELECT path FROM notes_fts WHERE notes_fts MATCH ?').all(query) as {
          path: string;
        }[]
      ).map((r) => r.path);
    expect(find('ЛЕСУ')).toEqual(['a.md']); // case folding works for Cyrillic
    expect(find('ёжиков')).toEqual(['a.md']);
    expect(find('cafe')).toEqual(['b.md']); // remove_diacritics works for Latin
  });

  it('does NOT fold Cyrillic ё/е: the M6 indexer must normalise ё→е on both sides', () => {
    // Known limitation of `unicode61 remove_diacritics 2` (documented in docs/02-data-model.md).
    const { raw } = createTestDb();
    const normalise = (text: string): string => text.replaceAll('ё', 'е').replaceAll('Ё', 'Е');
    const insert = raw.prepare('INSERT INTO notes_fts (path, title, body) VALUES (?, ?, ?)');
    insert.run('raw.md', 'Ёж', 'ёж бежит');
    insert.run('norm.md', normalise('Ёж'), normalise('ёж бежит'));
    const find = (query: string) =>
      (
        raw.prepare('SELECT path FROM notes_fts WHERE notes_fts MATCH ?').all(query) as {
          path: string;
        }[]
      ).map((r) => r.path);

    expect(find('еж')).toEqual(['norm.md']); // only the normalised row matches a plain "е"
    expect(find('ёж')).toEqual(['raw.md']); // the raw row only matches the exact letter
    expect(find(normalise('ёж'))).toEqual(['norm.md']); // normalising the query too fixes it
  });

  it('keeps the default timestamp format ISO-8601 UTC with milliseconds', () => {
    const { raw } = createTestDb();
    raw.prepare("INSERT INTO goals (id, title) VALUES ('g', 'x')").run();
    const row = raw.prepare("SELECT created_at, updated_at FROM goals WHERE id = 'g'").get() as {
      created_at: string;
      updated_at: string;
    };
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    expect(row.created_at).toMatch(iso);
    expect(row.updated_at).toMatch(iso);
  });

  it('applies on top of itself only once (append-only, no re-run)', () => {
    const raw = new Database(':memory:');
    applyMigrations(raw);
    expect(() => {
      applyMigrations(raw);
    }).toThrow(/Migration 1/); // tables already exist
  });
});

describe('0004_achievements migration', () => {
  it('seeds exactly the cosmetics catalogue of src/domain/cosmetics/catalog.ts', async () => {
    const { COSMETICS } = await import('@/domain/cosmetics/catalog');
    const { raw } = createTestDb();
    const rows = raw.prepare('SELECT * FROM cosmetics ORDER BY id').all() as {
      id: string;
      type: string;
      key: string;
      name: string;
      asset: string;
      unlock: string;
      unlocked_at: string | null;
    }[];
    expect(rows.map((row) => row.id).sort()).toEqual(COSMETICS.map((c) => c.id).sort());
    for (const cosmetic of COSMETICS) {
      const row = rows.find((candidate) => candidate.id === cosmetic.id);
      expect(row, cosmetic.id).toBeDefined();
      expect(row).toMatchObject({ type: cosmetic.type, key: cosmetic.key, name: cosmetic.name });
      expect(JSON.parse(row?.asset ?? 'null'), cosmetic.id).toEqual(cosmetic.asset);
      expect(JSON.parse(row?.unlock ?? 'null'), cosmetic.id).toEqual(cosmetic.unlock);
      // Only what needs no unlocking starts unlocked.
      expect(row?.unlocked_at !== null, cosmetic.id).toBe(cosmetic.unlock.type === 'default');
    }
  });

  it('equips the first frame and title for the player and keeps the foreign keys valid', () => {
    const { raw } = createTestDb();
    expect(raw.prepare('SELECT avatar_frame_id, title_id FROM profile').get()).toEqual({
      avatar_frame_id: 'frame.thin',
      title_id: 'title.novice',
    });
    expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('applies on top of an existing installation (migrations 1–3) and seeds the catalogue', () => {
    const { raw } = createTestDb({ migrate: false });
    applyMigrations(raw, 3);
    const fourth = loadMigrationFiles().find((file) => file.version === 4);
    raw.exec('BEGIN');
    raw.exec(fourth?.sql ?? '');
    raw.exec('COMMIT');
    expect(raw.prepare('SELECT COUNT(*) AS n FROM cosmetics').get()).toEqual({ n: 30 });
  });
});
