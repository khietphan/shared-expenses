// nexxo-fp: b8ecc4c0
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useIdempotentSubmit } from "./use-idempotent-submit";

export type Member = { userId: string; displayName: string | null; email: string };

export function memberName(m: Member): string {
  return m.displayName ?? m.email;
}

export type SettlementPrefill = { fromUserId: string; toUserId: string; amount: string };

export function SettlementForm({
  groupId,
  members,
  prefill,
  onRetryableChange,
}: {
  groupId: string;
  members: Member[];
  prefill?: SettlementPrefill;
  onRetryableChange?: (retryable: boolean) => void;
}) {
  const [fromUserId, setFrom] = useState(prefill?.fromUserId ?? members[0]?.userId ?? "");
  const [toUserId, setTo] = useState(prefill?.toUserId ?? members[1]?.userId ?? "");
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const { submit, retry, discard, retryable, submitting, error } = useIdempotentSubmit(
    `/api/groups/${groupId}/settlements`,
    () => setAmount(""),
  );

  useEffect(() => onRetryableChange?.(retryable), [retryable, onRetryableChange]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (retryable) return retry();
    return submit({ fromUserId, toUserId, amount });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded border p-4">
      <h2 className="font-medium">Record a payment</h2>
      <fieldset disabled={retryable} className="space-y-3">
        <select
          value={fromUserId}
          onChange={(e) => setFrom(e.target.value)}
          className="w-full rounded border p-2"
        >
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {memberName(m)} paid
            </option>
          ))}
        </select>
        <select
          value={toUserId}
          onChange={(e) => setTo(e.target.value)}
          className="w-full rounded border p-2"
        >
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              to {memberName(m)}
            </option>
          ))}
        </select>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount"
          inputMode="decimal"
          required
          className="w-full rounded border p-2"
        />
      </fieldset>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-black px-4 py-2 text-white disabled:opacity-50"
        >
          {submitting ? "Recording..." : retryable ? "Retry" : "Record"}
        </button>
        {retryable && (
          <button
            type="button"
            onClick={discard}
            disabled={submitting}
            className="rounded border px-4 py-2 disabled:opacity-50"
          >
            Discard
          </button>
        )}
      </div>
    </form>
  );
}
