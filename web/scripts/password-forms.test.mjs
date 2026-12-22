import { Children, isValidElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    fileName: path,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

const changePasswordForm = compile("../src/app/(main)/_components/sidebar/change-password-dialog.tsx");
const loginForm = compile("../src/app/(auth)/login/page.tsx");
const setupForm = compile("../src/app/(auth)/setup/page.tsx");
const passwordInputCode = compile("../src/components/ui/password-input.tsx");
const newPasswordCode = compile("../src/lib/new-password.ts");
const authErrors = {};
runInNewContext(compile("../src/lib/api.ts"), { exports: authErrors, require: () => ({}) });

function findElement(element, matches) {
  if (!isValidElement(element)) return undefined;
  if (matches(element)) return element;
  for (const child of Children.toArray(element.props.children)) {
    const found = findElement(child, matches);
    if (found) return found;
  }
}

function fixture({
  setup = false,
  login = false,
  authStatus = async () => ({ initialized: false }),
  changePassword = async () => undefined,
  returnFocusRef = { current: null },
  signIn = async () => ({ token: "issued-session" }),
  initializePassword = async () => ({ token: "issued-session" }),
  copyText = async () => false,
  crypto,
  localPreferences = new Map(),
  printBrowser,
  termsHighlights,
} = {}) {
  const exports = {};
  const passwordInput = {};
  const newPassword = {};
  runInNewContext(newPasswordCode, { exports: newPassword, TextEncoder, crypto });
  const state = [];
  const calls = [];
  const openChanges = [];
  const sessionTokens = [];
  const redirects = [];
  const toasts = [];
  const noop = () => undefined;
  let nextState = 0;
  let nextEffect = 0;
  let open = true;
  const passiveEffects = [];
  const intervals = new Set();
  const resizeObservers = new Set();
  let now = 0;
  let layoutOpen;
  let layoutCleanup;
  const focusListeners = new Set();
  const body = {};
  const browserWindow = printBrowser?.window ?? new EventTarget();
  const document = {
    body,
    activeElement: body,
    hasFocus: () => true,
    addEventListener(event, listener) {
      if (event === "focusin") focusListeners.add(listener);
    },
    removeEventListener(event, listener) {
      if (event === "focusin") focusListeners.delete(listener);
    },
    ...printBrowser?.document,
  };
  const router = { replace: (path) => redirects.push(path) };
  const imports = {
    react: {
      useState(initial) {
        const index = nextState++;
        state[index] ??= initial;
        return [state[index], (next) => (state[index] = typeof next === "function" ? next(state[index]) : next)];
      },
      useEffect(effect, dependencies) {
        const index = nextEffect++;
        const previous = passiveEffects[index];
        if (previous && dependencies.every((value, index) => value === previous.dependencies[index])) return;
        previous?.cleanup?.();
        passiveEffects[index] = { dependencies, cleanup: effect() };
      },
      useCallback: (callback) => callback,
      useMemo: (calculate) => calculate(),
      useRef(initial) {
        const index = nextState++;
        state[index] ??= { current: initial };
        return state[index];
      },
      useLayoutEffect(effect, [nextOpen]) {
        if (layoutOpen === nextOpen) return;
        layoutCleanup?.();
        layoutOpen = nextOpen;
        layoutCleanup = effect();
      },
    },
    "react/jsx-runtime": jsxRuntime,
    "react-dom": { flushSync: (callback) => callback() },
    "next/navigation": { useRouter: () => router },
    "lucide-react": {
      AlertTriangle: "svg",
      ArrowRight: "svg",
      ChevronDown: "svg",
      ChevronLeft: "svg",
      ChevronRight: "svg",
      ChevronUp: "svg",
      Copy: "svg",
      Download: "svg",
      Eye: "svg",
      EyeOff: "svg",
      Printer: "svg",
      ShieldCheck: "svg",
      Undo2: "svg",
      XIcon: "svg",
    },
    sonner: { toast: { success: (message) => toasts.push(message), error: (message) => toasts.push(message) } },
    "@/components/theme-switcher": { ThemeSwitcher: "button" },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/checkbox": { Checkbox: "input" },
    "@/components/ui/input": { Input: "input" },
    "@/components/ui/dialog": {
      Dialog: "div",
      DialogClose: "button",
      DialogContent: "div",
      DialogDescription: "p",
      DialogFooter: "footer",
      DialogHeader: "header",
      DialogTitle: "h2",
    },
    "@/components/ui/label": { Label: "label" },
    "@/components/ui/native-select": { NativeSelect: "select", NativeSelectOption: "option" },
    "@/components/ui/password-input": passwordInput,
    "@/lib/api": {
      LoginError: authErrors.LoginError,
      InvalidSetupTokenError: authErrors.InvalidSetupTokenError,
      api: {
        authStatus,
        async login(...args) {
          calls.push(args);
          return signIn();
        },
        async changePassword(...args) {
          calls.push(args);
          await changePassword();
        },
        async initPassword(...args) {
          calls.push(args);
          return initializePassword();
        },
      },
    },
    "@/lib/auth": { auth: { getToken: () => null, setToken: (token) => sessionTokens.push(token) } },
    "@/lib/local-storage.client": {
      getLocalStorageValue: (key) => localPreferences.get(key) ?? null,
      setLocalStorageValue: (key, value) => localPreferences.set(key, value),
    },
    "@/lib/new-password": newPassword,
    "@/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" "), copyText },
    "../auth.module.css": { default: {} },
  };
  runInNewContext(passwordInputCode, {
    exports: passwordInput,
    require: (name) => imports[name],
    document: { addEventListener: noop, removeEventListener: noop },
    window: { addEventListener: noop, removeEventListener: noop },
    performance: { now: () => now },
    setTimeout: noop,
    clearTimeout: noop,
  });
  runInNewContext(setup ? setupForm : login ? loginForm : changePasswordForm, {
    exports,
    document,
    window: browserWindow,
    CSS: termsHighlights && { highlights: termsHighlights },
    Highlight: class extends Set {
      constructor(...ranges) {
        super(ranges);
      }
    },
    TextEncoder,
    Error,
    NodeFilter: { SHOW_TEXT: 4 },
    Date: { now: () => now },
    ResizeObserver: class {
      constructor(update) {
        this.update = update;
      }

      observe() {
        resizeObservers.add(this.update);
      }

      disconnect() {
        resizeObservers.delete(this.update);
      }
    },
    setInterval(callback) {
      intervals.add(callback);
      return callback;
    },
    clearInterval: (callback) => intervals.delete(callback),
    require: (name) => imports[name],
  });

  function render() {
    nextState = 0;
    nextEffect = 0;
    return setup || login
      ? exports.default()
      : exports.ChangePasswordDialog({ open, onOpenChange: (next) => openChanges.push(next), returnFocusRef });
  }

  const getProps = (matches) => findElement(render(), matches).props;
  const byId = (id) => getProps((element) => element.props.id === id);
  return {
    render,
    byId,
    document,
    reconnect: () => browserWindow.dispatchEvent(new Event("online")),
    setOpen(next) {
      open = next;
      render();
    },
    alert: () => findElement(render(), (element) => element.props.role === "alert")?.props,
    statusRetry: () => findElement(render(), (element) => element.props.children === "Retry status check")?.props,
    submitButton: () => getProps((element) => element.props.type === "submit"),
    passwordField(id) {
      const field = findElement(render(), (element) => element.props.id === id);
      assert.equal(field.type, passwordInput.PasswordInput, `${id} should use the shared masked input`);
      return field.type(field.props);
    },
    input: (id, value) => byId(id).onChange({ target: { value } }),
    submitDisabled: () => getProps((element) => element.props.type === "submit").disabled,
    submit: () =>
      getProps((element) => element.type === "form").onSubmit({
        preventDefault: noop,
        currentTarget: { ownerDocument: document, contains: () => false },
      }),
    focus(element = body) {
      document.activeElement = element;
      for (const listener of focusListeners) listener({ target: element });
    },
    advance(milliseconds) {
      now += milliseconds;
      for (const callback of [...intervals]) callback();
    },
    resize() {
      for (const update of resizeObservers) update();
    },
    unmount() {
      for (const { cleanup } of passiveEffects) cleanup?.();
    },
    intervals,
    calls,
    openChanges,
    sessionTokens,
    redirects,
    toasts,
  };
}

const passwordLengthCases = [
  ["😀".repeat(10), true, "Add 2 more characters.", "New password is too short."],
  ["😀".repeat(11), true, "Add 1 more character.", "New password is too short."],
  ["😀".repeat(12), false, "Length requirements met.", "Length requirements met."],
  ["😀".repeat(18), false, "Length requirements met.", "Length requirements met."],
  [`${"😀".repeat(18)}a`, true, "New password is 1 UTF-8 byte over the limit.", "New password is too long."],
  ["😀".repeat(19), true, "New password is 4 UTF-8 bytes over the limit.", "New password is too long."],
];

function assertLengthFeedback(form, id, detail, announcement) {
  const feedback = form.byId(id);
  assert.equal(feedback.children, detail);
  assert.equal(feedback.role, undefined);
  const status = findElement(
    form.render(),
    (element) => element.props.role === "status" && element.props.className === "sr-only",
  );
  assert.equal(status?.props.children, announcement);
}

for (const setup of [true, false]) {
  const description = setup ? "setup" : "change password";
  const fieldId = setup ? "password" : "cp-new";
  const confirmationId = setup ? "confirm" : "cp-confirm";
  const verifierId = setup ? "setup-token" : "cp-old";

  test(`${description} generates a matching local password and remasks only the two new fields`, async () => {
    const source = [0, 63, 64, 127, 128, 191, 192, 255];
    const form = fixture({
      setup,
      crypto: {
        getRandomValues(bytes) {
          assert.equal(bytes.length, 24);
          for (let index = 0; index < bytes.length; index++) bytes[index] = source[index % source.length];
          return bytes;
        },
      },
    });
    form.render();
    if (setup) await setImmediate();
    form.input(verifierId, "synthetic verifier");
    form.input(fieldId, "manual new password");
    form.input(confirmationId, "manual confirmation");

    const field = (id) => findElement(form.render(), (element) => element.props.id === id);
    const originalKeys = [field(verifierId).key, field(fieldId).key, field(confirmationId).key];
    const generate = findElement(form.render(), (element) => element.props.children === "Generate password");
    assert.ok(generate, "the form should have an explicit generation control");
    assert.equal(generate.props.type, "button");
    let focused = false;
    generate.props.onClick({
      currentTarget: {
        focus: () => {
          focused = true;
        },
      },
    });

    const expected = "A_A_A_A_".repeat(3);
    assert.equal(field(fieldId).props.value, expected);
    assert.equal(field(confirmationId).props.value, expected);
    assert.equal(field(verifierId).props.value, "synthetic verifier");
    assert.equal(field(verifierId).key, originalKeys[0]);
    assert.notEqual(field(fieldId).key, originalKeys[1]);
    assert.notEqual(field(confirmationId).key, originalKeys[2]);
    assert.equal(focused, true);
    const result = findElement(
      form.render(),
      (element) => element.props.children === "Generated and filled both password fields.",
    );
    assert.equal(result?.props.role, "status");
    assert.equal(form.submitDisabled(), false);
    assert.deepEqual(form.calls, []);
    assert.deepEqual(form.sessionTokens, []);
  });

  test(`${description} preserves typed passwords when secure generation is unavailable`, async () => {
    const form = fixture({
      setup,
      crypto: setup
        ? undefined
        : {
            getRandomValues() {
              throw new Error("internal random source detail");
            },
          },
    });
    form.render();
    if (setup) await setImmediate();
    form.input(fieldId, "manual new password");
    form.input(confirmationId, "manual confirmation");
    const generate = findElement(form.render(), (element) => element.props.children === "Generate password");
    assert.ok(generate, "the form should have an explicit generation control");
    generate.props.onClick({ currentTarget: {} });

    assert.equal(form.byId(fieldId).value, "manual new password");
    assert.equal(form.byId(confirmationId).value, "manual confirmation");
    const result = findElement(
      form.render(),
      (element) => element.props.children === "Password generation is unavailable. Enter a password manually.",
    );
    assert.equal(result?.props.role, "status");
    assert.deepEqual(form.calls, []);
  });
}

test("new password guidance applies the server's character and UTF-8 byte limits", () => {
  const dialog = fixture();
  const field = () => dialog.byId("cp-new");
  const descriptions = field()["aria-describedby"].split(" ");
  const hint = Children.toArray(dialog.byId(descriptions[0]).children).join("");
  assert.match(hint, /12 characters.*72 UTF-8 bytes/);
  assert.notEqual(field()["aria-invalid"], true);

  dialog.input("cp-old", "legacy");
  for (const [password, invalid, detail, announcement] of passwordLengthCases) {
    dialog.input("cp-new", password);
    dialog.input("cp-confirm", password);
    assert.equal(Boolean(field()["aria-invalid"]), invalid);
    assert.equal(dialog.submitDisabled(), invalid);
    assertLengthFeedback(dialog, descriptions[1], detail, announcement);
  }
  dialog.submit();
  assert.equal(dialog.calls.length, 0);
});

test("change password rejects an unchanged password inline and accepts a different one", async () => {
  const dialog = fixture();
  const password = "synthetic same password";
  const guidance = "Choose a different password from the current one.";
  dialog.input("cp-old", password);
  dialog.input("cp-new", password);
  dialog.input("cp-confirm", password);

  assert.equal(dialog.byId("cp-old")["aria-invalid"], undefined);
  assert.equal(dialog.byId("cp-new")["aria-invalid"], true);
  assert.equal(dialog.byId("cp-confirm")["aria-invalid"], undefined);
  assert.equal(dialog.byId("cp-confirm-feedback").children, "Passwords match.");
  const [, feedbackId] = dialog.byId("cp-new")["aria-describedby"].split(" ");
  assertLengthFeedback(dialog, feedbackId, guidance, guidance);
  assert.equal(dialog.submitDisabled(), true);
  await dialog.submit();
  assert.deepEqual(dialog.calls, []);

  dialog.input("cp-old", "synthetic current password");
  assert.equal(dialog.byId("cp-new")["aria-invalid"], undefined);
  assertLengthFeedback(dialog, feedbackId, "Length requirements met.", "Length requirements met.");
  dialog.input("cp-old", password);
  dialog.input("cp-new", "synthetic replacement password");
  assert.equal(dialog.byId("cp-new")["aria-invalid"], undefined);
  assert.equal(dialog.byId("cp-confirm")["aria-invalid"], true);
  assert.equal(dialog.submitDisabled(), true);
  dialog.input("cp-confirm", "synthetic replacement password");
  assert.equal(dialog.submitDisabled(), false);
  await dialog.submit();
  assert.deepEqual(dialog.calls, [[password, "synthetic replacement password"]]);
});

test("confirmation feedback clears when passwords match and only two values are submitted", async () => {
  const dialog = fixture();
  const confirmation = () => dialog.byId("cp-confirm");
  const feedback = () => dialog.byId(confirmation()["aria-describedby"]);
  assert.equal(feedback().role, "status");

  dialog.input("cp-old", "legacy");
  dialog.input("cp-new", "a new password");
  dialog.input("cp-confirm", "a wrong password");
  assert.equal(confirmation()["aria-invalid"], true);
  assert.match(feedback().children, /do not match/);
  assert.equal(dialog.submitDisabled(), true);

  dialog.input("cp-confirm", "a new password");
  assert.notEqual(confirmation()["aria-invalid"], true);
  assert.match(feedback().children, /Passwords match/);
  assert.equal(dialog.submitDisabled(), false);
  dialog.submit();
  await setImmediate();
  assert.deepEqual(dialog.calls, [["legacy", "a new password"]]);
  assert.deepEqual(dialog.openChanges, [false]);
});

test("change password can clear just the current password or all fields without submitting", async () => {
  const request = Promise.withResolvers();
  const dialog = fixture({
    changePassword: () => request.promise,
    crypto: { getRandomValues: (bytes) => bytes.fill(0) },
  });
  const button = (label) => findElement(dialog.render(), (element) => element.props.children === label)?.props;
  const clear = () => button("Clear password fields");
  const clearCurrent = () => button("Clear current password");
  const ids = ["cp-old", "cp-new", "cp-confirm"];
  const values = () => ids.map((id) => dialog.byId(id).value);
  const keys = () => ids.map((id) => findElement(dialog.render(), (element) => element.props.id === id).key);
  assert.equal(clear()?.type, "button");
  assert.equal(clear().disabled, true);
  assert.equal(clearCurrent()?.type, "button");
  assert.equal(clearCurrent()["aria-controls"], "cp-old");
  assert.equal(clearCurrent().disabled, true);

  dialog.input("cp-old", "synthetic current password");
  button("Generate password").onClick({ currentTarget: { focus: () => undefined } });
  assert.equal(clear().disabled, false);
  assert.equal(clearCurrent().disabled, false);
  assert.equal(button("Generated and filled both password fields.").role, "status");
  assert.equal(dialog.byId("cp-confirm-feedback").children, "Passwords match.");

  const originalKeys = keys();
  const originalValues = values();
  const submission = dialog.submit();
  assert.equal(clear().disabled, true);
  assert.equal(clearCurrent().disabled, true);
  clearCurrent().onClick();
  clear().onClick();
  assert.deepEqual(values(), originalValues);
  assert.deepEqual(keys(), originalKeys);
  request.reject(new Error("Current password is wrong"));
  await submission;
  assert.equal(dialog.alert().children, "Current password is wrong");

  const focusOptions = [];
  dialog.byId("cp-old").ref.current = { focus: (options) => focusOptions.push(options) };
  clearCurrent().onClick();
  assert.deepEqual(values(), ["", ...originalValues.slice(1)]);
  assert.notEqual(keys()[0], originalKeys[0]);
  assert.deepEqual(keys().slice(1), originalKeys.slice(1));
  assert.equal(clearCurrent().disabled, true);
  assert.equal(dialog.submitDisabled(), true);
  assert.equal(dialog.alert(), undefined);
  assert.equal(dialog.byId("cp-old")["aria-describedby"], undefined);
  assert.equal(dialog.byId("cp-confirm-feedback").children, "Passwords match.");
  assert.equal(button("Generated and filled both password fields.").role, "status");

  dialog.input("cp-old", "synthetic corrected current password");
  clear().onClick();
  assert.deepEqual(values(), ["", "", ""]);
  assert.ok(keys().every((key, index) => key !== originalKeys[index]));
  assert.equal(focusOptions.length, 2);
  assert.ok(focusOptions.every((options) => options.preventScroll));
  assert.equal(dialog.alert(), undefined);
  assert.equal(dialog.byId("cp-old")["aria-invalid"], undefined);
  assert.equal(dialog.byId("cp-new-feedback").children, "");
  assert.equal(dialog.byId("cp-confirm-feedback").children, "");
  assert.equal(button("Generated and filled both password fields."), undefined);
  assert.equal(clear().disabled, true);
  assert.equal(dialog.submitDisabled(), true);
  assert.equal(dialog.calls.length, 1);
  assert.deepEqual(dialog.openChanges, []);
});

test("change-password autofocus enters the current field and returns only when focus is unclaimed", () => {
  const returnFocusRef = { current: null };
  const form = fixture({ returnFocusRef });
  const ownerDocument = { body: {} };
  ownerDocument.activeElement = ownerDocument.body;
  const currentPassword = {
    ownerDocument,
    focus: () => {
      ownerDocument.activeElement = currentPassword;
    },
  };
  const trigger = {
    isConnected: true,
    ownerDocument,
    focus: () => {
      ownerDocument.activeElement = trigger;
    },
  };
  returnFocusRef.current = trigger;
  form.byId("cp-old").ref.current = currentPassword;
  const content = findElement(form.render(), (element) => element.props.children?.type === "form").props;
  const openFocus = new Event("openAutoFocus", { cancelable: true });
  content.onOpenAutoFocus(openFocus);
  assert.equal(ownerDocument.activeElement, currentPassword);
  assert.equal(openFocus.defaultPrevented, true);

  const outsideControl = {};
  ownerDocument.activeElement = outsideControl;
  const closeFocus = new Event("closeAutoFocus", { cancelable: true });
  content.onCloseAutoFocus(closeFocus);
  assert.equal(ownerDocument.activeElement, outsideControl);
  assert.equal(closeFocus.defaultPrevented, true);

  ownerDocument.activeElement = ownerDocument.body;
  trigger.isConnected = false;
  content.onCloseAutoFocus(new Event("closeAutoFocus", { cancelable: true }));
  assert.equal(ownerDocument.activeElement, ownerDocument.body);

  trigger.isConnected = true;
  content.onCloseAutoFocus(new Event("closeAutoFocus", { cancelable: true }));
  assert.equal(ownerDocument.activeElement, trigger);
});

test("change password keeps a wrong-current-password error inline and preserves values for retry", async () => {
  let attempts = 0;
  const dialog = fixture({
    async changePassword() {
      if (++attempts === 1) throw new Error("Current password is wrong");
    },
  });
  dialog.input("cp-old", "legacy");
  dialog.input("cp-new", "a new password");
  dialog.input("cp-confirm", "a new password");
  let focusCount = 0;
  dialog.byId("cp-old").ref.current = { focus: () => focusCount++ };
  dialog.submit();
  await setImmediate();

  const current = () => dialog.byId("cp-old");
  assert.equal(dialog.alert()?.children, "Current password is wrong");
  assert.equal(current()["aria-describedby"], dialog.alert().id);
  assert.equal(current()["aria-invalid"], true);
  assert.equal(focusCount, 1);
  assert.equal(current().value, "legacy");
  assert.equal(dialog.byId("cp-new").value, "a new password");
  assert.equal(dialog.byId("cp-confirm").value, "a new password");
  assert.deepEqual(dialog.toasts, []);
  assert.deepEqual(dialog.openChanges, []);
  assert.equal(dialog.submitDisabled(), false);

  dialog.input("cp-new", "a different password");
  dialog.input("cp-confirm", "a different password");
  assert.equal(current()["aria-invalid"], true);
  dialog.input("cp-old", "correct password");
  assert.equal(dialog.alert(), undefined);
  assert.notEqual(current()["aria-invalid"], true);
  dialog.submit();
  await setImmediate();
  assert.deepEqual(dialog.calls[1], ["correct password", "a different password"]);
  assert.deepEqual(dialog.openChanges, [false]);
  assert.deepEqual(dialog.toasts, ["Password changed"]);
});

test("password changes announce pending work and keep their submit control focused", async () => {
  const request = Promise.withResolvers();
  const dialog = fixture({ changePassword: () => request.promise });
  dialog.input("cp-old", "synthetic current password");
  dialog.input("cp-new", "synthetic replacement password");
  dialog.input("cp-confirm", "synthetic replacement password");
  const field = {};
  dialog.focus(field);
  const focusCalls = [];
  const button = {
    focus(options) {
      focusCalls.push(options);
      dialog.focus(button);
    },
  };
  dialog.submitButton().ref.current = button;

  const submit = findElement(dialog.render(), (element) => element.type === "form").props.onSubmit;
  const event = {
    preventDefault: () => undefined,
    currentTarget: { ownerDocument: dialog.document, contains: (element) => element === field },
  };
  const pending = submit(event);
  await submit(event);
  assert.equal(dialog.calls.length, 1);
  assert.equal(dialog.document.activeElement, button);
  assert.equal(focusCalls[0], undefined, "The pending action should be scrolled into view");
  assert.equal(dialog.submitButton().disabled, false);
  assert.equal(dialog.submitButton()["aria-disabled"], true);
  const pendingStatus = () =>
    findElement(dialog.render(), (element) => element.props.children === "Changing password. Please wait.");
  assert.equal(pendingStatus().props.role, "status");

  request.reject(new Error("Data source temporarily unavailable, please retry later"));
  await pending;
  assert.equal(pendingStatus(), undefined);
  assert.equal(dialog.submitButton()["aria-disabled"], undefined);
  assert.equal(dialog.submitButton().children, "Retry change");
  assert.equal(dialog.document.activeElement, button);
  assert.equal(dialog.byId("cp-new").value, "synthetic replacement password");
});

test("a change request from a closed dialog cannot show an error when reopened", async () => {
  const pending = Promise.withResolvers();
  const dialog = fixture({ changePassword: () => pending.promise });
  dialog.input("cp-old", "legacy");
  dialog.input("cp-new", "a new password");
  dialog.input("cp-confirm", "a new password");
  dialog.submit();
  dialog.setOpen(false);
  dialog.setOpen(true);
  pending.reject(new Error("Current password is wrong"));
  await setImmediate();

  assert.equal(dialog.alert(), undefined);
  assert.deepEqual(dialog.toasts, []);
  assert.deepEqual(dialog.openChanges, []);
  assert.equal(dialog.byId("cp-old").value, "");
});

test("a change request from a closed dialog cannot close a reopened dialog on success", async () => {
  const pending = Promise.withResolvers();
  const dialog = fixture({ changePassword: () => pending.promise });
  dialog.input("cp-old", "legacy");
  dialog.input("cp-new", "a new password");
  dialog.input("cp-confirm", "a new password");
  dialog.submit();
  dialog.setOpen(false);
  dialog.setOpen(true);
  pending.resolve();
  await setImmediate();

  assert.deepEqual(dialog.openChanges, []);
  assert.deepEqual(dialog.toasts, []);
});

test("change password shows safe service errors inline and keeps internal errors private", async () => {
  for (const [message, expected] of [
    [
      "Data source temporarily unavailable, please retry later",
      "Data source temporarily unavailable, please retry later",
    ],
    ["Could not save the password. Please try again.", "Could not save the password. Please try again."],
    ["Save failed: private storage detail", "Unable to change the password. Please try again."],
  ]) {
    const dialog = fixture({
      async changePassword() {
        throw new Error(message);
      },
    });
    dialog.input("cp-old", "legacy");
    dialog.input("cp-new", "a new password");
    dialog.input("cp-confirm", "a new password");
    let focusCount = 0;
    dialog.submitButton().ref.current = { focus: () => focusCount++ };
    dialog.submit();
    await setImmediate();

    assert.equal(dialog.alert()?.children, expected);
    assert.notEqual(dialog.byId("cp-old")["aria-invalid"], true);
    assert.equal(dialog.submitButton().children, "Retry change");
    assert.equal(focusCount, 1);
    dialog.input("cp-new", "a different password");
    assert.equal(dialog.alert(), undefined);
  }
});

test("initial setup enforces the same Unicode password boundaries before calling the API", async () => {
  const form = fixture({ setup: true });
  form.render();
  await setImmediate();
  const field = () => form.byId("password");
  const descriptions = field()["aria-describedby"].split(" ");
  const hint = Children.toArray(form.byId(descriptions[0]).children).join("");
  assert.match(hint, /12 characters.*72 UTF-8 bytes/);
  assert.notEqual(field()["aria-invalid"], true);

  form.input("setup-token", "test-setup-token");
  for (const [password, invalid, detail, announcement] of passwordLengthCases) {
    form.input("password", password);
    form.input("confirm", password);
    assert.equal(Boolean(field()["aria-invalid"]), invalid);
    assert.equal(form.submitDisabled(), invalid);
    assertLengthFeedback(form, descriptions[1], detail, announcement);
  }
  await form.submit();
  assert.equal(form.calls.length, 0);
});

test("initial setup masks the focused token and lets the user reveal it", async () => {
  const form = fixture({ setup: true });
  assert.equal(
    findElement(form.render(), (element) => element.props.id === "setup-token"),
    undefined,
  );
  await setImmediate();
  const tokenId = "setup-token";
  const label = findElement(form.render(), (element) => element.props.htmlFor === tokenId);
  assert.equal(label.props.children, "Setup token");
  const tokenField = () => form.passwordField(tokenId);
  const input = () => findElement(tokenField(), (element) => element.type === "input").props;
  const reveal = () => findElement(tokenField(), (element) => element.props["aria-controls"] === tokenId).props;
  const clickReveal = () =>
    reveal().onClick({ detail: 0, currentTarget: { ownerDocument: {}, parentElement: { contains: () => true } } });
  assert.equal(input().autoFocus, true);
  assert.equal(input().autoComplete, "off");
  assert.equal(input().type, "password");
  assert.equal(reveal().type, "button");
  assert.equal(reveal()["aria-label"], "Show setup token");

  form.input(tokenId, "  test-setup-token  ");
  clickReveal();
  assert.equal(input().type, "text");
  assert.equal(input().value, "  test-setup-token  ");
  assert.equal(reveal()["aria-label"], "Hide setup token");
  clickReveal();
  assert.equal(input().type, "password");
  assert.deepEqual(form.calls, []);
  assert.deepEqual(form.sessionTokens, []);
});

test("initial setup explains confirmation errors and signs in with the issued session", async () => {
  const form = fixture({ setup: true });
  form.render();
  await setImmediate();
  const confirmation = () => form.byId("confirm");
  const feedback = () => form.byId(confirmation()["aria-describedby"]);
  assert.equal(feedback().role, "status");

  const password = "😀".repeat(18);
  form.input("password", password);
  form.input("confirm", "does not match");
  assert.equal(confirmation()["aria-invalid"], true);
  assert.match(feedback().children, /do not match/);
  assert.equal(form.submitDisabled(), true);

  form.input("confirm", password);
  assert.notEqual(confirmation()["aria-invalid"], true);
  assert.match(feedback().children, /Passwords match/);
  assert.equal(form.submitDisabled(), true);
  form.input("setup-token", "  test-setup-token  ");
  assert.equal(form.submitDisabled(), false);
  await form.submit();
  assert.deepEqual(form.calls, [[password, "test-setup-token"]]);
  assert.deepEqual(form.sessionTokens, ["issued-session"]);
  assert.deepEqual(form.redirects, ["/function/tasks"]);
});

test("a rejected setup token receives inline feedback and appropriate focus without losing values", async () => {
  const request = Promise.withResolvers();
  const form = fixture({ setup: true, initializePassword: () => request.promise });
  form.render();
  await setImmediate();
  form.input("setup-token", "  synthetic setup token  ");
  form.input("password", "a synthetic password");
  form.input("confirm", "a synthetic password");
  let focuses = 0;
  form.byId("setup-token").ref.current = { focus: () => focuses++ };
  const pending = form.submit();
  request.reject(new authErrors.InvalidSetupTokenError());
  await pending;

  const token = form.byId("setup-token");
  assert.equal(token["aria-invalid"], true);
  assert.equal(token["aria-describedby"], form.alert().id);
  assert.match(form.alert().children, /^Invalid setup token\./);
  assert.equal(focuses, 1);
  assert.equal(token.value, "  synthetic setup token  ");
  assert.equal(form.byId("password").value, "a synthetic password");
  assert.equal(form.byId("confirm").value, "a synthetic password");
  assert.deepEqual(form.calls, [["a synthetic password", "synthetic setup token"]]);
  assert.deepEqual(form.sessionTokens, []);
  assert.deepEqual(form.redirects, []);

  form.input("setup-token", "edited synthetic token");
  assert.equal(form.byId("setup-token")["aria-invalid"], undefined);
  assert.equal(form.byId("setup-token")["aria-describedby"], undefined);
  assert.equal(form.alert(), undefined);
});

test("setup can clear the token alone or the entire draft without submitting", async () => {
  const request = Promise.withResolvers();
  const form = fixture({
    setup: true,
    initializePassword: () => request.promise,
    crypto: { getRandomValues: (bytes) => bytes.fill(0) },
  });
  form.render();
  await setImmediate();
  const byText = (label) => findElement(form.render(), (element) => element.props.children === label)?.props;
  const clear = () => byText("Clear setup fields");
  const clearToken = () => byText("Clear setup token");
  const fieldIds = ["setup-token", "password", "confirm"];
  const fieldKeys = () => fieldIds.map((id) => findElement(form.render(), (element) => element.props.id === id).key);
  const values = () => fieldIds.map((id) => form.byId(id).value);
  assert.equal(clear()?.type, "button");
  assert.equal(clear().disabled, true);
  assert.equal(clearToken()?.type, "button");
  assert.equal(clearToken()["aria-controls"], "setup-token");
  assert.equal(clearToken().disabled, true);

  form.input("setup-token", "synthetic setup token");
  assert.equal(clear().disabled, false);
  assert.equal(clearToken().disabled, false);
  byText("Generate password").onClick({ currentTarget: { focus: () => undefined } });
  assert.equal(byText("Generated and filled both password fields.").role, "status");
  const originalValues = values();
  const originalKeys = fieldKeys();
  const pending = form.submit();
  assert.equal(clear().disabled, true);
  assert.equal(clearToken().disabled, true);
  clearToken().onClick();
  clear().onClick();
  assert.deepEqual(values(), originalValues);
  assert.deepEqual(fieldKeys(), originalKeys);
  request.reject(new authErrors.InvalidSetupTokenError());
  await pending;
  assert.equal(form.byId("setup-token")["aria-invalid"], true);

  let focuses = 0;
  form.byId("setup-token").ref.current = { focus: () => focuses++ };
  clearToken().onClick();
  assert.deepEqual(values(), ["", ...originalValues.slice(1)]);
  assert.notEqual(fieldKeys()[0], originalKeys[0]);
  assert.deepEqual(fieldKeys().slice(1), originalKeys.slice(1));
  assert.equal(focuses, 1);
  assert.equal(clearToken().disabled, true);
  assert.equal(form.submitDisabled(), true);
  assert.equal(form.alert(), undefined);
  assert.equal(form.byId("setup-token")["aria-describedby"], undefined);
  assert.equal(byText("Generated and filled both password fields.").role, "status");

  form.input("setup-token", "replacement synthetic setup token");
  clear().onClick();
  assert.deepEqual(values(), ["", "", ""]);
  assert.ok(fieldKeys().every((key, index) => key !== originalKeys[index]));
  assert.equal(focuses, 2);
  assert.equal(form.alert(), undefined);
  assert.equal(form.byId("setup-token")["aria-invalid"], undefined);
  assert.equal(form.byId("setup-password-feedback").children, "");
  assert.equal(form.byId("setup-confirm-feedback").children, "");
  assert.equal(byText("Generated and filled both password fields."), undefined);
  assert.equal(clear().disabled, true);
  assert.equal(form.submitDisabled(), true);
  assert.equal(form.calls.length, 1);
  assert.deepEqual(form.sessionTokens, []);
  assert.deepEqual(form.redirects, []);
});

test("late setup-token rejections ignore later edits and respect focus moved elsewhere", async () => {
  for (const edited of [true, false]) {
    const request = Promise.withResolvers();
    const form = fixture({ setup: true, initializePassword: () => request.promise });
    form.render();
    await setImmediate();
    form.input("setup-token", "synthetic setup token");
    form.input("password", "a synthetic password");
    form.input("confirm", "a synthetic password");
    let focuses = 0;
    const tokenInput = { focus: () => focuses++ };
    form.byId("setup-token").ref.current = tokenInput;
    form.focus(tokenInput);
    const pending = form.submit();
    if (edited) {
      form.input("setup-token", "edited synthetic token");
    } else {
      form.focus({ id: "password" });
      form.focus();
    }
    request.reject(new authErrors.InvalidSetupTokenError());
    await pending;
    assert.equal(form.byId("setup-token")["aria-invalid"], edited ? undefined : true);
    assert.equal(focuses, 0);
  }
});

test("a setup-token error can refocus after Enter in either password field unless typing continues", async () => {
  for (const field of ["password", "confirm"]) {
    for (const edited of [true, false]) {
      const request = Promise.withResolvers();
      const form = fixture({ setup: true, initializePassword: () => request.promise });
      form.render();
      await setImmediate();
      form.input("setup-token", "synthetic setup token");
      form.input("password", "a synthetic password");
      form.input("confirm", "a synthetic password");
      let focuses = 0;
      const origin = { id: field };
      form.byId("setup-token").ref.current = { focus: () => focuses++ };
      form.byId(field).ref.current = origin;
      form.focus(origin);
      const pending = form.submit();
      if (edited) form.input(field, "an edited synthetic password");
      request.reject(new authErrors.InvalidSetupTokenError());
      await pending;
      assert.equal(form.byId("setup-token")["aria-invalid"], true);
      assert.equal(focuses, edited ? 0 : 1, field);
    }
  }
});

test("ordinary setup errors remain separate from the token field", async () => {
  const form = fixture({
    setup: true,
    async initializePassword() {
      throw new Error("Password is already set");
    },
  });
  form.render();
  await setImmediate();
  form.input("setup-token", "synthetic setup token");
  form.input("password", "a synthetic password");
  form.input("confirm", "a synthetic password");
  await form.submit();
  assert.equal(form.alert()?.children, "Password is already set");
  assert.equal(form.byId("setup-token")["aria-invalid"], undefined);
  assert.equal(form.byId("setup-token")["aria-describedby"], undefined);
});

test("setup stays closed until an in-place status retry confirms it is uninitialized", async () => {
  let checks = 0;
  const retry = Promise.withResolvers();
  const form = fixture({
    setup: true,
    async authStatus() {
      if (++checks === 1) throw new Error("private service detail");
      return retry.promise;
    },
  });
  form.render();
  await setImmediate();

  assert.equal(
    findElement(form.render(), (element) => element.props.id === "setup-token"),
    undefined,
  );
  assert.doesNotMatch(form.alert().children, /private service detail/);
  const startRetry = form.statusRetry();
  assert.ok(startRetry);
  startRetry.onClick();
  startRetry.onClick();
  assert.equal(form.statusRetry()["aria-disabled"], true);
  assert.equal(
    findElement(form.render(), (element) => element.props.id === "setup-token"),
    undefined,
  );
  assert.equal(checks, 2);

  retry.resolve({ initialized: false });
  await setImmediate();
  assert.equal(form.byId("setup-token").value, "");
  assert.equal(form.statusRetry(), undefined);
  assert.deepEqual(form.redirects, []);
  assert.deepEqual(form.calls, []);
});

test("sign-in identifies credential fields for password managers and keeps submission in the API", async () => {
  const form = fixture({
    login: true,
    authStatus: async () => ({ initialized: true }),
    async signIn() {
      throw new authErrors.LoginError("Incorrect username or password");
    },
  });
  form.render();
  await setImmediate();

  const username = form.byId("username");
  assert.equal(username.name, "username");
  assert.equal(username.autoComplete, "username");
  assert.equal(username.value, "SUPERARTEX");
  assert.equal(username.readOnly, true);
  const password = findElement(form.passwordField("password"), (element) => element.type === "input").props;
  assert.equal(password.id, "password");
  assert.equal(password.name, "password");
  assert.equal(password.type, "password");
  assert.equal(password.autoComplete, "current-password");

  const view = form.render();
  assert.equal(findElement(view, (element) => element.props.htmlFor === username.id).props.children, "Username");
  assert.equal(findElement(view, (element) => element.props.htmlFor === password.id).props.children, "Password");

  form.input("password", "synthetic sign-in password");
  form.byId("agree-terms").onCheckedChange(true);
  const submitForm = findElement(form.render(), (element) => element.type === "form").props;
  assert.equal(submitForm.method, "post");
  assert.equal(submitForm.action, undefined);
  let preventedDefault = false;
  await submitForm.onSubmit({ preventDefault: () => (preventedDefault = true) });
  assert.equal(preventedDefault, true);
  assert.deepEqual(form.calls, [["SUPERARTEX", "synthetic sign-in password"]]);
});

test("credential rejection describes and focuses the password field until it is edited", async () => {
  const request = Promise.withResolvers();
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), signIn: () => request.promise });
  form.render();
  await setImmediate();
  form.input("password", "synthetic sign-in password");
  form.byId("agree-terms").onCheckedChange(true);
  let focuses = 0;
  form.byId("password").ref.current = { focus: () => focuses++ };
  const pending = form.submit();
  request.reject(new authErrors.LoginError("Incorrect username or password", "invalid-credentials"));
  await pending;

  const password = form.byId("password");
  assert.equal(password.value, "synthetic sign-in password");
  assert.equal(password["aria-invalid"], true);
  assert.equal(password["aria-describedby"], form.alert().id);
  assert.equal(form.alert().children, "Incorrect username or password");
  assert.equal(focuses, 1);

  form.input("password", "changed synthetic password");
  assert.equal(form.byId("password")["aria-invalid"], undefined);
  assert.equal(form.byId("password")["aria-describedby"], undefined);
  assert.equal(form.alert(), undefined);
});

