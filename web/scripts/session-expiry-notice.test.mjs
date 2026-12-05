import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const noticeSource = new URL("../src/app/(main)/_components/session-expiry-notice.tsx", import.meta.url);
const compiled = ts.transpileModule(readFileSync(noticeSource, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const now = 1_800_000_000_000;
const minute = 60_000;

function mount({ expiry, hidden = false, start = true }) {
  let currentTime = now;
  let current = expiry == null ? null : "synthetic-original";
  let nextId = 0;
  let change;
  let cleanup;
  const timers = new Map();
  const notices = [];
  const dismissals = [];
  const document = Object.assign(new EventTarget(), { visibilityState: hidden ? "hidden" : "visible" });
  const window = Object.assign(new EventTarget(), {
    clearTimeout: (id) => timers.delete(id),
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, at: currentTime + delay });
      return id;
    },
  });
  const imports = {
    react: {
      useEffect(effect) {
        cleanup = effect();
      },
    },
    "@/lib/auth": {
      auth: {
        getToken: () => current,
        getSessionExpiry: () => (expiry == null ? null : new Date(expiry)),
        onCrossTabSessionChange(callback) {
          change = callback;
          return () => {
            change = undefined;
          };
        },
      },
    },
    sonner: {
      toast: {
        warning(message, options) {
          const existing = notices.find((notice) => notice.id === options.id);
          if (existing) {
            existing.options = { ...existing.options, ...options };
            return existing.id;
          }
          const id = notices.length + 1;
          notices.push({ id, message, options });
          return id;
        },
        dismiss(id) {
          dismissals.push(id);
        },
      },
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => imports[name],
    Date: { now: () => currentTime },
    window,
    document,
  });
  assert.equal(exports.SessionExpiryNotice(), null);
  const fixture = {
    notices,
    dismissals,
    timers,
    clickSnooze(index = notices.length - 1) {
      const event = new Event("click", { cancelable: true });
      notices[index].options.action.onClick(event);
      return event;
    },
    closeWarning(index = notices.length - 1) {
      const { id, options } = notices[index];
      options.onDismiss?.({ id });
    },
    unmount: () => cleanup(),
    remount: () => exports.SessionExpiryNotice(),
    restore: () => window.dispatchEvent(new Event("pageshow")),
    visibility(hidden) {
      document.visibilityState = hidden ? "hidden" : "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    },
    advance(to) {
      currentTime = to;
      const pending = [...timers].filter(([, timer]) => timer.at <= to);
      for (const [id, { callback }] of pending) if (timers.delete(id)) callback();
    },
    replace(nextToken, nextExpiry) {
      current = nextToken;
      expiry = nextExpiry;
      change?.();
    },
  };
  if (start) fixture.advance(now);
  return fixture;
}

test("warns once at five minutes and removes the warning when the session expires", () => {
  const fixture = mount({ expiry: now + 8 * minute });
  fixture.advance(now + 3 * minute - 1);
  assert.equal(fixture.notices.length, 0);
  fixture.advance(now + 3 * minute);
  assert.equal(fixture.notices.length, 1);
  assert.match(fixture.notices[0].message, /sign-in.*expire/i);
  assert.equal(fixture.notices[0].options.closeButton, true);
  fixture.restore();
  fixture.visibility(true);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 1);
  fixture.advance(now + 8 * minute);
  assert.deepEqual(fixture.dismissals, [1]);
  assert.equal(fixture.timers.size, 0);
});

test("warns when the tab returns during the warning window, but omits expired and invalid sessions", () => {
  const fixture = mount({ expiry: now + 4 * minute, hidden: true });
  assert.equal(fixture.notices.length, 0);
  assert.equal(fixture.timers.size, 0);
  fixture.advance(now + minute);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 1);
  const expired = mount({ expiry: now + minute, hidden: true });
  expired.advance(now + minute);
  expired.visibility(false);
  assert.equal(expired.notices.length, 0);
  const invalid = mount({ expiry: null });
  assert.equal(invalid.notices.length, 0);
  assert.equal(invalid.timers.size, 0);
});

