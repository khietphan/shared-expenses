// nexxo-fp: 1ee58cb7
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, type Db } from "@/db/client";
import { auditEvents, expenseShares, expenses, settlements, voids } from "@/db/schema";
import { POST as postExpense } from "@/app/api/groups/[id]/expenses/route";
import { POST as postSettlement } from "@/app/api/groups/[id]/settlements/route";
import { POST as postVoid } from "@/app/api/groups/[id]/voids/route";
import { getGroupView } from "@/server/ledger";
import { apiRequest, createGroupWithMembers, createSession, createUser } from "./helpers";

const db = getDb();

type Handler = typeof postExpense;
const send = (
  handler: Handler,
  kind: "expenses" | "settlements" | "voids",
  groupId: string,
  token: string,
  body: unknown,
  key: string = randomUUID(),
) =>
  handler(
    apiRequest(`/api/groups/${groupId}/${kind}`, { body, token, idempotencyKey: key }),
    { params: Promise.resolve({ id: groupId }) },
  );

const addExpense = (groupId: string, token: string, body: unknown, key?: string) =>
  send(postExpense, "expenses", groupId, token, body, key);
const addSettlement = (groupId: string, token: string, body: unknown) =>
  send(postSettlement, "settlements", groupId, token, body);
const addVoid = (groupId: string, token: string, body: unknown, key?: string) =>
  send(postVoid, "voids", groupId, token, body, key);

const expenseBody = (payerId: string, participantIds: string[], extra: object = {}) => ({
  description: "Dinner",
  amount: "1.00",
  payerId,
  spentOn: "2026-01-15",
  participantIds,
  splitType: "equal",
  ...extra,
});

async function setup(n = 3) {
  const { groupId, userIds } = await createGroupWithMembers(n);
  const ids = [...userIds].sort();
  const token = await createSession(userIds[0]);
  return { groupId, ids, token };
}

const countRows = async (table: typeof expenses | typeof voids, groupId: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(table)
    .where(eq(table.groupId, groupId));
  return r.c;
};

const auditCount = async (groupId: string, type: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(auditEvents)
    .where(and(eq(auditEvents.groupId, groupId), eq(auditEvents.type, type)));
  return r.c;
};

