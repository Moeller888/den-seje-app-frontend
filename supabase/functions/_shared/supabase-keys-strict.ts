// STRICT KEY RESOLUTION — the new keys ONLY, no legacy fallback.
//
// `_shared/supabase-keys.ts` prefers the new key bundles and falls back to the legacy variables
// while no bundle is configured. That fallback was the transition contract; it is no longer
// needed, because the platform injects SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS into
// every function (hosted, and the local CLI's `functions serve` as well). A function that imports
// THIS module instead never reads SUPABASE_ANON_KEY or SUPABASE_SERVICE_ROLE_KEY at all: when its
// bundle is missing or broken it throws, so the function fails closed instead of running on a
// retired key.
//
// The selection rules are the shared ones (`selectSecretKey` / `selectPublishableKey`), called with
// NO legacy value, so a present-but-broken bundle is refused exactly as before. The shared module
// itself is unchanged; it stays the resolver of the functions that have not moved yet.
//
// Verification aid, as in the shared module: the first resolution of each source in an isolate
// logs ONE fixed line, "[supabase-keys-strict] source=<secret-keys|publishable-keys>", and never
// the key, the key name's value, or anything from the request.
import {
  DEFAULT_PUBLISHABLE_KEY_NAME,
  DEFAULT_SECRET_KEY_NAME,
  selectPublishableKey,
  selectSecretKey,
} from "./supabase-keys.ts";

const loggedSources = new Set<string>();
function logSourceOnce(source: string): void {
  if (loggedSources.has(source)) return;
  loggedSources.add(source);
  console.log(`[supabase-keys-strict] source=${source}`);
}

/** The privileged key from SUPABASE_SECRET_KEYS. Throws when the bundle is missing or unusable. */
export function serviceKey(keyName: string = DEFAULT_SECRET_KEY_NAME): string {
  const chosen = selectSecretKey(Deno.env.get("SUPABASE_SECRET_KEYS"), undefined, keyName);
  if (!chosen) {
    throw new Error("No privileged Supabase key available: SUPABASE_SECRET_KEYS is not set");
  }
  logSourceOnce(chosen.source);
  return chosen.key;
}

/** The public key from SUPABASE_PUBLISHABLE_KEYS. Throws when the bundle is missing or unusable. */
export function publishableKey(keyName: string = DEFAULT_PUBLISHABLE_KEY_NAME): string {
  const chosen = selectPublishableKey(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"), undefined, keyName);
  if (!chosen) {
    throw new Error("No public Supabase key available: SUPABASE_PUBLISHABLE_KEYS is not set");
  }
  logSourceOnce(chosen.source);
  return chosen.key;
}
