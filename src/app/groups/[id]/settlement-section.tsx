// nexxo-fp: 982548fc
"use client";

import { useCallback, useState } from "react";
import {
  memberName,
  SettlementForm,
  type Member,
  type SettlementPrefill,
} from "@/components/settlement-form";

export type PlanRow = { fromUserId: string; toUserId: string; amountText: string };

export function SettlementSection({
  groupId,
  members,
  plan,
  currency,
}: {
  groupId: string;
  members: Member[];
  plan: PlanRow[];
  currency: string;
}) {
  const [prefill, setPrefill] = useState<{ nonce: number; value?: SettlementPrefill }>({ nonce: 0 });
  const [locked, setLocked] = useState(false);
  const onRetryableChange = useCallback((v: boolean) => setLocked(v), []);
  const name = (id: string) => {
    const m = members.find((x) => x.userId === id);
    return m ? memberName(m) : id;
  };

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="font-medium">Suggested payments</h2>
        {plan.length === 0 ? (
          <p className="text-gray-600">All settled up.</p>
        ) : (
          <ul className="divide-y rounded border">
            {plan.map((p) => (
              <li
                key={`${p.fromUserId}-${p.toUserId}`}
                className="flex items-center justify-between p-3"
              >
                <span>
                  {name(p.fromUserId)} pays {name(p.toUserId)} {p.amountText} {currency}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPrefill((s) => ({
                      nonce: s.nonce + 1,
                      value: {
                        fromUserId: p.fromUserId,
                        toUserId: p.toUserId,
                        amount: p.amountText,
                      },
                    }))
                  }
                  disabled={locked}
                  className="rounded border px-2 py-1 text-sm disabled:opacity-50"
                >
                  Record this payment
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <SettlementForm
        key={prefill.nonce}
        groupId={groupId}
        members={members}
        prefill={prefill.value}
        onRetryableChange={onRetryableChange}
      />
    </div>
  );
}