describe("expenses", () => {
  it("assigns equal-split remainder in ascending userId order", async () => {
    const { groupId, ids, token } = await setup();
    const res = await addExpense(groupId, token, expenseBody(ids[2], [ids[2], ids[0], ids[1]]));
    expect(res.status).toBe(201);
    const rows = await db
      .select()
      .from(expenseShares)
      .where(eq(expenseShares.groupId, groupId));
    const byUser = Object.fromEntries(rows.map((r) => [r.userId, Number(r.amount)]));
    expect(byUser).toEqual({ [ids[0]]: 34, [ids[1]]: 33, [ids[2]]: 33 });
  });

  it("accepts a valid exact split", async () => {
    const { groupId, ids, token } = await setup();
    const res = await addExpense(
      groupId,
      token,
      expenseBody(ids[0], [ids[0], ids[1]], {
        splitType: "exact",
        shares: [
          { userId: ids[0], amount: "0.70" },
          { userId: ids[1], amount: "0.30" },
        ],
      }),
    );
    expect(res.status).toBe(201);
    expect(await countRows(expenses, groupId)).toBe(1);
  });

  it.each([
    ["sum mismatch", [["a", "0.50"], ["b", "0.40"]]],
    ["zero share", [["a", "1.00"], ["b", "0"]]],
    ["missing participant share", [["a", "1.00"]]],
  ] as const)("rejects exact split with %s", async (_name, spec) => {
    const { groupId, ids, token } = await setup();
    const pick = { a: ids[0], b: ids[1] };
    const res = await addExpense(
      groupId,
      token,
      expenseBody(ids[0], [ids[0], ids[1]], {
        splitType: "exact",
        shares: spec.map(([who, amount]) => ({ userId: pick[who], amount })),
      }),
    );
    expect(res.status).toBe(400);
    expect(await countRows(expenses, groupId)).toBe(0);
  });

  it("rejects a non-member payer", async () => {
    const { groupId, ids, token } = await setup(2);
    const outsider = await createUser();
    const res = await addExpense(groupId, token, expenseBody(outsider.id, ids));
    expect(res.status).toBe(400);
    expect(await countRows(expenses, groupId)).toBe(0);
  });

  it("rejects more than 100 participants with 400", async () => {
    const { groupId, ids, token } = await setup(2);
    const many = Array.from({ length: 101 }, () => randomUUID());
    const res = await addExpense(groupId, token, expenseBody(ids[0], many));
    expect(res.status).toBe(400);
    expect(await countRows(expenses, groupId)).toBe(0);
  });

  it("rejects an impossible calendar date with 400", async () => {
    const { groupId, ids, token } = await setup(2);
    const res = await addExpense(groupId, token, expenseBody(ids[0], ids, { spentOn: "2026-02-30" }));
    expect(res.status).toBe(400);
    expect(await countRows(expenses, groupId)).toBe(0);
  });

  it("lowercases uppercase payer and participant ids", async () => {
    const { groupId, ids, token } = await setup(2);
    const res = await addExpense(
      groupId,
      token,
      expenseBody(ids[0].toUpperCase(), ids.map((i) => i.toUpperCase())),
    );
    expect(res.status).toBe(201);
    const [exp] = await db.select().from(expenses).where(eq(expenses.groupId, groupId));
    const shares = await db.select().from(expenseShares).where(eq(expenseShares.groupId, groupId));
    expect(exp.payerId).toBe(ids[0]);
    expect(shares.map((r) => r.userId).sort()).toEqual(ids);
  });

  it("creates one expense for parallel same-key requests", async () => {
    const { groupId, ids, token } = await setup();
    const key = randomUUID();
    const body = expenseBody(ids[0], ids);
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => addExpense(groupId, token, body, key)),
    );
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(await countRows(expenses, groupId)).toBe(1);
    expect(await auditCount(groupId, "expense.created")).toBe(1);
  });
});

describe("settlements", () => {
  it("rejects settlement to self", async () => {
    const { groupId, ids, token } = await setup(2);
    const res = await addSettlement(groupId, token, {
      fromUserId: ids[0],
      toUserId: ids[0],
      amount: "1.00",
    });
    expect(res.status).toBe(400);
    expect(await auditCount(groupId, "settlement.created")).toBe(0);
  });

  it("writes one audit event per settlement", async () => {
    const { groupId, ids, token } = await setup(2);
    const res = await addSettlement(groupId, token, {
      fromUserId: ids[0],
      toUserId: ids[1],
      amount: "1.00",
    });
    expect(res.status).toBe(201);
    const [row] = await db.select().from(settlements).where(eq(settlements.groupId, groupId));
    expect(Number(row.amount)).toBe(100);
    expect(await auditCount(groupId, "settlement.created")).toBe(1);
  });
});

