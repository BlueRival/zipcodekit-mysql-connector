// The connector against a real MySQL: the test kit of the core, then what is particular to
// MySQL.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'vitest';
import { z } from 'zod';
import type { Batch, Connector, MultiPolygon } from 'zipcodekit';
import { databaseTests } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';
import { atQuery, nearQuery, sql, target, url, zips } from './target.ts';

describe('the test kit', () => {
  for (const { name, run } of databaseTests(target)) {
    it(name, run);
  }
});

const points = (...list: readonly string[]): Batch => ({
  part: 'points',
  records: list.map((zip, index) => ({
    zip,
    // A grid of 200 in a row, a tenth of a degree apart.
    lon: (index % 200) / 10,
    lat: Math.floor(index / 200) / 10,
    landM2: 1,
    waterM2: 0,
    tags: ['standard'],
  })),
});

async function using(
  work: (connector: Connector) => Promise<void>,
): Promise<void> {
  const connector = await target.connect();
  try {
    await work(connector);
  } finally {
    await connector.close();
  }
}

async function load(batch: Batch): Promise<void> {
  await using(async connector => {
    const { part } = batch;
    await connector.prepare([part]);
    const started = await connector.begin({ year: 2030, parts: [part] });
    await started.write(batch);
    try {
      await started.commit();
    } catch (caught) {
      await started.rollback();
      throw caught;
    }
  });
}

const hasCode =
  (code: string) =>
  (error: Readonly<Error>): boolean =>
    'code' in error && error.code === code;

beforeEach(async () => {
  await target.reset();
});

// As many as there are ZIPs: MySQL reads a small table without its index.
const list = Array.from({ length: 30_000 }, (_, index) =>
  String(index).padStart(5, '0'),
);

const indexOf = async (query: string): Promise<string | null> => {
  const [row] = z
    .tuple([z.object({ key: z.string().nullable() })])
    .parse(await sql(`EXPLAIN ${query}`, { lon: 5, lat: 5, meters: 2000 }));
  return row.key;
};

const square = (lon: number): MultiPolygon => ({
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [lon, 0],
        [lon + 0.01, 0],
        [lon + 0.01, 0.01],
        [lon, 0.01],
        [lon, 0],
      ],
    ],
  ],
});

describe('the queries of the README', () => {
  it('find ZIPs near a point with the index', async () => {
    await load(points(...list));
    assert.equal(await indexOf(nearQuery), 'shape');
    const near = await zips(nearQuery, { lon: 5, lat: 5, meters: 12_000 });
    assert.equal(near[0], '10050');
    assert.deepEqual(
      new Set(near),
      new Set(['09850', '10049', '10050', '10051', '10250']),
    );
  });

  it('find the ZIP at a point with the index', async () => {
    await load({
      part: 'boundaries',
      records: list.map((zip, index) => ({
        zip,
        geometry: square((index % 17_000) / 100),
      })),
    });
    assert.equal(await indexOf(atQuery), 'shape');
  });
});

describe('the destination', () => {
  it('works in a database that version 0.1 has made', async () => {
    await sql(
      "CREATE TABLE zipcodekit_years (part varchar(20) PRIMARY KEY, year int NOT NULL) COMMENT = 'zipcodekit layout 1'; INSERT INTO zipcodekit_years VALUES ('points', 2026)",
    );
    const connector = await target.connect({
      tables: { counties: 'a_name_that_is_longer_than_twenty' },
    });
    try {
      assert.deepEqual(await connector.live(), { points: 2026 });
      await connector.prepare(['counties']);
      const started = await connector.begin({
        year: 2030,
        parts: ['counties'],
      });
      await started.commit();
      assert.deepEqual(await connector.live(), {
        points: 2026,
        counties: 2030,
      });
    } finally {
      await connector.close();
      await sql('DROP TABLE IF EXISTS a_name_that_is_longer_than_twenty');
    }
  });
});

describe('the tables of version 0.4', () => {
  it('get the tags at the next load, and stay in place', async () => {
    await sql(
      `CREATE TABLE zipcodekit_years (part varchar(100) PRIMARY KEY, year int NOT NULL) COMMENT = 'zipcodekit layout 2';
      INSERT INTO zipcodekit_years VALUES ('points', 2026);
      CREATE TABLE zipcodekit_points (zip char(5) PRIMARY KEY, lon double NOT NULL, lat double NOT NULL, land_m2 bigint NOT NULL, water_m2 bigint NOT NULL, point point NOT NULL SRID 4326, SPATIAL INDEX shape (point)) COMMENT = 'zipcodekit layout 1';
      INSERT INTO zipcodekit_points VALUES ('00000', 0, 0, 1, 0, ST_SRID(POINT(0, 0), 4326));
      CREATE VIEW mine AS SELECT zip FROM zipcodekit_points`,
    );
    await load(points('00000', '00001'));
    assert.deepEqual(await target.queries.tags('00000'), ['standard']);
    assert.deepEqual(await zips('SELECT zip FROM mine ORDER BY zip'), [
      '00000',
      '00001',
    ]);
  });
});

describe('connect', () => {
  it('says that the server wants an encrypted login', async () => {
    const plain = new URL(url());
    plain.search = '';
    await sql('FLUSH PRIVILEGES');
    await assert.rejects(connect(plain.href), (error: Readonly<Error>) =>
      error.message.includes('?ssl={}'),
    );
  });

  it('says that the certificate of the server is not trusted', async () => {
    const strict = new URL(url());
    strict.search = '?ssl={}';
    await assert.rejects(connect(strict.href), hasCode('unreachable'));
  });

  it('says that the address names no database', async () => {
    const unnamed = new URL(url());
    unnamed.pathname = '/';
    const connector = await connect(unnamed.href);
    await assert.rejects(connector.prepare(['points']), hasCode('denied'));
    await connector.close();
  });
});
