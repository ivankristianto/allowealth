import { Database } from 'bun:sqlite';

interface Column {
  tableName: string;
  name: string;
  required: number;
}

const database = new Database(process.argv[2]);
const columns = database
  .query<Column, []>(
    `SELECT t.name AS tableName, c.name, c."notnull" AND c.dflt_value IS NULL AS required
     FROM sqlite_schema t, pragma_table_info(t.name) c
     WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%'`
  )
  .all();
database.close();

await Bun.write(
  process.argv[3],
  JSON.stringify(
    Object.fromEntries(
      columns.map(({ tableName, name, required }) => [`${tableName}.${name}`, !!required])
    )
  )
);
