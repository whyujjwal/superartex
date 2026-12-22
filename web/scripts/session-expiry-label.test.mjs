import * as jsxRuntime from "react/jsx-runtime";

import { formatDuration } from "date-fns";
import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

const source = new URL("../src/app/(main)/_components/sidebar/session-expiry-label.tsx", import.meta.url);
const reminderSource = new URL("../src/lib/session-expiry-reminder.client.ts", import.meta.url);
const compiledReminder = ts.transpileModule(readFileSync(reminderSource, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const start = 1_800_000_000_000;
const minute = 60_000;
const zoneKey = "superartex-session-expiry-time-zone";
const clockKey = "superartex-session-expiry-clock-format";
const countdownOnlyKey = "superartex-session-expiry-countdown-only";
const timeHiddenKey = "superartex-session-expiry-time-hidden";
const reminderKey = "superartex-session-expiry-reminder-minutes";
const snoozeKey = "superartex-session-expiry-snooze-minutes";

function menuChildren(view) {
  if (!view) return [];
  return view.type === jsxRuntime.Fragment ? view.props.children.flatMap(menuChildren) : [view];
}

function mount(initialExpiry, copied = true, stored = new Map()) {
  const exports = {};
  let expiry = initialExpiry;
  let expiryReadBlocked = false;
  const state = [];
  const effects = [];
  let stateIndex = 0;
  let effectIndex = 0;
  let now = start;
  let scheduled;
  let onSessionChange;
  let clockWriteBlocked = false;
  let countdownOnlyWriteBlocked = false;
  let timeHiddenWriteBlocked = false;
  let snoozeWriteBlocked = false;
  const writes = [];
  const feedback = [];
  class HTMLElement {}
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem(key, value) {
      if (key === clockKey && clockWriteBlocked) throw new Error("synthetic preference write failure");
      if (key === countdownOnlyKey && countdownOnlyWriteBlocked) throw new Error("synthetic preference write failure");
      if (key === timeHiddenKey && timeHiddenWriteBlocked) throw new Error("synthetic preference write failure");
      if (key === snoozeKey && snoozeWriteBlocked) throw new Error("synthetic preference write failure");
      stored.set(key, value);
    },
  };
  const window = Object.assign(new EventTarget(), {
    localStorage,
    setTimeout(callback, delay) {
      scheduled = { callback, at: now + delay };
      return scheduled;
    },
    clearTimeout(timer) {
      if (scheduled === timer) scheduled = undefined;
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
    "date-fns": { formatDuration },
    react: {
      useId: () => "fixture-reminder-summary",
      useRef(initial) {
        const index = stateIndex++;
        state[index] ??= { current: initial };
        return state[index];
      },
      useState(initial) {
        const index = stateIndex++;
        if (state[index] === undefined) state[index] = initial;
        return [state[index], (value) => (state[index] = value)];
      },
      useEffect(effect) {
        const index = effectIndex++;
        if (!effects[index]) effects[index] = { cleanup: effect() };
      },
    },
    "react/jsx-runtime": jsxRuntime,
    "@/components/ui/dropdown-menu": {
      DropdownMenuCheckboxItem: "menuitemcheckbox",
      DropdownMenuItem: "menuitem",
      DropdownMenuLabel: "div",
      DropdownMenuPortal: "portal",
      DropdownMenuRadioGroup: "radiogroup",
      DropdownMenuRadioItem: "menuitemradio",
      DropdownMenuSub: "submenu",
      DropdownMenuSubContent: "menu",
      DropdownMenuSubTrigger: "submenu-trigger",
    },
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
    "@/lib/local-storage.client": {
      getLocalStorageValue: (key) => localStorage.getItem(key),
      setLocalStorageValue: (key, value) => localStorage.setItem(key, value),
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
        warning: (message) => feedback.push(["warning", message]),
      },
    },
  };
  runInNewContext(compiled, {
    exports,
    require: (name) => imports[name],
    Date: { now: () => now },
    Event,
    window,
    document,
    HTMLElement,
  });
  function render() {
    stateIndex = 0;
    effectIndex = 0;
    return exports.SessionExpiryLabel();
  }
  function findAction(name) {
    return menuChildren(render()).find((child) => child.props.children === name)?.props;
  }
  render();
  return {
    render,
    writes,
    feedback,
    timeZoneCheckbox: () => findAction("Show sign-in expiry in UTC"),
    clockCheckbox: () => findAction("Use 24-hour clock for sign-in expiry"),
    countdownOnlyCheckbox: () => findAction("Show sign-in countdown only"),
    savedHideTimeCheckbox: () => findAction("Hide sign-in time in account menus"),
    hideTimeCheckbox: () => findAction("Hide sign-in time until reload"),
    copyAction: () => findAction("Copy sign-in expiry (UTC)"),
    remainingCopyAction: () => findAction("Copy remaining sign-in time"),
    blockClockWrite() {
      clockWriteBlocked = true;
    },
    blockSnoozeWrite() {
      snoozeWriteBlocked = true;
    },
    blockCountdownOnlyWrite() {
      countdownOnlyWriteBlocked = true;
    },
    blockTimeHiddenWrite() {
      timeHiddenWriteBlocked = true;
    },
    reminderMenu() {
      return render().props.children.find((child) => child?.type === "submenu")?.props;
    },
    resumeItem() {
      return render()?.props.children.find((child) => child?.props?.children === "Resume sign-in reminder")?.props;
    },
    showDismissedItem() {
      return findAction("Show sign-in reminder again");
    },
    setDismissedReminder: reminder.setDismissedSessionExpiryReminder,
    setPendingSnooze: reminder.setPendingSessionExpirySnooze,
    storageChanged(key, storageArea = localStorage) {
      window.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea }));
    },
    pageShow() {
      window.dispatchEvent(new Event("pageshow"));
    },
    async activateCopy(name = "Copy sign-in expiry (UTC)") {
      const action = findAction(name);
      assert.ok(action, "a known expiry should expose a copy menu item");
      const trigger = new HTMLElement();
      const event = new Event("menu.itemSelect", { cancelable: true });
      Object.defineProperty(event, "currentTarget", { value: trigger });
      action.onSelect(event);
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
    unmount() {
      for (const { cleanup } of effects) cleanup?.();
    },
    reopen() {
      for (const { cleanup } of effects) cleanup?.();
      state.length = 0;
      effects.length = 0;
      render();
    },
  };
}

