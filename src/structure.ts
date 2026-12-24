// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import type { Database } from './database.ts';
import { CREATE_YEARS, live, STEPS, YEARS } from './layout.ts';

const tableSchema = z.object({
  name: z.string(),
  // A table that this tool did not make has no version.
  layout: z.coerce.number().int().catch(0),
});

type Table = z.output<typeof tableSchema>;

const FIND = String.raw`SELECT table_name AS name, REGEXP_SUBSTR(table_comment, '(?<=^zipcodekit layout )[0-9]+$') AS layout
  FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'zipcodekit\_%'`;

function layoutOf(tables: readonly Table[], name: string): number {
  return tables.find(table => table.name === name)?.layout ?? 0;
}

/** The statements that are left to run before these parts can be loaded. */
export async function missingSteps(
  database: Database,
  parts: readonly Part[],
): Promise<readonly string[]> {
  const tables = await database.rows(tableSchema, FIND);
  if (parts.some(part => layoutOf(tables, live(part)) > STEPS[part].length)) {
    throw new ConnectorError(
      'newer_layout',
      'A newer version of @zipcodekit/mysql made these tables. Update @zipcodekit/mysql.',
    );
  }
  return [
    ...[CREATE_YEARS].slice(layoutOf(tables, YEARS)),
    ...parts.flatMap(part => STEPS[part].slice(layoutOf(tables, live(part)))),
  ];
}

const yearSchema = z.object({ part: z.enum(PARTS), year: z.int() });

/** The year of the data of each part that has data. */
export async function liveYears(
  database: Database,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  if (layoutOf(await database.rows(tableSchema, FIND), YEARS) === 0) {
    return {};
  }
  const rows = await database.rows(
    yearSchema,
    `SELECT part, year FROM ${YEARS}`,
  );
  return Object.fromEntries(rows.map(({ part, year }) => [part, year]));
}
