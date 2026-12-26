import { Badge } from "@/components/ui/badge";
import type { ReportStatus as Status } from "@/lib/reports/data";

const LABELS: Record<Status, string> = { draft: "Draft", verified: "Verified, not published", published: "Published" };
const VARIANT = { draft: "neutral", verified: "warn", published: "good" } as const;

export const ReportStatus = ({ status }: { status: Status }) => <Badge variant={VARIANT[status]}>{LABELS[status]}</Badge>;
