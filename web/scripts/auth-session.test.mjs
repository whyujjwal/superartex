import { Children, isValidElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const key = "superartex_token";
function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const compiled = compile("../src/lib/auth.ts");
const currentUserHook = compile("../src/hooks/use-current-user.ts");
const hideAccountDetailsHook = compile("../src/hooks/use-hide-account-details.ts");
const accountSwitcher = compile("../src/app/(main)/_components/sidebar/account-switcher.tsx");
const signOutDialog = compile("../src/app/(main)/_components/sidebar/sign-out-dialog.tsx");

function createSession(mock = false, protocol = "http:") {
  const exports = {};
  const values = new Map([[key, "previous-token"]]);
  const listeners = new Set();
  const cookieWrites = [];
  let removals = 0;
  let readsBlocked = false;
  let removalsBlocked = false;
  const localStorage = {
    getItem(name) {
      if (readsBlocked) throw new Error("synthetic account storage unavailable");
      return values.get(name) ?? null;
    },
    setItem: (name, value) => values.set(name, value),
    removeItem(name) {
      if (removalsBlocked) throw new Error("synthetic account storage unavailable");
      removals++;
      values.delete(name);
    },
  };
  runInNewContext(compiled, {
    exports,
    atob,
    localStorage,
    window: {
      location: { protocol },
      localStorage,
      addEventListener(type, listener) {
        if (type === "storage") listeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "storage") listeners.delete(listener);
      },
    },
    document: {
      set cookie(value) {
        cookieWrites.push(value);
      },
    },
    process: { env: { NEXT_PUBLIC_MOCK: mock ? "1" : "0" } },
  });
  return {
    auth: exports.auth,
    values,
    cookieWrites,
    blockReads(blocked) {
      readsBlocked = blocked;
    },
    blockRemovals(blocked) {
      removalsBlocked = blocked;
    },
    emit(event) {
      for (const listener of listeners) listener({ storageArea: localStorage, ...event });
    },
    get removals() {
      return removals;
    },
  };
}

for (const [protocol, secure] of [
  ["http:", ""],
  ["https:", "; Secure"],
]) {
  test(`signing in and out writes the expected cookie on ${protocol}`, () => {
    const session = createSession(false, protocol);
    session.auth.setToken("new/session");
    assert.equal(session.auth.getToken(), "new/session");
    session.auth.clearToken();
    assert.equal(session.auth.getToken(), null);
    assert.deepEqual(session.cookieWrites, [
      `${key}=new%2Fsession; path=/; max-age=604800; SameSite=Lax${secure}`,
      `${key}=; path=/; max-age=0${secure}`,
    ]);
  });

  test(`cross-tab sign-out on ${protocol} clears the cookie without writing to localStorage`, () => {
    const session = createSession(false, protocol);
    let signOuts = 0;
    session.auth.onCrossTabSignOut(() => signOuts++);

    session.values.delete(key);
    session.emit({ key, oldValue: "previous-token", newValue: null });
    session.emit({ key: null, newValue: null });

    assert.equal(signOuts, 1);
    assert.deepEqual(session.cookieWrites, [`${key}=; path=/; max-age=0${secure}`]);
    assert.equal(session.removals, 0);
  });
}

test("only auth removal from localStorage signs out and a replacement token wins over stale events", () => {
  const session = createSession();
  let signOuts = 0;
  session.auth.onCrossTabSignOut(() => signOuts++);

  session.values.set(key, "new-token");
  session.emit({ key, oldValue: "previous-token", newValue: null });
  session.emit({ key, oldValue: "previous-token", newValue: "new-token" });
  assert.equal(session.auth.getToken(), "new-token");
  assert.equal(signOuts, 0);

  session.values.delete(key);
  session.emit({ key: "appearance", newValue: null });
  session.emit({ key, newValue: null, storageArea: {} });
  assert.equal(signOuts, 0);
  assert.deepEqual(session.cookieWrites, []);

  session.emit({ key: null, oldValue: null, newValue: null });
  assert.equal(signOuts, 1);
});

test("mock sessions stay signed in when the stored token disappears", () => {
  const session = createSession(true);
  let signOuts = 0;
  session.auth.onCrossTabSignOut(() => signOuts++);

  session.values.delete(key);
  session.emit({ key, oldValue: "previous-token", newValue: null });

  assert.equal(session.auth.getToken(), "mock-demo");
  assert.equal(signOuts, 0);
  assert.deepEqual(session.cookieWrites, []);
});

