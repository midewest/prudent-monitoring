import { NotFoundMessage } from "@/components/not-found-message";

export default function TransactionNotFound() {
  return (
    <NotFoundMessage title="Transaction not found" back={{ href: "/prudent", label: "Portfolio overview" }}>
      There is no transaction at this address. The portfolio overview lists them all.
    </NotFoundMessage>
  );
}
