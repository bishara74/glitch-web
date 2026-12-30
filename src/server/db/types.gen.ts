// Made by `pnpm db:types` from supabase/migrations. Do not edit.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_role: Database["public"]["Enums"]["user_role"] | null;
          after: Json | null;
          amount_ils: number | null;
          before: Json | null;
          created_at: string;
          entity: string;
          entity_id: string;
          id: number;
          ip: unknown;
          user_agent: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_role?: Database["public"]["Enums"]["user_role"] | null;
          after?: Json | null;
          amount_ils?: number | null;
          before?: Json | null;
          created_at?: string;
          entity: string;
          entity_id: string;
          id?: never;
          ip?: unknown;
          user_agent?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_role?: Database["public"]["Enums"]["user_role"] | null;
          after?: Json | null;
          amount_ils?: number | null;
          before?: Json | null;
          created_at?: string;
          entity?: string;
          entity_id?: string;
          id?: never;
          ip?: unknown;
          user_agent?: string | null;
        };
        Relationships: [];
      };
      bookings: {
        Row: {
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: Database["public"]["Enums"]["booking_canceller"] | null;
          cancelled_by_id: string | null;
          checked_in_at: string | null;
          code: string;
          confirmed_at: string | null;
          confirmed_in_ggleap: boolean;
          controllers: number | null;
          created_at: string;
          customer_name: string | null;
          customer_phone: string | null;
          decided_at: string | null;
          decided_by: string | null;
          device: Database["public"]["Enums"]["device_kind"];
          ends_at: string;
          estimated_total_ils: number | null;
          ggleap_booking_uuid: string | null;
          ggleap_misses: number;
          ggleap_missing_since: string | null;
          id: string;
          idempotency_key: string | null;
          profile_id: string | null;
          refusal_reason: Database["public"]["Enums"]["request_refusal"] | null;
          request_expires_at: string | null;
          request_hash: string | null;
          source: Database["public"]["Enums"]["booking_source"];
          starts_at: string;
          station_ids: string[];
          status: Database["public"]["Enums"]["booking_status"];
          updated_at: string;
          whole_room_zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: Database["public"]["Enums"]["booking_canceller"] | null;
          cancelled_by_id?: string | null;
          checked_in_at?: string | null;
          code: string;
          confirmed_at?: string | null;
          confirmed_in_ggleap?: boolean;
          controllers?: number | null;
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          device: Database["public"]["Enums"]["device_kind"];
          ends_at: string;
          estimated_total_ils?: number | null;
          ggleap_booking_uuid?: string | null;
          ggleap_misses?: number;
          ggleap_missing_since?: string | null;
          id?: string;
          idempotency_key?: string | null;
          profile_id?: string | null;
          refusal_reason?: Database["public"]["Enums"]["request_refusal"] | null;
          request_expires_at?: string | null;
          request_hash?: string | null;
          source?: Database["public"]["Enums"]["booking_source"];
          starts_at: string;
          station_ids: string[];
          status?: Database["public"]["Enums"]["booking_status"];
          updated_at?: string;
          whole_room_zone_id?: string | null;
        };
        Update: {
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: Database["public"]["Enums"]["booking_canceller"] | null;
          cancelled_by_id?: string | null;
          checked_in_at?: string | null;
          code?: string;
          confirmed_at?: string | null;
          confirmed_in_ggleap?: boolean;
          controllers?: number | null;
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          device?: Database["public"]["Enums"]["device_kind"];
          ends_at?: string;
          estimated_total_ils?: number | null;
          ggleap_booking_uuid?: string | null;
          ggleap_misses?: number;
          ggleap_missing_since?: string | null;
          id?: string;
          idempotency_key?: string | null;
          profile_id?: string | null;
          refusal_reason?: Database["public"]["Enums"]["request_refusal"] | null;
          request_expires_at?: string | null;
          request_hash?: string | null;
          source?: Database["public"]["Enums"]["booking_source"];
          starts_at?: string;
          station_ids?: string[];
          status?: Database["public"]["Enums"]["booking_status"];
          updated_at?: string;
          whole_room_zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_cancelled_by_id_fkey";
            columns: ["cancelled_by_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_whole_room_zone_id_fkey";
            columns: ["whole_room_zone_id"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
        ];
      };
      closures: {
        Row: {
          created_at: string;
          date: string;
          reason: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          date: string;
          reason?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          date?: string;
          reason?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      gg_bookings: {
        Row: {
          booking_id: string | null;
          created_at: string;
          device_uuids: string[];
          ends_at: string;
          has_our_code: boolean;
          metadata: NonNullable<Json>;
          raw: NonNullable<Json>;
          starts_at: string;
          state: string;
          synced_at: string;
          updated_at: string;
          user_uuid: string | null;
          uuid: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          device_uuids: string[];
          ends_at: string;
          has_our_code?: boolean;
          metadata?: NonNullable<Json>;
          raw: NonNullable<Json>;
          starts_at: string;
          state: string;
          synced_at: string;
          updated_at?: string;
          user_uuid?: string | null;
          uuid: string;
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          device_uuids?: string[];
          ends_at?: string;
          has_our_code?: boolean;
          metadata?: NonNullable<Json>;
          raw?: NonNullable<Json>;
          starts_at?: string;
          state?: string;
          synced_at?: string;
          updated_at?: string;
          user_uuid?: string | null;
          uuid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "gg_bookings_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      gg_consoles: {
        Row: {
          created_at: string;
          guests: number;
          in_use: boolean;
          name: string;
          raw: NonNullable<Json>;
          station_id: string | null;
          synced_at: string;
          updated_at: string;
          users: string[];
          uuid: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          guests: number;
          in_use: boolean;
          name: string;
          raw: NonNullable<Json>;
          station_id?: string | null;
          synced_at: string;
          updated_at?: string;
          users: string[];
          uuid: string;
        };
        Update: {
          created_at?: string;
          guests?: number;
          in_use?: boolean;
          name?: string;
          raw?: NonNullable<Json>;
          station_id?: string | null;
          synced_at?: string;
          updated_at?: string;
          users?: string[];
          uuid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "gg_consoles_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: false;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      gg_machines: {
        Row: {
          created_at: string;
          name: string;
          raw: NonNullable<Json>;
          state: string;
          station_id: string | null;
          synced_at: string;
          updated_at: string;
          user_uuid: string | null;
          uuid: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          name: string;
          raw: NonNullable<Json>;
          state: string;
          station_id?: string | null;
          synced_at: string;
          updated_at?: string;
          user_uuid?: string | null;
          uuid: string;
        };
        Update: {
          created_at?: string;
          name?: string;
          raw?: NonNullable<Json>;
          state?: string;
          station_id?: string | null;
          synced_at?: string;
          updated_at?: string;
          user_uuid?: string | null;
          uuid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "gg_machines_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: false;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      gg_sync_state: {
        Row: {
          calls_today: number;
          created_at: string;
          job: string;
          last_error: string | null;
          last_ok_at: string | null;
          last_run_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          calls_today?: number;
          created_at?: string;
          job: string;
          last_error?: string | null;
          last_ok_at?: string | null;
          last_run_at?: string | null;
          updated_at?: string;
        };
        Update: {
          calls_today?: number;
          created_at?: string;
          job?: string;
          last_error?: string | null;
          last_ok_at?: string | null;
          last_run_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ggleap_outbox: {
        Row: {
          attempts: number;
          booking_id: string;
          claim: string | null;
          claimed_until: string | null;
          create_tried: boolean;
          created_at: string;
          finished_at: string | null;
          first_attempt_at: string | null;
          give_up_at: string | null;
          id: string;
          idempotency_key: string;
          last_attempt_at: string | null;
          last_error: string | null;
          next_attempt_at: string;
          op: Database["public"]["Enums"]["outbox_op"];
          payload: NonNullable<Json>;
          profile_id: string | null;
          status: Database["public"]["Enums"]["outbox_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          booking_id: string;
          claim?: string | null;
          claimed_until?: string | null;
          create_tried?: boolean;
          created_at?: string;
          finished_at?: string | null;
          first_attempt_at?: string | null;
          give_up_at?: string | null;
          id?: string;
          idempotency_key: string;
          last_attempt_at?: string | null;
          last_error?: string | null;
          next_attempt_at: string;
          op: Database["public"]["Enums"]["outbox_op"];
          payload?: NonNullable<Json>;
          profile_id?: string | null;
          status?: Database["public"]["Enums"]["outbox_status"];
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          booking_id?: string;
          claim?: string | null;
          claimed_until?: string | null;
          create_tried?: boolean;
          created_at?: string;
          finished_at?: string | null;
          first_attempt_at?: string | null;
          give_up_at?: string | null;
          id?: string;
          idempotency_key?: string;
          last_attempt_at?: string | null;
          last_error?: string | null;
          next_attempt_at?: string;
          op?: Database["public"]["Enums"]["outbox_op"];
          payload?: NonNullable<Json>;
          profile_id?: string | null;
          status?: Database["public"]["Enums"]["outbox_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ggleap_outbox_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ggleap_outbox_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      map_status: {
        Row: {
          id: number;
          live_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          id: number;
          live_at?: string | null;
        };
        Update: {
          id?: number;
          live_at?: string | null;
        };
        Relationships: [];
      };
      opening_hours: {
        Row: {
          closed: boolean;
          closes: string;
          created_at: string;
          opens: string;
          updated_at: string;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          closed?: boolean;
          closes: string;
          created_at?: string;
          opens: string;
          updated_at?: string;
          weekday: number;
        };
        Update: {
          closed?: boolean;
          closes?: string;
          created_at?: string;
          opens?: string;
          updated_at?: string;
          weekday?: number;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          booking_paused_until: string | null;
          contact_phone_e164: string | null;
          created_at: string;
          deleted_at: string | null;
          full_name: string | null;
          ggleap_employee_uuid: string | null;
          ggleap_user_uuid: string | null;
          ggleap_username: string | null;
          id: string;
          level_id: number;
          lifetime_coins: number;
          locale: Database["public"]["Enums"]["app_locale"];
          phone_e164: string | null;
          phone_verified_at: string | null;
          role: Database["public"]["Enums"]["user_role"];
          updated_at: string;
          whatsapp_asked: boolean;
          whatsapp_e164: string | null;
          whatsapp_opt_in: boolean;
          whatsapp_opt_in_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          booking_paused_until?: string | null;
          contact_phone_e164?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          full_name?: string | null;
          ggleap_employee_uuid?: string | null;
          ggleap_user_uuid?: string | null;
          ggleap_username?: string | null;
          id: string;
          level_id?: number;
          lifetime_coins?: number;
          locale?: Database["public"]["Enums"]["app_locale"];
          phone_e164?: string | null;
          phone_verified_at?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
          whatsapp_asked?: boolean;
          whatsapp_e164?: string | null;
          whatsapp_opt_in?: boolean;
          whatsapp_opt_in_at?: string | null;
        };
        Update: {
          booking_paused_until?: string | null;
          contact_phone_e164?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          full_name?: string | null;
          ggleap_employee_uuid?: string | null;
          ggleap_user_uuid?: string | null;
          ggleap_username?: string | null;
          id?: string;
          level_id?: number;
          lifetime_coins?: number;
          locale?: Database["public"]["Enums"]["app_locale"];
          phone_e164?: string | null;
          phone_verified_at?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
          whatsapp_asked?: boolean;
          whatsapp_e164?: string | null;
          whatsapp_opt_in?: boolean;
          whatsapp_opt_in_at?: string | null;
        };
        Relationships: [];
      };
      settings: {
        Row: {
          booking_enabled: boolean;
          booking_horizon_days: number;
          cancel_cutoff_minutes: number;
          created_at: string;
          hold_minutes: number;
          id: number;
          lead_time_minutes: number;
          low_balance_threshold_ils: number;
          max_active_bookings: number;
          max_booking_minutes: number;
          max_guest_seats_per_address: number;
          max_guests_per_address: number;
          max_stations_per_booking: number;
          min_booking_minutes: number;
          no_show_minutes: number;
          push_enabled: boolean;
          push_starting_minutes_before: number;
          race_max_booking_minutes: number;
          race_min_booking_minutes: number;
          race_slot_step_minutes: number;
          reminder_minutes_before: number;
          request_minutes: number;
          show_price_estimate: boolean;
          slot_step_minutes: number;
          strike_limit: number;
          strike_pause_days: number;
          strike_window_days: number;
          strikes_enabled: boolean;
          sync_enabled: boolean;
          updated_at: string;
          utc_offset_override_minutes: number | null;
          walkin_buffer_minutes: number;
          whatsapp_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          booking_enabled?: boolean;
          booking_horizon_days?: number;
          cancel_cutoff_minutes?: number;
          created_at?: string;
          hold_minutes?: number;
          id?: number;
          lead_time_minutes?: number;
          low_balance_threshold_ils?: number;
          max_active_bookings?: number;
          max_booking_minutes?: number;
          max_guest_seats_per_address?: number;
          max_guests_per_address?: number;
          max_stations_per_booking?: number;
          min_booking_minutes?: number;
          no_show_minutes?: number;
          push_enabled?: boolean;
          push_starting_minutes_before?: number;
          race_max_booking_minutes?: number;
          race_min_booking_minutes?: number;
          race_slot_step_minutes?: number;
          reminder_minutes_before?: number;
          request_minutes?: number;
          show_price_estimate?: boolean;
          slot_step_minutes?: number;
          strike_limit?: number;
          strike_pause_days?: number;
          strike_window_days?: number;
          strikes_enabled?: boolean;
          sync_enabled?: boolean;
          updated_at?: string;
          utc_offset_override_minutes?: number | null;
          walkin_buffer_minutes?: number;
          whatsapp_enabled?: boolean;
        };
        Update: {
          booking_enabled?: boolean;
          booking_horizon_days?: number;
          cancel_cutoff_minutes?: number;
          created_at?: string;
          hold_minutes?: number;
          id?: number;
          lead_time_minutes?: number;
          low_balance_threshold_ils?: number;
          max_active_bookings?: number;
          max_booking_minutes?: number;
          max_guest_seats_per_address?: number;
          max_guests_per_address?: number;
          max_stations_per_booking?: number;
          min_booking_minutes?: number;
          no_show_minutes?: number;
          push_enabled?: boolean;
          push_starting_minutes_before?: number;
          race_max_booking_minutes?: number;
          race_min_booking_minutes?: number;
          race_slot_step_minutes?: number;
          reminder_minutes_before?: number;
          request_minutes?: number;
          show_price_estimate?: boolean;
          slot_step_minutes?: number;
          strike_limit?: number;
          strike_pause_days?: number;
          strike_window_days?: number;
          strikes_enabled?: boolean;
          sync_enabled?: boolean;
          updated_at?: string;
          utc_offset_override_minutes?: number | null;
          walkin_buffer_minutes?: number;
          whatsapp_enabled?: boolean;
        };
        Relationships: [];
      };
      station_busy: {
        Row: {
          ends_at: string;
          id: string;
          kind: Database["public"]["Enums"]["busy_kind"];
          starts_at: string;
          station_id: string;
        };
        ComputedFields: never;
        Insert: {
          ends_at: string;
          id: string;
          kind: Database["public"]["Enums"]["busy_kind"];
          starts_at: string;
          station_id: string;
        };
        Update: {
          ends_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["busy_kind"];
          starts_at?: string;
          station_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "station_busy_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: false;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      station_live: {
        Row: {
          busy_until: string | null;
          state: Database["public"]["Enums"]["station_live_state"];
          station_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          busy_until?: string | null;
          state: Database["public"]["Enums"]["station_live_state"];
          station_id: string;
          updated_at?: string;
        };
        Update: {
          busy_until?: string | null;
          state?: Database["public"]["Enums"]["station_live_state"];
          station_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "station_live_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: true;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      station_occupancy: {
        Row: {
          booking_id: string | null;
          created_at: string;
          created_by: string | null;
          during: unknown;
          expires_at: string | null;
          hold_key: string | null;
          id: string;
          kind: Database["public"]["Enums"]["occupancy_kind"];
          station_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          during: unknown;
          expires_at?: string | null;
          hold_key?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["occupancy_kind"];
          station_id: string;
          updated_at?: string;
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          during?: unknown;
          expires_at?: string | null;
          hold_key?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["occupancy_kind"];
          station_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "station_occupancy_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "station_occupancy_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: false;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      stations: {
        Row: {
          active: boolean;
          created_at: string;
          device: Database["public"]["Enums"]["device_kind"];
          ggleap_device_uuid: string | null;
          id: string;
          label: string;
          updated_at: string;
          zone_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          device: Database["public"]["Enums"]["device_kind"];
          ggleap_device_uuid?: string | null;
          id: string;
          label: string;
          updated_at?: string;
          zone_id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          device?: Database["public"]["Enums"]["device_kind"];
          ggleap_device_uuid?: string | null;
          id?: string;
          label?: string;
          updated_at?: string;
          zone_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stations_zone_id_device_fkey";
            columns: ["zone_id", "device"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id", "device"];
          },
        ];
      };
      sync_conflicts: {
        Row: {
          booking_id: string | null;
          created_at: string;
          detail: NonNullable<Json>;
          gg_booking_uuid: string;
          id: string;
          kind: Database["public"]["Enums"]["sync_conflict_kind"];
          resolved_at: string | null;
          resolved_by: string | null;
          station_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          detail?: NonNullable<Json>;
          gg_booking_uuid: string;
          id?: string;
          kind: Database["public"]["Enums"]["sync_conflict_kind"];
          resolved_at?: string | null;
          resolved_by?: string | null;
          station_id?: string | null;
          updated_at?: string;
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          detail?: NonNullable<Json>;
          gg_booking_uuid?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["sync_conflict_kind"];
          resolved_at?: string | null;
          resolved_by?: string | null;
          station_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sync_conflicts_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sync_conflicts_resolved_by_fkey";
            columns: ["resolved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sync_conflicts_station_id_fkey";
            columns: ["station_id"];
            isOneToOne: false;
            referencedRelation: "stations";
            referencedColumns: ["id"];
          },
        ];
      };
      zones: {
        Row: {
          created_at: string;
          device: Database["public"]["Enums"]["device_kind"];
          floor: number;
          id: string;
          name_ar: string;
          name_en: string;
          tier: Database["public"]["Enums"]["zone_tier"];
          updated_at: string;
          whole_room: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          device: Database["public"]["Enums"]["device_kind"];
          floor: number;
          id: string;
          name_ar: string;
          name_en: string;
          tier: Database["public"]["Enums"]["zone_tier"];
          updated_at?: string;
          whole_room?: boolean;
        };
        Update: {
          created_at?: string;
          device?: Database["public"]["Enums"]["device_kind"];
          floor?: number;
          id?: string;
          name_ar?: string;
          name_en?: string;
          tier?: Database["public"]["Enums"]["zone_tier"];
          updated_at?: string;
          whole_room?: boolean;
        };
        Relationships: [];
      };
    };
    Views: {
      settings_public: {
        Row: {
          booking_enabled: boolean;
          booking_horizon_days: number;
          cancel_cutoff_minutes: number;
          hold_minutes: number;
          lead_time_minutes: number;
          max_active_bookings: number;
          max_booking_minutes: number;
          max_stations_per_booking: number;
          min_booking_minutes: number;
          no_show_minutes: number;
          race_max_booking_minutes: number;
          race_min_booking_minutes: number;
          race_slot_step_minutes: number;
          request_minutes: number;
          show_price_estimate: boolean;
          slot_step_minutes: number;
          utc_offset_override_minutes: number | null;
          walkin_buffer_minutes: number;
        };
        ComputedFields: never;
        Insert: {
          booking_enabled?: boolean | null;
          booking_horizon_days?: number | null;
          cancel_cutoff_minutes?: number | null;
          hold_minutes?: number | null;
          lead_time_minutes?: number | null;
          max_active_bookings?: number | null;
          max_booking_minutes?: number | null;
          max_stations_per_booking?: number | null;
          min_booking_minutes?: number | null;
          no_show_minutes?: number | null;
          race_max_booking_minutes?: number | null;
          race_min_booking_minutes?: number | null;
          race_slot_step_minutes?: number | null;
          request_minutes?: number | null;
          show_price_estimate?: boolean | null;
          slot_step_minutes?: number | null;
          utc_offset_override_minutes?: number | null;
          walkin_buffer_minutes?: number | null;
        };
        Update: {
          booking_enabled?: boolean | null;
          booking_horizon_days?: number | null;
          cancel_cutoff_minutes?: number | null;
          hold_minutes?: number | null;
          lead_time_minutes?: number | null;
          max_active_bookings?: number | null;
          max_booking_minutes?: number | null;
          max_stations_per_booking?: number | null;
          min_booking_minutes?: number | null;
          no_show_minutes?: number | null;
          race_max_booking_minutes?: number | null;
          race_min_booking_minutes?: number | null;
          race_slot_step_minutes?: number | null;
          request_minutes?: number | null;
          show_price_estimate?: boolean | null;
          slot_step_minutes?: number | null;
          utc_offset_override_minutes?: number | null;
          walkin_buffer_minutes?: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      begin_tick: {
        Args: { p_at?: string; p_jobs: Json; p_tick: string };
        Returns: {
          due: string[];
          started_at: string;
        }[];
      };
      book_stations: {
        Args: {
          p_address?: string;
          p_browser?: string;
          p_controllers?: number;
          p_customer_name: string;
          p_customer_phone: string;
          p_ends_at: string;
          p_hold_key?: string;
          p_idempotency_key: string;
          p_locale?: Database["public"]["Enums"]["app_locale"];
          p_password?: string;
          p_profile_id?: string;
          p_save_details?: boolean;
          p_starts_at: string;
          p_station_ids: string[];
          p_username?: string;
          p_whatsapp?: boolean;
        };
        Returns: Json;
      };
      booking_outcome: { Args: { p_booking_id: string }; Returns: Json };
      booking_sync_context: {
        Args: { p_at: string };
        Returns: {
          closures: string[];
          ended_requests: string[];
          far_at: string;
          far_next: string;
          horizon_days: number;
          hours: Json;
          near_at: string;
          outbox_waits: boolean;
          sync_enabled: boolean;
          utc_offset_minutes: number;
        }[];
      };
      cancel_booking: {
        Args: {
          p_actor?: string;
          p_booking_id: string;
          p_browser?: string;
          p_by: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      check_in_arrivals: { Args: { p_at: string }; Returns: string[] };
      claim_login: { Args: { p_at?: string }; Returns: Json };
      claim_outbox: {
        Args: { p_at?: string; p_booking_id?: string; p_limit: number };
        Returns: Json;
      };
      complete_bookings: { Args: { p_at: string }; Returns: string[] };
      decide_request: {
        Args: {
          p_booking_id: string;
          p_decision: string;
          p_ggleap_booking?: string;
          p_ip?: string;
          p_reason?: Database["public"]["Enums"]["request_refusal"];
          p_user_agent?: string;
        };
        Returns: string;
      };
      delete_expired_holds: { Args: Record<PropertyKey, never>; Returns: number };
      end_expired_requests: { Args: { p_at?: string }; Returns: number };
      end_missing_booking: { Args: { p_at: string; p_uuid: string }; Returns: undefined };
      end_no_shows: { Args: { p_at: string }; Returns: string[] };
      finish_tick: {
        Args: { p_at?: string; p_release: boolean; p_results: Json; p_tick: string };
        Returns: boolean;
      };
      gg_acquire_token: {
        Args: { p_at?: string; p_lease: string; p_rejected?: string };
        Returns: {
          failure: string;
          jwt: string;
          retry_at: string;
          verdict: string;
        }[];
      };
      gg_pause: { Args: { p_at?: string; p_reason: string }; Returns: string };
      gg_release_token: {
        Args: { p_at?: string; p_failure?: string; p_lease: string };
        Returns: undefined;
      };
      gg_save_token: { Args: { p_jwt: string; p_lease: string }; Returns: boolean };
      gg_take_call: {
        Args: { p_at?: string; p_endpoint: string; p_priority: string };
        Returns: {
          calls_today: number;
          retry_at: string;
          verdict: string;
        }[];
      };
      hit_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window: string };
        Returns: boolean;
      };
      hold_stations: {
        Args: {
          p_address?: string;
          p_browser: string;
          p_ends_at: string;
          p_hold_key: string;
          p_profile_id?: string;
          p_starts_at: string;
          p_station_ids: string[];
        };
        Returns: Json;
      };
      live_sync_context: {
        Args: { p_at: string };
        Returns: {
          closures: string[];
          hours: Json;
          live_at: string;
          sync_enabled: boolean;
          utc_offset_minutes: number;
        }[];
      };
      login_goes_out: { Args: { p_booking_id: string; p_claim: string }; Returns: boolean };
      map_snapshot: { Args: Record<PropertyKey, never>; Returns: Json };
      own_booking: {
        Args: {
          p_browser: string;
          p_id?: string;
          p_idempotency_key?: string;
          p_profile_id: string;
        };
        Returns: Json;
      };
      own_bookings: { Args: { p_browser: string; p_profile_id: string }; Returns: Json };
      release_hold: { Args: { p_hold_key: string }; Returns: undefined };
      request_look: {
        Args: { p_at?: string; p_booking_id: string };
        Returns: {
          asked_at: string;
          ends_at: string;
          starts_at: string;
        }[];
      };
      requests_page: { Args: Record<PropertyKey, never>; Returns: Json };
      save_booking_sync: {
        Args: {
          p_at: string;
          p_bookings: Json;
          p_far_next?: string;
          p_from?: string;
          p_near?: boolean;
          p_seen: string[];
          p_to?: string;
        };
        Returns: string[];
      };
      save_live_sync: {
        Args: { p_at: string; p_consoles: Json; p_machines: Json };
        Returns: undefined;
      };
      sent_signed_in: { Args: { p_browser: string; p_idempotency_key: string }; Returns: boolean };
      set_profile_role: {
        Args: { new_role: Database["public"]["Enums"]["user_role"]; profile_id: string };
        Returns: undefined;
      };
      settle_login: {
        Args: { p_at?: string; p_booking_id: string; p_claim: string; p_result: Json };
        Returns: string;
      };
      settle_outbox: {
        Args: { p_at?: string; p_claim: string; p_id: string; p_result: Json };
        Returns: Json;
      };
    };
    Enums: {
      app_locale: "ar" | "en";
      booking_canceller: "customer" | "staff" | "ggleap";
      booking_source: "web" | "admin" | "ggleap";
      booking_status:
        | "requested"
        | "pending_sync"
        | "confirmed"
        | "checked_in"
        | "completed"
        | "cancelled"
        | "no_show"
        | "failed"
        | "refused"
        | "expired";
      busy_kind: "booked" | "held" | "blocked";
      device_kind: "pc" | "ps5" | "race";
      occupancy_kind: "booking" | "hold" | "block";
      outbox_op: "create_booking" | "delete_booking";
      outbox_status: "queued" | "sending" | "done" | "failed" | "dead";
      request_refusal: "seats_not_available" | "center_closed" | "phone_unreachable" | "other";
      station_live_state: "free" | "playing" | "offline";
      sync_conflict_kind: "moved_onto_taken" | "made_onto_taken" | "device_not_linked";
      user_role: "customer" | "staff" | "owner";
      zone_tier: "regular" | "vip";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_locale: ["ar", "en"],
      booking_canceller: ["customer", "staff", "ggleap"],
      booking_source: ["web", "admin", "ggleap"],
      booking_status: [
        "requested",
        "pending_sync",
        "confirmed",
        "checked_in",
        "completed",
        "cancelled",
        "no_show",
        "failed",
        "refused",
        "expired",
      ],
      busy_kind: ["booked", "held", "blocked"],
      device_kind: ["pc", "ps5", "race"],
      occupancy_kind: ["booking", "hold", "block"],
      outbox_op: ["create_booking", "delete_booking"],
      outbox_status: ["queued", "sending", "done", "failed", "dead"],
      request_refusal: ["seats_not_available", "center_closed", "phone_unreachable", "other"],
      station_live_state: ["free", "playing", "offline"],
      sync_conflict_kind: ["moved_onto_taken", "made_onto_taken", "device_not_linked"],
      user_role: ["customer", "staff", "owner"],
      zone_tier: ["regular", "vip"],
    },
  },
} as const;
