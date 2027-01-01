-- Before staff overrides, a successful booking always held a slot.
ALTER TABLE reservations ADD COLUMN slot_claimed INTEGER NOT NULL DEFAULT 1
  CHECK (slot_claimed IN (0, 1));

UPDATE reservations SET slot_claimed = 0
WHERE NOT EXISTS (
  SELECT 1 FROM reservation_slots s
  WHERE s.restaurant_id = reservations.restaurant_id
    AND s.date = reservations.reservation_date
    AND s.time_slot = reservations.reservation_time
);
