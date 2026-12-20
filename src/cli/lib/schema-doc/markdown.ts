import { getTableConfig, type SQLiteColumn, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describeColumnType, describeDefault, TABLE_GROUPS, type TableGroup } from './reference';

export const DEFAULT_SCHEMA_MARKDOWN_PATH = 'docs/architecture/database-schema.md';

interface ForeignKeyFact {
  column: string;
  table: string;
  onDelete: string;
}

interface TableFacts {
  name: string;
  columns: SQLiteColumn[];
  foreignKeys: ForeignKeyFact[];
  primaryColumns: Set<string>;
  singleUniqueColumns: Set<string>;
  indexes: { columns: string[]; unique: boolean }[];
}

function columnNames(columns: unknown[]): string[] {
  return columns.map((column) =>
    typeof column === 'object' && column !== null && 'name' in column ? String(column.name) : 'expr'
  );
}

function readFacts(name: string, table: SQLiteTable): TableFacts {
  const config = getTableConfig(table);
  const foreignKeys = config.foreignKeys.flatMap((foreignKey) => {
    const reference = foreignKey.reference();
    // Diagrams and key columns name one column per foreign key
    if (reference.columns.length > 1) {
      throw new Error(`${name} has a composite foreign key; the schema doc cannot draw it yet`);
    }
    const [column] = reference.columns;
    if (!column) return [];
    return [
      {
        column: column.name,
        table: getTableConfig(reference.foreignTable).name,
        onDelete: foreignKey.onDelete ?? 'no action',
      },
    ];
  });
  const indexes = [
    ...config.indexes.map((index) => ({
      columns: columnNames(index.config.columns),
      unique: Boolean(index.config.unique),
      // A partial unique index allows repeats outside its WHERE, so it does not make a link 1:1
      partial: index.config.where !== undefined,
    })),
    ...config.uniqueConstraints.map((constraint) => ({
      columns: columnNames(constraint.columns),
      unique: true,
      partial: false,
    })),
  ];
  const singleUniqueColumns = new Set(
    config.columns.filter((column) => column.isUnique).map((column) => column.name)
  );
  for (const index of indexes) {
    const [only] = index.columns;
    if (index.unique && !index.partial && index.columns.length === 1 && only) {
      singleUniqueColumns.add(only);
    }
  }
  return {
    name,
    columns: config.columns,
    foreignKeys,
    primaryColumns: new Set(
      config.columns.filter((column) => column.primary).map((column) => column.name)
    ),
    singleUniqueColumns,
    indexes,
  };
}

/** Mermaid attribute types must be single identifiers. */
function mermaidType(column: SQLiteColumn): string {
  if (column.columnType === 'SQLiteText' && column.enumValues?.length) return 'enum';
  switch (column.columnType) {
    case 'SQLiteTimestamp':
      return 'timestamp';
    case 'SQLiteBoolean':
      return 'boolean';
    case 'SQLiteInteger':
      return 'integer';
    case 'SQLiteText':
      return 'text';
    default:
      return column.getSQLType().replace(/\W+/g, '_');
  }
}

function isOneToOne(facts: TableFacts, column: string): boolean {
  return (
    facts.singleUniqueColumns.has(column) ||
    (facts.primaryColumns.has(column) && facts.primaryColumns.size === 1)
  );
}

function relationshipLine(facts: TableFacts, foreignKey: ForeignKeyFact): string {
  const column = facts.columns.find((candidate) => candidate.name === foreignKey.column);
  const parentSide = column?.notNull ? '||' : '|o';
  const childSide = isOneToOne(facts, foreignKey.column) ? 'o|' : 'o{';
  return `  ${foreignKey.table} ${parentSide}--${childSide} ${facts.name} : "${foreignKey.column}"`;
}

function keyLabel(facts: TableFacts, column: string): string {
  const keys: string[] = [];
  if (facts.primaryColumns.has(column)) keys.push('PK');
  if (facts.foreignKeys.some((foreignKey) => foreignKey.column === column)) keys.push('FK');
  if (facts.singleUniqueColumns.has(column) && !facts.primaryColumns.has(column)) keys.push('UK');
  return keys.join(', ');
}

