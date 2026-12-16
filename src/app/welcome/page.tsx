// nexxo-fp: cfef80d1
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { DisplayNameForm } from "./display-name-form";

export default async function WelcomePage() {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=/welcome");
  if (user.displayName !== null) redirect("/");
  return (
    <main className="mx-auto max-w-sm p-8">
      <h1 className="mb-4 text-2xl font-semibold">Welcome</h1>
      <p className="mb-4 text-sm text-gray-600">Choose a display name.</p>
      <DisplayNameForm />
    </main>
  );
}
