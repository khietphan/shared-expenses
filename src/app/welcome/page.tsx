// nexxo-fp: cfef80d1
import { redirect } from "next/navigation";
import { safeNext } from "@/server/auth/require-user";
import { getSessionUser } from "@/server/auth/session";
import { DisplayNameForm } from "./display-name-form";

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const target = safeNext(Array.isArray(next) ? next[0] : next);
  const user = await getSessionUser();
  if (!user) {
    redirect("/sign-in?next=" + encodeURIComponent("/welcome?next=" + encodeURIComponent(target)));
  }
  if (user.displayName !== null) redirect(target);
  return (
    <main className="mx-auto max-w-sm p-8">
      <h1 className="mb-4 text-2xl font-semibold">Welcome</h1>
      <p className="mb-4 text-sm text-gray-600">Choose a display name.</p>
      <DisplayNameForm next={target} />
    </main>
  );
}
