# Change log

## 0.5.4 - 2027-01-01

- SECURITY.md says that version 0 is strictly for non-production use, and that all our software is used at your own risk and has no warranty.
- SECURITY.md no longer promises a time for an answer or a fix for version 0.

## 0.5.3 - 2026-12-31

- Internal: the release workflow is on version 0.0.13 of the shared workflow.

## 0.5.2 - 2026-12-31

- Documentation: `standard` is also the default tag of a ZIP code whose kind is unknown.

## 0.5.1 - 2026-12-29

- The README's client example states its results, and a test checks them. Corrected what the README says about counties, ZIP codes without an area, tags and older data.

## 0.5.0 - 2026-12-29

- Added: The points store the `tags` of each ZIP code, and `find()` and `near()` return them.
- Changed: Version 0.5 in all Zipcode Kit packages, because the points have a new field for the tags. Run `zipcodekit load` once before an app uses version 0.5.

## 0.4.5 - 2026-12-28

- Changed: the license is now the Apache License 2.0, which includes a patent grant. It was MIT. Versions up to 0.4.4 stay under MIT.

## 0.4.4 - 2026-12-28

- Changed: The documentation says why answers very close to a boundary can differ: each database calculates GPS boundaries its own way.

## 0.4.3 - 2026-12-28

- Changed: The links to the documentation go to the page about all databases.
- Internal: The tests that every database shares come from the core.

## 0.4.2 - 2026-12-27

- Internal: Coverage has a floor of 90 percent, and the number of tests is not recorded.

## 0.4.1 - 2026-12-27

- Internal: The client tests that hold for every database come from the shared client repository.

## 0.4.0 - 2026-12-27

- Changed: `openClient()` is now `connect()`. Change the name in your import and your call; everything else stays the same. This breaks code that calls `openClient()`, so every Zipcode Kit package moves to 0.4 together.
- Changed: Loading data needs version 0.4 of `zipcodekit`.

## 0.3.0 - 2026-12-27

- Added: `openClient` looks up ZIP codes in MySQL without a query.
- Changed: The package needs zipcodekit 0.3 to load data. Update both together.

## 0.2.4 - 2026-12-26

- Changed: The description on npm writes the project's name as Zipcode Kit.

## 0.2.3 - 2026-12-26

- Internal: A test no longer fails now and then.

## 0.2.2 - 2026-12-26

- Changed: The README links an explanation of US ZIP codes.
- Changed: The README and the message about an unsupported server name the MariaDB connector.

## 0.2.1 - 2026-12-25

- Internal: Tests prove that a reload makes no duplicates, and that a reader never sees a mix of old and new data.

## 0.2.0 - 2026-12-25

- Added: `--database` and `--tables` choose the database and the names of the tables.
- Changed: The connector needs zipcodekit 0.2.
- Internal: CI tests the oldest and the latest release of each supported Node.js line.

## 0.1.4 - 2026-12-25

- Fixed: the package installs and runs on Node.js 22 and 24, not only on 26.

## 0.1.3 - 2026-12-24

- Internal: the documents say who may approve a pull request, and that nobody bypasses a test.

## 0.1.2 - 2026-12-24

- Internal: the code owner is the `maintainers` team.

## 0.1.1 - 2026-12-24

- Internal: property tests load made-up records and compare what comes back.

## 0.1.0 - 2026-12-24

- Added: `npx zipcodekit load --to mysql` loads US ZIP codes, with their points, states, counties and boundaries, into MySQL.