test("clearing a sign-in password resets the masked field and credential feedback without submitting", async () => {
  const request = Promise.withResolvers();
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), signIn: () => request.promise });
  form.render();
  await setImmediate();
  const clear = () => findElement(form.render(), (element) => element.props.children === "Clear password").props;
  const field = () => findElement(form.render(), (element) => element.props.id === "password");
  assert.equal(clear().disabled, true);
  form.input("password", "synthetic password entry");
  form.byId("agree-terms").onCheckedChange(true);
  assert.equal(clear().disabled, false);

  const pending = form.submit();
  assert.equal(clear().disabled, true);
  clear().onClick();
  assert.equal(field().props.value, "synthetic password entry");
  request.reject(new authErrors.LoginError("Credential rejected", "invalid-credentials"));
  await pending;
  assert.equal(field().props["aria-invalid"], true);

  let focuses = 0;
  field().props.ref.current = { focus: () => focuses++ };
  const previousKey = field().key;
  clear().onClick();
  assert.equal(field().props.value, "");
  assert.equal(field().props["aria-invalid"], undefined);
  assert.notEqual(field().key, previousKey);
  assert.equal(form.alert(), undefined);
  assert.equal(form.byId("agree-terms").checked, true);
  assert.equal(clear().disabled, true);
  assert.equal(focuses, 1);
  assert.deepEqual(form.calls, [["SUPERARTEX", "synthetic password entry"]]);
});

