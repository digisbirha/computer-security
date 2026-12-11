import test from "node:test";
import assert from "node:assert/strict";
import { decryptText, encryptText } from "../../public/assets/js/crypto/aes-text.mjs";

test("AES text packages round-trip Unicode text", async () => {
    const original = "SecureText protects UTF-8: ሰላም 🌍";
    const encrypted = await encryptText(original, "correct horse battery staple");
    const packageData = JSON.parse(encrypted);

    assert.equal(packageData.algorithm, "AES-256-GCM");
    assert.equal(await decryptText(encrypted, "correct horse battery staple"), original);
});

test("AES text packages reject incorrect passwords and tampering", async () => {
    const encrypted = await encryptText("Do not alter this message", "correct horse battery staple");
    await assert.rejects(decryptText(encrypted, "incorrect password"), /password is incorrect or the encrypted data was modified/);

    const tampered = JSON.parse(encrypted);
    tampered.ciphertext = `${tampered.ciphertext.slice(0, -4)}AAAA`;
    await assert.rejects(decryptText(JSON.stringify(tampered), "correct horse battery staple"));
});

test("AES text encryption requires a sufficiently long password", async () => {
    await assert.rejects(encryptText("hello", "short"), /at least 8 characters/);
});