function findExpiryLabel(view) {
  return menuChildren(view).find((child) => child.type === "div");
}

function readLabel(view) {
  const label = findExpiryLabel(view);
  const [heading, time, remaining] = label.props.children;
  assert.equal(heading.props.children, "Sign-in expiry");
  if (time) assert.equal(time.type, "time");
  assert.ok(remaining, "the account menu should show the remaining time");
  assert.equal(remaining.props["aria-live"], undefined);
  return { exact: time?.props.dateTime ?? null, remaining: remaining.props.children };
}

function readReminderSummary(label) {
  const trigger = label.reminderMenu().children[0].props;
  const [name, summary] = trigger.children;
  assert.equal(name.props.children, "Sign-in reminder");
  assert.equal(trigger["aria-label"], name.props.children);
  assert.equal(trigger.textValue, name.props.children);
  assert.equal(trigger["aria-describedby"], summary.props.id);
  assert.equal(summary.props["aria-live"], undefined);
  return summary.props.children;
}

test("hiding sign-in time preserves clock preferences and reminder behavior in a single tab", () => {
  const expiry = new Date(start + 9 * minute);
  const settings = new Map([
    [zoneKey, "utc"],
    [clockKey, "24"],
    [countdownOnlyKey, "false"],
    [reminderKey, "15"],
  ]);
  const saved = [...settings];
  const first = mount(expiry, true, settings);
  const otherTab = mount(expiry, true, settings);
  let resumes = 0;
  first.setPendingSnooze({ until: start + 3 * minute, resume: () => resumes++ });
  assert.equal(readReminderSummary(first), "Snoozed · 3 min left");

  const parentElement = {};
  const focused = { parentElement, hasAttribute: (name) => name === "data-sign-in-time-action" };
  const focusCalls = [];
  first.hideTimeCheckbox().ref.current = {
    parentElement,
    ownerDocument: { activeElement: focused },
    focus: (options) => focusCalls.push(options),
  };
  first.hideTimeCheckbox().onCheckedChange(true);
  assert.equal(first.hideTimeCheckbox().checked, true);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);
  assert.equal(findExpiryLabel(first.render()), undefined);
  assert.equal(first.copyAction(), undefined);
  assert.equal(first.remainingCopyAction(), undefined);
  assert.equal(first.countdownOnlyCheckbox(), undefined);
  assert.equal(first.timeZoneCheckbox(), undefined);
  assert.equal(readReminderSummary(first), "Snoozed");
  first.resumeItem().onSelect();
  assert.equal(resumes, 1);
  assert.equal(otherTab.hideTimeCheckbox().checked, false);
  assert.equal(readLabel(otherTab.render()).exact, expiry.toISOString());
  assert.deepEqual([...settings], saved);

  first.reopen();
  assert.equal(first.hideTimeCheckbox().checked, true);
  first.hideTimeCheckbox().onCheckedChange(false);
  assert.equal(readLabel(first.render()).exact, expiry.toISOString());
  assert.equal(first.timeZoneCheckbox().checked, true);
  assert.equal(first.clockCheckbox().checked, true);
  assert.equal(readReminderSummary(first), "Snoozed · 3 min left");
});

