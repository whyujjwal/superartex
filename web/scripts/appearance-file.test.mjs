import ts from "typescript";

import * as layout from "../src/lib/preferences/layout.ts";
import * as preferenceConfig from "../src/lib/preferences/preferences-config.ts";
import * as theme from "../src/lib/preferences/theme.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const code = ts.transpileModule(
  readFileSync(new URL("../src/lib/preferences/appearance-file.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const imports = {
  "@/lib/fonts/registry": { fontRegistry: { geist: {}, inter: {} } },
  "./layout": layout,
  "./preferences-config": preferenceConfig,
  "./theme": theme,
};
const exports = {};
runInNewContext(code, { exports, require: (name) => imports[name] });
const { parseAppearanceFile, serializeAppearanceChangesFile, serializeAppearanceFile, serializeChangedAppearanceFile } =
  exports;
const { PREFERENCE_DEFAULTS } = preferenceConfig;

const preferences = {
  theme_mode: "system",
  theme_preset: "tangerine",
  font: "inter",
  ui_scale: "extra-large",
  content_layout: "centered",
  navbar_style: "scroll",
  sidebar_variant: "floating",
  sidebar_collapsible: "offcanvas",
  motion: "reduce",
  focus_outline: "strong",
};
const file = { format: "superartex-appearance", version: 3, preferences };

test("appearance settings round-trip with only the supported appearance fields", () => {
  const text = serializeAppearanceFile({ ...preferences, unrelated: "outside the appearance preferences" });
  assert.deepEqual(JSON.parse(text), file);
  assert.deepEqual({ ...parseAppearanceFile(text) }, preferences);
});

test("appearance import rejects incomplete or unrecognized envelopes", () => {
  assert.equal(parseAppearanceFile("not JSON"), null);
  for (const invalid of [
    null,
    [file],
    { ...file, format: "other" },
    { ...file, version: 4 },
    { ...file, version: "3" },
    { ...file, extra: true },
    { ...file, preferences: [] },
    { ...file, preferences: { theme_mode: "dark" } },
    { ...file, preferences: { ...preferences, extra: true } },
  ]) {
    assert.equal(parseAppearanceFile(JSON.stringify(invalid)), null);
  }
});

test("appearance import accepts older files and leaves missing preferences unset", () => {
  const { focus_outline: _focus, ...versionTwoPreferences } = preferences;
  const { motion: _motion, ...versionOnePreferences } = versionTwoPreferences;
  const versionOne = { ...file, version: 1, preferences: versionOnePreferences };
  const versionTwo = { ...file, version: 2, preferences: versionTwoPreferences };
  assert.deepEqual({ ...parseAppearanceFile(JSON.stringify(versionOne)) }, versionOnePreferences);
  assert.deepEqual({ ...parseAppearanceFile(JSON.stringify(versionTwo)) }, versionTwoPreferences);
  assert.equal(parseAppearanceFile(JSON.stringify({ ...versionOne, preferences: versionTwoPreferences })), null);
  assert.equal(parseAppearanceFile(JSON.stringify({ ...versionTwo, preferences })), null);
  assert.equal(parseAppearanceFile(JSON.stringify({ ...file, preferences: versionTwoPreferences })), null);
});

test("appearance import validates every registered preference and rejects a replaced key", () => {
  for (const key of Object.keys(preferences)) {
    const invalid = { ...file, preferences: { ...preferences, [key]: "unrecognized" } };
    assert.equal(parseAppearanceFile(JSON.stringify(invalid)), null, key);
  }
  const { theme_mode: _removed, ...incomplete } = preferences;
  const replaced = { ...file, preferences: { ...incomplete, unrelated: "dark" } };
  assert.equal(parseAppearanceFile(JSON.stringify(replaced)), null);
  assert.equal(parseAppearanceFile(JSON.stringify({ ...file, preferences: { ...preferences, ui_scale: 1 } })), null);
});

test("changed appearance export round-trips only registered non-default preferences", () => {
  const changes = { theme_preset: "tangerine", ui_scale: "compact", content_layout: "narrow", focus_outline: "system" };
  const text = serializeChangedAppearanceFile({
    ...PREFERENCE_DEFAULTS,
    ...changes,
    font: "unregistered",
    unrelated: "outside the appearance preferences",
  });
  assert.deepEqual(JSON.parse(text), { format: "superartex-appearance-changes", version: 1, preferences: changes });
  assert.deepEqual({ ...parseAppearanceFile(text) }, changes);
  assert.equal(serializeChangedAppearanceFile(PREFERENCE_DEFAULTS), null);
  assert.equal(serializeChangedAppearanceFile({ ...PREFERENCE_DEFAULTS, font: "unregistered" }), null);
});

test("selected appearance export preserves explicit defaults in canonical order", () => {
  const settings = { ...preferences, theme_mode: PREFERENCE_DEFAULTS.theme_mode, font: "unregistered" };
  const selected = ["focus_outline", "font", "extra", "theme_mode", "focus_outline"];
  const text = serializeAppearanceChangesFile(settings, selected);
  assert.deepEqual(JSON.parse(text), {
    format: "superartex-appearance-changes",
    version: 1,
    preferences: { theme_mode: "dark", focus_outline: "strong" },
  });
  assert.deepEqual(Object.keys(JSON.parse(text).preferences), ["theme_mode", "focus_outline"]);
  assert.deepEqual({ ...parseAppearanceFile(text) }, { theme_mode: "dark", focus_outline: "strong" });
  assert.equal(serializeAppearanceChangesFile(settings, []), null);
  assert.equal(serializeAppearanceChangesFile({ font: "unregistered" }, ["font", "motion"]), null);
});

test("changed appearance import accepts recognized explicit defaults and rejects malformed partial files", () => {
  const partial = {
    format: "superartex-appearance-changes",
    version: 1,
    preferences: { theme_mode: PREFERENCE_DEFAULTS.theme_mode },
  };
  assert.deepEqual({ ...parseAppearanceFile(JSON.stringify(partial)) }, partial.preferences);
  for (const invalid of [
    { ...partial, version: "1" },
    { ...partial, version: 3 },
    { ...partial, extra: true },
    { ...partial, preferences: null },
    { ...partial, preferences: [] },
    { ...partial, preferences: {} },
    { ...partial, preferences: { theme_mode: "light", unrelated: "compact" } },
    { ...partial, preferences: { theme_mode: "unrecognized" } },
    { ...partial, preferences: { ui_scale: 112.5 } },
    { ...partial, preferences: { focus_outline: null } },
    { ...partial, preferences: { ["__proto__"]: "dark" } },
    { ...partial, preferences: { constructor: "dark" } },
  ]) {
    assert.equal(parseAppearanceFile(JSON.stringify(invalid)), null);
  }
});
