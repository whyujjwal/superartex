import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const noticeSource = new URL("../src/app/(main)/_components/session-expiry-notice.tsx", import.meta.url);
const reminderSource = new URL("../src/lib/session-expiry-reminder.client.ts", import.meta.url);
const compiledReminder = ts.transpileModule(readFileSync(reminderSource, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiled = ts.transpileModule(readFileSync(noticeSource, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const now = 1_800_000_000_000;
const minute = 60_000;
const reminderKey = "superartex-session-expiry-reminder-minutes";
const snoozeKey = "superartex-session-expiry-snooze-minutes";

function mount({
  expiry,
  hidden = false,
  start = true,
  reminderMinutes = null,
  snoozeMinutes = null,
  storageWritesBlocked = false,
}) {
  let currentTime = now;
  let current = expiry == null ? null : "synthetic-original";
  let nextId = 0;
  let change;
  let cleanup;
  const timers = new Map();
  const notices = [];
  const dismissals = [];
  const localStorage = {
    getItem(key) {
      if (key === reminderKey) return reminderMinutes;
      return key === snoozeKey ? snoozeMinutes : null;
    },
    setItem(key, value) {
      if (storageWritesBlocked) throw new Error("synthetic storage write failure");
      if (key === reminderKey) reminderMinutes = value;
      if (key === snoozeKey) snoozeMinutes = value;
    },
  };
  const document = Object.assign(new EventTarget(), { visibilityState: hidden ? "hidden" : "visible" });
  const window = Object.assign(new EventTarget(), {
    localStorage,
    clearTimeout: (id) => timers.delete(id),
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, at: currentTime + delay });
      return id;
    },
  });
  const reminder = {};
  runInNewContext(compiledReminder, {
    exports: reminder,
    require: () => ({ getLocalStorageValue: localStorage.getItem }),
    Event,
    window,
  });
  const imports = {
    "@/lib/session-expiry-reminder.client": reminder,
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
    pendingSnooze: reminder.getPendingSessionExpirySnooze,
    dismissedReminder: reminder.getDismissedSessionExpiryReminder,
    changeReminder: reminder.setSessionExpiryReminder,
    pauseReminder: reminder.setSessionExpiryReminderPaused,
    isPaused: reminder.isSessionExpiryReminderPaused,
    changeSnooze: reminder.setSessionExpirySnooze,
    updateStoredReminder(value) {
      reminderMinutes = value;
    },
    updateStoredSnooze(value) {
      snoozeMinutes = value;
    },
    storageChanged(key = reminderKey, storageArea = localStorage) {
      window.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea }));
    },
    clickSnooze(index = notices.length - 1) {
      const event = new Event("click", { cancelable: true });
      notices[index].options.action.onClick(event);
      return event;
    },
    clickPause(index = notices.length - 1) {
      notices[index].options.cancel.onClick(new Event("click", { cancelable: true }));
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
    setFocusedElement(element) {
      document.activeElement = element;
    },
    advance(to, runTimers = true) {
      currentTime = to;
      if (!runTimers) return;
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

for (const leadMinutes of ["15", "30"]) {
  test(`a saved ${leadMinutes}-minute lead schedules the warning at the earlier boundary`, () => {
    const fixture = mount({ expiry: now + (Number(leadMinutes) + 5) * minute, reminderMinutes: leadMinutes });
    fixture.advance(now + 5 * minute - 1);
    assert.equal(fixture.notices.length, 0);
    fixture.advance(now + 5 * minute);
    assert.equal(fixture.notices.length, 1);
  });
}

test("a saved Off preference pauses warning work and re-enabling schedules the current sign-in", () => {
  const fixture = mount({ expiry: now + 8 * minute, reminderMinutes: "off" });
  fixture.advance(now + 3 * minute);
  fixture.restore();
  assert.equal(fixture.notices.length, 0);
  assert.equal(fixture.timers.size, 0);

  fixture.changeReminder("1");
  fixture.advance(now + 7 * minute - 1);
  assert.equal(fixture.notices.length, 0);
  fixture.advance(now + 7 * minute);
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.notices[0].options.action, undefined);
});

test("turning off a visible reminder dismisses it even if storage writes are blocked", () => {
  const fixture = mount({ expiry: now + 5 * minute, storageWritesBlocked: true });
  assert.equal(fixture.notices.length, 1);
  fixture.changeReminder("off");
  assert.deepEqual(fixture.dismissals, [1]);
  assert.equal(fixture.timers.size, 0);
  assert.equal(fixture.clickSnooze().defaultPrevented, true);

  fixture.changeReminder("5");
  assert.equal(fixture.notices.length, 2);
});

test("a temporary pause silences and rearms the reminder in its own tab", () => {
  const options = { expiry: now + 10 * minute, reminderMinutes: "15", snoozeMinutes: "5" };
  const first = mount(options);
  const otherTab = mount(options);
  assert.equal(first.notices[0].options.action.label, "Snooze 5 minutes");

  first.pauseReminder(true);
  assert.deepEqual(first.dismissals, [1]);
  assert.equal(first.timers.size, 0);
  assert.equal(first.clickSnooze().defaultPrevented, true);
  assert.equal(otherTab.notices.length, 1);
  assert.deepEqual(otherTab.dismissals, []);

  first.updateStoredReminder("5");
  first.storageChanged();
  first.advance(now + 4 * minute);
  assert.equal(first.notices.length, 1);
  first.pauseReminder(false);
  assert.equal(first.notices.length, 1);
  first.advance(now + 5 * minute);
  assert.equal(first.notices.length, 2);
  assert.equal(first.notices[1].options.action.label, "Snooze 1 minute");
});

test("the expiry warning can pause reminders in its tab when snoozing is unavailable", () => {
  const options = { expiry: now + minute, reminderMinutes: "5", snoozeMinutes: "5" };
  const first = mount(options);
  const otherTab = mount(options);
  assert.equal(first.notices[0].options.action, undefined);
  assert.equal(first.notices[0].options.cancel.label, "Pause until reload");

  first.clickPause();
  first.closeWarning();
  assert.equal(first.isPaused(), true);
  assert.equal(first.dismissedReminder(), null);
  assert.equal(first.timers.size, 0);
  assert.equal(otherTab.isPaused(), false);
  assert.equal(otherTab.notices.length, 1);

  first.pauseReminder(false);
  assert.equal(first.notices.length, 2);
  assert.equal(first.isPaused(), false);
});

test("an old warning cannot pause reminders after account replacement or expiry", () => {
  const fixture = mount({ expiry: now + 5 * minute, reminderMinutes: "15" });
  fixture.replace("synthetic-replacement", now + 6 * minute);
  assert.equal(fixture.notices.length, 2);
  fixture.clickPause(0);
  assert.equal(fixture.isPaused(), false);

  fixture.advance(now + 6 * minute, false);
  fixture.clickPause(1);
  assert.equal(fixture.isPaused(), false);
});

test("pausing clears a pending snooze and leaves the saved Off setting in effect", () => {
  const fixture = mount({ expiry: now + 8 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  const pending = fixture.pendingSnooze();
  assert.ok(pending);
  fixture.pauseReminder(true);
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.timers.size, 0);
  pending.resume();
  assert.equal(fixture.notices.length, 1);

  fixture.changeReminder("off");
  fixture.pauseReminder(false);
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.timers.size, 0);
});

test("turning off reminders from another tab clears a pending snooze", () => {
  const fixture = mount({ expiry: now + 5 * minute });
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  fixture.updateStoredReminder("off");
  fixture.storageChanged(reminderKey, {});
  assert.equal(fixture.timers.size, 1);
  fixture.storageChanged();
  assert.equal(fixture.timers.size, 0);
  fixture.advance(now + minute / 2);

  fixture.visibility(true);
  fixture.updateStoredReminder("5");
  fixture.storageChanged();
  assert.equal(fixture.notices.length, 1);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 2);
});