test("saved sign-in time privacy hides both copy actions and keeps temporary privacy independent", async () => {
  const expiry = new Date(start + 9 * minute);
  const settings = new Map([
    [zoneKey, "utc"],
    [reminderKey, "15"],
  ]);
  const first = mount(expiry, true, settings);
  const second = mount(expiry, true, settings);
  const parentElement = {};
  const focused = { parentElement, hasAttribute: (name) => name === "data-sign-in-time-action" };
  const focusCalls = [];
  second.savedHideTimeCheckbox().ref.current = {
    parentElement,
    ownerDocument: { activeElement: focused },
    focus: (options) => focusCalls.push(options),
  };

  first.savedHideTimeCheckbox().onCheckedChange(true);
  assert.equal(settings.get(timeHiddenKey), "true");
  assert.equal(first.savedHideTimeCheckbox().checked, true);
  assert.equal(first.hideTimeCheckbox().checked, false);
  assert.equal(findExpiryLabel(first.render()), undefined);
  assert.equal(first.copyAction(), undefined);
  assert.equal(first.remainingCopyAction(), undefined);

  // A copy action can still be rendered in another tab until its storage event arrives.
  await second.activateCopy();
  await second.activateCopy("Copy remaining sign-in time");
  assert.deepEqual(second.writes, []);
  second.storageChanged(timeHiddenKey, {});
  assert.equal(second.savedHideTimeCheckbox().checked, false);
  second.storageChanged(timeHiddenKey);
  assert.equal(second.savedHideTimeCheckbox().checked, true);
  assert.equal(findExpiryLabel(second.render()), undefined);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);
  assert.equal(readReminderSummary(second), "15 minutes before");

  const reloaded = mount(expiry, true, settings);
  assert.equal(reloaded.savedHideTimeCheckbox().checked, true);
  assert.equal(reloaded.hideTimeCheckbox().checked, false);
  assert.equal(findExpiryLabel(reloaded.render()), undefined);

  first.hideTimeCheckbox().onCheckedChange(true);
  first.savedHideTimeCheckbox().onCheckedChange(false);
  assert.equal(settings.get(timeHiddenKey), "false");
  assert.equal(findExpiryLabel(first.render()), undefined);
  second.pageShow();
  assert.equal(readLabel(second.render()).exact, expiry.toISOString());
  assert.equal(second.timeZoneCheckbox().checked, true);
  first.hideTimeCheckbox().onCheckedChange(false);
  assert.equal(readLabel(first.render()).exact, expiry.toISOString());
});

test("saved sign-in time privacy stays active in the current tab when storage writes are blocked", () => {
  const expiry = new Date(start + 5 * minute);
  const settings = new Map();
  const label = mount(expiry, true, settings);
  label.blockTimeHiddenWrite();
  label.savedHideTimeCheckbox().onCheckedChange(true);
  label.reopen();
  assert.equal(settings.has(timeHiddenKey), false);
  assert.equal(findExpiryLabel(label.render()), undefined);
  label.storageChanged(countdownOnlyKey);
  assert.equal(findExpiryLabel(label.render()), undefined);
  assert.deepEqual(label.feedback, [["warning", "Sign-in time privacy was updated for this tab only."]]);

  settings.set(timeHiddenKey, "true");
  label.storageChanged(timeHiddenKey);
  assert.equal(label.savedHideTimeCheckbox().checked, true);
  label.savedHideTimeCheckbox().onCheckedChange(false);
  assert.equal(settings.get(timeHiddenKey), "true");
  assert.equal(label.savedHideTimeCheckbox().checked, false);
  assert.equal(readLabel(label.render()).exact, expiry.toISOString());
  assert.deepEqual(label.feedback[1], ["warning", "Sign-in time privacy was updated for this tab only."]);

  label.storageChanged(null);
  assert.equal(label.savedHideTimeCheckbox().checked, true);
  assert.equal(findExpiryLabel(label.render()), undefined);
});

