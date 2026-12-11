import { auth, db, googleProvider, firebaseConfigError } from "./firebase.js";
import { friendlyError, getAuthErrorMessage } from "./auth-errors.mjs";
import { validateAuthFields } from "./auth-validation.mjs";
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInWithPopup,
    signOut,
    sendPasswordResetEmail,
    updateProfile,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    collection,
    doc,
    getDocs,
    limit,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    addDoc,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const dialog = $("accountDialog");
const modeSwitch = $("authModeSwitch");
const signedOutPanel = $("signedOutPanel");
const signedInPanel = $("signedInPanel");
const accountButton = $("accountButton");
const accountButtonLabel = $("accountButtonLabel");
const emailForm = $("emailAuthForm");
const nameInput = $("authName");
const nameLabel = $("authNameLabel");
const nameHint = $("authNameHint");
const emailInput = $("authEmail");
const emailHint = $("authEmailHint");
const passwordInput = $("authPassword");
const passwordLabel = $("authPasswordLabel");
const passwordControl = $("authPasswordControl");
const passwordHint = $("authPasswordHint");
const confirmPasswordInput = $("authConfirmPassword");
const confirmPasswordLabel = $("authConfirmPasswordLabel");
const confirmPasswordHint = $("authConfirmPasswordHint");
const passwordToggle = $("toggleAuthPassword");
const passwordStrength = $("passwordStrength");
const passwordStrengthMeter = $("passwordStrengthMeter");
const passwordStrengthFill = $("passwordStrengthFill");
const passwordStrengthLabel = $("passwordStrengthLabel");
const passwordLengthCount = $("passwordLengthCount");
const feedbackElements = [$("authFeedback"), $("signedInFeedback")].filter(Boolean);
const submitButton = $("emailAuthSubmit");
const resetButton = $("resetPasswordButton");
const returnToSignInButton = $("returnToSignInButton");
const dialogTitle = $("accountDialogTitle");
const dialogSubtitle = $("accountDialogSubtitle");
const passwordResetIntro = $("passwordResetIntro");
const googleButton = $("googleAuthButton");
const googleButtonLabel = $("googleAuthLabel");
const signOutButton = $("signOutButton");
const cloudDot = $("cloudStatusDot");
const cloudStatusLabel = $("cloudStatusLabel");
const cloudStatusDescription = $("cloudStatusDescription");
const cloudActivityCount = $("cloudActivityCount");
const signInTab = $("showSignIn");
const registerTab = $("showRegister");
const closeButton = $("closeAccountDialog");

const initialFields = { name: "", email: "", password: "", confirmPassword: "" };
const initialTouched = { name: false, email: false, password: false, confirmPassword: false };
const authStore = {
    mode: "signin",
    status: "idle",
    banner: { type: null, message: "" },
    fields: initialFields,
    touched: initialTouched,
    fieldValidation: validateAuthFields(initialFields, initialTouched, "signin"),
    isRegisteringTransition: false,
    currentUser: null,
    modalOpen: false,
    passwordVisible: false,
    activeRequest: null,
    cloudReady: false,
    cloud: {
        label: firebaseConfigError ? "Firebase setup required" : "Sign in to check cloud activity",
        description: firebaseConfigError || "Your account's cloud activity status will appear here.",
        count: "—",
        online: false
    }
};

let pendingRegistrationUid = null;

function setState(patch) {
    Object.assign(authStore, patch);
    render();
}

function banner(type = null, message = "") {
    return { type, message };
}

function copyFields(overrides = {}) {
    return { ...authStore.fields, ...overrides };
}

function copyTouched(overrides = {}) {
    return { ...authStore.touched, ...overrides };
}

function validationFor(fields, touched, mode = authStore.mode) {
    return validateAuthFields(fields, touched, mode);
}

function setInputValue(input, value) {
    if (input && input.value !== value) input.value = value;
}

function renderField(input, hint, key, visible = true) {
    if (!input || !hint) return;
    const touched = authStore.touched[key];
    const validation = authStore.fieldValidation[key];
    const message = visible && touched ? validation.message : "";
    hint.textContent = message;
    hint.hidden = !message;
    hint.dataset.state = validation.valid ? "valid" : "invalid";
    input.setAttribute("aria-invalid", String(Boolean(visible && touched && !validation.valid)));
}

