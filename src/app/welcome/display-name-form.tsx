// nexxo-fp: d469a6bc
"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function DisplayNameForm({ next }: { next: string }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/me/display-name", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName }),
      });
      if (res.ok) {
        router.push(next);
        router.refresh();
        return;
      }
      setError(res.status === 400 ? "Enter a name up to 50 characters" : "Something went wrong, please try again");
    } catch {
      setError("Something went wrong, please try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <input
        className="w-full rounded border border-gray-300 px-3 py-2"
        required
        maxLength={50}
        placeholder="Your name"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
      />
      <button
        className="w-full rounded bg-black px-3 py-2 text-white disabled:opacity-50"
        type="submit"
        disabled={busy}
      >
        Continue
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
