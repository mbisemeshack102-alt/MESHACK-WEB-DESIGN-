import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("NEWSLETTER_FROM_EMAIL") || Deno.env.get("CONTACT_FROM_EMAIL");
    if (!resendKey || !fromEmail) {
      return new Response(JSON.stringify({ error: "Email service is not configured. Add RESEND_API_KEY and either NEWSLETTER_FROM_EMAIL or CONTACT_FROM_EMAIL." }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return new Response(JSON.stringify({ error: "Please sign in as an administrator." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const supabase = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData.user) return new Response(JSON.stringify({ error: "Your admin session is invalid. Sign in again." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { data: isAdmin, error: adminError } = await supabase.rpc("is_site_admin");
    if (adminError || !isAdmin) return new Response(JSON.stringify({ error: "Only an authorized site admin can send newsletters." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const body = await req.json();
    const subject = String(body.subject || "").trim();
    const message = String(body.message || "").trim();
    if (subject.length < 3 || subject.length > 150 || message.length < 5 || message.length > 10000) {
      return new Response(JSON.stringify({ error: "Enter a subject (3–150 characters) and message (5–10,000 characters)." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: subscribers, error: listError } = await supabase.from("subscribers").select("email");
    if (listError) throw listError;
    const emails = [...new Set((subscribers || []).map((s) => String(s.email || "").trim()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
    if (!emails.length) return new Response(JSON.stringify({ sent: 0, failed: 0, message: "There are no valid subscribers yet." }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

    let sent = 0;
    const failures: { email: string; error: string }[] = [];
    for (const email of emails) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: fromEmail, to: [email], subject, text: message }),
        });
        if (response.ok) { sent++; continue; }
        const detail = await response.text();
        failures.push({ email, error: `Resend HTTP ${response.status}: ${detail.slice(0, 500)}` });
      } catch (err) {
        failures.push({ email, error: err instanceof Error ? err.message : "Network request failed" });
      }
    }

    return new Response(JSON.stringify({ sent, failed: failures.length, failures, total: emails.length }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Newsletter sending failed." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});