import { NotFoundMessage } from "@/components/not-found-message";

/** Says the same whether the record doesn't exist, isn't published or belongs to someone else. */
export default function InvesteeNotFound() {
  return (
    <NotFoundMessage title="Page not found" back={{ href: "/investee", label: "Your transactions" }}>
      There is nothing at this address, or your organisation doesn&apos;t have access to it.
    </NotFoundMessage>
  );
}
