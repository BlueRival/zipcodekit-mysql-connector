// The connector against a real MySQL: the test kit of the core, then what is particular to
// MySQL.

import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { beforeEach, describe, it } from 'vitest';
import { z } from 'zod';
import type { Batch, Connector, MultiPolygon } from 'zipcodekit';
import { connectorTests } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';
import { atQuery, nearQuery, sql, target, url, zips } from './target.ts';

describe('the test kit', () => {
  for (const { name, run } of connectorTests(target)) {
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

const ALL = 'SELECT zip FROM zipcodekit_points ORDER BY zip';

const hasCode =
  (code: string) =>
  (error: Readonly<Error>): boolean =>
    'code' in error && error.code === code;

beforeEach(async () => {
  await target.reset();
});

describe('the tables of the person', () => {
  const SHOPS =
    "CREATE TABLE shops (zip char(5), FOREIGN KEY (zip) REFERENCES zipcodekit_points (zip)); INSERT INTO shops VALUES ('00001')";

  it('keep their views and foreign keys through a load', async () => {
    await load(points('00001', '00002'));
    await sql(
      `CREATE VIEW mine AS SELECT zip FROM zipcodekit_points; ${SHOPS}`,
    );
    await load(points('00001', '00003'));
    assert.deepEqual(await zips('SELECT zip FROM mine ORDER BY zip'), [
      '00001',
      '00003',
    ]);
  });

  it('stop a load that would remove a ZIP they point at', async () => {
    await load(points('00001'));
    await sql(SHOPS);
    await assert.rejects(load(points('00002')), hasCode('in_use'));
    assert.deepEqual(await zips(ALL), ['00001']);
  });

  it('are not touched when one has the name of a table of the connector', async () => {
    await sql(
      "CREATE TABLE zipcodekit_points (zip text); INSERT INTO zipcodekit_points VALUES ('mine')",
    );
    await using(async connector => {
      await assert.rejects(
        connector.prepare(['points']),
        hasCode('name_taken'),
      );
    });
    assert.deepEqual(await zips(ALL), ['mine']);
  });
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

describe('a load', () => {
  it('that loses its connection fails, and leaves the live data alone', async () => {
    await load(points('00001'));
    const connector = await target.connect();
    const started = await connector.begin({ year: 2031, parts: ['points'] });
    await started.write(points('00002'));
    const [{ id }] = z
      .tuple([z.object({ id: z.number() })])
      .parse(
        await sql(
          "SELECT IS_USED_LOCK(CONCAT('zipcodekit.', MD5(DATABASE()))) AS id",
        ),
      );
    await sql(`KILL ${String(id)}`);
    // Until the connector has seen that its connection is gone.
    await setTimeout(500);
    await assert.rejects(started.commit());
    assert.deepEqual(await zips(ALL), ['00001']);
    await load(points('00003'));
  });

  it('works for a person who runs the plan by hand', async () => {
    await using(async connector => {
      assert.deepEqual(await connector.live(), {});
      await sql((await connector.plan(['points', 'states'])).join('\n'));
      assert.deepEqual(await connector.plan(['points', 'states']), []);
      assert.deepEqual(await connector.live(), {});
    });
  });
});

describe('the destination', () => {
  it('is another database, and names that need quotes', async () => {
    await sql(
      'DROP DATABASE IF EXISTS `other-zips`; CREATE DATABASE `other-zips`',
    );
    const connector = await target.connect({
      database: 'other-zips',
      tables: { points: 'order', states: 'my-states' },
    });
    try {
      await connector.prepare(['points', 'states']);
      const started = await connector.begin({ year: 2030, parts: ['points'] });
      await started.write(points('00001'));
      await started.commit();
      assert.deepEqual(await connector.live(), { points: 2030 });
      assert.deepEqual(await zips('SELECT zip FROM `other-zips`.`order`'), [
        '00001',
      ]);
    } finally {
      await connector.close();
      await sql('DROP DATABASE `other-zips`');
    }
  });

  it('is refused when it has a schema, or a database that is not there', async () => {
    await assert.rejects(
      target.connect({ schema: 'geo' }),
      hasCode('not_supported'),
    );
    await assert.rejects(
      target.connect({ database: 'nowhere' }),
      hasCode('denied'),
    );
  });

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

describe('the same counties twice', () => {
  it('are there once', async () => {
    await target.reset();
    const areas = { landM2: 1, waterM2: 0 };
    const records = ['08001', '08059'].map(county => ({
      zip: '00001',
      county,
      name: 'A',
      state: 'CO',
      ...areas,
    }));
    for (const year of [2030, 2031]) {
      await using(async connector => {
        await connector.prepare(['counties']);
        const started = await connector.begin({ year, parts: ['counties'] });
        await started.write({ part: 'counties', records });
        await started.commit();
      });
    }
    assert.deepEqual(await zips('SELECT zip FROM zipcodekit_counties'), [
      '00001',
      '00001',
    ]);
  });
});

describe('connect', () => {
  it('says that no server answers, and never prints the address', async () => {
    await assert.rejects(
      connect('mysql://user:secret@127.0.0.1:1/zips'),
      (error: Readonly<Error>) =>
        hasCode('unreachable')(error) && !error.message.includes('secret'),
    );
  });

  it('says that the server refuses the user', async () => {
    const wrong = new URL(url());
    wrong.password = 'wrong';
    await assert.rejects(connect(wrong.href), hasCode('denied'));
  });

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
