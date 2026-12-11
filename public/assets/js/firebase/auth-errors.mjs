const INVALID_SIGN_IN_CODES = new Set([
    "auth/invalid-credential",
    "auth/invalid-login-credentials",
    "auth/user-not-found",
    "auth/wrong-password"
]);

const SIGN_IN_FAILURE_MESSAGE = "We couldn't sign you in. Check your email and password, or create an account if you are new.";
const AUTHENTICATION_FALLBACK = "Authentication failed. Please check your details and try again.";
const AUTHENTICATION_MESSAGES = {
    "auth/user-not-found": "No account is registered with this email address. Please create an account first.",
    "auth/wrong-password": "Invalid email or password. Please verify your credentials and try again.",
    "auth/invalid-credential": "Invalid email or password. Please verify your credentials and try again.",
    "auth/invalid-login-credentials": "Invalid email or password. Please verify your credentials and try again.",
    "auth/email-already-in-use": "An account with this email already exists. Please sign in instead.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password must be at least 8 characters long.",
    "auth/invalid-password": "The password does not meet Firebase's password requirements.",
    "auth/too-many-requests": "Too many unsuccessful attempts. Please wait a few minutes and try again.",
    "auth/network-request-failed": "Network connection error. Please check your internet and try again.",
    "auth/user-disabled": "This account has been disabled. Contact support for assistance.",
    "auth/popup-closed-by-user": null,
    "auth/cancelled-popup-request": "Another sign-in window is already open. Complete or close it first.",
    "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow pop-ups and try again.",
    "auth/unauthorized-domain": "This website is not authorized for Firebase sign-in. Contact the site administrator.",
    "auth/operation-not-allowed": "This sign-in method is not enabled. Contact the site administrator.",
    "auth/configuration-not-found": "Authentication is not configured. Contact the site administrator.",
    "auth/account-exists-with-different-credential": "An account already exists for this email using a different sign-in method.",
    "auth/credential-already-in-use": "This sign-in credential is already linked to another account.",
    "firebase/not-configured": "Authentication is not configured. Contact the site administrator."
};

export function getAuthErrorMessage(error) {
    const code = error?.code || "";
    if (Object.prototype.hasOwnProperty.call(AUTHENTICATION_MESSAGES, code)) {
        return AUTHENTICATION_MESSAGES[code];
    }
    return AUTHENTICATION_FALLBACK;
}

export function friendlyError(error) {
    const code = error?.code || "";
    const normalizedCode = code.replace(/^firestore\//, "");
    const messages = {
        "auth/email-already-in-use": "This email already has an account. Please sign in instead.",
        "auth/invalid-email": "Enter a valid email address.",
        "auth/weak-password": "Choose a password with at least 8 characters.",
        "auth/invalid-password": "The password does not meet Firebase's password requirements.",
        "auth/invalid-credential": SIGN_IN_FAILURE_MESSAGE,
        "auth/invalid-login-credentials": SIGN_IN_FAILURE_MESSAGE,
        "auth/wrong-password": SIGN_IN_FAILURE_MESSAGE,
        "auth/user-not-found": SIGN_IN_FAILURE_MESSAGE,
        "auth/user-disabled": "This account has been disabled.",
        "auth/too-many-requests": "Too many attempts. Please wait a few minutes before trying again.",
        "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
        "auth/cancelled-popup-request": "Another sign-in window is already open. Complete or close it first.",
        "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow pop-ups and try again.",
        "auth/unauthorized-domain": "This website domain is not authorized in Firebase Authentication settings.",
        "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase Authentication.",
        "auth/configuration-not-found": "Firebase Authentication is not initialized for this project. Open Firebase Console → Authentication → Get started, enable Email/Password, and save.",
        "auth/account-exists-with-different-credential": "An account already exists for this email using a different sign-in method.",
        "auth/credential-already-in-use": "This sign-in credential is already linked to another account.",
        "auth/network-request-failed": "We couldn't reach the sign-in service. Check your internet connection and try again.",
        "permission-denied": "Firestore denied this request. Check that the SecureText Firestore rules are published.",
        "unauthenticated": "Your session expired. Sign in again and retry.",
        "not-found": "The requested Firebase record was not found.",
        "failed-precondition": "Firebase is not ready for this operation. Check the Firestore setup.",
        "unavailable": "Firebase is temporarily unavailable. Check your connection and try again.",
        "deadline-exceeded": "Firebase took too long to respond. Try again.",
        "resource-exhausted": "Firebase is receiving too many requests. Wait a moment and retry."
    };
    return messages[code] || messages[normalizedCode] || "Something went wrong. Please try again.";
}

export function getSignInErrorMessage(error) {
    if (!INVALID_SIGN_IN_CODES.has(error?.code)) return null;
    return SIGN_IN_FAILURE_MESSAGE;
}
