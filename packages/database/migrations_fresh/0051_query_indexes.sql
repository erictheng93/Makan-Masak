CREATE INDEX IF NOT EXISTS orders_restaurant_created_idx ON orders (restaurant_id, created_at_ms);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_seat_idx ON orders (seat_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_leave_requests_restaurant_date ON leave_requests (restaurant_id, start_date, end_date);
--> statement-breakpoint
-- Each lookup is already covered by a single-column UNIQUE index.
DROP INDEX IF EXISTS tables_qr_code_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS seats_qr_code_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS sessions_token_idx;
