import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Database as SqliteDatabase } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import type { Database } from '@/db';
import * as schema from '@/db/schema/sqlite';
import { applyMigrations } from '@/db/test-helpers/migrations';
import { seedWorkspaceUser } from '../../tests/helpers/setup-sql-db';
import { AuditLogService } from './audit-log.service';

const DB_PATH = join(import.meta.dir, `audit-log-test-${nanoid(8)}.sqlite`);
const WORKSPACE_ID = `ws-${nanoid(8)}`;
const USER_ID = `usr-${nanoid(8)}`;
const OTHER_WORKSPACE_ID = `ws-${nanoid(8)}`;
const OTHER_USER_ID = `usr-${nanoid(8)}`;

let rawDb: SqliteDatabase;
let db: Database;
let auditLogService: AuditLogService;

function seedWorkspaceAndUser() {
  const now = new Date();

  db.insert(schema.workspaces)
    .values({
      id: WORKSPACE_ID,
      name: 'Audit Log Test Workspace',
      status: 'active',
      created_at: now,
      updated_at: now,
    })
    .run();

  db.insert(schema.users)
    .values({
      id: USER_ID,
      workspace_id: WORKSPACE_ID,
      email: 'audit-log-test@example.com',
      name: 'Audit Log Test User',
      role: 'member',
      password_hash: 'hash',
      created_at: now,
      updated_at: now,
    })
    .run();
}

interface AuditLogValues {
  id?: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  createdAt: Date;
  oldValue?: string | null;
  newValue?: string | null;
  actorTokenId?: string;
  actorTokenName?: string;
  userId?: string;
  workspaceId?: string;
}

function insertAuditLog(values: AuditLogValues) {
  db.insert(schema.auditLogs)
    .values({
      id: values.id ?? `log-${nanoid(8)}`,
      workspace_id: values.workspaceId ?? WORKSPACE_ID,
      user_id: values.userId ?? USER_ID,
      action: values.action,
      entity_type: values.entityType,
      entity_id: values.entityId ?? null,
      old_value: values.oldValue ?? null,
      new_value: values.newValue ?? null,
      actor_token_id: values.actorTokenId ?? null,
      actor_token_kind: values.actorTokenId ? 'app_password' : null,
      actor_token_name: values.actorTokenName ?? null,
      created_at: values.createdAt,
    })
    .run();
}

beforeAll(async () => {
  rawDb = new SqliteDatabase(DB_PATH);
  rawDb.prepare('PRAGMA journal_mode = WAL').run();
  rawDb.prepare('PRAGMA foreign_keys = ON').run();

  applyMigrations(rawDb);

  db = drizzle(rawDb, { schema });
  seedWorkspaceAndUser();
  seedWorkspaceUser(db, { workspaceId: OTHER_WORKSPACE_ID, userId: OTHER_USER_ID });

  auditLogService = new AuditLogService(db);
});

beforeEach(() => {
  rawDb.prepare('DELETE FROM audit_logs').run();
});

afterAll(() => {
  rawDb?.close();

  if (existsSync(DB_PATH)) {
    unlinkSync(DB_PATH);
  }

  for (const suffix of ['-wal', '-shm']) {
    const path = DB_PATH + suffix;
    if (existsSync(path)) {
      unlinkSync(path);
    }
  }
});

