import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";
import { createStore } from "zustand/vanilla";

import * as layout from "../src/lib/preferences/layout.ts";
import * as config from "../src/lib/preferences/preferences-config.ts";
import * as theme from "../src/lib/preferences/theme.ts";
import * as shortcuts from "../src/lib/workspace-shortcuts.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const storeCode = compile("../src/stores/preferences/preferences-store.ts");
const providerCode = compile("../src/stores/preferences/preferences-provider.tsx");
const dialogCode = compile("../src/app/(main)/_components/sidebar/keyboard-shortcuts-dialog.tsx");
const storageCode = compile("../src/lib/local-storage.client.ts");
const workspaceKey = "superartex-workspace-shortcuts";
const singleKey = "superartex-single-key-shortcuts";

function mountPreferences(storage) {
  const cleanups = [];
  const document = { documentElement: { getAttribute: () => null, classList: { contains: () => false } } };
  let accessBlocked = false;
  let readsBlocked = false;
  let writesBlocked = false;
  const storageArea = {
    getItem(key) {
      if (readsBlocked) throw new Error("synthetic storage read failure");
      return storage.get(key) ?? null;
    },
    setItem(key, value) {
      if (writesBlocked) throw new Error("synthetic storage write failure");
      storage.set(key, value);
    },
  };
  const window = new EventTarget();
  Object.defineProperty(window, "localStorage", {
    get() {
      if (accessBlocked) throw new Error("synthetic storage access failure");
      return storageArea;
    },
  });
  const providerExports = {};
  const storeExports = {};
  const imports = {
    react: {
      createContext: () => ({ Provider: "div" }),
      useState: (initialize) => [initialize()],
      useRef: (initial) => ({ current: initial }),
      useEffect: (effect) => cleanups.push(effect()),
    },
    "react/jsx-runtime": jsxRuntime,
    "zustand/vanilla": { createStore },
    "@/lib/fonts/registry": { fontRegistry: {} },
    "@/lib/preferences/layout": layout,
    "@/lib/preferences/preferences-config": config,
    "@/lib/preferences/theme": theme,
    "@/lib/preferences/theme-utils": { applyThemeMode: () => "light", subscribeToSystemTheme: () => undefined },
    "@/lib/workspace-shortcuts": shortcuts,
    "./preferences-store": storeExports,
  };
  const require = (name) => imports[name];
  runInNewContext(storeCode, { exports: storeExports, require });
  runInNewContext(providerCode, { exports: providerExports, require, document, window });
  const { value: store } = providerExports.PreferencesStoreProvider({}).props;
  return {
    flags() {
      const { workspaceShortcutsEnabled, singleKeyShortcutsEnabled } = store.getState();
      return [workspaceShortcutsEnabled, singleKeyShortcutsEnabled];
    },
    emitStorage(key, area = storageArea) {
      window.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea: area }));
    },
    showPage(persisted) {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
    },
    blockStorage({ access = false, reads = false, writes = false } = {}) {
      accessBlocked = access;
      readsBlocked = reads;
      writesBlocked = writes;
    },
    subscribe(listener) {
      return store.subscribe(listener);
    },
    renderDialog({ filter = "", platform = "all", showReportFind = false } = {}) {
      const dialogExports = {};
      const storageExports = {};
      runInNewContext(storageCode, { exports: storageExports, window, process: { env: { NODE_ENV: "production" } } });
      const stateDefaults = new Map([
        ["", filter],
        ["all", platform],
      ]);
      const react = {
        useCallback: (callback) => callback,
        useEffect: () => undefined,
        useId: () => "switch-id",
        useRef: () => ({}),
        useState: (initial) => [stateDefaults.get(initial) ?? initial, () => undefined],
      };
      const dialogImports = {
        ...imports,
        react,
        "lucide-react": { Keyboard: "svg" },
        "@/components/ui/button": { Button: "button" },
        "@/components/ui/dialog": {
          Dialog: "div",
          DialogContent: "div",
          DialogDescription: "p",
          DialogHeader: "header",
          DialogTitle: "h2",
          DialogTrigger: "div",
        },
        "@/components/ui/input": { Input: "input" },
        "@/components/ui/kbd": { Kbd: "kbd" },
        "@/components/ui/label": { Label: "label" },
        "@/components/ui/native-select": { NativeSelect: "select", NativeSelectOption: "option" },
        "@/components/ui/switch": { Switch: "button" },
        "@/lib/local-storage.client": storageExports,
        "@/stores/preferences/preferences-provider": { usePreferencesStore: (selector) => selector(store.getState()) },
      };
      runInNewContext(dialogCode, { exports: dialogExports, require: (name) => dialogImports[name] });
      return dialogExports.KeyboardShortcutsDialog({ showReportFind });
    },
    optOut() {
      const preferences = store.getState();
      preferences.setWorkspaceShortcutsEnabled(false);
      preferences.setSingleKeyShortcutsEnabled(false);
    },
    unmount() {
      for (const cleanup of cleanups) cleanup();
    },
  };
}

