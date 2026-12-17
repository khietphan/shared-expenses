// nexxo-fp: beea9167
"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CURRENCIES } from "@/domain/money";
import { apiErrorMessage } from "./api-error";

const CURRENCY_CODES = Object.keys(CURRENCIES);

export function CreateGroupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, currency }),
      });
      if (res.status === 401) {
        router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (res.status === 201) {
        router.push(`/groups/${body.id}`);
        return;
      }
      setError(apiErrorMessage(body, "Could not create group"));
    } catch {
      setError("Could not create group");
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded border p-4">
      <h2 className="font-medium">Create group</h2>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Group name"
        required
        className="w-full rounded border p-2"
      />
      <select
        aria-label="Currency"
        value={currency}
        onChange={(e) => setCurrency(e.target.value)}
        className="w-full rounded border p-2"
      >
        {CURRENCY_CODES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="rounded bg-black px-4 py-2 text-white disabled:opacity-50"
      >
        {submitting ? "Creating..." : "Create"}
      </button>
    </form>
  );
}
