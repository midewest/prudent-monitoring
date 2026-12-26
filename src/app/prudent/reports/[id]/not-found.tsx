import { NotFoundMessage } from "@/components/not-found-message";

export default function ReportNotFound() {
  return (
    <NotFoundMessage title="Report not found" back={{ href: "/prudent", label: "Portfolio overview" }}>
      There is no report at this address. You can find it from its transaction.
    </NotFoundMessage>
  );
}