test("late credential rejection does not steal focus or mark a password edited during submission", async () => {
  for (const editPassword of [true, false]) {
    const request = Promise.withResolvers();
    const form = fixture({
      login: true,
      authStatus: async () => ({ initialized: true }),
      signIn: () => request.promise,
    });
    form.render();
    await setImmediate();
    form.input("password", "synthetic sign-in password");
    form.byId("agree-terms").onCheckedChange(true);
    let focuses = 0;
    const input = { focus: () => focuses++ };
    form.byId("password").ref.current = input;
    form.focus(input);
    const pending = form.submit();
    if (editPassword) {
      form.input("password", "changed synthetic password");
    } else {
      form.focus({ id: "agree-terms-link" });
      form.focus();
    }
    request.reject(new authErrors.LoginError("Incorrect username or password", "invalid-credentials"));
    await pending;

    assert.equal(form.byId("password")["aria-invalid"], editPassword ? undefined : true);
    assert.equal(form.alert()?.children, editPassword ? undefined : "Incorrect username or password");
    assert.equal(focuses, 0);
  }
});

test("service errors are form errors even if their message resembles a credential rejection", async () => {
  const form = fixture({
    login: true,
    authStatus: async () => ({ initialized: true }),
    async signIn() {
      throw new authErrors.LoginError("Incorrect username or password", "service-error");
    },
  });
  form.render();
  await setImmediate();
  form.input("password", "synthetic sign-in password");
  await form.submit();
  assert.match(form.alert()?.children, /agree to the Terms of Use/);
  assert.equal(form.byId("password")["aria-invalid"], undefined);
  assert.deepEqual(form.calls, []);
  form.byId("agree-terms").onCheckedChange(true);
  await form.submit();
  assert.equal(form.alert()?.children, "Incorrect username or password");
  assert.equal(form.byId("password")["aria-invalid"], undefined);
  assert.equal(form.byId("password")["aria-describedby"], undefined);
});