describe('AuditLogService', () => {
  describe('formatLabel', () => {
    test('uses action label alone for self-describing actions', () => {
      expect(AuditLogService.formatLabel('login', 'session')).toBe('Signed In');
      expect(AuditLogService.formatLabel('logout', 'session')).toBe('Signed Out');
      expect(AuditLogService.formatLabel('mfa_enable', 'user_mfa')).toBe('Two-step Turned On');
      expect(AuditLogService.formatLabel('mfa_disable', 'user_mfa')).toBe('Two-step Turned Off');
      expect(AuditLogService.formatLabel('password_change', 'user')).toBe('Password Changed');
      expect(AuditLogService.formatLabel('mfa_setup_init', 'user_mfa')).toBe(
        'Two-step Setup Started'
      );
    });

    test('combines action and entity label for generic actions', () => {
      expect(AuditLogService.formatLabel('create', 'transaction')).toBe('Created Transaction');
      expect(AuditLogService.formatLabel('update', 'account')).toBe('Updated Account');
      expect(AuditLogService.formatLabel('delete', 'budget')).toBe('Deleted Budget');
      expect(AuditLogService.formatLabel('archive', 'category')).toBe('Archived Category');
      expect(AuditLogService.formatLabel('restore', 'transaction')).toBe('Restored Transaction');
    });

    test('handles recurring template actions', () => {
      expect(AuditLogService.formatLabel('recurring_template.create', 'recurring_template')).toBe(
        'Recurring Transaction Created'
      );
      expect(
        AuditLogService.formatLabel('recurring_occurrence.confirm', 'recurring_occurrence')
      ).toBe('Recurring Occurrence Confirmed');
    });

    test('falls back to raw action/entity when unknown', () => {
      expect(AuditLogService.formatLabel('unknown_action', 'unknown_entity')).toBe(
        'unknown_action unknown_entity'
      );
    });
  });

  describe('summarizeChanges', () => {
    test('returns empty string when both values are null', () => {
      expect(AuditLogService.summarizeChanges(null, null)).toBe('');
    });

    test('returns "Record created" when old value is null', () => {
      expect(AuditLogService.summarizeChanges(null, '{"name":"test"}')).toBe('Record created');
    });

    test('returns "Record removed" when new value is null', () => {
      expect(AuditLogService.summarizeChanges('{"name":"test"}', null)).toBe('Record removed');
    });

    test('identifies changed fields', () => {
      const old = JSON.stringify({ name: 'Alice', amount: 100 });
      const nw = JSON.stringify({ name: 'Bob', amount: 100 });
      expect(AuditLogService.summarizeChanges(old, nw)).toBe('Changed: name');
    });

    test('lists multiple changed fields', () => {
      const old = JSON.stringify({ name: 'Alice', amount: 100 });
      const nw = JSON.stringify({ name: 'Bob', amount: 200 });
      const result = AuditLogService.summarizeChanges(old, nw);
      expect(result).toContain('name');
      expect(result).toContain('amount');
    });

    test('returns empty string when nothing changed', () => {
      const value = JSON.stringify({ name: 'Alice' });
      expect(AuditLogService.summarizeChanges(value, value)).toBe('');
    });

    test('returns empty string for invalid JSON', () => {
      expect(AuditLogService.summarizeChanges('not-json', 'also-not-json')).toBe('');
    });
  });

  describe('activity', () => {
    const TIME_ZONE = 'Asia/Jakarta';
    const NOW = new Date('2026-03-10T05:00:00Z');
    const scope = { userId: USER_ID, workspaceId: WORKSPACE_ID, timeZone: TIME_ZONE };
    const all = { filter: 'all', tokenId: null } as const;
    const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

    function insertTransactions(size: number, overrides: Partial<AuditLogValues> = {}) {
      for (let index = 0; index < size; index += 1) {
        insertAuditLog({
          action: 'create',
          entityType: 'transaction',
          createdAt: minutesAgo(index / 10),
          newValue: JSON.stringify({ description: `Coffee ${index}`, amount: 5, currency: 'USD' }),
          actorTokenId: 'pat_agent',
          actorTokenName: 'Agent',
          ...overrides,
        });
      }
    }

    test('folds consecutive events of one kind, actor and workspace day', async () => {
      const events: Array<[number, Partial<AuditLogValues>]> = [
        [0, { actorTokenId: 'pat_agent', actorTokenName: 'Agent' }],
        [1, { actorTokenId: 'pat_agent', actorTokenName: 'Agent' }],
        [2, {}],
        [3, { action: 'delete' }],
        [4, { actorTokenId: 'pat_agent', actorTokenName: 'Agent' }],
        [12 * 60 + 1, { actorTokenId: 'pat_agent', actorTokenName: 'Agent' }],
      ];
      for (const [minutes, values] of events) {
        insertAuditLog({
          action: 'create',
          entityType: 'transaction',
          createdAt: minutesAgo(minutes),
          ...values,
        });
      }

      const { lines, older } = await auditLogService.listActivity(scope, all);

      expect(lines.map(({ day, sentence }) => [day, sentence])).toEqual([
        ['2026-03-10', 'Agent added 2 transactions'],
        ['2026-03-10', 'You added a transaction'],
        ['2026-03-10', 'You deleted a transaction'],
        ['2026-03-10', 'Agent added a transaction'],
        ['2026-03-09', 'Agent added a transaction'],
      ]);
      expect(older).toBeNull();
    });

    test('finds a sign-in behind more transactions than one read holds', async () => {
      insertTransactions(230);
      insertAuditLog({ action: 'login', entityType: 'session', createdAt: minutesAgo(600) });

      const { lines } = await auditLogService.listActivity(scope, { ...all, filter: 'access' });

      expect(lines.map((line) => line.sentence)).toEqual(['You signed in']);
    });

    test('keeps the true count of a long line and reads the rest of its items once', async () => {
      insertTransactions(230, { createdAt: NOW });
      insertAuditLog({ action: 'login', entityType: 'session', createdAt: minutesAgo(1) });

      const { lines } = await auditLogService.listActivity(scope, all);
      expect(lines.map((line) => line.sentence)).toEqual([
        'Agent added 230 transactions',
        'You signed in',
      ]);
      const seen = lines[0].items.map((item) => item.id);
      let rest = lines[0].rest;
      while (rest) {
        const next = await auditLogService.listActivityItems(scope, { ...all, ...rest });
        seen.push(...next.items.map((item) => item.id));
        rest = next.rest;
      }
      expect(seen).toHaveLength(230);
      expect(new Set(seen).size).toBe(230);
    });

    test('pages to older lines without repeating or losing one', async () => {
      for (let index = 0; index < 25; index += 1) {
        insertAuditLog({
          action: index % 2 === 0 ? 'login' : 'logout',
          entityType: 'session',
          createdAt: minutesAgo(index),
        });
      }

      const first = await auditLogService.listActivity(scope, all);
      const second = await auditLogService.listActivity(scope, { ...all, before: first.older });

      const ids = [...first.lines, ...second.lines].flatMap((line) =>
        line.items.map((item) => item.id)
      );
      expect(ids).toHaveLength(25);
      expect(new Set(ids).size).toBe(25);
      expect(second.older).toBeNull();
    });

    test('counts changes on days that start at midnight in the workspace zone', async () => {
      const midnight = new Date('2026-03-09T17:00:00Z');
      insertAuditLog({ action: 'create', entityType: 'budget', createdAt: midnight });
      insertAuditLog({
        action: 'create',
        entityType: 'budget',
        createdAt: new Date(midnight.getTime() - 1),
        actorTokenId: 'pat_agent',
        actorTokenName: 'Agent',
      });
      insertAuditLog({ action: 'login', entityType: 'session', createdAt: midnight });
      insertAuditLog({
        action: 'token_denied',
        entityType: 'app_password',
        createdAt: midnight,
        actorTokenId: 'pat_agent',
        actorTokenName: 'Agent',
      });
      insertAuditLog({
        action: 'create',
        entityType: 'budget',
        createdAt: new Date('2026-02-08T16:59:59Z'),
      });

      const { days, appNames } = await auditLogService.dailyChanges(scope, NOW);

      expect(days).toHaveLength(30);
      expect(days[0].date).toBe('2026-02-09');
      expect(days.filter((day) => day.you + day.apps > 0)).toEqual([
        { date: '2026-03-09', you: 0, apps: 1 },
        { date: '2026-03-10', you: 1, apps: 0 },
      ]);
      expect(appNames).toEqual(['Agent']);
    });

    test('a renamed app password stays one app, under its newest name', async () => {
      const agent = { entityType: 'app_password', actorTokenId: 'pat_agent' };
      for (const [action, day, actorTokenName] of [
        ['create', 1, 'Zed'],
        ['create', 2, 'Agent'],
        ['token_denied', 1, 'Zed'],
        ['token_denied', 2, 'Agent'],
      ] as const) {
        insertAuditLog({ ...agent, action, actorTokenName, createdAt: minutesAgo(day * 1440) });
      }

      expect((await auditLogService.dailyChanges(scope, NOW)).appNames).toEqual(['Zed']);
      expect(await auditLogService.recentlyBlocked(scope, NOW)).toEqual({
        count: 2,
        appNames: ['Zed'],
      });
    });

    test('counts blocked requests of the last 7 days', async () => {
      const denied = {
        action: 'token_denied',
        entityType: 'app_password',
        actorTokenId: 'pat_agent',
        actorTokenName: 'Agent',
      };
      insertAuditLog({ ...denied, createdAt: minutesAgo(1) });
      insertAuditLog({ ...denied, createdAt: minutesAgo(7 * 24 * 60 + 1) });

      expect(await auditLogService.recentlyBlocked(scope, NOW)).toEqual({
        count: 1,
        appNames: ['Agent'],
      });
    });

    test('never reads another user or workspace, and one token shows only its own events', async () => {
      const denied = { action: 'token_denied', entityType: 'app_password', createdAt: NOW };
      const added = { action: 'create', entityType: 'transaction', createdAt: NOW };
      for (const owner of [{ userId: OTHER_USER_ID }, { workspaceId: OTHER_WORKSPACE_ID }]) {
        insertAuditLog({ ...denied, ...owner, actorTokenId: 'pat_x', actorTokenName: 'Other' });
        insertAuditLog({ ...added, ...owner });
      }
      const range = { before: { at: NOW.getTime() + 1, id: 'z' }, through: { at: 0, id: '0' } };

      expect(await auditLogService.listActivity(scope, all)).toEqual({ lines: [], older: null });
      expect((await auditLogService.listActivityItems(scope, { ...all, ...range })).items).toEqual(
        []
      );
      const { days } = await auditLogService.dailyChanges(scope, NOW);
      expect(days.some((day) => day.you + day.apps > 0)).toBe(false);
      expect((await auditLogService.recentlyBlocked(scope, NOW)).count).toBe(0);
      expect(await readCsv()).toHaveLength(1);

      insertAuditLog(added);
      insertAuditLog({ ...added, actorTokenId: 'pat_agent', actorTokenName: 'Agent' });
      const tokenLines = await auditLogService.listActivity(scope, {
        ...all,
        tokenId: 'pat_agent',
      });
      expect(tokenLines.lines.map((line) => line.sentence)).toEqual(['Agent added a transaction']);
    });

    test('tokenActivityName prefers the live name, then the name its events recorded', async () => {
      insertAuditLog({
        action: 'create',
        entityType: 'transaction',
        createdAt: new Date('2024-01-15T08:00:00Z'),
        actorTokenId: 'pat_revoked',
        actorTokenName: 'Old importer',
      });
      const live = [{ id: 'pat_live', name: 'Nightly import' }];

      expect(await auditLogService.tokenActivityName(USER_ID, WORKSPACE_ID, 'pat_live', live)).toBe(
        'Nightly import'
      );
      expect(
        await auditLogService.tokenActivityName(USER_ID, WORKSPACE_ID, 'pat_revoked', live)
      ).toBe('Old importer');
      expect(
        await auditLogService.tokenActivityName(USER_ID, WORKSPACE_ID, 'pat_unknown', live)
      ).toBe('this token');
    });

    test('exports every record once, past the size of one read', async () => {
      for (let index = 0; index < 1001; index += 1) {
        insertAuditLog({
          id: `export-${index}`,
          action: 'create',
          entityType: 'transaction',
          entityId: `transaction-${index}`,
          createdAt: NOW,
        });
      }

      const [header, ...rows] = await readCsv();

      expect(header).toStartWith('Timestamp,Action');
      expect(rows).toHaveLength(1001);
      expect(new Set(rows).size).toBe(1001);
    });

    async function readCsv(): Promise<string[]> {
      return (await Array.fromAsync(auditLogService.streamCsv(USER_ID, WORKSPACE_ID)))
        .join('')
        .split('\n');
    }
  });
});
