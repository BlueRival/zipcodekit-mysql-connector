# MySQL connector for Zipcode Kit

**Coming soon.** This package connects [Zipcode Kit](https://github.com/BlueRival/zipcodekit) to MySQL 8.0.26
or newer.

## Address

`ZIPCODEKIT_URL` is the address of the database: `mysql://user:password@host:3306/database?ssl={}`. The `?ssl={}` at its
end encrypts the connection and checks the certificate of the server. MySQL needs it for the first login of a user
with its default kind of password.

## Tables

The tables are in the database that the address names. Areas are in square meters.

| Table                   | One row for                      | Columns                                                                  |
| ----------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| `zipcodekit_points`     | each ZIP                         | `zip`, `lon`, `lat`, `land_m2`, `water_m2`, `point` (SRID 4326)          |
| `zipcodekit_states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `land_m2`, `water_m2`      |
| `zipcodekit_counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `land_m2`, `water_m2` |
| `zipcodekit_boundaries` | each ZIP                         | `zip`, `boundary` (SRID 4326)                                            |
| `zipcodekit_years`      | each table above                 | `part`, `year`: the year of its data                                     |

A load updates the rows of these tables in one transaction and never replaces a table. Your own views and foreign
keys that point at them keep working.

## Queries

The names that start with a colon are the values you fill in. The `mysql2` driver takes them with
`namedPlaceholders: true`.

Look up a ZIP:

```sql
SELECT lon, lat FROM zipcodekit_points WHERE zip = :zip
```

All ZIPs in a state, such as `CO`:

```sql
SELECT zip FROM zipcodekit_states WHERE state = :state ORDER BY zip
```

ZIPs near a point, the nearest first. The first condition lets MySQL use the index, and the second one keeps what is
within the distance:

```sql
SELECT zip
FROM zipcodekit_points
WHERE MBRContains(ST_Buffer(ST_SRID(POINT(:lon, :lat), 4326), :meters * 1.01), point)
  AND ST_Distance_Sphere(point, ST_SRID(POINT(:lon, :lat), 4326)) <= :meters
ORDER BY ST_Distance_Sphere(point, ST_SRID(POINT(:lon, :lat), 4326))
```

The ZIP that holds a point:

```sql
SELECT zip
FROM zipcodekit_boundaries
WHERE ST_Intersects(boundary, ST_SRID(POINT(:lon, :lat), 4326))
```

## License

MIT
