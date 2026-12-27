// What an app imports. It needs nothing of zipcodekit, which only loads data; what zipcodekit uses
// is in connector.ts. The interface, and what is the same for every database, is in shared.

import { type Connect, connectTo } from './shared/index.ts';
import { openSource } from './source.ts';

/** Connects to the ZIP codes in a MySQL database. */
export const connect: Connect = connectTo({ name: 'mysql', openSource });

export * from './shared/public.ts';