test("the UTC preference stays in the account menu, persists on reopen, and syncs other local tabs", async () => {
  const expiry = new Date(start + 5 * minute);
  const labels = [];
  expiry.toLocaleString = (_locale, options) => {
    labels.push(options.timeZone);
    assert.equal(options.timeZoneName, "short");
    return "synthetic formatted time";
  };
  const stored = new Map();
  const first = mount(expiry, true, stored);
  const second = mount(expiry, true, stored);
  const checkbox = first.timeZoneCheckbox();
  assert.equal(checkbox?.children, "Show sign-in expiry in UTC");
  assert.equal(checkbox.checked, false);
  assert.equal(labels.at(-1), undefined);

  const selection = new Event("menu.itemSelect", { cancelable: true });
  checkbox.onSelect(selection);
  assert.equal(selection.defaultPrevented, true);
  checkbox.onCheckedChange(true);
  assert.equal(stored.get(zoneKey), "utc");
  assert.equal(first.timeZoneCheckbox().checked, true);
  assert.equal(labels.at(-1), "UTC");
  assert.deepEqual(readLabel(first.render()), { exact: expiry.toISOString(), remaining: "5 minutes left" });
  const copyTrigger = await first.activateCopy();
  assert.deepEqual(first.writes, [[expiry.toISOString(), copyTrigger]]);

  second.storageChanged(zoneKey, {});
  second.storageChanged("unrelated-key");
  assert.equal(second.timeZoneCheckbox().checked, false);
  second.storageChanged(zoneKey);
  assert.equal(second.timeZoneCheckbox().checked, true);
  assert.equal(mount(expiry, true, stored).timeZoneCheckbox().checked, true);

  stored.clear();
  second.storageChanged(null);
  assert.equal(second.timeZoneCheckbox().checked, false);
  assert.equal(labels.at(-1), undefined);
  first.timeZoneCheckbox().onCheckedChange(false);
  assert.equal(stored.get(zoneKey), "local");
  assert.equal(first.timeZoneCheckbox().checked, false);

  second.unmount();
  stored.set(zoneKey, "utc");
  second.storageChanged(zoneKey);
  assert.equal(second.timeZoneCheckbox().checked, false);
});

test("the reminder menu offers lead times up to 30 minutes and follows another tab's choice", () => {
  const expiry = new Date(start + 20 * minute);
  const stored = new Map();
  const first = mount(expiry, true, stored);
  const second = mount(expiry, true, stored);
  const group = (label) => label.reminderMenu()?.children[1].props.children.props.children[0].props;

  assert.equal(readReminderSummary(first), "5 minutes before");
  assert.deepEqual(
    Array.from(group(first).children, (child) => child.props.value),
    ["1", "5", "15", "30", "off"],
  );
  assert.equal(group(first).children.at(-2).props.children, "30 minutes before");
  assert.equal(group(first).children.at(-1).props.children, "Off");
  assert.equal(group(first).value, "5");
  group(first).onValueChange("30");
  assert.equal(stored.get(reminderKey), "30");
  assert.equal(group(first).value, "30");
  assert.equal(readReminderSummary(first), "30 minutes before");
  assert.equal(group(second).value, "5");
  assert.equal(readReminderSummary(second), "5 minutes before");

  second.storageChanged(reminderKey, {});
  assert.equal(group(second).value, "5");
  second.storageChanged(reminderKey);
  assert.equal(group(second).value, "30");
  assert.equal(readReminderSummary(second), "30 minutes before");
  assert.equal(group(mount(expiry, true, stored)).value, "30");

  group(first).onValueChange("off");
  assert.equal(stored.get(reminderKey), "off");
  assert.equal(group(first).value, "off");
  assert.equal(readReminderSummary(first), "Off");
  assert.deepEqual(readLabel(first.render()), { exact: expiry.toISOString(), remaining: "20 minutes left" });
  second.storageChanged(reminderKey);
  assert.equal(group(second).value, "off");
  assert.equal(readReminderSummary(second), "Off");
  assert.equal(group(mount(expiry, true, stored)).value, "off");

  stored.set(reminderKey, "invalid");
  second.storageChanged(reminderKey);
  assert.equal(group(second).value, "5");
  assert.equal(readReminderSummary(second), "5 minutes before");

  group(first).onValueChange("1");
  assert.equal(readReminderSummary(first), "1 minute before");
});

