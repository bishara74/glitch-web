alter type private.booking_refusal add value 'request_waiting' before 'too_many_bookings';
alter type private.booking_refusal add value 'address_full' after 'too_many_bookings';
