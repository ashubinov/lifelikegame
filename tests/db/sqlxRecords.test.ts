import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { applyMigrations, loadMigrationFiles, recordSqlxMigrations } from '../utils/sqlite';

describe('recordSqlxMigrations (databases built outside the app)', () => {
  function seeded(): Database.Database {
    const raw = new Database(':memory:');
    applyMigrations(raw);
    recordSqlxMigrations(raw);
    return raw;
  }

  it('records every migration file the way tauri-plugin-sql does', () => {
    const rows = seeded()
      .prepare(
        'SELECT version, description, success, checksum FROM _sqlx_migrations ORDER BY version',
      )
      .all() as { version: number; description: string; success: number; checksum: Buffer }[];
    const files = loadMigrationFiles();
    expect(rows.map((row) => [row.version, row.description])).toEqual(
      files.map((file) => [file.version, file.name]),
    );
    expect(rows.every((row) => row.success === 1)).toBe(true);
    for (const [index, row] of rows.entries()) {
      // sqlx compares SHA-384 of the migration text with what it stored.
      expect(
        row.checksum.equals(
          createHash('sha384')
            .update(files[index]?.sql ?? '')
            .digest(),
        ),
      ).toBe(true);
      expect(row.checksum).toHaveLength(48);
    }
  });

  it('can run again without duplicating rows', () => {
    const raw = seeded();
    recordSqlxMigrations(raw);
    const count = raw.prepare('SELECT COUNT(*) AS n FROM _sqlx_migrations').get() as { n: number };
    expect(count.n).toBe(loadMigrationFiles().length);
  });
});
