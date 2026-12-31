# @zipcodekit/mysql

<img src="https://bluerival.com/oss/zipcodekit/_assets/_mascot/icon_center_300.png" alt="The zipcodekit homing pigeon" width="180" align="right">

[![Release](https://github.com/BlueRival/zipcodekit-mysql-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/zipcodekit-mysql-connector/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/zipcodekit-mysql-connector/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/zipcodekit-mysql-connector)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_zipcodekit-mysql-connector&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_zipcodekit-mysql-connector)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/zipcodekit-mysql-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/zipcodekit-mysql-connector)
[![Socket Badge](https://badge.socket.dev/npm/package/@zipcodekit/mysql)](https://badge.socket.dev/npm/package/@zipcodekit/mysql)

**Zipcode Kit loads US ZIP codes into MySQL and keeps the old data live until the new data is ready.**

[Documentation](https://bluerival.com/oss/zipcodekit/databases#mysql) &middot; [Change log](https://github.com/BlueRival/zipcodekit-mysql-connector/blob/main/CHANGELOG.md)

With the MySQL connector for [Zipcode Kit](https://github.com/BlueRival/zipcodekit), your app can look up ZIP codes
in the database you already use. You need MySQL 8.0.26 or newer.
For MariaDB, use [@zipcodekit/mariadb](https://github.com/BlueRival/zipcodekit-mariadb-connector).

If you're new to ZIP codes, read [how US ZIP codes work](https://bluerival.com/oss/zipcodekit/zip-codes).

- **App client.** You can look up ZIP codes in your Node.js app without writing queries.
- **Locations.** You get the longitude and latitude of each ZIP code.
- **Counties.** A ZIP code can cover several counties. Of the 41,202 ZIP codes, 33 have no county record.
- **Boundaries.** You can load the shapes of the ZIP code areas to find which one contains a point.
- **Updates.** Your views and foreign keys keep working after each load.

<br clear="right">

## Install

```sh
npm install zipcodekit @zipcodekit/mysql
```

Zipcode Kit needs Node.js 22 or newer.

Install both `zipcodekit` and `@zipcodekit/mysql` on the machine that loads the data. A machine that
only runs your app needs `@zipcodekit/mysql`. The package comes with the MySQL driver, the
library it uses to talk to the database.

All Zipcode Kit packages in a release share the first two version numbers, such as `0.5`. Use packages
with matching first two numbers on the machine that loads the data. Your app can use an older database
package if its first version number matches the package that loaded the data.

If your data was loaded with a version older than `0.5`, such as `0.4`, a `0.5` app can't look up points.
Calls to `find()`, `near()` and `distance()` fail with a `ClientError` whose `code` is `older_layout`.
Load the data again with `0.5` before you update your app to `0.5`.

## Quick start

```sh
ZIPCODEKIT_URL='mysql://user:password@localhost:3306/mydatabase?ssl={}' npx zipcodekit load --to mysql
# Loads a point for each ZIP code, plus state and county records where available.
```

Use the address of your MySQL database for `ZIPCODEKIT_URL`.
With `?ssl={}` in the address, the driver encrypts the connection and Node.js checks the server's
certificate. MySQL needs an encrypted connection the first time a user logs in with MySQL's
default kind of password.

A server on your own computer often makes its own certificate, which Node.js refuses.
If Node.js refuses the certificate, set `NODE_EXTRA_CA_CERTS` to the file that contains the certificate
of the server's certificate authority. Set it for both the load and your app.
For MySQL, use `ca.pem` in the server's data folder.

Load the boundaries to find which ZIP code areas contain a place or to get the shape of a ZIP code.
The boundaries are a 326 MB download.
Add `--include points,states,counties,boundaries` to the load command.

To see the table changes before you load the data, set `ZIPCODEKIT_URL` and run `npx zipcodekit plan --to mysql`.
The `plan` command prints what `load` would run to make or update the tables. It changes nothing.

## Look up ZIP codes in your app

`connect()` gives your Node.js app a client that looks up ZIP codes for you.
The database user your app connects as only needs permission to read the ZIP code data.

```ts
import { connect } from '@zipcodekit/mysql';

const url = 'mysql://user:password@localhost:3306/mydatabase?ssl={}';
const zips = await connect({ url });

try {
  console.log(await zips.find('80203'));
  // {
  //   zip: '80203',
  //   lon: -104.982764,
  //   lat: 39.731419,
  //   landM2: 2830222,
  //   waterM2: 0,
  //   tags: ['standard'],
  // }

  const counties = await zips.counties('80203');
  console.log(counties.map(({ name, state }) => `${name}, ${state}`));
  // ['Denver County, CO']
} finally {
  await zips.close();
}
```

Open one client when your app starts. It keeps its database connections open and can answer many
calls at once. Call `close()` when your app stops.

Pass a ZIP code as a string. Pass a `place` as `{ lon, lat }`, with longitude and latitude in degrees.

| Method                    | What it returns                                                                   | Part it needs |
| ------------------------- | --------------------------------------------------------------------------------- | ------------- |
| `find(zip)`               | The ZIP code, its point, its land and water sizes in square meters, and its tags. | `points`      |
| `near(place, kilometers)` | ZIP codes with points within that distance, nearest first, with tags.             | `points`      |
| `distance(from, to)`      | The distance in kilometers between the points of two ZIP codes.                   | `points`      |
| `states(zip)`             | States the ZIP code is in, with the most ZIP code land first.                     | `states`      |
| `inState(state)`          | ZIP codes in a state, in ZIP code order. Pass the state's two letters.            | `states`      |
| `counties(zip)`           | Counties the ZIP code is in, with the most ZIP code land first.                   | `counties`    |
| `inCounty(county)`        | ZIP codes in a county, in ZIP code order. Pass the county's five digits.          | `counties`    |
| `containing(place)`       | ZIP codes whose areas contain the place, in ZIP code order.                       | `boundaries`  |
| `boundary(zip)`           | The ZIP code's GeoJSON shape, or `undefined` if it has no area.                   | `boundaries`  |
| `loaded()`                | The parts in the database and the year of each.                                   | None          |
| `close()`                 | No value. It closes the database connections.                                     | None          |

A ZIP code without an area still has a point. It often shares that point with other ZIP codes in the same
city. Its land and water sizes are both 0. The results from `near()` can include ZIP codes without an area.
Keep only results with `landM2 > 0` to get ZIP codes with land area.

GeoJSON is a format for geographic data. A place on the line between two ZIP code areas can be in both.
If a ZIP code you ask for is missing from the data, `find()`, `distance()` and `boundary()` return
`undefined`. Methods that return lists can return an empty list.

The default load includes `points`, `states` and `counties`. Load `boundaries` to use `containing()` or
`boundary()`. If a call needs a part you haven't loaded, the call fails with a `ClientError` whose
`code` is `not_loaded`. The error message gives you the command to load that part. After the load,
call the method again on the same client. Your app can keep running.

If you chose a database name with `--database`, pass it as `database` to `connect()`. Pass the names from
`--tables` in a `tables` object, such as `tables: { points: 'zip_points' }`.

The `postgres`, `mysql`, `mariadb`, `mongodb`, `elasticsearch` and `opensearch` packages have the same
client and give the same answers. To change databases, change the package name in your import and
the address you pass to `connect()`. For a place very close to a boundary, `containing()` can
give a different answer because databases draw the GPS line between two corners differently. The
difference comes from how each database calculates GPS boundaries, not from a difference in
Zipcode Kit's code.

## Tables

By default, Zipcode Kit uses the database named in `ZIPCODEKIT_URL`. The default table names start with `zipcodekit_`.
Land and water areas are in square meters.

Each point has a `tags` list that says what kind of ZIP code it is. The data uses `standard` and `po-box`.
No ZIP code in the data has a `single-organization` or `military` tag. A ZIP code with the `military` tag
also has an `apo`, `fpo` or `dpo` tag. A ZIP code whose kind is unknown is `standard` by default. Data that
`zipcodekit` 0.5.3 or older loaded has an empty list there.

| Table                   | One row for                                   | Columns                                                                  |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `zipcodekit_points`     | each ZIP code, with or without an area        | `zip`, `lon`, `lat`, `land_m2`, `water_m2`, `tags`, `point` (SRID 4326)  |
| `zipcodekit_states`     | each ZIP in each of its states                | `zip`, `state` (`CO`), `fips` (`08`), `name`, `land_m2`, `water_m2`      |
| `zipcodekit_counties`   | each ZIP code in each of its counties         | `zip`, `county` (`08059`), `name`, `state` (`CO`), `land_m2`, `water_m2` |
| `zipcodekit_boundaries` | each ZIP code with an area (33,791 of 41,202) | `zip`, `boundary` (SRID 4326)                                            |
| `zipcodekit_years`      | each table above                              | `part`, `year`: the year of its data                                     |

Your app keeps reading the old data until the new data is complete. Then Zipcode Kit updates the rows of all
the parts you loaded in one transaction. The tables stay in place, so your views and foreign keys keep working.

Zipcode Kit refuses a second load while one is running.

## Choose where the data goes

Both `load` and `plan` let you choose the database and table names. Use `--database` to override the
database name in `ZIPCODEKIT_URL`. The database must already exist.

Use `--tables` to name the tables. For example, in your `maps` database, you can put the coordinates
in `zip_points` and the states in `zip_states`.

```sh
export ZIPCODEKIT_URL='mysql://user:password@localhost:3306/mydatabase?ssl={}'
npx zipcodekit load --to mysql --database maps \
  --tables points=zip_points,states=zip_states
```

Each part you leave out of `--tables` keeps its default name. Here, the counties go into `zipcodekit_counties`.

Separate the `part=name` pairs with commas. If you use `--include`, every part you name in `--tables`
must also appear in `--include`.

Database and table names can contain letters, digits, underscores and hyphens. Start each name with a
letter or an underscore. Table names you choose can have up to 48 characters and can't start with `zipcodekit`.

Zipcode Kit records the year of each part in `zipcodekit_years`. It removes the temporary tables it fills
during a load.

If a table already exists and Zipcode Kit didn't create it for that part, the command stops and leaves
the table alone.

Use the same options for each update. If you choose new names, Zipcode Kit creates new tables in the
same database. It leaves the old tables alone.

## Queries

For ZIP code lookups in a Node.js app, use `connect()`. Use queries to combine ZIP code data with
your own tables or to use it in an app written in a language other than JavaScript or TypeScript.

The queries below use the default names. Run them in the database you chose, using your table names.
For example, replace `zipcodekit_points` with `zip_points`.

Put backticks around any name that contains a hyphen, as in `` `zip-points` ``.

We run all four queries against a real MySQL server in the connector's tests.

The names that start with a colon stand for values you supply. With the `mysql2` driver, set
`namedPlaceholders: true` when you open the connection.

### Look up a ZIP code

```sql
SELECT lon, lat, tags FROM zipcodekit_points WHERE zip = :zip
```

### List every ZIP code in a state

Use the two letters of the state, such as `CO`, for `:state`.

```sql
SELECT zip FROM zipcodekit_states WHERE state = :state ORDER BY zip
```

### Find ZIP codes near a point, nearest first

Give MySQL the longitude, latitude and distance in meters. The first condition lets MySQL use the index.
The second keeps only the ZIP codes whose points fall within the distance you gave.

```sql
SELECT zip
FROM zipcodekit_points
WHERE MBRContains(ST_Buffer(ST_SRID(POINT(:lon, :lat), 4326), :meters * 1.01), point)
  AND ST_Distance_Sphere(point, ST_SRID(POINT(:lon, :lat), 4326)) <= :meters
ORDER BY ST_Distance_Sphere(point, ST_SRID(POINT(:lon, :lat), 4326))
```

### Find the ZIP code that contains a point

You need the boundaries for this query.

```sql
SELECT zip
FROM zipcodekit_boundaries
WHERE ST_Intersects(boundary, ST_SRID(POINT(:lon, :lat), 4326))
```

## Versions and Support

| Version | Branch | What to expect                                      |
| ------- | ------ | --------------------------------------------------- |
| `0.x`   | `main` | A minor release may change how you use Zipcode Kit. |

## Contribute

[CONTRIBUTING.md](https://github.com/BlueRival/zipcodekit-mysql-connector/blob/main/CONTRIBUTING.md)
covers how to build and test the MySQL connector, how to open a pull request, who may merge it and how we
release a change.

## Security

Report a vulnerability privately as described in
[SECURITY.md](https://github.com/BlueRival/zipcodekit-mysql-connector/blob/main/SECURITY.md).

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/zipcodekit-mysql-connector/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/zipcodekit-mysql-connector/blob/main/NOTICE). Versions up to 0.4.4 keep the MIT license they were released under.
