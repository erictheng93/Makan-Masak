-- The register whose drawer an orders-page or cancellation refund was booked
-- to, which can differ from the one that took the payment.
--
-- NULL when no open shift took the refund, and on every row written before
-- this column: reports then fall back to the register on the payment.
-- ALTER TABLE ADD COLUMN keeps a STRICT table STRICT; no recreation.
ALTER TABLE `refund_transactions`
  ADD COLUMN `register_id` TEXT REFERENCES `cash_registers`(`id`) ON DELETE SET NULL;