test("snooze choices sync independently of reminder lead and survive blocked writes", () => {
  const expiry = new Date(start + 20 * minute);
  const stored = new Map([[reminderKey, "15"]]);
  const first = mount(expiry, true, stored);
  const second = mount(expiry, true, stored);
  const controls = (label) => label.reminderMenu().children[1].props.children.props.children;
  const group = (label) => controls(label)[2].props;

  assert.equal(group(first)["aria-labelledby"], controls(first)[1].props.id);
  assert.deepEqual(
    Array.from(group(first).children, (option) => option.props.value),
    ["1", "5", "final-minute"],
  );
  assert.equal(group(first).value, "1");
  group(first).onValueChange("5");
  assert.equal(group(first).value, "5");
  assert.equal(stored.get(snoozeKey), "5");

  second.storageChanged(snoozeKey, {});
  assert.equal(group(second).value, "1");
  second.storageChanged(snoozeKey);
  assert.equal(group(second).value, "5");
  group(first).onValueChange("final-minute");
  second.storageChanged(snoozeKey);
  assert.equal(group(second).value, "final-minute");
  assert.equal(group(mount(expiry, true, stored)).value, "final-minute");
  assert.equal(stored.get(reminderKey), "15");

  group(first).onValueChange("unknown");
  assert.equal(group(first).value, "final-minute");
  first.blockSnoozeWrite();
  group(first).onValueChange("1");
  first.reopen();
  assert.equal(group(first).value, "1");
  assert.equal(stored.get(snoozeKey), "final-minute");
  first.storageChanged(reminderKey);
  assert.equal(group(first).value, "1");
  first.storageChanged(snoozeKey);
  assert.equal(group(first).value, "final-minute");
});

test("the reminder menu shows a tab-only pause without changing saved reminder choices", () => {
  const expiry = new Date(start + 20 * minute);
  const preferences = [
    [reminderKey, "15"],
    [snoozeKey, "5"],
  ];
  const stored = new Map(preferences);
  const first = mount(expiry, true, stored);
  const otherTab = mount(expiry, true, stored);
  const pause = (label) => {
    const items = label.reminderMenu().children[1].props.children.props.children;
    return items.find((item) => item.props.children === "Pause reminders until reload").props;
  };

  assert.equal(pause(first).checked, false);
  const selection = new Event("menu.itemSelect", { cancelable: true });
  pause(first).onSelect(selection);
  assert.equal(selection.defaultPrevented, true);
  pause(first).onCheckedChange(true);

  assert.equal(pause(first).checked, true);
  assert.equal(readReminderSummary(first), "Paused in this tab");
  assert.equal(readReminderSummary(otherTab), "15 minutes before");
  assert.deepEqual([...stored], preferences);
  assert.equal(readLabel(first.render()).exact, expiry.toISOString());
  first.reopen();
  assert.equal(pause(first).checked, true);
  assert.equal(pause(mount(expiry, true, stored)).checked, false);
  pause(first).onCheckedChange(false);
  assert.equal(readReminderSummary(first), "15 minutes before");
});

test("the account menu can show a dismissed reminder only in the current tab", () => {
  const expiry = new Date(start + 8 * minute);
  const stored = new Map([[reminderKey, "15"]]);
  const first = mount(expiry, true, stored);
  const otherTab = mount(expiry, true, stored);
  const reopen = () => first.setDismissedReminder(null);

  assert.equal(first.showDismissedItem(), undefined);
  first.setDismissedReminder(reopen);
  assert.equal(readReminderSummary(first), "Dismissed");
  assert.equal(otherTab.showDismissedItem(), undefined);
  first.reopen();
  assert.equal(first.showDismissedItem().onSelect, reopen);
  first.showDismissedItem().onSelect();
  assert.equal(first.showDismissedItem(), undefined);
  assert.equal(readReminderSummary(first), "15 minutes before");

  first.setDismissedReminder(reopen);
  first.advance(8 * minute);
  assert.equal(first.showDismissedItem(), undefined);
  assert.equal(readReminderSummary(first), "Expired");
});

