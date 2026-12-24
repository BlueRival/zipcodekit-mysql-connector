// The real database, as the test kit of the core wants it. The queries are those of the
// README, so what people copy from there is what is tested.

import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';
import { z } from 'zod';
import type { Place, TestTarget } from 'zipcodekit/test-kit';
import { connect } from '../../src/index.ts';

const METERS = 1000;

export const url = (): string =>
  z.string().parse(process.env['ZIPCODEKIT_TEST_URL']);

export const [zipQuery, stateQuery, nearQuery, atQuery] = z
  .tuple([z.string(), z.string(), z.string(), z.string()])
  .parse(
    Array.from(
      readFileSync('README.md', 'utf8').matchAll(/```sql\n(?<sql>[^`]+)```/gu),
      match => match.groups?.['sql'],
    ),
  );

/** Runs statements on a connection of its own, as another program would. */
export async function sql(
  text: string,
  values: Readonly<Record<string, string | number>> = {},
): Promise<object> {
  const connection = await createConnection({
    uri: url(),
    namedPlaceholders: true,
    multipleStatements: true,
  });
  try {
    const [rows] = await connection.query(text, values);
    return rows;
  } finally {
    await connection.end();
  }
}

export const zips = async (
  text: string,
  values: Readonly<Record<string, string | number>> = {},
): Promise<readonly string[]> =>
  z
    .array(z.object({ zip: z.string() }))
    .parse(await sql(text, values))
    .map(row => row.zip);

const TABLES = ['points', 'states', 'counties', 'boundaries', 'years'];

export const target: TestTarget = {
  connect: async () => await connect(url()),
  async reset() {
    await sql(
      `DROP VIEW IF EXISTS mine; DROP TABLE IF EXISTS shops, ${TABLES.map(name => `zipcodekit_${name}, zipcodekit_loading_${name}`).join(', ')}`,
    );
  },
  async markNewer() {
    await sql(
      "ALTER TABLE zipcodekit_points COMMENT = 'zipcodekit layout 1000'",
    );
  },
  queries: {
    async zip(zip): Promise<Place | undefined> {
      return z
        .array(z.object({ lon: z.number(), lat: z.number() }))
        .parse(await sql(zipQuery, { zip }))[0];
    },
    inState: async state => await zips(stateQuery, { state }),
    near: async ({ lon, lat }, kilometers) =>
      await zips(nearQuery, { lon, lat, meters: kilometers * METERS }),
    at: async ({ lon, lat }) => await zips(atQuery, { lon, lat }),
  },
};
