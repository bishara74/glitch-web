/**
 * The booking rules a customer meets, from `settings_public`. The browser uses them to show what can
 * be picked and the server to check what was, so both read the same values.
 */
export type BookingRules = {
  /** `min_booking_minutes` */
  minMinutes: number;
  /** `max_booking_minutes` */
  maxMinutes: number;
  /** `slot_step_minutes`: between two start times, and between two lengths. */
  stepMinutes: number;
  /** `booking_horizon_days`: today is the first. */
  horizonDays: number;
  /** `lead_time_minutes`: a start must be at least this far away. */
  leadMinutes: number;
  /** `walkin_buffer_minutes`: a station in use now is not free for a start within this time. */
  walkinBufferMinutes: number;
  /** `max_stations_per_booking` */
  maxStations: number;
  /** `booking_enabled`: the switch for online booking. The times are the same without it. */
  bookingEnabled: boolean;
};

/** The public rules include a separate duration and step for the racing seat. */
export type DeviceBookingRules = BookingRules & {
  raceMinMinutes: number;
  raceMaxMinutes: number;
  raceStepMinutes: number;
};

/** Select the rules before calculating starts or lengths, using the same slot logic for every seat. */
export function rulesFor(rules: DeviceBookingRules, device: "pc" | "ps5" | "race"): BookingRules {
  if (device !== "race") return rules;
  return {
    ...rules,
    minMinutes: rules.raceMinMinutes,
    maxMinutes: rules.raceMaxMinutes,
    stepMinutes: rules.raceStepMinutes,
  };
}
