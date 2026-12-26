// The client against a real MySQL: the tests that the client of every database passes, then what is
// particular to MySQL.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'vitest';
import { z } from 'zod';
import { connect } from '../../src/connector.ts';
import { openClient } from '../../src/index.ts';
import {
  type ClientTarget,
  clientTests,
  loadWith,
} from '../shared/client-tests.ts';
import { EVERYTHING } from '../shared/data.ts';
import { sql, target, url } from './target.ts';

const clientTarget: ClientTarget = {
  open: async location => await openClient({ url: url(), ...location }),
  openNowhere: async () =>
    await openClient({ url: 'mysql://user:secret@127.0.0.1:1/none' }),
  async load(data, location) {
    await loadWith(await connect(url(), location), data);
  },
  reset: async () => {
    await target.reset();
  },
};

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});

const as = (user: string): string => {
  const address = new URL(url());
  address.username = user;
  address.password = 'reader';
  return address.href;
};

const database = (): string => new URL(url()).pathname.slice(1);

describe('the client of MySQL', () => {
  beforeEach(async () => {
    await target.reset();
    await clientTarget.load({ year: 2030, batches: EVERYTHING });
    await sql(
      "DROP USER IF EXISTS reader; CREATE USER reader IDENTIFIED BY 'reader'",
    );
  });

  it('needs no more than the right to read', async () => {
    await sql(`GRANT SELECT ON \`${database()}\`.* TO reader`);
    const client = await openClient({ url: as('reader') });
    assert.deepEqual(await client.inState('WY'), ['82001', '82002']);
    await client.close();
  });

  it('says what a user lacks who may not read', async () => {
    await assert.rejects(openClient({ url: as('reader') }), { code: 'denied' });
    await assert.rejects(openClient({ url: as('nobody') }), { code: 'denied' });
  });

  it('goes on after the server ends a connection that nobody uses', async () => {
    const client = await openClient({ url: url() });
    const ids = z
      .array(z.object({ id: z.number() }))
      .parse(
        await sql(
          "SELECT id FROM information_schema.processlist WHERE command = 'Sleep'",
        ),
      );
    assert.ok(ids.length > 0);
    for (const { id } of ids) {
      await sql(`KILL ${String(id)}`);
    }
    // The end of the connection arrives on its own. Until then a question can meet it.
    await client.find('80001').catch(() => {});
    assert.equal((await client.find('80001'))?.zip, '80001');
    await client.close();
  });

  it('gives the error of the server when it is not an expected one', async () => {
    const client = await openClient({ url: url() });
    await sql('ALTER TABLE zipcodekit_points DROP COLUMN land_m2');
    await assert.rejects(client.find('80001'), { code: 'failed' });
    await client.close();
  });

  it('looks in the database that is named, and has no schemas', async () => {
    await assert.rejects(openClient({ url: url(), database: 'not_there' }), {
      code: 'denied',
    });
    await assert.rejects(openClient({ url: url(), schema: 'mine' }), {
      code: 'not_supported',
    });
  });
});
