// One load. Records go into tables of their own first. The commit brings the live tables in
// line with them in one transaction, row by row: a table is never replaced, so views and
// foreign keys that point at it stay as they are.

import type { Dataset, Load, Part } from 'zipcodekit';
import type { Database } from './database.ts';
import { live, loading, SHAPES, YEARS } from './layout.ts';

const insertRecords = (part: Part): string => {
  const { columns, values, record } = SHAPES[part];
  return `INSERT INTO ${loading(part)} (${columns.join(', ')}) SELECT ${values} FROM JSON_TABLE(?, '$[*]' COLUMNS (${record})) AS r`;
};

const deleteGone = (part: Part): string => {
  const { key } = SHAPES[part];
  const same = key.map(column => `n.${column} = o.${column}`).join(' AND ');
  return `DELETE o FROM ${live(part)} AS o LEFT JOIN ${loading(part)} AS n ON ${same} WHERE n.zip IS NULL`;
};

// MySQL does not write a row again when its values stay the same.
const upsert = (part: Part): string => {
  const { key, columns } = SHAPES[part];
  const set = columns
    .filter(column => !key.includes(column))
    .map(column => `${column} = n.${column}`);
  const values = columns.map(column => `n.${column}`);
  return `INSERT INTO ${live(part)} (${columns.join(', ')}) SELECT ${values.join(', ')} FROM ${loading(part)} AS n ON DUPLICATE KEY UPDATE ${set.join(', ')}`;
};

/** Removes what a load has left. */
export async function clear(
  database: Database,
  parts: readonly Part[],
): Promise<void> {
  for (const part of parts) {
    await database.run(`DROP TABLE IF EXISTS ${loading(part)}`);
  }
}

async function makeLoadingTable(database: Database, part: Part): Promise<void> {
  await database.run(`CREATE TABLE ${loading(part)} LIKE ${live(part)}`);
  if (SHAPES[part].spatial) {
    await database.run(`ALTER TABLE ${loading(part)} DROP INDEX shape`);
  }
}

async function publish(
  database: Database,
  { year, parts }: Dataset,
): Promise<void> {
  await database.transaction(async () => {
    for (const part of parts) {
      await database.run(deleteGone(part));
      await database.run(upsert(part));
      await database.run(`REPLACE INTO ${YEARS} (part, year) VALUES (?, ?)`, [
        part,
        year,
      ]);
    }
  });
  await clear(database, parts);
  for (const part of parts) {
    await database.run(`ANALYZE TABLE ${live(part)}`);
  }
}

/** Starts a load. `done` runs once, when the load has ended either way. */
export async function startLoad(
  database: Database,
  dataset: Dataset,
  done: () => Promise<void>,
): Promise<Load> {
  const { parts } = dataset;
  for (const part of parts) {
    await makeLoadingTable(database, part);
  }
  return {
    async write({ part, records }) {
      await database.run(insertRecords(part), [JSON.stringify(records)]);
    },
    async commit() {
      await publish(database, dataset);
      await done();
    },
    async rollback() {
      await clear(database, parts);
      await done();
    },
  };
}
