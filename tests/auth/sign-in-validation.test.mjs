import assert from "node:assert/strict";
import test from "node:test";
import {
    getPasswordLengthError,
    isValidEmailAddress,
    MIN_PASSWORD_LENGTH,
    validateAuthFields
} from "../../public/assets/js/firebase/auth-validation.mjs";

test("requires eight password characters and reports the exact remainder", () => {
    assert.equal(MIN_PASSWORD_LENGTH, 8);
    assert.equal(getPasswordLengthError(""), "Password must be at least 8 characters (8 more needed).");
    assert.equal(getPasswordLengthError("1234567"), "Password must be at least 8 characters (1 more needed).");
    assert.equal(getPasswordLengthError("12345678"), "");
});

test("accepts valid email addresses and rejects empty or malformed values", () => {
    assert.equal(isValidEmailAddress("person@example.com"), true);
    assert.equal(isValidEmailAddress(""), false);
    assert.equal(isValidEmailAddress("person@"), false);
    assert.equal(isValidEmailAddress("person example.com"), false);
});

test("validates registration confirmation and shows exact live error messages", () => {
    const fields = {
        name: "Secure User",
        email: "invalid",
        password: "short",
        confirmPassword: "different"
    };
    const touched = { name: true, email: true, password: true, confirmPassword: true };
    const validation = validateAuthFields(fields, touched, "register");

    assert.deepEqual(validation.email, {
        valid: false,
        message: "Please enter a valid email address (e.g., name@example.com)."
    });
    assert.deepEqual(validation.password, {
        valid: false,
        message: "Password must be at least 8 characters (3 more needed)."
    });
    assert.deepEqual(validation.confirmPassword, {
        valid: false,
        message: "Passwords do not match."
    });
    assert.equal(
        validateAuthFields({ ...fields, password: "12345678", confirmPassword: "12345678" }, touched, "register")
            .confirmPassword.valid,
        true
    );
});

test("shows password feedback only after interaction and marks short passwords invalid", () => {
    const untouched = validateAuthFields(
        { name: "", email: "", password: "", confirmPassword: "" },
        { name: false, email: false, password: false, confirmPassword: false },
        "signin"
    );
    assert.equal(untouched.password.message, "");

    const shortPassword = validateAuthFields(
        { name: "", email: "", password: "1234567", confirmPassword: "" },
        { name: false, email: false, password: true, confirmPassword: false },
        "signin"
    );
    assert.deepEqual(shortPassword.password, {
        valid: false,
        message: "Password must be at least 8 characters (1 more needed)."
    });

    const validPassword = validateAuthFields(
        { name: "", email: "", password: "12345678", confirmPassword: "" },
        { name: false, email: false, password: true, confirmPassword: false },
        "signin"
    );
    assert.deepEqual(validPassword.password, {
        valid: true,
        message: "Password meets the 8-character requirement."
    });
});
