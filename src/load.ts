// One load. Records go into tables of their own first. The commit brings the live tables in
// line with them in one transaction, row by row: a table is never replaced, so views and
// foreign keys that point at it stay as they are.

import type { Dataset, Load, Part } from 'zipcodekit';
import type { Database } from './database.ts';
import { loading, SHAPES, YEARS } from './layout.ts';
import type { Names } from './names.ts';

const insertRecords = (part: Part): string => {
  const { columns, values, record } = SHAPES[part];
  return `INSERT INTO ${loading(part)} (${columns.join(', ')}) SELECT ${values} FROM JSON_TABLE(?, '$[*]' COLUMNS (${record})) AS r`;
};

const deleteGone = ({ live }: Names, part: Part): string => {
  const { key } = SHAPES[part];
  const same = key.map(column => `n.${column} = o.${column}`).join(' AND ');
  return `DELETE o FROM ${live(part)} AS o LEFT JOIN ${loading(part)} AS n ON ${same} WHERE n.zip IS NULL`;
};

// MySQL does not write a row again when its values stay the same.
const upsert = ({ live }: Names, part: Part): string => {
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

/** A database, and the names of our tables in it. */
export interface Place {
  readonly database: Database;
  readonly names: Names;
}

async function makeLoadingTable(
  { database, names }: Place,
  part: Part,
): Promise<void> {
  await database.run(`CREATE TABLE ${loading(part)} LIKE ${names.live(part)}`);
  if (SHAPES[part].spatial) {
    await database.run(`ALTER TABLE ${loading(part)} DROP INDEX shape`);
  }
}

async function publish(
  { database, names }: Place,
  { year, parts }: Dataset,
): Promise<void> {
  await database.transaction(async () => {
    for (const part of parts) {
      await database.run(deleteGone(names, part));
      await database.run(upsert(names, part));
      await database.run(`REPLACE INTO ${YEARS} (part, year) VALUES (?, ?)`, [
        names.key(part),
        year,
      ]);
    }
  });
  await clear(database, parts);
  for (const part of parts) {
    await database.run(`ANALYZE TABLE ${names.live(part)}`);
  }
}

/** Starts a load. `done` runs once, when the load has ended either way. */
export async function startLoad(
  place: Place,
  dataset: Dataset,
  done: () => Promise<void>,
): Promise<Load> {
  const { database } = place;
  const { parts } = dataset;
  for (const part of parts) {
    await makeLoadingTable(place, part);
  }
  return {
    async write({ part, records }) {
      await database.run(insertRecords(part), [JSON.stringify(records)]);
    },
    async commit() {
      await publish(place, dataset);
      await done();
    },
    async rollback() {
      await clear(database, parts);
      await done();
    },
  };
}
