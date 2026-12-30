import { useState } from "react";
import { Text, View } from "react-native";
import { toQR } from "toqr";
import type { Device, Driver } from "../../contracts/operations";
import type { Station } from "../../contracts/account";
import { chargingLabel } from "../../shared/charging-qr";
import { apiBase } from "./config";
import { useResource } from "./operations";
import type { EditorProps } from "./Management";
import { shareFile } from "./share-file";
import { Button, Card, ChoiceField, Field, Notice, Skeleton, useUI } from "./ui";
import { messages } from "./i18n";

function labelFile(identity:string, connector:number) {
  const cells=toQR(chargingLabel(identity,connector),0);
  const size=Math.sqrt(cells.length);
  const path=Array.from(cells,(cell,index)=>cell?"M"+index%size+" "+Math.floor(index/size)+"h1v1h-1z":"").join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="410" height="410" viewBox="-4 -4 '+(size+8)+' '+(size+8)+'" shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>';
}

export function DeviceEditor({station,onOpenLogs,...props}: EditorProps & {station:Station;onOpenLogs?:()=>void}) {
  const {language,token,superadmin}=props;
  const path="/admin/stations/"+station.id+"/device";
  const {data,error,reload}=useResource<Device|null>(token,path,language,10000);
  // Preserve unsaved input through transient polling failures. A revoked read
  // removes data entirely, so no editor or device details remain visible.
  const editor = { ...props, path, busy: props.busy || !!error };
  return <>
    {error && <><Notice text={error}/><Button title={messages[language].retry} onPress={() => void reload()}/></>}
    {data === undefined ? !error && <Skeleton/> :
      data === null ? <Provision {...editor}/> : <ManageDevice {...editor} device={data}/>}
    {data && superadmin && onOpenLogs && <Button secondary compact disabled={editor.busy}
      title={language==="sq"?"Hap loget e lidhjes OCPP":"Open OCPP connection logs"} onPress={onOpenLogs}/>}
  </>;
}

function Provision({path,language,submit,busy,change}:EditorProps & {path:string}) {
  const sq=language==="sq";
  const [draft,setDraft]=useState({identity:"",serialNumber:"",vendor:"",model:"",tags:""});
  const field=(key:keyof typeof draft,label:string,maxLength=64)=><Field label={label} value={draft[key]}
    maxLength={maxLength} autoCorrect={false} autoCapitalize="none" multiline={key==="tags"}
    onChangeText={value=>{change();setDraft({...draft,[key]:value});}}/>;
  const {tags,...input}=draft;
  const authorizedTags=tags.split(/[\n,]/).map(tag=>tag.trim()).filter(Boolean);
  return <>
    {field("identity","Charge Point ID",40)}
    {field("serialNumber",sq?"Numri serial":"Serial number")}
    {field("vendor",sq?"Prodhuesi":"Vendor")}
    {field("model",sq?"Modeli":"Model")}
    {field("tags",sq?"Kartat e lejuara, të ndara me presje":"Authorized cards, comma separated",2100)}
    <Button title={sq?"Regjistro pajisjen":"Register device"} disabled={busy||!draft.serialNumber.trim()||!validId(draft.identity)||authorizedTags.length>100||authorizedTags.some(tag=>tag.length>20)}
      onPress={()=>submit({path,method:"POST",body:{...input,authorizedTags,protocol:"1.6J"}},sq?"Regjistro këtë karikues?":"Register this charger?")}/>
  </>;
}

const validId=(value:string)=>/^[A-Za-z0-9_-]{2,40}$/.test(value);

