// The real database, as the test kit of the core wants it. The queries are those of the
// README, so what people copy from there is what is tested.

import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';
import { z } from 'zod';
import { PARTS, type Tables } from 'zipcodekit';
import {
  OTHER_TABLES,
  type Place,
  type Queries,
  type TestTarget,
} from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';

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

const TABLES = [
  ...['points', 'states', 'counties', 'boundaries', 'years'].flatMap(name => [
    `zipcodekit_${name}`,
    `zipcodekit_loading_${name}`,
  ]),
  ...Object.values(OTHER_TABLES),
];

// The query of the README, asked of tables with other names.
const withTables = (query: string, tables: Tables): string =>
  PARTS.reduce((text, part) => {
    const name = tables[part];
    return name === undefined
      ? text
      : text.replaceAll(`zipcodekit_${part}`, name);
  }, query);

const queriesOf = (tables: Tables): Queries => ({
  async zip(zip): Promise<Place | undefined> {
    return z
      .array(z.object({ lon: z.number(), lat: z.number() }))
      .parse(await sql(withTables(zipQuery, tables), { zip }))[0];
  },
  inState: async state => await zips(withTables(stateQuery, tables), { state }),
  near: async ({ lon, lat }, kilometers) =>
    await zips(withTables(nearQuery, tables), {
      lon,
      lat,
      meters: kilometers * METERS,
    }),
  at: async ({ lon, lat }) =>
    await zips(withTables(atQuery, tables), { lon, lat }),
});

export const target: TestTarget = {
  connect: async destination => await connect(url(), destination),
  async reset() {
    await sql(
      `DROP VIEW IF EXISTS mine; DROP TABLE IF EXISTS shops, ${TABLES.join(', ')}`,
    );
  },
  async markNewer() {
    await sql(
      "ALTER TABLE zipcodekit_points COMMENT = 'zipcodekit layout 1000'",
    );
  },
  queries: queriesOf({}),
  queriesOf,
};
