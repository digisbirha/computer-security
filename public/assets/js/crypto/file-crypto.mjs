const PBKDF2_ITERATIONS = 310000;

export function bytesToBase64(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function base64ToBytes(value) {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function deriveKey(passphrase, salt) {
    if (!globalThis.crypto?.subtle) throw new Error("Secure file encryption is unavailable in this browser.");
    const material = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

export async function encryptFileBytes(fileBytes, passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt);
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, fileBytes);
    return {
        ciphertext: new Uint8Array(ciphertext),
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv)
    };
}

export async function decryptFileBytes(ciphertext, passphrase, saltValue, ivValue) {
    const salt = base64ToBytes(saltValue);
    const iv = base64ToBytes(ivValue);
    const key = await deriveKey(passphrase, salt);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new Uint8Array(plaintext);
}