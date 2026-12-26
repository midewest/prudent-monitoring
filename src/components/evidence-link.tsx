/** A plain link, not a <Link>: this is a download that checks and records access each time, so it must never be prefetched. */
export const EvidenceLink = ({ id, name }: { id: string; name: string }) => (
  <a href={`/evidence/${id}`} className="min-w-0 break-words text-link underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2">{name}</a>
);
