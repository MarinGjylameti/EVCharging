import test from "node:test";
import assert from "node:assert/strict";
import { compile, hooks, jsx, mockUI, nodes } from "./helpers/compile.mjs";

const i18n = compile("../../src/i18n.ts");
class ApiError extends Error {
  constructor(status) { super("access_denied"); this.status = status; }
}
function harness(request) {
  const state = hooks();
  const operations = compile("../../src/operations.ts", {
    react: state.react, "./api": { request, ApiError }, "./i18n": i18n,
    "./use-foreground-poll": { useForegroundPoll() {} },
  });
  return { ...operations, render(token = "operator", path = "/admin/logs") {
    state.reset();
    return operations.useResource(token, path, "en");
  }};
}
test("operator menus follow server roles and unknown roles fail closed", () => {
  const { allowedSections, query } = harness();
  for (const role of ["DRIVER", "OTHER", undefined]) assert.deepEqual(allowedSections(role), []);
  assert.deepEqual(allowedSections("ADMIN"), ["analytics","map","stations","locations","prices","audit"]);
  for (const name of ["logs", "drivers", "administrators"]) assert.ok(allowedSections("SUPERADMIN").includes(name));
  assert.equal(query({driver:"A & B", stationId:"", page:2}), "?driver=A%20%26%20B&page=2");
});

test("a slow poll, aborted request and filter or identity changes never replace the current result", async () => {
  const pending = [];
  const { render } = harness(() => new Promise(resolve => pending.push(resolve)));
  const {reload} = render();
  const old = reload(), latest = reload();
  pending[1]("current"); await latest;
  pending[0]("old"); await old;
  assert.equal(render().data, "current");
  const controller = new AbortController();
  const aborted = reload(controller.signal);
  controller.abort(); pending[2]("cancelled"); await aborted;
  assert.equal(render().data, "current");
  assert.equal(render("other").data, undefined);
  assert.equal(render("operator", "/admin/logs?source=HTTP").data, undefined);
});

test("network errors retain the scoped result but revocation or deletion discards it", async () => {
  for (const status of [401,403,404]) {
    let failure;
    const { render } = harness(async () => { if (failure) throw failure; return ["private"]; });
    await render().reload();
    failure = new Error("service_unavailable"); await render().reload();
    assert.ok(render().error);
    assert.deepEqual(render().data, ["private"]);
    failure = new ApiError(status); await render().reload();
    assert.equal(render().data, undefined);
  }
});

const native = { Text:"Text", View:"View", Modal:"Modal" };
const ui = mockUI({ Button:"Button", Field:"Field", Card:"Card", ChoiceField:"ChoiceField", Screen:"Screen", Notice:"Notice" });
const button = (tree, title) => nodes(tree, n => n.type === "Button" && n.props.title === title)[0]?.props;
const managementViews = { "./OperationsReports": { Logs:"Logs" }, "./admin-ui": { BackBar:"BackBar" } };

test("admin can view locations but cannot edit them or load superadmin lists", () => {
  const state = hooks(), reads = [];
  const { Management } = compile("../../src/Management.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native":native, "react-native-safe-area-context":{},
    ...managementViews, "./api":{}, "./i18n":i18n, "./ui":ui, "./station-data":{}, "./StationMap":{}, "./DeviceEditor":{},
    "./operations":{useResource:(_,path,_language,_interval,enabled) => {
      if (enabled) reads.push(path);
      return {data:[{id:"one",name:"Test",city:"Tirana"}]};
    }},
  });
  const render = section => { state.reset(); return Management({ section, language:"en", token:"operator", superadmin:false }); };
  const tree = render("locations");
  assert.equal(button(tree,"+ Add"), undefined);
  assert.equal(button(tree,"Edit"), undefined);
  assert.equal(render("drivers"), null);
  assert.equal(render("administrators"), null);
  assert.deepEqual(reads, ["/admin/locations"]);
});

test("archiving asks for confirmation and submits the opened version only once", async () => {
  const state = hooks(), writes = [];
  let confirm, finish;
  const { Management } = compile("../../src/Management.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native-safe-area-context":{},
    "react-native":{ ...native, Alert:{ alert:(_title,_body,actions) => { confirm = actions[1].onPress; } } },
    ...managementViews, "./i18n":i18n, "./ui":ui, "./station-data":{stationState:()=>({text:"Available"})}, "./StationMap":{}, "./DeviceEditor":{},
    "./operations":{useResource:()=>({ data:[{id:"one",code:"S",name:"Test",version:7}], reload:async()=>{} })},
    "./api":{request:(...args)=>{ writes.push(args); return new Promise(resolve=>{finish=resolve;}); }},
  });
  function render() { state.reset(); return Management({ section:"stations", language:"en", token:"operator", superadmin:false }); }
  button(render(),"Edit").onPress();
  button(render(),"Archive").onPress();
  assert.equal(writes.length,0);
  confirm(); confirm();
  assert.deepEqual(writes,[["/admin/stations/one/archive","operator","POST",{version:7}]]);
  finish(); await Promise.resolve();
  assert.equal(button(render(),"Archive"),undefined);
});