function renderFeedback(element) {
    if (!element) return;
    const { type, message } = authStore.banner;
    element.textContent = message;
    element.dataset.kind = type || "";
    element.setAttribute("role", type === "error" ? "alert" : "status");
    element.setAttribute("aria-live", "polite");
}

function render() {
    const registering = authStore.mode === "register";
    const forgotPassword = authStore.mode === "forgot-password";
    const submitting = authStore.status === "submitting";
    const user = authStore.currentUser;

    setInputValue(nameInput, authStore.fields.name);
    setInputValue(emailInput, authStore.fields.email);
    setInputValue(passwordInput, authStore.fields.password);
    setInputValue(confirmPasswordInput, authStore.fields.confirmPassword);

    modeSwitch.hidden = forgotPassword;
    dialog.dataset.authMode = authStore.mode;
    dialogTitle.textContent = forgotPassword
        ? "Reset your password"
        : registering
            ? "Create your account"
            : "Your secure workspace";
    dialogSubtitle.textContent = forgotPassword
        ? "Recover access to your SecureText account."
        : registering
            ? "Create an account to sync your activity metadata."
            : "Sign in to sync your activity metadata across your devices.";
    passwordResetIntro.hidden = !forgotPassword;
    signInTab.classList.toggle("is-active", authStore.mode === "signin");
    registerTab.classList.toggle("is-active", registering);
    signInTab.setAttribute("aria-pressed", String(authStore.mode === "signin"));
    registerTab.setAttribute("aria-pressed", String(registering));

    nameLabel.hidden = !registering;
    nameInput.hidden = !registering;
    nameInput.required = registering;
    emailInput.required = true;
    passwordLabel.hidden = forgotPassword;
    passwordControl.hidden = forgotPassword;
    passwordHint.hidden = forgotPassword || !authStore.fieldValidation.password.message;
    passwordInput.required = !forgotPassword;
    passwordInput.minLength = 8;
    passwordInput.autocomplete = registering ? "new-password" : "current-password";
    passwordInput.placeholder = "At least 8 characters";
    passwordInput.type = authStore.passwordVisible ? "text" : "password";
    confirmPasswordLabel.hidden = !registering;
    confirmPasswordInput.hidden = !registering;
    confirmPasswordInput.required = registering;
    confirmPasswordInput.type = authStore.passwordVisible ? "text" : "password";
    confirmPasswordHint.hidden = !registering || !authStore.fieldValidation.confirmPassword.message;
    passwordToggle.hidden = forgotPassword;
    passwordToggle.textContent = authStore.passwordVisible ? "Hide" : "Show";
    passwordToggle.setAttribute("aria-label", `${authStore.passwordVisible ? "Hide" : "Show"} password`);
    passwordToggle.setAttribute("aria-pressed", String(authStore.passwordVisible));
    passwordStrength.hidden = !registering;

    renderField(nameInput, nameHint, "name", registering);
    renderField(emailInput, emailHint, "email");
    renderField(passwordInput, passwordHint, "password", !forgotPassword);
    renderField(confirmPasswordInput, confirmPasswordHint, "confirmPassword", registering);

    passwordStrength.dataset.level = authStore.fields.password.length < 8
        ? "weak"
        : passwordStrengthLevel(authStore.fields.password);
    const strengthScore = passwordStrengthScore(authStore.fields.password);
    passwordStrengthMeter.setAttribute("aria-valuenow", String(strengthScore));
    passwordStrengthFill.style.width = `${(strengthScore / 4) * 100}%`;
    passwordStrengthLabel.textContent = passwordStrengthText(passwordStrength.dataset.level);
    passwordLengthCount.textContent = `${authStore.fields.password.length} / 8`;

    submitButton.textContent = submitting
        ? requestButtonText(authStore.activeRequest)
        : authStore.mode === "register"
            ? "Create account"
            : forgotPassword
                ? "Send reset link"
                : "Sign in with email";
    submitButton.disabled = submitting;
    submitButton.dataset.loading = String(submitting && ["register", "signin", "reset"].includes(authStore.activeRequest));
    submitButton.setAttribute("aria-busy", String(submitting && ["register", "signin", "reset"].includes(authStore.activeRequest)));
    emailForm.setAttribute("aria-busy", String(submitting));

    googleButton.hidden = registering || forgotPassword;
    googleButton.disabled = submitting;
    googleButtonLabel.textContent = submitting && authStore.activeRequest === "google"
        ? "Connecting to Google..."
        : "Continue with Google";
    googleButton.dataset.loading = String(submitting && authStore.activeRequest === "google");
    googleButton.setAttribute("aria-busy", String(submitting && authStore.activeRequest === "google"));
    resetButton.hidden = authStore.mode !== "signin";
    resetButton.disabled = submitting;
    returnToSignInButton.hidden = !forgotPassword;
    returnToSignInButton.disabled = submitting;

    [nameInput, emailInput, passwordInput, confirmPasswordInput, passwordToggle,
        signInTab, registerTab, resetButton, returnToSignInButton, closeButton].forEach((element) => {
        if (element) element.disabled = submitting;
    });

    feedbackElements.forEach(renderFeedback);
    signedOutPanel.hidden = Boolean(user);
    signedInPanel.hidden = !user;
    accountButtonLabel.textContent = user
        ? user.displayName ? user.displayName.split(" ")[0] : "Account"
        : "Sign in";
    accountButton.title = firebaseConfigError
        ? "Complete Firebase configuration to enable sign-in"
        : user ? "Open your account" : "Sign in to your SecureText account";

    if (user) {
        $("accountDisplayName").textContent = user.displayName || "SecureText user";
        $("accountEmail").textContent = user.email || "";
        $("accountAvatar").textContent = (user.displayName || user.email || "S").trim().charAt(0).toUpperCase();
    }
    cloudStatusLabel.textContent = authStore.cloud.label;
    cloudStatusDescription.textContent = authStore.cloud.description;
    cloudActivityCount.textContent = authStore.cloud.count;
    cloudDot.classList.toggle("is-online", authStore.cloud.online);
    cloudDot.classList.toggle("is-offline", Boolean(user) && !authStore.cloud.online);
    signOutButton.disabled = submitting;
    signOutButton.textContent = submitting && authStore.activeRequest === "signout"
        ? "Signing out..."
        : "Sign out";

    if (dialog) {
        if (authStore.modalOpen && !dialog.open) dialog.showModal();
        else if (!authStore.modalOpen && dialog.open) dialog.close();
    }
}

