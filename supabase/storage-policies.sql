-- Prudent Monitoring — private evidence bucket. Run AFTER schema.sql. Safe to re-run.
--
-- Files live at <report_id>/<file>. Access follows public.evidence_files, so there is one rule for
-- who may see evidence, not two that can drift apart.
--
-- The app must upload with the signed-in user's session, not a signed upload URL: those skip these
-- policies at upload time and stay valid for 2 hours, so one issued for a draft would still work
-- after the report was published.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 4194304,  -- 4 MB, as in src/lib/evidence/file-rules.ts
        array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Read (also what createSignedUrl checks, for the short link the app's server fetches a file with). The subquery runs under the caller's own RLS on
-- evidence_files: investors/investees match only published evidence on their own transactions.
drop policy if exists evidence_objects_read on storage.objects;
create policy evidence_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (
    public.auth_role() = 'prudent'
    or exists (select 1 from public.evidence_files e where e.storage_path = objects.name)
  )
);

-- Upload: prudent, and only while the report is a draft.
drop policy if exists evidence_objects_insert on storage.objects;
create policy evidence_objects_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence' and public.auth_role() = 'prudent' and exists (
    select 1 from public.monitoring_reports r
    where r.id::text = (storage.foldername(objects.name))[1] and r.status = 'draft')
);
-- Delete: prudent, and never a file that has an evidence record, whatever its report's status. Records can
-- only be removed from a draft, so evidence that was verified or published always keeps its file.
drop policy if exists evidence_objects_delete on storage.objects;
create policy evidence_objects_delete on storage.objects for delete to authenticated using (
  bucket_id = 'evidence' and public.auth_role() = 'prudent'
  and not exists (select 1 from public.evidence_files e where e.storage_path = objects.name)
);
-- No update policy: files cannot be overwritten or moved.

-- ========================= Files left behind =========================
-- An upload can store its file and then fail to record it. The app removes that file at once; if that
-- fails too, the next upload clears it with these two functions. The policy above still has the last word.

-- Files in the bucket with no evidence record. An hour is far longer than an upload can take, so one that
-- is still in progress is never listed.
create or replace function public.orphaned_evidence()
returns text[] language plpgsql stable security definer set search_path = ''
as $fn$
begin
  perform private.require_prudent();
  return array(
    select o.name from storage.objects o
    where o.bucket_id = 'evidence' and o.created_at < now() - interval '1 hour'
      and not exists (select 1 from public.evidence_files e where e.storage_path = o.name)
    order by o.created_at limit 100);
end $fn$;

-- Supabase deletes files through its Storage API, where no audit trigger runs, so the clean-up is recorded
-- here. It refuses to record a file that is still there, or one that is evidence.
create or replace function public.record_evidence_cleanup(p_files text[])
returns void language plpgsql security definer set search_path = ''
as $fn$
begin
  perform private.require_prudent();
  if coalesce(cardinality(p_files), 0) = 0
     or exists (select 1 from storage.objects o where o.bucket_id = 'evidence' and o.name = any(p_files))
     or exists (select 1 from public.evidence_files e where e.storage_path = any(p_files)) then
    raise exception 'only files that were removed, and were never evidence, can be recorded as cleaned up';
  end if;
  insert into public.audit_log (actor_id, actor_role, action, entity_type, metadata)
  values ((select auth.uid()), 'authenticated', 'evidence_files.cleaned_up', 'evidence_files', jsonb_build_object('files', p_files));
end $fn$;

revoke all on function public.orphaned_evidence(), public.record_evidence_cleanup(text[]) from public, anon, service_role;
grant execute on function public.orphaned_evidence(), public.record_evidence_cleanup(text[]) to authenticated;
