# Hardening checklist

The four evidence items from the stage 2 review, all closed in stage 4. The tests named here are in
`src/lib/reports/reports.test.ts` unless another file is given.

- [x] **Evidence links.** `/evidence/<id>` used to redirect to a link that worked for anyone who had it,
  for 60 seconds. The app's server now fetches the file and sends it itself, after a fresh check on every
  visit.
  *The build spec asks for "signed URLs".* Storage still releases a file only through one, checked as
  the signed-in user. It lasts 10 seconds, is used at once by the server and never reaches the browser.
  *Tests:* "sends the file itself, to be saved and never cached, with no link to pass on" and "checks
  again on every visit, so access that has ended stops at once".
- [x] **Orphaned uploads.** Each successful upload first clears files that have no evidence record and are
  more than an hour old. The database lists them, and the Storage policy refuses to delete any file that
  has a record, whatever its report's status, so a fault in the app can't remove evidence. The clean-up
  is audited.
  *Tests:* "files left behind by a failed upload", and the last three in `supabase/tests/storage.test.ts`.
- [x] **Evidence access audit.** The log records who opened which file and when, and refused attempts by
  signed-in users. The database decides and records in one step (`record_evidence_access()`). If the
  entry can't be saved, the file isn't sent.
  *Tests:* "records who opened it, and who was refused" and "sends nothing if the audit entry can't be
  saved".
- [x] **Unpublished evidence.** Three rules each keep drafts and verified-but-unpublished evidence from
  investors and investees: the evidence policy, the report policy, and the check made as access is
  recorded. Each is tested alone with the other two switched off, then switched off itself to show that
  the test would notice.
  *Tests:* "before publication, is stopped by each rule on its own".

## What remains

- **The audit covers the app's own download address.** Someone who took their own access token to
  Supabase Storage directly could open only the files they may already see, but that wouldn't be logged.
- **An orphaned file waits for the next upload.** Until then it stays private to Prudent.
- **A signed-in user can add entries** by repeating refused requests. There is no rate limit.
