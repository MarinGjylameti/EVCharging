import { NextResponse } from "next/server";
import { backend, sameOrigin, sessionCookie } from "@/lib/backend";
import { boundedJson } from "@/lib/request-body";

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const resources = new Set(["stations","locations","administrators","drivers","summary","sessions","audit","prices","notifications"]);
async function proxy(path:string, init:RequestInit = {}) {
  try {
    const response = await backend(path,init);
    const result = NextResponse.json(await response.json().catch(()=>null),{status:response.status});
    result.headers.set("Cache-Control","no-store");
    if(response.status===401) result.cookies.delete(sessionCookie);
    return result;
  } catch {return NextResponse.json({code:"service_unavailable"},{status:503});}
}
export async function GET(request:Request) {
  const params = new URL(request.url).searchParams;
  const resource = params.get("resource") ?? "";
  if(resource === "analytics") {
    const query = new URLSearchParams();
    for(const key of ["period","date","from","until","timeZone"]) {
      const value = params.get(key); if(value===null) continue;
      if(value.length>100 || /[\x00-\x1f\x7f]/.test(value)
        || key==="period" && !["Daily","Weekly","Monthly","Custom"].includes(value)
        || ["date","from","until"].includes(key) && !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return NextResponse.json({code:"invalid_analytics_filter"},{status:400});
      query.set(key,value);
    }
    return proxy(`/admin/analytics?${query}`,{signal:request.signal});
  }
  if(resource === "logs") {
    const source=params.get("source"),identity=params.get("identity");
    if(source!==null&&!['OCPP','HTTP','Worker','System'].includes(source) || identity!==null&&(identity.length>40||/[\x00-\x1f\x7f]/.test(identity))) return NextResponse.json({code:"invalid_log_filter"},{status:400});
    const query=new URLSearchParams();if(source)query.set("source",source);if(identity)query.set("identity",identity);
    const mode=params.get("mode");
    if(mode!==null&&mode!=="history"&&mode!=="live")return NextResponse.json({code:"invalid_log_filter"},{status:400});
    if(mode==="history") {
      for(const key of ["level","traceId","connectionId","from","until","beforeId","limit"]) {
        const value=params.get(key);if(value===null)continue;
        if(value.length>100||/[\x00-\x1f\x7f]/.test(value)
          ||key==="level"&&!['Information','Warning','Error','Critical'].includes(value)
          ||key==="connectionId"&&!guid.test(value)
          ||(key==="beforeId"||key==="limit")&&(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value))||(key==="limit"&&Number(value)>1000))
          ||(key==="from"||key==="until")&&!Number.isFinite(Date.parse(value)))return NextResponse.json({code:"invalid_log_filter"},{status:400});
        query.set(key,value);
      }
      if(query.has("from")&&query.has("until")&&Date.parse(query.get("from")!)>Date.parse(query.get("until")!))return NextResponse.json({code:"invalid_log_filter"},{status:400});
    }
    return proxy(`/admin/logs${mode==="history"?"/history":""}?${query}`,{signal:request.signal});
  }
  if(resource === "device") {
    const id=params.get("id");
    if(!id || !guid.test(id)) return NextResponse.json({code:"invalid_resource"},{status:400});
    return proxy(`/admin/stations/${id}/device`,{signal:request.signal});
  }
  if(!resources.has(resource)) return NextResponse.json({code:"invalid_resource"},{status:400});
  if(resource==="notifications") return proxy("/me/notifications",{signal:request.signal});
  const query=new URLSearchParams();
  for(const key of ["stationId","locationId","status","from","until","driver","page"]) {
    const value=params.get(key);
    if(value!==null) {
      if(value.length>254 || key.endsWith("Id")&&!guid.test(value)) return NextResponse.json({code:"invalid_filter"},{status:400});
      query.set(key,value);
    }
  }
  return proxy(`/admin/${resource}?${query}`,{signal:request.signal});
}
export async function POST(request:Request) {
  if(!sameOrigin(request)) return NextResponse.json({code:"invalid_origin"},{status:403});
  let body:Record<string,unknown>;
  try {body=await boundedJson(request);} catch {return NextResponse.json({code:"invalid_body"},{status:400});}
  const {resource,operation,id,input}=body;
  if(!input || typeof input!=="object" || Array.isArray(input)) return NextResponse.json({code:"invalid_body"},{status:400});
  const validId=typeof id==="string"&&guid.test(id);
  let path:string; let method="POST";
  if (resource === "drivers" && validId && operation === "card") {
    path = `/admin/drivers/${id}/card`;
    method = "PUT";
  } else if(resource==="device" && validId && (operation==="provision"||operation==="control"||operation==="assignDriver"||operation==="updateIdentity")) {
    path=`/admin/stations/${id}/device`; if(operation==="control") method="PATCH";
    if(operation==="assignDriver") {path+="/driver";method="PUT";}
    if(operation==="updateIdentity") {path+="/identity";method="PUT";}
  } else if((resource==="locations"||resource==="administrators") && (operation==="create" || validId&&(operation==="update"||operation==="archive"))) {
    path=`/admin/${resource}${operation==="create"?"":`/${id}`}${operation==="archive"?"/archive":""}`;
    if(operation==="update") method="PATCH";
  } else return NextResponse.json({code:"invalid_operation"},{status:400});
  return proxy(path,{method,body:JSON.stringify(input),signal:request.signal});
}
