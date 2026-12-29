import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { shareFile } from "./share-file";
import type { Station } from "../../contracts/account";
import type { AnalyticsKind, ApplicationLogHistory, ApplicationLogPage, Location, OperationsAnalytics, SessionPage } from "../../contracts/operations";
import { messages } from "./i18n";
import { query, useResource, type OperatorProps } from "./operations";
import { Button, Card, ChoiceField, Chip, Field, Notice, Screen, Sheet, Skeleton, useUI } from "./ui";
import { DateField } from "./DateField";
import { stationState } from "./station-data";

const periods = { Daily: ["Ditore","Daily"], Weekly: ["Javore","Weekly"], Monthly: ["Mujore","Monthly"], Custom: ["Datat","Custom"] };
const statuses: Record<string, string> = { Active:"Aktive", Completed:"Të përfunduara", Charging:"Në karikim", Faulted:"Me defekt", PausedByVehicle:"Në pauzë nga makina", PausedByCharger:"Në pauzë nga pika", Connecting:"Duke u lidhur", Finishing:"Duke përfunduar", ConnectionLost:"Lidhja u humb" };
const showStatus = (value: string, sq: boolean) => sq ? statuses[value] ?? value : value.replace(/([a-z])([A-Z])/g, "$1 $2");

export function Analytics({ token, language, superadmin }: OperatorProps) {
  const { styles, colors } = useUI(), sq = language === "sq", t = messages[language];
  const [period, setPeriod] = useState<AnalyticsKind>("Daily");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState(""), [until, setUntil] = useState("");
  const [byStation, setByStation] = useState(false);
  const [metric, setMetric] = useState<"energyKWh" | "sessions" | "calculatedCost">("energyKWh");
  const valid = period !== "Custom" || !!from && !!until && from <= until;
  const { data, error, reload } = useResource<OperationsAnalytics>(token, "/admin/analytics" + query(period === "Custom" ? { period, from, until, timeZone: "Europe/Tirane" } : { period, date, timeZone: "Europe/Tirane" }), language, 15000, valid);
  const max = Math.max(0.001, ...(data?.trend.map(point => point[metric] ?? 0) ?? []));
  const fmt = (value: string) => new Date(value).toLocaleString(sq ? "sq-AL" : "en-GB", { timeZone:"Europe/Tirane", day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" });
  return <>
    <View style={styles.wrap}>{(Object.keys(periods) as AnalyticsKind[]).map(key => <Chip key={key} selected={period === key} title={periods[key][sq?0:1]} onPress={() => { setDate(""); setPeriod(key); }}/>)}</View>
    {period === "Custom" ? <>
      <DateField label={sq?"Nga":"From"} value={from} language={language} onChange={setFrom}/>
      <DateField label={sq?"Deri më":"Until"} value={until} language={language} onChange={setUntil}/>
      {!valid && <Text style={styles.body}>{sq?"Zgjidh periudhën e vlefshme.":"Choose a valid date range."}</Text>}
    </> : <DateField label={periods[period][sq?0:1]} value={date || data?.period.today || ""} language={language} onChange={setDate}/>}
    {error && <><Notice text={error}/><Button title={t.retry} onPress={() => void reload()}/></>}
    {data ? <>
      <View style={styles.row}>
        {period !== "Custom" && <Chip selected={false} title="‹" onPress={() => setDate(data.period.previousAnchor)}/>}
        <Text style={[styles.label, { flexShrink: 1 }]}>{data.period.startDate} – {data.period.endDate}</Text>
        {period !== "Custom" && <Chip selected={false} title="›" disabled={!data.period.canGoNext} onPress={() => setDate(data.period.nextAnchor)}/>}
      </View>
      <Card>
        <Text style={styles.label}>{sq?"Aktive tani":"Active now"} · {data.current.activeSessions} / {data.current.stations} {t.stations.toLowerCase()}</Text>
        <View style={styles.wrap}>{Object.entries(data.current.statusCounts).map(([state,count]) => <Text key={state} style={styles.tag}>{stationState(state,language).text} · {count}</Text>)}</View>
        <Text style={styles.body}>{data.current.locations} {sq?"vende":"locations"}{superadmin && " · " + data.current.administrators + " admin · " + data.current.drivers + (sq?" drejtues":" drivers")}</Text>
      </Card>
      <Card>
        {([["energyKWh", "kWh", data.comparison.energyPercent], ["sessions", t.charges, data.comparison.sessionsPercent], ["calculatedCost", data.currency, data.comparison.costPercent]] as const).map(([key,unit,change]) =>
          <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:metric === key}} onPress={() => setMetric(key)}
            style={[styles.row,{ minHeight:48, paddingHorizontal:8, borderRadius:10, backgroundColor: metric === key ? colors.soft : colors.surface }]}>
            <Text style={[styles.label, { fontSize:17, flex:1 }]}>{data.metrics[key]} {unit}</Text>
            <Text style={styles.body}>{change == null ? "—" : change+"%"}</Text>
          </Pressable>)}
        <Text style={styles.body}>{sq?"Krahasuar me periudhën e mëparshme":"Compared to previous period"}{data.period.isPartial ? (sq?" · në vijim":" · in progress") : ""}</Text>
        <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
          {data.trend.map(point => <View accessible key={point.from} style={{ minWidth:52, alignItems:"center", gap:6, justifyContent:"flex-end" }}>
            <Text style={styles.label}>{point[metric] ?? "—"}</Text>
            <View style={{ width:20, height:100*(point[metric] ?? 0)/max, backgroundColor:colors.green, borderRadius:5 }}/>
            <Text style={styles.body}>{fmt(point.from)}</Text>
          </View>)}
        </ScrollView>
        <Text style={styles.body}>{sq?"Të përfunduara":"Completed"} · {data.metrics.completedSessions} · {sq?"Pa verifikim energjie":"Unverified energy"} · {data.metrics.unverifiedEnergySessions}</Text>
        {data.peakUsage && <Text style={styles.label}>{sq?"Kulmi":"Peak"} · {fmt(data.peakUsage.from)} · {data.peakUsage.sessions}</Text>}
        {data.outcomes.map(row => <Text key={row.kind} style={styles.body}>{showStatus(row.kind,sq)} · {row.sessions} ({row.percent}%)</Text>)}
      </Card>
      <Card>
        <View style={styles.wrap}>{[true,false].map(value => <Chip key={String(value)} selected={value===byStation} title={value?t.stations:(sq?"Vendet":"Locations")} onPress={() => setByStation(value)}/>)}</View>
        {(byStation ? data.stationRanking : data.locationRanking).map(row => <View key={row.id ?? "none"}>
          <Text style={styles.label}>{row.name} · {row.sessions} {t.charges}</Text>
          <Text style={styles.body}>{row.energyKWh} kWh · {row.calculatedCost} {data.currency}</Text>
        </View>)}
      </Card>
    </> : valid && !error && <Skeleton/>}
  </>;
}

