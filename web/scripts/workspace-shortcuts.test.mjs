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
const workspaceKey = "superartex-workspace-shortcuts";
const singleKey = "superartex-single-key-shortcuts";

function mountPreferences(storage) {
  const cleanups = [];
  const document = { documentElement: { getAttribute: () => null, classList: { contains: () => false } } };
  let accessBlocked = false;
  let readsBlocked = false;
  const storageArea = {
    getItem(key) {
      if (readsBlocked) throw new Error("synthetic storage read failure");
      return storage.get(key) ?? null;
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
    blockStorage({ access = false, reads = false } = {}) {
      accessBlocked = access;
      readsBlocked = reads;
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
