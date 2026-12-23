import { snapshotMaxAgeSeconds } from "@/features/map/snapshot";
import { readMapSnapshot, sharedForSeconds } from "@/server/map/readSnapshot";

// The host's network may answer for us this long, so many open maps cost one call. The browser
// itself keeps nothing. Without `stale-while-revalidate`: after a quiet hour it would answer with
// the map of an hour ago.
const shared = `public, max-age=0, s-maxage=${snapshotMaxAgeSeconds - sharedForSeconds}`;

/** The map as a `MapSnapshot`, for a browser whose live feed is down. 503 when it can't be read. */
export async function GET(): Promise<Response> {
  try {
    const snapshot = await readMapSnapshot();
    return Response.json(snapshot, { headers: { "Cache-Control": shared } });
  } catch {
    // `readMapSnapshot` has logged why.
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
