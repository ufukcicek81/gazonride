(function(){
"use strict";
var url=window.GAZONRIDE_SUPABASE_URL||"", key=window.GAZONRIDE_SUPABASE_KEY||"";
var configured=!!(url&&key&&window.supabase&&window.supabase.createClient);
var client=configured?window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
var resolved=false,resolveReady,ready=new Promise(function(r){resolveReady=r});
var state={configured:configured,user:null,profile:null,role:"member"};

function pathName(){return (location.pathname.split("/").pop()||"index.html").toLowerCase()}
// Guest mode: the app is usable without an account (rides stay on this
// device). Account-only actions still send the rider to login.html.
function isGuest(){try{return localStorage.getItem("gazon_guest")==="1"}catch(e){return false}}
function setGuest(on){try{if(on)localStorage.setItem("gazon_guest","1");else localStorage.removeItem("gazon_guest")}catch(e){}}
function redirectLogin(){if(pathName()==="login.html")return;var next=encodeURIComponent(location.href);location.replace("login.html?next="+next)}
function saveLocalProfile(p){
 if(!p)return;
 var old={};try{old=JSON.parse(localStorage.getItem("gazon_profile")||"{}")||{}}catch(e){}
 var out=Object.assign({},old,{name:p.name||old.name||"GazOnRide sürücüsü",bike:p.bike||old.bike||"Motosiklet"});
 if(p.avatar_url)out.avatar=p.avatar_url;
 if(p.motor_data){if(Array.isArray(p.motor_data.motors)&&p.motor_data.motors.length){out.motors=p.motor_data.motors;out.activeMotorIndex=Number(p.motor_data.activeMotorIndex||0);out.motor=out.motors[out.activeMotorIndex]||out.motors[0]}else out.motor=Object.assign({},old.motor||{},p.motor_data);}
 localStorage.setItem("gazon_profile",JSON.stringify(out))
}
function syncUi(){
 var p=state.profile||{},w=document.getElementById("homeWelcome");if(w)w.textContent=p.name?"Merhaba, "+p.name:"GazOnRide";
 var adminBtn=document.getElementById("homeAdmin");if(adminBtn)adminBtn.style.display=state.role==="admin"?"flex":"none";
 var mn=document.getElementById("motorName"),mm=document.getElementById("motorModel"),md=p.motor_data||{};
 if(mn)mn.textContent=md.brand||((p.bike||"Motosiklet").split(" ")[0]||"Motosiklet");
 if(mm)mm.textContent=md.model||String(p.bike||"").replace(String(mn&&mn.textContent||""),"").trim()||"Motor bilgilerini gir";
 if(typeof window.updateHomeProfileUI==="function")window.updateHomeProfileUI();
}
async function ensureProfile(user){
 var meta=user.user_metadata||{},fallback={id:user.id,name:meta.name||"GazOnRide sürücüsü",bike:meta.bike||"Motosiklet"};
 var res=await client.from("profiles").select("id,name,bike,avatar_url,motor_data").eq("id",user.id).maybeSingle();
 if(res.error)throw res.error;
 if(!res.data){
   var ins=await client.from("profiles").insert(fallback).select("id,name,bike,avatar_url,motor_data").single();
   if(ins.error)throw ins.error;
   res.data=ins.data;
 }
 var adm=await client.from("admin_users").select("user_id").eq("user_id",user.id).maybeSingle();
 var role=adm.data?"admin":"member";
 state.profile={uid:user.id,email:user.email||"",name:res.data.name||fallback.name,bike:res.data.bike||fallback.bike,avatar_url:res.data.avatar_url||"",motor_data:res.data.motor_data||{},role:role};
 state.role=role;saveLocalProfile(state.profile);syncUi();touchLastSeen();return state.profile;
}
// "Last seen" for the admin panel (supabase/2026-11-07-uye-son-giris.sql);
// at most every 30 min; silently skipped until that SQL is installed.
function touchLastSeen(){
 try{var t=Number(localStorage.getItem("gazon_seen_at")||0);if(Date.now()-t<30*60000)return;localStorage.setItem("gazon_seen_at",String(Date.now()))}catch(e){}
 try{client.rpc("touch_last_seen").then(function(){},function(){})}catch(e){}
}
/* Cloud down (e.g. the free Supabase project paused after a quiet week):
 * a rider who was signed in before must not be sent to a login page that
 * cannot work either. Rides, navigation, replay and intercom do not need the
 * cloud, so the app opens with a notice instead. */
function hadAccount(){try{return localStorage.getItem("gazon_had_account")==="1"}catch(e){return false}}
function cloudReachable(){
 if(!configured)return Promise.resolve(false);
 var ctrl=typeof AbortController!=="undefined"?new AbortController():null,t=setTimeout(function(){if(ctrl)ctrl.abort()},6000);
 return fetch(url.replace(/\/$/,"")+"/auth/v1/health",{headers:{apikey:key},cache:"no-store",signal:ctrl?ctrl.signal:undefined})
  .then(function(r){return r.ok},function(){return false}).finally(function(){clearTimeout(t)});
}
function offlineNotice(){
 if(document.getElementById("grCloudOffline"))return;
 var d=document.createElement("div");d.id="grCloudOffline";d.setAttribute("role","status");
 d.style.cssText="position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:20001;padding:10px 14px;border-radius:14px;background:#78350F;color:#FEF3C7;font:600 13px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35)";
 d.textContent="Bulut hesabına şu an ulaşılamıyor. Sürüşlerin telefonda kaydediliyor; topluluk ve senkronizasyon geçici olarak kapalı.";
 d.onclick=function(){d.remove()};
 (document.body||document.documentElement).appendChild(d);
 setTimeout(function(){if(d.parentNode)d.remove()},12000);
}
async function applySession(session){
 state.user=session&&session.user?session.user:null;
 state.profile=null;state.role="member";
 if(state.user){try{await ensureProfile(state.user)}catch(e){console.warn("profile",e)}}
 if(!resolved){resolved=true;resolveReady(state)}
 var page=pathName();
 if(state.user){setGuest(false);try{localStorage.setItem("gazon_had_account","1")}catch(e){}}
 state.guest=!state.user&&isGuest();
 if(!state.user&&page!=="login.html"&&!isGuest()){
  if(hadAccount()&&!(await cloudReachable())){state.offline=true;if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",offlineNotice);else offlineNotice();return}
  redirectLogin();
 }
 if(state.user&&page==="login.html"){
   var qs=new URLSearchParams(location.search);if(qs.get("recovery")!=="1"){var n=qs.get("next");location.replace(n||"index.html");}
 }
}
async function register(email,password,name,bike){
 if(!configured)throw new Error("Supabase bağlantısı hazır değil.");
 var redirect=new URL("login.html",location.href).href;
 var r=await client.auth.signUp({email:email,password:password,options:{data:{name:name||"GazOnRide sürücüsü",bike:bike||"Motosiklet"},emailRedirectTo:redirect}});
 if(r.error)throw r.error;
 if(r.data.session)await applySession(r.data.session);
 return {user:r.data.user,session:r.data.session,needsVerification:!r.data.session};
}
async function login(email,password){
 if(!configured)throw new Error("Supabase bağlantısı hazır değil.");
 var r=await client.auth.signInWithPassword({email:email,password:password});
 if(r.error)throw r.error;await applySession(r.data.session);return r.data.user;
}
async function socialLogin(provider){
 if(!configured)throw new Error("Supabase bağlantısı hazır değil.");
 provider=String(provider||"").toLowerCase();
 if(["google","apple"].indexOf(provider)<0)throw new Error("Desteklenmeyen giriş yöntemi.");
 var isAndroid=!!(window.AndroidBridge&&typeof window.AndroidBridge.openOAuth==="function");
 var redirectTo=isAndroid?"gazonride://auth/callback":location.href;
 var r=await client.auth.signInWithOAuth({provider:provider,options:{redirectTo:redirectTo,skipBrowserRedirect:isAndroid}});
 if(r.error)throw r.error;
 if(isAndroid&&r.data&&r.data.url)window.AndroidBridge.openOAuth(r.data.url);
 return r.data;
}
async function completeOAuthCallback(callbackUrl){
 if(!configured||!callbackUrl)return false;
 try{
  var u=new URL(callbackUrl),hash=new URLSearchParams((u.hash||"").replace(/^#/,"")),query=u.searchParams;
  var err=hash.get("error_description")||query.get("error_description")||hash.get("error")||query.get("error");
  if(err)throw new Error(decodeURIComponent(err));
  var access=hash.get("access_token"),refresh=hash.get("refresh_token");
  if(access&&refresh){
   var sr=await client.auth.setSession({access_token:access,refresh_token:refresh});
   if(sr.error)throw sr.error;
   await applySession(sr.data.session);
   location.replace("index.html");
   return true;
  }
  var code=query.get("code");
  if(code){
   var er=await client.auth.exchangeCodeForSession(code);
   if(er.error)throw er.error;
   await applySession(er.data.session);
   location.replace("index.html");
   return true;
  }
  throw new Error("OAuth dönüş bilgisi bulunamadı.");
 }catch(e){
  console.error("OAuth callback",e);
  try{localStorage.setItem("gazon_oauth_error",e.message||String(e));}catch(_){}
  location.replace("login.html?oauth_error=1");
  return false;
 }
}
async function resetPassword(email){
 if(!configured)throw new Error("Supabase bağlantısı hazır değil.");
 var redirect=new URL("login.html?recovery=1",location.href).href;
 var r=await client.auth.resetPasswordForEmail(email,{redirectTo:redirect});
 if(r.error)throw r.error;return true;
}
async function updatePassword(password){
 if(!configured)throw new Error("Supabase bağlantısı hazır değil.");
 var r=await client.auth.updateUser({password:password});
 if(r.error)throw r.error;return true;
}
// Google Play: members can delete their account (and everything they
// stored in the cloud) from the app. Rides kept only on this phone stay.
async function deleteAccount(){
 if(!configured)throw new Error("Bulut bağlantısı yok");
 await ready;if(!state.user)throw new Error("Giriş yapılmamış");
 var r=await client.rpc("delete_my_account");
 if(r.error)throw r.error;
 try{await client.auth.signOut()}catch(e){}
 try{["gazon_had_account","gazon_profile","gazon_intercom_active_v1"].forEach(function(k){localStorage.removeItem(k)})}catch(e){}
 setGuest(false);
 location.href="login.html?deleted=1";
}
async function logout(){setGuest(false);try{localStorage.removeItem("gazon_had_account")}catch(e){}if(configured)await client.auth.signOut();localStorage.removeItem("gazon_profile");location.href="login.html"}
async function saveProfile(name,bike){
 if(!state.user)throw new Error("Oturum bulunamadı.");
 var r=await client.from("profiles").update({name:name,bike:bike,updated_at:new Date().toISOString()}).eq("id",state.user.id).select("id,name,bike,avatar_url,motor_data").single();
 if(r.error)throw r.error;state.profile=Object.assign({},state.profile,r.data);saveLocalProfile(state.profile);syncUi();return state.profile;
}
async function claimFirstAdmin(){
 if(!state.user)throw new Error("Önce giriş yap.");
 var r=await client.rpc("claim_first_admin");if(r.error)throw r.error;
 if(r.data){await ensureProfile(state.user);return state.role==="admin"}return false;
}
function openAdmin(){if(!configured){alert("Supabase bağlantısı hazır değil.");return}location.href="admin.html"}
async function requireAdmin(){await ready;if(!state.user){redirectLogin();return false}return state.role==="admin"}

if(!configured){resolved=true;resolveReady(state)}
else{
 client.auth.onAuthStateChange(function(event,session){setTimeout(function(){applySession(session)},0)});
 client.auth.getSession().then(function(r){applySession(r.data.session)}).catch(function(e){console.error(e);if(!resolved){resolved=true;resolveReady(state)}});
}
window.GaZonAuth={isGuest:isGuest,setGuest:setGuest,configured:configured,state:state,ready:ready,client:client,register:register,login:login,socialLogin:socialLogin,completeOAuthCallback:completeOAuthCallback,resetPassword:resetPassword,updatePassword:updatePassword,logout:logout,deleteAccount:deleteAccount,saveProfile:saveProfile,claimFirstAdmin:claimFirstAdmin,openAdmin:openAdmin,requireAdmin:requireAdmin};
})();