/** One erDiagram per group: its tables with key columns, plus the tables they point at. */
function renderGroupDiagram(group: TableGroup, facts: Map<string, TableFacts>): string {
  const lines = ['```mermaid', 'erDiagram'];
  for (const name of group.tables) {
    const table = facts.get(name);
    if (!table) continue;
    for (const foreignKey of table.foreignKeys) lines.push(relationshipLine(table, foreignKey));
  }
  for (const name of group.tables) {
    const table = facts.get(name);
    if (!table) continue;
    const keyed = table.columns.filter((column) => keyLabel(table, column.name));
    lines.push(`  ${name} {`);
    for (const column of keyed) {
      lines.push(`    ${mermaidType(column)} ${column.name} ${keyLabel(table, column.name)}`);
    }
    lines.push('  }');
  }
  lines.push('```');
  return lines.join('\n');
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

function renderTableSection(table: TableFacts): string {
  const foreignKeys = new Map(
    table.foreignKeys.map((foreignKey) => [foreignKey.column, foreignKey])
  );
  const rows = table.columns.map((column) => {
    const foreignKey = foreignKeys.get(column.name);
    const notes: string[] = [];
    if (table.primaryColumns.has(column.name)) notes.push('PK');
    if (foreignKey) {
      const onDelete = foreignKey.onDelete === 'no action' ? '' : `, ${foreignKey.onDelete}`;
      notes.push(`FK → \`${foreignKey.table}\`${onDelete}`);
    }
    if (table.singleUniqueColumns.has(column.name) && !table.primaryColumns.has(column.name)) {
      notes.push('unique');
    }
    const defaultValue = describeDefault(column);
    return `| \`${column.name}\` | ${escapeCell(describeColumnType(column))} | ${column.notNull ? 'no' : 'yes'} | ${escapeCell(defaultValue)} | ${notes.join('; ')} |`;
  });
  const indexes = table.indexes
    .filter((index) => index.columns.length > 1 || index.unique)
    .map((index) => `${index.unique ? 'unique ' : ''}(${index.columns.join(', ')})`);
  const indexLine = table.indexes.length
    ? `\n\n${table.indexes.length} index${table.indexes.length === 1 ? '' : 'es'}${indexes.length ? `. Composite or unique: ${indexes.map((index) => `\`${index}\``).join(', ')}` : ''}.`
    : '';
  return [
    `### \`${table.name}\``,
    '',
    '| Column | Type | Nullable | Default | Key |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ]
    .join('\n')
    .concat(indexLine);
}

export function renderSchemaMarkdown(
  tables: Map<string, SQLiteTable>,
  groups: TableGroup[] = TABLE_GROUPS
): string {
  const facts = new Map([...tables].map(([name, table]) => [name, readFacts(name, table)]));
  const relationshipCount = [...facts.values()].reduce(
    (total, table) => total + table.foreignKeys.length,
    0
  );
  const header = [
    '<!-- Generated by `bun run aw db docs` from src/db/schema/sqlite. Do not edit by hand. -->',
    '',
    '# Database schema reference',
    '',
    `${facts.size} tables and ${relationshipCount} foreign keys, read from the Drizzle schema. ` +
      'Design notes and conventions live in [004-database-schema.md](004-database-schema.md). ' +
      'The drawn diagrams are in `database-schema.html` in this folder.',
    '',
    'Each diagram shows one group with its key columns and every foreign key it holds. ' +
      'A table from another group appears without columns. ' +
      'Every column is listed in the tables under the diagram.',
    '',
    '## Groups',
    '',
    ...groups.map(
      (group) =>
        `- [${group.title}](#${group.title
          .toLowerCase()
          .replace(/[^a-z0-9 -]/g, '')
          .replace(/ /g, '-')}): ${group.tables.length} tables`
    ),
  ].join('\n');
  const sections = groups.map((group) => {
    const tableSections = group.tables.map((name) => {
      const table = facts.get(name);
      if (!table) throw new Error(`Table "${name}" is grouped but not in the schema`);
      return renderTableSection(table);
    });
    return [
      `## ${group.title}`,
      group.note,
      renderGroupDiagram(group, facts),
      ...tableSections,
    ].join('\n\n');
  });
  return `${[header, ...sections].join('\n\n')}\n`;
}