function ManageDevice({device,path,language,token,superadmin,busy,submit,change}: EditorProps & {device:Device;path:string}) {
  const sq=language==="sq", {styles}=useUI();
  const [base]=useState(device);
  const [identity,setIdentity]=useState(device.identity);
  const [driverId,setDriver]=useState(device.assignedDriverId??"");
  const [cardInput,setCard]=useState(device.cardIdTag??"");
  const [shareError,setShareError]=useState(false);
  const drivers=useResource<Driver[]>(token,"/admin/drivers",language,30000,superadmin);
  const features=useResource<{testMode:boolean}>(token,"/features",language,60000,superadmin);
  const testMode=features.data?.testMode===true && !features.error;
  const conflict=base.version!==device.version || base.id!==device.id;
  const { version }=base;
  const url=apiBase(process.env.EXPO_PUBLIC_API_BASE_URL,__DEV__).replace(/^http/,"ws")+"/ws/cs/"+device.identity;
  async function exportLabel(port:number) {
    try {
      setShareError(false);
      await shareFile("greencharge-"+device.identity+"-"+port+".svg",labelFile(device.identity,port),"image/svg+xml");
    } catch {setShareError(true);}
  }
  return <>
    <Card>
      <Text style={styles.tag}>{!device.isEnabled?(sq?"Çaktivizuar":"Disabled"):device.isOnline?(sq?"Në linjë":"Online"):(sq?"Jashtë linje":"Offline")}</Text>
      {device.controllerStatus && <Text style={styles.body}>{sq?"Kontrolluesi":"Controller"} · OCPP 0 · {device.controllerStatus} {device.controllerErrorCode}</Text>}
      <Text style={styles.label}>{device.serialNumber} · {device.vendor} {device.model} · {device.protocol}</Text>
      <Text selectable style={styles.body}>{url}</Text>
      <Text style={styles.body}>{sq?"Kontakti i fundit":"Last seen"} · {device.lastSeenAt?new Date(device.lastSeenAt).toLocaleString():"—"}</Text>
      <Text style={styles.body}>{sq?"Kartat e lejuara":"Authorized cards"} · {device.authorizedTagCount}</Text>
      {!!device.unmappedConnectors?.length && <Notice text={(sq?"Lidhës të pacaktuar":"Unmapped connectors")+" · "+device.unmappedConnectors.join(", ")+". "+
        (sq?"Kontrollo numrat në pajisje. Kur të kenë përfunduar karikimet, rrit numrin e lidhësve te pika dhe ruaje.":"Check the numbers on the charger. Once sessions have ended, increase the station's connector count and save it.")}/>}
      <View style={styles.wrap}>{device.connectors.map(number=><Button key={number} secondary disabled={busy || conflict} title={"QR · "+number} onPress={()=>void exportLabel(number)}/>)}</View>
      {shareError && <Notice text={messages[language].genericError}/>}
    </Card>
    {conflict && <Notice text={messages[language].version_conflict}/>}
    <Field label="Charge Point ID" value={identity} onChangeText={value=>{change();setIdentity(value);}} autoCapitalize="none" autoCorrect={false} maxLength={40}/>
    <Button title={sq?"Ruaj ID-në":"Save ID"} disabled={busy||conflict||!validId(identity)||identity===base.identity}
      onPress={()=>submit({path:path+"/identity",method:"PUT",body:{version,identity}},sq?"Ndrysho ID-në dhe URL-në e lidhjes?":"Change ID and connection URL?")}/>
    {superadmin && <Card>
      <Notice text={drivers.error??""}/>
      <ChoiceField language={language} label={sq?"Drejtuesi":"Driver"} value={driverId} onChange={value=>{change();setDriver(value);setCard("");}}
        options={[{value:"",label:sq?"Pa caktim":"Unassigned"},...(drivers.data??[]).filter(d=>d.isActive||d.id===base.assignedDriverId).map(d=>({value:d.id,label:d.firstName+" "+d.lastName+" · "+d.email}))]}/>
      {driverId!=="" && <Field label={testMode?(sq?"Kartë ose JSON (opsionale)":"Card or JSON (optional)"):(sq?"Kodi i kartës":"Card code")}
        maxLength={4096} autoCapitalize="none" autoCorrect={false} value={cardInput} onChangeText={value=>{change();setCard(value);}}/>}
      <Button title={sq?"Ruaj caktimin":"Save assignment"} disabled={busy||conflict||!drivers.data||!!drivers.error||(!testMode&&!!driverId&&!cardInput.trim())}
        onPress={()=>submit({path:path+"/driver",method:"PUT",body:{version,driverId:driverId||null,cardInput:driverId?cardInput:""}},
          sq?"Ndrysho kush i sheh karikimet?":"Change who sees charging sessions?")}/>
    </Card>}
    <Button tone={base.isEnabled?"danger":undefined} title={base.isEnabled?(sq?"Çaktivizo":"Disable"):(sq?"Aktivizo":"Enable")} disabled={busy||conflict}
      onPress={()=>submit({path,method:"PATCH",body:{version,enabled:!base.isEnabled}},sq?"Ndrysho aksesin e pajisjes?":"Change device access?")}/>
  </>;
}
