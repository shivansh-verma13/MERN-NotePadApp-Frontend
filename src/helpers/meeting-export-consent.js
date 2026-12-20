const EXPORT_API="/notepad/notes-export/";
export function allowedMeetingOrigin(value) {
  try {
    const url=new URL(value);
    return url.origin===value&&(url.protocol==="https:"||((url.hostname==="localhost"||url.hostname==="127.0.0.1")&&url.protocol==="http:"))?value:null;
  } catch {return null;}
}
export function getMeetingExportRequest(event, origin, opener, requestType="notes-export:request") {
  const data=event.data;
  if(!origin || !opener || event.origin!==origin || event.source!==opener || !data || typeof data!=="object" ||
     Object.keys(data).length!==2 || data.type!==requestType || typeof data.proof!=="string" || !/^[A-Za-z0-9._~-]{16,4096}$/.test(data.proof)) return null;
  return data.proof;
}
export async function postMeetingExport(operation, proof, fetcher=fetch) {
  if (!["preview","confirm","decline"].includes(operation)) throw Error("Invalid operation");
  const res=await fetcher(EXPORT_API+operation,{method:"POST",credentials:"same-origin",cache:"no-store",
    headers:{"Content-Type":"application/json","X-Notes-Request":"1"},
    body:JSON.stringify(operation==="confirm"?{proof,consent:"save-this-recap"}:{proof})});
  return {ok:res.ok,status:res.status,body:res.ok?await res.json():null};
}
export function safeMeetingNoteUrl(value, origin) {
  try {
    if (typeof value!=="string") return null;
    const url=new URL(value,origin);
    return url.origin===origin && url.pathname==="/notes" && url.searchParams.getAll("note").length===1 &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(url.searchParams.get("note")??"") ? url.pathname+"?note="+encodeURIComponent(url.searchParams.get("note")) : null;
  } catch {return null;}
}
