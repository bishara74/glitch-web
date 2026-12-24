/**
 * The Realtime channel of the map. Loaded only when a map is on the screen, with supabase-js and
 * Zod behind it, so neither weighs on the first paint.
 */
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env.public";
import { mapChange, mapTables, type MapChange } from "./changes";

export type ChannelListener = {
  /** `null` for a change that could not be read: the map has to be fetched instead. */
  change(change: MapChange | null): void;
  /** `closed` does not come back by itself; `down` does. */
  status(status: "up" | "down" | "closed"): void;
};

/** Listens as any visitor: the publishable key, and no session is read or kept. */
export function openMapChannel(listener: ChannelListener): () => void {
  const client = createClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "glitch-map-feed",
      },
    },
  );
  // `wait`: without it "SUBSCRIBED" comes before the first change would.
  const channel = client.channel("map", { config: { postgres_changes_options: { wait: true } } });
  for (const table of mapTables) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
      const read = mapChange.safeParse(payload);
      listener.change(read.success ? read.data : null);
    });
  }
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") listener.status("up");
    else listener.status(status === "CLOSED" ? "closed" : "down");
  });
  return () => void client.removeAllChannels();
}
