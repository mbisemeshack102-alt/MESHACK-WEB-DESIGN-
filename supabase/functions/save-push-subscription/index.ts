import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");

    if (!url || !anonKey || !serviceKey || !publicKey) {
      return json({ error: "Supabase or VAPID server configuration is missing." }, 500);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.replace(/^Bearer\\s+/i, "");
    if (!bearer) return json({ error: "Admin login required." }, 401);

    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + bearer } },
      auth: { persistSession: false },
    });
    const { data: userData, error: authError } = await authClient.auth.getUser(bearer);
    if (authError || !userData.user) return json({ error: "Invalid admin session." }, 401);

    const { data: isAdmin, error: adminError } = await authClient.rpc("is_site_admin");
    if (adminError || !isAdmin) return json({ error: "Only an authorized site admin can register push notifications." }, 403);

    const body = await req.json();

    if (body.action === "config") {
      return json({ success: true, publicKey });
    }

    if (body.action !== "subscribe") return json({ error: "Unknown action." }, 400);

    const subscription = body.subscription;
    if (
      !subscription?.endpoint ||
      !subscription?.keys?.p256dh ||
      !subscription?.keys?.auth
    ) {
      return json({ error: "Invalid browser push subscription." }, 400);
    }

    const adminDb = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: existing, error: findError } = await adminDb
      .from("push_subscriptions")
      .select("id")
      .filter("subscription->>endpoint", "eq", subscription.endpoint)
      .maybeSingle();
    if (findError) throw findError;

    const record = {
      participant_role: "admin",
      project_id: null,
      subscription,
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const result = existing
      ? await adminDb.from("push_subscriptions").update(record).eq("id", existing.id)
      : await adminDb.from("push_subscriptions").insert(record);

    if (result.error) throw result.error;

    return json({ success: true, message: "Admin device registered for push notifications." });
  } catch (error) {
    console.error("save-push-subscription:", error);
    return json({
      success: false,
      error: error instanceof Error ? error.message : "Unexpected server error.",
    }, 500);
  }
});
