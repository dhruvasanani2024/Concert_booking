CREATE SCHEMA IF NOT EXISTS concert_demo;
CREATE TABLE IF NOT EXISTS concert_demo.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  salt text NOT NULL,
  digest bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS concert_demo.bookings (
  id uuid PRIMARY KEY,
  owner_hash text NOT NULL,
  request_key text NOT NULL,
  section integer NOT NULL CHECK (section BETWEEN 1 AND 500),
  seats integer[] NOT NULL,
  total integer NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL CONSTRAINT booking_lifecycle CHECK (status IN ('HELD','PAYMENT_PENDING','EXPIRED','SOLD','DECLINED','RELEASED')),
  receipt uuid UNIQUE,
  UNIQUE(owner_hash, request_key)
);
-- Upgrade existing demo installations without losing bookings.
ALTER TABLE concert_demo.bookings ADD COLUMN IF NOT EXISTS resolve_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_result text CHECK (payment_result IN ('SOLD','DECLINED'));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='concert_demo.bookings'::regclass AND conname='booking_lifecycle') THEN
    ALTER TABLE concert_demo.bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
    ALTER TABLE concert_demo.bookings ADD CONSTRAINT booking_lifecycle
      CHECK (status IN ('HELD','PAYMENT_PENDING','EXPIRED','SOLD','DECLINED','RELEASED'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS account_history ON concert_demo.bookings(owner_hash,expires_at DESC);
CREATE INDEX IF NOT EXISTS pending_payments ON concert_demo.bookings(resolve_at)
  WHERE status='PAYMENT_PENDING';
CREATE INDEX IF NOT EXISTS active_sections_v2 ON concert_demo.bookings(section)
  WHERE status IN ('HELD','SOLD','PAYMENT_PENDING');
CREATE INDEX IF NOT EXISTS deadlines ON concert_demo.bookings(expires_at) WHERE status='HELD';

-- Reserve and checkout use the same section lock. Background workers
-- only resolve existing rows using conditional updates.
CREATE OR REPLACE FUNCTION concert_demo.reserve(
  who text, req text, area integer, requested integer[], amount integer, ttl integer
) RETURNS concert_demo.bookings LANGUAGE plpgsql AS $$
DECLARE
  b concert_demo.bookings;
  instant timestamptz;
  conflicts json;
BEGIN
  IF area NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid section'; END IF;
  PERFORM pg_advisory_xact_lock(71210, hashtext(who || req));
  PERFORM pg_advisory_xact_lock(71211, area);
  instant := clock_timestamp();
  SELECT * INTO b FROM concert_demo.bookings WHERE owner_hash=who AND request_key=req;
  IF FOUND THEN
    IF b.section<>area OR b.seats<>requested THEN
      RAISE EXCEPTION 'Key already used for another selection';
    END IF;
    RETURN b;
  END IF;
  SELECT json_agg(json_build_object('seat', n, 'status', status) ORDER BY n)
    INTO conflicts FROM concert_demo.bookings
    CROSS JOIN LATERAL unnest(seats) AS items(n)
    WHERE section=area AND seats && requested AND n=ANY(requested)
    AND (status IN ('SOLD','PAYMENT_PENDING') OR (status='HELD' AND expires_at>instant));
  IF conflicts IS NOT NULL THEN
    RAISE EXCEPTION 'Seats unavailable' USING ERRCODE='P4100', DETAIL=conflicts::text;
  END IF;
  INSERT INTO concert_demo.bookings (id,owner_hash,request_key,section,seats,total,expires_at,status,receipt) VALUES
    (gen_random_uuid(),who,req,area,requested,amount,instant+ttl*interval '1 millisecond','HELD',null)
    RETURNING * INTO b;
  RETURN b;
END $$;

CREATE OR REPLACE FUNCTION concert_demo.finish(who text, bid uuid, target text)
RETURNS concert_demo.bookings LANGUAGE plpgsql AS $$
DECLARE
  b concert_demo.bookings;
  area integer;
BEGIN
  SELECT * INTO b FROM concert_demo.bookings WHERE id=bid AND owner_hash=who;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Status polling needs only a snapshot. Mutations must re-read after locking.
  IF target IS NULL THEN RETURN b; END IF;
  area := b.section;
  PERFORM pg_advisory_xact_lock(71211, area);
  SELECT * INTO b FROM concert_demo.bookings WHERE id=bid FOR UPDATE;
  IF target=b.status THEN RETURN b; END IF;
  IF b.status='PAYMENT_PENDING' AND target=b.payment_result THEN RETURN b; END IF;
  IF b.status='HELD' AND b.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'Booking is EXPIRED';
  END IF;
  IF b.status<>'HELD' THEN RAISE EXCEPTION 'Booking is %', b.status; END IF;
  IF target='RELEASED' THEN
    UPDATE concert_demo.bookings SET status='RELEASED' WHERE id=bid RETURNING * INTO b;
  ELSIF target IN ('SOLD','DECLINED') THEN
    -- Persist the simulated provider result so a restart cannot lose it.
    UPDATE concert_demo.bookings SET status='PAYMENT_PENDING',
      payment_result=target, resolve_at=clock_timestamp()+interval '3 seconds'
      WHERE id=bid RETURNING * INTO b;
  ELSE
    RAISE EXCEPTION 'Invalid transition';
  END IF;
  RETURN b;
END $$;
