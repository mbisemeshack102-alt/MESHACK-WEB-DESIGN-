const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const toEmail = Deno.env.get("CONTACT_TO_EMAIL");
    const fromEmail = Deno.env.get("CONTACT_FROM_EMAIL");
    if (!resendKey || !toEmail || !fromEmail) {
      return new Response(JSON.stringify({ error: "Contact email is not configured. Add RESEND_API_KEY, CONTACT_TO_EMAIL and CONTACT_FROM_EMAIL secrets." }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json();
    const name = String(body.name || "").trim().slice(0, 100);
    const email = String(body.email || "").trim().slice(0, 254);
    const message = String(body.message || "").trim().slice(0, 5000);
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5) {
      return new Response(JSON.stringify({ error: "Please provide a valid name, email and message." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        reply_to: email,
        subject: `New website message from ${name}`,
        text: `Name: ${name}\nCustomer email: ${email}\n\n${message}`,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return new Response(JSON.stringify({ error: result.message || "Email provider rejected the message." }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ sent: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (_error) {
    return new Response(JSON.stringify({ error: "Unable to process the contact email." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
