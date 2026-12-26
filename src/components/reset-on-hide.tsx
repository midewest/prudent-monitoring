"use client";

import { Fragment, useLayoutEffect, useState, type ReactNode } from "react";

/**
 * Next keeps recently visited pages alive in the background, messages and all. Around a report's
 * actions that would mislead: "this changed after you opened it" must not still be there on the next
 * visit. This starts its contents afresh each time the page is left.
 */
export function ResetOnHide({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