test("single-key shortcuts are stored separately and synchronize across tabs and restored pages", () => {
  const storage = new Map([[singleKey, "off"]]);
  const preferences = mountPreferences(storage);
  assert.deepEqual(preferences.flags(), [true, false]);

  storage.set(workspaceKey, "off");
  preferences.emitStorage(workspaceKey);
  assert.deepEqual(preferences.flags(), [false, false]);

  storage.set(singleKey, "on");
  preferences.emitStorage("unrelated-preference");
  assert.deepEqual(preferences.flags(), [false, false]);
  preferences.emitStorage(singleKey, null);
  assert.deepEqual(preferences.flags(), [false, false]);
  preferences.emitStorage(singleKey, new Map());
  assert.deepEqual(preferences.flags(), [false, false]);
  preferences.emitStorage(singleKey);
  assert.deepEqual(preferences.flags(), [false, true]);

  storage.clear();
  preferences.emitStorage(null);
  assert.deepEqual(preferences.flags(), [true, true]);

  storage.set(singleKey, "off");
  preferences.showPage(false);
  assert.deepEqual(preferences.flags(), [true, true]);
  preferences.showPage(true);
  assert.deepEqual(preferences.flags(), [true, false]);

  preferences.unmount();
  storage.clear();
  preferences.emitStorage(null);
  preferences.showPage(true);
  assert.deepEqual(preferences.flags(), [true, false]);
});

function findElement(element, matches) {
  if (matches(element)) return element;
  const children = element?.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    if (!child || typeof child !== "object") continue;
    const match = findElement(child, matches);
    if (match) return match;
  }
}

function findButton(element, label) {
  return findElement(element, (node) => node.type === "button" && node.props.children === label);
}

test("one reset enables both shortcut settings, updates other tabs, and leaves a focusable action at defaults", (t) => {
  const storage = new Map([
    [workspaceKey, "off"],
    [singleKey, "off"],
  ]);
  const preferences = mountPreferences(storage);
  const otherTab = mountPreferences(storage);
  t.after(() => preferences.unmount());
  t.after(() => otherTab.unmount());
  const updates = [];
  t.after(
    preferences.subscribe((state) => {
      updates.push([state.workspaceShortcutsEnabled, state.singleKeyShortcutsEnabled]);
    }),
  );
  const resetButton = () => findButton(preferences.renderDialog(), "Restore shortcut defaults");
  assert.equal(resetButton()?.props["aria-disabled"], false);
  resetButton().props.onClick();
  assert.deepEqual(updates, [[true, true]]);
  assert.equal(storage.get(workspaceKey), "on");
  assert.equal(storage.get(singleKey), "on");

  otherTab.emitStorage(singleKey);
  assert.deepEqual(otherTab.flags(), [true, true]);
  assert.equal(resetButton()?.props["aria-disabled"], true);
  assert.equal(resetButton()?.props.disabled, undefined);
  assert.equal(resetButton()?.props.tabIndex, undefined);
  resetButton().props.onClick();
  assert.deepEqual(updates, [[true, true]], "the unavailable action must do nothing");
});

test("shortcut reset still updates the current tab when persistence fails", (t) => {
  const storage = new Map([
    [workspaceKey, "off"],
    [singleKey, "off"],
  ]);
  const preferences = mountPreferences(storage);
  t.after(() => preferences.unmount());
  preferences.blockStorage({ writes: true });
  findButton(preferences.renderDialog(), "Restore shortcut defaults").props.onClick();
  assert.deepEqual(preferences.flags(), [true, true]);
  assert.equal(storage.get(workspaceKey), "off");
  assert.equal(storage.get(singleKey), "off");
});

