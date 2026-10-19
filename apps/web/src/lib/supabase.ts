// Supabase Auth for staff sign-in. The URL and publishable key are public by design; data access goes
// through the SkyScore API, which checks every request.
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL || "https://tmppxauhhxxvgvjzzowx.supabase.co";
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_C3LfkLpZTKI1k4gxOaG-ZA_bVuRJesD";

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "skyscore.auth" },
});