test("Terms progress tracks scrolling and resizing without changing sticky agreement gating", async () => {
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }) });
  form.render();
  await setImmediate();

  const terms = () => findElement(form.render(), (element) => element.props["aria-label"] === "Terms text").props;
  const progress = () =>
    findElement(
      form.render(),
      (element) => element.type === "progress" && element.props["aria-label"] === "Terms scroll progress",
    )?.props;
  const agree = () =>
    findElement(form.render(), (element) => element.props.children === "I have read and agree to all the terms").props;
  const backToTop = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Back to top of Terms").props;
  const handlers = new Map();
  let readerFocused = false;
  const scrollBox = {
    children: [{}],
    clientHeight: 200,
    scrollHeight: 1_000,
    scrollTop: 0,
    focus: ({ preventScroll }) => (readerFocused = preventScroll),
    addEventListener: (event, handler) => handlers.set(event, handler),
    removeEventListener: (event) => handlers.delete(event),
  };

  form.byId("agree-terms-link").onClick();
  assert.equal(progress()?.value, 0);
  const unmountTerms = terms().ref(scrollBox);
  assert.equal(progress().max, 100);
  assert.equal(progress()["aria-live"], undefined);
  assert.equal(agree().disabled, true);
  assert.equal(backToTop()["aria-disabled"], true);
  assert.equal(backToTop()["aria-controls"], "login-terms-text");

  scrollBox.scrollTop = 400;
  handlers.get("scroll")();
  assert.equal(progress().value, 50);
  assert.equal(agree().disabled, true);
  assert.equal(backToTop()["aria-disabled"], false);
  backToTop().onClick();
  handlers.get("scroll")();
  assert.equal(progress().value, 0);
  assert.equal(backToTop()["aria-disabled"], true);
  assert.equal(readerFocused, true);
  assert.equal(agree().disabled, true);

  scrollBox.scrollTop = 792;
  handlers.get("scroll")();
  assert.equal(progress().value, 99);
  assert.equal(agree().disabled, false);

  scrollBox.scrollTop = 799.5;
  handlers.get("scroll")();
  assert.equal(progress().value, 100);

  backToTop().onClick();
  handlers.get("scroll")();
  assert.equal(progress().value, 0);
  assert.equal(agree().disabled, false);
  unmountTerms();
  assert.equal(handlers.has("scroll"), false);

  form.byId("agree-terms-link").onClick();
  assert.equal(progress().value, 0);
  assert.equal(agree().disabled, true);
  const unmountReopenedTerms = terms().ref(scrollBox);
  scrollBox.clientHeight = scrollBox.scrollHeight;
  form.resize();
  assert.equal(progress().value, 100);
  assert.equal(agree().disabled, false);
  assert.deepEqual(form.calls, []);
  unmountReopenedTerms();
});

test("unfinished Terms reading can resume in the same sign-in page without granting consent", async () => {
  const localPreferences = new Map();
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), localPreferences });
  form.render();
  await setImmediate();
  const open = () => form.byId("agree-terms-link").onClick();
  const control = (label) => findElement(form.render(), (element) => element.props.children === label)?.props;
  const resume = () => control("Resume reading Terms");
  const agree = () => control("I have read and agree to all the terms");
  const close = () => {
    findElement(form.render(), (element) => typeof element.props.onOpenChange === "function").props.onOpenChange(false);
  };
  const events = new Map();
  const focused = [];
  const scrollBox = {
    children: [],
    clientHeight: 200,
    scrollHeight: 1_000,
    scrollTop: 0,
    addEventListener: (event, callback) => events.set(event, callback),
    removeEventListener: (event) => events.delete(event),
    focus: (options) => focused.push(options),
  };

  open();
  let unmount = form.byId("login-terms-text").ref(scrollBox);
  assert.equal(resume(), undefined);
  scrollBox.scrollTop = 620;
  events.get("scroll")();
  close();
  unmount();

  scrollBox.clientHeight = 550;
  scrollBox.scrollTop = 0;
  open();
  unmount = form.byId("login-terms-text").ref(scrollBox);
  assert.equal(scrollBox.scrollTop, 0);
  assert.equal(resume()["aria-controls"], "login-terms-text");
  resume().onClick();
  assert.equal(scrollBox.scrollTop, 440);
  assert.deepEqual(focused.map(({ preventScroll }) => preventScroll), [true]);
  assert.equal(resume(), undefined);
  events.get("scroll")();
  assert.equal(agree().disabled, true);
  scrollBox.scrollTop = 450;
  events.get("scroll")();
  assert.equal(agree().disabled, false);
  close();
  unmount();
  open();
  assert.equal(resume(), undefined);
  assert.equal(agree().disabled, true);
  assert.equal(localPreferences.size, 0);
  assert.deepEqual(form.calls, []);
});