test("the account menu offers Resume only during a snooze in its own tab", () => {
  const expiry = new Date(start + 8 * minute);
  const preferences = [
    [reminderKey, "15"],
    [snoozeKey, "5"],
  ];
  const stored = new Map(preferences);
  const first = mount(expiry, true, stored);
  const otherTab = mount(expiry, true, stored);
  const snooze = {
    until: start + 5 * minute,
    resume: () => first.setPendingSnooze(null),
  };
  assert.equal(first.resumeItem(), undefined);
  assert.equal(readReminderSummary(first), "15 minutes before");
  first.setPendingSnooze({ ...snooze, until: Infinity });
  assert.equal(readReminderSummary(first), "Snoozed");
  first.setPendingSnooze(snooze);
  assert.equal(readReminderSummary(first), "Snoozed · 5 min left");
  assert.equal(otherTab.resumeItem(), undefined);
  assert.equal(readReminderSummary(otherTab), "15 minutes before");
  first.reopen();
  assert.equal(first.resumeItem().onSelect, snooze.resume);
  first.resumeItem().onSelect();
  assert.equal(first.resumeItem(), undefined);
  assert.equal(readReminderSummary(first), "15 minutes before");
  assert.deepEqual([...stored], preferences);

  first.setPendingSnooze(snooze);
  first.advance(5 * minute);
  assert.equal(first.resumeItem(), undefined);
  assert.equal(readReminderSummary(first), "15 minutes before");

  first.setPendingSnooze({ ...snooze, until: start + 10 * minute });
  first.advance(3 * minute);
  assert.equal(first.resumeItem(), undefined);
  assert.equal(readReminderSummary(first), "Expired");
});

test("the account menu updates the relative snooze delay independently of expiry formatting", () => {
  const expiry = new Date(start + 12 * minute + 10_000);
  const label = mount(expiry, true, new Map([[countdownOnlyKey, "true"]]));
  const resume = () => label.setPendingSnooze(null);
  label.setPendingSnooze({ until: start + 5 * minute, resume });

  assert.equal(readLabel(label.render()).exact, null);
  assert.equal(readReminderSummary(label), "Snoozed · 5 min left");
  assert.equal(label.refreshAt(), start + 40_001);
  label.advance(40_001);
  assert.equal(label.refreshAt(), start + minute);
  label.advance(minute - 40_001 - 1);
  assert.equal(readReminderSummary(label), "Snoozed · 5 min left");
  label.advance(1);
  assert.equal(readReminderSummary(label), "Snoozed · 4 min left");

  label.advance(3 * minute);
  assert.equal(readReminderSummary(label), "Snoozed · 1 min left");
  label.advance(1);
  assert.equal(readReminderSummary(label), "Snoozed · under 1 min");
  assert.equal(label.resumeItem().onSelect, resume);

  label.visibility("hidden");
  assert.equal(label.refreshAt(), undefined);
  label.advance(minute - 1);
  label.visibility("visible");
  assert.equal(readReminderSummary(label), "5 minutes before");
  assert.equal(label.resumeItem(), undefined);
  assert.equal(readLabel(label.render()).exact, null);
});

