/* GazOnRide · Group ride (Grup sürüşü)
 * Riders in the same Intercom group see each other on the map and get a
 * warning (banner + voice) when someone falls behind, goes off the route or
 * stops sending a position.
 *
 * Positions travel over the Intercom signaling connection (index.html
 * handleSignal → GaZonGroup.receive); nothing is stored on a server.
 * Pure helpers (relation / evaluate) are exported for the Node tests.
 */
(function(root){
"use strict";
var CFG={
 sendMs:4000,          // how often this rider's position is sent
 gapKm:1.5,            // farther than this from a rider = "geride kaldı"
 rearmKm:0.9,          // back within this = warning can fire again
 repeatMs:5*60*1000,   // still apart: remind every 5 min
 staleMs:90000,        // no position for this long = "konum gelmiyor"
 goneMs:10*60*1000,    // marker removed after this long without a position
 offKm:0.2,            // farther than this from the route = off route
 onRouteKm:0.08,       // within this = on the route
 sayGapMs:9000         // at most one spoken warning per this interval
};
var COLORS=["#1E88E5","#43A047","#8E24AA","#F4511E","#00ACC1","#FDD835","#6D4C41","#D81B60","#3949AB","#7CB342","#00897B"];

function rad(x){return x*Math.PI/180}
function havKm(a,b){var R=6371,dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon),x=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)*Math.sin(dLon/2);return 2*R*Math.asin(Math.min(1,Math.sqrt(x)))}
function bearingDeg(a,b){var y1=rad(a.lat),y2=rad(b.lat),dl=rad(b.lon-a.lon);return (Math.atan2(Math.sin(dl)*Math.cos(y2),Math.cos(y1)*Math.sin(y2)-Math.sin(y1)*Math.cos(y2)*Math.cos(dl))*180/Math.PI+360)%360}
function angleDiff(a,b){var d=Math.abs(((a-b)%360+360)%360);return d>180?360-d:d}
function fmtKm(km){return km>=10?Math.round(km)+" km":km.toFixed(1).replace(".",",")+" km"}

// Distance of p from the route and how far along the route it is (km).
var progCache={pts:null,cum:null};
function routeProgress(pts,p){
 if(!pts||pts.length<2||!p)return null;
 if(progCache.pts!==pts||!progCache.cum||progCache.cum.length!==pts.length){
  var cum=[0];for(var i=1;i<pts.length;i++)cum.push(cum[i-1]+havKm(pts[i-1],pts[i]));
  progCache={pts:pts,cum:cum};
 }
 var best=Infinity,bi=0;
 for(var j=0;j<pts.length;j++){var d=havKm(p,pts[j]);if(d<best){best=d;bi=j}}
 return {distKm:best,alongKm:progCache.cum[bi]};
}
// Where is "other" relative to me: behind / ahead / side / far.
function relation(me,heading,other,routePts){
 var d=havKm(me,other),out={distKm:d,side:"far",byRoute:false};
 var a=routeProgress(routePts,me),b=a&&routeProgress(routePts,other);
 if(a&&b&&a.distKm<0.3&&b.distKm<0.3){
  var diff=b.alongKm-a.alongKm;out.byRoute=true;
  out.side=diff<-0.05?"behind":diff>0.05?"ahead":"side";
  return out;
 }
 if(heading!=null&&isFinite(heading)&&d>0.02){
  var ang=angleDiff(bearingDeg(me,other),heading);
  out.side=ang>110?"behind":ang<70?"ahead":"side";
 }
 return out;
}
// One evaluation round. riders: {id:{name,lat,lon,t,off,...}} (mutated:
// warning flags). Returns the warnings to show, newest state in riders.
function evaluate(riders,me,heading,routePts,now,self){
 var alerts=[],ids=Object.keys(riders),fresh=[],cfg=CFG;self=self||{};
 ids.forEach(function(id){
  var r=riders[id];if(!r)return;
  var age=now-r.t;
  if(age>cfg.staleMs){
   if(!r.staleWarned){r.staleWarned=true;alerts.push({id:id,kind:"stale",text:r.name+" konumu 1 dakikadır gelmiyor"})}
   return;
  }
  r.staleWarned=false;
  if(!me)return;
  var rel=relation(me,heading,r,routePts);r.rel=rel;fresh.push(r);
  // Falling behind / far away.
  if(rel.distKm>cfg.gapKm){
   if(rel.side!=="ahead"&&(!r.gapWarned||now-(r.gapAt||0)>cfg.repeatMs)){
    r.gapWarned=true;r.gapAt=now;
    alerts.push({id:id,kind:"gap",text:rel.side==="behind"?r.name+" geride kaldı · "+fmtKm(rel.distKm):r.name+" gruptan uzaklaştı · "+fmtKm(rel.distKm)});
   }
  }else if(rel.distKm<cfg.rearmKm)r.gapWarned=false;
  // Off the route: the rider's own app says so, or (I navigate) the rider
  // was on my route and is now away from it.
  var p=routeProgress(routePts,r),offByMe=false;
  if(p){
   if(p.distKm<=cfg.onRouteKm){r.wasOnRoute=true;r.offCount=0}
   else if(r.wasOnRoute&&p.distKm>cfg.offKm)r.offCount=(r.offCount||0)+1;
   offByMe=(r.offCount||0)>=2;
  }
  var off=!!r.off||offByMe;
  if(off&&!r.offWarned){r.offWarned=true;alerts.push({id:id,kind:"off",text:r.name+" rotadan saptı"})}
  else if(!off&&(!p||p.distKm<=cfg.onRouteKm))r.offWarned=false;
 });
 // Everybody far ahead of me: I am the one behind.
 if(me&&fresh.length){
  var allAhead=fresh.every(function(r){return r.rel.distKm>cfg.gapKm&&r.rel.side==="ahead"});
  var nearest=Math.min.apply(null,fresh.map(function(r){return r.rel.distKm}));
  if(allAhead){
   if(!self.at||now-self.at>cfg.repeatMs){self.at=now;alerts.push({id:"self",kind:"self",text:"Gruptan geride kaldın · "+fmtKm(nearest)})}
  }else if(nearest<cfg.rearmKm)self.at=0;
 }
 return alerts;
}