test("Terms text size, spacing, and contrast are browser preferences and preserve agreement eligibility", async () => {
  const localPreferences = new Map();
  const signInForm = () => fixture({ login: true, authStatus: async () => ({ initialized: true }), localPreferences });
  const form = signInForm();
  form.render();
  await setImmediate();
  form.byId("agree-terms-link").onClick();

  const disclosure = (view = form) =>
    findElement(view.render(), (element) => element.props.children === "Terms text settings").props;
  const textSize = (view = form) => view.byId("login-terms-text-size");
  const spacing = (view = form) =>
    findElement(view.render(), (element) => element.props.children === "Extra line spacing").props;
  const contrast = (view = form) =>
    findElement(view.render(), (element) => element.props.children === "High contrast Terms text").props;
  const resetText = (view = form) =>
    findElement(view.render(), (element) => element.props["aria-label"] === "Reset Terms text settings").props;
  const terms = () => form.byId("login-terms-text");
  const progress = () => findElement(form.render(), (element) => element.type === "progress").props.value;
  const agree = () =>
    findElement(form.render(), (element) => element.props.children === "I have read and agree to all the terms").props;
  assert.equal(disclosure()["aria-expanded"], false);
  assert.equal(findElement(form.render(), (element) => element.props.id === "login-terms-text-size"), undefined);
  disclosure().onClick();
  assert.equal(disclosure()["aria-expanded"], true);
  assert.equal(disclosure()["aria-controls"], "login-terms-text-settings");
  assert.equal(textSize().value, "standard");
  assert.equal(textSize()["aria-controls"], "login-terms-text");
  assert.equal(spacing()["aria-pressed"], false);
  assert.equal(contrast()["aria-pressed"], false);
  assert.equal(terms()["data-terms-high-contrast"], undefined);
  assert.equal(resetText()["aria-disabled"], true);
  resetText().onClick();
  assert.equal(localPreferences.size, 0);
  assert.match(terms().className, /\btext-sm\b/);
  assert.match(terms().className, /\bleading-relaxed\b/);

  const handlers = new Map();
  const scrollBox = {
    children: [],
    clientHeight: 200,
    scrollHeight: 1_000,
    scrollTop: 400,
    addEventListener: (event, callback) => handlers.set(event, callback),
    removeEventListener: (event) => handlers.delete(event),
  };
  const unmountTerms = terms().ref(scrollBox);
  assert.equal(progress(), 50);
  textSize().onChange({ currentTarget: { value: "large" } });
  assert.equal(textSize().value, "large");
  assert.match(terms().className, /\btext-lg\b/);
  textSize().onChange({ currentTarget: { value: "extra-large" } });
  assert.equal(textSize().value, "extra-large");
  assert.match(terms().className, /\btext-2xl\b/);
  spacing().onClick();
  assert.equal(spacing()["aria-pressed"], true);
  assert.equal(spacing()["aria-controls"], "login-terms-text");
  assert.match(terms().className, /leading-\[1\.95\]/);
  contrast().onClick();
  assert.equal(contrast()["aria-pressed"], true);
  assert.equal(contrast()["aria-controls"], "login-terms-text");
  assert.equal(terms()["data-terms-high-contrast"], true);
  assert.equal(scrollBox.scrollTop, 400);
  assert.deepEqual([...localPreferences], [
    ["superartex_terms_text_size", "extra-large"],
    ["superartex_terms_extra_line_spacing", "true"],
    ["superartex_terms_high_contrast", "true"],
  ]);
  disclosure().onClick();
  assert.equal(disclosure()["aria-expanded"], false);
  assert.equal(terms()["data-terms-high-contrast"], true);
  assert.equal(scrollBox.scrollTop, 400);
  assert.equal(agree().disabled, true);
  disclosure().onClick();
  assert.equal(textSize().value, "extra-large");
  assert.equal(spacing()["aria-pressed"], true);
  assert.equal(resetText()["aria-disabled"], false);
  resetText().onClick();
  assert.equal(textSize().value, "standard");
  assert.equal(spacing()["aria-pressed"], false);
  assert.equal(contrast()["aria-pressed"], false);
  assert.equal(terms()["data-terms-high-contrast"], undefined);
  assert.equal(resetText()["aria-disabled"], true);
  assert.equal(scrollBox.scrollTop, 400);
  assert.equal(agree().disabled, true);
  assert.equal(localPreferences.get("superartex_terms_text_size"), "standard");
  assert.equal(localPreferences.get("superartex_terms_extra_line_spacing"), "false");
  assert.equal(localPreferences.get("superartex_terms_high_contrast"), "false");
  textSize().onChange({ currentTarget: { value: "extra-large" } });
  spacing().onClick();
  contrast().onClick();
  scrollBox.scrollHeight = 1_200;
  form.resize();
  assert.equal(progress(), 40);
  assert.equal(agree().disabled, true);
  scrollBox.scrollTop = 1_000;
  handlers.get("scroll")();
  assert.equal(agree().disabled, false);
  unmountTerms();

  form.byId("agree-terms-link").onClick();
  assert.equal(textSize().value, "extra-large");
  assert.equal(spacing()["aria-pressed"], true);
  assert.equal(agree().disabled, true);
  const reloaded = signInForm();
  reloaded.render();
  await setImmediate();
  reloaded.byId("agree-terms-link").onClick();
  assert.equal(disclosure(reloaded)["aria-expanded"], false);
  disclosure(reloaded).onClick();
  assert.equal(textSize(reloaded).value, "extra-large");
  assert.equal(spacing(reloaded)["aria-pressed"], true);
  assert.equal(contrast(reloaded)["aria-pressed"], true);
  spacing(reloaded).onClick();
  assert.equal(spacing(reloaded)["aria-pressed"], false);
  assert.equal(localPreferences.get("superartex_terms_extra_line_spacing"), "false");

  localPreferences.clear();
  localPreferences.set("superartex_terms_large_text", "true");
  reloaded.byId("agree-terms-link").onClick();
  assert.equal(textSize(reloaded).value, "large");
  resetText(reloaded).onClick();
  reloaded.byId("agree-terms-link").onClick();
  assert.equal(textSize(reloaded).value, "standard");
  assert.deepEqual(form.calls, []);
});

test("temporary Terms text changes and reset leave the saved preferences intact", async () => {
  const localPreferences = new Map([
    ["superartex_terms_text_size", "large"],
    ["superartex_terms_extra_line_spacing", "true"],
    ["superartex_terms_high_contrast", "true"],
  ]);
  const saved = [...localPreferences];
  const signInForm = () => fixture({ login: true, authStatus: async () => ({ initialized: true }), localPreferences });
  const button = (view, label) =>
    findElement(view.render(), (element) => element.props.children === label || element.props["aria-label"] === label).props;
  const temporary = (view) => button(view, "Use temporary text settings");
  const size = (view) => view.byId("login-terms-text-size");
  const form = signInForm();
  form.render();
  await setImmediate();
  form.byId("agree-terms-link").onClick();
  button(form, "Terms text settings").onClick();
  temporary(form).onClick();
  size(form).onChange({ currentTarget: { value: "extra-large" } });
  button(form, "Extra line spacing").onClick();
  button(form, "High contrast Terms text").onClick();
  form.byId("agree-terms-link").onClick();
  assert.equal(temporary(form)["aria-pressed"], true);
  assert.equal(size(form).value, "extra-large");
  assert.equal(button(form, "Extra line spacing")["aria-pressed"], false);
  assert.equal(button(form, "High contrast Terms text")["aria-pressed"], false);
  button(form, "Reset Terms text settings").onClick();
  assert.equal(size(form).value, "standard");
  assert.deepEqual([...localPreferences], saved);
  assert.equal(button(form, "I have read and agree to all the terms").disabled, true);

  const otherPage = signInForm();
  otherPage.render();
  await setImmediate();
  otherPage.byId("agree-terms-link").onClick();
  button(otherPage, "Terms text settings").onClick();
  assert.equal(temporary(otherPage)["aria-pressed"], false);
  assert.equal(size(otherPage).value, "large");
  temporary(form).onClick();
  assert.equal(temporary(form)["aria-pressed"], false);
  assert.equal(size(form).value, "large");
  assert.equal(button(form, "Extra line spacing")["aria-pressed"], true);
  assert.equal(button(form, "High contrast Terms text")["aria-pressed"], true);
  assert.deepEqual([...localPreferences], saved);
});

test("expanding the Terms keeps the reader and requires reaching the bottom to agree", async () => {
  const localPreferences = new Map();
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), localPreferences });
  form.render();
  await setImmediate();
  const open = () => form.byId("agree-terms-link").onClick();
  const toggle = () => findElement(form.render(), (element) => element.props.children === "Expand Terms reader").props;
  const dialog = () => findElement(form.render(), (element) => element.props.onOpenAutoFocus).props;
  const terms = () => form.byId("login-terms-text");
  const agree = () =>
    findElement(form.render(), (element) => element.props.children === "I have read and agree to all the terms").props;

  open();
  const attachTerms = terms().ref;
  const reader = {
    children: [],
    get clientHeight() {
      return toggle()["aria-pressed"] ? 350 : 200;
    },
    scrollHeight: 1_000,
    scrollTop: 400,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const detachTerms = attachTerms(reader);
  assert.equal(dialog()["data-expanded"], false);
  assert.equal(toggle()["aria-controls"], "login-terms-text");

  toggle().onClick();
  assert.equal(dialog()["data-expanded"], true);
  assert.doesNotMatch(terms().className, /max-h-\[60vh\]/);
  assert.equal(reader.scrollTop, 400);
  assert.equal(agree().disabled, true);
  toggle().onClick();
  assert.equal(dialog()["data-expanded"], false);
  assert.match(terms().className, /max-h-\[60vh\]/);
  assert.equal(reader.scrollTop, 400);

  reader.scrollTop = 750;
  form.resize();
  toggle().onClick();
  form.resize();
  assert.equal(reader.scrollTop, 640);
  assert.equal(agree().disabled, true);
  reader.scrollTop = 650;
  form.resize();
  assert.equal(agree().disabled, false);
  detachTerms();

  open();
  assert.equal(toggle()["aria-pressed"], false);
  assert.equal(agree().disabled, true);
  assert.deepEqual([...localPreferences], []);
  assert.deepEqual(form.calls, []);
});

