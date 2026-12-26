import { randomUUID } from "node:crypto";
import type { TestDb, Who } from "../../supabase/tests/harness";

/**
 * A stand-in for Supabase Storage. The project's real policies on storage.objects decide who may do
 * what, and the bucket's own row sets the size and type limits. File contents are kept in memory.
 */
export function storageApi(db: TestDb) {
  const files = new Map<string, { bytes: Buffer; type: string }>();
  const links = new Map<string, { path: string; expires: number }>();
  const refuse = (status: number, message: string) => ({ status, body: { statusCode: String(status), error: message, message } });

  async function call(method: string, url: URL, who: Who, contentType: string, bytes: Buffer) {
    const target = decodeURIComponent(url.pathname).match(/^\/storage\/v1\/object\/(sign\/)?([^/]+)(?:\/(.+))?$/);
    if (!target) throw new Error(`Not faked: ${url.pathname}`);
    const [, signing, bucket, path = ""] = target;
    if (bucket === "public") return refuse(400, "Bucket not found"); // the address of public files; ours is private

    // Following a signed link: anyone holding it, until it expires.
    if (signing && method === "GET") {
      const link = links.get(url.searchParams.get("token") ?? "");
      const file = files.get(path);
      if (!file || link?.path !== path || link.expires < Date.now()) return refuse(400, "InvalidJWT");
      const name = encodeURIComponent(url.searchParams.get("download") ?? "");
      return { status: 200, body: file.bytes, headers: { "content-type": file.type, "content-disposition": `attachment; filename*=UTF-8''${name}` } };
    }
    if (signing && method === "POST") {
      const seen = await db.as(who, "select 1 from storage.objects where bucket_id = $1 and name = $2", [bucket, path]);
      if (seen.length === 0) return refuse(404, "Object not found");
      const token = randomUUID();
      links.set(token, { path, expires: Date.now() + JSON.parse(bytes.toString()).expiresIn * 1000 });
      return { status: 200, body: { signedURL: `/object/sign/${bucket}/${path}?token=${token}` } };
    }
    if (method === "POST") {
      const [limits] = await db.as<{ size: string; types: string[] }>("postgres",
        "select file_size_limit as size, allowed_mime_types as types from storage.buckets where id = $1", [bucket]);
      if (!limits.types.includes(contentType)) return refuse(415, `mime type ${contentType} is not supported`);
      if (bytes.length > Number(limits.size)) return refuse(413, "The object exceeded the maximum allowed size");
      try {
        await db.as(who, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, path]);
      } catch (error) {
        return refuse(403, (error as Error).message);
      }
      files.set(path, { bytes, type: contentType });
      return { status: 200, body: { Id: randomUUID(), Key: `${bucket}/${path}` } };
    }
    if (method === "DELETE") {
      const removed = await db.as<{ name: string }>(who,
        "delete from storage.objects where bucket_id = $1 and name = any($2) returning name", [bucket, JSON.parse(bytes.toString()).prefixes]);
      for (const { name } of removed) files.delete(name);
      return { status: 200, body: removed };
    }
    throw new Error(`Not faked: ${method} ${url.pathname}`);
  }
  return { call, files };
}