test("the 24-hour clock uses midnight as 00:00 and stays independent of UTC, countdown, and copying", async () => {
  const expiry = new Date("2027-01-16T00:09:00.000Z");
  const formats = [];
  expiry.toLocaleString = (_locale, options) => {
    formats.push(options);
    return Date.prototype.toLocaleString.call(expiry, "en-US", options);
  };
  const stored = new Map([[zoneKey, "utc"]]);
  const first = mount(expiry, true, stored);
  const second = mount(expiry, true, stored);
  const reference = readLabel(first.render());
  const displayed = (view) => findExpiryLabel(view).props.children[1].props.children;

  const checkbox = first.clockCheckbox();
  assert.equal(checkbox?.checked, false);
  assert.equal(formats.at(-1).hourCycle, undefined);
  assert.match(displayed(first.render()), /12:09\s+AM/);
  const selection = new Event("menu.itemSelect", { cancelable: true });
  checkbox.onSelect(selection);
  assert.equal(selection.defaultPrevented, true);
  checkbox.onCheckedChange(true);

  assert.equal(stored.get(clockKey), "24");
  assert.equal(stored.get(zoneKey), "utc");
  assert.equal(first.clockCheckbox().checked, true);
  assert.equal(formats.at(-1).hourCycle, "h23");
  assert.equal(formats.at(-1).timeZone, "UTC");
  assert.match(displayed(first.render()), /00:09/);
  assert.deepEqual(readLabel(first.render()), reference);
  const copyTrigger = await first.activateCopy();
  assert.deepEqual(first.writes, [[expiry.toISOString(), copyTrigger]]);

  first.timeZoneCheckbox().onCheckedChange(false);
  assert.equal(first.clockCheckbox().checked, true);
  assert.equal(formats.at(-1).timeZone, undefined);
  assert.equal(formats.at(-1).hourCycle, "h23");
  assert.equal(stored.get(clockKey), "24");
  assert.equal(mount(expiry, true, stored).clockCheckbox().checked, true);

  second.storageChanged(clockKey, {});
  second.storageChanged(zoneKey);
  assert.equal(second.clockCheckbox().checked, false);
  second.storageChanged(clockKey);
  assert.equal(second.clockCheckbox().checked, true);
  stored.set(clockKey, "unknown");
  second.storageChanged(clockKey);
  assert.equal(second.clockCheckbox().checked, false);
  first.clockCheckbox().onCheckedChange(false);
  assert.equal(stored.get(clockKey), "locale");
  assert.equal(first.clockCheckbox().checked, false);
});

test("the 24-hour choice survives menu reopen when its storage write fails", () => {
  const expiry = new Date(start + 5 * minute);
  const stored = new Map();
  const label = mount(expiry, true, stored);
  label.blockClockWrite();
  label.clockCheckbox().onCheckedChange(true);
  assert.equal(label.clockCheckbox().checked, true);
  assert.equal(stored.has(clockKey), false);
  label.reopen();
  assert.equal(label.clockCheckbox().checked, true);
  stored.clear();
  label.storageChanged(null);
  assert.equal(label.clockCheckbox().checked, false);

  label.unmount();
  stored.set(clockKey, "24");
  label.storageChanged(clockKey);
  assert.equal(label.clockCheckbox().checked, false);
});

test("countdown-only mode omits the timestamp and its copy action while preserving countdown and reminder choices", async () => {
  const expiry = new Date(start + 5 * minute);
  const stored = new Map([
    [zoneKey, "utc"],
    [clockKey, "24"],
    [reminderKey, "15"],
  ]);
  const first = mount(expiry, true, stored);
  const second = mount(expiry, true, stored);
  const preference = first.countdownOnlyCheckbox();
  const earlierCopy = first.copyAction();
  assert.equal(preference.checked, false);
  const selection = new Event("menu.itemSelect", { cancelable: true });
  preference.onSelect(selection);
  assert.equal(selection.defaultPrevented, true);

  preference.onCheckedChange(true);
  assert.equal(stored.get(countdownOnlyKey), "true");
  assert.deepEqual(readLabel(first.render()), { exact: null, remaining: "5 minutes left" });
  assert.equal(first.copyAction(), undefined);
  assert.equal(first.timeZoneCheckbox(), undefined);
  assert.equal(first.clockCheckbox(), undefined);
  assert.equal(readReminderSummary(first), "15 minutes before");
  first.advance(30_001);
  assert.deepEqual(readLabel(first.render()), { exact: null, remaining: "4 minutes left" });

  earlierCopy.onSelect(new Event("menu.itemSelect", { cancelable: true }));
  await setImmediate();
  assert.deepEqual(first.writes, []);

  second.storageChanged(countdownOnlyKey, {});
  assert.equal(second.countdownOnlyCheckbox().checked, false);
  second.storageChanged(countdownOnlyKey);
  assert.equal(second.countdownOnlyCheckbox().checked, true);
  first.reopen();
  assert.equal(first.countdownOnlyCheckbox().checked, true);
  assert.equal(readLabel(first.render()).exact, null);

  first.countdownOnlyCheckbox().onCheckedChange(false);
  assert.equal(stored.get(countdownOnlyKey), "false");
  assert.equal(readLabel(first.render()).exact, expiry.toISOString());
  assert.equal(first.timeZoneCheckbox().checked, true);
  assert.equal(first.clockCheckbox().checked, true);
  assert.equal(stored.get(reminderKey), "15");
  await first.activateCopy();
  assert.equal(first.writes[0][0], expiry.toISOString());
  second.pageShow();
  assert.equal(second.countdownOnlyCheckbox().checked, false);
});