var api={CFG:CFG,havKm:havKm,relation:relation,routeProgress:routeProgress,evaluate:evaluate,fmtKm:fmtKm};
if(typeof module!=="undefined"&&module.exports){module.exports=api;return}

// ---------------------------------------------------------------- browser
var riders={},selfState={},markers={},lastSend=0,adminGap=null,adminName="",gapKey="",colorOf={},nextColor=0,sendTimer=null,lastSay=0;
function H(){return root.GaZonGroupHost||{}}  // ride state exposed by index.html
function call(fn,arg){var h=H();try{return typeof h[fn]==="function"?h[fn](arg):undefined}catch(e){return undefined}}
function myPoint(){var p=call("point");return p&&isFinite(p.lat)&&isFinite(p.lon)?p:null}
function myHeading(){var h=call("heading");return h!=null&&isFinite(h)?h:null}
function activeRoute(){return call("route")||null}
function voiceObj(){return call("voice")}
function moving(){return !!call("moving")}
function myName(){return String(call("name")||"Sürücü").slice(0,40)}
// Warning distance: the group admin (the rider who created the Intercom
// group) chooses it; everybody else follows the admin's value.
var GAP_KEY="gazon_group_gap_km",GAP_CHOICES=[0.5,1,1.5,2,3,5];
function isAdmin(){var v=voiceObj();return !!(v&&v.room&&v.host)}
function ownGap(){var x=0;try{x=Number(localStorage.getItem(GAP_KEY))}catch(e){}return x>=0.2&&x<=20?x:1.5}
function currentGap(){return isAdmin()?ownGap():(adminGap||1.5)}
function applyGap(){var g=currentGap();CFG.gapKm=g;CFG.rearmKm=Math.max(0.15,g*0.6)}
function colorFor(id){if(!colorOf[id])colorOf[id]=COLORS[nextColor++%COLORS.length];return colorOf[id]}

function payload(){
 var p=myPoint();if(!p)return null;
 var fixAt=call("fixAt");if(fixAt&&Date.now()-fixAt>45000)return null;
 var out={lat:+p.lat.toFixed(6),lon:+p.lon.toFixed(6),n:myName(),v:1};
 if(isAdmin()){out.adm=1;out.gap=ownGap()}
 var h=myHeading();if(h!=null&&isFinite(h))out.h=Math.round(h);
 if(activeRoute()){var off=call("offRouteKm",p);if(off!=null&&isFinite(off)){out.nav=1;out.off=off>CFG.offKm?1:0}}
 return out;
}
function send(){
 var v=voiceObj();
 if(!v||!v.room||!v.ws||v.ws.readyState!==1)return;
 var pos=payload();if(!pos)return;
 lastSend=Date.now();
 Object.keys(v.members||{}).forEach(function(id){call("send",{type:"signal",to:id,data:{kind:"ice",pos:pos}})});
}
function tick(){
 send();
 var now=Date.now();
 Object.keys(riders).forEach(function(id){if(now-riders[id].t>CFG.goneMs)left(id)});
 paintMarkers();toNative();
 applyGap();
 if(moving()){
  var alerts=evaluate(riders,myPoint(),myHeading(),activeRoute(),now,selfState);
  if(alerts.length)warn(alerts.map(function(a){return a.text}));
 }
 renderList();
}
function ensureTimer(){if(!sendTimer)sendTimer=setInterval(tick,CFG.sendMs)}

