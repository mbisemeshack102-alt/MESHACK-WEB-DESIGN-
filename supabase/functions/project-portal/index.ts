import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function removeProjectDeliveryFiles(adminDb: ReturnType<typeof createClient>, projectId: string) {
  const { data: bucket, error: bucketError } = await adminDb.storage.getBucket("project-deliveries");
  if (bucketError) {
    const statusCode = String((bucketError as { statusCode?: string | number }).statusCode || "");
    if (statusCode === "404" || /bucket not found/i.test(bucketError.message || "")) return;
    throw new Error("Imeshindikana kuthibitisha hifadhi ya delivery: " + bucketError.message);
  }
  if (!bucket) return;
  const storage = adminDb.storage.from("project-deliveries");
  const paths: string[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await storage.list(projectId, { limit: 1000, offset });
    if (error) throw new Error("Imeshindikana kusoma faili za mradi kabla ya kufuta: " + error.message);
    const entries = data || [];
    for (const entry of entries) {
      if (entry.id) paths.push(projectId + "/" + entry.name);
    }
    if (entries.length < 1000) break;
    offset += entries.length;
  }
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await storage.remove(paths.slice(i, i + 100));
    if (error) throw new Error("Imeshindikana kufuta faili za mradi: " + error.message);
  }
}

async function removeSingleDeliveryFile(adminDb: ReturnType<typeof createClient>, projectId: string, marker: string) {
  if (!marker.startsWith("storage://")) return;
  const path = marker.slice("storage://".length);
  if (!path.startsWith(projectId + "/")) return;
  const { error } = await adminDb.storage.from("project-deliveries").remove([path]);
  if (error) console.error("Could not remove uncommitted delivery file:", error);
}

