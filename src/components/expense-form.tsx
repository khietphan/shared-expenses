// nexxo-fp: eecd7a34
"use client";

import { useState, type FormEvent } from "react";
import { memberName, type Member } from "./settlement-form";
import { useIdempotentSubmit } from "./use-idempotent-submit";

export function ExpenseForm({ groupId, members }: { groupId: string; members: Member[] }) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [payerId, setPayerId] = useState(members[0]?.userId ?? "");
  const [spentOn, setSpentOn] = useState("");
  const [splitType, setSplitType] = useState<"equal" | "exact">("equal");
  const [participantIds, setParticipantIds] = useState<string[]>(members.map((m) => m.userId));
  const [shares, setShares] = useState<Record<string, string>>({});
  const { submit, retry, discard, retryable, submitting, locked, error } = useIdempotentSubmit(
    `/api/groups/${groupId}/expenses`,
    () => {
      setDescription("");
      setAmount("");
      setShares({});
    },
  );

  function toggle(userId: string) {
    setParticipantIds((ids) =>
      ids.includes(userId) ? ids.filter((i) => i !== userId) : [...ids, userId],
    );
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (retryable) return retry();
    return submit({
      description,
      amount,
      payerId,
      spentOn: spentOn || new Date().toLocaleDateString("en-CA"),
      participantIds,
      splitType,
      ...(splitType === "exact"
        ? { shares: participantIds.map((userId) => ({ userId, amount: shares[userId] ?? "" })) }
        : {}),
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded border p-4">
      <h2 className="font-medium">Add expense</h2>
      <fieldset disabled={locked} className="space-y-3">
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description"
          required
          className="w-full rounded border p-2"
        />
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount"
          inputMode="decimal"
          required
          className="w-full rounded border p-2"
        />
        <select
          value={payerId}
          onChange={(e) => setPayerId(e.target.value)}
          className="w-full rounded border p-2"
        >
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {memberName(m)} paid
            </option>
          ))}
        </select>
        <input
          type="date"
          value={spentOn}
          onChange={(e) => setSpentOn(e.target.value)}
          className="w-full rounded border p-2"
        />
        <select
          value={splitType}
          onChange={(e) => setSplitType(e.target.value as "equal" | "exact")}
          className="w-full rounded border p-2"
        >
          <option value="equal">Split equally</option>
          <option value="exact">Exact amounts</option>
        </select>
        <ul className="space-y-1">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={participantIds.includes(m.userId)}
                  onChange={() => toggle(m.userId)}
                />
                {memberName(m)}
              </label>
              {splitType === "exact" && participantIds.includes(m.userId) && (
                <input
                  value={shares[m.userId] ?? ""}
                  onChange={(e) => setShares((s) => ({ ...s, [m.userId]: e.target.value }))}
                  placeholder="Share"
                  inputMode="decimal"
                  className="w-28 rounded border p-1"
                />
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-black px-4 py-2 text-white disabled:opacity-50"
        >
          {submitting ? "Adding..." : retryable ? "Retry" : "Add expense"}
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
