ALTER TABLE "ledger_entries" ADD COLUMN "expense_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Link the shares recorded before this column existed. A share and its bill were written in one
-- transaction, so they carry exactly the same created_at.
UPDATE "ledger_entries" l SET "expense_id" = e."id"
FROM "expenses" e, "expense_people" ep
WHERE l."expense_id" IS NULL AND l."direction" = 'out' AND l."note" LIKE 'Share of %'
  AND e."user_id" = l."user_id" AND e."created_at" = l."created_at"
  AND ep."expense_id" = e."id" AND ep."person_id" = l."person_id";
