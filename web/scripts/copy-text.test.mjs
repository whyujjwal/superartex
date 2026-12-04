import ts from "typescript";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/lib/utils.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture({ secure = true, modernResult = false, legacyResult = true } = {}) {
  const exec = [];
  const modern = [];
  const body = container();
  const popover = container();
  const document = {
    body,
    addEventListener: () => undefined,
    activeElement: null,
    createElement(tag) {
      assert.equal(tag, "textarea");
      return {
        style: {},
        focus(options) {
          this.focusOptions = options;
          document.activeElement = this;
        },
        select() {
          assert.equal(document.activeElement, this);
          this.selectionStart = 0;
          this.selectionEnd = this.value.length;
        },
        remove() {
          this.parentElement?.removeChild(this);
        },
      };
    },
    execCommand(command) {
      const selected = this.activeElement;
      exec.push({
        command,
        parent: selected.parentElement,
        selected: selected.value.slice(selected.selectionStart, selected.selectionEnd),
        focusOptions: selected.focusOptions,
      });
      if (legacyResult instanceof Error) throw legacyResult;
      return legacyResult;
    },
  };
  function container() {
    const children = new Set();
    return {
      children,
      isConnected: true,
      appendChild(element) {
        children.add(element);
        element.parentElement = this;
      },
      removeChild(element) {
        assert.ok(children.delete(element));
        element.parentElement = null;
        if (document.activeElement === element) document.activeElement = body;
      },
    };
  }
  const restore = [];
  const trigger = {
    parentElement: popover,
    isConnected: true,
    focus(options) {
      restore.push(options);
      document.activeElement = this;
    },
  };
  document.activeElement = trigger;
  const navigator = {
    clipboard: {
      async writeText(text) {
        modern.push(text);
        if (!modernResult) throw Error("synthetic write rejection");
      },
      async readText() {
        throw Error("must not read clipboard");
      },
    },
  };
  const exports = {};
  runInNewContext(compiled, { exports, require, window: { isSecureContext: secure }, navigator, document });
  return { copyText: exports.copyText, document, trigger, popover, body, restore, exec, modern };
}

test("a failed modern write falls back within the trigger scope and restores keyboard focus", async () => {
  const fx = fixture();
  assert.equal(await fx.copyText("test appearance text", fx.trigger), true);
  assert.deepEqual(fx.modern, ["test appearance text"]);
  assert.equal(fx.exec[0].command, "copy");
  assert.equal(fx.exec[0].parent, fx.popover);
  assert.equal(fx.exec[0].selected, "test appearance text");
  assert.equal(fx.exec[0].focusOptions.preventScroll, true);
  assert.equal(fx.popover.children.size, 0);
  assert.equal(fx.body.children.size, 0);
  assert.equal(fx.document.activeElement, fx.trigger);
  assert.equal(fx.restore[0].preventScroll, true);
});

test("legacy false and exceptions both remove the temporary field and restore focus", async () => {
  for (const legacyResult of [false, new Error("synthetic clipboard failure")]) {
    const fx = fixture({ secure: false, legacyResult });
    assert.equal(await fx.copyText("fixture", fx.trigger), false);
    assert.deepEqual(fx.modern, []);
    assert.equal(fx.exec.length, 1);
    assert.equal(fx.popover.children.size, 0);
    assert.equal(fx.document.activeElement, fx.trigger);
  }
});

test("the default path keeps body placement and secure success avoids fallback", async () => {
  const legacy = fixture({ secure: false });
  assert.equal(await legacy.copyText("fixture"), true);
  assert.equal(legacy.exec[0].parent, legacy.body);
  assert.deepEqual(legacy.restore, []);
  const modern = fixture({ modernResult: true });
  assert.equal(await modern.copyText("fixture", modern.trigger), true);
  assert.deepEqual(modern.exec, []);
  assert.deepEqual(modern.restore, []);
});

test("a trigger detached after the modern write was started never falls back outside its scope", async () => {
  const fx = fixture();
  const pending = fx.copyText("fixture", fx.trigger);
  fx.trigger.isConnected = false;
  fx.trigger.parentElement = null;
  assert.equal(await pending, false);
  assert.deepEqual(fx.exec, []);
  assert.deepEqual(fx.restore, []);
});
