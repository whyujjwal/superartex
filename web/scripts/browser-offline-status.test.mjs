import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("the offline status follows browser events and stops listening on unmount", () => {
  const source = new URL("../src/components/browser-offline-status.tsx", import.meta.url);
  const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  let offline;
  let effect;
  const navigator = { onLine: false };
  const window = new EventTarget();
  const exports = {};
  const imports = {
    react: {
      useEffect(callback) {
        effect = callback;
      },
      useState(initial) {
        offline ??= initial;
        return [
          offline,
          (next) => {
            offline = next;
          },
        ];
      },
    },
    "react/jsx-runtime": jsxRuntime,
  };
  runInNewContext(compiled, { exports, require: (name) => imports[name], navigator, window });

  const message = jsxRuntime.jsx("p", { children: "Synthetic offline notice" });
  const renderStatus = () => exports.BrowserOfflineStatus({ children: message }).props;
  assert.equal(renderStatus().role, "status");
  assert.equal(renderStatus().children, false);
  const cleanup = effect();
  assert.equal(renderStatus().children, message);

  navigator.onLine = true;
  window.dispatchEvent(new Event("online"));
  assert.equal(renderStatus().children, false);

  navigator.onLine = false;
  window.dispatchEvent(new Event("offline"));
  assert.equal(renderStatus().children, message);

  navigator.onLine = true;
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(renderStatus().children, false);

  cleanup();
  navigator.onLine = false;
  for (const event of ["online", "offline", "pageshow"]) {
    window.dispatchEvent(new Event(event));
    assert.equal(renderStatus().children, false);
  }
});