describe("voids", () => {
  it("returns 404 for a record from another group", async () => {
    const a = await setup(2);
    const b = await setup(2);
    const created = await addExpense(b.groupId, b.token, expenseBody(b.ids[0], b.ids));
    const { id } = await created.json();
    const res = await addVoid(a.groupId, a.token, { type: "expense", id });
    expect(res.status).toBe(404);
    expect(await countRows(voids, a.groupId)).toBe(0);
    expect(await countRows(voids, b.groupId)).toBe(0);
  });

  it("allows only one of parallel voids with different keys", async () => {
    const { groupId, ids, token } = await setup();
    const { id } = await (await addExpense(groupId, token, expenseBody(ids[0], ids))).json();
    const responses = await Promise.all([
      addVoid(groupId, token, { type: "expense", id }),
      addVoid(groupId, token, { type: "expense", id }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countRows(voids, groupId)).toBe(1);
    expect(await auditCount(groupId, "expense.voided")).toBe(1);
  });

  it("replays the original response on same-key retry", async () => {
    const { groupId, ids, token } = await setup();
    const { id } = await (await addExpense(groupId, token, expenseBody(ids[0], ids))).json();
    const key = randomUUID();
    const first = await addVoid(groupId, token, { type: "expense", id }, key);
    const retry = await addVoid(groupId, token, { type: "expense", id }, key);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(await retry.json()).toEqual(await first.json());
    expect(await countRows(voids, groupId)).toBe(1);
  });
});

describe("getGroupView", () => {
  it("reflects expenses, settlements and a void in balances, plan and activity", async () => {
    const { groupId, ids, token } = await setup();
    const [a, b, c] = ids;
    const e1 = await (await addExpense(groupId, token, expenseBody(a, ids, { amount: "3.00" }))).json();
    const e2 = await (await addExpense(groupId, token, expenseBody(b, ids))).json();
    const s = await (
      await addSettlement(groupId, token, { fromUserId: c, toUserId: a, amount: "0.50" })
    ).json();

    const before = await getGroupView(db, groupId);
    expect(before.balances).toEqual({ [a]: 116, [b]: -33, [c]: -83 });

    const v = await addVoid(groupId, token, { type: "expense", id: e2.id });
    expect(v.status).toBe(201);

    const view = await getGroupView(db, groupId);
    expect(view.balances).toEqual({ [a]: 150, [b]: -100, [c]: -50 });
    expect(view.plan).toEqual([
      { fromUserId: b, toUserId: a, amount: 100 },
      { fromUserId: c, toUserId: a, amount: 50 },
    ]);
    expect(Object.fromEntries(view.expenses.map((e) => [e.id, e.voided]))).toEqual({
      [e1.id]: false,
      [e2.id]: true,
    });
    expect(view.settlements.map((x) => [x.id, x.voided])).toEqual([[s.id, false]]);
    expect(view.activity.map((x) => x.type)).toEqual([
      "expense.voided",
      "settlement.created",
      "expense.created",
      "expense.created",
    ]);
    const activityIds = view.activity.map((x) => x.id);
    expect(activityIds).toEqual([...activityIds].sort((x, y) => y - x));
  });

  it("reads from one snapshot when a void commits mid-read", async () => {
    const { groupId, ids, token } = await setup(2);
    const [a, b] = ids;
    const { id } = await (await addExpense(groupId, token, expenseBody(a, ids))).json();

    // Only `transaction` is exposed: reads outside the snapshot would throw.
    const conn = {
      transaction: (cb: Parameters<Db["transaction"]>[0], config: unknown) => {
        expect(config).toEqual({ isolationLevel: "repeatable read", accessMode: "read only" });
        return db.transaction(async (tx) => {
          await tx.execute(sql`select 1`);
          await db.insert(voids).values({ groupId, expenseId: id, voidedBy: a });
          return cb(tx);
        }, { isolationLevel: "repeatable read", accessMode: "read only" });
      },
    } as unknown as Db;

    const view = await getGroupView(conn, groupId);
    expect(view.expenses.map((e) => e.voided)).toEqual([false]);
    expect(view.balances).toEqual({ [a]: 50, [b]: -50 });
    expect((await getGroupView(db, groupId)).expenses.map((e) => e.voided)).toEqual([true]);
  });

  it("writes exactly one audit event per record", async () => {
    const { groupId, ids, token } = await setup(2);
    const { id } = await (await addExpense(groupId, token, expenseBody(ids[0], ids))).json();
    await addVoid(groupId, token, { type: "expense", id });
    expect(await auditCount(groupId, "expense.created")).toBe(1);
    expect(await auditCount(groupId, "expense.voided")).toBe(1);
  });
});
