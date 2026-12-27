import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { requireRole } from "@/lib/auth/access";
import { getInvestee } from "@/lib/investees/data";
import { InvesteeForm } from "../../investee-form";

export const metadata: Metadata = { title: "Edit an investee" };

type Props = PageProps<"/prudent/investees/[id]/edit">;

export default function EditInvesteePage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <EditInvestee params={params} />
    </Suspense>
  );
}

async function EditInvestee({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const investee = await getInvestee((await params).id);
  if (!investee) notFound();
  const { id, name, sector, location, registrationNumber, contactName, contactEmail } = investee;
  return (
    <FormPage back={{ href: `/prudent/investees/${id}`, label: name }} title="Edit profile" note={`${name} and its investors can read this profile. Every change is kept in the audit trail.`}>
      <ResetOnHide>
        <InvesteeForm id={id} seen={{ name, sector, location, registration_number: registrationNumber, contact_name: contactName, contact_email: contactEmail }} />
      </ResetOnHide>
    </FormPage>
  );
}