test("lead changes reschedule immediately and rearm a reminder moved later", () => {
  const fixture = mount({ expiry: now + 20 * minute });
  fixture.advance(now + 6 * minute);
  assert.equal(fixture.notices.length, 0);
  fixture.changeReminder("15");
  assert.equal(fixture.notices.length, 1);

  fixture.updateStoredReminder("1");
  fixture.storageChanged("unrelated");
  fixture.storageChanged(reminderKey, {});
  assert.deepEqual(fixture.dismissals, []);
  fixture.storageChanged();
  assert.deepEqual(fixture.dismissals, [1]);

  fixture.advance(now + 19 * minute - 1);
  assert.equal(fixture.notices.length, 1);
  fixture.advance(now + 19 * minute);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.notices[1].options.action, undefined);
  fixture.closeWarning();
  fixture.changeReminder("15");
  assert.equal(fixture.notices.length, 2);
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
  fixture.changeReminder("15");
  fixture.storageChanged();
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

test("a manually dismissed warning can be reopened once while the session is active", () => {
  const fixture = mount({ expiry: now + 8 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  assert.equal(fixture.dismissedReminder(), null);
  fixture.closeWarning();
  const reopen = fixture.dismissedReminder();
  assert.ok(reopen);
  fixture.restore();
  fixture.visibility(true);
  fixture.visibility(false);
  assert.equal(fixture.notices.length, 1);

  reopen();
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.notices[1].options.action.label, "Snooze 5 minutes");
  assert.equal(fixture.dismissedReminder(), null);
  reopen();
  assert.equal(fixture.notices.length, 2);

  fixture.closeWarning();
  const afterExpiry = fixture.dismissedReminder();
  fixture.advance(now + 8 * minute);
  assert.equal(fixture.dismissedReminder(), null);
  afterExpiry();
  assert.equal(fixture.notices.length, 2);
});

test("a stale reopen action clears on session replacement, a later lead time, or temporary pause", () => {
  const options = { expiry: now + 8 * minute, reminderMinutes: "15" };
  const replaced = mount(options);
  replaced.closeWarning();
  const oldReopen = replaced.dismissedReminder();
  replaced.replace("synthetic-replacement", now + 9 * minute);
  assert.equal(replaced.dismissedReminder(), null);
  oldReopen();
  assert.equal(replaced.notices.length, 2);

  const movedLater = mount(options);
  movedLater.closeWarning();
  const movedReopen = movedLater.dismissedReminder();
  movedLater.changeReminder("1");
  assert.equal(movedLater.dismissedReminder(), null);
  movedReopen();
  assert.equal(movedLater.notices.length, 1);

  const paused = mount(options);
  paused.closeWarning();
  const pausedReopen = paused.dismissedReminder();
  paused.pauseReminder(true);
  assert.equal(paused.dismissedReminder(), null);
  pausedReopen();
  assert.equal(paused.notices.length, 1);
});

test("resuming a live snooze returns the warning immediately without changing the next snooze", () => {
  const fixture = mount({ expiry: now + 10 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  const pending = fixture.pendingSnooze();
  assert.equal(pending.until, now + 5 * minute);

  pending.resume();
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.notices[1].options.action.label, "Snooze 5 minutes");
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  pending.resume();
  assert.equal(fixture.pendingSnooze().until, now + 5 * minute);
  assert.equal(fixture.notices.length, 2);
  fixture.advance(now + 5 * minute);
  assert.equal(fixture.notices.length, 3);
  assert.equal(fixture.pendingSnooze(), null);
});

test("the resume action expires when a changed reminder lead moves the next warning later", () => {
  const fixture = mount({ expiry: now + 10 * minute, reminderMinutes: "15" });
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  fixture.changeReminder("5");
  fixture.advance(now + minute - 1);
  assert.equal(fixture.pendingSnooze().until, now + minute);
  fixture.advance(now + minute);
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.notices.length, 1);
  fixture.advance(now + 5 * minute);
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
  late.advance(now + minute + 1, false);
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

test("a chosen five-minute snooze keeps its deadline after another tab changes the preference", () => {
  const fixture = mount({ expiry: now + 10 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  assert.equal(fixture.notices[0].options.action?.label, "Snooze 5 minutes");
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  fixture.updateStoredSnooze("1");
  fixture.storageChanged(snoozeKey);
  fixture.advance(now + 5 * minute - 1);
  assert.equal(fixture.notices.length, 1);
  fixture.advance(now + 5 * minute);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.notices[1].options.action?.label, "Snooze 1 minute");
});

test("the five-minute snooze leaves one minute before expiry or falls back to a one-minute choice", () => {
  const setup = { reminderMinutes: "15", snoozeMinutes: "5" };
  const threshold = mount({ ...setup, expiry: now + 6 * minute });
  assert.equal(threshold.notices[0].options.action?.label, "Snooze 5 minutes");
  assert.equal(threshold.clickSnooze().defaultPrevented, false);
  threshold.advance(now + 5 * minute);
  assert.equal(threshold.notices[1].options.action, undefined);

  const late = mount({ ...setup, expiry: now + 6 * minute });
  late.advance(now + 1, false);
  assert.equal(late.clickSnooze().defaultPrevented, true);
  assert.equal(late.notices[0].options.action?.label, "Snooze 1 minute");
  assert.equal(late.clickSnooze().defaultPrevented, false);
  late.advance(now + minute);
  assert.equal(late.notices.length, 1);
  late.advance(now + minute + 1);
  assert.equal(late.notices.length, 2);
  assert.equal(late.notices[1].options.action?.label, "Snooze 1 minute");
});

test("final-minute snoozing returns once at the expiry deadline minus one minute", () => {
  const expiry = now + 10 * minute;
  const fixture = mount({ expiry, reminderMinutes: "15", snoozeMinutes: "final-minute" });
  assert.equal(fixture.notices[0].options.action.label, "Snooze until the final minute");
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  assert.equal(fixture.pendingSnooze().until, expiry - minute);

  fixture.changeSnooze("5");
  fixture.advance(expiry - minute - 1);
  assert.equal(fixture.notices.length, 1);
  fixture.advance(expiry - minute);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.notices[1].options.action, undefined);
  assert.equal(fixture.notices[1].options.cancel.label, "Pause until reload");
  assert.equal(fixture.clickSnooze(0).defaultPrevented, true);
  fixture.restore();
  fixture.advance(expiry - 1);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.pendingSnooze(), null);
  fixture.advance(expiry);
  assert.deepEqual(fixture.dismissals, [2]);
});

test("the final-minute option disappears when there is less than a minute to defer", () => {
  const expiry = now + 5 * minute;
  const fixture = mount({ expiry, snoozeMinutes: "final-minute" });
  fixture.advance(expiry - 2 * minute);
  assert.equal(fixture.notices[0].options.action.label, "Snooze until the final minute");
  fixture.advance(expiry - 2 * minute + 1);
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.notices[0].options.action, undefined);
  assert.equal(fixture.notices[0].options.cancel.label, "Pause until reload");
});

test("an open warning updates snooze choices in place and preserves nearby focus", () => {
  const fixture = mount({ expiry: now + 8 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  const warning = fixture.notices[0];
  const focusCalls = [];
  fixture.setFocusedElement({
    hasAttribute: (name) => name === "data-action",
    closest(selector) {
      assert.equal(selector, ".sign-in-expiry-warning");
      return {
        querySelector(selector) {
          assert.equal(selector, "[data-close-button]");
          return { focus: (options) => focusCalls.push(options) };
        },
      };
    },
  });

  fixture.advance(now + 2 * minute);
  assert.equal(warning.options.action.label, "Snooze 5 minutes");
  fixture.advance(now + 2 * minute + 1);
  assert.equal(warning.options.action.label, "Snooze 1 minute");
  assert.equal(focusCalls.length, 0);

  fixture.advance(now + 6 * minute);
  assert.equal(warning.options.action.label, "Snooze 1 minute");
  fixture.advance(now + 6 * minute + 1);
  assert.equal(warning.options.action, undefined);
  assert.match(warning.options.description, /expires too soon to snooze/);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.pendingSnooze(), null);

  fixture.advance(now + 8 * minute);
  assert.deepEqual(fixture.dismissals, [warning.id]);
});

test("an open warning updates snooze availability when a hidden tab becomes visible", () => {
  const fixture = mount({ expiry: now + 8 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  const warning = fixture.notices[0];
  fixture.visibility(true);
  fixture.advance(now + 6 * minute + 1);
  assert.equal(warning.options.action.label, "Snooze 5 minutes");
  fixture.visibility(false);
  assert.equal(warning.options.action, undefined);
  assert.equal(fixture.notices.length, 1);
});

test("changing snooze preferences updates a visible warning and invalidates its previous action", () => {
  const fixture = mount({ expiry: now + 10 * minute, reminderMinutes: "15" });
  const oldAction = fixture.notices[0].options.action;
  fixture.changeSnooze("5");
  assert.equal(fixture.notices.length, 1);
  assert.equal(fixture.notices[0].options.action?.label, "Snooze 5 minutes");
  const event = new Event("click", { cancelable: true });
  oldAction.onClick(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(fixture.clickSnooze().defaultPrevented, false);

  const replacement = mount({ expiry: now + 10 * minute, reminderMinutes: "15", snoozeMinutes: "5" });
  replacement.replace("synthetic-replacement", now + 9 * minute);
  assert.equal(replacement.clickSnooze(0).defaultPrevented, true);
  assert.equal(replacement.clickSnooze(1).defaultPrevented, false);
});

test("a replacement or unmount clears the snooze for the previous token", () => {
  const fixture = mount({ expiry: now + 5 * minute });
  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  const oldSnooze = fixture.pendingSnooze();
  fixture.replace("synthetic-replacement", now + 4 * minute);
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.pendingSnooze(), null);
  assert.equal(fixture.clickSnooze(0).defaultPrevented, true);
  fixture.advance(now + minute);
  assert.equal(fixture.notices.length, 2);

  assert.equal(fixture.clickSnooze().defaultPrevented, false);
  oldSnooze.resume();
  assert.equal(fixture.pendingSnooze().until, now + 2 * minute);
  fixture.unmount();
  assert.equal(fixture.pendingSnooze(), null);
  fixture.advance(now + 2 * minute);
  fixture.restore();
  assert.equal(fixture.notices.length, 2);
  assert.equal(fixture.timers.size, 0);
});
