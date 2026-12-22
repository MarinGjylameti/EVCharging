"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useDriverLiveData } from "./use-driver-live-data";
import { chargingFaultLabel, StationWarning } from "./charging-fault";
import type { ChargingHistory, Language, Station } from "../../../../contracts/account";
import { albanianCities } from "@/lib/albanian-cities";
import { connectorAvailability, hasAvailableConnector, remainingChargingMinutes } from "@/lib/availability";
import { AvailabilityCard } from "./station-availability";
import { StationConnectors, stationLabels, stationStatusLabel } from "../stations/station-connectors";
import { directionsUrl, mapProviderFromPreference, mapProviderStorageKey,
  type MapProvider } from "@/lib/map-directions";
import { distanceKm, fromWorldPixels, pinchMapView, toWorldPixels, visibleTiles, zoomAroundPixel, type Coordinates, type MapView, type WorldPoint } from "@/lib/map-geometry";

const euro = (value: number) => new Intl.NumberFormat("sq-AL", {minimumFractionDigits:2, maximumFractionDigits:2}).format(value);
const centerOf = (stations: Station[]): Coordinates => stations.length ? {
  latitude:stations.reduce((sum,x)=>sum+x.latitude,0)/stations.length,
  longitude:stations.reduce((sum,x)=>sum+x.longitude,0)/stations.length
} : {latitude:41.3275,longitude:19.8187};