async function notifyAdminDevices(adminDb: ReturnType<typeof createClient>, url: string, anonKey: string, serviceKey: string, title: string, message: string) {
  const pushToken = Deno.env.get("PUSH_SEND_TOKEN");
  if (!pushToken) return;
  const { data: rows, error } = await adminDb
    .from("push_subscriptions")
    .select("id,subscription")
    .eq("participant_role", "admin")
    .eq("is_active", true);
  if (error) {
    console.error("Could not load admin push subscriptions:", error);
    return;
  }
  for (const row of rows || []) {
    try {
      const response = await fetch(url + "/functions/v1/send-push-", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": serviceKey,
          "Authorization": "Bearer " + serviceKey,
          "x-push-token": pushToken,
        },
        body: JSON.stringify({
          subscription: row.subscription,
          title,
          message,
          url: "/dashboard.html",
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        console.error("Push delivery failed:", response.status, detail);
        if (response.status === 410) {
          await adminDb.from("push_subscriptions").update({ is_active: false }).eq("id", row.id);
        }
      }
    } catch (error) {
      console.error("Push request failed:", error);
    }
  }
}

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

    if (action === "create") {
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
      const { data: project, error } = await adminDb.from("client_projects").select("id,project_code,customer_name,customer_email,service,description,budget,deadline,status,created_at,updated_at,deleted_at,access_token_hash").eq("project_code", code).maybeSingle();
      if (error) throw error;
      if (!project || project.deleted_at || project.access_token_hash !== await hashToken(token)) return json({ error: "Namba ya kazi au siri si sahihi." }, 403);

      if (action === "customer_message") {
        const message = String(body.message || "").trim().slice(0, 5000);
        if (message.length < 1) return json({ error: "Andika ujumbe kwanza." }, 400);
        const { error: insertError } = await adminDb.from("project_messages").insert({ project_id: project.id, sender_role: "customer", message });
        if (insertError) throw insertError;
        await notifyAdminDevices(
          adminDb, url, anonKey, serviceKey,
          "Ujumbe mpya wa mteja",
          project.customer_name + " ametuma ujumbe mpya kuhusu " + project.project_code + "."
        );
      }
      const { error: readError } = await adminDb.from("project_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("project_id", project.id).eq("sender_role", "admin").is("read_at", null);
      if (readError) throw readError;
      const { data: messages, error: messageError } = await adminDb.from("project_messages")
        .select("id,sender_role,message,attachment_url,created_at,read_at").eq("project_id", project.id).order("created_at");
      if (messageError) throw messageError;
      const { data: deliveries, error: deliveryError } = await adminDb.from("project_deliveries").select("id,title,preview_url,download_url,notes,created_at").eq("project_id", project.id).order("created_at", { ascending: false });
      if (deliveryError) throw deliveryError;
      const customerDeliveries = await Promise.all((deliveries || []).map(async (delivery) => {
        const marker = String(delivery.download_url || "");
        if (!marker.startsWith("storage://")) return delivery;
        const storagePath = marker.slice("storage://".length);
        if (!storagePath.startsWith(project.id + "/")) return { ...delivery, download_url: null };
        const { data: signedFile, error: signedFileError } = await adminDb.storage
          .from("project-deliveries").createSignedUrl(storagePath, 60 * 60 * 24 * 7);
        if (signedFileError) {
          console.error("Could not create customer delivery link:", signedFileError);
          return { ...delivery, download_url: null };
        }
        return { ...delivery, download_url: signedFile.signedUrl };
      }));
      const { access_token_hash: _secret, id: _id, ...safeProject } = project;
      return json({ project: safeProject, messages, deliveries: customerDeliveries });
    }


    // Public homepage pricing: only active rows are exposed.
    if (action === "public_prices") {
      const { data, error } = await adminDb.from("service_prices")
        .select("id,service_name,description,price,currency,active,sort_order")
        .eq("active", true).order("sort_order", { ascending: true });
      if (error) throw error;
      return json({ prices: data || [] });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    if (!bearer) return json({ error: "Ingia kama msimamizi kwanza." }, 401);
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
    const { data: userData, error: authError } = await authClient.auth.getUser(bearer);
    if (authError || !userData.user) return json({ error: "Session ya msimamizi si sahihi." }, 401);
    const { data: isAdmin, error: adminError } = await authClient.rpc("is_site_admin");
    if (adminError || !isAdmin) return json({ error: "Huruhusiwi kutumia sehemu hii." }, 403);


    // ADMIN: issue a one-time signed upload URL for a customer's completed-work file.
    if (action === "admin_delivery_upload_url") {
      const projectId = String(body.projectId || "").trim();
      const fileName = String(body.fileName || "completed-work").trim().slice(0, 180);
      const contentType = String(body.contentType || "application/octet-stream").trim().slice(0, 120);
      const fileSize = Number(body.fileSize || 0);
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json({ error: "Chagua mradi sahihi." }, 400);
      if (!fileName || !Number.isFinite(fileSize) || fileSize < 1 || fileSize > 50 * 1024 * 1024) {
        return json({ error: "Faili lazima liwe na ukubwa kati ya byte 1 na MB 50." }, 400);
      }
      const { data: project, error: projectError } = await adminDb.from("client_projects")
        .select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Mradi haujapatikana." }, 404);

      const bucketName = "project-deliveries";
      const { data: bucket, error: bucketError } = await adminDb.storage.getBucket(bucketName);
      if (bucketError || !bucket) {
        const { error: createError } = await adminDb.storage.createBucket(bucketName, {
          public: false,
          fileSizeLimit: 50 * 1024 * 1024,
        });
        if (createError && !/already exists/i.test(createError.message || "")) {
          throw new Error("Imeshindikana kuandaa hifadhi ya kazi: " + createError.message);
        }
      } else {
        const { error: updateError } = await adminDb.storage.updateBucket(bucketName, {
          public: false,
          fileSizeLimit: 50 * 1024 * 1024,
        });
        if (updateError) throw new Error("Imeshindikana kusanidi hifadhi binafsi: " + updateError.message);
      }

      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "completed-work";
      const path = projectId + "/" + crypto.randomUUID() + "-" + safeName;
      const { data: signed, error: signedError } = await adminDb.storage.from(bucketName).createSignedUploadUrl(path);
      if (signedError || !signed) throw new Error("Imeshindikana kutengeneza ruhusa ya kupakia: " + (signedError?.message || "unknown error"));
      return json({ success: true, path, token: signed.token, contentType });
    }

    // ADMIN: upload or replace the homepage banner image
    if (action === "admin_banner_upload") {
      const encoded = String(body.fileBase64 || "");
      const contentType = String(body.contentType || "").toLowerCase();
      const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

      if (!allowedTypes.includes(contentType)) {
        return json({ error: "Chagua picha ya JPG, PNG au WEBP." }, 400);
      }
      if (
        !encoded ||
        encoded.length > 7_100_000 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
      ) {
        return json({ error: "Picha haipo au imezidi ukubwa unaoruhusiwa (MB 5)." }, 400);
      }

      let bytes: Uint8Array;
      try {
        const binary = atob(encoded);
        if (binary.length > 5 * 1024 * 1024) {
          return json({ error: "Picha imezidi MB 5." }, 400);
        }
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        return json({ error: "Faili la picha halijasomeka. Chagua picha nyingine." }, 400);
      }

      // Confirm the bucket exists and is public before writing the homepage image.
      const { data: bucket, error: bucketError } = await adminDb.storage.getBucket("site-assets");
      if (bucketError || !bucket) {
        const { error: createBucketError } = await adminDb.storage.createBucket("site-assets", {
          public: true,
          fileSizeLimit: 5 * 1024 * 1024,
          allowedMimeTypes: allowedTypes,
        });
        if (createBucketError && !/already exists/i.test(createBucketError.message || "")) {
          throw new Error("Bucket ya site-assets haipo na haikuweza kutengenezwa: " + createBucketError.message);
        }
      }

      const { error: uploadError } = await adminDb.storage
        .from("site-assets")
        .upload("hero.jpg", bytes, {
          upsert: true,
          contentType,
          cacheControl: "0",
        });

      if (uploadError) {
        throw new Error("Picha haijahifadhiwa kwenye site-assets/hero.jpg: " + uploadError.message);
      }

      const { data: publicData } = adminDb.storage
        .from("site-assets")
        .getPublicUrl("hero.jpg");

      return json({
        success: true,
        path: "hero.jpg",
        publicUrl: publicData.publicUrl,
        message: "Banner imehifadhiwa. Refresh homepage kuona picha mpya.",
      });
    }

    if (action === "admin_prices_list") {
      const { data, error } = await adminDb.from("service_prices")
        .select("id,service_name,description,price,currency,active,sort_order,updated_at")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return json({ prices: data || [] });
    }
    if (action === "admin_price_save") {
      const id=String(body.id||"").trim(), service_name=String(body.service_name||"").trim().slice(0,120);
      const description=String(body.description||"").trim().slice(0,1000), price=Number(body.price);
      const currency=String(body.currency||"USD").toUpperCase(), active=body.active!==false;
      const sort_order=Number(body.sort_order)||0;
      if(service_name.length<2||!Number.isFinite(price)||price<0||price>1000000000) return json({error:"Jina la huduma au bei si sahihi."},400);
      if(!["USD","TZS"].includes(currency)) return json({error:"Sarafu iwe USD au TZS."},400);
      const values={service_name,description,price,currency,active,sort_order,updated_at:new Date().toISOString()};
      const result=id?await adminDb.from("service_prices").update(values).eq("id",id).select().single():await adminDb.from("service_prices").insert(values).select().single();
      if(result.error) throw result.error;
      return json({success:true,price:result.data});
    }
    if (action === "admin_price_delete") {
      const id=String(body.id||"").trim(); if(!id)return json({error:"Bei haijachaguliwa."},400);
      const {error}=await adminDb.from("service_prices").delete().eq("id",id); if(error)throw error;
      return json({success:true});
    }

    if (action === "admin_change_password") {
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 8) return json({ error: "Nenosiri jipya lazima liwe na angalau herufi 8." }, 400);
      const { error: passwordError } = await authClient.auth.updateUser({ password: newPassword });
      if (passwordError) return json({ error: passwordError.message || "Imeshindikana kubadilisha nenosiri." }, 400);
      return json({ success: true, message: "Nenosiri limebadilishwa." });
    }

    if (action === "presence" && body.role === "admin") {
      const {error:ue}=await adminDb.from("project_presence").upsert({participant_key:"admin",project_id:null,participant_role:"admin",is_typing:body.isTyping===true,last_seen:new Date().toISOString()});
      if(ue)throw ue;
      const {data:customers,error:pe}=await adminDb.from("project_presence").select("project_id,is_typing,last_seen").eq("participant_role","customer");
      if(pe)throw pe;
      const now=Date.now();
      return json({customers:(customers||[]).map(x=>({projectId:x.project_id,online:now-new Date(x.last_seen).getTime()<45000,typing:now-new Date(x.last_seen).getTime()<45000&&!!x.is_typing,lastSeen:x.last_seen}))});
    }

    if (action === "admin_reset_access") {
      const projectId = String(body.projectId || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json({ error: "Kitambulisho cha mradi si sahihi." }, 400);
      const { data: project, error: projectError } = await adminDb
        .from("client_projects")
        .select("id,project_code,customer_name,customer_email")
        .eq("id", projectId)
        .maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Mradi haujapatikana." }, 404);
      const accessToken = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
      const { error: updateError } = await adminDb
        .from("client_projects")
        .update({ access_token_hash: await hashToken(accessToken), updated_at: new Date().toISOString() })
        .eq("id", projectId);
      if (updateError) throw updateError;
      return json({ success: true, projectCode: project.project_code, customerName: project.customer_name, customerEmail: project.customer_email, accessToken });
    }

    if (action === "admin_delete" || action === "admin_restore") {
      const projectId = String(body.projectId || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json({ error: "Kitambulisho cha mradi si sahihi." }, 400);
      const { data: project, error: projectError } = await adminDb.from("client_projects")
        .select("id,project_code,deleted_at").eq("id", projectId).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Mradi haujapatikana." }, 404);
      const deletedAt = action === "admin_delete" ? new Date().toISOString() : null;
      const { error: updateError } = await adminDb.from("client_projects")
        .update({ deleted_at: deletedAt, updated_at: new Date().toISOString() }).eq("id", projectId);
      if (updateError) throw updateError;
      return json({ success: true, projectCode: project.project_code, deleted: action === "admin_delete" });
    }

    // Permanently remove a deleted project and its dependent records.
    if (action === "admin_permanent_delete") {
      const projectId = String(body.projectId || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) {
        return json({ error: "Kitambulisho cha mradi si sahihi." }, 400);
      }

      const { data: project, error: projectError } = await adminDb
        .from("client_projects")
        .select("id,project_code,deleted_at")
        .eq("id", projectId)
        .maybeSingle();

      if (projectError) throw projectError;
      if (!project) return json({ error: "Mradi haujapatikana." }, 404);
      if (!project.deleted_at) {
        return json({ error: "Futa mradi kwanza kabla ya kuufuta kabisa." }, 409);
      }

      // Remove dependent database rows first, then private files, and delete
      // the parent row last. If Storage cleanup fails, the deleted project row
      // remains available so the admin can retry this operation safely.
      const { error: presenceError } = await adminDb
        .from("project_presence").delete().eq("project_id", projectId);
      if (presenceError) throw presenceError;

      const { error: messagesError } = await adminDb
        .from("project_messages").delete().eq("project_id", projectId);
      if (messagesError) throw messagesError;

      const { error: deliveriesError } = await adminDb
        .from("project_deliveries").delete().eq("project_id", projectId);
      if (deliveriesError) throw deliveriesError;

      await removeProjectDeliveryFiles(adminDb, projectId);

      const { error: deleteError } = await adminDb
        .from("client_projects").delete().eq("id", projectId);
      if (deleteError) throw deleteError;

      return json({ success: true, projectCode: project.project_code });
    }

    if (action === "admin_mark_read") {
      const projectId = String(body.projectId || "");
      if (!projectId) return json({ error: "Chagua mazungumzo kwanza." }, 400);
      const { data: project, error: projectError } = await adminDb.from("client_projects").select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Kazi haijapatikana." }, 404);
      const { error: readError } = await adminDb.from("project_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("project_id", projectId).eq("sender_role", "customer").is("read_at", null);
      if (readError) throw readError;
      return json({ success: true });
    }

    if (action === "admin_list" || action === "admin_deleted") {
      let projectsQuery = adminDb.from("client_projects").select("id,project_code,customer_name,customer_email,service,description,budget,deadline,status,created_at,updated_at,deleted_at");
      projectsQuery = action === "admin_deleted" ? projectsQuery.not("deleted_at", "is", null) : projectsQuery.is("deleted_at", null);
      const { data: projects, error: listError } = await projectsQuery.order(action === "admin_deleted" ? "deleted_at" : "created_at", { ascending: action === "admin_deleted" });
      if (listError) throw listError;
      const ids = (projects || []).map((p) => p.id);
      let messages: unknown[] = [];
      if (ids.length) {
        const { data, error: msgError } = await adminDb.from("project_messages").select("id,project_id,sender_role,message,attachment_url,created_at,read_at").in("project_id", ids).order("created_at");
        if (msgError) throw msgError;
        messages = data || [];
      }
      // Presence is supplementary. A missing or unavailable presence table must
      // never prevent the admin dashboard from receiving its customer project list.
      const {data:presence,error:presenceError}=await adminDb.from("project_presence").select("project_id,is_typing,last_seen").eq("participant_role","customer");
      if(presenceError) console.error("Optional customer presence lookup failed:", presenceError);
      return json({ projects: projects || [], messages, presence: presenceError ? [] : (presence || []) });
    }

    if (action === "admin_delivery") {
      const projectId = String(body.projectId || "");
      const title = String(body.title || "").trim().slice(0, 160);
      const previewUrl = String(body.previewUrl || "").trim().slice(0, 2000);
      const downloadUrl = String(body.downloadUrl || "").trim().slice(0, 2000);
      const notes = String(body.notes || "").trim().slice(0, 4000);
      const validHttp = (v: string) => !v || /^https:\/\//i.test(v);
      const validStorage = (v: string) => !v || (v.startsWith("storage://") && v.slice("storage://".length).startsWith(projectId + "/"));
      if (!projectId || title.length < 2 || !validHttp(previewUrl) || (!validHttp(downloadUrl) && !validStorage(downloadUrl))) return json({ error: "Weka kichwa na link sahihi ya HTTPS au faili lililopakiwa kwenye mradi huu." }, 400);
      const { data: project, error: projectError } = await adminDb.from("client_projects").select("id,project_code").eq("id", projectId).is("deleted_at", null).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Kazi haijapatikana." }, 404);
      const { data: delivery, error: deliveryInsertError } = await adminDb
        .from("project_deliveries")
        .insert({
          project_id: projectId,
          title,
          preview_url: previewUrl || null,
          download_url: downloadUrl || null,
          notes: notes || null,
        })
        .select("id")
        .single();
      if (deliveryInsertError) throw deliveryInsertError;

      const { error: statusUpdateError } = await adminDb
        .from("client_projects")
        .update({ status: "delivered", updated_at: new Date().toISOString() })
        .eq("id", projectId);
      if (statusUpdateError) {
        // Roll back the delivery row and its private file when publishing fails.
        await adminDb.from("project_deliveries").delete().eq("id", delivery.id);
        await removeSingleDeliveryFile(adminDb, projectId, downloadUrl);
        throw statusUpdateError;
      }

      await notifyAdminDevices(
        adminDb,
        url,
        anonKey,
        serviceKey,
        "Kazi imewasilishwa",
        "Delivery mpya imeongezwa kwa " + project.project_code + "."
      );
      return json({ success: true });
    }

    if (action === "admin_delete_message") {
      const projectId = String(body.projectId || "").trim();
      const messageId = String(body.messageId || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(messageId)) {
        return json({ error: "Kitambulisho cha mradi au ujumbe si sahihi." }, 400);
      }
      const { data: project, error: projectError } = await adminDb
        .from("client_projects").select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Mradi haujapatikana." }, 404);
      const { data: deletedRows, error: deleteError } = await adminDb
        .from("project_messages").delete().eq("id", messageId).eq("project_id", projectId).select("id");
      if (deleteError) throw deleteError;
      if (!deletedRows || deletedRows.length === 0) return json({ error: "Ujumbe haujapatikana au tayari umefutwa." }, 404);
      return json({ success: true, deletedMessageId: messageId });
    }

    if (action === "admin_message" || action === "admin_status") {
      const projectId = String(body.projectId || "");
      const { data: project, error: projectError } = await adminDb.from("client_projects").select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
      if (projectError) throw projectError;
      if (!project) return json({ error: "Kazi haijapatikana." }, 404);
      if (action === "admin_message") {
        const message = String(body.message || "").trim().slice(0, 5000);
        if (!message) return json({ error: "Andika jibu kwanza." }, 400);
        const { error } = await adminDb.from("project_messages").insert({ project_id: projectId, sender_role: "admin", message });
        if (error) throw error;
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
