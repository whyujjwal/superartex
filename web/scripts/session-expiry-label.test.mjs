import * as jsxRuntime from "react/jsx-runtime";

import { formatDuration } from "date-fns";
import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = new URL("../src/app/(main)/_components/sidebar/session-expiry-label.tsx", import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const start = 1_800_000_000_000;
const minute = 60_000;

function mount(initialExpiry) {
  const exports = {};
  let expiry = initialExpiry;
  let state;
  let started = false;
  let now = start;
  let scheduled;
  let onSessionChange;
  let cleanup;
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const window = {
    setTimeout(callback, delay) {
      scheduled = { callback, at: now + delay };
      return scheduled;
    },
    clearTimeout(timer) {
      if (scheduled === timer) scheduled = undefined;
    },
  };
  const imports = {
    "date-fns": { formatDuration },
    react: {
      useState(initial) {
        if (state === undefined) state = initial;
        return [state, (value) => (state = value)];
      },
      useEffect(effect) {
        if (started) return;
        started = true;
        cleanup = effect();
      },
    },
    "react/jsx-runtime": jsxRuntime,
    "@/components/ui/dropdown-menu": { DropdownMenuLabel: "div" },
    "@/lib/auth": {
      auth: {
        getSessionExpiry: () => expiry,
        onCrossTabSessionChange(callback) {
          onSessionChange = callback;
          return () => {
            onSessionChange = undefined;
          };
        },
      },
    },
  };
  runInNewContext(compiled, { exports, require: (name) => imports[name], Date: { now: () => now }, window, document });
  exports.SessionExpiryLabel();
  return {
    render: exports.SessionExpiryLabel,
    refreshAt: () => scheduled?.at,
    advance(milliseconds) {
      now += milliseconds;
      if (!scheduled || scheduled.at > now) return;
      const { callback } = scheduled;
      scheduled = undefined;
      callback();
    },
    replace(expiryDate) {
      expiry = expiryDate;
      onSessionChange?.();
    },
    visibility(value) {
      document.visibilityState = value;
      document.dispatchEvent(new Event("visibilitychange"));
    },
    unmount: () => cleanup?.(),
  };
}

function readLabel(label) {
  const [heading, time, remaining] = label.props.children;
  assert.equal(heading.props.children, "Sign-in expiry");
  assert.equal(time.type, "time");
  assert.ok(remaining, "the account menu should show the remaining time");
  assert.equal(remaining.props["aria-live"], undefined);
  return { exact: time.props.dateTime, remaining: remaining.props.children };
}

test("the account menu shows time remaining alongside the exact session expiry", () => {
  const expiry = new Date(start + 5 * minute);
  const label = mount(expiry);
  assert.deepEqual(readLabel(label.render()), { exact: expiry.toISOString(), remaining: "5 minutes left" });
  assert.equal(label.refreshAt(), start + minute);
  label.advance(minute);
  assert.equal(readLabel(label.render()).remaining, "4 minutes left");
  label.advance(3 * minute + 45_000);
  assert.equal(readLabel(label.render()).remaining, "Less than a minute left");
  assert.equal(label.refreshAt(), expiry.getTime());
  label.advance(15_000);
  assert.deepEqual(readLabel(label.render()), { exact: expiry.toISOString(), remaining: "Expired" });
  assert.equal(label.refreshAt(), undefined);
});

test("missing expiry, session replacement, hidden tabs, and menu cleanup leave no stale timer", () => {
  const label = mount(null);
  assert.equal(label.render(), null);
  assert.equal(label.refreshAt(), undefined);

  const first = new Date(start + 5 * minute);
  label.replace(first);
  assert.equal(readLabel(label.render()).exact, first.toISOString());
  label.visibility("hidden");
  assert.equal(label.refreshAt(), undefined);
  label.advance(5 * minute);
  label.visibility("visible");
  assert.equal(readLabel(label.render()).remaining, "Expired");

  const replacement = new Date(start + 7 * minute);
  label.replace(replacement);
  assert.equal(readLabel(label.render()).remaining, "2 minutes left");
  label.replace(null);
  assert.equal(label.render(), null);
  assert.equal(label.refreshAt(), undefined);

  label.replace(replacement);
  assert.ok(label.refreshAt());
  label.unmount();
  label.visibility("visible");
  label.replace(first);
  assert.equal(label.refreshAt(), undefined);
});
