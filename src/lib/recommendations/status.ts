export const STATUSES = ["open", "in_progress", "done", "withdrawn"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = { open: "Open", in_progress: "In progress", done: "Done", withdrawn: "Withdrawn" };

/** The steps offered from each status. The database allows only these, and withdrawing is final. */
export const NEXT: Record<Status, Status[]> = {
  open: ["in_progress", "withdrawn"],
  in_progress: ["done", "withdrawn"],
  done: ["in_progress"],
  withdrawn: [],
};
