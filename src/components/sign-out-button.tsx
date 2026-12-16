// nexxo-fp: 374652cc
"use client";

import { useRouter } from "next/navigation";

export function SignOutButton() {
  const router = useRouter();
  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST" });
    router.push("/sign-in");
    router.refresh();
  }
  return (
    <button className="text-sm underline" type="button" onClick={signOut}>
      Sign out
    </button>
  );
}
