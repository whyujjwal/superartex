import { Children, isValidElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";

import ts from "typescript";

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const compiled = ts.transpileModule(
  readFileSync(new URL("../src/components/ui/password-input.tsx", import.meta.url), "utf8"),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } },
).outputText;

function mountPasswordInput(props = {}) {
  const exports = {};
  const state = [];
  const effects = [];
  const timers = new Map();
  let nextState = 0;
  let nextEffect = 0;
  let nextTimer = 0;
  let clock = 0;
  const visibilityListeners = new Set();
  const window = new EventTarget();
  const document = {
    activeElement: null,
    visibilityState: "visible",
    addEventListener(type, listener) {
      if (type === "visibilitychange") visibilityListeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === "visibilitychange") visibilityListeners.delete(listener);
    },
  };
  const imports = {
    react: {
      useEffect(effect, dependencies) {
        const index = nextEffect++;
        const previous = effects[index];
        if (previous && dependencies.every((value, index) => Object.is(value, previous.dependencies[index]))) return;
        previous?.cleanup?.();
        effects[index] = { dependencies, cleanup: effect() };
      },
      useState(initial) {
        const index = nextState++;
        state[index] ??= initial;
        return [state[index], (next) => (state[index] = typeof next === "function" ? next(state[index]) : next)];
      },
      useRef(initial) {
        const index = nextState++;
        state[index] ??= { current: initial };
        return state[index];
      },
    },
    "react/jsx-runtime": jsxRuntime,
    "react-dom": { flushSync: (update) => update() },
    "lucide-react": { Eye: () => null, EyeOff: () => null },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/input": { Input: "input" },
    "@/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" ") },
  };
  runInNewContext(compiled, {
    exports,
    require: (name) => imports[name],
    document,
    window,
    performance: { now: () => clock },
    setTimeout(callback, delay) {
      const id = nextTimer++;
      timers.set(id, { callback, expires: clock + delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  return {
    render() {
      nextState = 0;
      nextEffect = 0;
      return exports.PasswordInput({ id: "password", ...props });
    },
    advance(milliseconds) {
      clock += milliseconds;
      for (const [id, { callback, expires }] of timers) {
        if (expires > clock) continue;
        timers.delete(id);
        callback();
      }
    },
    timers,
    visibilityListeners,
    document,
    keydown({ target = document.activeElement, ...options } = {}) {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape", ...options });
      Object.defineProperty(event, "target", { value: target });
      window.dispatchEvent(event);
      return event;
    },
    keyup(key = "Escape") {
      window.dispatchEvent(Object.assign(new Event("keyup"), { key }));
    },
    keydownListeners: () => getEventListeners(window, "keydown"),
    keyupListeners: () => getEventListeners(window, "keyup"),
    setVisibility(visibilityState) {
      document.visibilityState = visibilityState;
      for (const listener of visibilityListeners) listener();
    },
    blurWindow() {
      window.dispatchEvent(new Event("blur"));
    },
    beforePrint() {
      window.dispatchEvent(new Event("beforeprint"));
    },
    transitionPage(type, persisted = false) {
      window.dispatchEvent(Object.assign(new Event(type), { persisted }));
    },
    pageListeners: (type) => getEventListeners(window, type),
    printListeners: () => getEventListeners(window, "beforeprint"),
    unmount() {
      for (const { cleanup } of effects) cleanup?.();
    },
  };
}

function findElement(element, matches) {
  if (!isValidElement(element)) return undefined;
  if (matches(element)) return element;
  for (const child of Children.toArray(element.props.children)) {
    const found = findElement(child, matches);
    if (found) return found;
  }
}

function capsLockEvent(on) {
  return { getModifierState: (key) => key === "CapsLock" && on };
}

function clickReveal(button, detail = 0) {
  button.onClick({ detail, currentTarget: { ownerDocument: {}, parentElement: { contains: () => true } } });
}

test("Caps Lock feedback supplements the field descriptions until Caps Lock or focus clears", () => {
  const { render, blurWindow } = mountPasswordInput({ "aria-describedby": "requirements error" });
  const input = () => findElement(render(), (element) => element.type === "input").props;
  const hint = () => findElement(render(), (element) => element.props.role === "status").props;

  assert.equal(input()["aria-describedby"], "requirements error");
  input().onKeyDown?.(capsLockEvent(true));
  assert.equal(hint().children, "Caps Lock is on");
  assert.equal(hint().id, "password-caps-lock");
  assert.equal(input()["aria-describedby"], "requirements error password-caps-lock");

  input().onKeyUp(capsLockEvent(false));
  assert.equal(hint().children, "");
  assert.equal(input()["aria-describedby"], "requirements error");

  input().onKeyDown(capsLockEvent(true));
  input().onBlur({});
  assert.equal(hint().children, "");
  input().onKeyDown(capsLockEvent(true));
  blurWindow();
  assert.equal(hint().children, "");
  assert.equal(input()["aria-describedby"], "requirements error");
});

test("the visible countdown updates without repeating the reveal announcement", () => {
  const fixture = mountPasswordInput({ passwordLabel: "setup token", "aria-keyshortcuts": "Enter" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;
  const statuses = () =>
    Children.toArray(fixture.render().props.children)
      .filter((element) => element.props.role === "status")
      .map((element) => element.props.children);
  const countdown = () => {
    const hint = findElement(fixture.render(), (element) => element.type === "p" && element.props["aria-hidden"]);
    return hint && Children.toArray(hint.props.children).join("");
  };

  assert.deepEqual(statuses(), ["", ""]);
  assert.equal(countdown(), undefined);
  assert.equal(input()["aria-keyshortcuts"], "Enter");
  assert.equal(reveal()["aria-keyshortcuts"], undefined);
  input().onKeyDown(capsLockEvent(true));
  clickReveal(reveal());
  assert.deepEqual(statuses(), ["Caps Lock is on", "The setup token is visible for up to 30 seconds."]);
  assert.equal(countdown(), "Hides in 30 seconds.");
  assert.equal(input()["aria-keyshortcuts"], "Enter Escape");
  assert.equal(reveal()["aria-keyshortcuts"], "Escape");

  fixture.advance(17_250);
  assert.equal(countdown(), "Hides in 13 seconds.");
  assert.deepEqual(statuses(), ["Caps Lock is on", "The setup token is visible for up to 30 seconds."]);

  clickReveal(reveal());
  assert.deepEqual(statuses(), ["Caps Lock is on", ""]);
  assert.equal(countdown(), undefined);
  assert.equal(input()["aria-keyshortcuts"], "Enter");
  assert.equal(reveal()["aria-keyshortcuts"], undefined);

  clickReveal(reveal());
  assert.equal(countdown(), "Hides in 30 seconds.");
  fixture.advance(29_999);
  assert.equal(countdown(), "Hides in 1 second.");
  fixture.advance(1);
  assert.deepEqual(statuses(), ["Caps Lock is on", ""]);
  assert.equal(countdown(), undefined);
});

test("keyboard and focus callbacks still fire and the password can be revealed", () => {
  const events = [];
  const { render } = mountPasswordInput({
    onFocus: () => events.push("focus"),
    onKeyDown: () => events.push("keydown"),
    onKeyUp: () => events.push("keyup"),
    onBlur: () => events.push("blur"),
  });
  const input = findElement(render(), (element) => element.type === "input").props;
  const reveal = findElement(render(), (element) => element.type === "button").props;

  input.onFocus({});
  input.onKeyDown(capsLockEvent(true));
  input.onKeyUp(capsLockEvent(false));
  input.onBlur({});
  assert.deepEqual(events, ["focus", "keydown", "keyup", "blur"]);
  assert.equal(input.type, "password");

  clickReveal(reveal);
  assert.equal(findElement(render(), (element) => element.type === "input").props.type, "text");
});

test("moving focus within a revealed field keeps it visible and leaving the field remasks it", () => {
  const fixture = mountPasswordInput({ passwordLabel: "setup token", value: "synthetic-setup-token" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;
  const inputNode = {};
  const buttonNode = {};
  const currentTarget = { contains: (target) => target === inputNode || target === buttonNode };
  const blur = (relatedTarget) => {
    const group = findElement(fixture.render(), (element) => element.type === "div" && element.props.onBlur);
    assert.ok(group, "the field wrapper should handle focus leaving its controls");
    group.props.onBlur({ currentTarget, relatedTarget });
  };

  clickReveal(reveal());
  blur(buttonNode);
  assert.equal(input().type, "text");
  blur(inputNode);
  assert.equal(input().type, "text");
  blur({});
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-setup-token");
  assert.equal(fixture.timers.size, 0);

  clickReveal(reveal());
  blur(null);
  assert.equal(input().type, "password");
});

test("focus loss between a pointer press and Hide click cannot reveal a password again", () => {
  const fixture = mountPasswordInput();
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  const pointer = { button: 0, isPrimary: true };
  reveal().onPointerDown?.(pointer);
  const group = findElement(fixture.render(), (element) => element.type === "div" && element.props.onBlur);
  assert.ok(group, "the field wrapper should handle focus leaving its controls");
  group.props.onBlur({ currentTarget: { contains: () => false }, relatedTarget: null });
  assert.equal(input().type, "password");
  clickReveal(reveal(), 1);
  assert.equal(input().type, "password");
  clickReveal(reveal());
  assert.equal(input().type, "text");
});

test("the reveal button preserves typing focus and takes focus when activated from outside the field", () => {
  const { render } = mountPasswordInput();
  const reveal = findElement(render(), (element) => element.type === "button").props;
  let prevented = 0;
  const preventDefault = () => prevented++;
  reveal.onMouseDown({ button: 0, preventDefault });
  reveal.onMouseDown({ button: 2, preventDefault });
  assert.equal(prevented, 1);

  let focusOptions;
  reveal.onClick({
    detail: 1,
    currentTarget: {
      ownerDocument: { activeElement: {} },
      parentElement: { contains: () => false },
      focus(options) {
        focusOptions = options;
      },
    },
  });
  assert.equal(focusOptions?.preventScroll, true);
});

test("switching away remasks a revealed setup token and keeps its value", () => {
  const fixture = mountPasswordInput({ passwordLabel: "setup token", value: "synthetic-setup-token" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  assert.equal(input().type, "text");
  fixture.setVisibility("visible");
  assert.equal(input().type, "text");
  fixture.setVisibility("hidden");
  fixture.setVisibility("visible");

  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-setup-token");
  assert.equal(reveal()["aria-label"], "Show setup token");

  clickReveal(reveal());
  assert.equal(input().type, "text");
});

test("window blur re-masks a revealed password even when the visible field has not blurred", () => {
  let fieldBlurs = 0;
  const fixture = mountPasswordInput({ value: "synthetic-password", onBlur: () => fieldBlurs++ });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  assert.equal(input().type, "text");
  assert.equal(fixture.timers.size, 1);
  fixture.blurWindow();
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-password");
  assert.equal(fieldBlurs, 0);
  assert.equal(fixture.timers.size, 0);

  reveal().onPointerDown({ button: 0, isPrimary: true });
  fixture.blurWindow();
  clickReveal(reveal(), 1);
  assert.equal(input().type, "password");

  clickReveal(reveal());
  assert.equal(input().type, "text");
});

test("leaving or restoring a page remasks its credential without clearing the draft", () => {
  const fixture = mountPasswordInput({ value: "synthetic-password", "aria-describedby": "requirements" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  input().onKeyDown(capsLockEvent(true));
  fixture.transitionPage("pageshow");
  assert.equal(input().type, "text");
  assert.equal(input()["aria-describedby"], "requirements password-caps-lock");

  fixture.transitionPage("pagehide");
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-password");
  assert.equal(input()["aria-describedby"], "requirements");
  assert.equal(reveal()["aria-keyshortcuts"], undefined);
  assert.equal(fixture.timers.size, 0);

  clickReveal(reveal());
  input().onKeyDown(capsLockEvent(true));
  fixture.transitionPage("pageshow", true);
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-password");
  assert.equal(input()["aria-describedby"], "requirements");
  assert.equal(reveal()["aria-keyshortcuts"], undefined);
  assert.equal(fixture.timers.size, 0);
});

test("printing hides the whole secret control and re-masks it without clearing the value", () => {
  const fixture = mountPasswordInput({ value: "synthetic-setup-token", passwordLabel: "setup token" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  assert.equal(input().type, "text");
  assert.equal(fixture.timers.size, 1);
  fixture.beforePrint();
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-setup-token");
  assert.equal(reveal()["aria-label"], "Show setup token");
  assert.equal(fixture.timers.size, 0);
  assert.match(fixture.render().props.className, /(?:^|\s)print:hidden(?:\s|$)/);
});

test("copying or cutting a selection re-masks after the clipboard event without canceling it", () => {
  const fixture = mountPasswordInput({ value: "synthetic-password" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;
  const field = findElement(fixture.render(), (element) => element.props.ref).props.ref;
  const clipboardInput = Object.assign(new EventTarget(), { selectionStart: 0, selectionEnd: 0 });
  field.current = { querySelector: () => clipboardInput };
  const dispatch = (type) => {
    const event = new Event(type, { cancelable: true });
    clipboardInput.dispatchEvent(event);
    return event;
  };

  clickReveal(reveal());
  assert.equal(input().type, "text");
  dispatch("copy");
  fixture.advance(0);
  assert.equal(input().type, "text");

  clipboardInput.selectionEnd = 7;
  const prevented = dispatch("cut");
  prevented.preventDefault();
  fixture.advance(0);
  assert.equal(input().type, "text");

  for (const type of ["copy", "cut"]) {
    const event = dispatch(type);
    assert.equal(input().type, "text");
    assert.equal(event.defaultPrevented, false);
    fixture.advance(0);
    assert.equal(input().type, "password");
    assert.equal(input().value, "synthetic-password");
    assert.equal(fixture.timers.size, 0);
    assert.equal(getEventListeners(clipboardInput, "copy").length, 0);
    assert.equal(getEventListeners(clipboardInput, "cut").length, 0);
    clickReveal(reveal());
    assert.equal(input().type, "text");
  }

  dispatch("copy");
  fixture.unmount();
  assert.equal(fixture.timers.size, 0);
  assert.equal(getEventListeners(clipboardInput, "copy").length, 0);
  assert.equal(getEventListeners(clipboardInput, "cut").length, 0);
});

test("submitting the owning form re-masks the revealed field without changing its draft or canceling submission", () => {
  const fixture = mountPasswordInput({ value: "synthetic-password" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;
  const field = findElement(fixture.render(), (element) => element.props.ref).props.ref;
  const form = new EventTarget();
  const otherForm = new EventTarget();
  const control = Object.assign(new EventTarget(), { form });
  field.current = { querySelector: () => control };
  clickReveal(reveal());
  assert.equal(input().type, "text");
  assert.equal(getEventListeners(form, "submit").length, 1);
  otherForm.dispatchEvent(new Event("submit", { cancelable: true }));
  assert.equal(input().type, "text");
  const submitted = new Event("submit", { cancelable: true });
  form.dispatchEvent(submitted);
  assert.equal(submitted.defaultPrevented, false);
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-password");
  assert.equal(getEventListeners(form, "submit").length, 0);
  assert.equal(fixture.timers.size, 0);
  clickReveal(reveal());
  assert.equal(input().type, "text");
  fixture.unmount();
  assert.equal(getEventListeners(form, "submit").length, 0);
});

test("Escape masks a revealed control only from its focused input or reveal button", () => {
  const fixture = mountPasswordInput({ value: "synthetic-setup-token", passwordLabel: "setup token" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;
  const group = findElement(fixture.render(), (element) => element.type === "div" && element.props.onBlur);
  const inputNode = {};
  const buttonNode = {};
  const outside = {};
  const field = {
    ownerDocument: fixture.document,
    contains: (node) => node === inputNode || node === buttonNode,
    querySelector: () => null,
  };
  group.props.ref.current = field;

  for (const focused of [inputNode, buttonNode]) {
    fixture.document.activeElement = focused;
    assert.equal(fixture.keydown().defaultPrevented, false);
    clickReveal(reveal());
    assert.equal(input().type, "text");
    assert.equal(fixture.keydownListeners().length, 1);

    for (const options of [{ key: "Tab" }, { isComposing: true }, { keyCode: 229 }, { target: outside }]) {
      assert.equal(fixture.keydown(options).defaultPrevented, false);
      assert.equal(input().type, "text");
    }
    fixture.document.activeElement = outside;
    assert.equal(fixture.keydown().defaultPrevented, false);
    assert.equal(input().type, "text");

    fixture.document.activeElement = focused;
    const escapeEvent = fixture.keydown();
    assert.equal(escapeEvent.defaultPrevented, true);
    assert.equal(escapeEvent.cancelBubble, true);
    assert.equal(input().type, "password");
    assert.equal(input().value, "synthetic-setup-token");
    assert.equal(fixture.document.activeElement, focused);
    assert.equal(fixture.timers.size, 0);
    const repeat = fixture.keydown({ repeat: true });
    assert.equal(repeat.defaultPrevented, true);
    assert.equal(repeat.cancelBubble, true);
    assert.equal(fixture.keydown({ repeat: true, target: outside }).defaultPrevented, false);
    const nextFocused = focused === inputNode ? buttonNode : inputNode;
    group.props.onBlur({ currentTarget: field, relatedTarget: nextFocused });
    fixture.document.activeElement = nextFocused;
    fixture.keyup("Tab");
    assert.equal(fixture.keydown({ repeat: true }).defaultPrevented, true);
    fixture.keyup();
    fixture.render();
    assert.equal(fixture.keydown({ repeat: true }).defaultPrevented, false);
    assert.equal(fixture.keydownListeners().length, 0);
    assert.equal(fixture.keyupListeners().length, 0);
  }

  for (const reset of [
    () => assert.equal(fixture.keydown().defaultPrevented, false),
    fixture.blurWindow,
    () => fixture.transitionPage("pagehide"),
    () => fixture.transitionPage("pageshow", true),
    () => group.props.onBlur({ currentTarget: field, relatedTarget: outside }),
  ]) {
    clickReveal(reveal());
    assert.equal(input().type, "text");
    assert.equal(fixture.keydown().defaultPrevented, true);
    assert.equal(input().type, "password");
    reset();
    fixture.render();
    assert.equal(fixture.keydown({ repeat: true }).defaultPrevented, false);
    assert.equal(fixture.keydownListeners().length, 0);
  }
});

test("a revealed password re-masks after 30 seconds without changing its value", () => {
  const fixture = mountPasswordInput({ value: "synthetic-password" });
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  clickReveal(reveal());
  assert.equal(input().type, "text");
  fixture.advance(29_999);
  assert.equal(input().type, "text");
  fixture.advance(1);
  assert.equal(input().type, "password");
  assert.equal(input().value, "synthetic-password");
  assert.equal(reveal()["aria-label"], "Show password");
});

test("re-revealing after manual or background re-masking gets a fresh 30 seconds", () => {
  const fixture = mountPasswordInput();
  const input = () => findElement(fixture.render(), (element) => element.type === "input").props;
  const reveal = () => findElement(fixture.render(), (element) => element.type === "button").props;

  for (const hide of [() => clickReveal(reveal()), () => fixture.setVisibility("hidden")]) {
    clickReveal(reveal());
    assert.equal(input().type, "text");
    fixture.advance(10_000);
    hide();
    assert.equal(input().type, "password");
    assert.equal(fixture.timers.size, 0);
    fixture.setVisibility("visible");
    clickReveal(reveal());
    assert.equal(input().type, "text");
    fixture.advance(29_999);
    assert.equal(input().type, "text");
    fixture.advance(1);
    assert.equal(input().type, "password");
  }
});

test("unmounting removes password lifecycle, print, and Escape listeners and an active expiry timer", () => {
  const fixture = mountPasswordInput();
  const reveal = findElement(fixture.render(), (element) => element.type === "button").props;
  assert.equal(fixture.timers.size, 0);
  clickReveal(reveal);
  fixture.render();
  assert.equal(fixture.timers.size, 1);
  assert.equal(fixture.visibilityListeners.size, 1);
  assert.equal(fixture.printListeners().length, 1);
  assert.equal(fixture.pageListeners("pagehide").length, 1);
  assert.equal(fixture.pageListeners("pageshow").length, 1);
  assert.equal(fixture.keydownListeners().length, 1);
  assert.equal(fixture.keyupListeners().length, 1);
  fixture.unmount();
  assert.equal(fixture.timers.size, 0);
  assert.equal(fixture.visibilityListeners.size, 0);
  assert.equal(fixture.printListeners().length, 0);
  assert.equal(fixture.pageListeners("pagehide").length, 0);
  assert.equal(fixture.pageListeners("pageshow").length, 0);
  assert.equal(fixture.keydownListeners().length, 0);
  assert.equal(fixture.keyupListeners().length, 0);
});
