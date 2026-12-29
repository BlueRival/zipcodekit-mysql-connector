// The real database, as the test kit of the core wants it. The queries are those of the
// README, so what people copy from there is what is tested.

import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { createConnection } from 'mysql2/promise';
import { z } from 'zod';
import { PARTS, type Tables } from 'zipcodekit';
import {
  OTHER_TABLES,
  type Place,
  type Queries,
  type ReadPart,
  type DatabaseTarget,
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

const foundSchema = z.array(
  z.object({
    lon: z.number(),
    lat: z.number(),
    tags: z.array(z.string()).readonly(),
  }),
);

async function findZip(
  zip: string,
  tables: Tables,
): Promise<(Place & { readonly tags: readonly string[] }) | undefined> {
  const rows = await sql(withTables(zipQuery, tables), { zip });
  return foundSchema.parse(rows)[0];
}

const queriesOf = (tables: Tables): Queries => ({
  async zip(zip) {
    const found = await findZip(zip, tables);
    return found === undefined ? undefined : { lon: found.lon, lat: found.lat };
  },
  tags: async zip => (await findZip(zip, tables))?.tags,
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

const withPassword = (password: string): string => {
  const address = new URL(url());
  address.password = password;
  return address.href;
};

const OTHER = 'other-zips';

const area = z.coerce.number();
const areas = { landM2: area, waterM2: area };
const recordSchema = z.array(z.looseObject(areas));
const COLUMNS: Readonly<Record<ReadPart, string>> = {
  points: 'zip, lon, lat, tags',
  states: 'zip, state, fips, name',
  counties: 'zip, county, name, state',
};

const connectionSchema = z.tuple([z.object({ id: z.number() })]);

export const target: DatabaseTarget = {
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
  connectTo: async address => await connect(address),
  nowhere: 'mysql://user:secret@127.0.0.1:1/zips',
  wrongPassword: () => withPassword('wrong'),
  records: async part =>
    recordSchema
      .parse(
        await sql(
          `SELECT ${COLUMNS[part]}, land_m2 AS landM2, water_m2 AS waterM2 FROM zipcodekit_${part}`,
        ),
      )
      .map(record => ({ ...record })),
  async runPlan(steps) {
    await sql(steps.join('\n'));
  },
  async addForeignPoints() {
    await sql(
      "CREATE TABLE zipcodekit_points (zip text); INSERT INTO zipcodekit_points VALUES ('mine')",
    );
    return async () =>
      (await zips("SELECT zip FROM zipcodekit_points WHERE zip = 'mine'"))
        .length === 1;
  },
  elsewhere: {
    destination: { database: OTHER, tables: { points: 'order' } },
    url() {
      const address = new URL(url());
      address.pathname = `/${OTHER}`;
      return address.href;
    },
    async make() {
      await sql(
        `DROP DATABASE IF EXISTS \`${OTHER}\`; CREATE DATABASE \`${OTHER}\``,
      );
    },
    async remove() {
      await sql(`DROP DATABASE \`${OTHER}\``);
    },
    zips: async () => await zips(`SELECT zip FROM \`${OTHER}\`.\`order\``),
  },
  refusedDestinations: [
    { destination: { schema: 'geo' }, code: 'not_supported' },
    { destination: { database: 'nowhere' }, code: 'denied' },
  ],
  async addView() {
    await sql('CREATE VIEW mine AS SELECT zip FROM zipcodekit_points');
    return async () => await zips('SELECT zip FROM mine ORDER BY zip');
  },
  async addReference(zip) {
    await sql(
      `CREATE TABLE shops (zip char(5), FOREIGN KEY (zip) REFERENCES zipcodekit_points (zip)); INSERT INTO shops VALUES ('${zip}')`,
    );
  },
  async cutLoad() {
    const [{ id }] = connectionSchema.parse(
      await sql(
        "SELECT IS_USED_LOCK(CONCAT('zipcodekit.', MD5(DATABASE()))) AS id",
      ),
    );
    await sql(`KILL ${String(id)}`);
    // Until the connector has seen that its connection is gone.
    await setTimeout(500);
  },
  lock: undefined,
  badBoundary: undefined,
  queries: queriesOf({}),
  queriesOf,
};
