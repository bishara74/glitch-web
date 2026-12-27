/** A statement that adds a bare booking that staff approved, for tests of the tables around it. It takes no station. */
export const bookingRow = (id: string, profile?: string) => `
  insert into public.bookings
    (id, code, profile_id, customer_name, customer_phone, device, station_ids, starts_at, ends_at,
     idempotency_key, status, request_expires_at, decided_at)
  values ('${id}', private.new_booking_code(), ${profile ? `'${profile}'` : "null"}, 'Lina',
    '+970591234567', 'pc', '{pc-01}', '2030-01-01 18:00+00', '2030-01-01 20:00+00',
    gen_random_uuid(), 'pending_sync', now() + interval '30 minutes', now())`;
