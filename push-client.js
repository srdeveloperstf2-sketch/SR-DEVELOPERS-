(() => {
 const native=window.Capacitor?.Plugins?.PushNotifications;
 let registeredToken=null,ready=false,registering=false,listenersInstalled=false;
 const config=window.SR_SUPABASE_CONFIG||{};
 function showForegroundAlert(n){
  try{
   const title=String(n?.title||n?.notification?.title||"S.R. Developers CRM Notification").slice(0,120);
   const body=String(n?.body||n?.notification?.body||"नई CRM activity").slice(0,500);
   let el=document.getElementById("srForegroundPushAlert");
   if(!el){
    const style=document.createElement("style");
    style.textContent=`#srForegroundPushAlert{position:fixed;top:12px;left:12px;right:12px;z-index:100000;background:#145b3d;color:#fff;border-radius:14px;padding:14px 16px;box-shadow:0 8px 30px #0004;font:14px system-ui;display:flex;gap:12px;align-items:flex-start}#srForegroundPushAlert button{border:0;background:transparent;color:white;font-size:20px;cursor:pointer}#srForegroundPushAlert strong{display:block;margin-bottom:4px}`;
    document.head.appendChild(style);
    el=document.createElement("div");el.id="srForegroundPushAlert";el.setAttribute("role","alert");el.setAttribute("aria-live","assertive");
    el.innerHTML='<div style="flex:1;min-width:0"><strong></strong><span></span></div><button type="button" aria-label="Close notification">×</button>';
    el.querySelector("button").onclick=()=>el.remove();document.body.appendChild(el);
   }
   el.querySelector("strong").textContent=title;el.querySelector("span").textContent=body;
   if(navigator.vibrate)navigator.vibrate([160,70,160]);
   if(el._srTimer)clearTimeout(el._srTimer);
   el._srTimer=setTimeout(()=>el.remove(),10000);
  }catch(e){console.warn("Foreground CRM notification display failed",e)}
 }

 const platform=()=>window.Capacitor?.getPlatform?.()==="ios"?"ios":"android";
 async function session(){const c=window.srAuthClient; if(!c)return null;const {data}=await c.auth.getSession();return data?.session||null}
 async function call(action,token,extra={},accessTokenOverride){
  const s=accessTokenOverride?{access_token:accessTokenOverride}:await session();if(!s?.access_token||!config.url||!config.publishableKey)throw new Error("Push registration needs active CRM login");
  const r=await fetch(config.url+"/functions/v1/register-push-device",{method:"POST",headers:{"Content-Type":"application/json","apikey":config.publishableKey,"Authorization":"Bearer "+s.access_token},body:JSON.stringify({action,token,platform:platform(),label:"S.R. CRM Android",...extra})});
  if(!r.ok)throw new Error("Device token endpoint failed "+r.status);
  return r.json();
 }
 async function installListeners(){
  if(listenersInstalled)return;
  await native.addListener("registration",async ({value})=>{
   const token=String(value||"").trim();if(!token)return;
   registeredToken=token;
   try{
    await call("register",token);
    try{localStorage.setItem("sr.crm.push.token",token)}catch(storageError){console.warn("Push token local persistence unavailable",storageError)}
    console.info("CRM push token registered (token not logged)")
   }catch(e){console.error("Push token registration error",e)}
  });
  await native.addListener("registrationError",e=>console.error("Push registration error",e));
  await native.addListener("pushNotificationReceived",n=>{showForegroundAlert(n);window.dispatchEvent(new CustomEvent("sr-push-received",{detail:n}));});
  await native.addListener("pushNotificationActionPerformed",a=>window.dispatchEvent(new CustomEvent("sr-push-action",{detail:a})));
  listenersInstalled=true;
 }
 async function register(){
  if(!native||registering)return;
  // Do not invoke the native Firebase plugin in builds that have no matching google-services.json.
  if(window.SR_FCM_CONFIGURED!==true){ready=false;console.info("FCM disabled: Android Firebase configuration not packaged");return;}
  registering=true;
  try{
   const status=await native.checkPermissions();
   const permission=status.receive==="granted" ? status : await native.requestPermissions();
   if(permission.receive!=="granted"){ready=false;console.info("FCM permission not granted; registration can be retried");return}
   if(platform()==="android"&&native.createChannel){await native.createChannel({id:"crm-push",name:"CRM Alerts",description:"S.R. Developers CRM push alerts",importance:5});}
   await installListeners();
   await native.register();
   ready=true;
  }catch(e){ready=false;console.error("Push setup error",e)}
  finally{registering=false}
 }
 async function revoke(accessTokenOverride){
  let t=registeredToken;
  try{if(!t)t=localStorage.getItem("sr.crm.push.token")}catch{}
  ready=false;
  if(t){
   try{
    await call("revoke",t,{},accessTokenOverride);
    registeredToken=null;
    try{localStorage.removeItem("sr.crm.push.token")}catch{}
    if(native.unregister)await native.unregister();
   }catch(e){console.warn("Token revocation deferred; server token cleanup required",e)}
  }else registeredToken=null;
 }
 window.addEventListener("sr-auth-ready",register);
 window.addEventListener("sr-auth-logout",event=>revoke(event?.detail?.accessToken));
 window.srPushRegistration={register,revoke};
})();