function passwordStrengthScore(password) {
    return [
        password.length >= 8,
        /[a-z]/.test(password) && /[A-Z]/.test(password),
        /\d/.test(password),
        /[^A-Za-z0-9]/.test(password)
    ].filter(Boolean).length;
}

function passwordStrengthLevel(password) {
    const score = passwordStrengthScore(password);
    return score < 2 ? "fair" : score < 4 ? "strong" : "very-strong";
}

function passwordStrengthText(level) {
    const labels = {
        weak: "Use at least 8 characters",
        fair: "Add uppercase, lowercase, a number, or a symbol",
        strong: "Good password strength",
        "very-strong": "Strong password"
    };
    return labels[level];
}

function requestButtonText(request) {
    if (request === "register") return "Creating account...";
    if (request === "signin") return "Signing in...";
    if (request === "reset") return "Sending reset link...";
    return "Please wait...";
}

function setField(name, value) {
    const fields = copyFields({ [name]: value });
    const touched = copyTouched({ [name]: true });
    setState({
        fields,
        touched,
        fieldValidation: validationFor(fields, touched),
        status: "idle",
        activeRequest: null,
        banner: banner()
    });
}

function touchField(name) {
    if (authStore.touched[name]) return;
    const touched = copyTouched({ [name]: true });
    setState({
        touched,
        fieldValidation: validationFor(authStore.fields, touched),
        status: authStore.status === "error" ? "idle" : authStore.status,
        banner: authStore.status === "error" ? banner() : authStore.banner
    });
}

function setMode(mode) {
    if (authStore.status === "submitting") return;
    const fields = copyFields({ password: "", confirmPassword: "" });
    const touched = { name: false, email: false, password: false, confirmPassword: false };
    setState({
        mode,
        status: "idle",
        activeRequest: null,
        banner: banner(),
        fields,
        touched,
        fieldValidation: validationFor(fields, touched, mode),
        passwordVisible: false
    });
}

function resetModalTransientState() {
    const fields = copyFields({ password: "", confirmPassword: "" });
    const touched = { name: false, email: false, password: false, confirmPassword: false };
    return {
        mode: "signin",
        status: "idle",
        activeRequest: null,
        banner: banner(),
        fields,
        touched,
        fieldValidation: validationFor(fields, touched, "signin"),
        passwordVisible: false
    };
}

