import test from "node:test";
import assert from "node:assert/strict";
import { decryptFileBytes, encryptFileBytes } from "../../public/assets/js/crypto/file-crypto.mjs";

test("encrypted file bytes round-trip with the same passphrase", async () => {
    const original = new TextEncoder().encode("Secure file contents");
    const encrypted = await encryptFileBytes(original, "correct horse battery staple");
    const decrypted = await decryptFileBytes(
        encrypted.ciphertext,
        "correct horse battery staple",
        encrypted.salt,
        encrypted.iv
    );
    assert.deepEqual(decrypted, original);
});

test("encrypted file bytes reject an incorrect passphrase", async () => {
    const encrypted = await encryptFileBytes(new Uint8Array([1, 2, 3]), "correct horse battery staple");
    await assert.rejects(
        decryptFileBytes(encrypted.ciphertext, "incorrect passphrase", encrypted.salt, encrypted.iv)
    );
});

test("encrypted file bytes preserve every possible byte value", async () => {
    const original = Uint8Array.from({ length: 256 }, (_, value) => value);
    const encrypted = await encryptFileBytes(original, "binary file test passphrase");
    const decrypted = await decryptFileBytes(
        encrypted.ciphertext,
        "binary file test passphrase",
        encrypted.salt,
        encrypted.iv
    );
    assert.deepEqual(decrypted, original);
});