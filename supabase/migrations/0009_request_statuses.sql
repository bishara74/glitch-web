-- Booking approval, 1 of 2. Postgres can't use a new enum value in the transaction that adds it, so
-- the rest is in 0010_booking_requests.sql.
alter type public.booking_status add value 'requested' before 'pending_sync';
alter type public.booking_status add value 'refused';
alter type public.booking_status add value 'expired';
