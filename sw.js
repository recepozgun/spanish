/* La Ronda: the copy of the app that this device keeps, so that it opens with or without a connection.
   The app is one page. This worker stores that page and answers every visit from the stored copy. Whenever a
   visit is answered and there is a connection, it fetches the page again in the background; if the server's copy
   is a different one, it replaces the stored copy and tells the open page, which offers to reload.
   Nothing here depends on the version of the app: this file does not change when the app is updated. */
const CACHE="ronda-app-v1";
const APP=new URL("./",self.location).href;

self.addEventListener("install",e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.add(new Request(APP,{cache:"reload"}))).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",e=>{
  e.waitUntil(caches.keys()
    .then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&k.indexOf("ronda-app-")===0).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});

const tag=r=>r?(r.headers.get("etag")||r.headers.get("last-modified")||""):"";
let checking=null;
/* fetch the page again; keep it if it is not the copy already stored. Resolves true when a different page was stored */
function refresh(){
  if(checking) return checking;
  checking=(async()=>{
    const c=await caches.open(CACHE), old=await c.match(APP);
    const r=await fetch(new Request(APP,{cache:"no-cache"}));
    if(!r||!r.ok||r.redirected) return false;
    if(old&&tag(old)&&tag(old)===tag(r)) return false;
    let same=false;
    if(old){ try{ const a=await old.clone().text(), b=await r.clone().text(); same=(a===b); }catch(e){} }
    await c.put(APP,r.clone());
    if(!old||same) return false;
    const cl=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    cl.forEach(x=>{ try{ x.postMessage({ronda:"update"}); }catch(e){} });
    return true;
  })();
  const done=()=>{ checking=null; }; checking.then(done,done);
  return checking;
}

/* Everything that keeps the worker alive is handed over on the spot (respondWith, waitUntil), never after a wait:
   some browsers refuse a waitUntil that comes late, and a refusal there would lose the page itself. */
self.addEventListener("fetch",e=>{
  const q=e.request;
  if(q.method!=="GET") return;
  let u; try{ u=new URL(q.url); }catch(x){ return; }
  if(u.origin!==self.location.origin) return;
  const base=new URL(APP).pathname;
  if(u.pathname.indexOf(base)!==0) return;
  if(q.mode==="navigate"||u.pathname===base||u.pathname===base+"index.html"){
    let stored=false;
    const page=(async()=>{
      const c=await caches.open(CACHE), hit=await c.match(APP);
      if(hit){ stored=true; return hit; }
      const r=await fetch(q);
      if(r&&r.ok&&!r.redirected){ try{ await c.put(APP,r.clone()); }catch(x){} }
      return r;
    })();
    e.respondWith(page);
    e.waitUntil(page.then(()=>stored?refresh():false).catch(()=>false));
    return;
  }
  /* the few other files of the site (the manifest): the server's copy when there is one, the stored copy when not */
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    try{ const r=await fetch(q); if(r&&r.ok){ try{ await c.put(q,r.clone()); }catch(x){} } return r; }
    catch(x){ const hit=await c.match(q); if(hit) return hit; throw x; }
  })());
});
self.addEventListener("message",e=>{
  if(e.data&&e.data.ronda==="check") e.waitUntil(refresh().catch(()=>false));
});
