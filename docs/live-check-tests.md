# Changes the live check was tested against

Each change was made on its own to the restored backup, in a throwaway PostgreSQL 17.12 with no network, and undone
afterwards. Sign-in, storage and realtime there are simple stand-ins, because the backup doesn't hold Supabase's own.
One milestone, evidence record and recommendation were added first, because live has none to change.

Noticed: 175 of 175 before the migration, 186 of 186 after it, 175 of 175 after a rollback.
Every one of the 55 lines was set off at least once.

No false alarm for: someone signing in, Supabase adding a daily realtime partition, Supabase dropping an old one,
or Windows line endings in the migration.

| Change | Before | After | Rolled back | Lines that caught it |
|---|---|---|---|---|
| A transaction's capital is edited, unaudited | caught | caught | caught | transactions |
| A milestone is edited, unaudited | caught | caught | caught | milestones |
| A milestone is deleted, unaudited | caught | caught | caught | milestones |
| A repayment's amount is edited, unaudited | caught | caught | caught | repayments |
| A repayment's idempotency key is edited, unaudited | caught | caught | caught | repayments |
| A user's role is changed, unaudited | caught | caught | caught | profiles |
| An organisation is renamed, unaudited | caught | caught | caught | organizations |
| An audit entry is edited | caught | caught | caught | audit_log |
| An audit entry is deleted | caught | caught | caught | audit_log |
| The simulated price is edited | caught | caught | caught | saved prices |
| The simulated price's date is edited | caught | caught | caught | saved prices |
| The simulated price gets a new id | caught | caught | caught | saved prices |
| The simulated price is deleted | caught | caught | caught | saved prices |
| A second simulated price is added | caught | caught | caught | saved prices |
| A function's body is changed, same rights | caught | caught | caught | functions |
| A function loses its safe search_path | caught | caught | caught | functions |
| A function stops running as its owner | caught | caught | caught | functions |
| A private function's body is changed | caught | caught | caught | functions |
| A function is added | caught | caught | caught | functions; rights |
| Anyone may run a function | caught | caught | caught | rights |
| A safeguard trigger is switched off | caught | caught | caught | triggers |
| A trigger is replaced by a harmless one | caught | caught | caught | triggers; functions; rights |
| A constraint is dropped | caught | caught | caught | constraints and indexes |
| An index is dropped | caught | caught | caught | constraints and indexes |
| A column is added to another table | caught | caught | caught | transactions; columns |
| A column's default is changed | caught | caught | caught | columns |
| The audit view stops obeying access rules | caught | caught | caught | tables and views |
| Access rules are switched off on a table | caught | caught | caught | tables and views |
| An access rule is widened | caught | caught | caught | access rules |
| An access rule applies to signed-out visitors | caught | caught | caught | access rules |
| An access rule is added | caught | caught | caught | access rules |
| Signed-out visitors may read a table | caught | caught | caught | rights |
| Signed-in users may write a table | caught | caught | caught | rights |
| Signed-in users may write one more column | caught | caught | caught | rights |
| Signed-in users may write prices | caught | caught | caught | rights; who may write prices directly |
| Signed-in users may use the private schema | caught | caught | caught | schemas: owner and rights |
| A role is added to the list of roles | caught | caught | caught | types and sequences |
| A table is added | caught | caught | caught | tables and views; columns; rights |
| An uploaded file's record is added | caught | caught | caught | uploaded files |
| The rule on uploaded files is widened | caught | caught | caught | storage: access rules |
| The no-edit guard is switched off | — | caught | — | triggers |
| The no-edit guard is gone | — | caught | — | triggers |
| The no-edit guard does nothing | — | caught | — | functions |
| The source rule is missing | — | caught | — | constraints and indexes |
| The price sum rule is missing | — | caught | — | constraints and indexes |
| One row per release isn't enforced | — | caught | — | constraints and indexes |
| Signed-in users may run the update | — | caught | — | rights |
| Everyone can read the simulated price | — | caught | — | access rules; who may read which prices |
| The update names the technical role as the person | — | caught | — | functions |
| The calculated column shows simulated prices | — | caught | — | columns |
| A real price has been saved | — | caught | — | saved prices |
| One of the evidence_files is deleted, unaudited | caught | caught | caught | evidence_files |
| One of the evidence_files is given a new id, unaudited | caught | caught | caught | evidence_files |
| One of the milestones is deleted, unaudited | caught | caught | caught | milestones |
| One of the milestones is given a new id, unaudited | caught | caught | caught | milestones |
| One of the monitoring_reports is deleted, unaudited | caught | caught | caught | monitoring_reports |
| One of the monitoring_reports is given a new id, unaudited | caught | caught | caught | monitoring_reports |
| One of the recommendations is deleted, unaudited | caught | caught | caught | recommendations |
| One of the recommendations is given a new id, unaudited | caught | caught | caught | recommendations |
| One of the risk_alerts is deleted, unaudited | caught | caught | caught | risk_alerts |
| One of the risk_alerts is given a new id, unaudited | caught | caught | caught | risk_alerts |
| One of the transactions is deleted, unaudited | caught | caught | caught | transactions |
| One of the transactions is given a new id, unaudited | caught | caught | caught | transactions |
| One of the organizations is deleted, unaudited | caught | caught | caught | organizations |
| One of the organizations is given a new id, unaudited | caught | caught | caught | organizations |
| One of the profiles is deleted, unaudited | caught | caught | caught | profiles |
| One of the profiles is given a new id, unaudited | caught | caught | caught | profiles |
| One of the repayments is deleted, unaudited | caught | caught | caught | repayments |
| One of the repayments is given a new id, unaudited | caught | caught | caught | repayments |
| A report's status is edited, unaudited | caught | caught | caught | monitoring_reports |
| A risk alert's severity is edited, unaudited | caught | caught | caught | risk_alerts |
| Signed-out visitors may read prices | caught | caught | caught | access rules; who may read which prices |
| Signed-in users may skip access rules | caught | caught | caught | roles and what they may do |
| Signed-out visitors may skip access rules | caught | caught | caught | roles and what they may do |
| A role becomes a superuser | caught | caught | caught | roles and what they may do |
| A role may create roles | caught | caught | caught | roles and what they may do |
| A role may create databases | caught | caught | caught | roles and what they may do |
| A role may log in directly | caught | caught | caught | roles and what they may do |
| A role may copy the whole database (replication) | caught | caught | caught | roles and what they may do |
| A role starts inheriting its groups' rights | caught | caught | caught | roles and what they may do |
| A role's connection limit is changed | caught | caught | caught | roles and what they may do |
| A role's expiry is changed | caught | caught | caught | roles and what they may do |
| A role is added | caught | caught | caught | roles and what they may do |
| Signed-in users become members of service_role | caught | caught | caught | role memberships |
| Signed-in users may read every table | caught | caught | caught | role memberships |
| A member may add others | caught | caught | caught | role memberships |
| A membership is removed | caught | caught | caught | role memberships |
| A role's time limit is removed | caught | caught | caught | settings of roles and the database |
| A role's search path is changed | caught | caught | caught | settings of roles and the database |
| Access rules are off by default for the database | caught | caught | caught | settings of roles and the database |
| Access rules are switched off in the server settings | caught | caught | caught | server settings |
| Passwords are stored the old way | caught | caught | caught | server settings |
| Signed-out visitors may create in public | caught | caught | caught | schemas: owner and rights |
| Signed-in users may use the private schema | caught | caught | caught | schemas: owner and rights |
| Signed-in users lose the auth schema | caught | caught | caught | schemas: owner and rights |
| A schema changes owner | caught | caught | caught | schemas: owner and rights |
| A schema is added | caught | caught | caught | schemas: owner and rights |
| Signed-in users may create schemas | caught | caught | caught | the database itself |
| New tables in public are open to signed-out visitors | caught | caught | caught | default rights for new objects |
| New functions in public can be run by signed-out visitors | caught | caught | caught | default rights for new objects |
| New sequences in private are open | caught | caught | caught | default rights for new objects |
| New tables anywhere are open | caught | caught | caught | default rights for new objects elsewhere |
| Default rights in realtime are removed | caught | caught | caught | default rights for new objects elsewhere |
| A sequence is added and opened | caught | caught | caught | types and sequences; rights |
| Signed-in users may use a type no longer | caught | caught | caught | rights |
| A right may be passed on | caught | caught | caught | rights |
| Signed-in users may no longer run auth_role() | caught | caught | caught | rights |
| Service_role may empty the audit log | caught | caught | caught | rights |
| A sequence is added | caught | caught | caught | types and sequences; rights |
| A domain type is added | caught | caught | caught | types and sequences; rights |
| A composite type is added | caught | caught | caught | columns; types and sequences |
| A type changes owner | caught | caught | caught | types and sequences; rights |
| A procedure is added | caught | caught | caught | functions; rights |
| An aggregate is added | caught | caught | caught | functions; rights |
| A function changes owner | caught | caught | caught | functions; rights |
| A private function stops running as its owner | caught | caught | caught | functions |
| A table changes owner | caught | caught | caught | tables and views; constraints and indexes; rights |
| A materialized view is added | caught | caught | caught | tables and views; columns; view definitions and rewrite rules; rights |
| Access rules are forced on a table | caught | caught | caught | tables and views |
| Deletes on a table are silently dropped | caught | caught | caught | view definitions and rewrite rules |
| The audit view shows something else | caught | caught | caught | view definitions and rewrite rules |
| A comment is changed | caught | caught | caught | comments |
| Foreign keys stop being enforced on a table | caught | caught | caught | triggers |
| A constraint is no longer checked for old rows | caught | caught | caught | constraints and indexes |
| Auth.uid() is replaced | caught | caught | caught | auth: functions |
| Auth.role() is replaced | caught | caught | caught | auth: functions |
| A sign-in function runs as its owner | caught | caught | caught | auth: functions |
| A trigger is added to the login table | caught | caught | caught | auth: functions; auth: triggers; auth: rights |
| A sign-in trigger is switched off | caught | caught | caught | auth: triggers |
| A sign-in trigger is removed | caught | caught | caught | auth: triggers |
| An access rule on sessions is widened | caught | caught | caught | auth: access rules |
| Signed-out visitors may read logins | caught | caught | caught | auth: rights |
| One login column is opened | caught | caught | caught | auth: rights |
| Nobody but the owner may run auth.uid() | caught | caught | caught | auth: rights |
| Access rules are switched off on the login table | caught | caught | caught | auth: tables, columns, constraints, views and types |
| A column is added to the login table | caught | caught | caught | auth: tables, columns, constraints, views and types |
| A login is added | caught | caught | caught | logins |
| A login is removed | caught | caught | caught | logins |
| A login's email is changed | caught | caught | caught | logins |
| A login's role is changed | caught | caught | caught | logins |
| A login's app details are changed | caught | caught | caught | logins |
| A login is banned | caught | caught | caught | logins |
| The evidence bucket is made public | caught | caught | caught | storage: buckets: private, size limit, file types |
| The size limit is raised | caught | caught | caught | storage: buckets: private, size limit, file types |
| The size limit is removed | caught | caught | caught | storage: buckets: private, size limit, file types |
| Web pages may be uploaded | caught | caught | caught | storage: buckets: private, size limit, file types |
| Any file type may be uploaded | caught | caught | caught | storage: buckets: private, size limit, file types |
| A public bucket is added | caught | caught | caught | storage: buckets: private, size limit, file types |
| Signed-out visitors may read evidence | caught | caught | caught | storage: access rules |
| The upload rule is widened | caught | caught | caught | storage: access rules |
| The delete rule is removed | caught | caught | caught | storage: access rules |
| An overwrite rule is added | caught | caught | caught | storage: access rules |
| Access rules are switched off for uploaded files | caught | caught | caught | storage: tables, columns, constraints, views and types |
| Signed-out visitors may empty the file list | caught | caught | caught | storage: rights |
| Bucket settings are opened | caught | caught | caught | storage: rights |
| The folder function is replaced | caught | caught | caught | storage: functions |
| A storage trigger is switched off | caught | caught | caught | storage: triggers |
| An uploaded file appears | caught | caught | caught | uploaded files |
| A schema with a table is added | caught | caught | caught | other schemas: tables, columns, constraints, views and types; other schemas: rights; schemas: owner and rights |
| A table is added to an existing schema | caught | caught | caught | other schemas: tables, columns, constraints, views and types; other schemas: rights |
| A sequence is added elsewhere | caught | caught | caught | other schemas: tables, columns, constraints, views and types; other schemas: rights |
| A function is added elsewhere | caught | caught | caught | other schemas: functions; other schemas: rights |
| A function that came with an extension is replaced | caught | caught | caught | other schemas: functions |
| A trigger elsewhere is switched off | caught | caught | caught | other schemas: triggers |
| A realtime access rule is widened | caught | caught | caught | other schemas: access rules |
| Realtime messages are opened | caught | caught | caught | other schemas: rights |
| Signed-out visitors may read password hashes | caught | caught | caught | rights on built-in objects |
| Signed-in users may read server files | caught | caught | caught | rights on built-in objects |
| A function is hidden among the built-in ones | caught | caught | caught | server settings; built-in schemas: anything added |
| An extension is removed | caught | caught | caught | other schemas: functions; other schemas: rights; extensions |
| An extension is added | caught | caught | caught | other schemas: tables, columns, constraints, views and types; other schemas: functions; other schemas: rights; extensions; languages, foreign servers, casts, operators and rights on settings |
| An extension moves schema | caught | caught | caught | functions; rights; other schemas: functions; other schemas: rights; extensions |
| The automatic access-rule trigger is switched off | caught | caught | caught | event triggers |
| The automatic access-rule trigger is removed | caught | caught | caught | event triggers |
| An event trigger is added | caught | caught | caught | other schemas: functions; other schemas: rights; event triggers |
| A table is streamed to realtime | caught | caught | caught | publications and subscriptions |
| A whole schema is streamed | caught | caught | caught | publications and subscriptions |
| A publication is added | caught | caught | caught | publications and subscriptions |
| A subscription is added | caught | caught | caught | publications and subscriptions |
| A foreign server is added | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| Signed-in users may use a foreign server | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| A user mapping is added | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| A cast is added | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| An operator is added | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| Signed-in users may turn triggers off | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
| Nobody else may use a language | caught | caught | caught | languages, foreign servers, casts, operators and rights on settings |