test("Terms shows the article at the reading position without changing the selected jump or consent", async () => {
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }) });
  form.render();
  await setImmediate();
  form.byId("agree-terms-link").onClick();

  const articleSelect = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Jump to article").props;
  const go = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Go to selected article").props;
  const sectionButton = (label) =>
    findElement(form.render(), (element) => element.props["aria-label"] === label).props;
  const previous = () => sectionButton("Previous Terms section");
  const next = () => sectionButton("Next Terms section");
  const agree = () =>
    findElement(form.render(), (element) => element.props.children === "I have read and agree to all the terms").props;
  const focused = [];
  const handlers = new Map();
  const articlePositions = { 1: 180, 2: 300, 7: 825, 8: 870 };
  const headings = Object.keys(articlePositions).map((number) => ({
    id: `login-terms-text-article-${number}`,
    get offsetTop() {
      return articlePositions[number];
    },
    getBoundingClientRect: () => {
      const top = 101 + articlePositions[number] - scrollBox.scrollTop;
      return { top, bottom: top + 20 };
    },
    focus: ({ preventScroll }) => focused.push({ number: Number(number), preventScroll }),
  }));
  let selection = null;
  const scrollBox = {
    children: headings.map((firstElementChild) => ({ firstElementChild })),
    ownerDocument: { activeElement: null, getSelection: () => selection },
    clientHeight: 200,
    clientTop: 1,
    scrollHeight: 1_000,
    scrollTop: 0,
    addEventListener: (event, callback) => handlers.set(event, callback),
    removeEventListener: (event) => handlers.delete(event),
    getBoundingClientRect: () => ({ top: 100 }),
    contains: (target) => target === scrollBox || headings.includes(target),
    querySelector: (selector) => headings.find(({ id }) => `#${id}` === selector) ?? null,
    focus: ({ preventScroll }) => focused.push({ number: 0, preventScroll }),
  };
  const unmountTerms = form.byId("login-terms-text").ref(scrollBox);
  const currentArticle = () => form.byId("login-terms-current-article").children;
  const pressSectionShortcut = (key, target = scrollBox, options = {}) => {
    let prevented = false;
    scrollBox.ownerDocument.activeElement = target;
    form.byId("login-terms-text").onKeyDown({
      key,
      currentTarget: scrollBox,
      target,
      nativeEvent: {},
      preventDefault: () => (prevented = true),
      ...options,
    });
    return prevented;
  };

  assert.equal(currentArticle(), "Introduction");
  assert.equal(form.byId("login-terms-text")["aria-keyshortcuts"], "[ ]");
  assert.equal(pressSectionShortcut("["), false);
  assert.equal(go().disabled, true);
  assert.equal(previous()["aria-disabled"], true);
  previous().onClick();
  assert.deepEqual(focused, []);
  assert.equal(articleSelect()["aria-controls"], "login-terms-text");
  articleSelect().onChange({ currentTarget: { value: "2" } });
  assert.equal(go().disabled, false);
  assert.equal(scrollBox.scrollTop, 0);
  go().onClick();
  handlers.get("scroll")();
  assert.equal(scrollBox.scrollTop, 300);
  assert.equal(currentArticle(), "Article 2 · Permitted Scope of Use");
  assert.deepEqual(focused, [{ number: 2, preventScroll: true }]);

  previous().onClick();
  handlers.get("scroll")();
  assert.match(currentArticle(), /^Article 1 ·/);
  previous().onClick();
  assert.equal(currentArticle(), "Introduction");
  assert.equal(scrollBox.scrollTop, 0);
  assert.deepEqual(focused.at(-1), { number: 0, preventScroll: true });
  next().onClick();
  articlePositions[1] += 40;
  form.resize();
  assert.equal(currentArticle(), "Introduction");
  articlePositions[1] -= 40;
  form.resize();
  next().onClick();
  assert.equal(currentArticle(), "Article 2 · Permitted Scope of Use");
  assert.equal(articleSelect().value, 2);

  for (const options of [{ shiftKey: true }, { repeat: true }, { nativeEvent: { isComposing: true } }]) {
    assert.equal(pressSectionShortcut("[", scrollBox, options), false);
  }
  assert.equal(pressSectionShortcut("[", { id: "another-control" }), false);
  selection = { isCollapsed: false, anchorNode: headings[0], focusNode: headings[1] };
  assert.equal(pressSectionShortcut("["), false);
  assert.match(currentArticle(), /^Article 2 ·/);
  selection = null;
  assert.equal(pressSectionShortcut("[", headings[1]), true);
  assert.match(currentArticle(), /^Article 1 ·/);
  assert.equal(pressSectionShortcut("]", headings[0]), true);
  assert.match(currentArticle(), /^Article 2 ·/);

  articleSelect().onChange({ currentTarget: { value: "8" } });
  assert.equal(currentArticle(), "Article 2 · Permitted Scope of Use");
  go().onClick();
  handlers.get("scroll")();
  assert.ok(scrollBox.scrollTop > 600 && scrollBox.scrollTop < 792);
  assert.deepEqual(focused.at(-1), { number: 8, preventScroll: true });
  assert.equal(currentArticle(), "Article 8 · Changes to the Terms and Final Interpretation");
  assert.equal(next()["aria-disabled"], true);
  assert.equal(pressSectionShortcut("]", headings.at(-1)), false);
  const clampedPosition = scrollBox.scrollTop;
  previous().onClick();
  handlers.get("scroll")();
  assert.equal(scrollBox.scrollTop, clampedPosition);
  assert.match(currentArticle(), /^Article 7 ·/);
  assert.equal(next()["aria-disabled"], false);
  articlePositions[7] += 200;
  form.resize();
  assert.match(currentArticle(), /^Article 8 ·/);
  articlePositions[7] -= 200;
  previous().onClick();
  next().onClick();
  handlers.get("scroll")();
  assert.equal(currentArticle(), "Article 8 · Changes to the Terms and Final Interpretation");
  assert.equal(articleSelect().value, 8);
  assert.equal(agree().disabled, true);
  scrollBox.clientHeight = 300;
  scrollBox.scrollTop = 700;
  form.resize();
  assert.equal(scrollBox.scrollTop, 690);
  assert.equal(currentArticle(), "Article 8 · Changes to the Terms and Final Interpretation");
  assert.equal(agree().disabled, true);
  scrollBox.scrollTop = 700;
  handlers.get("scroll")();
  assert.equal(agree().disabled, false);

  unmountTerms();
  form.byId("agree-terms-link").onClick();
  assert.equal(currentArticle(), "Introduction");
  assert.equal(articleSelect().value, "");
  assert.equal(go().disabled, true);
  assert.equal(agree().disabled, true);
  assert.deepEqual(form.calls, []);
});

test("Terms Find highlights literal matches and can restore the reading position before the first jump", async () => {
  const termsHighlights = new Map();
  const allHighlights = () => termsHighlights.get("superartex-terms-matches");
  const currentHighlight = () => termsHighlights.get("superartex-terms-match");
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), termsHighlights });
  form.render();
  await setImmediate();
  form.byId("agree-terms-link").onClick();

  const control = (label) =>
    findElement(form.render(), (element) => element.props["aria-label"] === label || element.props.children === label)
      ?.props;
  const status = (label) =>
    findElement(form.render(), (element) => {
      if (element.props.role !== "status") return false;
      const [count] = Children.toArray(element.props.children);
      return isValidElement(count) && count.props.children === label;
    });
  const preview = (label) => {
    const [, excerpt] = Children.toArray(status(label).props.children);
    return excerpt && Children.toArray(excerpt.props.children).join("");
  };
  const block = (top, pieces, article, heading = false) => {
    const element = { top, heading };
    const section = { firstElementChild: { id: `login-terms-text-article-${article}` } };
    element.nodes = pieces.map(([data, hidden]) => ({
      data,
      length: data.length,
      block: element,
      parentElement: {
        closest(selector) {
          if (selector === "section") return section;
          return hidden ? element : null;
        },
      },
    }));
    return element;
  };
  const blocks = [
    block(
      300,
      [
        ["a+", false],
        ["B inline", false],
      ],
      1,
      true,
    ),
    block(
      560,
      [
        ["A+B", true],
        ["No visible match for the earlier query. Use; reuse, useful, éuse, use_case, use\u0301.", false],
      ],
      2,
    ),
    block(880, [["A+B near the bottom", false]], 4),
  ];
  const selectBlocks = (items, selector) => (selector === "h4" ? items.filter((item) => item.heading) : items);
  const ranges = [];
  const handlers = new Map();
  let readerFocused = false;
  const terms = {
    children: [],
    clientHeight: 200,
    clientTop: 1,
    scrollHeight: 1_000,
    scrollTop: 175,
    focus: ({ preventScroll }) => (readerFocused = preventScroll),
    addEventListener: (event, callback) => handlers.set(event, callback),
    removeEventListener: (event) => handlers.delete(event),
    getBoundingClientRect: () => ({ top: 100 }),
    querySelectorAll: (selector) => selectBlocks(blocks, selector),
    querySelector(selector) {
      const index = { "#login-terms-text-article-1": 0, "#login-terms-text-article-2": 1 }[selector];
      if (index === undefined) return null;
      return {
        parentElement: {
          ownerDocument: this.ownerDocument,
          querySelectorAll: (query) => selectBlocks([blocks[index]], query),
        },
      };
    },
    contains: (element) => blocks.includes(element),
    ownerDocument: {
      createTreeWalker(element) {
        let next = 0;
        return { nextNode: () => element.nodes[next++] ?? null };
      },
      createRange() {
        const range = {
          setStart(node, offset) {
            this.start = { node, offset };
            this.startContainer = node;
            this.commonAncestorContainer = node.block;
          },
          setEnd(node, offset) {
            this.end = { node, offset };
          },
          getBoundingClientRect() {
            return { top: 101 + this.commonAncestorContainer.top - terms.scrollTop };
          },
        };
        ranges.push(range);
        return range;
      },
    },
  };
  const unmountTerms = form.byId("login-terms-text").ref(terms);
  const findToggle = () => control("Find in Terms");
  let focused = false;
  let selected = false;
  const search = { focus: () => (focused = true), select: () => (selected = true) };
  const dialog = () => findElement(form.render(), (element) => element.props.onEscapeKeyDown).props;
  const pressFind = (options = {}) => {
    let prevented = false;
    dialog().onKeyDown({
      key: "f",
      ctrlKey: true,
      metaKey: false,
      nativeEvent: {},
      target: terms,
      currentTarget: { contains: (target) => target === terms || target === search },
      preventDefault: () => (prevented = true),
      ...options,
    });
    return prevented;
  };

  assert.equal(control("Search Terms"), undefined);
  assert.equal(findToggle()["aria-keyshortcuts"], "Control+F Meta+F");
  assert.equal(pressFind({ target: {} }), false);
  assert.equal(pressFind({ altKey: true }), false);
  assert.equal(pressFind({ shiftKey: true }), false);
  assert.equal(pressFind({ metaKey: true }), false);
  assert.equal(pressFind({ nativeEvent: { isComposing: true } }), false);
  assert.equal(pressFind({ repeat: true }), true);
  assert.equal(control("Search Terms"), undefined);
  assert.equal(pressFind(), true);
  control("Search Terms").ref.current = search;
  const returnToReading = () => control("Return to reading spot");
  const optionLabel = (number) =>
    findElement(form.render(), (element) => element.type === "option" && element.props.value === number).props.children;
  assert.equal(returnToReading().disabled, true);
  control("Search Terms").onChange({ target: { value: "A+B" } });
  assert.ok(status("2 matches"));
  assert.equal(preview("2 matches"), undefined);
  assert.match(optionLabel(1), /\(1 match\)$/);
  assert.doesNotMatch(optionLabel(2), /match\)$/);
  assert.match(optionLabel(4), /\(1 match\)$/);
  assert.equal(terms.scrollTop, 175);
  assert.equal(ranges[0].start.node, blocks[0].nodes[0]);
  assert.equal(ranges[0].end.node, blocks[0].nodes[1]);
  assert.equal(ranges[0].end.offset, 1);
  const highlightedMatches = allHighlights();
  assert.deepEqual([...highlightedMatches], ranges);
  assert.equal(currentHighlight(), undefined);

  let prevented = false;
  control("Search Terms").onKeyDown({
    key: "Enter",
    shiftKey: true,
    nativeEvent: {},
    preventDefault() {
      prevented = true;
    },
  });
  handlers.get("scroll")();
  assert.equal(prevented, true);
  assert.equal(terms.scrollTop, 790);
  assert.equal(returnToReading().disabled, false);
  assert.equal(preview("Match 2 of 2"), " · A+B near the bottom");
  assert.deepEqual([...currentHighlight()], [ranges[1]]);
  assert.equal(currentHighlight().priority, 1);
  assert.equal(allHighlights(), highlightedMatches);
  assert.equal(control("I have read and agree to all the terms").disabled, true);
  control("Next match").onClick();
  assert.equal(terms.scrollTop, 300);
  assert.equal(preview("Match 1 of 2"), " · a+B inline");
  assert.deepEqual([...currentHighlight()], [ranges[0]]);
  assert.equal(pressFind({ ctrlKey: false, metaKey: true, target: search }), true);
  assert.equal(focused, true);
  assert.equal(selected, true);
  assert.equal(control("Search Terms").value, "A+B");
  assert.ok(status("Match 1 of 2"));
  assert.equal(terms.scrollTop, 300);

  focused = false;
  control("Clear Terms search").onClick();
  assert.equal(control("Search Terms").value, "");
  assert.doesNotMatch(optionLabel(1), /match\)$/);
  assert.equal(control("Clear Terms search").disabled, true);
  assert.equal(focused, true);
  assert.equal(terms.scrollTop, 300);
  assert.equal(termsHighlights.size, 0);
  assert.equal(preview(""), undefined);

  control("Search Terms").onChange({ target: { value: "A+B" } });
  const escapeTerms = (event) => dialog().onEscapeKeyDown(event);
  const pressEscape = (options = {}) => {
    let preventsClosing = false;
    escapeTerms({ ...options, target: search, preventDefault: () => (preventsClosing = true) });
    return preventsClosing;
  };
  assert.equal(pressEscape({ isComposing: true }), true);
  assert.equal(control("Search Terms").value, "A+B");
  assert.equal(pressEscape(), true);
  assert.equal(control("Search Terms").value, "");
  assert.equal(termsHighlights.size, 0);
  assert.equal(pressEscape({ repeat: true }), true);
  assert.equal(pressEscape(), false);

  returnToReading().onClick();
  assert.equal(control("Search Terms"), undefined);
  assert.equal(terms.scrollTop, 175);
  assert.equal(readerFocused, true);
  assert.equal(control("I have read and agree to all the terms").disabled, true);
  assert.equal(termsHighlights.size, 0);
  findToggle().onClick();
  assert.equal(returnToReading().disabled, true);
  assert.equal(control("Search Terms").value, "");

  control("Search Terms").onChange({ target: { value: "A+B" } });
  assert.ok(status("2 matches"));
  assert.equal(allHighlights().size, 2);
  control("Next match").onClick();
  assert.equal(returnToReading().disabled, false);
  control("Find in Terms").onClick();
  assert.equal(control("Search Terms"), undefined);
  assert.equal(termsHighlights.size, 0);
  control("Find in Terms").onClick();
  assert.equal(control("Search Terms").value, "");
  assert.equal(returnToReading().disabled, true);
  assert.equal(control("Next match").disabled, true);

  const onlyArticle = () => control("Selected article only");
  const selectArticle = (value) => control("Jump to article").onChange({ currentTarget: { value } });
  assert.equal(onlyArticle().disabled, true);
  selectArticle("1");
  assert.equal(onlyArticle().disabled, false);
  control("Search Terms").onChange({ target: { value: "A+B" } });
  assert.ok(status("2 matches"));
  onlyArticle().onClick();
  assert.equal(onlyArticle()["aria-pressed"], true);
  assert.ok(status("1 match"));
  assert.doesNotMatch(optionLabel(1), /match\)$/);
  assert.doesNotMatch(optionLabel(4), /match\)$/);
  assert.equal(allHighlights().size, 1);
  control("Next match").onClick();
  assert.ok(status("Match 1 of 1"));
  const afterJump = terms.scrollTop;
  selectArticle("2");
  assert.ok(status("0 matches"));
  assert.equal(termsHighlights.size, 0);
  assert.equal(terms.scrollTop, afterJump);
  assert.equal(control("Search Terms").value, "A+B");
  onlyArticle().onClick();
  assert.ok(status("2 matches"));
  assert.match(optionLabel(4), /\(1 match\)$/);
  const onlyTitles = () => control("Article titles only");
  onlyTitles().onClick();
  assert.equal(onlyTitles()["aria-pressed"], true);
  assert.ok(status("1 match"));
  assert.match(optionLabel(1), /\(1 match\)$/);
  assert.doesNotMatch(optionLabel(4), /match\)$/);
  assert.equal(terms.scrollTop, afterJump);
  onlyArticle().onClick();
  assert.ok(status("0 matches"));
  selectArticle("1");
  assert.ok(status("1 match"));
  control("Reset Terms Find options").onClick();
  assert.equal(onlyTitles()["aria-pressed"], false);
  assert.equal(control("Search Terms").value, "A+B");
  assert.ok(status("2 matches"));
  selectArticle("2");
  onlyTitles().onClick();
  onlyArticle().onClick();
  findToggle().onClick();
  findToggle().onClick();
  assert.equal(onlyArticle()["aria-pressed"], false);
  assert.equal(onlyTitles()["aria-pressed"], false);

  const wholeWords = () => control("Whole words only");
  const matchCase = () => control("Match case");
  assert.equal(wholeWords()["aria-pressed"], false);
  assert.equal(matchCase()["aria-pressed"], false);
  onlyArticle().onClick();
  control("Search Terms").onChange({ target: { value: "use" } });
  assert.ok(status("6 matches"));
  const readingPosition = terms.scrollTop;
  wholeWords().onClick();
  assert.equal(wholeWords()["aria-pressed"], true);
  assert.equal(onlyArticle()["aria-pressed"], true);
  assert.ok(status("1 match"));
  assert.equal(allHighlights().size, 1);
  assert.equal(terms.scrollTop, readingPosition);
  assert.equal(control("Search Terms").value, "use");
  matchCase().onClick();
  assert.equal(matchCase()["aria-pressed"], true);
  assert.ok(status("0 matches"));
  control("Search Terms").onChange({ target: { value: "Use" } });
  assert.ok(status("1 match"));
  assert.equal(allHighlights().size, 1);
  assert.equal(wholeWords()["aria-pressed"], true);
  assert.equal(onlyArticle()["aria-pressed"], true);
  assert.equal(terms.scrollTop, readingPosition);
  matchCase().onClick();
  control("Search Terms").onChange({ target: { value: "use" } });
  wholeWords().onClick();
  assert.ok(status("6 matches"));
  wholeWords().onClick();
  findToggle().onClick();
  findToggle().onClick();
  assert.equal(wholeWords()["aria-pressed"], false);
  assert.equal(matchCase()["aria-pressed"], false);
  unmountTerms();
  assert.deepEqual(form.calls, []);
});

