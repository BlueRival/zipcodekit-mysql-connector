// The tables, and how each version of them came to be. The version of a table is in its
// comment, so one statement makes or changes a table and records that it did.
//
// A change of a table is a new statement at the end of its list, and it sets the comment of
// its place in the list. A statement that is out never changes.

import type { Part } from 'zipcodekit';
import type { Names } from './names.ts';

const AREAS = 'land_m2 bigint NOT NULL, water_m2 bigint NOT NULL';

/**
 * The table that a load fills. A person cannot choose a name that starts like this, so it is
 * never the table of anyone.
 */
export const loading = (part: Part): string => `zipcodekit_loading_${part}`;

/** The statements of each table. The version of a table is the number of those that ran. */
export function stepsOf({
  live,
  comment,
}: Names): Readonly<Record<Part, readonly string[]>> {
  const made = (part: Part, layout: number): string =>
    `COMMENT = '${comment(part)}${String(layout)}'`;
  return {
    points: [
      `CREATE TABLE ${live('points')} (zip char(5) PRIMARY KEY, lon double NOT NULL, lat double NOT NULL, ${AREAS}, point point NOT NULL SRID 4326, SPATIAL INDEX shape (point)) ${made('points', 1)}`,
      `ALTER TABLE ${live('points')} ADD COLUMN tags json NOT NULL DEFAULT (JSON_ARRAY()), ${made('points', 2)}`,
    ],
    states: [
      `CREATE TABLE ${live('states')} (zip char(5) NOT NULL, state char(2) NOT NULL, fips char(2) NOT NULL, name varchar(100) NOT NULL, ${AREAS}, PRIMARY KEY (zip, state), INDEX state (state, zip)) ${made('states', 1)}`,
    ],
    counties: [
      `CREATE TABLE ${live('counties')} (zip char(5) NOT NULL, county char(5) NOT NULL, name varchar(100) NOT NULL, state char(2) NOT NULL, ${AREAS}, PRIMARY KEY (zip, county), INDEX county (county, zip)) ${made('counties', 1)}`,
    ],
    boundaries: [
      `CREATE TABLE ${live('boundaries')} (zip char(5) PRIMARY KEY, boundary multipolygon NOT NULL SRID 4326, SPATIAL INDEX shape (boundary)) ${made('boundaries', 1)}`,
    ],
  };
}

/** Where the connector keeps the year of the data of each part. */
export const YEARS = 'zipcodekit_years';
export const YEARS_COMMENT = 'zipcodekit layout ';
export const YEARS_STEPS = [
  `CREATE TABLE ${YEARS} (part varchar(20) PRIMARY KEY, year int NOT NULL) COMMENT = '${YEARS_COMMENT}1'`,
  // A part with a name that a person chose: points=zip_points.
  `ALTER TABLE ${YEARS} MODIFY part varchar(100) NOT NULL, COMMENT = '${YEARS_COMMENT}2'`,
];

/** How the records of a part, as JSON, become rows, and which columns make a row unique. */
interface Shape {
  readonly key: readonly string[];
  readonly columns: readonly string[];
  /** The fields of a record. */
  readonly record: string;
  /** The value of each column, from a record r. */
  readonly values: string;
  /** Whether the table has a spatial index, which a loading table does without. */
  readonly spatial: boolean;
}

const AREA_FIELDS =
  "land_m2 bigint PATH '$.landM2', water_m2 bigint PATH '$.waterM2'";
const AREA_COLUMNS = ['land_m2', 'water_m2'];

export const SHAPES: Readonly<Record<Part, Shape>> = {
  points: {
    key: ['zip'],
    columns: ['zip', 'lon', 'lat', ...AREA_COLUMNS, 'tags', 'point'],
    record: `zip char(5) PATH '$.zip', lon double PATH '$.lon', lat double PATH '$.lat', ${AREA_FIELDS}, tags json PATH '$.tags'`,
    values:
      'r.zip, r.lon, r.lat, r.land_m2, r.water_m2, r.tags, ST_SRID(POINT(r.lon, r.lat), 4326)',
    spatial: true,
  },
  states: {
    key: ['zip', 'state'],
    columns: ['zip', 'state', 'fips', 'name', ...AREA_COLUMNS],
    record: `zip char(5) PATH '$.zip', state char(2) PATH '$.state', fips char(2) PATH '$.fips', name varchar(100) PATH '$.name', ${AREA_FIELDS}`,
    values: 'r.zip, r.state, r.fips, r.name, r.land_m2, r.water_m2',
    spatial: false,
  },
  counties: {
    key: ['zip', 'county'],
    columns: ['zip', 'county', 'name', 'state', ...AREA_COLUMNS],
    record: `zip char(5) PATH '$.zip', county char(5) PATH '$.county', name varchar(100) PATH '$.name', state char(2) PATH '$.state', ${AREA_FIELDS}`,
    values: 'r.zip, r.county, r.name, r.state, r.land_m2, r.water_m2',
    spatial: false,
  },
  boundaries: {
    key: ['zip'],
    columns: ['zip', 'boundary'],
    record: "zip char(5) PATH '$.zip', geometry json PATH '$.geometry'",
    // 1: the coordinates are in the order of GeoJSON, longitude first.
    values: 'r.zip, ST_GeomFromGeoJSON(r.geometry, 1, 4326)',
    spatial: true,
  },
};
