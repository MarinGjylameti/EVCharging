"use client";

import { useEffect, useRef, useState } from "react";
import type { Language, Station } from "../../../../contracts/account";
import { hasAvailableConnector } from "@/lib/availability";
import { StationConnectors, stationLabels, stationStatusLabel } from "./station-connectors";
import type { Location } from "../../../../contracts/operations";
import { DeviceManager } from "../operations/device-manager";
import { useOperationsLive } from "../operations/use-operations-live";
import { operations } from "../operations/api";

type Draft = Pick<Station, "code"|"name"|"city"|"address"|"latitude"|"longitude"|"connectorType"|"connectorCount"|"powerKW"|"pricePerKWh"|"status"|"version"> & {locationId:string|null;reason:string};
const blank: Draft = {code:"",name:"",city:"",address:"",latitude:41.3275,longitude:19.8187,
  connectorType:"CCS2",connectorCount:1,powerKW:50,pricePerKWh:0.35,status:"Available",version:0,locationId:null,reason:""};
const draftKey = "greencharge.station-draft";
const statuses: Station["status"][] = ["Available","Occupied","Charging","OutOfService","Maintenance","Unknown"];
const formOf = (station: Station): Draft => ({code:station.code,name:station.name,city:station.city,
  address:station.address,latitude:station.latitude,longitude:station.longitude,connectorType:station.connectorType,
  connectorCount:station.connectorCount,powerKW:station.powerKW,pricePerKWh:station.pricePerKWh,
  status:station.status,version:station.version,locationId:station.locationId??null,reason:""});