test("remembered Terms Find saves only the two matching options and honors opting out", async () => {
  const key = "superartex_terms_find_options";
  const localPreferences = new Map();
  const storage = {
    setItem: (name, value) => localPreferences.set(name, value),
    removeItem: (name) => localPreferences.delete(name),
  };
  const browserWindow = Object.assign(new EventTarget(), { localStorage: storage });
  const makeForm = () =>
    fixture({
      login: true,
      authStatus: async () => ({ initialized: true }),
      localPreferences,
      printBrowser: { window: browserWindow },
    });
  const control = (view, label) =>
    findElement(view.render(), (element) => element.props.children === label || element.props["aria-label"] === label)
      .props;
  const button = (view) => control(view, "Remember Find options");
  const find = (view) => control(view, "Find in Terms");
  const whole = (view) => control(view, "Whole words only");
  const casing = (view) => control(view, "Match case");
  const reset = (view) => control(view, "Reset Terms Find options");
  const first = makeForm();
  first.render();
  await setImmediate();
  first.byId("agree-terms-link").onClick();
  find(first).onClick();
  assert.equal(button(first)["aria-pressed"], false);
  assert.equal(reset(first)["aria-disabled"], true);
  control(first, "Search Terms").onChange({ target: { value: "Private synthetic search" } });
  whole(first).onClick();
  casing(first).onClick();
  control(first, "Jump to article").onChange({ currentTarget: { value: "3" } });
  control(first, "Selected article only").onClick();
  control(first, "Article titles only").onClick();
  assert.equal(localPreferences.size, 0);
  button(first).onClick();
  assert.deepEqual(JSON.parse(localPreferences.get(key)), { wholeWords: true, matchCase: true });
  assert.equal(reset(first)["aria-disabled"], false);
  reset(first).onClick();
  assert.equal(reset(first)["aria-disabled"], true);
  assert.equal(button(first)["aria-pressed"], true);
  assert.equal(control(first, "Search Terms").value, "Private synthetic search");
  assert.equal(control(first, "Selected article only")["aria-pressed"], false);
  assert.equal(control(first, "Article titles only")["aria-pressed"], false);
  assert.equal(control(first, "Jump to article").value, 3);
  assert.deepEqual(JSON.parse(localPreferences.get(key)), { wholeWords: false, matchCase: false });
  whole(first).onClick();
  assert.deepEqual(JSON.parse(localPreferences.get(key)), { wholeWords: true, matchCase: false });
  find(first).onClick();

  const reloaded = makeForm();
  reloaded.render();
  await setImmediate();
  reloaded.byId("agree-terms-link").onClick();
  find(reloaded).onClick();
  assert.equal(button(reloaded)["aria-pressed"], true);
  assert.equal(whole(reloaded)["aria-pressed"], true);
  assert.equal(casing(reloaded)["aria-pressed"], false);
  assert.equal(control(reloaded, "Search Terms").value, "");
  assert.equal(control(reloaded, "Selected article only")["aria-pressed"], false);
  assert.equal(control(reloaded, "Article titles only")["aria-pressed"], false);
  button(reloaded).onClick();
  assert.equal(localPreferences.has(key), false);
  assert.equal(whole(reloaded)["aria-pressed"], true);
  find(reloaded).onClick();
  localPreferences.set(key, '{"wholeWords":true,"matchCase":true,"query":"unexpected"}');
  find(reloaded).onClick();
  assert.equal(button(reloaded)["aria-pressed"], false);
  assert.equal(whole(reloaded)["aria-pressed"], false);
  assert.equal(casing(reloaded)["aria-pressed"], false);
  assert.deepEqual(first.calls, []);
  assert.deepEqual(reloaded.calls, []);
});

test("Terms bookmarks store a versioned article and keep consent pending", async () => {
  const key = "superartex_terms_article_bookmark";
  const version = "Version v1.1 · Effective 2026-10-11";
  const pendingCopy = Promise.withResolvers();
  const localPreferences = new Map([[key, JSON.stringify({ version: "outdated", article: 3 })]]);
  const storage = {
    getItem: (name) => localPreferences.get(name) ?? null,
    setItem: (name, value) => localPreferences.set(name, value),
    removeItem: (name) => localPreferences.delete(name),
  };
  const makeForm = () =>
    fixture({
      login: true,
      authStatus: async () => ({ initialized: true }),
      localPreferences,
      copyText: () => pendingCopy.promise,
      printBrowser: { window: Object.assign(new EventTarget(), { localStorage: storage }) },
    });
  const button = (view, label) => findElement(view.render(), (element) => element.props.children === label)?.props;
  const first = makeForm();
  first.render();
  await setImmediate();
  first.byId("agree-terms-link").onClick();
  const bookmark = () => button(first, "Bookmark current article");
  const jump = () => button(first, "Go to bookmarked article");
  assert.equal(jump(), undefined);
  assert.equal(bookmark()["aria-disabled"], true);
  bookmark().onClick();
  assert.deepEqual(JSON.parse(localPreferences.get(key)), { version: "outdated", article: 3 });

  const terms = Object.assign(new EventTarget(), {
    clientHeight: 200,
    clientTop: 0,
    scrollHeight: 1000,
    scrollTop: 240,
    innerText: "Synthetic Terms for clipboard fixture.",
    getBoundingClientRect: () => ({ top: 0 }),
    querySelector: () => heading,
  });
  const heading = {
    id: "login-terms-text-article-3",
    offsetTop: 200,
    getBoundingClientRect: () => ({ top: 200 - terms.scrollTop }),
    focus: () => undefined,
  };
  terms.children = [{ firstElementChild: heading }];
  const detach = first.byId("login-terms-text").ref(terms);
  button(first, "Copy terms as text").onClick({ currentTarget: { isConnected: true } });
  bookmark().onClick();
  pendingCopy.resolve(true);
  await setImmediate();
  assert.ok(
    findElement(
      first.render(),
      ({ props }) => props.role === "status" && props.children === "Article 3 bookmarked.",
    ),
  );
  assert.deepEqual(JSON.parse(localPreferences.get(key)), { version, article: 3 });
  assert.equal(bookmark()["aria-pressed"], true);
  assert.equal(jump()["aria-description"], "Article 3 · Prohibited Conduct");
  assert.equal(terms.scrollTop, 240);
  detach();

  const restored = makeForm();
  restored.render();
  await setImmediate();
  restored.byId("agree-terms-link").onClick();
  terms.scrollTop = 0;
  const detachRestored = restored.byId("login-terms-text").ref(terms);
  button(restored, "Go to bookmarked article").onClick();
  assert.equal(terms.scrollTop, 200);
  assert.equal(button(restored, "I have read and agree to all the terms").disabled, true);
  button(restored, "Bookmark current article").onClick();
  assert.equal(localPreferences.has(key), false);
  assert.equal(button(restored, "Go to bookmarked article"), undefined);
  assert.deepEqual(restored.calls, []);
  detachRestored();
});