test("the shortcut reference handles Find chords only when its filter is present", (t) => {
  const preferences = mountPreferences(new Map([[singleKey, "off"]]));
  t.after(() => preferences.unmount());
  const reference = preferences.renderDialog();
  const input = findElement(reference, (element) => element.type === "input" && element.props.type === "search");
  const target = {};
  const calls = [];
  const dialogKeydown = (view) => findElement(view, (element) => element.props?.onKeyDown).props.onKeyDown;
  const press = (options = {}, view = reference) => {
    dialogKeydown(view)({
      key: "f",
      ctrlKey: true,
      metaKey: false,
      nativeEvent: {},
      currentTarget: { contains: (node) => node === target },
      target,
      preventDefault: () => calls.push("prevent"),
      ...options,
    });
  };

  assert.equal(input.props["aria-keyshortcuts"], "Control+F Meta+F");
  input.props.ref.current = { focus: () => calls.push("focus"), select: () => calls.push("select") };
  press();
  press({ key: "F", ctrlKey: false, metaKey: true });
  assert.deepEqual(calls.splice(0), ["prevent", "focus", "select", "prevent", "focus", "select"]);
  press({ repeat: true });
  assert.deepEqual(calls.splice(0), ["prevent"]);

  for (const options of [
    { ctrlKey: false },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { key: "g" },
    { target: {} },
    { defaultPrevented: true },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    press(options);
  }
  preferences.optOut();
  press({}, preferences.renderDialog());
  assert.deepEqual(calls, []);
});

test("the reference lists disabled single-key shortcuts separately from available search results", (t) => {
  const preferences = mountPreferences(new Map([[singleKey, "off"]]));
  t.after(() => preferences.unmount());
  const disabledKeys = (view) => {
    const section = findElement(view, (element) => element.type === "details");
    if (!section) return [];
    const list = findElement(section, (element) => element.type === "ul");
    return Array.from(list.props.children, ({ props }) => props.children[1].props.children);
  };

  assert.deepEqual(disabledKeys(preferences.renderDialog()), ["?"]);
  const filtered = preferences.renderDialog({ filter: "report", showReportFind: true });
  assert.deepEqual(disabledKeys(filtered), ["?", "/", "[", "]"]);
  const displayed = findElement(filtered, (element) => element.type === "dl");
  assert.deepEqual(
    Array.from(displayed.props.children, ({ props }) => props.children[0].props.children),
    ["Hide report preview"],
  );

  preferences.optOut();
  assert.deepEqual(disabledKeys(preferences.renderDialog({ showReportFind: true })), []);
});

test("the shortcut reference can match an action and a full key chord on the same row", (t) => {
  const preferences = mountPreferences(new Map());
  t.after(() => preferences.unmount());
  const matches = (filter, platform = "all") => {
    const view = preferences.renderDialog({ filter, platform, showReportFind: true });
    return Array.from(
      findElement(view, (element) => element.type === "dl").props.children,
      ({ props }) => props.children[0].props.children,
    );
  };

  assert.deepEqual(matches("toggle sidebar"), ["Toggle sidebar"]);
  assert.deepEqual(matches("Ctrl B"), ["Toggle sidebar"]);
  assert.deepEqual(matches("sidebar Ctrl + B"), ["Toggle sidebar"]);
  assert.deepEqual(matches("Ctrl B toggle sidebar", "pc"), ["Toggle sidebar"]);
  assert.deepEqual(matches("⌘J search", "macos"), ["Search pages"]);
  assert.deepEqual(matches("report Esc"), ["Hide report preview"]);
  assert.deepEqual(matches("opt + return current match", "macos"), ["Read current match"]);
  assert.deepEqual(matches("opt + return current match"), ["Read current match"]);
  assert.deepEqual(matches("current match alt + return"), ["Read current match"]);
  assert.deepEqual(matches("opt + return current match", "pc"), []);
  assert.deepEqual(matches("question mark"), ["Open keyboard shortcuts"]);
  assert.deepEqual(matches("report forward slash"), ["Find in report"]);
  assert.deepEqual(matches("left square bracket report"), ["Previous report section"]);
  assert.deepEqual(matches("report close bracket"), ["Next report section"]);
  assert.deepEqual(matches("square bracket"), ["Previous report section", "Next report section"]);
  assert.deepEqual(matches("Ctrl D sidebar"), []);
  assert.deepEqual(matches("sidebar Cmd + J"), []);
  assert.deepEqual(matches("sidebar Ctrl + B", "macos"), []);
  assert.deepEqual(matches("report Return"), []);
});

test("shortcut sync preserves an in-memory opt-out when browser storage cannot be read", () => {
  const storage = new Map();
  const preferences = mountPreferences(storage);
  assert.deepEqual(preferences.flags(), [true, true]);
  preferences.optOut();

  preferences.blockStorage({ reads: true });
  preferences.showPage(true);
  assert.deepEqual(preferences.flags(), [false, false]);
  preferences.emitStorage(null);
  assert.deepEqual(preferences.flags(), [false, false]);

  preferences.blockStorage({ access: true });
  preferences.emitStorage(singleKey);
  preferences.showPage(true);
  assert.deepEqual(preferences.flags(), [false, false]);

  preferences.blockStorage();
  preferences.showPage(true);
  assert.deepEqual(preferences.flags(), [true, true]);
  preferences.unmount();
});
