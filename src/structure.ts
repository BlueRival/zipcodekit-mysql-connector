// What is missing in the database.

import { ConnectorError, type Part } from 'zipcodekit';
import type { Database } from './database.ts';
import { stepsOf, YEARS_STEPS } from './layout.ts';
import { layoutOf, yearsLayout } from './ledger.ts';
import type { Names } from './names.ts';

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
  const missing = [...after(YEARS_STEPS, await yearsLayout(database.rows))];
  for (const part of parts) {
    const layout = await layoutOf(
      database.rows,
      names.tables[part],
      names.comment(part),
    );
    missing.push(...after(steps[part], layout));
  }
  return missing;
}
