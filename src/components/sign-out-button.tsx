// nexxo-fp: 374652cc
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState(false);

  async function signOut() {
    setError(false);
    try {
      const res = await fetch("/api/auth/sign-out", { method: "POST" });
      if (res.ok || res.status === 401) {
        router.push("/sign-in");
        router.refresh();
        return;
      }
      setError(true);
    } catch {
      setError(true);
    }
  }

  return (
    <span className="flex items-center gap-2">
      <button className="text-sm underline" type="button" onClick={signOut}>
        Sign out
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-600">
          Sign out failed, try again
        </span>
      )}
    </span>
  );
}
