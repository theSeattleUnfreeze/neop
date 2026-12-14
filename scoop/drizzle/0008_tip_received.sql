ALTER TABLE script_tip_state ADD COLUMN IF NOT EXISTS received_height INTEGER;
ALTER TABLE script_tip_state ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;

-- Unspent rows already store the funding block in confirmed_*.
UPDATE script_tip_state
SET received_height = confirmed_height,
    received_at = confirmed_at
WHERE status = 'unspent'
  AND received_at IS NULL
  AND confirmed_at IS NOT NULL;
