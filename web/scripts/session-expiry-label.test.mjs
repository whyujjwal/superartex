import * as jsxRuntime from "react/jsx-runtime";

import { formatDuration } from "date-fns";
import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

const source = new URL("../src/app/(main)/_components/sidebar/session-expiry-label.tsx", import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const start = 1_800_000_000_000;
const minute = 60_000;

function mount(initialExpiry, copied = true) {
  const exports = {};
  let expiry = initialExpiry;
  let expiryReadBlocked = false;
  let state;
  let started = false;
  let now = start;
  let scheduled;
  let onSessionChange;
  let cleanup;
  const writes = [];
  const feedback = [];
  class HTMLElement {}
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
    "@/components/ui/dropdown-menu": { DropdownMenuItem: "menuitem", DropdownMenuLabel: "div" },
    "@/lib/auth": {
      auth: {
        getSessionExpiry() {
          if (expiryReadBlocked) throw new Error("synthetic session storage read failure");
          return expiry;
        },
        onCrossTabSessionChange(callback) {
          onSessionChange = callback;
          return () => {
            onSessionChange = undefined;
          };
        },
      },
    },
    "@/lib/utils": {
      async copyText(...args) {
        writes.push(args);
        return copied;
      },
    },
    sonner: {
      toast: {
        success: (message) => feedback.push(["success", message]),
        error: (message) => feedback.push(["error", message]),
      },
    },
  };
  runInNewContext(compiled, {
    exports,
    require: (name) => imports[name],
    Date: { now: () => now },
    window,
    document,
    HTMLElement,
  });
  exports.SessionExpiryLabel();
  return {
    render: exports.SessionExpiryLabel,
    writes,
    feedback,
    async activateCopy() {
      const action = exports.SessionExpiryLabel().props.children.find((child) => child.type === "menuitem");
      assert.ok(action, "a known expiry should expose a copy menu item");
      assert.equal(action.props.children, "Copy sign-in expiry (UTC)");
      const trigger = new HTMLElement();
      const event = new Event("menu.itemSelect", { cancelable: true });
      Object.defineProperty(event, "currentTarget", { value: trigger });
      action.props.onSelect(event);
      assert.equal(event.defaultPrevented, true);
      await setImmediate();
      return trigger;
    },
    refreshAt: () => scheduled?.at,
    advance(milliseconds) {
      now += milliseconds;
      if (!scheduled || scheduled.at > now) return;
      const { callback } = scheduled;
      scheduled = undefined;
      callback();
    },
    replace(expiryDate, notify = true) {
      expiry = expiryDate;
      if (notify) onSessionChange?.();
    },
    blockExpiryRead() {
      expiryReadBlocked = true;
    },
    visibility(value) {
      document.visibilityState = value;
      document.dispatchEvent(new Event("visibilitychange"));
    },
    unmount: () => cleanup?.(),
  };
}

function readLabel(view) {
  const label = view.type === jsxRuntime.Fragment ? view.props.children[0] : view;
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
  assert.equal(label.refreshAt(), start + 30_001);
  label.advance(30_001);
  assert.equal(readLabel(label.render()).remaining, "4 minutes left");
  label.advance(3 * minute + 15_000);
  assert.equal(readLabel(label.render()).remaining, "1 minute left");
  assert.equal(label.refreshAt(), expiry.getTime() - minute);
  label.advance(14_999);
  assert.equal(readLabel(label.render()).remaining, "60 seconds left");
  assert.equal(label.refreshAt(), expiry.getTime() - 59_000);

  label.advance(59_500);
  assert.equal(readLabel(label.render()).remaining, "1 second left");
  assert.equal(label.refreshAt(), expiry.getTime());
  label.advance(500);
  assert.deepEqual(readLabel(label.render()), { exact: expiry.toISOString(), remaining: "Expired" });
  assert.equal(label.refreshAt(), undefined);
});

test("the menu rounds up partial seconds and schedules from the actual clock after a late tick", () => {
  const expiry = new Date(start + 10_250);
  const label = mount(expiry);
  assert.equal(readLabel(label.render()).remaining, "11 seconds left");
  assert.equal(label.refreshAt(), start + 250);
  label.advance(4_500);
  assert.equal(readLabel(label.render()).remaining, "6 seconds left");
  assert.equal(label.refreshAt(), start + 5_250);
});

test("long sessions keep the days and hours display current with at least one check per minute", () => {
  const expiry = new Date(start + (25 * 60 + 15) * minute);
  const label = mount(expiry);
  assert.equal(readLabel(label.render()).remaining, "1 day 1 hour left");
  assert.equal(label.refreshAt(), start + minute);
  label.advance(15 * minute);
  assert.equal(label.refreshAt(), start + 15 * minute + 30_001);
  label.advance(30_001);
  assert.equal(readLabel(label.render()).remaining, "1 day left");
});

test("expiry copy uses the displayed UTC value and preserves the selected menu item", async () => {
  const expiry = new Date(start + 5 * minute);
  const label = mount(expiry);
  assert.deepEqual(label.writes, []);
  const firstTrigger = await label.activateCopy();
  assert.deepEqual(label.writes, [[readLabel(label.render()).exact, firstTrigger]]);
  assert.deepEqual(label.feedback, [["success", "Sign-in expiry copied."]]);

  label.replace(new Date(start + 7 * minute));
  const replacementTrigger = await label.activateCopy();
  assert.deepEqual(label.writes[1], [readLabel(label.render()).exact, replacementTrigger]);
  assert.notEqual(label.writes[0][0], label.writes[1][0]);
});

test("failed expiry copy reports feedback without the timestamp", async () => {
  const label = mount(new Date(start + 5 * minute), false);
  await label.activateCopy();
  assert.deepEqual(label.feedback, [["error", "Could not copy sign-in expiry."]]);
});

test("expiry copy waits for a queued session replacement to update the displayed value", async () => {
  const first = new Date(start + 5 * minute);
  const replacement = new Date(start + 7 * minute);
  const label = mount(first);
  const refreshAt = label.refreshAt();

  label.replace(replacement, false);
  await label.activateCopy();
  assert.equal(readLabel(label.render()).exact, first.toISOString());
  assert.equal(label.refreshAt(), refreshAt);
  assert.deepEqual(label.writes, []);
  assert.deepEqual(label.feedback, [["error", "Could not copy sign-in expiry."]]);

  label.replace(replacement);
  const trigger = await label.activateCopy();
  assert.deepEqual(label.writes, [[replacement.toISOString(), trigger]]);
});

test("expiry copy leaves the clipboard alone if the session cannot be read", async () => {
  for (const unreadable of [false, true]) {
    const label = mount(new Date(start + 5 * minute));
    if (unreadable) label.blockExpiryRead();
    else label.replace(null, false);

    await label.activateCopy();
    assert.deepEqual(label.writes, []);
    assert.deepEqual(label.feedback, [["error", "Could not copy sign-in expiry."]]);
  }
});

test("missing expiry, session replacement, hidden tabs, and menu cleanup leave no stale timer", () => {
  const label = mount(null);
  assert.equal(label.render(), null);
  assert.equal(label.refreshAt(), undefined);

  const first = new Date(start + 5 * minute);
  label.replace(first);
  assert.equal(readLabel(label.render()).exact, first.toISOString());
  label.advance(4 * minute);
  assert.equal(label.refreshAt(), first.getTime() - 59_000);
  label.visibility("hidden");
  assert.equal(label.refreshAt(), undefined);
  label.advance(minute);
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