function openDialog() {
    if (authStore.status === "submitting") return;
    setState({ ...resetModalTransientState(), modalOpen: true });
}

function closeDialog() {
    if (authStore.status === "submitting") return;
    setState({ ...resetModalTransientState(), modalOpen: false });
}

function validateForSubmit() {
    const touched = { name: true, email: true, password: true, confirmPassword: true };
    const fieldValidation = validationFor(authStore.fields, touched);
    const requiredFields = authStore.mode === "register"
        ? ["name", "email", "password", "confirmPassword"]
        : authStore.mode === "forgot-password"
            ? ["email"]
            : ["email", "password"];
    const firstInvalid = requiredFields.find((field) => !fieldValidation[field].valid);

    if (firstInvalid) {
        const bannerMessage = authStore.mode === "register"
            ? "Please fix the highlighted fields before creating your account."
            : authStore.mode === "forgot-password"
                ? "Please enter a valid email address."
                : "Please fix the highlighted fields before signing in.";
        setState({
            touched,
            fieldValidation,
            status: "error",
            activeRequest: null,
            banner: banner("error", bannerMessage)
        });
        const focusTargets = {
            name: nameInput,
            email: emailInput,
            password: passwordInput,
            confirmPassword: confirmPasswordInput
        };
        focusTargets[firstInvalid]?.focus();
        return false;
    }

    setState({
        touched,
        fieldValidation,
        status: "idle",
        activeRequest: null,
        banner: banner()
    });
    return true;
}

function requireFirebaseAuth() {
    if (auth) return;
    const error = new Error("Firebase Authentication is not configured.");
    error.code = "firebase/not-configured";
    throw error;
}

function resetSensitiveFields() {
    const fields = copyFields({ password: "", confirmPassword: "" });
    const touched = { name: false, email: false, password: false, confirmPassword: false };
    return {
        fields,
        touched,
        fieldValidation: validationFor(fields, touched),
        passwordVisible: false
    };
}

function syncUserMetadata(user, displayName = user?.displayName || "") {
    if (!user || !db) return;
    const profileRef = doc(db, "users", user.uid);
    void setDoc(profileRef, {
        uid: user.uid,
        email: user.email || "",
        displayName: displayName || "",
        photoURL: user.photoURL || "",
        lastSeenAt: serverTimestamp()
    }, { merge: true }).catch((error) => {
        console.warn("SecureText user metadata sync failed:", error);
    });
}

function setCloudState(cloud, cloudReady = authStore.cloudReady) {
    setState({ cloud, cloudReady });
}

async function refreshCloudActivity(user) {
    if (!user || authStore.currentUser?.uid !== user.uid) return;
    if (!db) {
        setCloudState({
            label: "Account connected · database unavailable",
            description: firebaseConfigError || "Cloud activity could not be loaded.",
            count: "—",
            online: false
        }, false);
        return;
    }
    setCloudState({
        label: "Checking Cloud Firestore...",
        description: "Verifying access to your private account records.",
        count: "...",
        online: false
    }, false);
    try {
        const activityRef = collection(db, "users", user.uid, "activity");
        const activityQuery = query(activityRef, orderBy("createdAt", "desc"), limit(100));
        const snapshot = await getDocs(activityQuery);
        if (authStore.currentUser?.uid !== user.uid) return;
        setCloudState({
            label: "Connected to Cloud Firestore",
            description: "Your account is signed in. Only operation type, algorithm, time and completion status are stored.",
            count: String(snapshot.size),
            online: true
        }, true);
    } catch (error) {
        if (authStore.currentUser?.uid !== user.uid) return;
        setCloudState({
            label: "Account connected · database needs setup",
            description: friendlyError(error),
            count: "—",
            online: false
        }, false);
        console.error("SecureText Firestore read failed:", error);
    }
}

async function saveActivityToCloud(record) {
    const user = authStore.currentUser;
    if (!user || !db || !record) return;
    const safeRecord = {
        operation: record.operation,
        algorithm: record.algorithm,
        status: record.status,
        occurredAt: record.timestamp,
        createdAt: serverTimestamp()
    };
    try {
        await addDoc(collection(db, "users", user.uid, "activity"), safeRecord);
        await refreshCloudActivity(user);
    } catch (error) {
        console.error("Could not save SecureText activity to Firestore:", error);
        if (dialog?.open) {
            setState({
                status: "error",
                banner: banner("error", `Activity was not synced to the cloud: ${friendlyError(error)}`)
            });
        }
    }
}

