// The connector of zipcodekit for MySQL.

import { z } from 'zod';
import {
  type Connect,
  ConnectorError,
  type Dataset,
  type Load,
  type Part,
  PARTS,
} from 'zipcodekit';
import { type Database, openDatabase } from './database.ts';
import { clear, startLoad } from './load.ts';
import { liveYears, missingSteps } from './structure.ts';

// One load at a time in a database. MySQL gives the lock back when the connection ends.
const LOCK = "CONCAT('zipcodekit.', MD5(DATABASE()))";
const lockSchema = z.object({ taken: z.number() });

async function lock(database: Database): Promise<void> {
  const [row] = await database.rows(
    lockSchema,
    `SELECT GET_LOCK(${LOCK}, 0) AS taken`,
  );
  if (row?.taken !== 1) {
    throw new ConnectorError(
      'busy',
      'Another load into this database is running. Wait until it ends.',
    );
  }
}

async function unlock(database: Database): Promise<void> {
  await database.run(`DO RELEASE_LOCK(${LOCK})`);
}

async function prepare(
  database: Database,
  parts: readonly Part[],
): Promise<void> {
  await lock(database);
  try {
    for (const step of await missingSteps(database, parts)) {
      await database.run(step);
    }
  } finally {
    await unlock(database);
  }
}

async function begin(database: Database, dataset: Dataset): Promise<Load> {
  if ((await missingSteps(database, dataset.parts)).length > 0) {
    throw new ConnectorError(
      'not_prepared',
      'The tables are missing or too old. Load without --data-only to make them.',
    );
  }
  await lock(database);
  await clear(database, PARTS);
  return await startLoad(database, dataset, async () => {
    await unlock(database);
  });
}

export const connect: Connect = async url => {
  const database = await openDatabase(url);
  return {
    parts: PARTS,
    plan: async parts =>
      (await missingSteps(database, parts)).map(step => `${step};`),
    prepare: async parts => {
      await prepare(database, parts);
    },
    live: async () => await liveYears(database),
    begin: async dataset => await begin(database, dataset),
    close: async () => {
      await database.close();
    },
  };
};
