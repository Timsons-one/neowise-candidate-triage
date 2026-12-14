import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { createTriageServer } from "../server.mjs";

const server = createTriageServer();
let url;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${server.address().port}/api/triage`;
});
after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

async function post(body) {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
  return { status: response.status, body: await response.json() };
}

for (const body of ['{}', 'null', '[]', '{', '{"text":null}', '{"text":42}', '{"text":[]}', '{"text":""}', '{"text":"  \\n\\t "}']) {
  test(`invalid input: ${body}`, async () => {
    assert.deepEqual(await post(body), { status: 400, body: { status: "invalid_input" } });
  });
}

for (const [text, topic] of [["Когда доставка?", "delivery"], ["Какая стоимость?", "pricing"], ["Здравствуйте", "other"]]) {
  test(`valid response: ${topic}`, async () => {
    const response = await post(JSON.stringify({ text }));
    assert.deepEqual(response, { status: 200, body: {
      status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки.",
    } });
  });
}

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]", "[timeout]"]) {
  test(`manual review: ${marker}`, async () => {
    const start = performance.now();
    assert.deepEqual(await post(JSON.stringify({ text: marker })), { status: 200, body: {
      status: "manual_review", topic: null, draft: null,
    } });
    // Allow CI scheduling/HTTP overhead, but not the mock's full 1200 ms delay.
    if (marker === "[timeout]") assert.ok(performance.now() - start < 1000, "AI timeout was not enforced");
  });
}
