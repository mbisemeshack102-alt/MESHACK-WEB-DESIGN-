import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function hashToken(token: string) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function validEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) return json({ error: "Project portal server is not configured." }, 503);
    const adminDb = createClient(url, serviceKey, { auth: { persistSession: false } });
    const body = await req.json();
    const action = String(body.action || "");

async function sendPush(db:any, role:string, projectId:string|null, title:string, message:string, targetUrl:string){
 const priv=Deno.env.get("VAPID_PRIVATE_KEY"),pub=Deno.env.get("VAPID_PUBLIC_KEY"),subject=Deno.env.get("VAPID_SUBJECT")||"mailto:mbisemeshack102@gmail.com";
 if(!priv||!pub)return;
 try{webpush.setVapidDetails(subject,pub,priv);}catch(e){console.warn("VAPID setup failed",e);return;}
 let q=db.from("push_subscriptions").select("id,subscription").eq("participant_role",role);
 q=role==="admin"?q.is("project_id",null):q.eq("project_id",projectId);
 const {data,error}=await q;if(error){console.warn("subscriptions query",error);return;}
 for(const row of data||[]){try{await webpush.sendNotification(row.subscription,JSON.stringify({title,body:message,url:targetUrl}));}catch(e){const status=(e as any)?.statusCode;if(status===404||status===410){await db.from("push_subscriptions").delete().eq("id",row.id);}else console.warn("Push send failed",e);}}
}
async function savePushSubscription(db:any, role:string, projectId:string|null, subscription:any){
 const endpoint=subscription?.endpoint;if(typeof endpoint!=="string"||!endpoint.startsWith("https://"))throw new Error("Push subscription si sahihi.");
 let q=db.from("push_subscriptions").select("id").eq("participant_role",role);
 q=role==="admin"?q.is("project_id",null):q.eq("project_id",projectId);
 const {data,error}=await q;if(error)throw error;
 for(const row of data||[])await db.from("push_subscriptions").delete().eq("id",row.id);
 const {error:insertError}=await db.from("push_subscriptions").insert({participant_role:role,project_id:projectId,subscription,updated_at:new Date().toISOString()});
 if(insertError)throw insertError;
}



    if(action==="push_subscribe" && body.role==="customer"){
      const code=String(body.projectCode||"").trim().toUpperCase(),token=String(body.accessToken||"");
      if(!code||token.length<32)return json({error:"Weka namba ya kazi na siri."},400);
      const {data:project,error}=await adminDb.from("client_projects").select("id,access_token_hash").eq("project_code",code).maybeSingle();
      if(error)throw error;if(!project||project.access_token_hash!==await hashToken(token))return json({error:"Namba ya kazi au siri si sahihi."},403);
      await savePushSubscription(adminDb,"customer",project.id,body.subscription);return json({success:true});
    }