function receive(from,pos,member){
 if(!from||!pos)return;
 var lat=Number(pos.lat),lon=Number(pos.lon);
 if(!isFinite(lat)||!isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
 var name=String(pos.n||(member&&member.name)||"Sürücü").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,40)||"Sürücü";
 // The same rider reconnected with a new id: drop the old entry.
 Object.keys(riders).forEach(function(id){if(id!==from&&riders[id].name===name&&riders[id].t<Date.now()-5000)left(id)});
 var r=riders[from]||(riders[from]={id:from});
 r.name=name;r.lat=lat;r.lon=lon;r.t=Date.now();
 r.h=pos.h!=null&&isFinite(Number(pos.h))?Number(pos.h):null;
 r.nav=!!pos.nav;r.off=!!pos.off;
 var gp=Number(pos.gap);
 if(pos.adm&&gp>=0.2&&gp<=20){r.admin=true;if(adminGap!==gp){adminGap=gp;applyGap()}adminName=name}
 ensureTimer();paintMarker(from);toNative();renderList();
 // Timers can be throttled while another screen (native navigation) is in
 // front; incoming positions still arrive, so answer with ours.
 if(Date.now()-lastSend>3500)send();
}
// Android native navigation screen draws the same riders (GroupMapLayer).
function toNative(){
 var b=root.AndroidBridge;if(!b||typeof b.groupRiders!=="function")return;
 var now=Date.now(),out=Object.keys(riders).map(function(id){var r=riders[id];return {id:id,name:r.name,lat:r.lat,lon:r.lon,color:colorFor(id),stale:now-r.t>CFG.staleMs}});
 try{b.groupRiders(JSON.stringify(out))}catch(e){}
}
function left(id){
 delete riders[id];
 if(markers[id]){try{markers[id].setMap(null)}catch(e){}delete markers[id]}
 renderList();toNative();
}
function clear(){Object.keys(riders).forEach(left);riders={};selfState={};adminGap=null;adminName="";gapKey="";renderGap();}
function sendNow(){ensureTimer();setTimeout(send,600)}

function paintMarker(id){
 var r=riders[id],map=call("map");
 if(!r||!map||!root.google||!google.maps)return;
 var stale=Date.now()-r.t>CFG.staleMs;
 var icon={path:google.maps.SymbolPath.CIRCLE,scale:11,fillColor:colorFor(id),fillOpacity:stale?.45:1,strokeColor:"#ffffff",strokeWeight:3,labelOrigin:new google.maps.Point(0,0)};
 var label={text:(r.name.charAt(0)||"?").toLocaleUpperCase("tr-TR"),color:"#ffffff",fontSize:"12px",fontWeight:"800"};
 var m=markers[id],pos={lat:r.lat,lng:r.lon};
 if(!m){m=markers[id]=new google.maps.Marker({map:map,position:pos,icon:icon,label:label,title:r.name,zIndex:900,optimized:true})}
 else{m.setPosition(pos);m.setIcon(icon);m.setLabel(label);m.setTitle(r.name);if(m.getMap()!==map)m.setMap(map)}
}
function paintMarkers(){Object.keys(riders).forEach(paintMarker)}

function warn(texts){
 var el=document.getElementById("grGroupAlert");
 if(!el){el=document.createElement("div");el.id="grGroupAlert";el.setAttribute("role","alert");document.body.appendChild(el)}
 el.innerHTML="";
 texts.forEach(function(t){var d=document.createElement("div");d.textContent=t;el.appendChild(d)});
 el.classList.add("show");
 clearTimeout(el._t);el._t=setTimeout(function(){el.classList.remove("show")},7000);
 try{if(navigator.vibrate)navigator.vibrate([180,90,180])}catch(e){}
 var now=Date.now();
 if(now-lastSay>CFG.sayGapMs){lastSay=now;call("speak",texts.join(". "))}
 var b=root.AndroidBridge;if(b&&typeof b.groupAlert==="function")try{b.groupAlert(texts.join(" · "))}catch(e){}
}

