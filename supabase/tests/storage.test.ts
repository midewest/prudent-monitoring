import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCEPT, MAX_BYTES } from "../../src/lib/evidence/file-rules";
import { MODES, SEEDED_REPORT, TestDb, USERS, draft, publish, verify, type Who } from "./harness";

describe.each(MODES)("evidence storage ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const upload = (path: string, who: Who = "prudent", bucket = "evidence") =>
    db.as(who, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, path]);
  const attach = (reportId: string, path: string, who: Who = "prudent") =>
    db.as(who, "insert into public.evidence_files (report_id, storage_path, file_name) values ($1, $2, 'photo.jpg') returning uploaded_by", [reportId, path]);
  /** What createSignedUrl needs: SELECT on the object. */
  const canOpen = async (who: Who, path: string) =>
    (await db.as(who, "select 1 from storage.objects where bucket_id = 'evidence' and name = $1", [path])).length === 1;

  it("the bucket is private with a size limit and an allow-list that excludes scriptable types", async () => {
    const [b] = await db.as<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      "postgres", "select * from storage.buckets where id = 'evidence'");
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(MAX_BYTES);
    expect(b.allowed_mime_types).toEqual(ACCEPT.split(","));
  });
  it("files open for the transaction's own parties, and only once published", async () => {
    const id = await draft(db, 80);
    const path = `${id}/${randomUUID()}.jpg`;
    await upload(path);
    expect((await attach(id, path))[0].uploaded_by).toBe(USERS.prudent);

    for (const step of [verify, publish]) {
      for (const who of ["investorA", "alpha", "investorB"] as const) expect(await canOpen(who, path), who).toBe(false);
      await step(db, id);
    }
    expect(await canOpen("prudent", path)).toBe(true);
    expect(await canOpen("investorA", path)).toBe(true);
    expect(await canOpen("alpha", path)).toBe(true);
    expect(await canOpen("investorB", path)).toBe(false);
    expect(await canOpen("anon", path)).toBe(false);
  });
  it("a file with no evidence record is visible to Prudent only", async () => {
    const id = await draft(db, 80);
    await upload(`${id}/orphan.jpg`);
    await verify(db, id);
    await publish(db, id);
    expect(await canOpen("prudent", `${id}/orphan.jpg`)).toBe(true);
    expect(await canOpen("investorA", `${id}/orphan.jpg`)).toBe(false);
  });
  it("only Prudent can upload, only into a draft report's folder, only in this bucket", async () => {
    const id = await draft(db, 80);
    const denied = /row-level security/;
    await expect(upload(`${id}/a.jpg`, "investorA")).rejects.toThrow(denied);
    await expect(upload(`${id}/a.jpg`, "alpha")).rejects.toThrow(denied);
    await expect(upload(`${id}/a.jpg`, "anon")).rejects.toThrow(denied);
    await expect(upload("loose.jpg")).rejects.toThrow(denied);
    await expect(upload(`${randomUUID()}/a.jpg`)).rejects.toThrow(denied);
    await expect(upload(`${SEEDED_REPORT}/a.jpg`)).rejects.toThrow(denied);
    await db.as("postgres", "insert into storage.buckets (id, name) values ('other', 'other')");
    await expect(upload(`${id}/a.jpg`, "prudent", "other")).rejects.toThrow(denied);
    await upload(`${id}/a.jpg`);
  });
  it("evidence is frozen once verified, and files can never be overwritten", async () => {
    const id = await draft(db, 80);
    const path = `${id}/a.jpg`;
    await upload(path);
    await attach(id, path);
    const overwrite = () => db.affected("prudent", "update storage.objects set name = name where name = $1", [path]);
    const removeFile = () => db.affected("prudent", "delete from storage.objects where name = $1", [path]);
    const removeRow = () => db.affected("prudent", "delete from public.evidence_files where storage_path = $1", [path]);

    expect([await overwrite(), await removeFile()]).toEqual([0, 0]); // the record has to go before the file can
    await verify(db, id);
    expect([await removeFile(), await removeRow()]).toEqual([0, 0]);
    await expect(upload(`${id}/late.jpg`)).rejects.toThrow(/row-level security/);
    await expect(attach(id, `${id}/late.jpg`)).rejects.toThrow(/row-level security/);

    await db.as("prudent", "select public.reopen_report($1)", [id]);
    expect([await removeRow(), await removeFile()]).toEqual([1, 1]);
  });
  it("files with no record can be listed and removed by Prudent only", async () => {
    const id = await draft(db, 80);
    const [kept, left] = [`${id}/kept.jpg`, `${id}/left.jpg`];
    await upload(kept);
    await attach(id, kept);
    await upload(left);
    const list = async (who: Who) => (await db.as<{ files: string[] }>(who, "select public.orphaned_evidence() files"))[0].files;
    expect(await list("prudent")).toEqual([]); // too recent
    await db.as("postgres", "update storage.objects set created_at = now() - interval '61 minutes'");
    expect(await list("prudent")).toEqual([left]);
    const remove = (who: Who) => db.affected(who, "delete from storage.objects where bucket_id = 'evidence'");
    for (const who of ["investorA", "alpha", "noProfile"] as const) {
      await expect(list(who), who).rejects.toThrow(/only prudent/);
      expect(await remove(who), who).toBe(0);
    }
    expect(await remove("prudent")).toBe(1);
    expect(await canOpen("prudent", kept)).toBe(true);
  });
  it("a clean-up can only be recorded by Prudent, for files that are gone and were never evidence", async () => {
    const id = await draft(db, 80);
    const [kept, left] = [`${id}/kept.jpg`, `${id}/left.jpg`];
    await attach(id, kept);
    await upload(left);
    const record = (files: string[] | null, who: Who = "prudent") => db.as(who, "select public.record_evidence_cleanup($1)", [files]);
    for (const files of [[kept], [left], [], null]) await expect(record(files), String(files)).rejects.toThrow(/only files that were removed/);
    await db.as("prudent", "delete from storage.objects where name = $1", [left]);
    await expect(record([left], "investorA")).rejects.toThrow(/only prudent/);
    await record([left]);
    expect(await db.as("prudent", "select actor_id, metadata from public.audit_log where action = 'evidence_files.cleaned_up'")).toEqual([{ actor_id: USERS.prudent, metadata: { files: [left] } }]);
  });
  it("evidence records are frozen for the database owner too, but a draft can still be deleted with its evidence", async () => {
    const id = await draft(db, 80);
    await upload(`${id}/a.jpg`);
    await attach(id, `${id}/a.jpg`);
    await verify(db, id);
    for (const sql of [
      `insert into public.evidence_files (report_id, storage_path, file_name) values ('${id}', '${id}/b.jpg', 'b.jpg')`,
      `update public.evidence_files set file_name = 'other.jpg' where report_id = '${id}'`,
      `delete from public.evidence_files where report_id = '${id}'`,
    ]) await expect(db.as("postgres", sql), sql).rejects.toThrow(/only change while its report is a draft/);
    await db.as("prudent", "select public.reopen_report($1)", [id]);
    expect(await db.affected("prudent", "delete from public.monitoring_reports where id = $1", [id])).toBe(1);
    expect(await db.as("prudent", "select 1 from public.evidence_files where report_id = $1", [id])).toEqual([]);
  });
  it("a report cannot be verified while an evidence record has no file behind it", async () => {
    const id = await draft(db, 80);
    await attach(id, `${id}/a.jpg`);
    await expect(verify(db, id)).rejects.toMatchObject({ code: "PT422" });
    await upload(`${id}/a.jpg`);
    await verify(db, id);
  });
  it("an evidence record cannot point at another report's file", async () => {
    const id = await draft(db, 80);
    await expect(attach(id, `${SEEDED_REPORT}/secret.pdf`)).rejects.toThrow(/evidence_path_matches_report/);
  });
});