\n    if (action === "create") {
      const name = String(body.name || "").trim().slice(0, 100);
      const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
      const service = String(body.service || "").trim().slice(0, 120);
      const description = String(body.description || "").trim().slice(0, 5000);
      const budget = String(body.budget || "").trim().slice(0, 100);
      const deadline = String(body.deadline || "").trim();
      const token = String(body.accessToken || "");
      if (name.length < 2 || !validEmail(email) || service.length < 2 || description.length < 10 || token.length < 32) {
        return json({ error: "Jaza jina, email sahihi, aina ya kazi na maelezo (angalau herufi 10)." }, 400);
      }
      if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return json({ error: "Tarehe ya mwisho si sahihi." }, 400);
      const random = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
      const projectCode = "MWD-" + random;
      const { data, error } = await adminDb.from("client_projects").insert({
        project_code: projectCode, customer_name: name, customer_email: email,
        service, description, budget: budget || null, deadline: deadline || null,
        access_token_hash: await hashToken(token),
      }).select("project_code,customer_name,service,status,created_at").single();
      if (error) throw error;
      return json({ project: data, accessToken: token });
    }

    if (action === "presence" && body.role === "customer") {
      const code=String(body.projectCode||"").trim().toUpperCase(), token=String(body.accessToken||"");
      if(!code||token.length<32)return json({error:"Weka namba ya kazi na siri."},400);
      const {data:project,error}=await adminDb.from("client_projects").select("id,access_token_hash").eq("project_code",code).maybeSingle();
      if(error)throw error;
      if(!project||project.access_token_hash!==await hashToken(token))return json({error:"Namba ya kazi au siri si sahihi."},403);
      const {error:upsertError}=await adminDb.from("project_presence").upsert({participant_key:"customer:"+project.id,project_id:project.id,participant_role:"customer",is_typing:body.isTyping===true,last_seen:new Date().toISOString()});
      if(upsertError)throw upsertError;
      const {data:a,error:pe}=await adminDb.from("project_presence").select("last_seen,is_typing").eq("participant_key","admin").maybeSingle();
      if(pe)throw pe;
      const online=!!a&&Date.now()-new Date(a.last_seen).getTime()<45000;
      return json({admin:{online,typing:online&&!!a.is_typing,lastSeen:a?.last_seen||null}});
    }
    if (action === "lookup" || action === "customer_message") {
      const code = String(body.projectCode || "").trim().toUpperCase();
      const token = String(body.accessToken || "");
      if (!code || token.length < 32) return json({ error: "Weka namba ya kazi na siri ya kuifikia." }, 400);
      const { data: project, error } = await adminDb.from("client_projects").select("*").eq("project_code", code).maybeSingle();
      if (error) throw error;
      if (!project || project.access_token_hash !== await hashToken(token)) return json({ error: "Namba ya kazi au siri si sahihi." }, 403);

      if (action === "customer_message") {
        const message = String(body.message || "").trim().slice(0, 5000);
        if (message.length < 1) return json({ error: "Andika ujumbe kwanza." }, 400);
        const { error: insertError } = await adminDb.from("project_messages").insert({ project_id: project.id, sender_role: "customer", message });
        if (insertError) throw insertError;
        EdgeRuntime.waitUntil(sendPush(adminDb,"admin",null,"Ujumbe mpya wa mteja",project.customer_name+" ametuma ujumbe kwenye "+project.project_code,"/dashboard.html").catch(e=>console.warn("Push failure",e)));
      }
      const { error: readError } = await adminDb.from("project_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("project_id", project.id).eq("sender_role", "admin").is("read_at", null);
      if (readError) throw readError;
      const { data: messages, error: messageError } = await adminDb.from("project_messages")
        .select("id,sender_role,message,attachment_url,created_at,read_at").eq("project_id", project.id).order("created_at");
      if (messageError) throw messageError;
      const { access_token_hash: _secret, id: _id, ...safeProject } = project;
      return json({ project: safeProject, messages });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    if (!bearer) return json({ error: "Ingia kama msimamizi kwanza." }, 401);
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
    const { data: userData, error: authError } = await authClient.auth.getUser(bearer);
    if (authError || !userData.user) return json({ error: "Session ya msimamizi si sahihi." }, 401);
    const { data: isAdmin, error: adminError } = await authClient.rpc("is_site_admin");
    if (adminError || !isAdmin) return json({ error: "Huruhusiwi kutumia sehemu hii." }, 403);


    if(action==="push_subscribe" && body.role==="admin"){
      await savePushSubscription(adminDb,"admin",null,body.subscription);return json({success:true});
    }
\n    if (action === "presence" && body.role === "admin") {
      const {error:ue}=await adminDb.from("project_presence").upsert({participant_key:"admin",project_id:null,participant_role:"admin",is_typing:body.isTyping===true,last_seen:new Date().toISOString()});
      if(ue)throw ue;
      const {data:customers,error:pe}=await adminDb.from("project_presence").select("project_id,is_typing,last_seen").eq("participant_role","customer");
      if(pe)throw pe;
      const now=Date.now();
      return json({customers:(customers||[]).map(x=>({projectId:x.project_id,online:now-new Date(x.last_seen).getTime()<45000,typing:now-new Date(x.last_seen).getTime()<45000&&!!x.is_typing,lastSeen:x.last_seen}))});
    }
    if (action === "admin_list") {
      const { error: readError } = await adminDb.from("project_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("sender_role", "customer").is("read_at", null);
      if (readError) throw readError;
      const { data: projects, error: listError } = await adminDb.from("client_projects").select("id,project_code,customer_name,customer_email,service,description,budget,deadline,status,created_at,updated_at").order("created_at", { ascending: false });
      if (listError) throw listError;
      const ids = (projects || []).map((p) => p.id);
      let messages: unknown[] = [];
      if (ids.length) {
        const { data, error: msgError } = await adminDb.from("project_messages").select("id,project_id,sender_role,message,attachment_url,created_at,read_at").in("project_id", ids).order("created_at");
        if (msgError) throw msgError;
        messages = data || [];
      }
      const {data:presence,error:presenceError}=await adminDb.from("project_presence").select("project_id,is_typing,last_seen").eq("participant_role","customer");
      if(presenceError)throw presenceError;
      return json({ projects: projects || [], messages, presence: presence || [] });
    }

    if (action === "admin_message" || action === "admin_status") {
      const projectId = String(body.projectId || "");
      const { data: project, error: projectError } = await adminDb.from("client_projects").select("id").eq("id", projectId).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Kazi haijapatikana." }, 404);
      if (action === "admin_message") {
        const message = String(body.message || "").trim().slice(0, 5000);
        if (!message) return json({ error: "Andika jibu kwanza." }, 400);
        const { error } = await adminDb.from("project_messages").insert({ project_id: projectId, sender_role: "admin", message });
        if (error) throw error;
        EdgeRuntime.waitUntil(sendPush(adminDb,"customer",projectId,"MESHACK WEB DESIGN","Umepewa jibu jipya kwenye kazi yako.","/projects.html").catch(e=>console.warn("Push failure",e)));
      } else {
        const status = String(body.status || "");
        const allowed = ["new","reviewing","accepted","in_progress","review_requested","delivered","completed","declined"];
        if (!allowed.includes(status)) return json({ error: "Hali ya kazi si sahihi." }, 400);
        const { error } = await adminDb.from("client_projects").update({ status, updated_at: new Date().toISOString() }).eq("id", projectId);
        if (error) throw error;
      }
      return json({ success: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("project-portal:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected server error." }, 500);
  }
});
