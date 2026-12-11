const AES_ITERATIONS = 310000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function bytesToBase64(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function base64ToBytes(value, expectedLength, label) {
    if (typeof value !== "string") throw new Error(`Encrypted package has an invalid ${label}.`);
    let bytes;
    try {
        bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    } catch {
        throw new Error(`Encrypted package has an invalid ${label}.`);
    }
    if (bytesToBase64(bytes) !== value || (expectedLength && bytes.length !== expectedLength)) {
        throw new Error(`Encrypted package has an invalid ${label}.`);
    }
    return bytes;
}

async function deriveKey(password, salt, usages) {
    if (!globalThis.crypto?.subtle) {
        throw new Error("AES-GCM requires Web Crypto in a secure browser context (HTTPS or localhost).");
    }
    const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: AES_ITERATIONS, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        usages
    );
}

export async function encryptText(text, password) {
    if (password.length < 8) throw new Error("Use an AES password with at least 8 characters.");
    if (!globalThis.crypto?.getRandomValues) {
        throw new Error("Secure random generation is unavailable in this browser.");
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ["encrypt"]);
    const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, tagLength: 128 },
        key,
        encoder.encode(text)
    );
    return JSON.stringify({
        version: 1,
        algorithm: "AES-256-GCM",
        kdf: "PBKDF2",
        hash: "SHA-256",
        iterations: AES_ITERATIONS,
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(encrypted))
    }, null, 2);
}

export async function decryptText(packageText, password) {
    if (!password) throw new Error("Enter the AES password used for encryption.");
    let data;
    try {
        data = JSON.parse(packageText);
    } catch {
        throw new Error("Ciphertext must be a valid SecureText AES JSON package.");
    }
    if (!data || data.version !== 1 || data.algorithm !== "AES-256-GCM" || data.kdf !== "PBKDF2" || data.hash !== "SHA-256") {
        throw new Error("Unsupported or invalid AES encrypted-data package.");
    }
    if (!Number.isSafeInteger(data.iterations) || data.iterations < 100000 || data.iterations > 2000000) {
        throw new Error("Encrypted package has an invalid PBKDF2 iteration count.");
    }
    const salt = base64ToBytes(data.salt, 16, "salt");
    const iv = base64ToBytes(data.iv, 12, "IV");
    const ciphertext = base64ToBytes(data.ciphertext, 0, "ciphertext");
    if (ciphertext.length < 16) throw new Error("Encrypted package ciphertext is too short.");
    try {
        if (!globalThis.crypto?.subtle) {
            throw new Error("AES-GCM requires Web Crypto in a secure browser context (HTTPS or localhost).");
        }
        const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
        const key = await crypto.subtle.deriveKey(
            { name: "PBKDF2", salt, iterations: data.iterations, hash: "SHA-256" },
            material,
            { name: "AES-GCM", length: 256 },
            false,
            ["decrypt"]
        );
        const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, ciphertext);
        return decoder.decode(plaintext);
    } catch (error) {
        if (error instanceof Error && error.message.startsWith("AES-GCM requires")) throw error;
        throw new Error("Decryption failed: the password is incorrect or the encrypted data was modified.");
    }
}
