const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function isValidSubstitutionKey(key) {
    const normalized = key.toUpperCase();
    return /^[A-Z]{26}$/.test(normalized) && new Set(normalized).size === 26;
}

export function caesarTransform(text, shift, direction = 1) {
    return text.replace(/[A-Za-z]/g, (character) => {
        const base = character === character.toUpperCase() ? 65 : 97;
        const position = character.charCodeAt(0) - base;
        return String.fromCharCode(((position + direction * shift + 26) % 26) + base);
    });
}

export function substitutionTransform(text, key, decrypt = false) {
    const normalizedKey = key.toUpperCase();
    if (!isValidSubstitutionKey(normalizedKey)) {
        throw new Error("Enter a valid substitution key containing every A–Z letter once.");
    }
    const source = decrypt ? normalizedKey : ALPHABET;
    const target = decrypt ? ALPHABET : normalizedKey;
    const mapping = new Map(Array.from(source, (letter, index) => [letter, target[index]]));
    return text.replace(/[A-Za-z]/g, (character) => {
        const replacement = mapping.get(character.toUpperCase());
        return character === character.toUpperCase() ? replacement : replacement.toLowerCase();
    });
}
