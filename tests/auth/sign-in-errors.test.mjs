import assert from "node:assert/strict";
import test from "node:test";
import { friendlyError, getAuthErrorMessage } from "../../public/assets/js/firebase/auth-errors.mjs";

test("maps account and credential errors to clear authentication messages", () => {
    assert.equal(
        getAuthErrorMessage({ code: "auth/user-not-found" }),
        "No account is registered with this email address. Please create an account first."
    );
    for (const code of ["auth/wrong-password", "auth/invalid-credential", "auth/invalid-login-credentials"]) {
        assert.equal(
            getAuthErrorMessage({ code }),
            "Invalid email or password. Please verify your credentials and try again."
        );
    }
});

test("maps rate limits, network errors, and unknown failures without exposing raw details", () => {
    assert.equal(
        getAuthErrorMessage({ code: "auth/too-many-requests" }),
        "Too many unsuccessful attempts. Please wait a few minutes and try again."
    );
    assert.equal(
        getAuthErrorMessage({ code: "auth/network-request-failed" }),
        "Network connection error. Please check your internet and try again."
    );
    assert.equal(
        getAuthErrorMessage({ code: "auth/network-request-failed", message: "private internal detail" })
            .includes("private internal detail"),
        false
    );
    assert.equal(
        getAuthErrorMessage({ code: "unknown", message: "raw stack trace" }),
        "Authentication failed. Please check your details and try again."
    );
});

test("provides clear rate-limit and network messages without exposing internal details", () => {
    assert.match(friendlyError({ code: "auth/too-many-requests" }), /wait a few minutes/i);
    assert.match(friendlyError({ code: "auth/network-request-failed" }), /internet connection/i);
    assert.equal(
        friendlyError({ code: "auth/network-request-failed", message: "private internal detail" }).includes("private internal detail"),
        false
    );
});

test("treats a user-closed Google popup as a non-error cancellation", () => {
    assert.equal(getAuthErrorMessage({ code: "auth/popup-closed-by-user" }), null);
});
