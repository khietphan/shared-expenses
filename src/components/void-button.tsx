// nexxo-fp: 852a579b
"use client";

import { useIdempotentSubmit } from "./use-idempotent-submit";

export function VoidButton({
  groupId,
  type,
  id,
}: {
  groupId: string;
  type: "expense" | "settlement";
  id: string;
}) {
  const { submit, retry, retryable, submitting, error } = useIdempotentSubmit(
    `/api/groups/${groupId}/voids`,
  );

  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-sm text-red-700">{error}</span>}
      <button
        type="button"
        onClick={() => (retryable ? retry() : submit({ type, id }))}
        disabled={submitting}
        className="rounded border px-2 py-1 text-sm disabled:opacity-50"
      >
        {submitting ? "Voiding..." : retryable ? "Retry" : "Void"}
      </button>
    </span>
  );
}
