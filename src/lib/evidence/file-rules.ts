/** Shared by the browser, the server and, in storage-policies.sql, the bucket itself. */
export const MAX_BYTES = 4 * 1024 * 1024; // Vercel refuses requests over 4.5 MB
export const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export const RULES = "PDF, JPEG, PNG or WebP, up to 4 MB.";
export const TOO_LARGE = "That file is larger than 4 MB. Choose a smaller one.";

const starts = (bytes: Uint8Array, text: string, at = 0) =>
  [...text].every((character, i) => bytes[at + i] === character.charCodeAt(0));

/** What a file really is, from its first bytes. Its name and the type the browser claims prove nothing. */
export function detectType(bytes: Uint8Array): { type: string; extension: string } | null {
  if (starts(bytes, "%PDF-")) return { type: "application/pdf", extension: "pdf" };
  if (starts(bytes, "\xFF\xD8\xFF")) return { type: "image/jpeg", extension: "jpg" };
  if (starts(bytes, "\x89PNG\r\n\x1A\n")) return { type: "image/png", extension: "png" };
  if (starts(bytes, "RIFF") && starts(bytes, "WEBP", 8)) return { type: "image/webp", extension: "webp" };
  return null;
}

/** A name that is safe to show and to download as. It is never used as the storage path. */
export function displayName(original: string, extension: string): string {
  const base = original
    .normalize("NFC")
    .replace(/\.[^.]*$/, "")
    // Control characters, and the invisible ones that can make a name read as something else.
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"\\/:*?<>|]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${[...base].slice(0, 100).join("") || "evidence"}.${extension}`;
}
