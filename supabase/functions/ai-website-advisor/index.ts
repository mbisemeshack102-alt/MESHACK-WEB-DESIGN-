// Supabase Edge Function: ai-website-advisor
// Configure OPENAI_API_KEY in Supabase Edge Function secrets before deployment.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try {
  const key=Deno.env.get("OPENAI_API_KEY");
  if(!key)return json({error:"OPENAI_API_KEY secret is missing."},503);
  const {message,packages}=await req.json();
  if(typeof message!=="string"||!message.trim())return json({error:"Please enter a message."},400);
  const resp=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4o-mini",messages:[{role:"system",content:"You are MESHACK WEB DESIGN's online AI assistant and expert tutor for web development and related technology. Answer broadly about web development, HTML, CSS, JavaScript, TypeScript, responsive design, accessibility, SEO, frontend/backend development, APIs, databases, hosting, domains, Git/GitHub, debugging, security, frameworks, design and project planning. Understand and respond in the language the visitor uses; support multilingual conversations and follow their requested language. Explain clearly at their skill level and provide examples or code when useful. Do not pretend to browse live internet or verify current facts unless tools actually provide that. Also help visitors understand MESHACK WEB DESIGN packages, services and payment terms. Only quote the package prices shown below; never invent prices, discounts, guarantees or timelines, or claim a booking/payment has been made. Payment terms generally shown are 50% deposit, 30% progress and 20% completion, but agreements may vary. For custom work, direct visitors to WhatsApp +255 616 097 900. Service packages currently shown on the website:\n"+(packages||"")},{role:"user",content:message}],temperature:0.5})});
  const raw=await resp.text();
  let result:any; try{result=JSON.parse(raw);}catch{result={};}
  if(!resp.ok){const detail=result?.error?.message||"No provider error details returned.";console.error("OpenAI provider error",resp.status,detail);return json({error:"OpenAI API error (HTTP "+resp.status+"): "+detail},502);}
  return json({reply:result.choices?.[0]?.message?.content||"I couldn't form a response."});
 } catch(e) {console.error("AI function error",e);return json({error:"Function error: "+(e instanceof Error?e.message:"unknown error")},500);}
});