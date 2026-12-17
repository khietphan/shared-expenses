-- nexxo-fp: a9f613d5
ALTER TABLE "expense_shares" DROP CONSTRAINT "expense_shares_amount_check";--> statement-breakpoint
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_amount_check";--> statement-breakpoint
ALTER TABLE "settlements" DROP CONSTRAINT "settlements_amount_check";--> statement-breakpoint
ALTER TABLE "expense_shares" ADD CONSTRAINT "expense_shares_amount_check" CHECK ("expense_shares"."amount" >= 0 AND "expense_shares"."amount" <= 9007199254740991);--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_check" CHECK ("expenses"."amount" > 0 AND "expenses"."amount" <= 9007199254740991);--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_amount_check" CHECK ("settlements"."amount" > 0 AND "settlements"."amount" <= 9007199254740991);