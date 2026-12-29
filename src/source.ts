// What the shared client asks of MySQL. A pool answers many questions at once.

import { createPool, type Pool } from 'mysql2/promise';
import { z } from 'zod';
import { loadedIn } from './ledger.ts';
import { type Names, namesOf } from './names.ts';
import {
  boxAround,
  ClientError,
  type ClientErrorCode,
  type ClientOptions,
  multiPolygonSchema,
  type Part,
  type Source,
  zipCountySchema,
  zipPointSchema,
  zipStateSchema,
} from './shared/index.ts';

type Value = string | number | readonly string[];

type Ask = <Row extends z.ZodType>(
  row: Row,
  sql: string,
  values?: readonly Value[],
) => Promise<readonly z.output<Row>[]>;

const UNREACHABLE = [
  'unreachable',
  'No MySQL server answers at the address.',
] as const;
const DENIED = [
  'denied',
  'MySQL refuses the user, the password or the database.',
] as const;

// By the error code of the server, or of the network.
const MEANINGS: Readonly<Record<string, readonly [ClientErrorCode, string]>> = {
  ECONNREFUSED: UNREACHABLE,
  ECONNRESET: UNREACHABLE,
  EHOSTUNREACH: UNREACHABLE,
  ENOTFOUND: UNREACHABLE,
  ETIMEDOUT: UNREACHABLE,
  ER_ACCESS_DENIED_ERROR: DENIED,
  ER_BAD_DB_ERROR: DENIED,
  ER_DBACCESS_DENIED_ERROR: DENIED,
  ER_NO_DB_ERROR: [
    'denied',
    'The address names no database. Name it with the option database, or in the address: mysql://user:password@host/database.',
  ],
  PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED: [
    'denied',
    'MySQL takes this password only over an encrypted connection. Add ?ssl={} to the end of the address.',
  ],
  HANDSHAKE_SSL_ERROR: [
    'unreachable',
    'The certificate of the MySQL server is not one that this computer trusts. NODE_EXTRA_CA_CERTS can name the file of its certificate authority.',
  ],
  ER_TABLEACCESS_DENIED_ERROR: [
    'denied',
    'The user of the database may not read the tables. Its owner can grant SELECT on them.',
  ],
};

// An error without a code has a meaning of its own.
const codeSchema = z.object({ code: z.string().catch('') });

function explain(error: Error): Error {
  const meaning = MEANINGS[codeSchema.parse(error).code];
  return meaning === undefined ? error : new ClientError(...meaning, error);
}

const askOn =
  (pool: Readonly<Pick<Pool, 'query'>>): Ask =>
  async (row, sql, values = []) => {
    const [rows] = await pool.query(sql, [...values]).catch((caught: Error) => {
      throw explain(caught);
    });
    return z.array(row).parse(rows);
  };

// The versions of the tables that the statements below read.
const NEEDS: Readonly<Record<Part, number>> = {
  points: 2,
  states: 1,
  counties: 1,
  boundaries: 1,
};

const METERS = 1000;
// MySQL measures on a ball that is a little smaller than the one of the client. This is more
// than the difference, and the client drops what is too far.
const MARGIN = 1.01;

const AREAS = 'land_m2 AS landM2, water_m2 AS waterM2';
const POINT = `SELECT zip, lon, lat, ${AREAS}, tags FROM`;
const WITHIN = 'ST_Distance_Sphere(point, ST_SRID(POINT(?, ?), 4326)) <= ?';

const zipSchema = z.object({ zip: z.string() });

async function zipsOf(
  rows: Promise<readonly z.output<typeof zipSchema>[]>,
): Promise<readonly string[]> {
  return (await rows).map(({ zip }) => zip);
}

type Reads = Omit<Source, 'needs' | 'loaded' | 'close'>;

const pointReads = (
  ask: Ask,
  { live }: Names,
): Pick<Reads, 'points' | 'pointsNear'> => ({
  points: async zips =>
    await ask(zipPointSchema, `${POINT} ${live('points')} WHERE zip IN (?)`, [
      zips,
    ]),
  async pointsNear({ lon, lat }, kilometers) {
    const meters = kilometers * METERS * MARGIN;
    const isInBox = boxAround({ lon, lat }, kilometers) !== undefined;
    return isInBox
      ? await ask(
          zipPointSchema,
          `${POINT} ${live('points')} WHERE MBRContains(ST_Buffer(ST_SRID(POINT(?, ?), 4326), ?), point) AND ${WITHIN}`,
          [lon, lat, meters, lon, lat, meters],
        )
      : // Near a pole, or where the longitude jumps, there is no box to search in.
        await ask(
          zipPointSchema,
          `${POINT} ${live('points')} WHERE ${WITHIN}`,
          [lon, lat, meters],
        );
  },
});

const regionReads = (
  ask: Ask,
  { live }: Names,
): Pick<Reads, 'states' | 'inState' | 'counties' | 'inCounty'> => ({
  states: async zip =>
    await ask(
      zipStateSchema,
      `SELECT state, fips, name, ${AREAS} FROM ${live('states')} WHERE zip = ?`,
      [zip],
    ),
  inState: async state =>
    await zipsOf(
      ask(zipSchema, `SELECT zip FROM ${live('states')} WHERE state = ?`, [
        state,
      ]),
    ),
  counties: async zip =>
    await ask(
      zipCountySchema,
      `SELECT county, name, state, ${AREAS} FROM ${live('counties')} WHERE zip = ?`,
      [zip],
    ),
  inCounty: async county =>
    await zipsOf(
      ask(zipSchema, `SELECT zip FROM ${live('counties')} WHERE county = ?`, [
        county,
      ]),
    ),
});

const boundaryReads = (
  ask: Ask,
  { live }: Names,
): Pick<Reads, 'containing' | 'boundary'> => ({
  containing: async ({ lon, lat }) =>
    await zipsOf(
      ask(
        zipSchema,
        `SELECT zip FROM ${live('boundaries')} WHERE ST_Intersects(boundary, ST_SRID(POINT(?, ?), 4326))`,
        [lon, lat],
      ),
    ),
  async boundary(zip) {
    const [found] = await ask(
      z.object({ boundary: multiPolygonSchema }),
      `SELECT ST_AsGeoJSON(boundary) AS boundary FROM ${live('boundaries')} WHERE zip = ?`,
      [zip],
    );
    return found?.boundary;
  },
});

/** Opens a pool. It connects at the first question. */
export function openSource({ url, database, ...rest }: ClientOptions): Source {
  const names = namesOf(rest);
  // The name goes before the one in the address.
  const pool = createPool({
    uri: url,
    ...(database === undefined ? {} : { database }),
  });
  const ask = askOn(pool);
  return {
    needs: NEEDS,
    loaded: async () => await loadedIn(ask, names),
    ...pointReads(ask, names),
    ...regionReads(ask, names),
    ...boundaryReads(ask, names),
    close: async () => {
      await pool.end();
    },
  };
}
