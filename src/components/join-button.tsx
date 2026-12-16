// nexxo-fp: 2e2b7f23
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiErrorMessage } from "./api-error";

export function JoinButton({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onClick() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(token)}/join`, { method: "POST" });
      if (res.status === 401) {
        router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        router.push(`/groups/${body.groupId}`);
        return;
      }
      setError(
        res.status === 404
          ? "This invite is invalid or has expired"
          : apiErrorMessage(body, "Could not join group"),
      );
    } catch {
      setError("Could not join group");
    }
    setSubmitting(false);
  }

  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        type="button"
        onClick={onClick}
        disabled={submitting}
        className="rounded bg-black px-4 py-2 text-white disabled:opacity-50"
      >
        {submitting ? "Joining..." : "Join group"}
      </button>
    </div>
  );
}
