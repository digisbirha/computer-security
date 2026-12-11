import test from "node:test";
import assert from "node:assert/strict";
import { caesarTransform, isValidSubstitutionKey, substitutionTransform } from "../../public/assets/js/crypto/cipher-helpers.mjs";

test("Caesar cipher preserves case and non-letter characters", () => {
    assert.equal(caesarTransform("Hello, Secure World!", 3), "Khoor, Vhfxuh Zruog!");
    assert.equal(caesarTransform("Khoor, Vhfxuh Zruog!", 3, -1), "Hello, Secure World!");
});

test("monoalphabetic cipher validates and reverses a substitution key", () => {
    const key = "QWERTYUIOPASDFGHJKLZXCVBNM";
    assert.equal(isValidSubstitutionKey(key), true);
    const encrypted = substitutionTransform("Hello, Secure World!", key);
    assert.equal(substitutionTransform(encrypted, key, true), "Hello, Secure World!");
    assert.equal(isValidSubstitutionKey("A".repeat(26)), false);
});

test("monoalphabetic cipher rejects invalid keys", () => {
    assert.throws(() => substitutionTransform("Secret", "invalid"), /every A–Z letter once/);
});
