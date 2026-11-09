-- 0004 — Achievements, cosmetics & profile (milestone M5).
-- Append-only: never edit this file once it has shipped; add 0005 instead.
--
-- The built-in achievements are NOT seeded here: their definitions (criteria, rarity, texts) live
-- in src/domain/achievements/builtin.ts and are written at start-up, so a newer version can tune
-- or add one without a migration. The cosmetics, on the other hand, are referenced by foreign
-- keys (profile.avatar_frame_id, profile.title_id, achievements.reward_cosmetic_id), so they are
-- seeded here, with ids equal to their keys. A test keeps this list identical to
-- src/domain/cosmetics/catalog.ts. `unlocked_at` is runtime state: only the rows that need no
-- unlocking start unlocked; level-based rows are unlocked by the app from the player's level.

INSERT INTO cosmetics (id, type, key, name, asset, unlock, unlocked_at) VALUES
  ('frame.thin',          'frame', 'frame.thin',          'cosmetic.frame.thin',          '{}', '{"type":"level","gte":1}',  NULL),
  ('frame.double',        'frame', 'frame.double',        'cosmetic.frame.double',        '{}', '{"type":"level","gte":5}',  NULL),
  ('frame.orbit_dashed',  'frame', 'frame.orbit_dashed',  'cosmetic.frame.orbit_dashed',  '{}', '{"type":"level","gte":10}', NULL),
  ('frame.gradient',      'frame', 'frame.gradient',      'cosmetic.frame.gradient',      '{}', '{"type":"level","gte":20}', NULL),
  ('frame.orbit_dot',     'frame', 'frame.orbit_dot',     'cosmetic.frame.orbit_dot',     '{}', '{"type":"level","gte":30}', NULL),
  ('frame.aurora',        'frame', 'frame.aurora',        'cosmetic.frame.aurora',        '{}', '{"type":"level","gte":50}', NULL),
  ('frame.rare',          'frame', 'frame.rare',          'cosmetic.frame.rare',          '{"rarity":"rare"}',      '{"type":"achievement","id":"ach_streak_30"}', NULL),
  ('frame.legendary',     'frame', 'frame.legendary',     'cosmetic.frame.legendary',     '{"rarity":"legendary"}', '{"type":"achievement","id":"ach_goal_epic"}', NULL),

  ('title.novice',        'title', 'title.novice',        'cosmetic.title.novice',        '{}', '{"type":"level","gte":1}',  NULL),
  ('title.apprentice',    'title', 'title.apprentice',    'cosmetic.title.apprentice',    '{}', '{"type":"level","gte":5}',  NULL),
  ('title.adept',         'title', 'title.adept',         'cosmetic.title.adept',         '{}', '{"type":"level","gte":10}', NULL),
  ('title.specialist',    'title', 'title.specialist',    'cosmetic.title.specialist',    '{}', '{"type":"level","gte":15}', NULL),
  ('title.expert',        'title', 'title.expert',        'cosmetic.title.expert',        '{}', '{"type":"level","gte":20}', NULL),
  ('title.master',        'title', 'title.master',        'cosmetic.title.master',        '{}', '{"type":"level","gte":30}', NULL),
  ('title.grandmaster',   'title', 'title.grandmaster',   'cosmetic.title.grandmaster',   '{}', '{"type":"level","gte":40}', NULL),
  ('title.legend',        'title', 'title.legend',        'cosmetic.title.legend',        '{}', '{"type":"level","gte":50}', NULL),
  ('title.unstoppable',   'title', 'title.unstoppable',   'cosmetic.title.unstoppable',   '{}', '{"type":"achievement","id":"ach_streak_100"}',   NULL),
  ('title.polymath',      'title', 'title.polymath',      'cosmetic.title.polymath',      '{}', '{"type":"achievement","id":"ach_tree_complete"}', NULL);

INSERT INTO cosmetics (id, type, key, name, asset, unlock, unlocked_at) VALUES
  ('theme.graphite',      'theme', 'theme.graphite',      'cosmetic.theme.graphite',      '{"themeId":"graphite"}',      '{"type":"default"}',      strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('theme.paper',         'theme', 'theme.paper',         'cosmetic.theme.paper',         '{"themeId":"paper"}',         '{"type":"default"}',      strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('theme.daylight',      'theme', 'theme.daylight',      'cosmetic.theme.daylight',      '{"themeId":"daylight"}',      '{"type":"default"}',      strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('theme.high-contrast', 'theme', 'theme.high-contrast', 'cosmetic.theme.high-contrast', '{"themeId":"high-contrast"}', '{"type":"default"}',      strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('theme.midnight',      'theme', 'theme.midnight',      'cosmetic.theme.midnight',      '{"themeId":"midnight"}',      '{"type":"level","gte":3}',  NULL),
  ('theme.ember',         'theme', 'theme.ember',         'cosmetic.theme.ember',         '{"themeId":"ember"}',         '{"type":"level","gte":8}',  NULL),
  ('theme.forest',        'theme', 'theme.forest',        'cosmetic.theme.forest',        '{"themeId":"forest"}',        '{"type":"level","gte":12}', NULL),
  ('theme.mono',          'theme', 'theme.mono',          'cosmetic.theme.mono',          '{"themeId":"mono"}',          '{"type":"level","gte":25}', NULL),

  ('bg.solid',  'background', 'bg.solid',  'cosmetic.bg.solid',  '{"background":{"type":"solid"}}', '{"type":"default"}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('bg.dusk',   'background', 'bg.dusk',   'cosmetic.bg.dusk',   '{"background":{"type":"gradient","stops":[{"color":"#1b1d3a","position":0},{"color":"#3a2a52","position":1}],"angle":160,"animated":false}}', '{"type":"level","gte":3}',  NULL),
  ('bg.aurora', 'background', 'bg.aurora', 'cosmetic.bg.aurora', '{"background":{"type":"mesh","colors":["#2b3a67","#3d6b6b","#5b3f7a"],"speed":0.3}}', '{"type":"level","gte":12}', NULL),
  ('bg.stars',  'background', 'bg.stars',  'cosmetic.bg.stars',  '{"background":{"type":"particles","density":0.3,"speed":0.2}}', '{"type":"level","gte":25}', NULL);

-- A new player starts with the thinnest frame and the first title equipped.
-- (Both are unlocked by the app at start-up from the player's level.)
UPDATE profile
   SET avatar_frame_id = 'frame.thin', title_id = 'title.novice'
 WHERE id = 'me' AND avatar_frame_id IS NULL AND title_id IS NULL;
