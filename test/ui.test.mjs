import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];

// Execute the actual page handler against a minimal DOM/fetch double (no browser dependencies).
function setup(fetch) {
  const elements = Object.fromEntries(["form", "#message", "#status", "#result", "#topic", "#draft"].map(key => [key, { textContent: "", hidden: true, value: "" }]));
  let submit;
  elements.form.addEventListener = (name, handler) => { assert.equal(name, "submit"); submit = handler; };
  vm.runInNewContext(script, { document: { querySelector: key => elements[key] }, fetch, AbortSignal });
  return { elements, submit(text) { elements["#message"].value = text; return submit({ preventDefault() {} }); } };
}
const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const ready = draft => reply({ status: "ready", topic: "delivery", draft });

test("manual review clears the previous result and preserves the input", async () => {
  const responses = [ready("Первый черновик"), reply({ status: "manual_review", topic: null, draft: null })];
  const ui = setup(async () => responses.shift());
  await ui.submit("Первая заявка");
  assert.equal(ui.elements["#draft"].textContent, "Первый черновик");
  await ui.submit("[error]");
  assert.equal(ui.elements["#draft"].textContent, "");
  assert.equal(ui.elements["#topic"].textContent, "");
  assert.equal(ui.elements["#result"].hidden, true);
  assert.match(ui.elements["#status"].textContent, /вручную/);
  assert.equal(ui.elements["#message"].value, "[error]");
});

test("network failure clears the previous result", async () => {
  let calls = 0;
  const ui = setup(async () => { if (++calls === 1) return ready("Старый"); throw new Error("offline"); });
  await ui.submit("Первая");
  await ui.submit("Вторая");
  assert.equal(ui.elements["#draft"].textContent, "");
  assert.match(ui.elements["#status"].textContent, /вручную/);
});

test("empty input clears old output without an API request", async () => {
  let calls = 0;
  const ui = setup(async () => { calls++; return ready("Старый"); });
  await ui.submit("Первая");
  await ui.submit("  ");
  assert.equal(calls, 1);
  assert.equal(ui.elements["#draft"].textContent, "");
  assert.match(ui.elements["#status"].textContent, /Введите/);
});

test("a late response cannot overwrite a newer result", async () => {
  const pending = [];
  const ui = setup(() => new Promise(resolve => pending.push(resolve)));
  const first = ui.submit("Первая");
  const second = ui.submit("Вторая");
  pending[1](ready("Свежий"));
  await second;
  pending[0](ready("Устаревший"));
  await first;
  assert.equal(ui.elements["#draft"].textContent, "Свежий");
});
