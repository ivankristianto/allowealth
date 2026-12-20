import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import {
  foreignKey,
  sqliteTable,
  text,
  uniqueIndex,
  type SQLiteTable,
} from 'drizzle-orm/sqlite-core';
import * as schema from '@/db/schema/sqlite';
import * as userMfa from '@/db/schema/sqlite/user-mfa';
import * as userMfaBackupCodes from '@/db/schema/sqlite/user-mfa-backup-codes';
import { DEFAULT_SCHEMA_DOC_PATH, generateSchemaDoc, generateSchemaMarkdown } from './index';
import { DEFAULT_SCHEMA_MARKDOWN_PATH, renderSchemaMarkdown } from './markdown';
import { collectTables, findGroupingProblems, renderReference } from './reference';

const tables = collectTables([schema, userMfa, userMfaBackupCodes]);
const MERMAID_RELATIONSHIP = /^\w+ [|}][|o]--[|o][|{] \w+ : "\w+"$/;

describe('schema doc', () => {
  it('places every schema table in exactly one reference group', () => {
    // Fails when a table is added or renamed without updating TABLE_GROUPS in reference.ts.
    expect(findGroupingProblems(tables.keys())).toEqual({
      ungrouped: [],
      unknown: [],
      duplicated: [],
    });
  });

  it('reports ungrouped, unknown and duplicated tables', () => {
    const problems = findGroupingProblems(
      ['a', 'b'],
      [
        { title: 'One', note: '', tables: ['a', 'ghost'] },
        { title: 'Two', note: '', tables: ['a'] },
      ]
    );
    expect(problems).toEqual({ ungrouped: ['b'], unknown: ['ghost'], duplicated: ['a'] });
  });

  it('renders money columns as decimal text and foreign keys with their delete rule', () => {
    const html = renderReference(tables, [{ title: 'Ledger', note: '', tables: ['transactions'] }]);
    expect(html).toContain('<td class="c-type c-money">decimal as text</td>');
    expect(html).toContain('→ workspaces · cascade');
    expect(html).toContain('expense | income | transfer');
  });

  it('fills every template placeholder', () => {
    const html = generateSchemaDoc(new Date('2026-10-04T00:00:00Z'));
    expect(html).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(html).toContain('<title>Allowealth Data Model</title>');
    expect(html).toContain('4 October 2026');
    expect(html.match(/<svg class="diagram"/g)).toHaveLength(3);
  });

  it('keeps the committed Markdown reference in step with the schema', () => {
    // Fails after a schema change until `bun run aw db docs` is run and the output committed.
    expect(readFileSync(DEFAULT_SCHEMA_MARKDOWN_PATH, 'utf8')).toBe(generateSchemaMarkdown());
  });

  it('keeps the committed HTML reference in step with the schema', () => {
    const committed = readFileSync(DEFAULT_SCHEMA_DOC_PATH, 'utf8');
    const generatedAt = committed.match(/Generated (\d{1,2} [A-Z][a-z]+ \d{4})/)?.[1];
    expect(generatedAt).toBeDefined();
    expect(committed).toBe(generateSchemaDoc(new Date(`${generatedAt} UTC`)));
  });

  it('draws a one-to-one link when the foreign key is the primary key', () => {
    const markdown = renderSchemaMarkdown(tables, [
      { title: 'Schedule', note: '', tables: ['account_schedules', 'schedule_receipts'] },
    ]);
    expect(markdown).toContain('accounts ||--o| account_schedules : "account_id"');
    expect(markdown).toContain('transactions ||--o| schedule_receipts : "transaction_id"');
    expect(markdown).toContain('accounts ||--o{ schedule_receipts : "account_id"');
    expect(markdown).toContain('| `account_id` | text | no |  | PK; FK → `accounts`, cascade |');
  });

  const generatedRelationships = new Set(
    generateSchemaMarkdown()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => MERMAID_RELATIONSHIP.test(line))
  );
  for (const path of [
    'docs/architecture/004-database-schema.md',
    'docs/architecture/018-investment-schedule.md',
  ]) {
    it(`draws only foreign keys that exist in ${path}`, () => {
      const drawn = [...readFileSync(path, 'utf8').matchAll(/```mermaid\n([\s\S]*?)```/g)]
        .flatMap((block) => (block[1] ?? '').split('\n'))
        .map((line) => line.trim())
        .filter((line) => line.includes('--'));
      // Anything with a link that is not a whole relationship line fails here too
      expect(drawn.filter((line) => !MERMAID_RELATIONSHIP.test(line))).toEqual([]);
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn.filter((line) => !generatedRelationships.has(line))).toEqual([]);
    });
  }

  it('lists exactly the schema tables in the ADR 004 groups table', () => {
    const adr = readFileSync('docs/architecture/004-database-schema.md', 'utf8');
    const section = adr.slice(
      adr.indexOf('## Groups'),
      adr.indexOf('\n## ', adr.indexOf('## Groups') + 1)
    );
    const named = section
      .split('\n')
      .filter(
        (line) => line.startsWith('| ') && !line.startsWith('| Group') && !line.startsWith('| ---')
      )
      .flatMap((line) =>
        [...(line.split('|')[2] ?? '').matchAll(/`(\w+)`/g)].map((match) => match[1])
      );
    expect([...named].sort()).toEqual([...tables.keys()].sort());
  });

  it('refuses a composite foreign key instead of drawing half of it', () => {
    const parent = sqliteTable('parent', { a: text('a').notNull(), b: text('b').notNull() });
    const child = sqliteTable(
      'child',
      { a: text('a').notNull(), b: text('b').notNull() },
      (table) => [foreignKey({ columns: [table.a, table.b], foreignColumns: [parent.a, parent.b] })]
    );
    const composite = new Map<string, SQLiteTable>([
      ['parent', parent],
      ['child', child],
    ]);
    expect(() =>
      renderSchemaMarkdown(composite, [{ title: 'Pair', note: '', tables: ['parent', 'child'] }])
    ).toThrow('composite foreign key');
  });

  it('keeps a link many-to-one when its unique index is partial', () => {
    const parent = sqliteTable('parent', { id: text('id').primaryKey() });
    const child = sqliteTable(
      'child',
      {
        id: text('id').primaryKey(),
        parent_id: text('parent_id')
          .notNull()
          .references(() => parent.id),
      },
      (table) => [
        uniqueIndex('child_parent_live')
          .on(table.parent_id)
          .where(sql`1 = 1`),
      ]
    );
    const markdown = renderSchemaMarkdown(
      new Map<string, SQLiteTable>([
        ['parent', parent],
        ['child', child],
      ]),
      [{ title: 'Pair', note: '', tables: ['parent', 'child'] }]
    );
    expect(markdown).toContain('parent ||--o{ child : "parent_id"');
  });
});
