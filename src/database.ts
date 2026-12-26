// The connection, and what its failures mean.

import { type Connection, createConnection } from 'mysql2/promise';
import { z } from 'zod';
import { ConnectorError, type ConnectorErrorCode } from 'zipcodekit';

type Value = string | number;

/** A connection that runs one statement after the other. */
export interface Database {
  /** Runs a statement, and gives its rows as the schema types them. */
  rows<Row extends z.ZodType>(
    row: Row,
    sql: string,
    values?: readonly Value[],
  ): Promise<readonly z.output<Row>[]>;
  run(sql: string, values?: readonly Value[]): Promise<void>;
  /** Runs the work in one transaction: all of it counts, or nothing. */
  transaction(work: () => Promise<void>): Promise<void>;
  close(): Promise<void>;
}

const UNREACHABLE = [
  'unreachable',
  'No MySQL server answers at the address in ZIPCODEKIT_URL.',
] as const;
const DENIED = [
  'denied',
  'MySQL refuses the user, the password or the database. Look at ZIPCODEKIT_URL and --database.',
] as const;
const NO_DATABASE = [
  'denied',
  'The address in ZIPCODEKIT_URL names no database. Name it with --database, or in the address: mysql://user:password@host/database.',
] as const;
const NOT_ENCRYPTED = [
  'denied',
  'MySQL takes this password only over an encrypted connection. Add ?ssl={} to the end of the address in ZIPCODEKIT_URL.',
] as const;
const NOT_ALLOWED = [
  'denied',
  'The user of the database may not do this. Ask its owner for the right, or have them run what "zipcodekit plan" prints, and then load with --data-only.',
] as const;
const NOT_SUPPORTED = [
  'not_supported',
  'The server does not know a statement of this connector. It needs MySQL 8.0.26 or newer; MariaDB has a connector of its own.',
] as const;

const MEANINGS: Readonly<
  Record<string, readonly [ConnectorErrorCode, string]>
> = {
  ECONNREFUSED: UNREACHABLE,
  ENOTFOUND: UNREACHABLE,
  ETIMEDOUT: UNREACHABLE,
  EHOSTUNREACH: UNREACHABLE,
  ER_ACCESS_DENIED_ERROR: DENIED,
  ER_BAD_DB_ERROR: DENIED,
  ER_DBACCESS_DENIED_ERROR: DENIED,
  ER_NO_DB_ERROR: NO_DATABASE,
  // The name of the lock is made from the name of the database.
  ER_USER_LOCK_WRONG_NAME: NO_DATABASE,
  PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED: NOT_ENCRYPTED,
  HANDSHAKE_SSL_ERROR: [
    'unreachable',
    'The certificate of the MySQL server is not one that this computer trusts. NODE_EXTRA_CA_CERTS can name the file of its certificate authority.',
  ],
  ER_TABLEACCESS_DENIED_ERROR: NOT_ALLOWED,
  ER_SPECIFIC_ACCESS_DENIED_ERROR: NOT_ALLOWED,
  ER_PARSE_ERROR: NOT_SUPPORTED,
  ER_SP_DOES_NOT_EXIST: NOT_SUPPORTED,
  ER_TABLE_EXISTS_ERROR: [
    'name_taken',
    'A table that this load needs is there already, and this tool did not make it for this part. Rename it, or choose another name with --tables.',
  ],
  ER_ROW_IS_REFERENCED_2: [
    'in_use',
    'A foreign key of yours points at a ZIP that is not in the new data. Change or remove those rows, or give the foreign key ON DELETE SET NULL or CASCADE.',
  ],
};

const codeSchema = z.object({ code: z.string() });

// The same failure, in the words of the interface when it is an expected one.
function explain(error: Error): Error {
  const { data } = codeSchema.safeParse(error);
  const meaning = MEANINGS[data?.code ?? ''];
  return meaning === undefined ? error : new ConnectorError(...meaning, error);
}

async function connectTo(url: string, name?: string): Promise<Connection> {
  // The name goes before the one in the address.
  const options = name === undefined ? {} : { database: name };
  const connection = await createConnection({ uri: url, ...options }).catch(
    (caught: Error) => {
      throw explain(caught);
    },
  );
  // A connection that breaks between two statements. The next statement fails with it.
  connection.on('error', () => {});
  return connection;
}

type Query = (
  sql: string,
  values?: readonly Value[],
) => Promise<z.output<typeof resultSchema>>;

// Rows, or the summary of a statement that gives none.
const resultSchema = z.union([z.array(z.looseObject({})), z.looseObject({})]);

async function inTransaction(
  query: Query,
  work: () => Promise<void>,
): Promise<void> {
  await query('START TRANSACTION');
  try {
    await work();
    await query('COMMIT');
  } catch (caught) {
    await query('ROLLBACK');
    throw caught;
  }
}

/** Connects to the database at the address, or to the one with this name there. */
export async function openDatabase(
  url: string,
  name?: string,
): Promise<Database> {
  const connection = await connectTo(url, name);
  const query: Query = async (sql, values = []) => {
    const [result] = await connection
      .query(sql, [...values])
      .catch((caught: Error) => {
        throw explain(caught);
      });
    return resultSchema.parse(result);
  };
  return {
    async rows(row, sql, values) {
      return z.array(row).parse(await query(sql, values));
    },
    async run(sql, values) {
      await query(sql, values);
    },
    async transaction(work) {
      await inTransaction(query, work);
    },
    async close() {
      await connection.end();
    },
  };
}
