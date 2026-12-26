// What the connector remembers in the database: the version of each table in its comment, and the
// year of its data in a table of its own. The loader and the client both read it.

import { z } from 'zod';
import { YEARS, YEARS_COMMENT } from './layout.ts';
import type { Names } from './names.ts';
import { type Part, PARTS, type Source } from './shared/index.ts';

/** Runs a statement, and gives its rows. */
export type Rows = <Row extends z.ZodType>(
  row: Row,
  sql: string,
  values?: readonly (string | number)[],
) => Promise<readonly z.output<Row>[]>;

const tableSchema = z.object({ comment: z.string() });

// A server that keeps every name in lower case also has this one so.
const FIND = `SELECT table_comment AS comment FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND table_name = IF(@@lower_case_table_names = 1, LOWER(?), ?)`;

const versionSchema = z.coerce.number().int().min(1).catch(0);

/** The version of a table, or 0 when it is not there, or not one of the tool for this part. */
export async function layoutOf(
  rows: Rows,
  name: string,
  comment: string,
): Promise<number> {
  const [found] = await rows(tableSchema, FIND, [name, name]);
  return found?.comment.startsWith(comment) === true
    ? versionSchema.parse(found.comment.slice(comment.length))
    : 0;
}

export const yearsLayout = async (rows: Rows): Promise<number> =>
  await layoutOf(rows, YEARS, YEARS_COMMENT);

const yearSchema = z.object({ part: z.string(), year: z.int() });

/** The year of the data of each part that has data. */
export async function liveYears(
  rows: Rows,
  names: Names,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  if ((await yearsLayout(rows)) === 0) {
    return {};
  }
  const found = await rows(yearSchema, `SELECT part, year FROM ${YEARS}`);
  // The table also has the parts that the person has under other names.
  return Object.fromEntries(
    PARTS.flatMap(part => {
      const row = found.find(one => one.part === names.key(part));
      return row === undefined ? [] : [[part, row.year]];
    }),
  );
}

/** The version of the table and the year of the data of each part that has data. */
export async function loadedIn(
  rows: Rows,
  names: Names,
): ReturnType<Source['loaded']> {
  const years = await liveYears(rows, names);
  const found = PARTS.map(async part => {
    const year = years[part];
    return year === undefined
      ? []
      : [
          [
            part,
            {
              year,
              layout: await layoutOf(
                rows,
                names.tables[part],
                names.comment(part),
              ),
            },
          ] as const,
        ];
  });
  return Object.fromEntries((await Promise.all(found)).flat());
}