type Props = {stations: Station[]; history: ChargingHistory[]; language: Language; firstName: string; variant?: "driver" | "operations"};
export function DriverMap({stations: initialStations, history: initialHistory, language, firstName, variant = "driver"}: Props) {
  const sq = language === "sq";
  const operations = variant === "operations";
  const { stations, history, connected, unavailable } = useDriverLiveData(initialStations, initialHistory, variant);
  const stationCities = useMemo(() => [...new Set(stations.map(x => x.city))].sort((a,b)=>a.localeCompare(b,"sq")), [stations]);
  const cityOptions = useMemo(() => [...new Set([...albanianCities,...stationCities])].sort((a,b)=>a.localeCompare(b,"sq")), [stationCities]);
  const [city, setCity] = useState<string|null>(null);
  const [filter, setFilter] = useState<"all" | "available">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState({center:centerOf(stations),zoom:10});
  const {center,zoom} = view;
  const [driverLocation, setDriverLocation] = useState<Coordinates|null>(null);
  const [locationStatus, setLocationStatus] = useState<"locating"|"ready"|"unavailable">("locating");
  const [size, setSize] = useState({width:0,height:0});
  const [nowMs, setNowMs] = useState<number|null>(null);
  const [mapProvider, setMapProvider] = useState<MapProvider>("google");
  const mapRef = useRef<HTMLDivElement>(null);
  const stationPanelRef = useRef<HTMLDivElement>(null);
  const stationsRef = useRef(stations);
  const dragging = useRef<{id:number,x:number,y:number,worldX:number,worldY:number}|null>(null);
  const pointers = useRef(new Map<number,{x:number;y:number}>());
  const pinch = useRef<{view:MapView;midpoint:WorldPoint;distance:number}|null>(null);
  const wheelDelta = useRef(0);
  const mounted = useRef(false);
  const locationRequest = useRef(0);
  useEffect(() => { stationsRef.current=stations; }, [stations]);
  useEffect(() => {
    const readPreference = () => {
      try { setMapProvider(mapProviderFromPreference(localStorage.getItem(mapProviderStorageKey))); }
      catch { setMapProvider("google"); }
    };
    readPreference();
    window.addEventListener("storage", readPreference);
    return () => window.removeEventListener("storage", readPreference);
  }, []);
  useEffect(() => {
    setNowMs(Date.now());
    const clock=setInterval(()=>setNowMs(Date.now()),30_000);
    return () => {clearInterval(clock);};
  }, []);
  const locate = useCallback(() => {
    if (!navigator.geolocation) { setLocationStatus("unavailable"); return; }
    const request = ++locationRequest.current;
    setLocationStatus("locating");
    navigator.geolocation.getCurrentPosition(position => {
      if (!mounted.current || request!==locationRequest.current) return;
      const point = {latitude:position.coords.latitude,longitude:position.coords.longitude};
      const closest = [...stationsRef.current].sort((a,b)=>distanceKm(point,a)-distanceKm(point,b))[0];
      setDriverLocation(point); setLocationStatus("ready"); setCity(null);
      setView({center:point,zoom:13}); setSelectedId(closest?.id ?? null);
    }, () => { if (mounted.current && request===locationRequest.current) setLocationStatus("unavailable"); },
    {enableHighAccuracy:true,timeout:10000,maximumAge:60000});
  }, []);
  useEffect(() => { mounted.current=true; locate(); return () => { mounted.current=false; locationRequest.current++; }; }, [locate]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const observer = new ResizeObserver(() => setSize({width:map.clientWidth,height:map.clientHeight}));
    observer.observe(map);
    setSize({width:map.clientWidth,height:map.clientHeight});
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.clientHeight : 1);
      wheelDelta.current += delta;
      if (Math.abs(wheelDelta.current)<60) return;
      const direction = wheelDelta.current>0 ? -1 : 1;
      wheelDelta.current=0;
      const rect = map.getBoundingClientRect();
      const x=event.clientX-rect.left,y=event.clientY-rect.top;
      setView(previous=>{
        const nextZoom=Math.max(6,Math.min(19,previous.zoom+direction));
        if (nextZoom===previous.zoom) return previous;
        return {zoom:nextZoom,center:zoomAroundPixel(previous.center,previous.zoom,nextZoom,
          rect.width,rect.height,x,y)};
      });
    };
    map.addEventListener("wheel",onWheel,{passive:false});
    return () => map.removeEventListener("wheel",onWheel);
  }, []);
  const inMyArea = city===null && driverLocation!==null;
  const candidateStations = useMemo(() => inMyArea ? [...stations].sort((a,b)=>
    distanceKm(driverLocation!,a)-distanceKm(driverLocation!,b)) : city ? stations.filter(x=>x.city===city) : stations,
    [stations,city,driverLocation,inMyArea]);
  const shown = candidateStations.filter(x => filter === "all" || hasAvailableConnector(x));
  const active = shown.find(x => x.id === selectedId) ?? shown[0] ?? null;
  const showConnectorLinks = active && !active.isDemo && active.connectorCount > 1 && !!active.connectors?.length;
  useEffect(() => { if (stationPanelRef.current) stationPanelRef.current.scrollTop = 0; }, [active?.id]);
  const selectedCityHasStations = city ? stations.some(x=>x.city===city) : false;
  const tiles = visibleTiles(center,zoom,size.width,size.height);
  const worldCenter = toWorldPixels(center,zoom);
  const nearbyCount = driverLocation ? stations.filter(x=>distanceKm(driverLocation,x)<=10).length : 0;
  const available = stations.filter(hasAvailableConnector).length;
  const totalEnergy = history.reduce((sum,x)=>sum+x.energyKWh,0);
  const sessionCount = history.length;
  const busy = stations.filter(x => x.connectors?.length
    ? x.connectors.some(c => c.status === "Charging" || c.status === "Occupied")
    : x.status === "Charging" || x.status === "Occupied").length;
  function position(station: Coordinates) {
    const point = toWorldPixels(station,zoom);
    return {left:point.x-worldCenter.x+size.width/2,top:point.y-worldCenter.y+size.height/2};
  }
  return <div className="driver-content">
    {stations.some(x=>x.isDemo) && <div className="demo-banner" role="note"><span aria-hidden="true">✦</span>
      {sq ? "Pamje demo: pikat, gjendjet dhe historiku janë shembuj për testim." : "Demo preview: stations, status and history are sample data."}</div>}
    {operations ? <div className="driver-welcome"><div><span className="driver-eyebrow">{sq ? "GJENDJA E RRJETIT" : "NETWORK STATUS"}</span>
      <h1>{sq ? "Harta e pikave" : "Charging map"}</h1>
      <p>{sq ? "Shiko në kohë reale gjendjen e pikave dhe të lidhësve, ashtu siç e shohin shoferët." : "See live station and connector status exactly as drivers see it."}</p></div>
      <Link href="/dashboard/stations" className="driver-history-link">{sq ? "Menaxho pikat" : "Manage stations"} <span>↗</span></Link></div>
    : <div className="driver-welcome"><div><span className="driver-eyebrow">{sq ? "RRUGA JOTE FILLON KËTU" : "YOUR JOURNEY STARTS HERE"}</span>
      <h1>{sq ? `Përshëndetje, ${firstName}.` : `Hello, ${firstName}.`}</h1>
      <p>{sq ? "Gjej pikën e përshtatshme dhe shiko karikimet e tua." : "Find the right charge point and see your charging history."}</p></div>
      <Link href="/driver/history" className="driver-history-link">{sq ? "Shiko historikun" : "View history"} <span>↗</span></Link></div>}
    <div className="driver-kpis">
      <article><span>{sq ? "PIKA NË HARTË" : "POINTS ON MAP"}</span><strong>{stations.length}</strong><small>{stationCities.length} {sq?"qytete":"cities"}</small></article>
      <article><span>{sq ? "TË SHËNUARA TË LIRA" : "MARKED AVAILABLE"}</span><strong className="green">{available}</strong><small>{sq ? "me të paktën një lidhës të lirë" : "with at least one available connector"}</small></article>
      {operations
        ? <article><span>{sq ? "TË ZËNA / NË KARIKIM" : "OCCUPIED / CHARGING"}</span><strong>{busy}</strong><small>{sq ? "me të paktën një lidhës në përdorim" : "with at least one connector in use"}</small></article>
        : <article><span>{sq ? "SEANCAT E FUNDIT" : "RECENT SESSIONS"}</span><strong>{sessionCount}</strong><small>{totalEnergy.toFixed(1)} kWh · {sq ? "deri në 100 seancat e fundit" : "up to 100 latest sessions"}</small></article>}
    </div>
    <section className="driver-map-section" aria-labelledby="map-title">
      <span className={`charging-live ${connected && !unavailable ? "is-live" : ""}`} role="status"><i aria-hidden="true" />{connected && !unavailable ? (sq ? "Përditësime aktive" : "Live updates") : (sq ? "Po rilidhet…" : "Reconnecting…")}</span>
      <div className="driver-section-heading"><div><span className="driver-eyebrow">{sq ? "EKSPLORO RRJETIN" : "EXPLORE THE NETWORK"}</span>
        <h2 id="map-title">{sq ? "Pikat e karikimit" : "Charging stations"}</h2></div>
        <span className="driver-map-counter">{inMyArea ?
          (sq?`${nearbyCount} pika brenda 10 km`:`${nearbyCount} stations within 10 km`) :
          (sq?`${shown.length} pika në listë`:`${shown.length} stations listed`)}</span></div>
      <div className="driver-toolbar">
        <div className="driver-city-controls">
          <label className="driver-city-select"><span>{sq?"Qyteti / bashkia":"City / municipality"}</span>
            <select value={city??""} onChange={event=>{
              const value=event.target.value;
              setCity(value||null); setSelectedId(null);
              if (value) {
                const cityStations=stations.filter(x=>x.city===value);
                if (cityStations.length) setView({center:centerOf(cityStations),zoom:14});
              } else setView({center:driverLocation??centerOf(stations),zoom:driverLocation?13:10});
            }}>
              <option value="">{sq?"Zgjidh qytetin (opsionale)":"Choose a city (optional)"}</option>
              {cityOptions.map(value=><option value={value} key={value}>{value}</option>)}
            </select>
          </label>
          <button type="button" className="driver-locate-button" onClick={()=>{
            if (!driverLocation) { locate(); return; }
            setCity(null); setView({center:driverLocation,zoom:13}); setSelectedId(null);
          }}>{sq?"⌖ Vendndodhja ime":"⌖ My location"}</button>
        </div>
        <div className="map-filter" role="group" aria-label={sq ? "Filtri i pikave" : "Station filter"}>
          <button type="button" aria-pressed={filter==="all"} onClick={()=>setFilter("all")}>{sq ? "Të gjitha" : "All"}</button>
          <button type="button" aria-pressed={filter==="available"} onClick={()=>setFilter("available")}>{sq ? "Vetëm të lira" : "Available"}</button>
        </div>
      </div>
      <p className="driver-location-status" role="status">{locationStatus==="locating" ?
        (sq?"Po kërkoj vendndodhjen tënde…":"Finding your location…") : locationStatus==="unavailable" ?
        (sq?"Vendndodhja nuk u lexua. Lejo aksesin në shfletues dhe provo ‘Vendndodhja ime’.":"Location is unavailable. Allow browser access and try ‘My location’ again.") :
        (sq?`Vendndodhja u gjet. ${nearbyCount} pika brenda 10 km.`:`Location found. ${nearbyCount} stations within 10 km.`)}</p>
      <p className="map-touch-help">{sq ? "Lëvize hartën me gisht; zmadhoje me dy gishta." : "Drag the map with one finger; pinch with two to zoom."}</p>
      <div className="map-layout">
        <div className="map-stage" ref={mapRef} role="application" aria-label={sq ? `Harta e pikave ${city??"pranë meje"}` : `Charging map ${city??"near me"}`}
          onPointerDown={event=>{
            if ((event.target as HTMLElement).closest("button,a,.map-selected-card")) return;
            pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
            event.currentTarget.setPointerCapture(event.pointerId);
            if (pointers.current.size===1) {
              const world=toWorldPixels(center,zoom);
              dragging.current={id:event.pointerId,x:event.clientX,y:event.clientY,worldX:world.x,worldY:world.y};
            } else if (pointers.current.size===2) {
              const [first,second]=[...pointers.current.values()];
              const rect=event.currentTarget.getBoundingClientRect();
              pinch.current={view,midpoint:{x:(first.x+second.x)/2-rect.left,y:(first.y+second.y)/2-rect.top},
                distance:Math.hypot(second.x-first.x,second.y-first.y)};
              dragging.current=null;
            }
          }}
          onPointerMove={event=>{
            if (!pointers.current.has(event.pointerId)) return;
            pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
            if (pointers.current.size>=2 && pinch.current) {
              const [first,second]=[...pointers.current.values()];
              const rect=event.currentTarget.getBoundingClientRect();
              const midpoint={x:(first.x+second.x)/2-rect.left,y:(first.y+second.y)/2-rect.top};
              const distance=Math.hypot(second.x-first.x,second.y-first.y);
              setView(pinchMapView(pinch.current.view,rect.width,rect.height,
                pinch.current.midpoint,midpoint,distance/Math.max(1,pinch.current.distance)));
              return;
            }
            const drag=dragging.current;
            if (drag && drag.id===event.pointerId) setView(previous=>({...previous,
              center:fromWorldPixels({x:drag.worldX-event.clientX+drag.x,y:drag.worldY-event.clientY+drag.y},previous.zoom)}));
          }}
          onPointerUp={event=>{
            pointers.current.delete(event.pointerId);
            if (pointers.current.size<2) pinch.current=null;
            if (dragging.current?.id===event.pointerId) dragging.current=null;
          }}
          onPointerCancel={event=>{
            pointers.current.delete(event.pointerId);
            if (pointers.current.size<2) pinch.current=null;
            dragging.current=null;
          }}>
          <div className="map-tile-field" aria-hidden="true">
            {tiles.map(tile=><img key={`${zoom}-${tile.x}-${tile.y}`}
              src={`https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`}
              alt="" width={256} height={256} draggable={false} loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              style={{left:tile.left,top:tile.top}} />)}
          </div>
          {shown.map(station=>{
            const at=position(station);
            const selected=active?.id===station.id;
            const availability = connectorAvailability(station, language);
            const remaining=station.status!=="Charging"||nowMs===null||unavailable||!connected?null:remainingChargingMinutes(station.availabilityForecast,nowMs);
            const warning = station.warningCode && station.warningCode !== "NoError";
            return <button key={station.id} type="button" className={`map-pin status-${station.status.toLowerCase()}${selected?" selected":""}${warning?" has-warning":""}`}
              style={{left:at.left,top:at.top}} onClick={()=>setSelectedId(station.id)}
              aria-label={`${station.name}, ${stationStatusLabel(station, language)}${warning?`, ${sq?"paralajmërim":"warning"}: ${chargingFaultLabel(station.warningCode!, language)}`:""}${remaining!==null?`, ${remaining} ${sq?"min të mbetura":"min remaining"}`:""}`}
              aria-pressed={selected} title={station.name}><span className={availability ? "connector-count" : undefined} aria-hidden="true">{availability?.count ?? "ϟ"}</span></button>;
          })}
          {driverLocation&&<div className="map-user-pin" role="img" aria-label={sq?"Vendndodhja ime":"My location"}
            style={position(driverLocation)}>●</div>}
          {active&&selectedId===active.id&&<div className="map-selected-card">
            <div><strong>{active.name}</strong><small>{stationStatusLabel(active, language)} · {active.powerKW} kW</small><StationWarning code={active.warningCode} language={language} /></div>
            <button type="button" onClick={()=>stationPanelRef.current?.scrollIntoView({behavior:"smooth",block:"start"})}>
              {sq?"Detajet":"Details"} ↓</button>
          </div>}
          <div className="map-city-label">{city ?
            (selectedCityHasStations?city:(sq?`Pa pika në ${city}`:`No stations in ${city}`)) :
            (driverLocation?(sq?"Vendndodhja ime":"My location"):(sq?"Shqipëri":"Albania"))}</div>
          <div className="map-zoom" aria-label={sq ? "Zmadhimi i hartës" : "Map zoom"}>
            <button type="button" onClick={()=>setView(previous=>({...previous,zoom:Math.min(19,previous.zoom+1)}))}
              disabled={zoom>=19} aria-label={sq?"Zmadho":"Zoom in"}>+</button>
            <button type="button" onClick={()=>setView(previous=>({...previous,zoom:Math.max(6,previous.zoom-1)}))}
              disabled={zoom<=6} aria-label={sq?"Zvogëlo":"Zoom out"}>−</button>
          </div>
          <span className="map-hint">{sq ? "Tërhiq për ta lëvizur · scroll për zmadhim" : "Drag to move · scroll to zoom"}</span>
          <a className="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
        </div>
        <div className="station-panel" ref={stationPanelRef}>
          <div className="station-panel-head"><span className="driver-eyebrow">{sq ? "PIKA E ZGJEDHUR" : "SELECTED STATION"}</span>
            <strong>{active?.name ?? (sq ? "Zgjidh një pikë" : "Choose a station")}</strong></div>
          {active ? <>
            <div className={`station-status status-text-${active.status.toLowerCase()}`}><i/>{stationStatusLabel(active, language)}</div>
            <StationWarning code={active.warningCode} language={language} />
            <p className="station-address">{active.address}<br/>{active.city}</p>
            {driverLocation&&<p className="station-distance">{sq?"Largësia nga ti":"Distance from you"}: {distanceKm(driverLocation,active).toFixed(1)} km</p>}
            <a className="station-directions-link" href={directionsUrl(mapProvider, active)}
              target="_blank" rel="noopener noreferrer"
              aria-label={sq?`Hap udhëzimet për ${active.name} në ${mapProvider === "apple"?"Apple Maps":"Google Maps"}`:
                `Open directions to ${active.name} in ${mapProvider === "apple"?"Apple Maps":"Google Maps"}`}>
              {sq?"Hap navigimin në":"Open directions in"} {mapProvider === "apple"?"Apple Maps":"Google Maps"}
              <span aria-hidden="true">↗</span>
            </a>
            {showConnectorLinks && <StationConnectors station={active} language={language} view="driver"
              linkBase={operations ? "/dashboard/map/stations" : undefined} />}
            <AvailabilityCard station={active} language={language} nowMs={nowMs} stale={unavailable||!connected}/>
            <div className="station-specs">
              <div><span>{sq ? "FUQIA" : "POWER"}</span><strong>{active.powerKW} kW</strong></div>
              <div><span>{sq ? "LIDHËS" : "CONNECTORS"}</span><strong>{active.connectorCount} × {active.connectorType}</strong></div>
              <div><span>{sq ? "ÇMIMI" : "PRICE"}</span><strong>€{euro(active.pricePerKWh)} / kWh</strong></div>
              <div><span>ID</span><strong>{active.code}</strong></div>
            </div>
            {operations && !showConnectorLinks && <Link href={`/dashboard/map/stations/${active.id}`} className="driver-history-link">
              {sq ? "Shiko karikuesin" : "View charger"} ↗
            </Link>}
            {!operations && !showConnectorLinks && (!active.isDemo || active.statusSource === "Device") && <Link href={`/driver/stations/${active.id}`} className="driver-history-link">
              {sq ? "Hap pikën e karikimit" : "Open charge point"} ↗
            </Link>}
            {!operations && !active.isDemo && <p className="station-footnote">{sq
              ? "Skano QR-në e lidhësit në aplikacionin Android ose përdor kartën fizike te karikuesi."
              : "Scan the connector QR code in the Android app or use your physical card at the charger."}</p>}
            {active.isDemo&&<div className="station-footnote">{sq ? "Vendndodhja dhe gjendja janë të dhëna demo. Mos udhëto drejt kësaj pike pa e verifikuar." : "Location and status are demo data. Verify before travelling."}</div>}
          </> : <p className="station-address">{city ?
            (sq?`Nuk ka ende pika karikimi të regjistruara në ${city}.`:`No charging stations are registered in ${city} yet.`) :
            (sq ? "Nuk ka pika që përputhen me filtrin." : "No stations match this filter.")}</p>}
          <div className="station-list" aria-label={sq ? "Lista e pikave" : "Station list"}>
            {shown.map(station=><button type="button" key={station.id} onClick={()=>{
              setSelectedId(station.id);
              setView(previous=>({...previous,center:{latitude:station.latitude,longitude:station.longitude},zoom:Math.max(previous.zoom,13)}));
            }} aria-pressed={active?.id===station.id}>
              <span><strong>{station.name}</strong><small>{station.connectorType} · {station.powerKW} kW
                {driverLocation?` · ${distanceKm(driverLocation,station).toFixed(1)} km`:""}</small>
                {!!station.connectors?.length && station.connectorCount > 1 && <small>{stationStatusLabel(station, language)}</small>}<StationWarning code={station.warningCode} language={language} /></span>
              <i className={`station-dot status-${station.status.toLowerCase()}`}/></button>)}
          </div>
        </div>
      </div>
      <div className="map-legend">{(["Available","Occupied","Charging","OutOfService","Maintenance","Unknown"] as const).map(status=>
        <span key={status}><i className={`station-dot status-${status.toLowerCase()}`}/>{stationLabels[status][language]}</span>)}</div>
    </section>
  </div>;
}

