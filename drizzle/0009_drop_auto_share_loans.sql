-- Tagging people no longer records a debt. Remove the entries the old "They owe me their share"
-- button made (the only ones that carry an expense_id). Soft delete: clearing deleted_at on these
-- rows brings them back.
UPDATE "ledger_entries" SET "deleted_at" = now(), "updated_at" = now()
WHERE "expense_id" IS NOT NULL AND "deleted_at" IS NULL;