test("a sign-out listener can be removed when the protected layout unmounts", () => {
  const session = createSession();
  const unsubscribe = session.auth.onCrossTabSignOut(() => assert.fail("listener was still active"));

  unsubscribe();
  session.values.delete(key);
  session.emit({ key, oldValue: "previous-token", newValue: null });

  assert.deepEqual(session.cookieWrites, []);
});

function tokenWithClaims(claims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`;
}

test("the displayed account reads the latest cross-tab session and releases its listener", () => {
  const session = createSession();
  const exports = {};
  let state;
  let started = false;
  let cleanup;
  const imports = {
    react: {
      useState(initial) {
        state ??= initial;
        return [state, (value) => (state = value)];
      },
      useEffect(effect) {
        if (started) return;
        started = true;
        cleanup = effect();
      },
    },
    "@/lib/auth": { auth: session.auth },
  };
  runInNewContext(currentUserHook, { exports, require: (name) => imports[name] });
  session.values.set(key, tokenWithClaims({ sub: "First Account" }));
  session.blockReads(true);
  assert.equal(exports.useCurrentUser().name, "SUPERARTEX");
  session.blockReads(false);
  session.emit({ key });
  assert.equal(exports.useCurrentUser().name, "First Account");

  const replacement = tokenWithClaims({ sub: "Replacement Account" });
  session.values.set(key, replacement);
  session.emit({ key: "appearance" });
  assert.equal(exports.useCurrentUser().name, "First Account");
  session.emit({ key, newValue: "stale-event-payload" });
  assert.equal(exports.useCurrentUser().name, "Replacement Account");

  session.blockReads(true);
  session.emit({ key });
  assert.equal(exports.useCurrentUser().name, "SUPERARTEX");
  session.blockReads(false);
  session.values.set(key, tokenWithClaims({ sub: " \t " }));
  session.emit({ key });
  assert.equal(exports.useCurrentUser().name, "SUPERARTEX");
  assert.equal(session.auth.getCurrentUser().name, " \t ");

  session.values.set(key, "invalid-fixture-session");
  session.emit({ key });
  assert.equal(exports.useCurrentUser().name, "SUPERARTEX");
  cleanup();
  session.values.set(key, replacement);
  session.emit({ key });
  assert.equal(exports.useCurrentUser().name, "SUPERARTEX");
  assert.equal(session.removals, 0);
  assert.deepEqual(session.cookieWrites, []);
});

function findElement(element, matches) {
  if (!isValidElement(element)) return undefined;
  if (matches(element)) return element;
  for (const child of Children.toArray(element.props.children)) {
    const found = findElement(child, matches);
    if (found) return found;
  }
}

test("the account menu keeps its selection by ID and displays the latest details for that ID", () => {
  const exports = {};
  let selection;
  let savedHidden = false;
  let temporarilyHidden = false;
  let saveFailed = false;
  const retrySaving = () => undefined;
  let signOutPromptOpened = false;
  const imports = {
    react: {
      useState(initial) {
        selection ??= initial;
        return [selection, (next) => (selection = next)];
      },
    },
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": { Check: "svg", KeyRound: "svg", LogOut: "svg", UserRound: "svg" },
    "@/components/ui/avatar": { Avatar: "span", AvatarFallback: "strong", AvatarImage: "img" },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/dropdown-menu": {
      DropdownMenu: "div",
      DropdownMenuCheckboxItem: "menuitemcheckbox",
      DropdownMenuContent: "div",
      DropdownMenuItem: "menuitem",
      DropdownMenuSeparator: "hr",
      DropdownMenuTrigger: "div",
    },
    "@/hooks/use-hide-account-details": {
      useHideAccountDetails: () => ({
        hidden: savedHidden || temporarilyHidden,
        savedHidden,
        temporarilyHidden,
        saveFailed,
        retrySaving,
        setSavedHidden: (hidden) => (savedHidden = hidden),
        setHiddenUntilReload: (hidden) => (temporarilyHidden = hidden),
      }),
    },
    "@/lib/auth": { auth: { clearToken: () => assert.fail("selecting a display account must not clear the session") } },
    "@/lib/utils": {
      cn: (...classes) => classes.filter(Boolean).join(" "),
      getInitials: (name) =>
        name
          .split(" ")
          .map((word) => word[0])
          .join(""),
    },
    "./change-password-dialog": { ChangePasswordDialog: "dialog", useChangePasswordDialog: () => ({}) },
    "./session-expiry-label": { SessionExpiryLabel: "span" },
    "./sign-out-dialog": {
      SignOutDialog: "alertdialog",
      useSignOutDialog: () => ({
        openFromMenu: () => {
          signOutPromptOpened = true;
        },
      }),
    },
  };
  runInNewContext(accountSwitcher, { exports, require: (name) => imports[name] });
  const render = (users) => exports.AccountSwitcher({ users });
  const trigger = (view) => findElement(view, (element) => element.props["aria-label"] === "Account menu");
  const row = (view, name) =>
    findElement(
      view,
      (element) => element.type === "menuitem" && findElement(element, (child) => child.props.children === name),
    );
  const account = (id, name) => ({ id, name, email: "", avatar: "", role: "operator" });
  const first = account("1", "First Account");
  const second = account("2", "Second Account");
  const initial = render([first, second]);
  const signOut = findElement(
    initial,
    (element) => element.type === "menuitem" && Children.toArray(element.props.children).includes("Sign out"),
  );
  assert.equal(signOut.props.onClick, undefined);
  signOut.props.onSelect();
  assert.equal(signOutPromptOpened, true);
  const updatedFirst = account("1", "Updated First");
  const updatedTrigger = trigger(render([updatedFirst, second]));
  assert.equal(updatedTrigger.props.title, updatedFirst.name);
  assert.equal(findElement(updatedTrigger, (element) => element.type === "strong").props.children, "UF");

  row(initial, second.name).props.onClick();
  const updatedSecond = account("2", "Updated Second");
  const next = render([updatedFirst, updatedSecond]);
  assert.equal(trigger(next).props.title, updatedSecond.name);
  assert.equal(row(next, updatedSecond.name).props["aria-current"], "true");
  assert.equal(row(next, updatedFirst.name).props["aria-current"], undefined);

  const toggle = (view, label) =>
    findElement(view, (element) => element.type === "menuitemcheckbox" && element.props.children === label);
  const savedToggle = (view) => toggle(view, "Hide account details in menus");
  const temporaryToggle = (view) => toggle(view, "Hide account details until reload");
  temporaryToggle(next).props.onCheckedChange(true);
  const masked = render([
    { ...updatedFirst, avatar: "/fixture-first-avatar.png" },
    { ...updatedSecond, avatar: "/fixture-second-avatar.png" },
  ]);
  assert.equal(trigger(masked).props.title, "Account menu");
  assert.equal(row(masked, updatedSecond.name), undefined);
  assert.equal(row(masked, "Account 2").props["aria-current"], "true");
  assert.equal(
    findElement(masked, (element) => element.type === "img" || element.props.children === "operator"),
    undefined,
  );
  assert.equal(temporaryToggle(masked).props.checked, true);
  assert.equal(savedToggle(masked).props.checked, false);

  savedToggle(masked).props.onCheckedChange(true);
  const fullyMasked = render([updatedFirst, updatedSecond]);
  assert.equal(savedToggle(fullyMasked).props.checked, true);
  assert.equal(temporaryToggle(fullyMasked).props.checked, true);
  temporaryToggle(fullyMasked).props.onCheckedChange(false);
  const stillMasked = render([updatedFirst, updatedSecond]);
  assert.equal(trigger(stillMasked).props.title, "Account menu");
  assert.equal(temporaryToggle(stillMasked).props.checked, false);
  savedToggle(stillMasked).props.onCheckedChange(false);
  assert.equal(trigger(render([updatedFirst, updatedSecond])).props.title, updatedSecond.name);

  saveFailed = true;
  const unsavedPrivacy = render([updatedFirst]);
  assert.equal(savedToggle(unsavedPrivacy).props["aria-description"], "This change applies in this tab until reload.");
  const retry = findElement(unsavedPrivacy, (element) => element.props.children === "Retry saving account privacy");
  assert.equal(retry.props.onSelect, retrySaving);
  saveFailed = false;
  assert.equal(
    findElement(render([updatedFirst]), (element) => element.props.children === "Retry saving account privacy"),
    undefined,
  );

  assert.equal(trigger(render([updatedFirst])).props.title, updatedFirst.name);
  assert.equal(render([]), null);
});

test("saved account privacy syncs across tabs and temporary privacy performs no storage writes", () => {
  const setting = "superartex-hide-account-details";
  const values = new Map([[setting, "true"]]);
  const events = new EventTarget();
  const exports = {};
  const snapshots = [];
  const cleanups = [];
  const feedback = [];
  const localStorage = {
    setItem(name, value) {
      values.set(name, value);
    },
  };
  const originalSetItem = localStorage.setItem;
  const imports = {
    react: {
      useCallback: (callback) => callback,
      useRef: (current) => ({ current }),
      useSyncExternalStore(subscribe, getSnapshot, serverSnapshot) {
        assert.equal(serverSnapshot(), false);
        const index = cleanups.length;
        const refresh = () => (snapshots[index] = getSnapshot());
        cleanups.push(subscribe(refresh));
        return refresh();
      },
    },
    sonner: {
      toast: {
        warning: (message) => feedback.push(["warning", message]),
        success: (message) => feedback.push(["success", message]),
        dismiss: () => feedback.push(["dismiss"]),
      },
    },
    "@/lib/local-storage.client": { getLocalStorageValue: (name) => values.get(name) ?? null },
  };
  runInNewContext(hideAccountDetailsHook, {
    exports,
    require: (name) => imports[name],
    Event,
    window: Object.assign(events, { localStorage }),
  });
  const initial = exports.useHideAccountDetails();
  const { setSavedHidden, setHiddenUntilReload } = initial;
  assert.equal(initial.hidden, true);
  assert.equal(initial.savedHidden, true);
  assert.equal(initial.temporarilyHidden, false);
  assert.equal(initial.saveFailed, false);
  setHiddenUntilReload(true);
  assert.deepEqual([...values], [[setting, "true"]]);
  assert.deepEqual(snapshots, [true, true, false]);

  assert.equal(setSavedHidden(false), true);
  assert.equal(values.get(setting), "false");
  assert.deepEqual(snapshots, [false, true, false]);

  localStorage.setItem = () => {
    throw new Error("synthetic storage write failure");
  };
  assert.equal(setSavedHidden(true), false);
  assert.equal(values.get(setting), "false");
  assert.deepEqual(snapshots, [true, true, true]);
  assert.deepEqual(feedback, [["warning", "Account privacy changed until this tab reloads."]]);

  const focusCalls = [];
  const retryNode = { ownerDocument: {} };
  retryNode.ownerDocument.activeElement = retryNode;
  initial.savedPrivacyRef.current = { focus: (options) => focusCalls.push(options) };
  initial.retryControlRef(retryNode);
  const storageChange = (key, storageArea = localStorage) =>
    events.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea }));
  storageChange(setting, {});
  assert.deepEqual(snapshots, [true, true, true]);
  storageChange("unrelated");
  assert.deepEqual(snapshots, [true, true, true]);
  storageChange(setting);
  initial.retryControlRef(null);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);
  assert.deepEqual(snapshots, [false, true, false]);
  values.set(setting, "true");
  events.dispatchEvent(new Event("pageshow"));
  assert.deepEqual(snapshots, [true, true, false]);
  assert.deepEqual(feedback.at(-1), ["dismiss"]);
  assert.equal(setSavedHidden(false), false);
  assert.equal(values.get(setting), "true");
  assert.deepEqual(snapshots, [false, true, true]);
  localStorage.setItem = originalSetItem;
  initial.retryControlRef(retryNode);
  const select = new Event("select", { cancelable: true });
  initial.retrySaving(select);
  initial.retryControlRef(null);
  assert.equal(select.defaultPrevented, false);
  assert.equal(focusCalls.length, 1);
  assert.equal(values.get(setting), "false");
  assert.deepEqual(snapshots, [false, true, false]);
  assert.deepEqual(feedback.at(-1), ["success", "Account privacy saved."]);
  values.clear();
  storageChange(null);
  assert.deepEqual(snapshots, [false, true, false]);
  setHiddenUntilReload(false);
  assert.deepEqual(snapshots, [false, false, false]);
  assert.equal(values.size, 0);
  for (const cleanup of cleanups) cleanup();
  values.set(setting, "true");
  storageChange(setting);
  assert.deepEqual(snapshots, [false, false, false]);
});

test("sign-out restores focus on cancel and allows retry after the browser blocks session removal", () => {
  const exports = {};
  const session = createSession();
  const location = { href: "/function/tasks" };
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const trigger = {
    isConnected: true,
    ownerDocument,
    focus() {
      ownerDocument.activeElement = this;
    },
  };
  const confirmed = { current: false };
  let failed = false;
  session.blockRemovals(true);
  const imports = {
    react: {
      useId: () => "fixture-sign-out-error",
      useRef: () => confirmed,
      useState: () => [failed, (next) => (failed = next)],
    },
    "react/jsx-runtime": jsxRuntime,
    "@/components/ui/alert-dialog": {
      AlertDialog: "dialog",
      AlertDialogAction: "button",
      AlertDialogCancel: "button",
      AlertDialogContent: "section",
      AlertDialogDescription: "p",
      AlertDialogFooter: "footer",
      AlertDialogHeader: "header",
      AlertDialogTitle: "h2",
    },
    "@/lib/auth": { auth: session.auth },
  };
  runInNewContext(signOutDialog, { exports, require: (name) => imports[name], window: { location } });

  const render = () => exports.SignOutDialog({ open: true, returnFocusRef: { current: trigger } });
  const content = findElement(render(), (element) => element.type === "section");
  const button = (label) =>
    findElement(render(), (element) => element.type === "button" && element.props.children === label).props;
  const click = (label) => {
    const event = new Event("click", { cancelable: true });
    button(label).onClick(event);
    return event;
  };
  assert.equal(session.removals, 0);
  const close = new Event("close", { cancelable: true });
  content.props.onCloseAutoFocus(close);
  assert.equal(close.defaultPrevented, true);
  assert.equal(ownerDocument.activeElement, trigger);
  assert.equal(session.removals, 0);
  assert.equal(location.href, "/function/tasks");

  content.props.onOpenAutoFocus();
  ownerDocument.activeElement = body;
  assert.equal(click("Sign out").defaultPrevented, true);
  assert.equal(session.removals, 0);
  assert.equal(location.href, "/function/tasks");
  const feedback = findElement(render(), (element) => element.props.role === "alert").props;
  assert.equal(feedback.children, "Could not complete sign-out. Try again.");
  assert.equal(button("Retry sign-out")["aria-describedby"], feedback.id);
  assert.equal(click("Retry sign-out").defaultPrevented, true);
  assert.equal(session.removals, 0);
  assert.equal(session.auth.getToken(), "previous-token");
  assert.deepEqual(session.cookieWrites, []);
  session.blockRemovals(false);
  assert.equal(click("Retry sign-out").defaultPrevented, false);
  click("Retry sign-out");
  content.props.onCloseAutoFocus(new Event("close", { cancelable: true }));
  assert.equal(session.removals, 1);
  assert.equal(session.values.get(key), undefined);
  assert.equal(location.href, "/login");
  assert.equal(ownerDocument.activeElement, body);
});

test("session expiry reads the current token's numeric timestamp without changing session state", () => {
  const session = createSession();
  const previousToken = tokenWithClaims({ sub: "SUPERARTEX", exp: 1700000000 });
  session.values.set(key, previousToken);

  assert.equal(session.auth.getSessionExpiry()?.toISOString(), "2023-11-14T22:13:20.000Z");
  assert.equal(session.auth.getCurrentUser()?.name, "SUPERARTEX");
  assert.equal(session.auth.getToken(), previousToken);

  const nextToken = tokenWithClaims({ exp: 1800000000 });
  session.values.set(key, nextToken);
  assert.equal(session.auth.getSessionExpiry()?.toISOString(), "2027-01-15T08:00:00.000Z");
  assert.equal(session.auth.getToken(), nextToken);
  assert.equal(session.removals, 0);
  assert.deepEqual(session.cookieWrites, []);
});

test("session expiry is omitted when the token or its expiry is unavailable or invalid", () => {
  const session = createSession(true);
  session.values.delete(key);
  assert.equal(session.auth.getSessionExpiry(), null);

  for (const token of [
    "not-a-jwt",
    "header.bad-base64!.fixture",
    tokenWithClaims({ exp: 1800000000 }).replace(/fixture$/, ""),
    tokenWithClaims({ sub: "SUPERARTEX" }),
    tokenWithClaims({ exp: "1800000000" }),
    tokenWithClaims({ exp: 1e20 }),
    tokenWithClaims(null),
  ]) {
    session.values.set(key, token);
    assert.equal(session.auth.getSessionExpiry(), null);
  }
});