window.addEventListener("securetext:activity", (event) => {
    void saveActivityToCloud(event.detail);
});

window.addEventListener("securetext:clear-cloud-activity", async () => {
    const user = authStore.currentUser;
    if (!user || !db) return;
    try {
        const activityRef = collection(db, "users", user.uid, "activity");
        const snapshot = await getDocs(activityRef);
        await Promise.all(snapshot.docs.map((item) => deleteDoc(item.ref)));
        await refreshCloudActivity(user);
        if (dialog?.open) {
            setState({ status: "success", banner: banner("success", "Your cloud activity metadata has been cleared.") });
        }
    } catch (error) {
        if (dialog?.open) {
            setState({
                status: "error",
                banner: banner("error", `Could not clear cloud activity: ${friendlyError(error)}`)
            });
        }
    }
});

nameInput?.addEventListener("input", () => setField("name", nameInput.value));
emailInput?.addEventListener("input", () => setField("email", emailInput.value));
passwordInput?.addEventListener("input", () => setField("password", passwordInput.value));
confirmPasswordInput?.addEventListener("input", () => setField("confirmPassword", confirmPasswordInput.value));
[nameInput, emailInput, passwordInput, confirmPasswordInput].forEach((input, index) => {
    const field = ["name", "email", "password", "confirmPassword"][index];
    input?.addEventListener("blur", () => touchField(field));
});

passwordToggle?.addEventListener("click", () => {
    if (authStore.status === "submitting") return;
    setState({ passwordVisible: !authStore.passwordVisible });
    passwordInput.focus();
});

signInTab?.addEventListener("click", () => setMode("signin"));
registerTab?.addEventListener("click", () => setMode("register"));
resetButton?.addEventListener("click", () => setMode("forgot-password"));
returnToSignInButton?.addEventListener("click", () => setMode("signin"));
accountButton?.addEventListener("click", openDialog);
closeButton?.addEventListener("click", closeDialog);
dialog?.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog();
});
dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog();
});

emailForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (authStore.status === "submitting" || !validateForSubmit()) return;

    const request = authStore.mode === "register"
        ? "register"
        : authStore.mode === "forgot-password"
            ? "reset"
            : "signin";
    setState({
        status: "submitting",
        activeRequest: request,
        banner: banner()
    });

    if (request === "reset") {
        try {
            requireFirebaseAuth();
            await sendPasswordResetEmail(auth, authStore.fields.email.trim());
            setState({
                status: "success",
                activeRequest: null,
                banner: banner("success", "Check your inbox for a secure password reset link. If no email arrives, check your spam folder.")
            });
        } catch (error) {
            setState({
                status: "error",
                activeRequest: null,
                banner: banner("error", getAuthErrorMessage(error))
            });
        }
        return;
    }

    let createdUser = null;
    try {
        requireFirebaseAuth();
        const email = authStore.fields.email.trim();
        const password = authStore.fields.password;

        if (request === "register") {
            setState({ isRegisteringTransition: true });
            const credential = await createUserWithEmailAndPassword(auth, email, password);
            createdUser = credential.user;
            pendingRegistrationUid = createdUser.uid;
            syncUserMetadata(createdUser, authStore.fields.name.trim());
            const displayName = authStore.fields.name.trim();
            if (displayName) {
                void updateProfile(createdUser, { displayName }).catch((error) => {
                    console.warn("SecureText profile display name could not be updated:", error);
                });
            }
            await signOut(auth);
            const fields = copyFields({ password: "", confirmPassword: "" });
            const touched = { name: false, email: false, password: false, confirmPassword: false };
            setState({
                mode: "signin",
                status: "success",
                activeRequest: null,
                banner: banner("success", "Account created successfully. Please sign in to continue."),
                fields,
                touched,
                fieldValidation: validationFor(fields, touched, "signin"),
                isRegisteringTransition: false,
                currentUser: null,
                passwordVisible: false
            });
            return;
        }

        const credential = await signInWithEmailAndPassword(auth, email, password);
        pendingRegistrationUid = null;
        const fields = copyFields({ password: "", confirmPassword: "" });
        const touched = { name: false, email: false, password: false, confirmPassword: false };
        setState({
            ...resetSensitiveFields(),
            currentUser: credential.user,
            modalOpen: false,
            status: "success",
            activeRequest: null,
            banner: banner(),
            fields,
            touched,
            fieldValidation: validationFor(fields, touched, "signin"),
            cloudReady: false,
            cloud: {
                label: "Checking Cloud Firestore...",
                description: "Verifying access to your private account records.",
                count: "...",
                online: false
            }
        });
        syncUserMetadata(credential.user);
        void refreshCloudActivity(credential.user);
    } catch (error) {
        if (createdUser) {
            const authenticatedUser = auth?.currentUser || null;
            pendingRegistrationUid = null;
            setState({
                ...resetSensitiveFields(),
                mode: "signin",
                status: "error",
                activeRequest: null,
                banner: banner("error", "Your account was created, but automatic sign-out failed. Please sign out before signing in."),
                currentUser: authenticatedUser,
                isRegisteringTransition: false,
                modalOpen: true
            });
            if (authenticatedUser) {
                syncUserMetadata(authenticatedUser);
                void refreshCloudActivity(authenticatedUser);
            }
        } else {
            setState({
                status: "error",
                activeRequest: null,
                isRegisteringTransition: false,
                banner: banner("error", getAuthErrorMessage(error))
            });
        }
    }
});

