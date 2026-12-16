// nexxo-fp: 0a4fad44
import Link from "next/link";
import { CreateGroupForm } from "@/components/create-group-form";
import { getDb } from "@/db/client";
import { formatAmount, type Currency } from "@/domain/money";
import { requireUser } from "@/server/auth/require-user";
import { listGroupsWithBalance } from "@/server/groups";

function balanceLabel(balance: number, currency: string): string {
  if (balance === 0) return "settled up";
  const amount = `${formatAmount(Math.abs(balance), currency as Currency)} ${currency}`;
  return balance > 0 ? `you are owed ${amount}` : `you owe ${amount}`;
}

export default async function Home() {
  const user = await requireUser("/");
  const groups = await listGroupsWithBalance(getDb(), user.id);

  return (
    <main className="mx-auto max-w-xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">Your groups</h1>
      {groups.length === 0 ? (
        <p className="text-gray-600">No groups yet. Create one below.</p>
      ) : (
        <ul className="divide-y rounded border">
          {groups.map((g) => (
            <li key={g.id}>
              <Link href={`/groups/${g.id}`} className="flex justify-between p-3 hover:bg-gray-50">
                <span>{g.name}</span>
                <span
                  className={
                    g.balance > 0 ? "text-green-700" : g.balance < 0 ? "text-red-700" : "text-gray-600"
                  }
                >
                  {balanceLabel(g.balance, g.currency)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <CreateGroupForm />
    </main>
  );
}