test("a newer polled version blocks saving until the latest record is loaded", () => {
  const state = hooks(), writes = [];
  const resource = { data:[{id:"one",code:"S",name:"Test",version:7}], reload:async()=>{} };
  const { Management } = compile("../../src/Management.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native-safe-area-context":{},
    "react-native":{ ...native, Alert:{ alert(){} } },
    ...managementViews, "./i18n":i18n, "./ui":ui, "./station-data":{stationState:()=>({text:"Available"})}, "./StationMap":{}, "./DeviceEditor":{},
    "./operations":{useResource:()=>resource},
    "./api":{request:(...args)=>{ writes.push(args); return Promise.resolve(); }},
  });
  function render() { state.reset(); return Management({ section:"stations", language:"en", token:"operator", superadmin:false }); }
  button(render(),"Edit").onPress();
  assert.equal(button(render(),"Load latest version"), undefined);
  assert.equal(button(render(),"Archive").disabled, false);
  resource.data = [{id:"one",code:"S",name:"Test",version:8}];
  assert.equal(button(render(),"Archive").disabled, true);
  button(render(),"Load latest version").onPress();
  assert.equal(button(render(),"Load latest version"), undefined);
  assert.equal(button(render(),"Archive").disabled, false);
  assert.equal(writes.length, 0);
});

test("admin sees read-only location coordinates without edit actions", () => {
  const state = hooks();
  const { Management } = compile("../../src/Management.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native":native, "react-native-safe-area-context":{},
    ...managementViews, "./api":{}, "./i18n":i18n, "./ui":ui, "./station-data":{}, "./StationMap":{}, "./DeviceEditor":{},
    "./operations":{useResource:()=>({data:[{id:"one",name:"Test",city:"Tirana",address:"Rruga 1",latitude:41.3,longitude:19.8,version:1}]})},
  });
  const render = () => { state.reset(); return Management({ section:"locations", language:"en", token:"operator", superadmin:false }); };
  button(render(),"Details").onPress();
  const tree = render();
  assert.equal(button(tree,"Edit"), undefined);
  assert.ok(nodes(tree, n => n.props?.accessibilityLabel === "Coordinates 41.3, 19.8").length);
});

test("Superadmin can create and select a location without discarding the station draft", async () => {
  for (const superadmin of [false, true]) {
    const state = hooks(), writes = [];
    const place = { id:"new", name:"New site", city:"Tirana", address:"Rruga 1", latitude:41.3, longitude:19.8 };
    const locations = { data:[], reload:async () => { locations.data = [place]; } };
    const { Management } = compile("../../src/Management.tsx", {
      react:state.react, "react/jsx-runtime":jsx, "react-native":native, "react-native-safe-area-context":{},
      ...managementViews, "./i18n":i18n, "./ui":ui, "./station-data":{stationStates:{},stationState:()=>({text:"Available"})}, "./StationMap":{}, "./DeviceEditor":{},
      "./operations":{useResource:(_,path)=>path === "/admin/locations" ? locations : {data:[]}},
      "./api":{request:async (...args)=>{ writes.push(args); return place; }},
    });
    const render = () => {
      state.reset();
      const tree = Management({ section:"stations", language:"en", token:"operator", superadmin });
      const point = nodes(tree, n => n.type?.name === "PointEditor")[0];
      return point ? point.type(point.props) : tree;
    };
    const field = (tree,label) => nodes(tree,n=>n.type==="Field" && n.props.label===label)[0].props;
    button(render(),"+ Add").onPress();
    assert.equal(!!button(render(),"Add location"),superadmin);
    if (!superadmin) continue;
    field(render(),"Name").onChangeText("Station draft");
    button(render(),"Add location").onPress();
    const placeForm = () => {
      const place = nodes(render(),n=>n.type?.name==="PlaceEditor")[0];
      return place.type(place.props);
    };
    for (const [label,value] of Object.entries({ Name:"New site", City:"Tirana", Address:"Rruga 1", Latitude:"41.3", Longitude:"19.8" })) field(placeForm(),label).onChangeText(value);
    button(placeForm(),"Create location").onPress();
    for (let i=0;i<5;i++) await Promise.resolve();
    assert.deepEqual(writes,[["/admin/locations","operator","POST",{ name:place.name,city:place.city,address:place.address,latitude:41.3,longitude:19.8,version:0 }]]);
    const tree = render();
    assert.equal(field(tree,"Name").value,"Station draft");
    assert.equal(nodes(tree,n=>n.type==="ChoiceField" && n.props.label==="Location")[0].props.value,place.id);
  }
});

