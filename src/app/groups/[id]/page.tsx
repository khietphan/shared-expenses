// nexxo-fp: 83303797
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ExpenseForm } from "@/components/expense-form";
import { InviteLinkButton } from "@/components/invite-link-button";
import { VoidButton } from "@/components/void-button";
import { getDb } from "@/db/client";
import { groups } from "@/db/schema";
import { formatAmount, type Currency } from "@/domain/money";
import { requireUser } from "@/server/auth/require-user";
import { NotFound } from "@/server/http/errors";
import { getGroupView } from "@/server/ledger";
import { requireMember } from "@/server/membership";
import { SettlementSection } from "./settlement-section";

type View = Awaited<ReturnType<typeof getGroupView>>;

function Voided() {
  return <span className="ml-2 rounded bg-gray-200 px-1 text-xs text-gray-700">voided</span>;
}

function describeEvent(e: View["activity"][number], name: (id: string) => string, fmt: (n: number) => string) {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const actor = name(e.actorId);
  switch (e.type) {
    case "expense.created":
      return `${actor} added expense "${String(p.description)}" (${fmt(Number(p.amount))})`;
    case "settlement.created":
      return `${actor} recorded a payment from ${name(String(p.fromUser))} to ${name(String(p.toUser))} (${fmt(Number(p.amount))})`;
    case "expense.voided":
      return `${actor} voided an expense`;
    case "settlement.voided":
      return `${actor} voided a payment`;
    default:
      return `${actor}: ${e.type}`;
  }
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/groups/${id}`);
  const db = getDb();
  try {
    await requireMember(db, id, user.id);
  } catch (err) {
    if (err instanceof NotFound) notFound();
    throw err;
  }

  const [[group], view] = await Promise.all([
    db.select().from(groups).where(eq(groups.id, id)).limit(1),
    getGroupView(db, id),
  ]);
  if (!group) notFound();

  const currency = group.currency as Currency;
  const fmt = (n: number) => `${formatAmount(n, currency)} ${currency}`;
  const name = (userId: string) => {
    const m = view.members.find((x) => x.userId === userId);
    return m ? (m.displayName ?? m.email) : "Unknown";
  };

  return (
    <main className="mx-auto max-w-xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">{group.name}</h1>

      <section className="space-y-2">
        <h2 className="font-medium">Balances</h2>
        <ul className="divide-y rounded border">
          {view.members.map((m) => {
            const b = view.balances[m.userId] ?? 0;
            return (
              <li key={m.userId} className="flex justify-between p-3">
                <span>{name(m.userId)}</span>
                <span className={b > 0 ? "text-green-700" : b < 0 ? "text-red-700" : "text-gray-600"}>
                  {b === 0 ? "settled up" : b > 0 ? `is owed ${fmt(b)}` : `owes ${fmt(-b)}`}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <SettlementSection
        groupId={id}
        members={view.members}
        currency={currency}
        plan={view.plan.map((p) => ({
          fromUserId: p.fromUserId,
          toUserId: p.toUserId,
          amountText: formatAmount(p.amount, currency),
        }))}
      />

      <ExpenseForm groupId={id} members={view.members} />

      <section className="space-y-2">
        <h2 className="font-medium">Expenses</h2>
        {view.expenses.length === 0 ? (
          <p className="text-gray-600">No expenses yet.</p>
        ) : (
          <ul className="divide-y rounded border">
            {view.expenses.map((e) => (
              <li key={e.id} className="space-y-1 p-3">
                <div className="flex items-center justify-between">
                  <span className={e.voided ? "text-gray-500 line-through" : ""}>
                    {e.description} - {fmt(e.amount)}
                    {e.voided && <Voided />}
                  </span>
                  {!e.voided && <VoidButton groupId={id} type="expense" id={e.id} />}
                </div>
                <p className="text-sm text-gray-600">
                  Paid by {name(e.payerId)} on {String(e.spentOn)} ({e.splitType})
                </p>
                <ul className="text-sm text-gray-600">
                  {e.shares.map((s) => (
                    <li key={s.userId}>
                      {name(s.userId)}: {fmt(s.amount)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Payments</h2>
        {view.settlements.length === 0 ? (
          <p className="text-gray-600">No payments yet.</p>
        ) : (
          <ul className="divide-y rounded border">
            {view.settlements.map((s) => (
              <li key={s.id} className="flex items-center justify-between p-3">
                <span className={s.voided ? "text-gray-500 line-through" : ""}>
                  {name(s.fromUser)} paid {name(s.toUser)} {fmt(s.amount)}
                  {s.voided && <Voided />}
                </span>
                {!s.voided && <VoidButton groupId={id} type="settlement" id={s.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Activity</h2>
        <ul className="divide-y rounded border text-sm">
          {view.activity.map((e) => (
            <li key={e.id} className="p-3">
              {describeEvent(e, name, fmt)}
              <span className="ml-2 text-gray-500">{e.createdAt.toISOString()}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Invite</h2>
        <InviteLinkButton groupId={id} />
      </section>
    </main>
  );
}