// "Gruptakiler" list on the Intercom screen.
function renderGap(){
 var box=document.getElementById("grGroupGap");if(!box)return;
 var v=voiceObj(),admin=isAdmin(),g=currentGap();
 var key=(v&&v.room?"r":"")+admin+"|"+g+"|"+adminName;
 if(key===gapKey&&box.childNodes.length)return;gapKey=key;
 box.innerHTML="";
 if(!v||!v.room)return;
 var t=document.createElement("div");t.className="sub";t.style.margin="2px 0 8px";
 if(admin){
  t.textContent="Geride kalma uyarısı mesafesi (grup yöneticisi sensin, tüm grup bu değeri kullanır):";
  box.appendChild(t);
  var row=document.createElement("div");row.className="grGapChips";
  GAP_CHOICES.forEach(function(km){
   var b=document.createElement("button");b.type="button";b.textContent=String(km).replace(".",",")+" km";
   if(Math.abs(km-g)<1e-6)b.className="on";
   b.onclick=function(){try{localStorage.setItem(GAP_KEY,String(km))}catch(e){}applyGap();gapKey="";renderGap();send()};
   row.appendChild(b);
  });
  box.appendChild(row);
 }else{
  t.textContent="Geride kalma uyarısı: "+fmtKm(g)+(adminGap?" · grup yöneticisi "+(adminName||"")+" ayarladı":" · varsayılan (grup yöneticisi değiştirebilir)");
  box.appendChild(t);
 }
}
function renderList(){
 renderGap();
 var box=document.getElementById("grGroupList");if(!box)return;
 var ids=Object.keys(riders);
 var v=voiceObj(),me=myPoint(),now=Date.now();
 if(!v||!v.room){box.innerHTML='<div class="sub">Gruba katılınca gruptakilerin konumu haritada görünür.</div>';return}
 if(!ids.length){box.innerHTML='<div class="sub">Henüz konum gelmedi. Gruptakilerin uygulaması güncel olmalı ve konumları açık olmalı.</div>';return}
 box.innerHTML="";
 ids.sort(function(a,b){return riders[a].name.localeCompare(riders[b].name,"tr")}).forEach(function(id){
  var r=riders[id],row=document.createElement("div");row.className="grGroupRow";
  var dot=document.createElement("i");dot.style.background=colorFor(id);
  var name=document.createElement("b");name.textContent=r.name+(r.admin?" · yönetici":"");
  var info=document.createElement("span");
  var bits=[];
  if(now-r.t>CFG.staleMs)bits.push("konum gelmiyor");
  else if(me){var rel=relation(me,myHeading(),r,activeRoute());bits.push(fmtKm(rel.distKm)+(rel.side==="behind"?" geride":rel.side==="ahead"?" önde":""))}
  if(r.off)bits.push("rota dışında");
  info.textContent=bits.join(" · ")||"bağlı";
  row.appendChild(dot);row.appendChild(name);row.appendChild(info);
  row.onclick=function(){var map=call("map");if(map)try{map.panTo({lat:r.lat,lng:r.lon})}catch(e){}};
  box.appendChild(row);
 });
}

(function css(){
 var st=document.createElement("style");
 st.textContent=
  "#grGroupAlert{position:fixed;left:50%;top:calc(var(--gr-safe-top,0px) + env(safe-area-inset-top,0px) + 12px);transform:translate(-50%,-140%);z-index:4000;"+
  "width:min(440px,calc(100% - 24px));background:#E8322E;color:#fff;border-radius:16px;padding:12px 16px;font:800 15px/1.35 system-ui,sans-serif;"+
  "box-shadow:0 12px 30px #0005;transition:transform .25s ease;pointer-events:none}"+
  "#grGroupAlert.show{transform:translate(-50%,0)}#grGroupAlert div+div{margin-top:4px}"+
  ".grGroupRow{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line,#2b3039);cursor:pointer}"+
  ".grGroupRow:first-child{border-top:0}.grGroupRow i{width:14px;height:14px;border-radius:50%;flex:0 0 14px;border:2px solid #fff;box-shadow:0 0 0 1px #0003}"+
  ".grGapChips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.grGapChips button{border:1px solid var(--line,#2b3039);background:transparent;color:inherit;border-radius:12px;padding:8px 12px;font-weight:800;font-size:13px}"+
  ".grGapChips button.on{background:var(--accent,#ff5a1f);border-color:var(--accent,#ff5a1f);color:#fff}"+
  ".grGroupRow b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.grGroupRow span{font-size:12.5px;color:var(--muted,#949ca8);white-space:nowrap}";
 document.head.appendChild(st);
})();

root.GaZonGroup={receive:receive,left:left,clear:clear,sendNow:sendNow,renderList:renderList,riders:function(){return riders},CFG:CFG,evaluate:evaluate,relation:relation};
})(typeof window!=="undefined"?window:globalThis);
