import { useEffect, useRef, useState } from "react";
import { Alert, Modal, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { DriverChargingState, Language, Station, StationCharging } from "../../contracts/account";
import { AutomaticSimulator, simulatorErrors, simulatorStopReasons, type SimulatorState } from "../../shared/automatic-simulator";
import { createChargingTestReport, SimulatorTestJournal } from "../../shared/charging-test-report";
import { request } from "./api";
import { apiBase } from "./config";
import { Button, Card, ChoiceField, Chip, Field, Notice, Screen, useUI } from "./ui";
import { shareFile } from "./share-file";
import { messages, errorText } from "./i18n";

type Props = { token:string; language:Language; station:Station; capacity?:number|null; view:StationCharging };

export function Simulator(props:Props) {
  const [open,setOpen]=useState(false);
  const sq=props.language==="sq";
  return <>
    <Button secondary title={sq?"Simulatori · Demo":"Simulator · Demo"} onPress={()=>setOpen(true)}/>
    {open && <Simulation {...props} close={()=>setOpen(false)}/>}
  </>;
}

function Simulation({token,station,language,capacity,view,close}:Props & {close:()=>void}) {
  const {styles}=useUI(), sq=language==="sq";
  const [config,setConfig]=useState({capacity:String(capacity??60),initial:"20",target:"100",power:String(station.powerKW),meter:"0",interval:"5",speed:"1"});
  const [own,setOwn]=useState(Number(station.code.slice(-3))<=3);
  const [state,setState]=useState<SimulatorState>();
  const [reason,setReason]=useState("Local"), [fault,setFault]=useState<string>(simulatorErrors[0]);
  const [error,setError]=useState(""), [busy,setBusy]=useState(false);
  const [existing,setExisting]=useState<{id:number;finalWh:string}>();
  const running=useRef(false), mounted=useRef(true);
  const engine=useRef<AutomaticSimulator|null>(null);
  const [journal]=useState(()=>new SimulatorTestJournal());
  const active=state?.transactionId!=null, connected=!!state?.connected;
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;engine.current?.dispose();};},[]);
  function leave() {
    if (running.current) return;
    if (!active) return close();
    Alert.alert(sq?"Seanca demo do të mbetet e hapur.":"The demo session will remain open.",undefined,
      [{text:sq?"Anulo":"Cancel",style:"cancel"},{text:sq?"Shkëputu":"Disconnect",style:"destructive",onPress:close}]);
  }
  async function run(action:()=>Promise<void>) {
    if (running.current) return;
    running.current=true; setBusy(true);setError("");
    try {await action();}
    catch(failure) {
      const message=errorText(failure,language);
      journal.record({at:new Date().toISOString(),direction:"SYS",action:"ActionFailed",detail:String(failure)});
      if (mounted.current) setError(message);
    } finally {running.current=false;if(mounted.current)setBusy(false);}
  }
  async function prepare() {
    const response=await request<StationCharging>("/driver/stations/"+station.id+(own?"/connect":"/cancel"),token,"POST");
    if (!mounted.current || response.station.id!==station.id) return false;
    if (response.session?.stoppedAt===null) {
      const id=Number(response.diagnostics?.externalSessionId);
      if (!response.diagnostics?.externalSessionId || !Number.isSafeInteger(id) || response.session.energyKWh===null) throw new Error("active_charge");
      setExisting({id,finalWh:String((response.diagnostics.meterStartWh??0)+Math.ceil(response.session.energyKWh*1000))});
      return false;
    }
    setExisting(undefined);
    return true;
  }
  const number=(key:keyof typeof config)=>config[key].trim()?Number(config[key].replace(",",".")):NaN;
  async function connect() {
    if (!station.isDemo || !/^SIM-\d{3}$/.test(station.code) || !view.canConnect) return;
    const access=await request<DriverChargingState>("/driver/charging-sessions",token);
    if (!access.canTestSimulator || !mounted.current) throw new Error("genericError");
    const origin=apiBase(process.env.EXPO_PUBLIC_API_BASE_URL,__DEV__).replace(/^http/,"ws");
    const url=origin+"/ws/cs/"+station.code;
    let sequence=0;
    const simulator=new AutomaticSimulator({url,stationCode:station.code,capacityKWh:number("capacity"),
      initialSoc:number("initial"),targetSoc:number("target"),powerKW:number("power"),meterStartWh:number("meter"),
      intervalSeconds:number("interval"),speed:number("speed")},setState,log=>journal.record(log),
      undefined,Date.now,()=>Date.now().toString(36)+"-"+(++sequence).toString(36));
    if (!own) await prepare();
    if (!mounted.current) return;
    engine.current?.dispose();engine.current=simulator;
    await simulator.connect();
  }
  async function report(){
    const data=createChargingTestReport({source:"automatic-simulator",station,view,simulator:{
      state:engine.current?.snapshot??null,config:engine.current?.config??null,traffic:journal.snapshot(),
      lastError:error||null,associateWithAccount:own,existingTransaction:existing?{id:existing.id,finalWh:Number(existing.finalWh)}:null
    }});
    await shareFile("greencharge-demo-"+Date.now()+".json",JSON.stringify(data,null,2),"application/json");
  }
  const field=(key:keyof typeof config,label:string)=><Field label={label} keyboardType="decimal-pad" editable={!busy}
    value={config[key]} onChangeText={value=>setConfig({...config,[key]:value})}/>;
  const action=(title:string,fn:(simulator:AutomaticSimulator)=>Promise<void>,disabled=false)=>
    <Button secondary title={title} disabled={busy||disabled} onPress={()=>void run(()=>fn(engine.current!))}/>;
  const options=(values:readonly string[])=>values.map(value=>({value,label:value}));
  return <Modal animationType="slide" onRequestClose={leave}>
    <SafeAreaProvider><SafeAreaView style={styles.screen}><Screen language={language}>
      <View style={styles.row}><Text style={styles.label}>DEMO · {station.code}</Text><Button secondary title={sq?"Mbyll":"Close"} disabled={busy} onPress={leave}/></View>
      <Notice text={error}/>
      {state && <Card>
        <Text style={styles.tag}>{connected?state.status:(sq?"Shkëputur":"Disconnected")} · {state.transactionId??"—"}</Text>
        <Text style={styles.metric}>{state.energyKWh.toFixed(3)} kWh</Text>
        <Text style={styles.label}>{state.soc.toFixed(1)}% · {state.powerKW} kW</Text>
      </Card>}
      {!connected && !active && <>
        {field("capacity",messages[language].batteryCapacity)}
        {field("initial",sq?"Bateria fillestare (%)":"Initial battery (%)")}
        {field("target",sq?"Objektivi (%)":"Target (%)")}
        {field("power",sq?"Fuqia (kW)":"Power (kW)")}
        {field("meter",sq?"Matësi fillestar (Wh)":"Initial meter (Wh)")}
        {field("interval",sq?"Intervali (s)":"Interval (s)")}
        {field("speed",sq?"Shpejtësia (×)":"Speed (×)")}
        <Chip title={sq?"Lidhe me llogarinë time":"Link to my account"} selected={own} disabled={busy} onPress={()=>setOwn(!own)}/>
        <Button title={sq?"Lidh simulatorin":"Connect simulator"} disabled={busy} onPress={()=>void run(connect)}/>
      </>}
      {!connected && engine.current && action(sq?"Rilidhu":"Reconnect",sim=>sim.connect())}
      {connected && <>
        {!active && !existing && <Button title={sq?"Nis provën":"Start simulation"} disabled={busy} onPress={()=>void run(async()=>{if(await prepare()) await engine.current!.start();})}/>}
        {existing && <>
          <Field label={sq?"Matësi final (Wh)":"Final meter (Wh)"} keyboardType="number-pad" value={existing.finalWh} onChangeText={finalWh=>setExisting({...existing,finalWh})}/>
          {action((sq?"Përfundo transaksionin demo ":"Finish demo transaction ")+existing.id,async sim=>{await sim.stopExisting(existing.id,Number(existing.finalWh));setExisting(undefined);},!existing.finalWh)}
        </>}
        {active && <>
          {state?.status==="Charging" ? <View style={styles.wrap}>
            {action(sq?"Pauzë nga makina":"Vehicle pause",sim=>sim.pause())}
            {action(sq?"Pauzë nga pika":"Charger pause",sim=>sim.pause(true))}
          </View> : action(sq?"Vazhdo":"Resume",sim=>sim.resume())}
          {field("power",sq?"Fuqia (kW)":"Power (kW)")}
          {action(sq?"Ndrysho fuqinë":"Set power",sim=>sim.setPower(number("power")))}
          <ChoiceField label={sq?"Arsyeja":"Stop reason"} options={options(simulatorStopReasons)} language={language} value={reason} onChange={setReason}/>
          {action(sq?"Ndalo provën":"Stop simulation",sim=>sim.stop(reason))}
        </>}
        <ChoiceField language={language} label={sq?"Defekti":"Fault"} value={fault} options={options(simulatorErrors)} onChange={setFault}/>
        {action(sq?"Dërgo defektin":"Send fault",sim=>sim.fault(fault))}
        {!active && <View style={styles.wrap}>{(["Available","Unavailable","Reserved"] as const).map(value=>
          <Chip key={value} title={value} selected={false} disabled={busy} onPress={()=>void run(()=>engine.current!.reportStatus(value))}/>)}</View>}
        {action(sq?"Shkëputu":"Disconnect",async sim=>sim.disconnect())}
      </>}
      <Button secondary disabled={busy} title={sq?"Eksporto provën":"Export report"} onPress={()=>void run(report)}/>
      {journal.snapshot().logs.slice(-12).reverse().map((log,i)=><Text selectable key={i} style={styles.body}>{log.direction} · {log.action} · {log.detail}</Text>)}
    </Screen></SafeAreaView></SafeAreaProvider>
  </Modal>;
}
