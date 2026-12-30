import { useRef, useState } from "react";
import { Alert, Modal, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { Station } from "../../contracts/account";
import type { Administrator, Driver, Location } from "../../contracts/operations";
import { request } from "./api";
import { operationError, useResource, type OperatorProps } from "./operations";
import { Button, Card, ChoiceField, Chip, Field, Icon, Notice, Screen, Skeleton, useUI, type IconName } from "./ui";
import { stationState, stationStates } from "./station-data";
import { messages } from "./i18n";
import { DeviceEditor } from "./DeviceEditor";
import { StationMap } from "./StationMap";
import { Logs } from "./OperationsReports";
import { BackBar } from "./admin-ui";

type Kind = "stations" | "locations" | "drivers" | "administrators";
type Row = Station | Location | Driver | Administrator;
type Edit = { kind: "stations"; item?: Station } | { kind:"locations"; item?: Location }
  | { kind:"administrators"; item?: Administrator } | { kind:"drivers"; item: Driver }
  | { kind:"device"; item: Station };
type Action = { path:string; method:"POST"|"PUT"|"PATCH"; body:object };
export type EditorProps = OperatorProps & { busy:boolean; submit:(action:Action, confirmation?:string)=>void; change:()=>void };

export function Management({ section, ...props }:OperatorProps & {section:Kind}) {
  const { token, language, superadmin } = props;
  const sq = language==="sq", t = messages[language], { styles, colors, scheme }=useUI();
  const icons: Record<Kind, IconName> = { stations:"bolt", locations:"pin", drivers:"user", administrators:"lock" };
  const [search,setSearch]=useState("");
  const [details,setDetails]=useState("");
  const [edit,setEdit]=useState<Edit>();
  const [showLogs,setShowLogs]=useState(false);
  const [error,setError]=useState(""), [saved,setSaved]=useState(false);
  const [busy,setBusy]=useState(false), pending=useRef(false), dirty=useRef(false);
  const enabled = superadmin || section==="stations" || section==="locations";
  const list=useResource<Row[]>(token,"/admin/"+section,language,15000,enabled);
  const canEdit=superadmin || section==="stations";
  if (!enabled) return null;
  const create = sq?"Shto":"Add", archive=sq?"Arkivo":"Archive", archived=sq?"Arkivuar":"Archived";
  function open(next:Edit) {
    dirty.current=false; setError(""); setSaved(false); setEdit(next);
  }
  function close() {
    if (pending.current) return;
    if (!dirty.current) return setEdit(undefined);
    Alert.alert(sq?"Të hidhen ndryshimet?":"Discard changes?",undefined,[
      {text:sq?"Anulo":"Cancel",style:"cancel"},
      {text:sq?"Mos ruaj":"Discard",style:"destructive",onPress:()=>setEdit(undefined)},
    ]);
  }
  async function saveAction<T>(action:Action, onSaved:(result:T)=>Promise<void>) {
    if (pending.current || !canEdit || !list.data || list.error) return;
    pending.current=true; setBusy(true); setError("");
    try { await onSaved(await request<T>(action.path,token,action.method,action.body)); }
    catch(failure) { setError(operationError(failure,language)); }
    finally { pending.current=false; setBusy(false); }
  }
  function submit(action:Action, confirmation?:string) {
    const save = () => saveAction(action, async () => {
      setSaved(true); setEdit(undefined);
      await list.reload();
    });
    if (!confirmation) return void save();
    Alert.alert(confirmation,undefined,[{text:sq?"Anulo":"Cancel",style:"cancel"},
      {text:sq?"Konfirmo":"Confirm",style:"destructive",onPress:()=>void save()}]);
  }
  const current=edit?.item;
  // Polling keeps running while a form is open; a newer server version must be
  // loaded explicitly so an edit never silently overwrites someone else's change.
  const latest=current && edit?.kind!=="device" ? list.data?.find(row=>row.id===current.id) : undefined;
  const outdated=!!current && !!list.data && edit?.kind!=="device" && (!latest || latest.version!==current.version);
  const editor={ ...props, submit, busy:busy || !!list.error || outdated, change:()=>{dirty.current=true;} };
  function reloadLatest() {
    if (!edit || !latest || pending.current) return;
    const next={...edit,item:latest} as Edit;
    if (!dirty.current) return open(next);
    Alert.alert(sq?"Të hidhen ndryshimet?":"Discard changes?",undefined,[
      {text:sq?"Anulo":"Cancel",style:"cancel"},
      {text:sq?"Ngarko versionin e ri":"Load latest",style:"destructive",onPress:()=>open(next)},
    ]);
  }
  const isStation=edit?.kind==="stations";
  const isArchived=current && ("isArchived" in current ? current.isArchived : "archivedAt" in current && current.archivedAt);
  const versionAction=(operation:string, title:string) => {
    if (current) submit({path:"/admin/"+section+"/"+current.id+"/"+operation,method:"POST",body:{version:current.version}},
      title+" · "+("name" in current?current.name:current.email)+"?");
  };
  const rows=list.data?.filter(row=>("name" in row ? [row.name,row.city,row.address,"code" in row?row.code:""] :
    [row.firstName,row.lastName,row.email,row.phone]).join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <Screen language={language} refresh={list.reload}>
      <Field label={sq?"Kërko":"Search"} value={search} onChangeText={setSearch} returnKeyType="search"/>
      {canEdit && section!=="drivers" && <Button title={"+ "+create} disabled={busy || !list.data || !!list.error} onPress={()=>open({kind:section})}/>}
      <Notice text={list.error??""}/>
      {saved && <Notice success text={t.saved}/>}
      {!rows && !list.error && <Skeleton/>}
      {!rows?.length && rows && <Text style={styles.body}>{sq?"Pa rezultate":"No matches"}</Text>}
      {rows?.map(row=>{
        const station="code" in row?row:null;
        const inactive="isArchived" in row?row.isArchived:"archivedAt" in row && row.archivedAt;
        const tint=inactive?colors.muted:station?stationState(station.status,language).color:colors.green;
        return <Card key={row.id}>
          <View style={{flexDirection:"row",alignItems:"center",gap:12}}>
            <View style={{width:44,height:44,borderRadius:22,backgroundColor:tint+"1f",alignItems:"center",justifyContent:"center"}}><Icon name={icons[section]} size={19} color={scheme==="dark"?colors.text:tint}/></View>
            <View style={{flex:1,gap:2}}>
              <Text style={{fontSize:16,fontWeight:"700",color:colors.text}} numberOfLines={2}>{"name" in row?row.name:row.firstName+" "+row.lastName}</Text>
              <Text style={{fontSize:13,lineHeight:18,color:colors.muted}} numberOfLines={2}>{station && station.code+" · "}{"name" in row?row.address+" · "+row.city:[row.email,row.phone].filter(Boolean).join(" · ")}</Text>
            </View>
          </View>
          <View style={styles.wrap}>
            {inactive ? <Text style={styles.tag}>{archived}</Text> : station ? <>
              <Text style={[styles.tag,{backgroundColor:tint+"1f",color:scheme==="dark"?colors.text:tint}]}>{stationState(station.status,language).text}</Text>
              <Text style={styles.tag}>{station.connectorCount} × {station.connectorType} · {station.powerKW} kW</Text>
            </> : "isActive" in row && <Text style={styles.tag}>{row.isActive?(sq?"Aktive":"Active"):(sq?"Joaktive":"Inactive")}</Text>}
            {"cardId" in row && <Text style={styles.tag}>{sq?"Karta":"Card"} · {row.cardId??"—"}</Text>}
          </View>
          <View style={styles.wrap}>
            {canEdit && (!inactive || station) && <Button secondary compact disabled={busy} title={inactive?(sq?"Veprime":"Actions"):(sq?"Redakto":"Edit")}
              onPress={()=>open("code" in row?{kind:"stations",item:row}:"city" in row?{kind:"locations",item:row}:
                "cardId" in row?{kind:"drivers",item:row}:{kind:"administrators",item:row})}/>}
            {station && !inactive && !station.isDemo && <Button secondary compact disabled={busy} title={sq?"Pajisja":"Device"} onPress={()=>open({kind:"device",item:station})}/>}
            {!canEdit && "latitude" in row && <Button secondary compact title={details===row.id?(sq?"Mbyll":"Close"):(sq?"Detajet":"Details")}
              onPress={()=>setDetails(details===row.id?"":row.id)}/>}
          </View>
          {details===row.id && "latitude" in row && <View accessible accessibilityLabel={(sq?"Koordinatat ":"Coordinates ")+row.latitude+", "+row.longitude} style={{gap:2}}>
            <Text style={{fontSize:13,color:colors.muted}}>{sq?"Koordinatat":"Coordinates"}</Text>
            <Text selectable style={{fontSize:15,color:colors.text,fontVariant:["tabular-nums"]}}>{row.latitude}, {row.longitude}</Text>
            <Text style={{fontSize:13,color:colors.muted}}>{sq?"Vetëm Superadmin mund të ndryshojë vendndodhjet.":"Only Superadmin can change locations."}</Text>
          </View>}
        </Card>;
      })}
    </Screen>
    {edit && list.data && <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaProvider><SafeAreaView style={styles.screen}>
        <Screen language={language}>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={[styles.title,{fontSize:24,flex:1}]} numberOfLines={2}>{current ? ("name" in current?current.name:current.email) : create}</Text>
            <Button secondary compact disabled={busy} title={sq?"Anulo":"Cancel"} onPress={close}/>
          </View>
          {outdated && <>
            <Notice text={latest?(sq?"Ky regjistrim ka ndryshuar në server. Ngarko versionin e ri përpara ruajtjes.":"This record changed on the server. Load the latest version before saving."):(sq?"Ky regjistrim nuk është më i disponueshëm.":"This record is no longer available.")}/>
            {latest && <Button secondary title={sq?"Ngarko versionin e ri":"Load latest version"} disabled={busy} onPress={reloadLatest}/>}
          </>}
          {edit.kind==="device" ? <DeviceEditor {...editor} station={edit.item} onOpenLogs={superadmin ? ()=>setShowLogs(true) : undefined}/> :
            isArchived ? <>
              <Button disabled={editor.busy} title={sq?"Riaktivizo":"Restore"} onPress={()=>versionAction("restore",sq?"Riaktivizo":"Restore")}/>
              <Button disabled={editor.busy} tone="danger" title={sq?"Fshi pikën":"Delete station"} onPress={()=>versionAction("delete",sq?"Fshi pikën dhe ruaj historikun":"Delete station and retain history")}/>
            </> : edit.kind==="stations" ? <PointEditor {...editor} station={edit.item}
              createLocation={superadmin ? (action, done) => void saveAction<Location>(action, done) : undefined}/> :
            edit.kind==="locations" ? <PlaceEditor {...editor} place={edit.item}/> :
            edit.kind==="drivers" ? <CardEditor {...editor} driver={edit.item}/> :
            <AdminEditor {...editor} admin={edit.item}/>}
          <Notice text={error || list.error || ""}/>
          {current && !isArchived && edit.kind!=="device" && edit.kind!=="drivers" &&
            <Button title={archive} tone="danger" disabled={editor.busy || !!(isStation && edit.item && ["Charging","Occupied"].includes(edit.item.status))}
              onPress={()=>versionAction("archive",archive)}/>}
        </Screen>
        {edit.kind==="device" && superadmin && showLogs && <Modal animationType="slide" onRequestClose={()=>setShowLogs(false)}>
          <SafeAreaProvider><SafeAreaView style={styles.screen}>
            <BackBar title={sq?"Loget e lidhjes":"Connection logs"} language={language} onBack={()=>setShowLogs(false)}/>
            <Logs {...props}/>
          </SafeAreaView></SafeAreaProvider>
        </Modal>}
      </SafeAreaView></SafeAreaProvider>
    </Modal>}
  </>;
}

function CardEditor({driver,language,busy,submit,change}:EditorProps & {driver:Driver}) {
  const [card,setCard]=useState(driver.cardId??"");
  return <>
    <Field label={language==="sq"?"Karta · lëre bosh për ta hequr":"Card · clear to unlink"} value={card} autoCapitalize="none" autoCorrect={false}
      onChangeText={value=>{change();setCard(value);}} maxLength={20}/>
    <Button disabled={busy || card.trim()===(driver.cardId??"")} title={messages[language].save} onPress={()=>submit({
      path:"/admin/drivers/"+driver.id+"/card",method:"PUT",body:{version:driver.version,cardId:card.trim()||null}
    },language==="sq"?"Ndrysho kartën e drejtuesit?":"Change driver card?")}/>
  </>;
}

function PointEditor({station,language,token,superadmin,busy,submit,change,createLocation}:EditorProps & {
  station?:Station; createLocation?: (action:Action, done:(place:Location)=>Promise<void>)=>void;
}) {
  const {data,error,reload}=useResource<Location[]>(token,"/admin/locations",language);
  const sq=language==="sq", {styles}=useUI();
  const [addingPlace,setAddingPlace]=useState(false);
  const [draft,setDraft]=useState({
    name:station?.name??"", code:station?.code??"", connectorType:station?.connectorType??"CCS2",
    connectorCount:String(station?.connectorCount??1), powerKW:String(station?.powerKW??""), pricePerKWh:String(station?.pricePerKWh??""),
    status:station?.status??"Unknown", locationId:station?.locationId??"", reason:"",
  });
  const place=data?.find(item=>item.id===draft.locationId && !item.isArchived);
  const connectorCount=Number(draft.connectorCount), powerKW=Number(draft.powerKW.replace(",",".")), pricePerKWh=Number(draft.pricePerKWh.replace(",","."));
  const reason=!!station && (station.status!==draft.status || station.pricePerKWh!==pricePerKWh);
  const valid=place && draft.name.trim().length>=2 && draft.code.trim().length>=2 && draft.connectorType.trim()
    && Number.isInteger(connectorCount) && connectorCount>=1 && connectorCount<=100 && Number.isFinite(powerKW) && powerKW>0
    && draft.pricePerKWh.trim() && Number.isFinite(pricePerKWh) && pricePerKWh>=0 && (!reason || draft.reason.trim().length>=3);
  const field=(key:keyof typeof draft,label:string,maxLength:number,numeric=false)=><Field label={label} value={draft[key]} maxLength={maxLength}
    keyboardType={numeric?"decimal-pad":"default"} onChangeText={value=>{change();setDraft({...draft,[key]:value});}}/>;
  return <>
    <Notice text={error??""}/>
    {error && <Button secondary compact title={messages[language].retry} onPress={()=>void reload()}/>}
    <ChoiceField language={language} label={sq?"Vendndodhja":"Location"} value={draft.locationId} options={(data??[]).filter(p=>!p.isArchived).map(p=>({value:p.id,label:p.name+" · "+p.city}))}
      onChange={locationId=>{change();setDraft({...draft,locationId});}}/>
    {superadmin && createLocation && (addingPlace ? <Card>
      <Text accessibilityRole="header" style={styles.label}>{sq?"Vendndodhje e re":"New location"}</Text>
      <PlaceEditor language={language} token={token} superadmin={superadmin} busy={busy} change={change}
        submitLabel={sq?"Krijo vendndodhjen":"Create location"}
        submit={action=>createLocation(action, async place=>{
          change(); setDraft(current=>({...current,locationId:place.id}));
          setAddingPlace(false);
          await reload();
        })}/>
      <Button secondary compact disabled={busy} title={sq?"Anulo vendndodhjen e re":"Cancel new location"} onPress={()=>setAddingPlace(false)}/>
    </Card> : <Button secondary compact disabled={busy} title={sq?"Shto vendndodhje":"Add location"} onPress={()=>setAddingPlace(true)}/>)}
    {data && !data.some(p=>!p.isArchived) && <Text style={styles.body}>{sq?"Duhet një vendndodhje aktive.":"An active location is required."}</Text>}
    {field("name",sq?"Emri":"Name",120)}
    {field("code",sq?"Kodi":"Code",40)}
    {field("connectorType",sq?"Lidhësi":"Connector",80)}
    {field("connectorCount",sq?"Numri i lidhësve":"Connector count",3,true)}
    {field("powerKW",sq?"Fuqia (kW)":"Power (kW)",12,true)}
    {field("pricePerKWh","EUR/kWh",12,true)}
    <ChoiceField language={language} label={sq?"Gjendja":"Status"} value={draft.status}
      options={Object.keys(stationStates).map(value=>({value,label:stationState(value,language).text}))}
      onChange={value=>{change();setDraft({...draft,status:value as Station["status"]});}}/>
    {reason && field("reason",sq?"Arsyeja e ndryshimit":"Reason for change",500)}
    <Button title={messages[language].save} disabled={busy || addingPlace || !valid || !!error} onPress={()=>place && !addingPlace && submit({
      path:"/admin/stations"+(station?"/"+station.id:""),method:station?"PATCH":"POST",
      body:{...draft, connectorCount,powerKW,pricePerKWh,version:station?.version??0,city:place.city,address:place.address,latitude:place.latitude,longitude:place.longitude}
    })}/>
  </>;
}

function PlaceEditor({place,language,busy,submit,change,submitLabel}:EditorProps & {place?:Location;submitLabel?:string}) {
  const sq=language==="sq";
  const [draft,setDraft]=useState({name:place?.name??"",city:place?.city??"",address:place?.address??"",latitude:String(place?.latitude??""),longitude:String(place?.longitude??"")});
  const [pick,setPick]=useState(false);
  const map=useRef({view:{center:{latitude:place?.latitude??41.3275,longitude:place?.longitude??19.8187},zoom:15}});
  const latitude=Number(draft.latitude.replace(",",".")),longitude=Number(draft.longitude.replace(",","."));
  const valid=draft.name.trim().length>=2 && draft.city.trim().length>=2 && draft.address.trim().length>=2 && draft.latitude.trim() && draft.longitude.trim() && Math.abs(latitude)<=90 && Math.abs(longitude)<=180;
  const field=(key:keyof typeof draft,label:string,maxLength:number)=><Field label={label} value={draft[key]} maxLength={maxLength}
    editable={!busy} onChangeText={value=>{change();setDraft({...draft,[key]:value});}}/>;
  return <>
    {field("name",sq?"Emri":"Name",120)}
    {field("city",sq?"Qyteti":"City",80)}
    {field("address",sq?"Adresa":"Address",200)}
    <Button secondary disabled={busy} title={sq?"Zgjidh në hartë":"Choose on map"} onPress={()=>setPick(true)}/>
    {pick && <Modal onRequestClose={()=>setPick(false)}><SafeAreaProvider><SafeAreaView style={{flex:1}}>
      <View style={{flex:1}}><StationMap stations={[]} language={language} stale={false} mapSession={map.current} onSelect={()=>{}}/>
      <View pointerEvents="none" style={{position:"absolute",top:"50%",left:"50%",width:16,height:16,margin:-8,borderWidth:3,borderRadius:8,borderColor:"#0c2a21",backgroundColor:"#c6f16a"}}/>
      </View><Button title={sq?"Përdor qendrën e hartës":"Use map center"} onPress={()=>{
        const center=map.current.view.center; change();setDraft({...draft,latitude:String(center.latitude),longitude:String(center.longitude)});setPick(false);
      }}/>
      <Button secondary title={sq?"Anulo":"Cancel"} onPress={()=>setPick(false)}/>
    </SafeAreaView></SafeAreaProvider></Modal>}
    {field("latitude",sq?"Gjerësia gjeografike":"Latitude",24)}
    {field("longitude",sq?"Gjatësia gjeografike":"Longitude",24)}
    <Button title={submitLabel??messages[language].save} disabled={busy||!valid} onPress={()=>submit({
      path:"/admin/locations"+(place?"/"+place.id:""),method:place?"PATCH":"POST",
      body:{...draft,latitude,longitude,version:place?.version??0}
    })}/>
  </>;
}

function AdminEditor({token,admin,language,busy,submit,change}:EditorProps & {admin?:Administrator}) {
  const sq=language==="sq", t=messages[language], {styles}=useUI();
  const stations=useResource<Station[]>(token,"/admin/stations",language);
  const places=useResource<Location[]>(token,"/admin/locations",language);
  const [draft,setDraft]=useState({
    firstName:admin?.firstName??"",lastName:admin?.lastName??"",email:admin?.email??"",phone:admin?.phone??"",password:"",
    isActive:admin?.isActive??true,locationIds:admin?.locationIds??[],stationIds:admin?.stationIds??[],version:admin?.version??0,
  });
  function update(next:Partial<typeof draft>) {change();setDraft({...draft,...next});}
  const grants=(key:"locationIds"|"stationIds",items:(Location|Station)[]) => <View style={styles.wrap}>
    {items.filter(item=>!item.isArchived||draft[key].includes(item.id)).map(item=>{
      const selected=draft[key].includes(item.id);
      return <Chip key={item.id} title={item.name+("code" in item?" · "+item.code:"")+(item.isArchived?(sq?" · Arkivuar":" · Archived"):"")} selected={selected}
        onPress={()=>update({[key]:selected?draft[key].filter(id=>id!==item.id):[...draft[key],item.id]})}/>;
    })}
  </View>;
  const valid=draft.firstName.trim() && draft.lastName.trim() && /^\S+@\S+\.\S+$/.test(draft.email) && (draft.password.length>=12 || admin && !draft.password);
  return <>
    <Field label={t.firstName} value={draft.firstName} maxLength={80} onChangeText={firstName=>update({firstName})}/>
    <Field label={t.lastName} value={draft.lastName} maxLength={80} onChangeText={lastName=>update({lastName})}/>
    <Field label={t.email} value={draft.email} maxLength={254} keyboardType="email-address" autoCapitalize="none" onChangeText={email=>update({email})}/>
    <Field label={t.phone} value={draft.phone} keyboardType="phone-pad" maxLength={32} onChangeText={phone=>update({phone})}/>
    <Field label={admin?(sq?"Fjalëkalim i ri (opsional)":"New password (optional)"):t.password} value={draft.password} secureTextEntry autoComplete="new-password" maxLength={128} onChangeText={password=>update({password})}/>
    <Text style={styles.body}>{t.passwordHint}</Text>
    <Chip title={sq?"Llogari aktive":"Active account"} selected={draft.isActive} onPress={()=>update({isActive:!draft.isActive})}/>
    <Notice text={stations.error||places.error||""}/>
    <Text style={styles.label}>{sq?"Vendndodhjet dhe të gjitha pikat e tyre":"Locations and all their stations"}</Text>
    {grants("locationIds",places.data??[])}
    <Text style={styles.label}>{sq?"Pikat individuale":"Individual stations"}</Text>
    {grants("stationIds",stations.data??[])}
    <Button title={t.save} disabled={busy||!valid||!stations.data||!places.data||!!stations.error||!!places.error}
      onPress={()=>submit({path:"/admin/administrators"+(admin?"/"+admin.id:""),method:admin?"PATCH":"POST",body:draft},sq?"Ruaj llogarinë dhe lejet?":"Save account and permissions?")}/>
  </>;
}
