import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccess } from "@/lib/auth/access";
import { LOGIN_PATH, NO_ACCESS_PATH, SESSION_ENDED_PATH } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

/** The signed link is used by this server, straight away. The browser never receives it. */
const LINK_SECONDS = 10;

/**
 * Sends an evidence file. Links in the app point here, by record id, never at a storage path. Each
 * visit asks the database, as the signed-in user, whether they may see that record: row-level security
 * checks its report is published and its transaction is theirs (Prudent sees all). Storage applies the
 * same rule before signing a link. Then, holding the file but before sending any of it, the database
 * checks once more and records who opened it. No record, no file.
 */
export async function GET(_request: Request, { params }: RouteContext<"/evidence/[id]">) {
  const access = await getAccess();
  if (access.status === "signed-out") redirect(access.ended ? SESSION_ENDED_PATH : LOGIN_PATH);
  if (access.status === "no-access") redirect(NO_ACCESS_PATH);

  const id = z.guid().safeParse((await params).id);
  if (!id.success) return notFound();
  const supabase = await createClient();
  const { data: record, error } = await supabase
    .from("evidence_files").select("storage_path, file_name, file_type").eq("id", id.data).maybeSingle();
  if (error) return unavailable();

  let file: ArrayBuffer | null = null;
  if (record) {
    const { data: link } = await supabase.storage.from("evidence").createSignedUrl(record.storage_path, LINK_SECONDS);
    const stored = link && await fetch(link.signedUrl, { cache: "no-store" }).catch(() => null);
    if (!stored?.ok) return unavailable();
    file = await stored.arrayBuffer();
  }

  // Asked even when there is nothing to send, because a refusal is recorded too.
  const { data: allowed, error: notRecorded } = await supabase.rpc("record_evidence_access", { p_evidence_id: id.data });
  if (notRecorded) return unavailable();
  if (!record || !file || allowed !== true) return notFound(); // The same answer whether it doesn't exist or isn't theirs.
  return new Response(file, {
    headers: {
      "content-type": record.file_type ?? "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(record.file_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "x-content-type-options": "nosniff",
      ...PRIVATE,
    },
  });
}

const PRIVATE = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" };
const plain = (text: string, status: number) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", ...PRIVATE } });
const notFound = () => plain("There is no file at this address, or you don't have access to it.", 404);
const unavailable = () => plain("We couldn't open this file. Please try again.", 502);