test("replacement clears a stale warning and a different equally timed session can warn", () => {
  const fixture = mount({ expiry: now + minute });
  assert.equal(fixture.notices.length, 1);
  fixture.replace("synthetic-replacement", now + minute);
  assert.equal(fixture.notices.length, 2);
  assert.deepEqual(fixture.dismissals, [1]);
  fixture.replace(null, null);
  assert.deepEqual(fixture.dismissals, [1, 2]);
  assert.equal(fixture.timers.size, 0);
});

test("unmount dismisses the warning and removes all scheduled work and subscriptions", () => {
  const fixture = mount({ expiry: now + 2 * minute });
  fixture.unmount();
  assert.deepEqual(fixture.dismissals, [1]);
  assert.equal(fixture.timers.size, 0);
  fixture.replace("synthetic-next", now + 4 * minute);
  fixture.restore();
  fixture.visibility(true);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 1);
});

test("effect replay publishes just one warning on mount", () => {
  const fixture = mount({ expiry: now + 4 * minute, start: false });
  fixture.unmount();
  fixture.remount();
  fixture.advance(now);
  assert.equal(fixture.notices.length, 1);
  assert.deepEqual(fixture.dismissals, []);
});

test("snooze waits a minute and closing the next warning stays permanent", () => {
  const fixture = mount({ expiry: now + 5 * minute });
  assert.equal(fixture.notices[0].options.action?.label, "Snooze 1 minute");
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  assert.equal(fixture.clickSnooze().defaultPrevented, true);
  fixture.advance(now + minute - 1);
  fixture.restore();
  assert.equal(fixture.notices.length, 1);
  fixture.advance(now + minute);
  assert.equal(fixture.notices.length, 2);

  fixture.closeWarning();
  assert.equal(fixture.clickSnooze().defaultPrevented, true);
  fixture.advance(now + 2 * minute);
  fixture.visibility(true);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 2);
});

test("snooze requires a full extra minute before expiry, including at activation", () => {
  const tooShort = mount({ expiry: now + 2 * minute - 1 });
  assert.equal(tooShort.notices[0].options.action, undefined);
  const threshold = mount({ expiry: now + 2 * minute });
  assert.equal(threshold.clickSnooze().defaultPrevented, false);
  threshold.advance(now + minute);
  assert.equal(threshold.notices.length, 2);
  assert.equal(threshold.notices[1].options.action, undefined);

  const late = mount({ expiry: now + 3 * minute });
  late.advance(now + minute + 1);
  assert.equal(late.clickSnooze().defaultPrevented, true);
  assert.equal(late.notices.length, 1);
  assert.match(late.notices[0].options.description, /expires too soon to snooze/);
  assert.deepEqual(late.dismissals, []);
  late.advance(now + 3 * minute);
  assert.deepEqual(late.dismissals, [1]);
});

test("a snoozed warning waits for visibility and never reappears after expiry", () => {
  const hidden = mount({ expiry: now + 2 * minute });
  assert.equal(hidden.clickSnooze().defaultPrevented, false);
  hidden.visibility(true);
  hidden.advance(now + minute + 1);
  hidden.restore();
  assert.equal(hidden.notices.length, 1);
  hidden.visibility(false);
  assert.equal(hidden.notices.length, 2);

  const expired = mount({ expiry: now + 2 * minute });
  assert.equal(expired.clickSnooze().defaultPrevented, false);
  expired.visibility(true);
  expired.advance(now + 2 * minute);
  expired.visibility(false);
  assert.equal(expired.notices.length, 1);
  assert.equal(expired.timers.size, 0);
});

test("a replacement or unmount clears the snooze for the previous token", () => {
  const fixture = mount({ expiry: now + 5 * minute });
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  fixture.replace("synthetic-replacement", now + 4 * minute);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.clickSnooze(0).defaultPrevented, true);
  fixture.advance(now + minute);
  assert.equal(fixture.notices.length, 2);

  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  fixture.unmount();
  fixture.advance(now + 2 * minute);
  fixture.restore();
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.timers.size, 0);
});
