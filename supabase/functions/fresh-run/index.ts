// KING_FRESHRUN (Nov 28): TEST-only. Wipes the fresh test account and hands back a one-time sign-in token for it,
// so every run of KAIROS starts like a brand-new person. Only ever touches fresh.tester@meyerlabs.dev (the SQL function refuses any other user).
import { createClient } from "npm:@supabase/supabase-js@2";

const EMAIL = "fresh.tester@meyerlabs.dev";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    let uid: string | null = null;
    for (let page = 1; page <= 10 && !uid; page++) {
      const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      const u = data.users.find((x) => (x.email || "").toLowerCase() === EMAIL);
      if (u) uid = u.id;
      if (data.users.length < 200) break;
    }
    if (!uid) {
      const pw = crypto.randomUUID() + crypto.randomUUID();   // never used: sign-in is always by one-time token
      const { data, error } = await sb.auth.admin.createUser({ email: EMAIL, email_confirm: true, password: pw, user_metadata: { name: "Fresh Tester" } });
      if (error) throw error;
      uid = data.user!.id;
    }
    await sb.from("allowlist").upsert({ email: EMAIL, role: "member", name: "Fresh Tester" }, { onConflict: "email" });
    const { error: re } = await sb.rpc("kz_fresh_reset", { uid });
    if (re) throw re;
    const { data: link, error: le } = await sb.auth.admin.generateLink({ type: "magiclink", email: EMAIL });
    if (le) throw le;
    return json({ token_hash: link.properties.hashed_token, email: EMAIL });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
