const localHosts = ["localhost", "127.0.0.1", "[::1]"];

export interface LocalConnection {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

/**
 * Splits a database address, and refuses one that is not on this computer.
 * Give the driver these parts, never the address itself: in an address, `?host=` would
 * override the host checked here. Errors never repeat the address, which holds a password.
 */
export function parseLocalDatabaseUrl(address: string | undefined): LocalConnection {
  if (!address) throw new Error("SUPABASE_DB_URL is missing. Is the local Supabase stack running?");
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("SUPABASE_DB_URL is not a Postgres address.");
  }
  if (!localHosts.includes(url.hostname)) {
    throw new Error("SUPABASE_DB_URL must be on this computer. The tests refuse anything else.");
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || "postgres",
  };
}

/** The same rule for the stack's web address (Auth and the Data API). */
export function parseLocalApiUrl(address: string | undefined): string {
  const url = address && URL.canParse(address) ? new URL(address) : undefined;
  if (!url || !["http:", "https:"].includes(url.protocol) || !localHosts.includes(url.hostname)) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set, and on this computer.");
  }
  return url.origin;
}
