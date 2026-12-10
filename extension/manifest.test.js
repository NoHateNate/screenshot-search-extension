import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function manifest(name) {
  return JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
}

test("both manifests are MV3, offline, and request only unlimitedStorage", () => {
  for (const name of ["manifest.firefox.json", "manifest.edge.json"]) {
    const data = manifest(name);
    assert.equal(data.manifest_version, 3, name);
    assert.deepEqual(data.permissions, ["unlimitedStorage"], name);
    assert.equal(data.host_permissions, undefined, name);
    assert.equal(data.optional_permissions, undefined, name);
    assert.equal(Object.hasOwn(data.action, "default_popup"), false, name);
    const csp = data.content_security_policy.extension_pages;
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /wasm-unsafe-eval/);
    assert.match(csp, /connect-src 'self'/);
    assert.doesNotMatch(csp, /'unsafe-eval'|'unsafe-inline'|http:|https:/);
    const background = data.background.service_worker || data.background.scripts[0];
    assert.equal(background, "background.js");
  }
});

test("the Firefox manifest uses a generic extension id", () => {
  const firefox = manifest("manifest.firefox.json");
  assert.equal(
    firefox.browser_specific_settings.gecko.id,
    "screenshot-search-extension@example-addon",
  );
  assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions.required, ["none"]);
  const edge = manifest("manifest.edge.json");
  assert.equal(edge.browser_specific_settings, undefined);
  assert.equal(edge.background.service_worker, "background.js");
  assert.deepEqual(firefox.background.scripts, ["background.js"]);
});
