// nexxo-fp: 4f40eb98
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function InviteLinkButton({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onClick() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/invites`, { method: "POST" });
      if (res.status === 401) {
        router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (res.status === 201) {
        setUrl(body.url);
      } else {
        setError(body.message ?? body.error ?? "Could not create invite link");
      }
    } catch {
      setError("Could not create invite link");
    }
    setSubmitting(false);
  }

  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-red-700">{error}</p>}
      {url && (
        <input
          readOnly
          aria-label="Invite link"
          value={url}
          onFocus={(e) => e.target.select()}
          className="w-full rounded border p-2"
        />
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={submitting}
        className="rounded bg-black px-4 py-2 text-white disabled:opacity-50"
      >
        {submitting ? "Creating..." : "Create invite link"}
      </button>
    </div>
  );
}
