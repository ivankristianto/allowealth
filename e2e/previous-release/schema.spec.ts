import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PREVIOUS_RELEASE, SCHEMA_FILES } from './check-target';
import { exceptionsFor } from './exceptions';

type Schema = Record<string, boolean>;

function readSchema(path: string): Schema {
  return JSON.parse(readFileSync(path, 'utf8')) as Schema;
}

test('migrations keep every column and require nothing new', ({}, { project }) => {
  test.skip(project.name !== 'upgraded', 'Compared once, on the upgraded database');
  const before = readSchema(SCHEMA_FILES.before);
  const after = readSchema(SCHEMA_FILES.after);
  const oldTables = new Set(Object.keys(before).map((column) => column.split('.')[0]));

  const removed = Object.keys(before).filter((column) => !(column in after));
  const required = Object.keys(after).filter(
    (column) => after[column] && !before[column] && oldTables.has(column.split('.')[0])
  );
  const changes = [
    ...removed.map((column) => `removed ${column}`),
    ...required.map((column) => `required ${column}`),
  ];
  const approved = exceptionsFor(PREVIOUS_RELEASE).flatMap((entry) =>
    entry.breaks === 'schema' ? [entry.change] : []
  );

  expect(Object.keys(before).length).toBeGreaterThan(0);
  expect(changes.sort()).toEqual(approved.sort());
});
