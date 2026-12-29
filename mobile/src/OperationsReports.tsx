import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { shareFile } from "./share-file";
import type { Station } from "../../contracts/account";
import type { AnalyticsKind, ApplicationLogHistory, ApplicationLogPage, Location, OperationsAnalytics, SessionPage } from "../../contracts/operations";
import { messages } from "./i18n";
import { query, useResource, type OperatorProps } from "./operations";
import { Button, Card, ChoiceField, Chip, Field, Icon, Notice, Screen, Sheet, Skeleton, useUI, themedStyles } from "./ui";
import { Delta, Pill, Segmented, adminStyles, levelColor, minutesLabel, sessionColor } from "./admin-ui";
import { DateField } from "./DateField";
import { stationState } from "./station-data";

const periods = { Daily: ["Ditore","Daily"], Weekly: ["Javore","Weekly"], Monthly: ["Mujore","Monthly"], Custom: ["Datat","Custom"] };
const statuses: Record<string, string> = { Active:"Aktive", Completed:"Të përfunduara", Charging:"Në karikim", Faulted:"Me defekt", PausedByVehicle:"Në pauzë nga makina", PausedByCharger:"Në pauzë nga pika", Connecting:"Duke u lidhur", Finishing:"Duke përfunduar", ConnectionLost:"Lidhja u humb" };
const showStatus = (value: string, sq: boolean) => sq ? statuses[value] ?? value : value.replace(/([a-z])([A-Z])/g, "$1 $2");

