// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import type { Database } from './database.ts';
import { stepsOf, YEARS, YEARS_COMMENT, YEARS_STEPS } from './layout.ts';
import type { Names } from './names.ts';

const tableSchema = z.object({ comment: z.string() });

// A server that keeps every name in lower case also has this one so.
const FIND = `SELECT table_comment AS comment FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND table_name = IF(@@lower_case_table_names = 1, LOWER(?), ?)`;

const versionSchema = z.coerce.number().int().min(1).catch(0);

// The version of a table, or 0 when it is not there, or not one of the tool for this part.
async function layoutOf(
  database: Database,
  name: string,
  comment: string,
): Promise<number> {
  const [found] = await database.rows(tableSchema, FIND, [name, name]);
  return found?.comment.startsWith(comment) === true
    ? versionSchema.parse(found.comment.slice(comment.length))
    : 0;
}

const yearsLayout = async (database: Database): Promise<number> =>
  await layoutOf(database, YEARS, YEARS_COMMENT);

// The steps that a table of this version still needs.
function after(steps: readonly string[], layout: number): readonly string[] {
  if (layout > steps.length) {
    throw new ConnectorError(
      'newer_layout',
      'A newer version of @zipcodekit/mysql made these tables. Update @zipcodekit/mysql.',
    );
  }
  return steps.slice(layout);
}

/** The statements that are left to run before these parts can be loaded. */
export async function missingSteps(
  database: Database,
  names: Names,
  parts: readonly Part[],
): Promise<readonly string[]> {
  const steps = stepsOf(names);
  const missing = [...after(YEARS_STEPS, await yearsLayout(database))];
  for (const part of parts) {
    const layout = await layoutOf(
      database,
      names.tables[part],
      names.comment(part),
    );
    missing.push(...after(steps[part], layout));
  }
  return missing;
}

const yearSchema = z.object({ part: z.string(), year: z.int() });

/** The year of the data of each part that has data. */
export async function liveYears(
  database: Database,
  names: Names,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  if ((await yearsLayout(database)) === 0) {
    return {};
  }
  const rows = await database.rows(
    yearSchema,
    `SELECT part, year FROM ${YEARS}`,
  );
  // The table also has the parts that the person has under other names.
  return Object.fromEntries(
    PARTS.flatMap(part => {
      const row = rows.find(one => one.part === names.key(part));
      return row === undefined ? [] : [[part, row.year]];
    }),
  );
}
