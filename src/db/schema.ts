// nexxo-fp: 312bf160
import { sql } from "drizzle-orm";
import {
  bigserial,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { money } from "./money-type";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  createdAt: createdAt(),
});

export const loginRequests = pgTable(
  "login_requests",
  {
    id: id(),
    email: text("email").notNull(),
    ip: text("ip").notNull(),
    codeHmac: text("code_hmac").notNull(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: createdAt(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
  },
  (t) => [
    index("login_requests_email_created_at_idx").on(t.email, t.createdAt),
    index("login_requests_ip_created_at_idx").on(t.ip, t.createdAt),
  ],
);

export const loginFailures = pgTable(
  "login_failures",
  {
    id: id(),
    email: text("email").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("login_failures_email_created_at_idx").on(t.email, t.createdAt)],
);

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const groups = pgTable(
  "groups",
  {
    id: id(),
    name: text("name").notNull(),
    currency: text("currency").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "groups_currency_check",
      sql`${t.currency} IN ('USD','EUR','GBP','JPY','VND')`,
    ),
  ],
);

export const members = pgTable(
  "members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

export const invites = pgTable("invites", {
  id: id(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => groups.id),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id),
    payerId: uuid("payer_id").notNull(),
    description: text("description").notNull(),
    amount: money("amount").notNull(),
    spentOn: date("spent_on").notNull(),
    splitType: text("split_type").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("expenses_group_id_id_unique").on(t.groupId, t.id),
    foreignKey({
      name: "expenses_group_id_payer_id_members_fk",
      columns: [t.groupId, t.payerId],
      foreignColumns: [members.groupId, members.userId],
    }),
    check(
      "expenses_amount_check",
      sql`${t.amount} > 0 AND ${t.amount} <= 9007199254740991`,
    ),
    check("expenses_split_type_check", sql`${t.splitType} IN ('equal','exact')`),
  ],
);

export const expenseShares = pgTable(
  "expense_shares",
  {
    expenseId: uuid("expense_id").notNull(),
    groupId: uuid("group_id").notNull(),
    userId: uuid("user_id").notNull(),
    amount: money("amount").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.expenseId, t.userId] }),
    foreignKey({
      name: "expense_shares_group_id_expense_id_expenses_fk",
      columns: [t.groupId, t.expenseId],
      foreignColumns: [expenses.groupId, expenses.id],
    }),
    foreignKey({
      name: "expense_shares_group_id_user_id_members_fk",
      columns: [t.groupId, t.userId],
      foreignColumns: [members.groupId, members.userId],
    }),
    check(
      "expense_shares_amount_check",
      sql`${t.amount} >= 0 AND ${t.amount} <= 9007199254740991`,
    ),
  ],
);

export const settlements = pgTable(
  "settlements",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id),
    fromUser: uuid("from_user").notNull(),
    toUser: uuid("to_user").notNull(),
    amount: money("amount").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("settlements_group_id_id_unique").on(t.groupId, t.id),
    foreignKey({
      name: "settlements_group_id_from_user_members_fk",
      columns: [t.groupId, t.fromUser],
      foreignColumns: [members.groupId, members.userId],
    }),
    foreignKey({
      name: "settlements_group_id_to_user_members_fk",
      columns: [t.groupId, t.toUser],
      foreignColumns: [members.groupId, members.userId],
    }),
    check(
      "settlements_amount_check",
      sql`${t.amount} > 0 AND ${t.amount} <= 9007199254740991`,
    ),
    check("settlements_parties_check", sql`${t.fromUser} <> ${t.toUser}`),
  ],
);

export const voids = pgTable(
  "voids",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id),
    expenseId: uuid("expense_id"),
    settlementId: uuid("settlement_id"),
    voidedBy: uuid("voided_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "voids_target_check",
      sql`num_nonnulls(${t.expenseId}, ${t.settlementId}) = 1`,
    ),
    unique("voids_expense_id_unique").on(t.expenseId),
    unique("voids_settlement_id_unique").on(t.settlementId),
    foreignKey({
      name: "voids_group_id_expense_id_expenses_fk",
      columns: [t.groupId, t.expenseId],
      foreignColumns: [expenses.groupId, expenses.id],
    }),
    foreignKey({
      name: "voids_group_id_settlement_id_settlements_fk",
      columns: [t.groupId, t.settlementId],
      foreignColumns: [settlements.groupId, settlements.id],
    }),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_events_group_id_id_idx").on(t.groupId, t.id.desc())],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    endpoint: text("endpoint").notNull(),
    key: uuid("key").notNull(),
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.endpoint, t.key] })],
);
