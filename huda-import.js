(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.SR_SUPABASE_CONFIG || {};
  const client = window.supabase?.createClient?.(cfg.url, cfg.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage, storageKey: "sr-developers-crm-auth" }
  });
  let adminId = null, cancelled = false, rows = [], importSource = "HUDA Owner Database Import";
  const setStatus = (msg, error=false) => { $("importStatus").textContent=msg; $("importStatus").style.background=error?"#fff0f0":"#f4faf6"; };
  function parseCSV(text) {
    const out=[]; let row=[], field="", quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){ if(c==='"'&&text[i+1]==='"'){field+='"';i++;} else if(c==='"') quoted=false; else field+=c; }
      else if(c==='"') quoted=true;
      else if(c===','){row.push(field);field="";}
      else if(c==='\n'){row.push(field);out.push(row);row=[];field="";}
      else if(c!=='\r') field+=c;
    }
    if(field.length||row.length){row.push(field);out.push(row);}
    if(!out.length) return [];
    const headers=out.shift().map((h,i)=>String(h).replace(/^\uFEFF/,"").trim());
    return out.filter(r=>r.some(v=>String(v||"").trim())).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??""])));
  }
  async function verifyAdmin(){
    if(!client){$("adminState").textContent="Supabase configuration नहीं मिली।";return;}
    const {data:{session},error}=await client.auth.getSession();
    if(error||!session?.access_token){$("adminState").textContent="Admin Login नहीं मिला। पहले CRM में Admin Login करें, फिर यह पेज खोलें।";return;}
    const {data:userData,error:userErr}=await client.auth.getUser(session.access_token);
    if(userErr||!userData?.user){$("adminState").textContent="Login session verify नहीं हुआ। CRM में दोबारा Login करें।";return;}
    const {data:profile,error:profileErr}=await client.from("profiles").select("id,role,is_active,full_name").eq("id",userData.user.id).maybeSingle();
    if(profileErr||!profile||profile.role!=="admin"||profile.is_active!==true){$("adminState").textContent="केवल Active Admin इस Import का उपयोग कर सकता है।";return;}
    adminId=profile.id;$("adminState").textContent="Verified Admin: "+(profile.full_name||"Admin");$("startImport").disabled=!rows.length;
  }
  $("csvFile").addEventListener("change",async e=>{
    rows=[];$("startImport").disabled=true;
    const file=e.target.files?.[0]; if(!file)return;
    if(file.size>20*1024*1024){setStatus("CSV 20 MB से बड़ी है।",true);return;}
    try{
      rows=parseCSV((await file.text()).replace(/^\uFEFF/,""));
      if(!rows.length)throw new Error("CSV खाली है।");
      importSource=String(rows[0].CRM_Source||"HUDA Owner Database Import").trim();
      if(!rows.every(r=>String(r.CRM_Source||importSource).trim()===importSource))throw new Error("एक CSV में अलग-अलग CRM_Source नहीं हो सकते।");
      const hudaRequired=["Name","Father","Permanent","Correspondence","PlotNumber","SectorId","SubCategoryCode","CategoryCode","OCIssueDate","POCIssueDate","MobileNumber","MobileNumber_Normalized","email"];
      const medicalRequired=["Name","Permanent","MobileNumber","MobileNumber_Normalized","CRM_Source","StoreName","Locality","SourceRecordNumber"];
      const required=importSource==="Delhi NCR Medical Stores Contact List"?medicalRequired:hudaRequired;
      const missing=required.filter(k=>!(k in rows[0]));if(missing.length)throw new Error("CSV में जरूरी columns नहीं हैं: "+missing.join(", "));
      if(!["HUDA Owner Database Import","Delhi NCR Medical Stores Contact List"].includes(importSource))throw new Error("यह CRM import source समर्थित नहीं है: "+importSource);
      $("totalRows").textContent=rows.length.toLocaleString("en-IN");setStatus("CSV तैयार है: "+rows.length.toLocaleString("en-IN")+" rows · "+importSource);
      $("startImport").disabled=!adminId;
    }catch(err){rows=[];setStatus(err.message||"CSV पढ़ने में समस्या।",true);}
  });
  $("startImport").addEventListener("click",async()=>{
    if(!adminId||!rows.length)return;
    cancelled=false;$("startImport").disabled=true;$("cancelImport").disabled=false;
    let inserted=0,duplicates=0,invalid=0,processed=0;
    const {data:{session},error:sessionError}=await client.auth.getSession();
    if(sessionError||!session?.access_token){setStatus("Admin session समाप्त हो गया। दोबारा Login करें।",true);$("cancelImport").disabled=true;return;}
    const valid=rows.filter(r=>{const p=String(r.MobileNumber_Normalized||r.MobileNumber||"").replace(/\D/g,"").replace(/^91(?=\d{10}$)/,"").replace(/^0(?=\d{10}$)/,"");return /^[6-9]\d{9}$/.test(p);});
    invalid=rows.length-valid.length;
    const batches=Math.ceil(valid.length/500);
    for(let i=0;i<valid.length;i+=500){
      if(cancelled)break;
      const batch=valid.slice(i,i+500);
      try{
        const response=await fetch(cfg.url+"/functions/v1/admin-huda-bulk-import",{
          method:"POST",
          headers:{"Content-Type":"application/json","apikey":cfg.publishableKey,"Authorization":"Bearer "+session.access_token},
          body:JSON.stringify({source:importSource,records:batch})
        });
        const result=await response.json().catch(()=>({error:"Invalid server response"}));
        if(!response.ok||!result.success)throw new Error(result.error||"Batch failed");
        inserted+=Number(result.inserted||0);duplicates+=Number(result.skipped_existing||0)+Number(result.duplicate_in_batch||0);invalid+=Number(result.invalid||0);
        processed+=batch.length;
        $("inserted").textContent=inserted.toLocaleString("en-IN");$("duplicates").textContent=duplicates.toLocaleString("en-IN");$("invalid").textContent=invalid.toLocaleString("en-IN");
        $("progressBar").style.width=Math.round(processed/valid.length*100)+"%";
        $("progressText").textContent="Batch "+Math.ceil((i+1)/500)+" / "+batches+" · Processed "+processed.toLocaleString("en-IN")+" / "+valid.length.toLocaleString("en-IN");
        setStatus("Batch सफल: "+(i/500+1)+" · Inserted "+inserted+" · Existing/within-file duplicates "+duplicates);
      }catch(err){setStatus("Import यहाँ रुका: "+err.message+"। अब तक Inserted "+inserted+"। वही CSV दोबारा चलाने पर पहले से जुड़े नंबर skip होंगे।",true);break;}
    }
    $("cancelImport").disabled=true;
    if(cancelled)setStatus("Admin द्वारा रोका गया। Processed "+processed+"; Inserted "+inserted+".");
    else if(processed===valid.length&&valid.length)setStatus("Batch processing complete. Inserted "+inserted+", duplicates skipped "+duplicates+", invalid/missing "+invalid+". CRM database count verify करें।");
    else if(!valid.length)setStatus("Valid mobile number वाला कोई row नहीं मिला।",true);
    $("startImport").disabled=false;
  });
  $("cancelImport").addEventListener("click",()=>{cancelled=true;$("cancelImport").disabled=true;setStatus("Current batch पूरा होने के बाद import रुक जाएगा।");});
  verifyAdmin().catch(err=>{$("adminState").textContent="Admin verification error: "+(err.message||err);});
})();