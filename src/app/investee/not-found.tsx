import { TextLink } from "@/components/text-link";

/** Says the same whether the record doesn't exist, isn't published or belongs to someone else. */
export default function InvesteeNotFound() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        There is nothing at this address, or your organisation doesn&apos;t have access to it. Go back to <TextLink href="/investee" className="underline">your transactions</TextLink>.
      </p>
    </>
  );
}