googleButton?.addEventListener("click", async () => {
    if (authStore.status === "submitting") return;
    setState({ status: "submitting", activeRequest: "google", banner: banner() });
    try {
        requireFirebaseAuth();
        const credential = await signInWithPopup(auth, googleProvider);
        pendingRegistrationUid = null;
        const fields = copyFields({ password: "", confirmPassword: "" });
        const touched = { name: false, email: false, password: false, confirmPassword: false };
        setState({
            currentUser: credential.user,
            modalOpen: false,
            status: "success",
            activeRequest: null,
            banner: banner(),
            fields,
            touched,
            fieldValidation: validationFor(fields, touched, "signin"),
            passwordVisible: false,
            cloudReady: false,
            cloud: {
                label: "Checking Cloud Firestore...",
                description: "Verifying access to your private account records.",
                count: "...",
                online: false
            }
        });
        syncUserMetadata(credential.user);
        void refreshCloudActivity(credential.user);
    } catch (error) {
        const message = getAuthErrorMessage(error);
        setState({
            status: message ? "error" : "idle",
            activeRequest: null,
            banner: message ? banner("error", message) : banner("info", "Google sign-in was cancelled.")
        });
    }
});

signOutButton?.addEventListener("click", async () => {
    if (authStore.status === "submitting") return;
    setState({ status: "submitting", activeRequest: "signout", banner: banner() });
    try {
        requireFirebaseAuth();
        await signOut(auth);
        pendingRegistrationUid = null;
        setState({
            currentUser: null,
            status: "success",
            activeRequest: null,
            banner: banner("success", "You have signed out."),
            cloudReady: false,
            cloud: {
                label: firebaseConfigError ? "Firebase setup required" : "Sign in to check cloud activity",
                description: firebaseConfigError || "Your account's cloud activity status will appear here.",
                count: "—",
                online: false
            }
        });
    } catch (error) {
        setState({
            status: "error",
            activeRequest: null,
            banner: banner("error", getAuthErrorMessage(error))
        });
    }
});

function handleAuthStateChanged(user) {
    if (authStore.isRegisteringTransition) return;
    if (user && pendingRegistrationUid === user.uid) return;
    const userChanged = authStore.currentUser?.uid !== user?.uid;
    if (!userChanged) return;

    if (!user) {
        setState({
            currentUser: null,
            cloudReady: false,
            cloud: {
                label: firebaseConfigError ? "Firebase setup required" : "Sign in to check cloud activity",
                description: firebaseConfigError || "Your account's cloud activity status will appear here.",
                count: "—",
                online: false
            }
        });
        return;
    }

    setState({
        currentUser: user,
        cloudReady: false,
        cloud: {
            label: "Checking Cloud Firestore...",
            description: "Verifying access to your private account records.",
            count: "...",
            online: false
        }
    });
    syncUserMetadata(user);
    void refreshCloudActivity(user);
}

if (auth) {
    onAuthStateChanged(auth, handleAuthStateChanged, (error) => {
        setState({
            status: "error",
            banner: banner("error", getAuthErrorMessage(error))
        });
        console.error("SecureText authentication state listener failed:", error);
    });
}

render();

window.secureTextAuth = {
    get currentUser() { return authStore.currentUser; },
    get cloudReady() { return authStore.cloudReady; }
};
