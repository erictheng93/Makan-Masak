-- The 0046 CHECK accepts NULL when date() cannot parse a month or day.
-- '+0 days' also normalizes overflow dates on older SQLite versions.
CREATE TRIGGER restaurant_expenses_date_guard_bu
BEFORE UPDATE OF business_date ON restaurant_expenses
WHEN date(NEW.business_date, '+0 days') IS NOT NEW.business_date
BEGIN
  SELECT RAISE(ABORT, 'restaurant_expenses.business_date must be a calendar date');
END;
--> statement-breakpoint
-- Abort if an existing ledger entry needs its date corrected by the owner.
-- Valid rows are untouched. Use this WHERE clause to find affected entries.
UPDATE restaurant_expenses SET business_date = business_date
WHERE date(business_date, '+0 days') IS NOT business_date;
--> statement-breakpoint
CREATE TRIGGER restaurant_expenses_date_guard_bi
BEFORE INSERT ON restaurant_expenses
WHEN date(NEW.business_date, '+0 days') IS NOT NEW.business_date
BEGIN
  SELECT RAISE(ABORT, 'restaurant_expenses.business_date must be a calendar date');
END;