type Metric = "energyKWh" | "sessions" | "calculatedCost";
export function Analytics({ token, language, superadmin, header, manage }: OperatorProps & { header?: ReactNode; manage?: ReactNode }) {
  const { styles, colors, scheme } = useUI(), sq = language === "sq", t = messages[language];
  const admin = adminStyles[scheme], layout = reportStyles[scheme];
  const [period, setPeriod] = useState<AnalyticsKind>("Daily");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState(""), [until, setUntil] = useState("");
  const [byStation, setByStation] = useState<"stations" | "locations">("stations");
  const [metric, setMetric] = useState<Metric>("energyKWh");
  const valid = period !== "Custom" || !!from && !!until && from <= until;
  const { data, error, reload } = useResource<OperationsAnalytics>(token, "/admin/analytics" + query(period === "Custom" ? { period, from, until, timeZone: "Europe/Tirane" } : { period, date, timeZone: "Europe/Tirane" }), language, 15000, valid);
  const locale = sq ? "sq-AL" : "en-GB";
  const number = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  const day = (value: string) => new Date(value).toLocaleDateString(locale, { timeZone: "Europe/Tirane", day: "2-digit", month: "short", year: "numeric" });
  const clock = (value: string) => new Date(value).toLocaleTimeString(locale, { timeZone: "Europe/Tirane", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const bucket = (value: string) => {
    const granularity = data?.period.granularity;
    const options: Intl.DateTimeFormatOptions = granularity === "Hourly" ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : granularity === "Monthly" ? { month: "short" } : { day: "2-digit", month: "short" };
    return new Date(value).toLocaleString(locale, { timeZone: "Europe/Tirane", ...options });
  };
  const names: Record<Metric, [string, string]> = { energyKWh: [t.energy, "kWh"], sessions: [t.charges, ""], calculatedCost: [sq ? "Kostoja" : "Cost", data?.currency ?? ""] };
  const max = Math.max(0.001, ...(data?.trend.map(point => point[metric] ?? 0) ?? []));
  const statuses = data ? Object.entries(data.current.statusCounts).filter(([, count]) => count > 0) : [];
  const statusTotal = statuses.reduce((sum, [, count]) => sum + count, 0);
  const ranking = data ? (byStation === "stations" ? data.stationRanking : data.locationRanking).slice(0, 10) : [];
  const rankingMax = Math.max(0.001, ...ranking.map(row => row.energyKWh));
  const kpi = (key: Metric | null, label: string, value: string, unit: string, change?: number | null) => <Pressable key={label}
    accessibilityRole={key ? "button" : undefined} accessibilityState={key ? { selected: metric === key } : undefined} accessibilityLabel={`${label}: ${value} ${unit}`}
    disabled={!key} onPress={() => key && setMetric(key)} style={({ pressed }) => [layout.kpi, key && metric === key && layout.kpiSelected, pressed && { opacity: .7 }]}>
    <Text style={[admin.meta, key && metric === key && { color: colors.cockpitMuted }]} numberOfLines={1}>{label}</Text>
    <Text style={[layout.kpiValue, key && metric === key && { color: colors.lime }]} numberOfLines={1} adjustsFontSizeToFit>{value}{unit ? <Text style={[layout.kpiUnit, key && metric === key && { color: colors.cockpitMuted }]}> {unit}</Text> : null}</Text>
    {change !== undefined && <Delta value={change} language={language}/>}
  </Pressable>;
  return <Screen language={language} refresh={reload}>
    {header}
    {error && <><Notice text={error}/><Button title={t.retry} onPress={() => void reload()}/></>}
    {data && <View style={layout.now}>
      <View accessible={false} pointerEvents="none" style={layout.glow}/>
      <View style={layout.nowHeader}>
        <Text style={layout.nowTitle}>{sq ? "Rrjeti tani" : "Network now"}</Text>
        <View style={layout.live}><View style={layout.liveDot}/><Text style={layout.liveText}>{sq ? "Përditësuar" : "Updated"} {clock(data.current.updatedAt)}</Text></View>
      </View>
      <Text style={layout.nowValue}>{data.current.activeSessions} <Text style={layout.nowUnit}>{sq ? "seanca aktive" : "active sessions"}</Text></Text>
      {statusTotal > 0 && <View accessible accessibilityLabel={statuses.map(([state, count]) => `${stationState(state, language).text} ${count}`).join(", ")} style={layout.stack}>
        {statuses.map(([state, count]) => <View key={state} style={{ flex: count, backgroundColor: stationState(state, language).color }}/>)}
      </View>}
      <View style={layout.legend}>{statuses.map(([state, count]) => <View key={state} style={layout.legendItem}>
        <View style={[admin.dot, { backgroundColor: stationState(state, language).color }]}/>
        <Text style={layout.legendText}>{stationState(state, language).text} <Text style={{ fontWeight: "700" }}>{count}</Text></Text>
      </View>)}</View>
      <View style={layout.counts}>
        {[[t.stations, data.current.stations], [sq ? "Vendndodhje" : "Locations", data.current.locations],
          ...(superadmin ? [["Admin", data.current.administrators], [sq ? "Drejtues" : "Drivers", data.current.drivers]] : [])].map(([label, value]) =>
          <View key={String(label)} style={layout.count}><Text style={layout.countValue}>{value}</Text><Text style={layout.countLabel}>{label}</Text></View>)}
      </View>
    </View>}
    {manage}
    <View style={admin.sectionHeader}><Text accessibilityRole="header" style={admin.sectionTitle}>{sq ? "Performanca" : "Performance"}</Text></View>
    <Segmented label={sq ? "Periudha" : "Period"} value={period} onChange={key => { setDate(""); setPeriod(key); }}
      options={(Object.keys(periods) as AnalyticsKind[]).map(key => [key, periods[key][sq ? 0 : 1]])}/>
    {period === "Custom" ? <>
      <DateField label={sq ? "Nga" : "From"} value={from} language={language} onChange={setFrom}/>
      <DateField label={sq ? "Deri më" : "Until"} value={until} language={language} onChange={setUntil}/>
      {!valid && <Notice text={sq ? "Zgjidh një periudhë të vlefshme." : "Choose a valid date range."}/>}
    </> : data && <View style={layout.range}>
      <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Periudha e mëparshme" : "Previous period"} onPress={() => setDate(data.period.previousAnchor)}
        style={({ pressed }) => [layout.step, pressed && { opacity: .6 }]}><Icon name="chevronLeft" size={20} color={colors.text}/></Pressable>
      <View style={{ flex: 1, alignItems: "center" }}>
        <Text style={layout.rangeText}>{data.period.startDate === data.period.endDate ? data.period.startDate : `${data.period.startDate} – ${data.period.endDate}`}</Text>
        {data.period.isPartial && <Text style={admin.meta}>{sq ? "Në vijim" : "In progress"}</Text>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Periudha tjetër" : "Next period"} accessibilityState={{ disabled: !data.period.canGoNext }}
        disabled={!data.period.canGoNext} onPress={() => setDate(data.period.nextAnchor)}
        style={({ pressed }) => [layout.step, (!data.period.canGoNext || pressed) && { opacity: .4 }]}><Icon name="chevronRight" size={20} color={colors.text}/></Pressable>
    </View>}
    {period !== "Custom" && <DateField label={sq ? "Shko te data" : "Go to date"} value={date || data?.period.today || ""} language={language} onChange={setDate}/>}
    {data ? <>
      <View style={layout.kpis}>
        {kpi("energyKWh", t.energy, number(data.metrics.energyKWh), "kWh", data.comparison.energyPercent)}
        {kpi("sessions", t.charges, number(data.metrics.sessions), "", data.comparison.sessionsPercent)}
        {kpi("calculatedCost", sq ? "Kostoja" : "Cost", number(data.metrics.calculatedCost), data.currency, data.comparison.costPercent)}
        {kpi(null, sq ? "Të përfunduara" : "Completed", number(data.metrics.completedSessions), "")}
      </View>
      <Text style={admin.meta}>{sq ? "Krahasuar me" : "Compared with"} {day(data.period.previousFrom)} – {day(new Date(Date.parse(data.period.previousUntil) - 1).toISOString())}{data.period.isPartial ? (sq ? " · periudha aktuale është ende në vijim" : " · the current period is still in progress") : ""}</Text>
      <View style={layout.chartCard}>
        <View style={admin.sectionHeader}>
          <Text style={layout.chartTitle}>{names[metric][0]} {sq ? "në kohë" : "over time"}</Text>
          <Text style={layout.chartMeta}>{sq ? "Maks." : "Max"} {number(max < 0.01 ? 0 : max)} {names[metric][1]}</Text>
        </View>
        {data.trend.some(point => (point[metric] ?? 0) > 0) ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={layout.bars}>
          {data.trend.map(point => { const value = point[metric]; return <View key={point.from} accessible accessibilityLabel={`${bucket(point.from)}: ${value == null ? "—" : number(value)} ${names[metric][1]}`} style={layout.barSlot}>
            <View style={layout.barTrack}><View style={[layout.bar, { height: value ? Math.max(3, 120 * value / max) : 0 }]}/></View>
            <Text style={layout.barLabel} numberOfLines={1}>{bucket(point.from)}</Text>
          </View>; })}
        </ScrollView> : <Text style={layout.chartMeta}>{sq ? "Asnjë aktivitet në këtë periudhë." : "No activity in this period."}</Text>}
        {data.peakUsage && <Text style={layout.chartMeta}>{sq ? "Kulmi" : "Peak"} · {bucket(data.peakUsage.from)} · {data.peakUsage.sessions} {t.charges.toLowerCase()}</Text>}
        {data.metrics.unverifiedEnergySessions > 0 && <Text style={layout.chartMeta}>{sq ? "Pa verifikim energjie" : "Unverified energy"} · {data.metrics.unverifiedEnergySessions}</Text>}
      </View>
      <Text style={admin.meta}>{sq ? "Seancat numërohen sipas datës së nisjes; energjia dhe kostoja sipas datës së përfundimit, me tarifën e ruajtur të seancës." : "Sessions count by start date; energy and cost by completion date, using each session's saved tariff."}{data.metrics.unverifiedEnergySessions > 0 ? (sq ? " Seancat pa energji të verifikuar nuk përfshihen në energji dhe kosto." : " Sessions without verified energy are excluded from energy and cost.") : ""}</Text>
      {data.outcomes.length > 0 && <Card>
        <Text style={admin.title}>{sq ? "Rezultatet e seancave" : "Session outcomes"}</Text>
        {data.outcomes.map(row => <View key={row.kind} style={{ gap: 6 }}>
          <View style={admin.sectionHeader}><Text style={admin.meta}>{showStatus(row.kind, sq)}</Text><Text style={admin.value}>{row.sessions} · {row.percent}%</Text></View>
          <View style={layout.track}><View style={[layout.fill, { width: `${Math.min(100, Math.max(0, row.percent))}%`, backgroundColor: sessionColor(row.kind) }]}/></View>
        </View>)}
      </Card>}
      <Card>
        <Text style={admin.title}>{sq ? "Më të përdorurat" : "Most used"}</Text>
        <Segmented label={sq ? "Renditja" : "Ranking"} value={byStation} onChange={setByStation} options={[["stations", t.stations], ["locations", sq ? "Vendndodhjet" : "Locations"]]}/>
        {!ranking.length && <Text style={styles.body}>{sq ? "Ende pa të dhëna." : "No data yet."}</Text>}
        {ranking.map((row, index) => <View key={row.id ?? "none"} style={{ gap: 6 }}>
          <View style={layout.rankRow}>
            <Text style={layout.rank}>{index + 1}</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={admin.title} numberOfLines={2}>{row.name}{row.code ? ` · ${row.code}` : ""}</Text>
              <Text style={admin.meta}>{row.sessions} {t.charges.toLowerCase()} · {number(row.energyKWh)} kWh · {number(row.calculatedCost)} {data.currency}</Text>
            </View>
          </View>
          <View style={layout.track}><View style={[layout.fill, { width: `${100 * row.energyKWh / rankingMax}%`, backgroundColor: colors.green }]}/></View>
        </View>)}
      </Card>
    </> : valid && !error && <Skeleton/>}
  </Screen>;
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
  const [open,setOpen] = useState("");
  const {styles, scheme} = useUI(), sq=language==="sq", t=messages[language];
  const admin = adminStyles[scheme], layout = reportStyles[scheme];
  const {data,error,reload} = useResource<SessionPage>(token,"/admin/sessions"+query({...parameters(filters),page}),language,5000);
  const locale = sq?"sq-AL":"en-GB";
  const fmt = (value:string) => new Date(value).toLocaleString(locale,{timeZone:"Europe/Tirane",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return <Screen language={language} refresh={reload}>
    <View style={admin.sectionHeader}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={styles.title}>{sq?"Seancat":"Sessions"}</Text>
        {data && <Text style={admin.meta}>{data.total} {sq?"gjithsej · rifreskim live":"total · live refresh"}</Text>}
      </View>
      <FiltersPanel token={token} language={language} mode="sessions" filters={filters} apply={next=>{setFilters(next);setPage(1);}}/>
    </View>
    <Notice text={error??""}/>
    {!data && !error && <Skeleton/>}
    {data?.total===0 && <Card><Text style={styles.body}>{sq?"Asnjë seancë për këta filtra.":"No sessions match these filters."}</Text></Card>}
    {data?.items.map(row=>{
      const live = !row.endedAt, expanded = open === row.id;
      const minutes = Math.floor(((row.endedAt ? Date.parse(row.endedAt) : Date.now()) - Date.parse(row.startedAt))/60000);
      const waiting = live && row.energyObservedAt === null && !row.energyKWh;
      return <Pressable key={row.id} accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setOpen(expanded?"":row.id)}
        style={({pressed})=>[layout.session, live && layout.sessionLive, pressed && {opacity:.8}]}>
        <View style={admin.sectionHeader}>
          <Pill text={showStatus(row.status,sq)+(row.isDemo?" · Demo":"")} color={sessionColor(row.status)}/>
          <Text style={admin.meta}>{minutesLabel(minutes, language)}{live ? " · "+(sq?"live":"live") : ""}</Text>
        </View>
        <View style={{ gap: 2 }}>
          <Text style={admin.title} numberOfLines={2}>{row.stationName}</Text>
          <Text style={admin.meta} numberOfLines={2}>{row.stationCode} · {sq?"Lidhësi":"Connector"} {row.connectorNumber} · {row.driverName ?? (sq?"Pa llogari të verifikuar":"No verified account")}</Text>
        </View>
        <View style={layout.stats}>
          {[[t.energy, waiting ? "…" : row.energyKWh==null ? "—" : row.energyKWh+" kWh"], [sq?"Fuqia":"Power", row.powerKW==null ? "—" : row.powerKW+" kW"],
            [sq?"Bateria":"Battery", row.stateOfCharge==null ? "—" : row.stateOfCharge+"%"], [sq?"Kostoja":"Cost", row.cost==null ? "—" : row.cost+" "+row.currency]].map(([label,value]) =>
            <View key={label} style={layout.stat}><Text style={admin.meta}>{label}</Text><Text style={admin.value}>{value}</Text></View>)}
        </View>
        {waiting && <Text style={admin.meta}>{sq?"Në pritje të matjes së energjisë":"Waiting for energy reading"}</Text>}
        {expanded && <View style={layout.details}>
          <Text style={admin.meta}>{fmt(row.startedAt)} → {row.endedAt?fmt(row.endedAt):"…"}</Text>
          {live && row.energyObservedAt && <Text style={admin.meta}>{sq?"Matja e fundit":"Last reading"} · {fmt(row.energyObservedAt)}</Text>}
          <Text style={admin.meta}>{t.pricePerKWh} · {row.unitPriceSnapshot} {row.currency}</Text>
          {row.driverEmail && <Text selectable style={admin.meta}>{row.driverEmail}</Text>}
          <Text selectable style={admin.meta}>ID · {row.id}</Text>
        </View>}
      </Pressable>;
    })}
    {data && pages > 1 && <View style={layout.pager}>
      <Button secondary disabled={page===1} title={sq?"← Para":"← Previous"} onPress={()=>setPage(page-1)}/>
      <Text style={admin.value}>{page}/{pages}</Text>
      <Button secondary disabled={page>=pages} title={sq?"Tjetër →":"Next →"} onPress={()=>setPage(page+1)}/>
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
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <Pill text={row.level} color={levelColor(row.level)}/>
            <Text style={styles.label}>{row.source}{row.identity ? " · " + row.identity : ""}</Text>
          </View>
          <Text style={styles.body}>{new Date(row.recordedAt).toLocaleString(sq ? "sq-AL" : "en-GB", { hourCycle: "h23" })}</Text>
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

const reportStyles = themedStyles(colors => StyleSheet.create({
  now: { padding: 18, gap: 14, borderRadius: 28, backgroundColor: colors.cockpit, overflow: "hidden", borderWidth: 1, borderColor: colors.cockpitLine },
  glow: { position: "absolute", top: -150, right: -100, width: 320, height: 320, borderRadius: 160, backgroundColor: colors.lime + "0a" },
  chartCard: { padding: 18, gap: 12, borderRadius: 28, backgroundColor: colors.cockpit, borderWidth: 1, borderColor: colors.cockpitLine },
  chartTitle: { fontSize: 16, fontWeight: "700", color: colors.onCockpit },
  chartMeta: { fontSize: 12, color: colors.cockpitMuted, fontVariant: ["tabular-nums"] },
  nowHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
  nowTitle: { fontSize: 13, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase", color: colors.cockpitMuted },
  live: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },
  liveText: { fontSize: 12, color: colors.cockpitMuted, fontVariant: ["tabular-nums"] },
  nowValue: { fontSize: 56, lineHeight: 62, fontWeight: "200", letterSpacing: -2, color: colors.onCockpit, fontVariant: ["tabular-nums"] },
  nowUnit: { fontSize: 16, fontWeight: "500", letterSpacing: 0, color: colors.cockpitMuted },
  stack: { flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden", gap: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { fontSize: 13, color: colors.onCockpit },
  counts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  count: { flexGrow: 1, flexBasis: 76, gap: 2, padding: 10, borderRadius: 16, backgroundColor: "#ffffff0a" },
  countLabel: { fontSize: 12, color: colors.cockpitMuted },
  countValue: { fontSize: 20, fontWeight: "600", color: colors.onCockpit, fontVariant: ["tabular-nums"] },
  range: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 56, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 6 },
  step: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.soft, alignItems: "center", justifyContent: "center" },
  stepGlyph: { fontSize: 26, color: colors.green },
  rangeText: { fontSize: 15, fontWeight: "600", color: colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  kpis: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  kpi: { flexGrow: 1, flexBasis: "45%", minHeight: 96, padding: 14, gap: 4, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.surface },
  kpiSelected: { backgroundColor: colors.cockpit, borderColor: colors.cockpitLine },
  kpiValue: { fontSize: 24, fontWeight: "600", letterSpacing: -.4, color: colors.text, fontVariant: ["tabular-nums"] },
  kpiUnit: { fontSize: 13, fontWeight: "500", color: colors.muted },
  bars: { gap: 6, paddingTop: 4 },
  barSlot: { width: 44, alignItems: "center", gap: 6 },
  barTrack: { height: 120, width: "100%", justifyContent: "flex-end", alignItems: "center", borderRadius: 8, backgroundColor: "#ffffff06" },
  bar: { width: 16, borderRadius: 8, backgroundColor: colors.lime },
  barLabel: { fontSize: 10, color: colors.cockpitMuted },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.soft, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  rankRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  rank: { width: 22, fontSize: 13, fontWeight: "700", color: colors.muted, textAlign: "center", fontVariant: ["tabular-nums"] },
  session: { padding: 16, gap: 10, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.surface,
    shadowColor: colors.shadow, shadowOpacity: .05, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  sessionLive: { borderColor: colors.info },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 },
  stat: { flexGrow: 1, flexBasis: 64, gap: 2 },
  details: { gap: 4, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 },
  pager: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
}));
