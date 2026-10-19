import test from "node:test";
import assert from "node:assert/strict";
import { readLanguagePreference, saveLanguagePreference } from "../../src/shared/i18n.js";

function withStorage(descriptor, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, ...descriptor });
  try { run(); }
  finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
}

test("Arabic is the first-visit default and unsupported saved values are ignored", () => {
  for (const value of [null, "", "de", "FR", "<script>", "__proto__"]) {
    withStorage({ value: { getItem: () => value } }, () => assert.equal(readLanguagePreference(), "ar"));
  }
});

test("explicit language choices survive subsequent reads without startup overwrites", () => {
  const saved = new Map();
  let writes = 0;
  withStorage({ value: { getItem: key => saved.get(key), setItem(key, value) { writes++; saved.set(key, value); } } }, () => {
    assert.equal(readLanguagePreference(), "ar");
    assert.equal(writes, 0);
    for (const language of ["fr", "en", "ar"]) {
      assert.equal(saveLanguagePreference(language), true);
      assert.equal(readLanguagePreference(), language);
      assert.equal(readLanguagePreference(), language);
    }
    assert.equal(writes, 3);
    assert.deepEqual([...saved], [["spe-drh.language", "ar"]]);
    assert.equal(saveLanguagePreference("invalid"), false);
    assert.equal(readLanguagePreference(), "ar");
    assert.equal(writes, 3);
  });
});

test("unavailable or blocked browser storage never breaks the interface", () => {
  for (const descriptor of [
    { value: undefined },
    { get() { throw new Error("Storage blocked"); } },
    { value: { getItem() { throw new Error("Read blocked"); }, setItem() { throw new Error("Write blocked"); } } }
  ]) withStorage(descriptor, () => {
    assert.equal(readLanguagePreference(), "ar");
    assert.doesNotThrow(() => saveLanguagePreference("fr"));
  });
});
