# The live check and its baseline

[commodity-price-live-check.sql](commodity-price-live-check.sql) says whether the live database is as expected
before the price change, after it, or after a rollback. It compares 55 groups of records and settings, then
lists every setting one per row.

It is read-only. It runs in a `read only` transaction, so PostgreSQL refuses any write, and it ends in
`rollback`. It doesn't print records, logins or passwords.

## Where the expected values come from

| Source | Lines | How they were made |
|---|---|---|
| `backup` | 24 | The backup of 25 December 2026, 04:34, restored offline on PostgreSQL 17.12. The "after" values come from running the migration and the rollback on that copy. |
| `live` | 31 | Not in that backup. Recorded on live on 25 December 2026, 05:52, as the `postgres` user, by this same check with those values still blank. Saved as `baseline-1.txt`. |

In that same run, all 24 `backup` lines already matched live.

The `live` lines show what live **was** when they were recorded, not that those settings are right. See the
review below. After that they only prove that nothing has changed.

`baseline-1.txt` shows longer settings as fingerprints. The check now writes them out, except functions and other
schemas' triggers, so compare new runs with each other, not with that file. The 55 values are worked out the same way.

## What the live settings showed when read

- Signed-out and signed-in users belong to no other role, and can't skip access rules. Only Supabase's own admin
  is a superuser. `postgres`, `service_role` and two Supabase service roles skip access rules, as Supabase sets up.
- They have no rights on any sign-in table.
- The `evidence` bucket is private, with a 4 MB limit (4,194,304 bytes), and takes only PDF, JPEG, PNG and WebP.
  Its three access rules are the project's own.
- No table is broadcast by realtime, and nothing has been added to PostgreSQL's built-in schemas.
- **Worth knowing:** by default, a **new** table made in `public` lets signed-out and signed-in users empty it
  (`TRUNCATE`), which access rules don't stop. No current table allows this, the price migration adds no table,
  and Supabase's data API has no command for it. Any future table should remove that right.
- **Not read:** who has rights on `realtime.messages`, and the default for new realtime tables. They were saved
  only as fingerprints. Access rules are on for `realtime.messages`, and there are none that let anyone in. The
  next run writes both out.

The saved runs are in `prudent-backups\live-check`, outside the project. Keep them private: they list the
database's roles and security settings.

## What it covers

- **Records:** every row of the ten app tables, the saved prices, uploaded files, and logins.
- **The app's schemas (`public`, `private`):** tables, columns, constraints, indexes, triggers, functions,
  procedures, views, rewrite rules, types, sequences, access rules, comments, all rights, and default rights.
- **Sign-in and storage (`auth`, `storage`):** the same, plus whether each bucket is private, its size limit and
  its file types.
- **Every other schema,** including any new one.
- **The whole database:** roles and what they may do, who may skip access rules, memberships, role settings,
  server settings, schema rights, rights on built-in objects, extensions, event triggers, publications,
  subscriptions, foreign servers, casts and operators.

Every line was tested by changing something it covers. See [live-check-tests.md](live-check-tests.md).

## What it can't see

- **Settings kept outside the database.** These are in the Supabase dashboard: sign-up and email confirmation,
  redirect addresses, session length, API keys, which schemas the API exposes, network limits, SSL enforcement,
  the project-wide upload limit, Edge Functions, and who belongs to the Supabase project.
- **Passwords, sessions and two-step sign-in.** A changed password isn't noticed. A changed email, role or ban is.
- **Secrets.** A setting whose name looks like a secret, key, password or token shows as "hidden", so a new value
  isn't noticed.
- **What is inside a file.** It sees a file's name, version and owner, not its contents.
- **Rows in other tables**, such as Supabase's own tables in `auth`, `storage` and `vault`.
- **Realtime's daily partitions.** Supabase adds and removes these itself, so they are left out on purpose.
- **Settings only a superuser can read.** On Supabase, `postgres` isn't one.
- **Rare kinds of object:** collations, text search, operator classes, conversions, statistics, tablespaces,
  security labels and other databases on the server.
- **Anything between two runs.** It shows the state at one moment.

Supabase can also update its own schemas at any time. The check would then say STOP, and the two saved runs show
what moved.

## Running it

`HOST` is under **Connect**, **Session pooler** in the Supabase dashboard. Use a new file name each time.

```powershell
docker run --rm -it -e PGSSLMODE=require -v "${PWD}\docs:/sql:ro" -v "$HOME\prudent-backups\live-check:/out" postgres:17-alpine sh -c 'psql -h HOST -p 5432 -U postgres.qtqegdyhoqmjbcruocav -d postgres -W -X -A -v ON_ERROR_STOP=1 -f /sql/commodity-price-live-check.sql -o /out/before.txt; echo check exit $?; grep -m1 ANSWER /out/before.txt'
```

To list every setting that differs between two runs:

```powershell
Compare-Object (Get-Content "$HOME\prudent-backups\live-check\before.txt") (Get-Content "$HOME\prudent-backups\live-check\after.txt")
```

After the migration, the only settings that may differ belong to `commodity_prices` and its functions: 3 rows
out and 30 in. After a rollback from there, compared with the first run, it is 3 out and 2 in. The summary lines
at the top change with them.