test("countdown-only mode remains in the same tab when storage writes are blocked", () => {
  const expiry = new Date(start + 5 * minute);
  const stored = new Map([[countdownOnlyKey, "unexpected"]]);
  const label = mount(expiry, true, stored);
  assert.equal(label.countdownOnlyCheckbox().checked, false);
  label.blockCountdownOnlyWrite();
  label.countdownOnlyCheckbox().onCheckedChange(true);
  assert.equal(stored.get(countdownOnlyKey), "unexpected");
  label.reopen();
  assert.equal(readLabel(label.render()).exact, null);
  label.storageChanged(clockKey);
  assert.equal(readLabel(label.render()).exact, null);
  stored.clear();
  label.storageChanged(null);
  assert.equal(readLabel(label.render()).exact, expiry.toISOString());
});

test("keyboard-accessible time controls describe only the displayed sign-in values", () => {
  const expiry = new Date(start + 5 * minute);
  const label = mount(expiry);
  const details = () => findExpiryLabel(label.render()).props.children;
  const [, exact, remaining] = details();
  assert.ok(exact.props.id && remaining.props.id && exact.props.id !== remaining.props.id);
  assert.equal(label.countdownOnlyCheckbox()["aria-describedby"], `${exact.props.id} ${remaining.props.id}`);
  assert.equal(label.remainingCopyAction()["aria-describedby"], remaining.props.id);
  assert.equal(remaining.props["aria-live"], undefined);
  assert.equal(remaining.props.role, undefined);

  label.countdownOnlyCheckbox().onCheckedChange(true);
  const [, hiddenExact, stillRemaining] = details();
  assert.equal(hiddenExact, null);
  assert.equal(stillRemaining.props.id, remaining.props.id);
  assert.equal(label.countdownOnlyCheckbox()["aria-describedby"], remaining.props.id);
  assert.equal(label.remainingCopyAction()["aria-describedby"], remaining.props.id);

  label.hideTimeCheckbox().onCheckedChange(true);
  assert.equal(findExpiryLabel(label.render()), undefined);
  assert.equal(label.countdownOnlyCheckbox(), undefined);
  assert.equal(label.remainingCopyAction(), undefined);
});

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

test("remaining time copy samples the clock at activation without exposing the timestamp in countdown-only mode", async () => {
  const expiry = new Date(start + 5 * minute);
  const stored = new Map([
    [countdownOnlyKey, "true"],
    [zoneKey, "utc"],
    [clockKey, "24"],
    [reminderKey, "15"],
  ]);
  const label = mount(expiry, true, stored);
  assert.equal(readLabel(label.render()).exact, null);
  assert.equal(label.copyAction(), undefined);

  label.visibility("hidden");
  label.advance(4 * minute + 46_500);
  assert.equal(readLabel(label.render()).remaining, "5 minutes left");
  const trigger = await label.activateCopy("Copy remaining sign-in time");
  assert.deepEqual(label.writes, [["14 seconds left", trigger]]);
  assert.deepEqual(label.feedback, [["success", "Remaining sign-in time copied."]]);
  assert.equal(label.refreshAt(), undefined);

  label.advance(13_500);
  const expiredTrigger = await label.activateCopy("Copy remaining sign-in time");
  assert.deepEqual(label.writes[1], ["Expired", expiredTrigger]);
  assert.equal(stored.get(countdownOnlyKey), "true");
  assert.equal(stored.get(reminderKey), "15");
});

test("remaining time copy rejects a replaced session and reports a failed clipboard write", async () => {
  const expiry = new Date(start + 5 * minute);
  const replaced = mount(expiry);
  replaced.replace(new Date(start + 15 * minute), false);
  await replaced.activateCopy("Copy remaining sign-in time");
  assert.deepEqual(replaced.writes, []);
  assert.deepEqual(replaced.feedback, [["error", "Could not copy remaining sign-in time."]]);

  const clipboardBlocked = mount(expiry, false);
  const trigger = await clipboardBlocked.activateCopy("Copy remaining sign-in time");
  assert.deepEqual(clipboardBlocked.writes, [["5 minutes left", trigger]]);
  assert.deepEqual(clipboardBlocked.feedback, [["error", "Could not copy remaining sign-in time."]]);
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
