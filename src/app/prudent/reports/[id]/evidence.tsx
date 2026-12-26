"use client";

import { useActionState, useId, useState } from "react";
import { EvidenceLink } from "@/components/evidence-link";
import { controlProps, FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removeEvidence, uploadEvidence } from "@/lib/evidence/actions";
import { ACCEPT, MAX_BYTES, RULES, TOO_LARGE } from "@/lib/evidence/file-rules";

type File = { id: string; name: string };

export function EvidenceList({ files, editable }: { files: File[]; editable: boolean }) {
  const [state, remove, removing] = useActionState(removeEvidence, null);
  if (files.length === 0) return <p className="text-sm text-muted-foreground">No evidence has been added.</p>;
  return (
    <>
      <ul className="-mt-2 text-sm">
        {files.map((file) => (
          <li key={file.id} className="flex items-center justify-between gap-4 border-b py-3 last:border-b-0">
            <EvidenceLink id={file.id} name={file.name} />
            {editable && (
              <form action={remove}>
                <input type="hidden" name="id" value={file.id} />
                <Button type="submit" variant="outline" size="sm" disabled={removing} aria-label={`Remove ${file.name}`}>Remove</Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <p role="alert" className="mt-3 text-sm text-destructive empty:hidden">{state?.message}</p>
    </>
  );
}

export function EvidenceUpload({ report }: { report: string }) {
  const [state, upload, uploading] = useActionState(uploadEvidence, null);
  const [tooLarge, setTooLarge] = useState(false);
  const id = useId();
  const error = tooLarge ? TOO_LARGE : state?.message;
  return (
    <form action={upload} className="mt-5 border-t pt-5">
      <input type="hidden" name="report" value={report} />
      <FormField id={id} label="Add evidence" hint={RULES} error={error}>
        <div className="flex flex-wrap gap-3">
          <Input
            {...controlProps(id, error)} type="file" name="file" accept={ACCEPT} required className="max-w-sm"
            onChange={(event) => setTooLarge((event.target.files?.[0]?.size ?? 0) > MAX_BYTES)}
          />
          <Button type="submit" variant="outline" disabled={uploading || tooLarge}>{uploading ? "Uploading…" : "Upload"}</Button>
        </div>
      </FormField>
    </form>
  );
}
