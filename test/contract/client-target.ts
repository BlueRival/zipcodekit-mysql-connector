// What the client tests need to know of MySQL. The tests are in the shared repository, the same for
// every database.

import { connect as connectLoader } from '../../src/connector.ts';
import { connect } from '../../src/index.ts';
import type { ClientTarget } from '../shared/client-tests.ts';
import { openTunnel } from '../shared/tunnel.ts';
import { sql, target, url } from './target.ts';

const as = (user: string, password: string): string => {
  const address = new URL(url());
  address.username = user;
  address.password = password;
  return address.href;
};

export const clientTarget: ClientTarget = {
  connect,
  url,
  nowhere: 'mysql://user:secret@127.0.0.1:1/none',
  lacks: ['schema'],
  loader: async location => await connectLoader(url(), location),
  reset: async () => {
    await target.reset();
  },
  async addUser(rights) {
    await sql(
      "DROP USER IF EXISTS reader; CREATE USER reader IDENTIFIED BY 'reader'",
    );
    if (rights === 'read') {
      await sql(
        `GRANT SELECT ON \`${new URL(url()).pathname.slice(1)}\`.* TO reader`,
      );
    }
    return as('reader', 'reader');
  },
  async breakPoints() {
    await sql('ALTER TABLE zipcodekit_points DROP COLUMN land_m2');
  },
  async addForeignPoints() {
    await sql('CREATE TABLE zipcodekit_points (id INT)');
  },
  tunnel: openTunnel,
};
