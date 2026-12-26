import { TextLink } from "@/components/text-link";

export default function TransactionNotFound() {
  return (
    <>
      <h1 className="mt-3 text-2xl font-semibold">Transaction not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        There is no transaction at this address. Go back to the <TextLink href="/prudent" className="underline">portfolio overview</TextLink> to find it.
      </p>
    </>
  );
}
