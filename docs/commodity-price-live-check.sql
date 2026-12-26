-- Has anything changed in the live database that shouldn't have?
--
-- READ ONLY. It runs in a read-only transaction, so PostgreSQL itself refuses any write. It never prints
-- people's records, logins or secrets: those appear only as a count and a fingerprint, or as "hidden".
--
-- The ANSWER line must be exactly one of these three. Anything else means stop:
--   Before the migration   After the migration   After the rollback
-- Below it, each line says "as expected" or DIFFERENT. After those comes the full list of settings, one per row,
-- so two saved runs can be compared to see exactly what changed.
--
-- Where the expected values come from (the "source" column; see live-baseline.md):
--   backup  the backup of 25 December 2026, restored offline. The "after" values come from running the migration
--           and the rollback on that copy.
--   live    not in that backup. Recorded on live by running this same file. The change never touches these, so
--           they must stay the same throughout.
begin transaction read only;
set local search_path = '';     -- so every name is written out in full
set local timezone = 'UTC';

with spaces as (  -- every schema, by group. A new schema falls under "other schemas" by itself.
  select oid, nspname, case when nspname in ('public', 'private') then 'app' when nspname in ('auth', 'storage') then nspname
         when nspname in ('pg_catalog', 'information_schema') then 'system' else 'other schemas' end as area
  from pg_namespace where nspname !~ '^pg_(toast|temp)'
), rels as (  -- every table, view, index and sequence. Supabase adds and removes realtime's daily partitions itself.
  select c.*, s.area from pg_class c join spaces s on s.oid = c.relnamespace
  where not (c.relispartition and s.nspname = 'realtime')
), rights as (  -- who may do what. A star means they may pass the right on.
  select area, cls, obj, sub, string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'everyone') || '=' || a.privilege_type
         || case when a.is_grantable then '*' else '' end, ', ' order by a.grantee::regrole::text collate "C", a.privilege_type collate "C") as who
  from (
    select area, 'pg_class'::regclass as cls, oid as obj, 0 as sub, coalesce(relacl, acldefault(case relkind when 'S' then 's' else 'r' end::"char", relowner)) as acl
      from rels where relkind in ('r', 'v', 'm', 'p', 'f', 'S') and (area <> 'system' or relacl is not null)
    union all select area, 'pg_class'::regclass, attrelid, attnum, attacl from pg_attribute join rels on rels.oid = attrelid where attacl is not null
    union all select area, 'pg_proc'::regclass, p.oid, 0, coalesce(proacl, acldefault('f', proowner)) from pg_proc p join spaces s on s.oid = pronamespace
      where area <> 'system' or proacl is not null
    union all select area, 'pg_type'::regclass, t.oid, 0, coalesce(typacl, acldefault('T', typowner)) from pg_type t join spaces s on s.oid = typnamespace
      where (area <> 'system' and typtype in ('e', 'd', 'r')) or typacl is not null
    union all select 'schemas', 'pg_namespace'::regclass, n.oid, 0, coalesce(nspacl, acldefault('n', nspowner)) from pg_namespace n join spaces s on s.oid = n.oid
    union all select 'defaults', 'pg_default_acl'::regclass, oid, 0, defaclacl from pg_default_acl
    union all select 'database', 'pg_database'::regclass, oid, 0, coalesce(datacl, acldefault('d', datdba)) from pg_database where datname = current_database()
    union all select 'other', 'pg_language'::regclass, oid, 0, coalesce(lanacl, acldefault('l', lanowner)) from pg_language
    union all select 'other', 'pg_foreign_data_wrapper'::regclass, oid, 0, coalesce(fdwacl, acldefault('F', fdwowner)) from pg_foreign_data_wrapper
    union all select 'other', 'pg_foreign_server'::regclass, oid, 0, coalesce(srvacl, acldefault('S', srvowner)) from pg_foreign_server
    union all select 'other', 'pg_parameter_acl'::regclass, oid, 0, paracl from pg_parameter_acl
    union all select 'other', 'pg_largeobject'::regclass, oid, 0, coalesce(lomacl, acldefault('L', lomowner)) from pg_largeobject_metadata
  ) x cross join lateral aclexplode(acl) a group by area, cls, obj, sub
), items (area, kind, name, def) as (
  -- In every schema: what exists, who owns it, and its full definition.
  select area, 'tables and views', oid::regclass::text, concat_ws(' ', relkind, relowner::regrole, 'access rules on:', relrowsecurity, relforcerowsecurity, relpersistence, reloptions::text)
    from rels where relkind in ('r', 'v', 'm', 'p', 'f') and (area <> 'system' or oid >= 16384)
  union all select area, 'columns', attrelid::regclass || '.' || attname, concat_ws(' ', format_type(atttypid, atttypmod), attnotnull, attgenerated, attidentity, attcollation::regcollation, pg_get_expr(adbin, adrelid))
    from pg_attribute join rels on rels.oid = attrelid left join pg_attrdef on adrelid = attrelid and adnum = attnum
    where relkind in ('r', 'v', 'm', 'p', 'f', 'c') and attnum > 0 and not attisdropped and area <> 'system'
  union all select area, 'constraints and indexes', conrelid::regclass || ' ' || conname, concat_ws(' ', convalidated, pg_get_constraintdef(k.oid))
    from pg_constraint k join rels on rels.oid = conrelid where area <> 'system'
  union all select area, 'constraints and indexes', indexrelid::regclass::text, concat_ws(' ', indisvalid, relowner::regrole, pg_get_indexdef(indexrelid))
    from pg_index join rels on rels.oid = indexrelid where area <> 'system'
  -- A built-in trigger, such as one that enforces a foreign key, is listed only if it has been switched off.
  union all select area, 'triggers', tgrelid::regclass || ' ' || tgname, concat_ws(' ', tgenabled, pg_get_triggerdef(t.oid))
    from pg_trigger t join rels on rels.oid = tgrelid where not tgisinternal or tgenabled <> 'O'
  union all select area, 'functions', p.oid::regprocedure::text, concat_ws(' ', proowner::regrole, case when prokind = 'a'
      then (select concat_ws(' ', 'aggregate', aggtransfn, aggfinalfn, aggtranstype::regtype, agginitval) from pg_aggregate where aggfnoid = p.oid)
      else replace(pg_get_functiondef(p.oid), chr(13), '') end)  -- Windows and Unix line endings count as the same
    from pg_proc p join spaces s on s.oid = pronamespace where area <> 'system' or p.oid >= 16384
  union all select area, 'view definitions and rewrite rules', ev_class::regclass || ' ' || rulename, concat_ws(' ', ev_enabled, pg_get_ruledef(r.oid))
    from pg_rewrite r join rels on rels.oid = ev_class where area <> 'system'
  union all select area, 'types and sequences', t.oid::regtype::text, concat_ws(' ', typtype, typowner::regrole, nullif(typbasetype, 0)::regtype, typnotnull, typdefault,
      (select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = t.oid),
      (select string_agg(pg_get_constraintdef(k.oid), ',' order by conname) from pg_constraint k where contypid = t.oid))
    from pg_type t join spaces s on s.oid = typnamespace
    where area <> 'system' and typcategory <> 'A' and (typtype <> 'c' or exists (select from pg_class where oid = typrelid and relkind = 'c'))
  union all select area, 'types and sequences', seqrelid::regclass::text, concat_ws(' ', relowner::regrole, seqtypid::regtype, seqstart, seqincrement, seqmin, seqmax, seqcache, seqcycle)
    from pg_sequence join rels on rels.oid = seqrelid
  union all select area, 'access rules', schemaname || '.' || tablename || ' ' || policyname, concat_ws(' ', permissive, roles, cmd, qual, '/', with_check)
    from pg_policies join spaces on nspname = schemaname
  union all select area, 'rights', (pg_identify_object(cls, obj, sub)).type || ' ' || (pg_identify_object(cls, obj, sub)).identity, who
    from rights where cls in ('pg_class'::regclass, 'pg_proc'::regclass, 'pg_type'::regclass)
  union all select 'app', 'comments', (pg_identify_object(classoid, objoid, objsubid)).type || ' ' || (pg_identify_object(classoid, objoid, objsubid)).identity, description
    from pg_description where objoid >= 16384 and (pg_identify_object(classoid, objoid, objsubid)).identity ~ '\m(public|private)\.'
  union all select case when s.area = 'app' then 'app' else 'database' end, case when s.area = 'app' then 'default rights for new objects' else 'default rights for new objects elsewhere' end,
      concat_ws(' ', defaclrole::regrole, 'in', coalesce(nspname, 'every schema'), defaclobjtype), coalesce(who, 'nobody')
    from pg_default_acl d left join (select obj, who from rights where area = 'defaults') r on obj = d.oid left join spaces s on s.oid = defaclnamespace
  -- Settings for the whole database.
  union all select 'database', 'roles and what they may do', rolname, concat_ws(' ', case when rolsuper then 'SUPERUSER' end, case when rolbypassrls then 'SKIPS-ACCESS-RULES' end,
      case when rolcanlogin then 'login' end, case when rolcreaterole then 'createrole' end, case when rolcreatedb then 'createdb' end, case when rolreplication then 'replication' end,
      case when rolinherit then 'inherit' end, 'connections', rolconnlimit, 'until ' || rolvaliduntil)
    from pg_roles where rolname !~ '^pg_'
  union all select 'database', 'role memberships', member::regrole || ' in ' || roleid::regrole, concat_ws(' ', 'admin', admin_option, 'inherit', inherit_option, 'set', set_option, 'by', grantor::regrole) from pg_auth_members
  union all select 'database', 'settings of roles and the database', concat_ws(' ', coalesce(nullif(setrole, 0)::regrole::text, 'every role'), case setdatabase when 0 then '' else 'here' end, split_part(c, '=', 1)),
      case when split_part(c, '=', 1) ~* 'secret|key|password|token|jwt' then 'hidden' else substr(c, strpos(c, '=') + 1) end
    from pg_db_role_setting cross join lateral unnest(setconfig) c where setdatabase in (0, (select oid from pg_database where datname = current_database()))
  union all select 'database', 'server settings', name, setting from pg_settings
    where name in ('row_security', 'session_replication_role', 'default_transaction_read_only', 'event_triggers', 'password_encryption', 'ssl', 'ssl_min_protocol_version', 'log_statement',
      'log_connections', 'shared_preload_libraries', 'session_preload_libraries', 'local_preload_libraries', 'allow_system_table_mods', 'server_version') or name ~ '^(supautils|pgaudit)\.'
  union all select 'database', 'the database itself', 'owner and rights', concat_ws(' ', datdba::regrole, pg_encoding_to_char(encoding), datcollate, who) from pg_database d left join (select who from rights where area = 'database') r on true where datname = current_database()
  union all select 'database', 'schemas: owner and rights', nspname, concat_ws(' ', nspowner::regrole, coalesce(who, 'nobody')) from pg_namespace n join spaces using (oid, nspname) left join (select obj, who from rights where area = 'schemas') r on obj = n.oid
  union all select 'database', 'rights on built-in objects', (pg_identify_object(cls, obj, sub)).type || ' ' || (pg_identify_object(cls, obj, sub)).identity, who from rights where area = 'system'
  union all select 'database', 'extensions', extname, concat_ws(' ', extversion, extnamespace::regnamespace, extowner::regrole) from pg_extension
  union all select 'database', 'event triggers', evtname, concat_ws(' ', evtenabled, evtevent, evtowner::regrole, evtfoid::regprocedure, evttags::text) from pg_event_trigger
  union all select 'database', 'publications and subscriptions', pubname, concat_ws(' ', pubowner::regrole, puballtables, pubinsert, pubupdate, pubdelete, pubtruncate, pubviaroot) from pg_publication
  union all select 'database', 'publications and subscriptions', pubname || ' ' || prrelid::regclass, concat_ws(' ', 'table', prattrs, pg_get_expr(prqual, prrelid)) from pg_publication_rel join pg_publication p on p.oid = prpubid
  union all select 'database', 'publications and subscriptions', pubname || ' ' || pnnspid::regnamespace, 'whole schema' from pg_publication_namespace join pg_publication p on p.oid = pnpubid
  union all select 'database', 'publications and subscriptions', subname, concat_ws(' ', 'subscription', subenabled, subowner::regrole) from pg_subscription
  union all select 'database', 'languages, foreign servers, casts, operators and rights on settings', (pg_identify_object(cls, obj, 0)).type || ' ' || (pg_identify_object(cls, obj, 0)).identity, who from rights where area = 'other'
  union all select 'database', 'languages, foreign servers, casts, operators and rights on settings', 'user mapping ' || srvname, usename::text from pg_user_mappings
  union all select 'database', 'languages, foreign servers, casts, operators and rights on settings', 'cast ' || castsource::regtype || ' to ' || casttarget::regtype, concat_ws(' ', castfunc::regprocedure, castcontext) from pg_cast where oid >= 16384
  union all select 'database', 'languages, foreign servers, casts, operators and rights on settings', 'operator ' || oid::regoperator, concat_ws(' ', oprowner::regrole, oprcode) from pg_operator where oid >= 16384
  union all select 'storage', 'buckets: private, size limit, file types', id, (to_jsonb(b) - 'created_at' - 'updated_at')::text from storage.buckets b
), named as (  -- which line each setting belongs to
  select case when area in ('app', 'database') then kind when area = 'system' then 'built-in schemas: anything added'
              when kind in ('tables and views', 'columns', 'constraints and indexes', 'view definitions and rewrite rules', 'types and sequences') then area || ': tables, columns, constraints, views and types'
              else area || ': ' || kind end as item, name, def
  from items where not (area = 'system' and kind = 'rights')
), now_is (item, value) as (
  select 'audit_log', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.audit_log x having count(*) > 0
  union all select 'evidence_files', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.evidence_files x having count(*) > 0
  union all select 'milestones', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.milestones x having count(*) > 0
  union all select 'monitoring_reports', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.monitoring_reports x having count(*) > 0
  union all select 'organizations', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.organizations x having count(*) > 0
  union all select 'profiles', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.profiles x having count(*) > 0
  union all select 'recommendations', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.recommendations x having count(*) > 0
  union all select 'repayments', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.repayments x having count(*) > 0
  union all select 'risk_alerts', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.risk_alerts x having count(*) > 0
  union all select 'transactions', count(*) || ' ' || md5(string_agg(to_jsonb(x)::text, '|' order by id::text)) from public.transactions x having count(*) > 0
  union all select 'saved prices', count(*) || ' ' || string_agg(concat_ws(' ', commodity, price, currency, unit, source, case when is_simulated then 'simulated' else 'REAL' end,
    observed_at, fetched_at, id), '|' order by id::text) from public.commodity_prices having count(*) > 0
  union all select 'uploaded files', count(*) || ' ' || md5(string_agg(concat_ws(' ', id, bucket_id, name, to_jsonb(o) ->> 'version', to_jsonb(o) ->> 'owner_id'), '|' order by id::text)) from storage.objects o having count(*) > 0
  union all select 'logins', count(*) || ' ' || md5(string_agg(concat_ws(' ', id, u ->> 'email', u ->> 'phone', u ->> 'role', u ->> 'aud', u ->> 'is_super_admin', u ->> 'banned_until', u ->> 'deleted_at',
    u ->> 'is_anonymous', u ->> 'is_sso_user', u -> 'raw_app_meta_data'), '|' order by id::text)) from (select id, to_jsonb(l) as u from auth.users l) x having count(*) > 0
  union all select 'who may write prices directly', string_agg(distinct coalesce(nullif(a.grantee, 0)::regrole::text, 'everyone') || ' ' || lower(a.privilege_type), ', ') from pg_class c, aclexplode(c.relacl) a
    where c.oid = 'public.commodity_prices'::regclass and a.grantee <> c.relowner and a.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE') having count(*) > 0
  union all select 'who may read which prices', string_agg(roles::text || ': ' || qual, ' + ' order by policyname) from pg_policies
    where schemaname = 'public' and tablename = 'commodity_prices' and cmd in ('SELECT', 'ALL') having count(*) > 0
  union all select item, count(*) || ' ' || md5(string_agg(name || ': ' || def, chr(10) order by (name || ': ' || def) collate "C")) from named group by item
), expected (line, item, source, before, after, rolled_back) as (values  -- a null means the same as before
  (1, 'audit_log', 'backup', '26 6e4f2a13bcf9f5a1b7dabf67bd130a07', null, null),
  (2, 'evidence_files', 'backup', 'none', null, null),
  (3, 'milestones', 'backup', 'none', null, null),
  (4, 'monitoring_reports', 'backup', '1 8647702f6033e1cc00bfcfaf5cedad4a', null, null),
  (5, 'organizations', 'backup', '5 99126f8917d8d567214b1e1fd16dffa5', null, null),
  (6, 'profiles', 'backup', '4 1de247ff4072a90ccf111b5414a4cd4b', null, null),
  (7, 'recommendations', 'backup', 'none', null, null),
  (8, 'repayments', 'backup', '2 adee15718242d1b066d8a3c72eddfb16', null, null),
  (9, 'risk_alerts', 'backup', '1 688afc5ee4af8dc87bd466cf67f52ee5', null, null),
  (10, 'transactions', 'backup', '3 a2693686af0f8ee7405f44b7dfbe42dc', null, null),
  (11, 'saved prices', 'backup', '1 Soybeans 560.0000 USD MT Simulated reference simulated 2026-12-24 08:09:45.450523+00 2026-12-24 08:09:45.450523+00 d0000000-0000-0000-0000-000000000001', null, null),
  (12, 'uploaded files', 'live', 'none', null, null),
  (13, 'logins', 'live', '4 d3cba89630db7cce8ff5133738bd23e4', null, null),
  (14, 'tables and views', 'backup', '12 512f4eabbff285452d830f870d18998b', null, null),
  (15, 'columns', 'backup', '117 a080f9d6b54cbb8efe1a04c164bbd789', '130 67862e93c1c3ea26d1c558079eab4cd7', null),
  (16, 'constraints and indexes', 'backup', '86 f6c53b58c9a990187a9c67f84fcda07a', '91 21cb3e0b842fa41c17c77cb35edbf418', null),
  (17, 'triggers', 'backup', '22 1e3c608e1cd8da9910e635042e2cdddf', '24 ea563f8e73ca3f6b3553cff27caeb7ff', null),
  (18, 'functions', 'backup', '25 7a6d8910588e72317375f491d0ae78a1', '29 593a214459038e6b6158939752694d7a', null),
  (19, 'view definitions and rewrite rules', 'backup', '1 fac86e439d504198d095220c06478ce3', null, null),
  (20, 'types and sequences', 'backup', '6 659de33b7b0a58899e1f81385eb09d17', null, null),
  (21, 'access rules', 'backup', '18 498a680e84620f7b921c27b4630c1140', '17 d64d78aed41ecf8fb09cd7dfff1a9452', '17 0667f521b7a4572e979a8f44bf7a1b86'),
  (22, 'rights', 'backup', '75 a9f46cddc92a2a4367ce84cd5e26660a', '79 4fcbc6f950bc180346786aca45a72483', '75 cdf5a862cbb783a4dae2a95ff2e03e9b'),
  (23, 'default rights for new objects', 'backup', '6 e702cd823de379a28ec0210a7bda1e34', null, null),
  (24, 'comments', 'backup', 'none', null, null),
  (25, 'who may write prices directly', 'backup', 'authenticated insert, service_role insert, service_role update', 'none', 'none'),
  (26, 'who may read which prices', 'backup', '{authenticated}: true', '{authenticated}: ((public.auth_role() = ''prudent''::public.user_role) OR (is_published AND (public.auth_role() IS NOT NULL)))', '{authenticated}: ((public.auth_role() = ''prudent''::public.user_role) OR ((NOT is_simulated) AND (public.auth_role() IS NOT NULL)))'),
  (27, 'auth: tables, columns, constraints, views and types', 'live', '534 727985cb66de4deb238802e8efd5ed1b', null, null),
  (28, 'auth: functions', 'live', '4 b3fd9d81d1b759a2f1c73c709bc806df', null, null),
  (29, 'auth: triggers', 'live', 'none', null, null),
  (30, 'auth: access rules', 'live', 'none', null, null),
  (31, 'auth: rights', 'live', '41 2b8124542c5eb2403fd925c25ba2bcca', null, null),
  (32, 'storage: buckets: private, size limit, file types', 'live', '1 ecfd3c6573baecc27dfa5b3bc27cfc0d', null, null),
  (33, 'storage: tables, columns, constraints, views and types', 'live', '155 9baa5085ca10f3fe85fa12103eed817b', null, null),
  (34, 'storage: functions', 'live', '24 569acb8582bf26b4e4471a3392c01174', null, null),
  (35, 'storage: triggers', 'live', '11 23e30a1dec072555455a0ead98dedd9e', null, null),
  (36, 'storage: access rules', 'live', '3 d186d433725e17442ea65661c0ce2614', null, null),
  (37, 'storage: rights', 'live', '35 ba5b6e216ba2252af48d74e3ab9a216d', null, null),
  (38, 'other schemas: tables, columns, constraints, views and types', 'live', '134 af8d76656135d8fb0d6ea421e8aac2bf', null, null),
  (39, 'other schemas: functions', 'live', '82 ed53cfa92691cc411c118209d99cf507', null, null),
  (40, 'other schemas: triggers', 'live', '1 b4ac2f23f19c5b8afac0a6d76cdc420c', null, null),
  (41, 'other schemas: access rules', 'live', 'none', null, null),
  (42, 'other schemas: rights', 'live', '92 591b30a921b194080c0995605702c769', null, null),
  (43, 'roles and what they may do', 'live', '15 a187ff4be6a86d3973030a1159958335', null, null),
  (44, 'role memberships', 'live', '24 573c89a23518cc53850f578245494456', null, null),
  (45, 'settings of roles and the database', 'live', '17 f4af404ad64c5518603fea624197c9a2', null, null),
  (46, 'server settings', 'live', '45 fdc3c75111175329e588d0b83dc6f01a', null, null),
  (47, 'the database itself', 'live', '1 6ba4dc8eba98b4fe1b4d4d9a7f08d220', null, null),
  (48, 'schemas: owner and rights', 'live', '12 4d80cd9ab091cc1886f8f60e86fe8bce', null, null),
  (49, 'default rights for new objects elsewhere', 'live', '18 c99f9a80d307a898b2ff151da905b184', null, null),
  (50, 'rights on built-in objects', 'live', '283 bd6132712a2a7003fb030498bba2dd23', null, null),
  (51, 'built-in schemas: anything added', 'live', 'none', null, null),
  (52, 'extensions', 'live', '5 6933178104805cd00aa14e2b23baffd9', null, null),
  (53, 'event triggers', 'live', '7 82cc42758888cb815c0591458bab0df4', null, null),
  (54, 'publications and subscriptions', 'live', '1 e0f2673b1fceb56de47010097995a5c6', null, null),
  (55, 'languages, foreign servers, casts, operators and rights on settings', 'live', '7 fc760b93108d5ee869695d804513f33d', null, null)
), compared as (  -- a line that isn't in the list above counts as different
  select line, item, source, coalesce(value, 'none') as value, coalesce(value, 'none') is not distinct from before as is_before,
         coalesce(value, 'none') is not distinct from coalesce(after, before) as is_after, coalesce(value, 'none') is not distinct from coalesce(rolled_back, before) as is_rolled_back
  from expected full join now_is using (item)
), answer as (
  select case when bool_and(is_before) then 'Before the migration' when bool_and(is_after) then 'After the migration'
              when bool_and(is_rolled_back) then 'After the rollback' else 'STOP: something is different' end as state,
         case greatest(count(*) filter (where is_before), count(*) filter (where is_after), count(*) filter (where is_rolled_back))  -- the closest of the three
              when count(*) filter (where is_before) then 1 when count(*) filter (where is_after) then 2 else 3 end as nearest
  from compared
)
select part, line, item, source, result, now from (
  select 1 as part, 0 as line, 'ANSWER' as item, '' as source, state as result, 'compared with: ' || (array['before', 'after', 'rolled back'])[nearest] as now from answer
  union all select 1, coalesce(line, 999), item, coalesce(source, 'not expected'), case when (array[is_before, is_after, is_rolled_back])[nearest] then 'as expected' else 'DIFFERENT' end, value from compared, answer
  -- In the list, functions and other schemas' triggers show as a fingerprint. Everything else is shown in full, on one line.
  union all select 2, null, item, '', name, case when item ~ '(functions|: triggers)$' then md5(def) else regexp_replace(def, '\s+', ' ', 'g') end from named
) all_rows order by part, line, item collate "C", result collate "C", now collate "C";
rollback;
