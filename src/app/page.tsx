import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, LOGIN_PATH, NO_ACCESS_PATH, SESSION_ENDED_PATH } from "@/lib/auth/roles";

/** No content of its own: sends everyone to the right place. */
export default function RootPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
      <Suspense fallback={<PageLoading />}>
        <SendHome />
      </Suspense>
    </main>
  );
}

async function SendHome(): Promise<never> {
  const access = await getAccess();
  if (access.status === "ok") redirect(HOME_PATH[access.viewer.role]);
  if (access.status === "no-access") redirect(NO_ACCESS_PATH);
  redirect(access.ended ? SESSION_ENDED_PATH : LOGIN_PATH);
}