test("device QR export encodes only the public identity and connector, and stale data blocks edits", async () => {
  globalThis.__DEV__ = false;
  const state = hooks(), files = [];
  const resource = { data:{id:"d",identity:"Test_CP",connectors:[1,2],cardIdTag:"private",version:1} };
  const { DeviceEditor } = compile("../../src/DeviceEditor.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native":native, "./ui":ui, "./i18n":i18n,
    "./operations":{useResource:()=>resource}, "./config":{apiBase:()=>"https://example.invalid"},
    "../../shared/charging-qr":compile("../../../shared/charging-qr.ts"),
    "./share-file":{shareFile:async (...args)=>files.push(args)},
  });
  function render() {
    state.reset();
    const tree = DeviceEditor({ station:{id:"one"}, language:"en", token:"token", superadmin:false });
    const editor = nodes(tree,n=>typeof n.type==="function")[0];
    return editor.type(editor.props);
  }
  const tree = render();
  assert.equal(button(tree,"Save assignment"), undefined);
  for (const n of [1,2]) button(tree,"QR · "+n).onPress();
  assert.equal(files[1][0],"greencharge-Test_CP-2.svg");
  assert.match(files[1][1], /<path d="M\d+ \d+h1v1h-1z/);
  assert.doesNotMatch(files[1][1], /private|token/);
  assert.notEqual(files[1][1],files[0][1]);
  resource.error = "offline";
  assert.equal(button(render(),"QR · 2").disabled,true);
  resource.error = undefined;
  for (const superadmin of [false, true]) {
    let opened = false;
    state.reset();
    const shortcut = button(DeviceEditor({ station:{id:"one"}, language:"en", token:"token", superadmin, onOpenLogs:()=>{opened=true;} }),
      "Open OCPP connection logs");
    shortcut?.onPress();
    assert.equal(opened,superadmin);
  }
});

test("diagnostic sharing requires a server-provided diagnostic for an accessible connector", async () => {
  const state = hooks(), files = [];
  const {ChargingDiagnostics} = compile("../../src/ChargingDiagnostics.tsx", {
    react:state.react, "react/jsx-runtime":jsx, "react-native":native, "./ui":ui, "./i18n":i18n,
    "../../shared/charging-test-report":compile("../../../shared/charging-test-report.ts"),
    "./share-file":{shareFile:async (...args)=>files.push(args)},
  });
  const view = {station:{id:"one",code:"CP"},diagnostics:{samples:[],externalSessionId:"123"}};
  const render = values => {state.reset();return ChargingDiagnostics({language:"en",view:{...view,...values}});};
  assert.equal(render({inUse:true}), null);
  assert.equal(render({diagnostics:null}), null);
  button(render(),"OCPP diagnostics").onPress();
  button(render(),"Export report · JSON").onPress();
  assert.equal(JSON.parse(files[0][1]).serverSnapshot.diagnostics.externalSessionId, "123");
  assert.equal(render({inUse:true}), null);
});

test("native operations menu opens station management and preserves role restrictions", () => {
  const state = hooks();
  const { allowedSections, sections } = harness();
  const { OperationsScreen } = compile("../../src/OperationsScreen.tsx", {
    react: state.react, "react/jsx-runtime": jsx,
    "react-native": { ...native, Pressable: "Pressable", StyleSheet: { create: styles => styles } },
    "./operations": { allowedSections, sections },
    "./ui": mockUI({}),
    "./StationsScreen": {}, "./ChargingDiagnostics": {}, "./ChargingProgressCard": {}, "./use-foreground-poll": {},
    "./OperationsReports": { Analytics: "Analytics", Sessions: "Sessions", Logs: "Logs" },
    "./Management": { Management: "Management" }, "./i18n": i18n, "./admin-ui": { BackBar: "BackBar" },
  });
  const render = (role, sessions = false) => {
    state.reset();
    return OperationsScreen({ user: { role, language: "en" }, token: "operator", sessions });
  };
  const admin = render("ADMIN");
  assert.equal(admin.type, "Analytics");
  const shortcuts = nodes(admin.props.manage, node => node.type === "Pressable");
  assert.ok(!shortcuts.some(node => ["Administrators", "Drivers", "Logs"].includes(node.props.accessibilityLabel)));
  shortcuts.find(node => node.props.accessibilityLabel === "Stations and devices").props.onPress();
  const management = render("ADMIN");
  assert.equal(nodes(management, node => node.type === "Management")[0].props.section, "stations");
  nodes(management, node => node.type === "BackBar")[0].props.onBack();
  const superadmin = render("SUPERADMIN");
  assert.ok(nodes(superadmin.props.manage, node => node.props.accessibilityLabel === "Administrators").length > 0);
  assert.equal(render("ADMIN", true).type, "Sessions");
  assert.equal(render("DRIVER"), null);
});
