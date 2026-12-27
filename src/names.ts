// The names of the tables, from what the person chose.

import type { Destination } from 'zipcodekit';
import { ClientError, type Part } from './shared/index.ts';

/** Names that are ready for a statement, unless it says otherwise. */
export interface Names {
  /** The name of the table of each part, as plain text. */
  readonly tables: Readonly<Record<Part, string>>;
  readonly live: (part: Part) => string;
  /** What the connector writes in the comment of a table, before the version. */
  readonly comment: (part: Part) => string;
  /** What the table of the years calls a part. */
  readonly key: (part: Part) => string;
}

const quote = (name: string): string => `\`${name}\``;

export function namesOf({ schema, tables: chosen = {} }: Destination): Names {
  if (schema !== undefined) {
    throw new ClientError(
      'not_supported',
      'MySQL has no schemas inside a database. Leave the schema out, and choose the database instead.',
    );
  }
  const tables = {
    points: 'zipcodekit_points',
    states: 'zipcodekit_states',
    counties: 'zipcodekit_counties',
    boundaries: 'zipcodekit_boundaries',
    ...chosen,
  };
  return {
    tables,
    live: part => quote(tables[part]),
    // A name that a person chose does not say which part the table holds, so the comment does.
    comment: part =>
      chosen[part] === undefined
        ? 'zipcodekit layout '
        : `zipcodekit ${part} layout `,
    key: part =>
      chosen[part] === undefined ? part : `${part}=${chosen[part]}`,
  };
}
