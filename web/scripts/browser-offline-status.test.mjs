import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = new URL("../src/components/browser-offline-status.tsx", import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText;
const offlineNotice = jsxRuntime.jsx("p", { children: "Synthetic offline notice" });
const recoveryNotice = jsxRuntime.jsx("p", { children: "Synthetic recovery notice" });

function mount({ online = true, recovery } = {}) {
  let state;
  let effect;
  let nextTimer = 0;
  let time = 0;
  const navigator = { onLine: online };
  const timers = new Map();
  const window = Object.assign(new EventTarget(), {
    setTimeout(callback, delay) {
      const id = ++nextTimer;
      timers.set(id, { callback, due: time + delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  const exports = {};
  const imports = {
    react: {
      useEffect(callback) {
        effect = callback;
      },
      useState(initial) {
        if (state === undefined) state = initial;
        return [
          state,
          (next) => {
            state = next;
          },
        ];
      },
    },
    "react/jsx-runtime": jsxRuntime,
  };
  runInNewContext(compiled, { exports, require: (name) => imports[name], navigator, window });
  const renderStatus = () => exports.BrowserOfflineStatus({ children: offlineNotice, recovery }).props;
  const initial = renderStatus();
  const unmount = effect();
  return {
    initial,
    notice: () => renderStatus().children || null,
    timers,
    event(type, nextOnline) {
      navigator.onLine = nextOnline;
      window.dispatchEvent(new Event(type));
    },
    advance(duration) {
      time += duration;
      for (const [id, { callback, due }] of timers) {
        if (due > time) continue;
        timers.delete(id);
        callback();
      }
    },
    unmount,
  };
}

test("the offline status follows browser events and stops listening on unmount", () => {
  const fixture = mount({ online: false });
  assert.equal(fixture.initial.role, "status");
  assert.equal(Boolean(fixture.initial.children), false);
  assert.equal(fixture.notice(), offlineNotice);

  fixture.event("online", true);
  assert.equal(fixture.notice(), null);
  assert.equal(fixture.timers.size, 0);

  fixture.event("offline", false);
  assert.equal(fixture.notice(), offlineNotice);
  fixture.event("pageshow", true);
  assert.equal(fixture.notice(), null);

  fixture.unmount();
  for (const event of ["online", "offline", "pageshow"]) {
    fixture.event(event, false);
    assert.equal(fixture.notice(), null);
  }
});

test("recovery is quiet until offline and clears five seconds after going online", () => {
  const fixture = mount({ recovery: recoveryNotice });
  assert.equal(fixture.notice(), null);
  fixture.event("online", true);
  assert.equal(fixture.notice(), null);
  assert.equal(fixture.timers.size, 0);

  fixture.event("offline", false);
  assert.equal(fixture.notice(), offlineNotice);
  fixture.event("online", true);
  assert.equal(fixture.notice(), recoveryNotice);
  fixture.advance(4_999);
  fixture.event("pageshow", true);
  assert.equal(fixture.notice(), recoveryNotice);
  fixture.advance(1);
  assert.equal(fixture.notice(), null);
});

test("going offline again replaces recovery and unmount cancels its timer", () => {
  const fixture = mount({ online: false, recovery: recoveryNotice });
  fixture.event("pageshow", true);
  assert.equal(fixture.notice(), recoveryNotice);
  fixture.advance(4_000);
  fixture.event("offline", false);
  assert.equal(fixture.notice(), offlineNotice);
  assert.equal(fixture.timers.size, 0);

  fixture.event("online", true);
  fixture.advance(1_000);
  assert.equal(fixture.notice(), recoveryNotice);
  assert.equal(fixture.timers.size, 1);
  fixture.unmount();
  assert.equal(fixture.timers.size, 0);
});
