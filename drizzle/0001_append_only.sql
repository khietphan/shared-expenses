-- nexxo-fp: 8c250923
CREATE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER expenses_append_only_row BEFORE UPDATE OR DELETE ON "expenses" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER expenses_append_only_truncate BEFORE TRUNCATE ON "expenses" FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER expense_shares_append_only_row BEFORE UPDATE OR DELETE ON "expense_shares" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER expense_shares_append_only_truncate BEFORE TRUNCATE ON "expense_shares" FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER settlements_append_only_row BEFORE UPDATE OR DELETE ON "settlements" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER settlements_append_only_truncate BEFORE TRUNCATE ON "settlements" FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER voids_append_only_row BEFORE UPDATE OR DELETE ON "voids" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER voids_append_only_truncate BEFORE TRUNCATE ON "voids" FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER audit_events_append_only_row BEFORE UPDATE OR DELETE ON "audit_events" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER audit_events_append_only_truncate BEFORE TRUNCATE ON "audit_events" FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER groups_append_only_row BEFORE UPDATE OR DELETE ON "groups" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
