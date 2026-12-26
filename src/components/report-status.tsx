import { Badge } from "@/components/ui/badge";
import type { ReportStatus as Status } from "@/lib/reports/data";

const LABELS: Record<Status, string> = { draft: "Draft", verified: "Verified, not published", published: "Published" };

export const ReportStatus = ({ status }: { status: Status }) => (
  <Badge variant={status === "published" ? "default" : status === "verified" ? "secondary" : "outline"}>{LABELS[status]}</Badge>
);
