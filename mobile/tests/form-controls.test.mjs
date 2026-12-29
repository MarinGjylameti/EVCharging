import assert from "node:assert/strict";
import test from "node:test";
import { compile, hooks, jsx, nodes } from "./helpers/compile.mjs";

function controls(platform) {
  const state = hooks(), listeners = new Map();
  const render = fn => { state.reset(); return fn(); };
  let context;
  const { Screen, Field } = compile("../../src/ui.tsx", {
    react:{ ...state.react, createContext:()=>({Provider:"Form"}), useContext:()=>context, useEffect:fn=>fn() },
    "react/jsx-runtime":jsx, "react-native-safe-area-context":{},
    "react-native":{
      ScrollView:"ScrollView", View:"View", Pressable:"Pressable", TextInput:"Input",
      StyleSheet:{create:x=>x}, Platform:{ OS:platform },
      Keyboard:{ isVisible:()=>false, metrics:()=>({screenY:420}), addListener:(event,fn)=>{listeners.set(event,fn); return {remove(){}};} },
    },
    "./theme":{ useTheme:()=>({scheme:"light",colors:{}}), themedStyles:create=>({light:create({})}) },
    "./i18n":{}, "./icons":{ Icon:"Icon" },
  });
  return { listeners, focus:input=>context.focus(input), screen(language, sheet) {
    const tree = render(()=>Screen({language,sheet}));
    context = tree.props.value;
    return tree.props.children.props;
  }, input(form) {
    context = form;
    const tree = render(()=>Field({label:"Test",secureTextEntry:true,value:"sample",autoComplete:"current-password"}));
    return { input:nodes(tree,n=>n.type==="Input")[0].props, eye:nodes(tree,n=>n.type==="Pressable")[0].props };
  }};
}
test("password visibility is independent, localized and resets on blur without changing value or autofill", () => {
  const form = { language:"sq", focus(){} };
  const a = controls("ios"), b = controls("ios");
  const {eye,input} = a.input(form);
  assert.equal(input.secureTextEntry,true);
  assert.equal(eye.accessibilityLabel,"Shfaq fjalëkalimin");
  eye.onPress();
  const visible = a.input(form);
  assert.equal(visible.input.secureTextEntry,false);
  assert.equal(visible.eye.accessibilityLabel,"Fshih fjalëkalimin");
  assert.equal(visible.input.value,input.value);
  assert.equal(visible.input.autoComplete,"current-password");
  assert.equal(b.input(form).input.secureTextEntry,true);
  visible.input.onBlur({});
  assert.equal(a.input(form).input.secureTextEntry,true);
});

for (const platform of ["android","ios"]) test(platform+" reveals focused fields in screens and sheets using the visible viewport", t => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = fn=>fn();
  t.after(()=>{ if (original) globalThis.requestAnimationFrame = original; else delete globalThis.requestAnimationFrame; });
  for (const sheet of [true,false]) {
    const screen = controls(platform), offsets = [];
    const scroll = screen.screen("en",sheet);
    assert.equal(scroll.automaticallyAdjustKeyboardInsets,platform==="ios");
    scroll.ref({measureInWindow:fn=>fn(0,50,320,platform==="ios"?600:340),scrollTo:({y})=>offsets.push(y)});
    // Focus via the context that Screen gives its child fields.
    screen.focus({measureInWindow:fn=>fn(12,470,292,48)});
    screen.listeners.get("keyboardDidShow")();
    assert.deepEqual(offsets,[platform==="ios"?114:144]);
    screen.focus(null);
    screen.listeners.get("keyboardDidChangeFrame")();
    assert.equal(offsets.length,1);
  }
});