export function StationManager({initial, language, canEdit, locations:initialLocations=[], superadmin=false, webSocketBaseUrl=""}: {initial:Station[];language:Language;canEdit:boolean;locations?:Location[];superadmin?:boolean;webSocketBaseUrl?:string}) {
  const sq = language === "sq";
  const [stations,setStations] = useState(initial);
  const [locations,setLocations] = useState(initialLocations);
  const live=useOperationsLive(async signal=>{const [points,places]=await Promise.all([operations<Station[]>("stations",signal),operations<Location[]>("locations",signal)]);if(!signal.aborted){setStations(points);setLocations(places);}});
  const [selectedId,setSelectedId] = useState<string|null>(initial[0]?.id ?? null);
  const [draft,setDraft] = useState<Draft>(initial[0] ? formOf(initial[0]) : blank);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const [filter,setFilter] = useState("");
  const [locationChosen,setLocationChosen] = useState(Boolean(initial[0]?.locationId));
  const [editorOpen,setEditorOpen] = useState(false);
  const baseline = useRef(JSON.stringify(initial[0] ? formOf(initial[0]) : blank));
  const editorRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const dirty = JSON.stringify(draft) !== baseline.current;
  const selected = stations.find(x=>x.id===selectedId);
  const shown = stations.filter(x=>(x.name+" "+x.code+" "+x.city).toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const active = stations.filter(x=>!x.isArchived).length;
  const available = stations.filter(x=>!x.isArchived&&hasAvailableConnector(x)).length;
  const place = locations.find(x=>x.id===draft.locationId);
  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(previous=>({...previous,[key]:value}));
  // The location owns the address and map point; the station keeps a copy for drivers.
  const chooseLocation = (id: string|null) => {
    const next = locations.find(x=>x.id===id);
    setDraft(previous=>({...previous,locationId:id,...(next?{city:next.city,address:next.address,latitude:next.latitude,longitude:next.longitude}:{})}));
    setLocationChosen(Boolean(next));
  };
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const returned = query.get("location");
    const saved = window.sessionStorage?.getItem(draftKey);
    if (!returned && !saved) return;
    window.sessionStorage?.removeItem(draftKey);
    window.history.replaceState(null, "", window.location.pathname);
    let restored: {selectedId:string|null;draft:Draft}|null = null;
    try { restored = saved ? JSON.parse(saved) : null; } catch { /* Start a new draft below. */ }
    const location = initialLocations.find(x=>x.id===returned && !x.isArchived);
    const base = restored?.draft ?? {...blank};
    const next = location ? {...base,locationId:location.id,city:location.city,address:location.address,latitude:location.latitude,longitude:location.longitude} : base;
    baseline.current = JSON.stringify(restored?.draft ?? blank);
    setSelectedId(restored?.selectedId ?? null); setDraft(next); setLocationChosen(Boolean(next.locationId)); setEditorOpen(true);
  }, [initialLocations]);
  function newLocation() {
    window.sessionStorage?.setItem(draftKey, JSON.stringify({selectedId,draft}));
    window.location.assign("/dashboard/locations?return=stations");
  }
  useEffect(() => {
    if (!selected || dirty || selected.version === draft.version) return;
    const next = formOf(selected); baseline.current = JSON.stringify(next); setDraft(next);
  }, [selected, dirty, draft.version]);
  function mayLeave() { return !busy && (!dirty || window.confirm(sq ? "Ke ndryshime të paruajtura. T'i lëmë pa ruajtur?" : "You have unsaved changes. Discard them?")); }
  function focusPanel(ref: React.RefObject<HTMLElement | null>) {
    requestAnimationFrame(() => {
      if (!window.matchMedia("(max-width: 700px)").matches) return;
      ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: "start" });
    });
  }
  function select(station: Station) { if (!mayLeave()) return; const next = formOf(station); baseline.current = JSON.stringify(next); setSelectedId(station.id); setDraft(next); setLocationChosen(Boolean(station.locationId)); setError(""); setMessage(""); setEditorOpen(true); focusPanel(editorRef); }
  function create() { if (!mayLeave()) return; const first = locations.find(x=>!x.isArchived); const next = first ? {...blank,locationId:first.id,city:first.city,address:first.address,latitude:first.latitude,longitude:first.longitude} : blank; baseline.current = JSON.stringify(next); setSelectedId(null); setDraft(next); setLocationChosen(Boolean(first)); setError(""); setMessage(""); setEditorOpen(true); focusPanel(editorRef); }
  function backToList() { if (!mayLeave()) return; const next = selected ? formOf(selected) : blank; baseline.current = JSON.stringify(next); setDraft(next); setEditorOpen(false); focusPanel(listRef); }
  async function send(operation:"create"|"update"|"archive"|"restore"|"delete") {
    if (busy || !canEdit) return;
    if (operation==="create" && !locationChosen) return;
    if (operation==="archive" && !window.confirm(sq?"Ta arkivojmë këtë pikë?":"Archive this station?")) return;
    if (operation==="delete" && !window.confirm(sq?"Ta fshijmë këtë pikë? Ajo nuk do të shfaqet më në listë, por historiku i karikimeve ruhet.":"Delete this station? It will no longer be listed, but its charging history is kept.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/stations", {method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(operation==="create" ? {operation,station:draft} : operation==="update" ?
          {operation,id:selectedId,station:draft} : {operation,id:selectedId,version:selected?.version})});
      if (response.status===401) { window.location.assign("/"); return; }
      const data = await response.json();
      if (!response.ok) {
        setError(response.status===412 ? (sq?"Pika ka ndryshuar. Rifresko faqen.":"The station changed. Refresh the page.") :
          data.code==="station_code_taken" ? (sq?"Ky kod përdoret tashmë.":"This code already exists.") :
          data.code==="station_busy" ? (sq?"Përfundo karikimin aktiv përpara këtij veprimi.":"Finish the active charge before this action.") :
          data.code==="location_assignment_required" ? (operation==="restore" ? (sq?"Vendndodhja e kësaj pike nuk është aktive. Riaktivizo vendndodhjen përpara pikës.":"This station's location is not active. Restore the location first.") : (sq?"Zgjidh një vendndodhje aktive.":"Choose an active location.")) :
          data.code==="station_not_archived" ? (sq?"Pika nuk është e arkivuar. Rifresko faqen.":"The station is not archived. Refresh the page.") :
          data.code==="device_connectors_locked" ? (sq?"Mund të shtosh lidhës te një pajisje fizike; lidhësit ekzistues nuk mund të hiqen.":"You can add connectors to a physical device; existing connectors cannot be removed.") :
          sq?"Kontrollo të dhënat dhe provo përsëri.":"Check the details and try again.");
        return;
      }
      const station = data as Station;
      if (operation==="delete") {
        setStations(previous=>previous.filter(x=>x.id!==station.id));
        baseline.current = JSON.stringify(blank); setSelectedId(null); setDraft(blank); setLocationChosen(false); setEditorOpen(false);
        setMessage(sq?"Pika u fshi. Historiku i saj ruhet.":"Station deleted. Its history is kept.");
        return;
      }
      setStations(previous=>previous.some(x=>x.id===station.id) ? previous.map(x=>x.id===station.id?station:x) : [...previous,station]);
      baseline.current = JSON.stringify(formOf(station)); setSelectedId(station.id); setDraft(formOf(station)); setLocationChosen(Boolean(station.locationId));
      setMessage(operation==="archive" ? (sq?"Pika u arkivua.":"Station archived.") :
        operation==="restore" ? (sq?"Pika u riaktivizua.":"Station restored.") :
        (sq?"Pika u ruajt.":"Station saved."));
    } catch { setError(sq?"Lidhja dështoi. Provo përsëri.":"Connection failed. Please retry."); }
    finally { setBusy(false); }
  }
  return <div className="workspace-body station-workspace">
    <span className="eyebrow">{sq?"RRJETI I KARIKIMIT":"CHARGING NETWORK"}</span>
    <div className="station-heading"><div><h1>{sq?"Pikat e karikimit":"Charging stations"}</h1>
      <p className="lead">{sq?"Koordinatat, lidhësit, çmimet dhe gjendja e pikave.":"Coordinates, connectors, prices and station status."}</p></div>
      {canEdit&&<button type="button" className="button-outline" onClick={create}>＋ {sq?"Shto pikë":"Add station"}</button>}</div>
    <div className="station-summary"><article><span>{sq?"PIKA AKTIVE":"ACTIVE STATIONS"}</span><strong>{active}</strong></article>
      <article><span>{sq?"TË LIRA":"AVAILABLE"}</span><strong>{available}</strong></article>
      <article><span>{sq?"QYTETE":"CITIES"}</span><strong>{new Set(stations.filter(x=>!x.isArchived).map(x=>x.city)).size}</strong></article></div>
    <p className="station-disclaimer" role="status">{live?(sq?"Përditësime aktive nga karikuesit.":"Live charger updates."):(sq?"Duke lidhur përditësimet…":"Connecting live updates…")}</p>
    <div className="station-admin-grid" data-editor-open={editorOpen}><section className="station-table-card" ref={listRef} tabIndex={-1} aria-label={sq ? "Lista e pikave" : "Station list"}>
      <div className="station-table-top"><h2>{sq?"Lista e pikave":"Station list"}</h2><input aria-label={sq?"Kërko pikë":"Search stations"}
        placeholder={sq?"Kërko sipas emrit, kodit, qytetit":"Search name, code or city"} value={filter} onChange={e=>setFilter(e.target.value)}/></div>
      {shown.length ? shown.map(station=><button type="button" key={station.id} className="station-admin-row"
        aria-pressed={station.id===selectedId} disabled={busy} onClick={()=>select(station)}>
        <span className={`station-dot status-${station.status.toLowerCase()}`}/>
        <span className="station-admin-name"><strong>{station.name}</strong><small>{station.city} · {station.code}{station.isDemo?" · Demo":""}</small></span>
        <span className="station-admin-meta">{station.powerKW} kW<small>{station.isArchived?(sq?"Arkivuar":"Archived"):stationStatusLabel(station,language)}</small></span>
      </button>) : <p className="station-empty">{sq?"Nuk u gjet asnjë pikë.":"No stations found."}</p>}
    </section><section className="station-edit-card" ref={editorRef} tabIndex={-1} aria-label={sq ? "Detajet e pikës" : "Station details"}>
      <button type="button" className="button-outline station-mobile-back" disabled={busy} onClick={backToList}>← {sq ? "Lista e pikave" : "Station list"}</button>
      <div className="station-form-head"><span className="eyebrow">{selectedId?(sq?"DETAJET E PIKËS":"STATION DETAILS"):(sq?"PIKË E RE":"NEW STATION")}</span>
        <h2>{selected?.name ?? (sq?"Shto pikë karikimi":"Add charging station")}</h2></div>
      {selected && !selected.isArchived && !!selected.connectors?.length &&
        <StationConnectors station={selected} language={language} view="operations" />}
      {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="form-success">{message}</p>}
      {(canEdit || selected) ? <form onSubmit={event=>{event.preventDefault();void send(selectedId?"update":"create");}}>
        <fieldset disabled={busy||!canEdit||selected?.isArchived} className="station-form-fields">
          <label>{sq?"Vendndodhja":"Location"}<select required value={draft.locationId??""} onChange={e=>chooseLocation(e.target.value||null)}><option value="">{sq?"Zgjidh vendndodhjen":"Choose location"}</option>{draft.locationId&&!locations.some(x=>x.id===draft.locationId)&&<option value={draft.locationId}>{sq?"Vendndodhja ekzistuese":"Current location"}</option>}{locations.filter(x=>!x.isArchived||x.id===draft.locationId).map(x=><option key={x.id} value={x.id}>{x.name} · {x.city}</option>)}</select></label>
          {place ? <p className="station-location-summary">{place.address} · {place.city}</p>
            : selected && !draft.locationId && <p className="station-location-summary">{selected.address} · {selected.city}</p>}
          {canEdit&&superadmin&&<div className="station-location-choice"><button type="button" className="button-outline" onClick={newLocation}>＋ {sq?"Vendndodhje e re":"New location"}</button>
            <small>{sq?"Nuk e gjen vendndodhjen? Krijoje te Vendndodhjet dhe do të kthehesh këtu për ta plotësuar pikën.":"Can't find the location? Create it in Locations and you'll return here to finish the station."}</small></div>}
          <label>{sq?"Emri":"Name"}<input required minLength={2} maxLength={120} placeholder={sq?"p.sh. Karikuesi 7 Xhuxhat":"e.g. Charger 7 Xhuxhat"} value={draft.name} onChange={e=>setField("name",e.target.value)}/></label>
          <div className="station-form-pair"><label>{sq?"Kodi":"Code"}<input required minLength={2} maxLength={40} value={draft.code} onChange={e=>setField("code",e.target.value)}/></label>
            <label>{sq?"Lidhësi":"Connector"}<input required value={draft.connectorType} onChange={e=>setField("connectorType",e.target.value)}/></label></div>
          <div className="station-form-pair"><label>{sq?"Numri i lidhësve":"Connector count"}<input id="station-connector-count" required type="number" min="1" max="100" value={draft.connectorCount} onChange={e=>setField("connectorCount",Number(e.target.value))}/></label>
            <label>{sq?"Fuqia (kW)":"Power (kW)"}<input required type="number" min="0.01" step="0.01" value={draft.powerKW} onChange={e=>setField("powerKW",Number(e.target.value))}/></label></div>
          <div className="station-form-pair"><label>{sq?"Çmimi (EUR/kWh)":"Price (EUR/kWh)"}<input required type="number" min="0" step="0.0001" value={draft.pricePerKWh} onChange={e=>setField("pricePerKWh",Number(e.target.value))}/></label>
            <label>{sq?"Gjendja":"Status"}<select value={draft.status} onChange={e=>setField("status",e.target.value as Station["status"])}>
              {statuses.map(status=><option value={status} key={status}>{stationLabels[status][language]}</option>)}</select></label></div>
          <label>{sq?"Arsyeja e ndryshimit të gjendjes/çmimit":"Reason for status/price change"}<textarea required={!!selected&&(draft.status!==selected.status||draft.pricePerKWh!==selected.pricePerKWh)} minLength={3} maxLength={500} value={draft.reason} onChange={e=>setField("reason",e.target.value)}/></label>
          {selected&&selected.version!==draft.version&&<div className="form-error" role="status"><p>{sq?"Pika ka ndryshuar. Ngarko versionin e ri përpara ruajtjes.":"The station changed. Load its current version before saving."}</p><button type="button" className="button-outline" onClick={()=>select(selected)}>{sq?"Ngarko versionin e ri":"Load current version"}</button></div>}
          {canEdit&&!selected?.isArchived&&<button className="button-primary" type="submit" disabled={!selectedId&&!locationChosen || !!selected && selected.version!==draft.version}>{busy?(sq?"Duke ruajtur…":"Saving…"):(sq?"Ruaj pikën":"Save station")}</button>}
        </fieldset>
      </form> : <p className="lead">{sq?"Zgjidh një pikë nga lista.":"Choose a station from the list."}</p>}
      {canEdit&&selected&&!selected.isArchived&&<button type="button" className="station-archive" disabled={busy||["Charging","Occupied"].includes(selected.status)} onClick={()=>void send("archive")}>
        {sq?"Arkivo pikën":"Archive station"}</button>}
      {canEdit&&selected?.isArchived&&<div className="station-archived-actions">
        <p className="station-location-summary">{sq?"Kjo pikë është e arkivuar dhe nuk shfaqet te drejtuesit.":"This station is archived and hidden from drivers."}</p>
        <button type="button" className="button-primary" disabled={busy} onClick={()=>void send("restore")}>{sq?"Riaktivizo pikën":"Restore station"}</button>
        <button type="button" className="station-archive" disabled={busy} onClick={()=>void send("delete")}>{sq?"Fshi pikën":"Delete station"}</button>
      </div>}
      {!canEdit&&<p className="station-readonly">{sq?"Vetëm Superadmin mund të ndryshojë pikat.":"Only Superadmin can change stations."}</p>}
      {selected&&!selected.isDemo&&<DeviceManager key={selected.id} stationId={selected.id} language={language} webSocketBaseUrl={webSocketBaseUrl} disabled={!canEdit||!!selected.isArchived} canAssignDriver={superadmin}/>}
    </section></div>
  </div>;
}
