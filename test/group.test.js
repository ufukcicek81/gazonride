"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const G=require("../gazon-group.js");
// Straight road north, ~0.1 km between points, 20 km long.
const route=[];for(let i=0;i<=200;i++)route.push({lat:40+i*0.0009,lon:30});
const at=(km,eastKm)=>({lat:40+km*0.009,lon:30+(eastKm||0)*0.01175});
const now=1e12;
const rider=(name,p,extra)=>Object.assign({name,lat:p.lat,lon:p.lon,t:now},extra||{});

test("relation: along the route decides behind / ahead",()=>{
 assert.equal(G.relation(at(10),0,at(7),route).side,"behind");
 assert.equal(G.relation(at(10),0,at(12),route).side,"ahead");
 assert.ok(G.relation(at(10),0,at(7),route).byRoute);
});
test("relation: without a route the heading decides",()=>{
 assert.equal(G.relation(at(10),0,at(7),null).side,"behind");
 assert.equal(G.relation(at(10),180,at(7),null).side,"ahead");
 assert.equal(G.relation(at(10),null,at(7),null).side,"far");
});
test("gap: rider 2.5 km behind is reported once, again after re-joining",()=>{
 const rs={a:rider("Ali",at(7.5))};
 let al=G.evaluate(rs,at(10),0,route,now);
 assert.equal(al.length,1);assert.equal(al[0].kind,"gap");assert.match(al[0].text,/Ali geride kaldı · 2,5 km/);
 assert.equal(G.evaluate(rs,at(10),0,route,now+4000).length,0,"no repeat");
 Object.assign(rs.a,at(9.8),{t:now+8000});
 assert.equal(G.evaluate(rs,at(10),0,route,now+8000).length,0);
 Object.assign(rs.a,at(7),{t:now+12000});
 assert.equal(G.evaluate(rs,at(10),0,route,now+12000).length,1,"re-armed");
});
test("gap: the rider who is behind hears 'Gruptan geride kaldın', not one per rider",()=>{
 const rs={a:rider("Ali",at(10)),b:rider("Veli",at(10.2))};
 const al=G.evaluate(rs,at(7),0,route,now);
 assert.equal(al.length,1);assert.equal(al[0].kind,"self");assert.match(al[0].text,/Gruptan geride kaldın · 3,0 km/);
});
test("riders close together: no warning",()=>{
 const rs={a:rider("Ali",at(9.6)),b:rider("Veli",at(10.4))};
 assert.equal(G.evaluate(rs,at(10),0,route,now).length,0);
});
test("off route: seen on my route, then 300 m away twice",()=>{
 const rs={a:rider("Ali",at(9.5))};
 assert.equal(G.evaluate(rs,at(10),0,route,now).length,0);
 Object.assign(rs.a,at(9.6,0.3),{t:now+4000});
 assert.equal(G.evaluate(rs,at(10),0,route,now+4000).length,0,"one sample is not enough");
 Object.assign(rs.a,at(9.7,0.35),{t:now+8000});
 const al=G.evaluate(rs,at(10),0,route,now+8000);
 assert.equal(al.length,1);assert.equal(al[0].kind,"off");assert.equal(al[0].text,"Ali rotadan saptı");
 assert.equal(G.evaluate(rs,at(10),0,route,now+12000).length,0,"once");
});
test("off route: the rider's own app reports it (I have no route)",()=>{
 const rs={a:rider("Ali",at(9.5),{off:true})};
 const al=G.evaluate(rs,at(10),0,null,now);
 assert.equal(al.length,1);assert.equal(al[0].kind,"off");
});
test("a rider never on my route is not 'off route'",()=>{
 const rs={a:rider("Ali",at(9.5,0.5))};
 assert.equal(G.evaluate(rs,at(10),0,route,now).length,0);
 Object.assign(rs.a,{t:now+4000});
 assert.equal(G.evaluate(rs,at(10),0,route,now+4000).length,0);
});
test("stale: no position for 90 s",()=>{
 const rs={a:rider("Ali",at(9.8))};
 const al=G.evaluate(rs,at(10),0,route,now+95000);
 assert.equal(al.length,1);assert.equal(al[0].kind,"stale");
 assert.equal(G.evaluate(rs,at(10),0,route,now+99000).length,0,"once");
});