const blank = { stationId:"", locationId:"", status:"", driver:"", from:"", until:"", identity:"", source:"", traceId:"", level:"" };
type Filters = typeof blank;
function FiltersPanel({ token, language, mode, filters, apply }: Pick<OperatorProps,"token"|"language"> & {
  mode: "sessions" | "history" | "live"; filters: Filters; apply: (next: Filters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(blank);
  const sq = language==="sq", t = messages[language];
  const sessions = mode==="sessions";
  const stations = useResource<Station[]>(token,"/admin/stations",language,60000,open && sessions);
  const places = useResource<Location[]>(token,"/admin/locations",language,60000,open && sessions);
  const field = (key:keyof Filters, label:string) => <Field label={label} autoCapitalize="none" autoCorrect={false} value={draft[key]} onChangeText={value => setDraft({...draft,[key]:value})}/>;
  const choice = (key:keyof Filters,label:string,options:{value:string;label:string}[]) => <ChoiceField language={language} label={label} value={draft[key]} onChange={value => setDraft({...draft,[key]:value})}
    options={[{value:"",label:sq?"Të gjitha":"All"}, ...options]}/>;
  function dateTime(key: "from" | "until", label: string) {
    const [day, time] = draft[key].split("T");
    return <>
      <DateField label={label} language={language} value={day}
        onChange={date => setDraft({ ...draft, [key]: date + "T" + (time || "00:00") })}/>
      {day && <View style={{flexDirection:"row", flexWrap:"wrap", gap:12, alignItems:"center"}}>
        <DateField label={sq?"Ora lokale":"Local time"} mode="time" language={language} value={time}
          onChange={value => setDraft({ ...draft, [key]: day + "T" + value })}/>
        <Button secondary title={sq?"Hiq datën":"Clear date"} onPress={() => setDraft({ ...draft, [key]:"" })}/>
      </View>}
    </>;
  }
  const valid = (!draft.from || Number.isFinite(Date.parse(draft.from))) && (!draft.until || Number.isFinite(Date.parse(draft.until)))
    && (!draft.from || !draft.until || Date.parse(draft.from)<Date.parse(draft.until));
  return <>
    <Chip selected={Object.values(filters).some(Boolean)} title={sq?"Filtrat":"Filters"} onPress={() => { setDraft(filters); setOpen(true); }}/>
    {open && <Sheet language={language} onClose={() => setOpen(false)}>
      <Notice text={stations.error || places.error || ""}/>
      {sessions ? <>
        {field("driver",sq?"Drejtuesi":"Driver")}
        {choice("stationId",t.stations,(stations.data??[]).map(s=>({value:s.id,label:s.name})))}
        {choice("locationId",sq?"Vendndodhja":"Location",(places.data??[]).map(s=>({value:s.id,label:s.name})))}
        {choice("status",sq?"Gjendja":"Status",Object.keys(statuses).map(value=>({value,label:showStatus(value,sq)})))}
      </> : <>
        {field("identity","Charge Point ID")}
        {choice("source",sq?"Burimi":"Source",["OCPP","HTTP","Worker","System"].map(value=>({value,label:value})))}
        {mode==="history" && <>
          {field("traceId","Trace ID")}
          {choice("level",sq?"Niveli":"Level",["Information","Warning","Error","Critical"].map(value=>({value,label:value})))}
        </>}
      </>}
      {mode!=="live" && <>
        {dateTime("from",sq?"Nga (përfshihet)":"From (inclusive)")}
        {dateTime("until",sq?"Deri (nuk përfshihet)":"Until (exclusive)")}
        {!valid && <Notice text={sq?"Kontrollo datat dhe orët.":"Check the date and time range."}/>}
      </>}
      <Button title={sq?"Zbato":"Apply"} disabled={!valid} onPress={() => {apply(draft); setOpen(false);}}/>
      <Button secondary title={sq?"Pastro":"Reset"} onPress={() => {apply(blank); setOpen(false);}}/>
    </Sheet>}
  </>;
}
function parameters(filters:Filters) {
  const iso=(value:string)=>value?new Date(value).toISOString():"";
  return {...filters, from:iso(filters.from), until:iso(filters.until)};
}

export function Sessions({token, language}:OperatorProps) {
  const [filters, setFilters] = useState(blank);
  const [page,setPage] = useState(1);
  const {styles} = useUI(), sq=language==="sq";
  const {data,error,reload} = useResource<SessionPage>(token,"/admin/sessions"+query({...parameters(filters),page}),language,5000);
  const fmt = (value:string) => new Date(value).toLocaleString(sq?"sq-AL":"en-GB");
  return <Screen language={language} refresh={reload}>
    <Text style={styles.title}>{sq?"Seancat":"Sessions"} {data?.total}</Text>
    <FiltersPanel token={token} language={language} mode="sessions" filters={filters} apply={next=>{setFilters(next);setPage(1);}}/>
    <Notice text={error??""}/>
    {!data && !error && <Skeleton/>}
    {data?.total===0 && <Text style={styles.body}>{sq?"Pa seanca":"No sessions"}</Text>}
    {data?.items.map(row=><Card key={row.id}>
      <Text style={styles.tag}>{showStatus(row.status,sq)} · {row.stationCode} / {row.connectorNumber}{row.isDemo ? " · Demo" : ""}</Text>
      <Text style={[styles.label,{fontSize:17}]}>{row.stationName}</Text>
      <Text style={styles.body}>{row.driverName ?? (sq?"Pa llogari të verifikuar":"No verified account")} {row.driverEmail}</Text>
      {!row.endedAt && row.energyObservedAt === null && !row.energyKWh
        ? <Text style={styles.body}>{sq?"Në pritje të matjes së energjisë":"Waiting for energy reading"}</Text>
        : <Text style={styles.label}>{row.energyKWh??"—"} kWh</Text>}
      {!row.endedAt && row.energyObservedAt && <Text style={styles.body}>{sq?"Matja e fundit":"Last reading"} · {fmt(row.energyObservedAt)}</Text>}
      <Text style={styles.label}>{row.powerKW??"—"} kW · {row.stateOfCharge??"—"}%</Text>
      <Text style={styles.label}>{row.cost??"—"} {row.currency} · {row.unitPriceSnapshot} {row.currency}/kWh</Text>
      <Text style={styles.body}>{fmt(row.startedAt)} → {row.endedAt?fmt(row.endedAt):"…"}</Text>
      <Text style={styles.body}>{Math.max(0, Math.floor(((row.endedAt ? Date.parse(row.endedAt) : Date.now()) - Date.parse(row.startedAt))/60000))} min</Text>
      <Text selectable style={styles.body}>ID · {row.id}</Text>
    </Card>)}
    {data && <View style={styles.row}>
      <Button secondary disabled={page===1} title={sq?"Para":"Previous"} onPress={()=>setPage(page-1)}/>
      <Text style={styles.label}>{page}</Text>
      <Button secondary disabled={page*data.pageSize>=data.total} title={sq?"Tjetër":"Next"} onPress={()=>setPage(page+1)}/>
    </View>}
  </Screen>;
}

export function Logs({ token, language }: OperatorProps) {
  const [history,setHistory] = useState(true);
  const [filters,setFilters] = useState(blank);
  const [pages,setPages] = useState<number[]>([]);
  const [expanded,setExpanded] = useState("");
  const [visible,setVisible] = useState(25);
  const [shareError,setShareError] = useState(false);
  const sq=language==="sq", {styles}=useUI();
  const path="/admin/logs"+(history?"/history":"")+query({...parameters(filters),beforeId:pages.at(-1)??""});
  const {data,error,reload}=useResource<ApplicationLogHistory|ApplicationLogPage>(token,path,language,history?30000:5000);
  const next=data && "nextBeforeId" in data ? data.nextBeforeId : null;
  return <Screen language={language} refresh={reload}>
    <View style={styles.wrap}>{[true,false].map(value=><Chip key={String(value)} selected={history===value} title={value?messages[language].history:(sq?"Tani":"Live")}
      onPress={()=>{setHistory(value);setPages([]);setVisible(25);setFilters(blank);}}/>)}</View>
    <FiltersPanel token={token} language={language} filters={filters} mode={history?"history":"live"} apply={value=>{setFilters(value);setPages([]);setVisible(25);}}/>
    <Notice text={error || (shareError?messages[language].genericError:"")}/>
    {!data && !error && <Skeleton/>}
    {data && <>
      <Button secondary title={sq?"Eksporto faqen · JSON":"Export page · JSON"} onPress={()=>{
        setShareError(false);
        void shareFile("greencharge-logs-"+Date.now()+".json",JSON.stringify({exportedAt:new Date(),filters,...data},null,2),"application/json").catch(()=>setShareError(true));
      }}/>
      {"storage" in data && <Text style={styles.body}>{sq?"Në pritje":"Pending"} · {data.storage.pending} · {sq?"Të humbura":"Dropped"} · {data.storage.dropped} · {data.retentionDays} {sq?"ditë":"days"}</Text>}
      {!data.entries.length && <Text style={styles.body}>{sq?"Nuk ka rezultate":"No results"}</Text>}
      {data.entries.slice(0,visible).map(row=><Card key={row.eventId}>
        <Pressable accessibilityRole="button" onPress={()=>setExpanded(expanded===row.eventId?"":row.eventId)}>
          <Text style={styles.label}>{row.source} · {row.level} · {row.identity}</Text>
          <Text style={styles.body}>{new Date(row.recordedAt).toLocaleString()}</Text>
          <Text selectable style={styles.body}>{row.message}</Text>
        </Pressable>
        {expanded===row.eventId && <Text selectable style={styles.body}>{JSON.stringify({eventId:row.eventId,instanceId:row.instanceId,...row.context}, null, 2)}</Text>}
      </Card>)}
      {visible < data.entries.length &&
        <Button secondary title={sq?"Shfaq më shumë":"Show more"} onPress={()=>setVisible(visible+25)}/>}
      <View style={styles.row}>
        {!!pages.length && <Button secondary title={sq?"Më të reja":"Newer"} onPress={()=>{setPages(pages.slice(0,-1));setVisible(25);}}/>}
        {next!=null && <Button title={sq?"Më të vjetra":"Older"} onPress={()=>{setPages([...pages,next]);setVisible(25);}}/>}
      </View>
    </>}
  </Screen>;
}