test("copying the Terms, selected article, or current article preserves sign-in and agreement state", async () => {
  const writes = [];
  const write = Promise.withResolvers();
  const form = fixture({
    login: true,
    authStatus: async () => ({ initialized: true }),
    copyText(text, trigger) {
      writes.push({ text, trigger });
      return writes.length === 1 ? write.promise : Promise.resolve(writes.length > 2);
    },
  });
  form.render();
  await setImmediate();
  form.input("password", "synthetic password draft");
  form.byId("agree-terms-link").onClick();

  const trigger = { isConnected: true };
  const clauses = [{ innerText: "  First synthetic clause. " }, { innerText: "Second synthetic clause." }];
  const section = {
    querySelectorAll: () => [{ tagName: "OL", querySelectorAll: () => clauses }],
  };
  const terms = Object.assign(new EventTarget(), {
    children: [],
    clientHeight: 200,
    clientTop: 0,
    scrollHeight: 1000,
    scrollTop: 125,
    innerText: "  Synthetic terms text.  ",
    querySelector: (selector) => (selector === "#login-terms-text-article-3" ? { parentElement: section } : null),
  });
  section.firstElementChild = {
    id: "login-terms-text-article-3",
    getBoundingClientRect: () => ({ top: 200 - terms.scrollTop }),
  };
  terms.children = [section];
  terms.getBoundingClientRect = () => ({ top: 0 });
  const unmountTerms = form.byId("login-terms-text").ref(terms);
  const getButton = (label) => findElement(form.render(), (element) => element.props.children === label)?.props;
  const hasStatus = (message) =>
    Boolean(
      findElement(form.render(), (element) => element.props.role === "status" && element.props.children === message),
    );
  getButton("Copy terms as text").onClick({ currentTarget: trigger });
  assert.deepEqual(writes, [
    {
      text: "SUPERARTEX Terms of Use and Disclaimer\nVersion v1.1 · Effective 2026-10-11\n\nSynthetic terms text.\n",
      trigger,
    },
  ]);
  getButton("Copy terms as text").onClick({ currentTarget: trigger });
  await setImmediate();
  assert.equal(hasStatus("Could not copy the terms."), true);
  write.resolve(true);
  await setImmediate();
  assert.equal(hasStatus("Terms copied."), false);
  assert.equal(hasStatus("Could not copy the terms."), true);

  const articleSelect = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Jump to article").props;
  const copyArticle = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Copy selected article").props;
  const downloadArticle = () =>
    findElement(form.render(), (element) => element.props["aria-label"] === "Download selected article").props;
  const copyCurrent = () => getButton("Copy current article");
  assert.equal(copyArticle().disabled, true);
  assert.equal(downloadArticle().disabled, true);
  assert.equal(copyCurrent()["aria-disabled"], true);
  assert.equal(copyCurrent()["aria-describedby"], "login-terms-current-article");
  copyCurrent().onClick({ currentTarget: trigger });
  assert.equal(writes.length, 2);
  articleSelect().onChange({ currentTarget: { value: "3" } });
  assert.equal(copyArticle().disabled, false);
  assert.equal(downloadArticle().disabled, false);
  copyArticle().onClick({ currentTarget: trigger });
  await setImmediate();
  assert.deepEqual(writes.at(-1), {
    text: [
      "SUPERARTEX Terms of Use and Disclaimer",
      "Version v1.1 · Effective 2026-10-11",
      "",
      "Excerpt",
      "Article 3 · Prohibited Conduct",
      "",
      "1. First synthetic clause.",
      "2. Second synthetic clause.",
      "",
    ].join("\n"),
    trigger,
  });
  assert.equal(hasStatus("Article 3 copied."), true);
  const copiedArticle = writes.at(-1);
  articleSelect().onChange({ currentTarget: { value: "5" } });
  terms.scrollTop = 230;
  form.resize();
  assert.equal(form.byId("login-terms-current-article").children, "Article 3 · Prohibited Conduct");
  assert.equal(copyCurrent()["aria-disabled"], false);
  copyCurrent().onClick({ currentTarget: trigger });
  await setImmediate();
  assert.equal(writes.length, 4);
  assert.deepEqual(writes.at(-1), copiedArticle);
  assert.equal(hasStatus("Article 3 copied."), true);
  assert.equal(articleSelect().value, 5);
  assert.equal(terms.scrollTop, 230);
  assert.equal(getButton("I have read and agree to all the terms").disabled, true);
  assert.equal(form.byId("password").value, "synthetic password draft");
  assert.deepEqual(form.calls, []);
  unmountTerms();
});

test("printing the Terms or a selected article isolates the text and restores the unread reader", async () => {
  const browserWindow = new EventTarget();
  const sheets = [];
  const printBrowser = {
    window: browserWindow,
    document: {
      title: "Sign in",
      readyState: "complete",
      body: { appendChild: (sheet) => sheets.push(sheet) },
      createElement: () => ({
        dataset: {},
        remove() {
          sheets.splice(sheets.indexOf(this), 1);
        },
      }),
    },
  };
  const form = fixture({ login: true, authStatus: async () => ({ initialized: true }), printBrowser });
  form.render();
  await setImmediate();
  form.input("password", "synthetic draft");
  form.byId("agree-terms-link").onClick();

  const section = {
    querySelectorAll: () => [{ tagName: "P", innerText: "Synthetic article text." }],
  };
  const terms = Object.assign(new EventTarget(), {
    children: [],
    clientHeight: 200,
    scrollHeight: 1_000,
    scrollTop: 125,
    innerText: "  Synthetic terms text.  ",
    isConnected: true,
    querySelector: (selector) => (selector === "#login-terms-text-article-5" ? { parentElement: section } : null),
  });
  const cleanupTerms = form.byId("login-terms-text").ref(terms);
  const control = (label) => findElement(form.render(), (element) => element.props.children === label).props;
  const labeledControl = (label) => findElement(form.render(), (element) => element.props["aria-label"] === label).props;
  const agree = () => control("I have read and agree to all the terms");
  const printTrigger = { isConnected: true, focus: () => form.focus(printTrigger) };
  const pressPrint = (button) => button.onClick({ currentTarget: printTrigger });
  let printCalls = 0;
  browserWindow.print = () => {
    printCalls++;
    browserWindow.dispatchEvent(new Event("beforeprint"));
    terms.clientHeight = terms.scrollHeight = terms.scrollTop = 0;
    form.resize();
  };
  pressPrint(control("Print terms"));
  pressPrint(control("Print terms"));
  assert.equal(printCalls, 1);
  assert.equal(agree().disabled, true);
  assert.deepEqual(
    sheets.map(({ dataset, textContent }) => ({ printRoot: dataset.printRoot, text: textContent })),
    [
      {
        printRoot: "sign-in-terms",
        text: "SUPERARTEX Terms of Use and Disclaimer\nVersion v1.1 · Effective 2026-10-11\n\nSynthetic terms text.\n",
      },
    ],
  );

  terms.clientHeight = 200;
  terms.scrollHeight = 1_000;
  browserWindow.dispatchEvent(new Event("afterprint"));
  assert.equal(sheets.length, 0);
  assert.equal(form.document.title, "Sign in");
  assert.equal(labeledControl("Print selected article").disabled, true);
  pressPrint(labeledControl("Print selected article"));
  assert.equal(printCalls, 1);
  labeledControl("Jump to article").onChange({ currentTarget: { value: "5" } });
  assert.equal(labeledControl("Print selected article").disabled, false);
  pressPrint(labeledControl("Print selected article"));
  pressPrint(control("Print terms"));
  assert.equal(printCalls, 2);
  assert.equal(form.document.title, "SUPERARTEX Terms of Use and Disclaimer · Article 5");
  assert.deepEqual(
    sheets.map(({ dataset, textContent }) => ({ printRoot: dataset.printRoot, text: textContent })),
    [
      {
        printRoot: "sign-in-terms",
        text: [
          "SUPERARTEX Terms of Use and Disclaimer",
          "Version v1.1 · Effective 2026-10-11",
          "",
          "Excerpt",
          "Article 5 · Data and Privacy",
          "",
          "Synthetic article text.",
          "",
        ].join("\n"),
      },
    ],
  );
  terms.clientHeight = 200;
  terms.scrollHeight = 1_000;
  form.document.activeElement = form.document.body;
  browserWindow.dispatchEvent(new Event("afterprint"));
  assert.equal(sheets.length, 0);
  assert.equal(form.document.title, "Sign in");
  assert.equal(form.document.activeElement, printTrigger);
  assert.equal(terms.scrollTop, 125);
  assert.equal(agree().disabled, true);
  assert.equal(form.byId("password").value, "synthetic draft");
  assert.deepEqual(form.calls, []);
  cleanupTerms();
});

test("login can retry the status check without clearing the password or terms choice", async () => {
  let checks = 0;
  const retry = Promise.withResolvers();
  const form = fixture({
    login: true,
    async authStatus() {
      if (++checks === 1) throw new Error("service unavailable");
      return retry.promise;
    },
  });
  form.render();
  await setImmediate();

  form.input("password", "local fixture password");
  form.byId("agree-terms").onCheckedChange(true);
  assert.equal(form.byId("password")["aria-invalid"], undefined);
  assert.equal(form.submitDisabled(), false);
  const startRetry = form.statusRetry();
  assert.ok(startRetry);
  startRetry.onClick();
  startRetry.onClick();
  assert.equal(form.statusRetry()["aria-disabled"], true);
  assert.equal(form.submitDisabled(), true);
  assert.equal(form.byId("password").value, "local fixture password");
  assert.equal(checks, 2);

  retry.resolve({ initialized: true });
  await setImmediate();
  assert.equal(form.statusRetry(), undefined);
  assert.equal(form.submitDisabled(), false);
  assert.equal(form.byId("password").value, "local fixture password");
  assert.equal(form.byId("agree-terms").checked, true);
  assert.deepEqual(form.redirects, []);
});

for (const login of [true, false]) {
  const page = login ? "sign-in" : "setup";
  test(`${page} checks status again on reconnect after a failed check`, async () => {
    let checks = 0;
    const retry = Promise.withResolvers();
    const request = Promise.withResolvers();
    const form = fixture({
      login,
      setup: !login,
      async authStatus() {
        if (++checks === 1) throw new Error("synthetic network failure");
        return retry.promise;
      },
      signIn: () => request.promise,
    });
    form.render();
    await setImmediate();
    assert.ok(form.statusRetry());

    if (login) {
      form.input("password", "local fixture password");
      form.byId("agree-terms").onCheckedChange(true);
      const submission = form.submit();
      form.render();
      form.reconnect();
      form.render();
      assert.equal(checks, 1);
      request.reject(new authErrors.LoginError("Synthetic rejected sign-in", "invalid-credentials"));
      await submission;
      form.render();
    }

    form.reconnect();
    form.reconnect();
    assert.equal(form.statusRetry()["aria-disabled"], true);
    assert.equal(checks, 2);
    form.reconnect();
    form.render();
    assert.equal(checks, 2);
    retry.resolve({ initialized: login });
    await setImmediate();
    assert.equal(form.statusRetry(), undefined);
    form.reconnect();
    form.render();
    assert.equal(checks, 2);
    if (login) {
      assert.equal(form.byId("password").value, "local fixture password");
      assert.equal(form.byId("agree-terms").checked, true);
    } else {
      assert.equal(form.byId("setup-token").value, "");
    }
    assert.equal(form.calls.length, login ? 1 : 0);
    assert.deepEqual(form.redirects, []);
  });
}

test("rate-limited sign-in waits for a manual retry while keeping the submitted form", async () => {
  const form = fixture({
    login: true,
    authStatus: async () => ({ initialized: true }),
    async signIn() {
      throw new authErrors.LoginError("Too many login attempts, try again in 15 seconds", "rate-limited", 15);
    },
  });
  form.render();
  await setImmediate();
  form.input("password", "local fixture password");
  form.byId("agree-terms").onCheckedChange(true);
  await form.submit();

  const contents = (match) =>
    findElement(form.render(), (element) => Children.toArray(element.props.children).join("") === match);
  assert.equal(form.alert()?.children, "Too many login attempts.");
  assert.equal(form.byId("password")["aria-invalid"], undefined);
  assert.ok(contents("Try again in 15 seconds."));
  assert.equal(form.submitDisabled(), true);
  await form.submit();
  assert.equal(form.calls.length, 1);

  form.advance(14_000);
  assert.ok(contents("Try again in 1 second."));
  form.advance(1_000);
  assert.equal(contents("You can try signing in again.").props.role, "status");
  assert.equal(form.submitDisabled(), false);
  assert.equal(form.byId("password").value, "local fixture password");
  assert.equal(form.byId("agree-terms").checked, true);
  assert.equal(form.calls.length, 1, "a countdown must not sign in automatically");
  assert.equal(form.intervals.size, 0);

  await form.submit();
  assert.equal(form.submitDisabled(), true);
  contents("Clear password").props.onClick();
  assert.equal(form.byId("password").value, "");
  assert.ok(contents("Try again in 15 seconds."));
  assert.equal(form.byId("agree-terms").checked, true);
  form.unmount();
  assert.equal(form.intervals.size, 0);
  assert.equal(form.calls.length, 2);
});
