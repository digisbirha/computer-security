import { auth, db, storage, firebaseConfigError } from "../firebase/firebase.js";
import { caesarTransform, isValidSubstitutionKey, substitutionTransform } from "../crypto/cipher-helpers.mjs";
import { decryptText as decryptAesText, encryptText as encryptAesText } from "../crypto/aes-text.mjs";
import { createUserFileManager } from "./user-file-manager.js";
import {
    EmailAuthProvider,
    onAuthStateChanged,
    reauthenticateWithCredential,
    sendEmailVerification,
    sendPasswordResetEmail,
    signOut,
    updatePassword,
    updateProfile
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const views = {
    overview: "overviewView",
    tools: "toolsView",
    files: "userFilesView",
    activity: "activityView",
    notifications: "notificationsView",
    records: "recordsView",
    tips: "tipsView",
    help: "helpView",
    about: "aboutView",
    profile: "profileView"
};
let activityRecords = [];
let savedRecords = [];
let currentUserId = "";
let recordsPage = 0;
let selectedSavedRecordId = null;
let dashboardUser = null;
let selectedToolCipher = "caesar";
let lastToolOutputEncrypted = false;
let activityPage = 0;
const ACTIVITY_PAGE_SIZE = 20;
const SAVED_RECORDS_STORAGE_KEY = "securetext.saved-records.v1";
const NOTIFICATION_READ_STORAGE_KEY = "securetext.read-notifications.v1";
const savedRecordCipherIds = new Set(["caesar", "mono", "am-caesar", "am-mono", "aes"]);
let notificationReadIds = new Set();
let notificationFilter = "all";

const activitySearch = document.getElementById("activitySearch");
const activityOperation = document.getElementById("activityOperation");
const activityAlgorithm = document.getElementById("activityAlgorithm");
const activityDateRange = document.getElementById("activityDateRange");
const activityRange = document.getElementById("activityRange");
const recordSearch = document.getElementById("recordSearch");
const recordCipherFilter = document.getElementById("recordCipherFilter");
const recordActionFilter = document.getElementById("recordActionFilter");
const recordDateFilter = document.getElementById("recordDateFilter");
const savedRecordsRows = document.getElementById("savedRecordsRows");
const userFileManager = createUserFileManager({ db, storage });

const toolFileDropzone = document.getElementById("toolFileDropzone");
const toolFileChooseButton = document.getElementById("toolFileChooseButton");
const toolFileOpenLibrary = document.getElementById("toolFileOpenLibrary");
const toolFileStatus = document.getElementById("toolFileStatus");
const toolFileInput = document.getElementById("userFileInput");

toolFileChooseButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    toolFileInput?.click();
});
toolFileDropzone?.addEventListener("click", () => toolFileInput?.click());
toolFileDropzone?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toolFileInput?.click();
    }
});
["dragenter", "dragover"].forEach((eventName) => {
    toolFileDropzone?.addEventListener(eventName, (event) => {
        event.preventDefault();
        toolFileDropzone.classList.add("is-dragging");
    });
});
["dragleave", "drop"].forEach((eventName) => {
    toolFileDropzone?.addEventListener(eventName, (event) => {
        event.preventDefault();
        toolFileDropzone.classList.remove("is-dragging");
    });
});
toolFileDropzone?.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (typeof userFileManager.openUpload === "function") {
        userFileManager.openUpload(file);
    } else if (typeof DataTransfer !== "undefined") {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        toolFileInput.files = transfer.files;
        toolFileInput.dispatchEvent(new Event("change", { bubbles: true }));
    }
});
toolFileOpenLibrary?.addEventListener("click", () => showView("files"));

function showView(viewName) {
    Object.entries(views).forEach(([name, id]) => {
        document.getElementById(id).hidden = name !== viewName;
    });
    document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
        button.classList.toggle("active", button.dataset.view === viewName);
    });
}

document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
});
document.querySelectorAll("[data-view-target]").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.viewTarget));
});
document.getElementById("helpExpandAll")?.addEventListener("click", (event) => {
    const button = event.currentTarget;
    const isExpanding = button.getAttribute("aria-expanded") !== "true";
    document.querySelectorAll(".help-faq").forEach((faq) => { faq.open = isExpanding; });
    button.setAttribute("aria-expanded", String(isExpanding));
    document.getElementById("helpExpandAllLabel").textContent = isExpanding ? "Collapse All" : "View All";
});
document.querySelectorAll("[data-notification-filter]").forEach((button) => {
    button.addEventListener("click", () => {
        notificationFilter = button.dataset.notificationFilter;
        document.querySelectorAll("[data-notification-filter]").forEach((filterButton) => {
            filterButton.setAttribute("aria-pressed", String(filterButton === button));
        });
        renderNotifications();
    });
});
document.getElementById("markAllNotificationsRead")?.addEventListener("click", () => {
    getNotifications().forEach((notification) => notificationReadIds.add(notification.id));
    saveNotificationReadIds();
    renderNotifications();
});
document.getElementById("notificationList")?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-notification-action]");
    if (!button) return;
    const notification = getNotifications().find((item) => item.id === button.dataset.notificationId);
    if (!notification) return;
    if (button.dataset.notificationAction === "toggle-read") {
        if (notificationReadIds.has(notification.id)) notificationReadIds.delete(notification.id);
        else notificationReadIds.add(notification.id);
        saveNotificationReadIds();
        renderNotifications();
    } else if (button.dataset.notificationAction === "details") {
        notificationReadIds.add(notification.id);
        saveNotificationReadIds();
        if (notification.category === "security") {
            showView("profile");
        } else {
            activityOperation.value = notification.operation;
            activitySearch.value = "";
            showView("activity");
            renderActivity(activityRecords);
        }
        renderNotifications();
    }
});
document.getElementById("viewAllActivity")?.addEventListener("click", () => showView("activity"));
const profileButton = document.getElementById("profileButton");
const profileMenu = document.getElementById("profileMenu");
const dashboardThemeToggle = document.getElementById("dashboardThemeToggle");
const DASHBOARD_THEME_STORAGE_KEY = "securetext.theme.v1";

function applyDashboardTheme(theme, persist = false) {
    const selectedTheme = theme === "light" ? "light" : "dark";
    const isDark = selectedTheme === "dark";
    document.documentElement.dataset.theme = selectedTheme;
    document.body.dataset.theme = selectedTheme;
    document.querySelector('meta[name="theme-color"]').content = isDark ? "#071B2D" : "#F4F7FB";
    dashboardThemeToggle.setAttribute("aria-checked", String(isDark));
    dashboardThemeToggle.setAttribute("aria-label", `${isDark ? "Dark" : "Light"} mode enabled`);
    document.getElementById("dashboardThemeState").textContent = isDark ? "Enabled" : "Disabled";

    if (!persist) return;
    try {
        localStorage.setItem(DASHBOARD_THEME_STORAGE_KEY, selectedTheme);
    } catch (error) {
        const feedback = document.getElementById("dashboardFeedback");
        feedback.textContent = `Theme changed, but this browser could not save the preference: ${error.message || "Storage unavailable."}`;
        feedback.dataset.kind = "warning";
        feedback.hidden = false;
        console.error("SecureText dashboard theme preference could not be saved:", error);
    }
}

let initialDashboardTheme = "dark";
try {
    const savedTheme = localStorage.getItem(DASHBOARD_THEME_STORAGE_KEY);
    if (savedTheme === "light" || savedTheme === "dark") initialDashboardTheme = savedTheme;
} catch (error) {
    console.warn("SecureText dashboard could not read the saved theme preference:", error);
}
applyDashboardTheme(initialDashboardTheme);
dashboardThemeToggle?.addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyDashboardTheme(nextTheme, true);
});

function setProfileMenuOpen(isOpen) {
    profileMenu.hidden = !isOpen;
    profileButton.setAttribute("aria-expanded", String(isOpen));
}

profileButton?.addEventListener("click", () => setProfileMenuOpen(profileMenu.hidden));
document.addEventListener("click", (event) => {
    if (!profileMenu.contains(event.target) && !profileButton.contains(event.target)) setProfileMenuOpen(false);
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !profileMenu.hidden) {
        setProfileMenuOpen(false);
        profileButton.focus();
    }
});
document.querySelectorAll("[data-profile-menu-view]").forEach((button) => {
    button.addEventListener("click", () => {
        const view = button.dataset.profileMenuView === "settings" ? "profile" : button.dataset.profileMenuView;
        showView(view);
        setProfileMenuOpen(false);
        if (button.dataset.profileMenuView === "settings") {
            document.getElementById("profileActionsHeading")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    });
});
document.getElementById("manageProfile")?.addEventListener("click", () => showView("profile"));
document.getElementById("securityStatusTag")?.addEventListener("click", () => showView("profile"));
document.getElementById("activityNotifications")?.addEventListener("click", () => showView("notifications"));
document.getElementById("profileViewActivity")?.addEventListener("click", () => showView("activity"));
document.getElementById("profileExportActivity")?.addEventListener("click", () => exportActivity(activityRecords));
const profileDetailsForm = document.getElementById("profileDetailsForm");
const profileDetailsFeedback = document.getElementById("profileDetailsFeedback");
profileDetailsForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = auth?.currentUser;
    const displayName = document.getElementById("profileDisplayName").value.trim();
    const photoURL = document.getElementById("profilePhotoUrl").value.trim();
    const submitButton = profileDetailsForm.querySelector("button[type='submit']");
    profileDetailsFeedback.hidden = true;
    if (!user) {
        profileDetailsFeedback.textContent = "Sign in again before updating your profile.";
        profileDetailsFeedback.dataset.kind = "error";
        profileDetailsFeedback.hidden = false;
        return;
    }
    if (!displayName) {
        document.getElementById("profileDisplayName").focus();
        return;
    }
    if (photoURL) {
        try {
            if (new URL(photoURL).protocol !== "https:") throw new Error("Use an HTTPS image URL.");
        } catch (error) {
            profileDetailsFeedback.textContent = error.message || "Enter a valid HTTPS photo URL.";
            profileDetailsFeedback.dataset.kind = "error";
            profileDetailsFeedback.hidden = false;
            return;
        }
    }
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    try {
        await updateProfile(user, { displayName, photoURL });
        const initial = displayName.charAt(0).toUpperCase();
        document.getElementById("profileName").textContent = displayName;
        document.getElementById("profileMenuName").textContent = displayName;
        document.getElementById("profileMenuAvatar").textContent = initial;
        document.getElementById("profileAvatar").textContent = initial;
        document.getElementById("profileAvatarLarge").textContent = initial;
        document.getElementById("welcomeName").textContent = `Welcome back, ${displayName}!`;
        const photo = document.getElementById("profilePhoto");
        const avatar = document.getElementById("profileAvatarLarge");
        if (photoURL) {
            photo.src = photoURL;
            photo.alt = `${displayName} profile photo`;
            photo.hidden = false;
            avatar.hidden = true;
            photo.addEventListener("error", () => {
                photo.hidden = true;
                avatar.hidden = false;
            }, { once: true });
        } else {
            photo.hidden = true;
            photo.removeAttribute("src");
            avatar.hidden = false;
        }
        try {
            await setDoc(doc(db, "users", user.uid), {
                uid: user.uid,
                email: user.email || "",
                displayName,
                photoURL,
                lastSeenAt: serverTimestamp()
            }, { merge: true });
            profileDetailsFeedback.textContent = "Profile changes saved.";
            profileDetailsFeedback.dataset.kind = "success";
        } catch (error) {
            profileDetailsFeedback.textContent = `Profile saved, but cloud sync failed: ${error.message || "Try again later."}`;
            profileDetailsFeedback.dataset.kind = "error";
        }
        profileDetailsFeedback.hidden = false;
    } catch (error) {
        profileDetailsFeedback.textContent = error.message || "Profile changes could not be saved.";
        profileDetailsFeedback.dataset.kind = "error";
        profileDetailsFeedback.hidden = false;
    } finally {
        submitButton.disabled = false;
        submitButton.removeAttribute("aria-busy");
    }
});

const profilePasswordForm = document.getElementById("profilePasswordForm");
const profilePasswordFeedback = document.getElementById("profilePasswordFeedback");
const passwordRules = {
    length: (password) => password.length >= 8,
    case: (password) => /[a-z]/.test(password) && /[A-Z]/.test(password),
    number: (password) => /\d/.test(password),
    symbol: (password) => /[^A-Za-z0-9]/.test(password)
};

function updateProfilePasswordRules() {
    const password = document.getElementById("profileNewPassword").value;
    Object.entries(passwordRules).forEach(([rule, check]) => {
        document.getElementById(`profilePasswordRule${rule[0].toUpperCase()}${rule.slice(1)}`).dataset.valid = String(check(password));
    });
    return Object.values(passwordRules).every((check) => check(password));
}

profilePasswordForm?.addEventListener("input", updateProfilePasswordRules);
profilePasswordForm?.addEventListener("reset", () => {
    profilePasswordFeedback.hidden = true;
    window.setTimeout(updateProfilePasswordRules);
});
profilePasswordForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = auth?.currentUser;
    const currentPassword = document.getElementById("profileCurrentPassword").value;
    const newPassword = document.getElementById("profileNewPassword").value;
    const confirmPassword = document.getElementById("profileConfirmPassword").value;
    const submitButton = profilePasswordForm.querySelector("button[type='submit']");
    profilePasswordFeedback.hidden = true;
    if (!user?.email || !user.providerData.some((provider) => provider.providerId === "password")) {
        profilePasswordFeedback.textContent = "Password changes are managed by your sign-in provider.";
        profilePasswordFeedback.dataset.kind = "error";
        profilePasswordFeedback.hidden = false;
        return;
    }
    if (!currentPassword) {
        document.getElementById("profileCurrentPassword").focus();
        return;
    }
    if (!updateProfilePasswordRules()) {
        document.getElementById("profileNewPassword").focus();
        profilePasswordFeedback.textContent = "Meet every password requirement before continuing.";
        profilePasswordFeedback.dataset.kind = "error";
        profilePasswordFeedback.hidden = false;
        return;
    }
    if (newPassword !== confirmPassword) {
        document.getElementById("profileConfirmPassword").focus();
        profilePasswordFeedback.textContent = "The new passwords do not match.";
        profilePasswordFeedback.dataset.kind = "error";
        profilePasswordFeedback.hidden = false;
        return;
    }
    if (currentPassword === newPassword) {
        profilePasswordFeedback.textContent = "Choose a new password different from your current one.";
        profilePasswordFeedback.dataset.kind = "error";
        profilePasswordFeedback.hidden = false;
        return;
    }
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    try {
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
        profilePasswordForm.reset();
        profilePasswordFeedback.textContent = "Password updated successfully.";
        profilePasswordFeedback.dataset.kind = "success";
        profilePasswordFeedback.hidden = false;
    } catch (error) {
        profilePasswordFeedback.textContent = error.code === "auth/wrong-password"
            ? "The current password is incorrect."
            : error.message || "Password could not be updated.";
        profilePasswordFeedback.dataset.kind = "error";
        profilePasswordFeedback.hidden = false;
    } finally {
        submitButton.disabled = false;
        submitButton.removeAttribute("aria-busy");
    }
});
document.getElementById("profileResendVerification")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const feedback = document.getElementById("profileVerificationFeedback");
    if (!auth?.currentUser) return;
    button.disabled = true;
    feedback.hidden = true;
    try {
        await sendEmailVerification(auth.currentUser);
        feedback.textContent = "Verification email sent. Check your inbox.";
        feedback.dataset.kind = "success";
        feedback.hidden = false;
    } catch (error) {
        feedback.textContent = error.message || "Verification email could not be sent.";
        feedback.dataset.kind = "error";
        feedback.hidden = false;
    } finally {
        button.disabled = false;
    }
});
document.getElementById("profilePasswordReset")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const feedback = document.getElementById("profilePasswordFeedback");
    if (!auth || !dashboardUser?.email) return;
    button.disabled = true;
    feedback.hidden = true;
    try {
        await sendPasswordResetEmail(auth, dashboardUser.email);
        feedback.textContent = `Password reset link sent to ${dashboardUser.email}.`;
        feedback.dataset.kind = "success";
        feedback.hidden = false;
    } catch (error) {
        feedback.textContent = error.message || "Password reset email could not be sent.";
        feedback.dataset.kind = "error";
        feedback.hidden = false;
    } finally {
        button.disabled = false;
    }
});
activitySearch?.addEventListener("input", () => renderActivity(activityRecords));
activityOperation?.addEventListener("change", () => renderActivity(activityRecords));
activityAlgorithm?.addEventListener("change", () => renderActivity(activityRecords));
activityDateRange?.addEventListener("change", () => renderActivity(activityRecords));
document.getElementById("activityFilterForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    activityPage = 0;
    renderActivity(activityRecords);
});
activityRange?.addEventListener("change", () => renderActivityChart(activityRecords));
document.querySelectorAll("[data-history-range]").forEach((button) => {
    button.addEventListener("click", () => {
        document.querySelectorAll("[data-history-range]").forEach((item) => {
            const active = item === button;
            item.setAttribute("aria-pressed", String(active));
        });
        activityPage = 0;
        renderActivityChart(filterActivityRecords(activityRecords, { includeSearch: false, includeDate: false }), "history");
    });
});
document.getElementById("activityPreviousPage")?.addEventListener("click", () => {
    activityPage = Math.max(0, activityPage - 1);
    renderActivityTable(filterActivityRecords(activityRecords));
});
document.getElementById("activityNextPage")?.addEventListener("click", () => {
    activityPage += 1;
    renderActivityTable(filterActivityRecords(activityRecords));
});
document.getElementById("exportActivityButton")?.addEventListener("click", () => exportActivity(filterActivityRecords(activityRecords)));
document.getElementById("activityRows")?.addEventListener("click", (event) => void handleActivityAction(event));
document.getElementById("activityTipsButton")?.addEventListener("click", () => showView("tips"));
document.getElementById("closeActivityDetails")?.addEventListener("click", () => document.getElementById("activityDetailsDialog").close());
document.getElementById("closeActivityDetailsAction")?.addEventListener("click", () => document.getElementById("activityDetailsDialog").close());
document.getElementById("activityDetailsDialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
});
recordSearch?.addEventListener("input", () => renderSavedRecords(currentUserId));
recordCipherFilter?.addEventListener("change", () => renderSavedRecords(currentUserId));
recordActionFilter?.addEventListener("change", () => renderSavedRecords(currentUserId));
recordDateFilter?.addEventListener("change", () => renderSavedRecords(currentUserId));
document.getElementById("recordsFilterForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    recordsPage = 0;
    renderSavedRecords(currentUserId);
});
savedRecordsRows?.addEventListener("click", (event) => void handleSavedRecordAction(event));
document.getElementById("recordsPreviousPage")?.addEventListener("click", () => {
    recordsPage = Math.max(0, recordsPage - 1);
    renderSavedRecords(currentUserId);
});
document.getElementById("recordsNextPage")?.addEventListener("click", () => {
    recordsPage += 1;
    renderSavedRecords(currentUserId);
});
document.getElementById("exportSavedRecords")?.addEventListener("click", () => exportSavedRecordList(getFilteredSavedRecords()));
document.getElementById("copyRecordDetail")?.addEventListener("click", () => void runSelectedRecordAction("copy"));
document.getElementById("openRecordDetail")?.addEventListener("click", () => openSelectedRecord());
document.getElementById("downloadRecordDetail")?.addEventListener("click", () => downloadSavedRecord(savedRecords.find((record) => record.id === selectedSavedRecordId)));
window.addEventListener("storage", (event) => {
    if (currentUserId && event.key === `${SAVED_RECORDS_STORAGE_KEY}:${currentUserId}`) renderSavedRecords(currentUserId);
});

const toolPlaintext = document.getElementById("toolPlaintext");
const toolCiphertext = document.getElementById("toolCiphertext");
const toolShift = document.getElementById("toolShift");
const toolShiftRange = document.getElementById("toolShiftRange");
const toolSubstitutionKey = document.getElementById("toolSubstitutionKey");
const toolAesPassword = document.getElementById("toolAesPassword");
const toolStatus = document.getElementById("toolStatus");
const toolCipherSelect = document.getElementById("toolCipherSelect");

function setToolStatus(message, kind = "info") {
    toolStatus.textContent = message;
    toolStatus.dataset.kind = kind;
}

function setToolCipher(cipher) {
    selectedToolCipher = ["mono", "aes"].includes(cipher) ? cipher : "caesar";
    toolCipherSelect.value = selectedToolCipher;
    document.getElementById("toolCaesarKeyPanel").hidden = selectedToolCipher !== "caesar";
    document.getElementById("toolMonoKeyPanel").hidden = selectedToolCipher !== "mono";
    document.getElementById("toolAesKeyPanel").hidden = selectedToolCipher !== "aes";
    document.getElementById("toolCipherDescription").textContent = selectedToolCipher === "aes"
        ? "Authenticated encryption · UTF-8 · 256-bit key"
        : selectedToolCipher === "mono"
            ? "Learning cipher · English A–Z · custom alphabet"
            : "Learning cipher · English A–Z · shift 0–25";
    updateToolDetails();
}

function updateToolDetails() {
    const algorithm = getToolAlgorithmName();
    document.getElementById("toolShiftHint").textContent = `Shift value: ${toolShift.value} (0–25).`;
    const keyDescription = selectedToolCipher === "caesar"
        ? `Shift: ${toolShift.value}`
        : selectedToolCipher === "mono" ? "Custom 26-letter alphabet" : "Password stays in this browser";
    document.getElementById("toolOperationDetails").textContent = `Algorithm: ${algorithm} · ${keyDescription} · Ready.`;
    document.getElementById("toolHowItWorks").textContent = selectedToolCipher === "caesar"
        ? `Caesar shifts each English letter by ${toolShift.value}. A shift of 3 maps A → D.`
        : selectedToolCipher === "mono"
            ? "Substitution replaces each English letter using its position in the custom alphabet."
            : "AES-GCM authenticates encrypted UTF-8 text. Save the password separately; it cannot be recovered.";
}

function getToolAlgorithmName() {
    return selectedToolCipher === "aes"
        ? "AES-256-GCM"
        : selectedToolCipher === "mono" ? "Monoalphabetic Substitution" : "Caesar Cipher";
}

function updateToolCounts() {
    const wordCount = (value) => value.trim() ? value.trim().split(/\s+/).length : 0;
    document.getElementById("toolPlainCount").textContent = `${toolPlaintext.value.length.toLocaleString()} characters · ${wordCount(toolPlaintext.value)} words`;
    document.getElementById("toolCipherCount").textContent = `${toolCiphertext.value.length.toLocaleString()} characters · ${wordCount(toolCiphertext.value)} words`;
}

async function logToolActivity(operation) {
    if (!dashboardUser || !db) return;
    try {
        await addDoc(collection(db, "users", dashboardUser.uid, "activity"), {
            operation,
            algorithm: getToolAlgorithmName(),
            status: "Completed",
            occurredAt: new Date().toISOString(),
            createdAt: serverTimestamp()
        });
    } catch (error) {
        console.error("Could not sync tool activity metadata:", error);
        setToolStatus("Operation completed locally; activity sync is unavailable.", "warning");
    }
}

function openTools(action = "encrypt", cipher = selectedToolCipher) {
    setView("tools");
    setToolCipher(cipher);
    window.requestAnimationFrame(() => (action === "decrypt" ? toolCiphertext : toolPlaintext).focus({ preventScroll: true }));
}

function setView(viewName) {
    showView(viewName);
}

toolCipherSelect?.addEventListener("change", () => setToolCipher(toolCipherSelect.value));
document.querySelectorAll("[data-open-tool]").forEach((button) => {
    button.addEventListener("click", () => openTools(button.dataset.openTool, button.dataset.toolCipher));
});
toolShift?.addEventListener("input", () => {
    const value = Math.max(0, Math.min(25, Number(toolShift.value) || 0));
    toolShift.value = String(value);
    toolShiftRange.value = String(value);
    updateToolDetails();
});
toolShiftRange?.addEventListener("input", () => {
    toolShift.value = toolShiftRange.value;
    updateToolDetails();
});
toolAesPassword?.addEventListener("input", () => {
    document.getElementById("toolAesHint").textContent = toolAesPassword.value.length >= 8
        ? "Password ready. It is used only for this operation."
        : "Use at least 8 characters. The password is never saved.";
});
document.getElementById("toolShiftDown")?.addEventListener("click", () => {
    toolShift.value = String(Math.max(0, Number(toolShift.value) - 1));
    toolShift.dispatchEvent(new Event("input", { bubbles: true }));
});
document.getElementById("toolShiftUp")?.addEventListener("click", () => {
    toolShift.value = String(Math.min(25, Number(toolShift.value) + 1));
    toolShift.dispatchEvent(new Event("input", { bubbles: true }));
});
toolSubstitutionKey?.addEventListener("input", () => {
    const valid = isValidSubstitutionKey(toolSubstitutionKey.value);
    document.getElementById("toolSubstitutionHint").textContent = valid
        ? "Valid key: all 26 letters appear once."
        : "Enter every A–Z letter exactly once.";
    document.getElementById("toolSubstitutionHint").dataset.state = valid ? "valid" : "invalid";
});
document.getElementById("toolGenerateSubstitution")?.addEventListener("click", () => {
    if (!window.crypto?.getRandomValues) {
        setToolStatus("A secure random generator is unavailable in this browser.", "error");
        return;
    }
    const letters = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    const randomValue = new Uint32Array(1);
    for (let index = letters.length - 1; index > 0; index -= 1) {
        const range = 0x100000000;
        const limit = range - (range % (index + 1));
        do {
            window.crypto.getRandomValues(randomValue);
        } while (randomValue[0] >= limit);
        const swapIndex = randomValue[0] % (index + 1);
        [letters[index], letters[swapIndex]] = [letters[swapIndex], letters[index]];
    }
    toolSubstitutionKey.value = letters.join("");
    toolSubstitutionKey.dispatchEvent(new Event("input", { bubbles: true }));
});
toolPlaintext?.addEventListener("input", updateToolCounts);
toolCiphertext?.addEventListener("input", updateToolCounts);
document.getElementById("toolLoadSample")?.addEventListener("click", () => {
    toolPlaintext.value = "Hello, Secure World!";
    toolCiphertext.value = "";
    updateToolCounts();
    setToolStatus("Sample loaded. Choose a cipher and encrypt it.");
});
document.getElementById("toolSwap")?.addEventListener("click", () => {
    [toolPlaintext.value, toolCiphertext.value] = [toolCiphertext.value, toolPlaintext.value];
    updateToolCounts();
    setToolStatus("Plaintext and ciphertext swapped.");
});
document.getElementById("toolEncrypt")?.addEventListener("click", async () => {
    try {
        const text = toolPlaintext.value;
        if (!text.trim()) throw new Error("Enter plaintext before encrypting.");
        if (selectedToolCipher === "caesar") {
            const shift = Number(toolShift.value);
            if (!Number.isInteger(shift) || shift < 0 || shift > 25) throw new Error("The Caesar shift must be from 0 to 25.");
            toolCiphertext.value = caesarTransform(text, shift);
        } else if (selectedToolCipher === "mono") {
            toolCiphertext.value = substitutionTransform(text, toolSubstitutionKey.value);
        } else {
            toolCiphertext.value = await encryptAesText(text, toolAesPassword.value);
        }
        updateToolCounts();
        updateToolDetails();
        setToolStatus(selectedToolCipher === "aes"
            ? "Encrypted locally with AES-256-GCM. Keep your password safe; only operation metadata is synced."
            : "Encrypted in this browser. Only operation metadata is synced.", "success");
        void logToolActivity("Encryption");
    } catch (error) {
        setToolStatus(error.message, "error");
    }
});
document.getElementById("toolDecrypt")?.addEventListener("click", async () => {
    try {
        const text = toolCiphertext.value;
        if (!text.trim()) throw new Error("Enter ciphertext before decrypting.");
        if (selectedToolCipher === "caesar") {
            const shift = Number(toolShift.value);
            if (!Number.isInteger(shift) || shift < 0 || shift > 25) throw new Error("The Caesar shift must be from 0 to 25.");
            toolPlaintext.value = caesarTransform(text, shift, -1);
        } else if (selectedToolCipher === "mono") {
            toolPlaintext.value = substitutionTransform(text, toolSubstitutionKey.value, true);
        } else {
            toolPlaintext.value = await decryptAesText(text, toolAesPassword.value);
        }
        updateToolCounts();
        updateToolDetails();
        setToolStatus("Decrypted in this browser. Only operation metadata is synced.", "success");
        void logToolActivity("Decryption");
    } catch (error) {
        setToolStatus(error.message, "error");
    }
});
document.getElementById("toolClear")?.addEventListener("click", () => {
    toolPlaintext.value = "";
    toolCiphertext.value = "";
    updateToolCounts();
    setToolStatus("Editors cleared.");
});
document.getElementById("toolCopyResult")?.addEventListener("click", async () => {
    if (!toolCiphertext.value) {
        setToolStatus("There is no ciphertext to copy.", "error");
        return;
    }
    try {
        await navigator.clipboard.writeText(toolCiphertext.value);
        setToolStatus("Ciphertext copied to clipboard.", "success");
    } catch {
        setToolStatus("Clipboard access was denied by the browser.", "error");
    }
});
document.getElementById("toolPaste")?.addEventListener("click", async () => {
    try {
        toolPlaintext.value = await navigator.clipboard.readText();
        updateToolCounts();
        setToolStatus("Text pasted into the plaintext editor.", "success");
        toolPlaintext.focus();
    } catch {
        setToolStatus("Clipboard access was denied by the browser.", "error");
    }
});
document.getElementById("toolSave")?.addEventListener("click", () => {
    if (!toolCiphertext.value.trim()) {
        setToolStatus("Encrypt a message before saving a record.", "error");
        return;
    }
    if (!currentUserId) {
        setToolStatus("Sign in to save encrypted records to this account.", "error");
        return;
    }
    try {
        const storageKey = `${SAVED_RECORDS_STORAGE_KEY}:${currentUserId}`;
        const records = JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (!Array.isArray(records)) throw new Error("Saved record storage has an invalid format.");
        const record = {
            id: crypto.randomUUID(),
            title: `${getToolAlgorithmName()} · ${new Date().toLocaleString()}`,
            cipherId: selectedToolCipher,
            algorithm: getToolAlgorithmName(),
            ciphertext: toolCiphertext.value,
            createdAt: new Date().toISOString()
        };
        localStorage.setItem(storageKey, JSON.stringify([record, ...records]));
        renderSavedRecords(currentUserId);
        setToolStatus("Encrypted output saved on this device. Passwords and plaintext are not saved.", "success");
    } catch (error) {
        setToolStatus(`Could not save this record: ${error.message}`, "error");
    }
});
document.getElementById("toolDownload")?.addEventListener("click", () => {
    if (!toolCiphertext.value) {
        setToolStatus("There is no ciphertext to download.", "error");
        return;
    }
    const blob = new Blob([toolCiphertext.value], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = selectedToolCipher === "aes" ? "securetext-aes-package.txt" : "securetext-ciphertext.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setToolStatus("Ciphertext downloaded as a text file.", "success");
});
document.getElementById("toolReset")?.addEventListener("click", () => {
    if (selectedToolCipher === "caesar") {
        toolShift.value = "3";
        toolShiftRange.value = "3";
    } else if (selectedToolCipher === "mono") {
        toolSubstitutionKey.value = "QWERTYUIOPASDFGHJKLZXCVBNM";
        toolSubstitutionKey.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
        toolAesPassword.value = "";
        toolAesPassword.dispatchEvent(new Event("input", { bubbles: true }));
    }
    updateToolDetails();
    setToolStatus("Key configuration reset.");
});
document.getElementById("toolViewHistory")?.addEventListener("click", () => showView("activity"));

const search = document.getElementById("dashboardSearch");
search?.addEventListener("input", () => {
    const term = search.value.trim().toLowerCase();
    if (!term) {
        activitySearch.value = "";
        renderActivity(activityRecords);
        return;
    }
    if (term.includes("tip")) {
        showView("tips");
    } else if (term.includes("file") || term.includes("upload")) {
        showView("files");
    } else if (term.includes("notification")) {
        showView("notifications");
    } else if (term.includes("help") || term.includes("support") || term.includes("faq")) {
        showView("help");
    } else if (term.includes("profile") || term.includes("account") || term.includes("setting")) {
        showView("profile");
    } else if (term.includes("record") || term.includes("saved")) {
        showView("records");
    } else if (term.includes("tool") || term.includes("encrypt text") || term.includes("decrypt text")) {
        showView("overview");
        document.querySelector(".quick-tools")?.scrollIntoView({ behavior: "smooth" });
    } else {
        showView("activity");
        activitySearch.value = term;
        renderActivity(activityRecords);
    }
});

function formatActivityTime(record) {
    const date = getActivityDate(record);
    return date ? date.toLocaleString() : "Time unavailable";
}

function getActivityDate(record) {
    if (record.occurredAt) {
        const date = new Date(record.occurredAt);
        if (Number.isFinite(date.getTime())) return date;
    }
    if (record.createdAt?.toDate) return record.createdAt.toDate();
    return null;
}

function loadNotificationReadIds(userId) {
    try {
        const savedIds = JSON.parse(localStorage.getItem(`${NOTIFICATION_READ_STORAGE_KEY}:${userId}`) || "[]");
        notificationReadIds = new Set(Array.isArray(savedIds) ? savedIds.filter((id) => typeof id === "string") : []);
    } catch {
        notificationReadIds = new Set();
    }
}

function saveNotificationReadIds() {
    if (!currentUserId) return;
    try {
        localStorage.setItem(`${NOTIFICATION_READ_STORAGE_KEY}:${currentUserId}`, JSON.stringify([...notificationReadIds]));
    } catch {
        const feedback = document.getElementById("dashboardFeedback");
        feedback.textContent = "Notification read states could not be saved in this browser.";
        feedback.hidden = false;
    }
}

function getNotifications() {
    const notifications = activityRecords.map((record) => ({
        id: `activity:${record.id}`,
        category: record.operation === "Encryption" ? "encryption" : "decryption",
        operation: record.operation === "Encryption" ? "Encryption" : "Decryption",
        title: `${record.operation === "Encryption" ? "Encryption" : "Decryption"} completed`,
        description: `${record.algorithm || "SecureText cipher"} operation completed. Message contents and keys are not included.`,
        time: formatActivityTime(record),
        timestamp: getActivityDate(record)?.getTime() || 0
    }));

    if (dashboardUser && !dashboardUser.emailVerified) {
        notifications.unshift({
            id: "security:verify-email",
            category: "security",
            operation: "Security",
            title: "Verify your email address",
            description: "Confirm your sign-in email to improve account recovery.",
            time: "Action needed",
            timestamp: Number.MAX_SAFE_INTEGER
        });
    }

    return notifications;
}

function renderNotifications() {
    const notifications = getNotifications();
    const unreadCount = notifications.filter((item) => !notificationReadIds.has(item.id)).length;
    const securityCount = notifications.filter((item) => item.category === "security").length;
    const encryptionCount = notifications.filter((item) => item.category === "encryption").length;
    const decryptionCount = notifications.filter((item) => item.category === "decryption").length;
    const visibleNotifications = notifications.filter((item) => notificationFilter === "all" || item.category === notificationFilter);
    const list = document.getElementById("notificationList");
    const emptyState = document.getElementById("notificationsEmpty");

    document.getElementById("notificationFilterAllCount").textContent = String(notifications.length);
    document.getElementById("notificationFilterEncryptionCount").textContent = String(encryptionCount);
    document.getElementById("notificationFilterDecryptionCount").textContent = String(decryptionCount);
    document.getElementById("notificationFilterSecurityCount").textContent = String(securityCount);
    document.getElementById("notificationUnreadSummary").textContent = `${unreadCount} unread`;
    document.getElementById("notificationSummarySecurity").textContent = String(securityCount);
    document.getElementById("notificationSummaryEncryption").textContent = String(encryptionCount);
    document.getElementById("notificationSummaryDecryption").textContent = String(decryptionCount);
    document.getElementById("notificationSecurityTitle").textContent = securityCount ? "An account check needs attention" : "Activity stays private";
    document.getElementById("notificationSecurityDescription").textContent = securityCount
        ? "Verify your email to support account recovery. SecureText never includes message content or keys in notifications."
        : "Your message text and cipher keys are not included in account activity notifications.";
    document.getElementById("markAllNotificationsRead").disabled = unreadCount === 0;

    ["notificationCount", "profileMenuNotificationCount", "notificationsNavCount"].forEach((id) => {
        const badge = document.getElementById(id);
        badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
        badge.hidden = unreadCount === 0;
    });

    list.innerHTML = visibleNotifications.map((item) => {
        const isRead = notificationReadIds.has(item.id);
        const icon = item.category === "encryption" ? "↑" : item.category === "decryption" ? "↓" : "!";
        const label = item.category === "security" ? "SECURITY" : item.operation.toUpperCase();
        return `<article class="notification-item ${isRead ? "is-read" : "is-unread"} notification-${item.category}" data-notification-id="${escapeHtml(item.id)}">
            <span class="notification-unread-dot" aria-hidden="true"></span>
            <span class="notification-item-icon" aria-hidden="true">${icon}</span>
            <div class="notification-item-copy"><span class="notification-type-label">${label}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></div>
            <time>${escapeHtml(item.time)}</time>
            <div class="notification-item-actions"><button type="button" data-notification-action="details" data-notification-id="${escapeHtml(item.id)}">${item.category === "security" ? "Review account" : "View activity"} <span aria-hidden="true">→</span></button><button type="button" class="notification-read-toggle" data-notification-action="toggle-read" data-notification-id="${escapeHtml(item.id)}" aria-label="Mark as ${isRead ? "unread" : "read"}" title="Mark as ${isRead ? "unread" : "read"}">${isRead ? "◉" : "✓"}</button></div>
        </article>`;
    }).join("");
    emptyState.hidden = visibleNotifications.length !== 0;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function filterActivityRecords(records, { includeSearch = true, includeDate = true } = {}) {
    const term = activitySearch.value.trim().toLowerCase();
    const operation = activityOperation.value;
    const algorithm = activityAlgorithm.value;
    const range = activityDateRange.value;
    const cutoff = range === "all" ? null : Date.now() - Number(range) * 86400000;

    return records.filter((record) => {
        const date = getActivityDate(record);
        const matchesOperation = operation === "all" || record.operation === operation;
        const matchesAlgorithm = algorithm === "all" || record.algorithm === algorithm;
        const matchesDate = !includeDate || cutoff === null || (date && date.getTime() >= cutoff);
        const searchable = `${record.operation || ""} ${record.algorithm || ""} ${record.status || ""} ${formatActivityTime(record)}`.toLowerCase();
        return matchesOperation && matchesAlgorithm && matchesDate && (!includeSearch || searchable.includes(term));
    });
}

function renderActivity(records) {
    const recent = document.getElementById("recentActivity");
    if (!records.length) {
        recent.innerHTML = '<p class="empty-state">No cloud activity recorded yet.</p>';
    } else {
        recent.innerHTML = records.slice(0, 3).map((record) => `
            <div class="activity-row">
                <i>${record.operation === "Encryption" ? "↑" : "↓"}</i>
                <div><strong>${escapeHtml(record.operation || "Operation")} operation</strong><small>${escapeHtml(record.algorithm || "SecureText")} · ${escapeHtml(formatActivityTime(record))}</small></div>
                <em>${escapeHtml(record.status || "Completed")}</em>
            </div>`).join("");
    }
    const filteredRecords = filterActivityRecords(records);
    renderActivityTable(filteredRecords);
    renderActivityChart(records);
    renderActivityChart(filterActivityRecords(records, { includeSearch: false, includeDate: false }), "history");
}

function renderActivityTable(records) {
    const tableBody = document.getElementById("activityRows");
    const emptyState = document.getElementById("activityEmpty");
    const pageCount = Math.max(1, Math.ceil(records.length / ACTIVITY_PAGE_SIZE));
    activityPage = Math.min(activityPage, pageCount - 1);
    const start = activityPage * ACTIVITY_PAGE_SIZE;
    const pageRecords = records.slice(start, start + ACTIVITY_PAGE_SIZE);
    tableBody.replaceChildren();
    emptyState.hidden = records.length > 0;

    pageRecords.forEach((record, index) => {
        const row = document.createElement("tr");
        const number = document.createElement("td");
        number.textContent = String(start + index + 1);
        const operationCell = document.createElement("td");
        operationCell.textContent = record.operation || "Operation";
        operationCell.dataset.operation = record.operation || "";
        const algorithm = document.createElement("td");
        algorithm.textContent = record.algorithm || "Unknown cipher";
        const time = document.createElement("td");
        time.textContent = formatActivityTime(record);
        const status = document.createElement("td");
        status.textContent = record.status || "Unknown";
        status.dataset.status = record.status || "";
        const actions = document.createElement("td");
        actions.className = "activity-row-actions";
        [["details", "View details"], ["download", "Download metadata"], ["delete", "Delete activity"]].forEach(([action, label]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.activityAction = action;
            button.dataset.activityId = record.id || "";
            button.setAttribute("aria-label", label);
            button.title = label;
            button.textContent = action === "details" ? "◉" : action === "download" ? "↓" : "×";
            actions.appendChild(button);
        });
        row.append(number, operationCell, algorithm, time, status, actions);
        tableBody.appendChild(row);
    });

    document.getElementById("activityPageLabel").textContent = records.length
        ? `Showing ${start + 1}–${Math.min(start + ACTIVITY_PAGE_SIZE, records.length)} of ${records.length} activities`
        : "Showing 0 activities";
    document.getElementById("activityPreviousPage").disabled = activityPage === 0;
    document.getElementById("activityNextPage").disabled = activityPage >= pageCount - 1;
}

function exportActivity(records) {
    const rows = [
        ["Operation", "Algorithm", "Status", "Occurred At", "Created At"],
        ...records.map((record) => [
            record.operation || "",
            record.algorithm || "",
            record.status || "",
            record.occurredAt || "",
            record.createdAt?.toDate ? record.createdAt.toDate().toISOString() : ""
        ])
    ];
    const csv = rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "securetext-activity-metadata.csv";
    link.click();
    URL.revokeObjectURL(url);
}

function showActivityDetails(record) {
    document.getElementById("activityDetailOperation").textContent = record.operation || "—";
    document.getElementById("activityDetailAlgorithm").textContent = record.algorithm || "—";
    document.getElementById("activityDetailStatus").textContent = record.status || "—";
    document.getElementById("activityDetailTime").textContent = formatActivityTime(record);
    document.getElementById("activityDetailsDialog").showModal();
}

async function handleActivityAction(event) {
    const button = event.target.closest("button[data-activity-action]");
    if (!button) return;
    const record = activityRecords.find((item) => item.id === button.dataset.activityId);
    if (!record) return;
    if (button.dataset.activityAction === "details") {
        showActivityDetails(record);
    } else if (button.dataset.activityAction === "download") {
        exportActivity([record]);
    } else if (button.dataset.activityAction === "delete" && window.confirm("Delete this activity metadata record?")) {
        try {
            await deleteDoc(doc(db, "users", currentUserId, "activity", record.id));
        } catch (error) {
            const feedback = document.getElementById("dashboardFeedback");
            feedback.textContent = `Could not delete activity: ${error.message || "Please try again."}`;
            feedback.hidden = false;
        }
    }
}

function renderActivityChart(records, chartTarget = "overview") {
    const historyChart = chartTarget === "history";
    const prefix = historyChart ? "historyActivityChart" : "activityChart";
    const rangeValue = historyChart
        ? (document.querySelector('[data-history-range][aria-pressed="true"]')?.dataset.historyRange || "7")
        : activityRange.value;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let rangeDays = Number(rangeValue);
    if (rangeValue === "all") {
        const earliest = records.map(getActivityDate).filter(Boolean).reduce((minimum, date) => Math.min(minimum, date.getTime()), today.getTime());
        rangeDays = Math.max(7, Math.floor((today.getTime() - earliest) / 86400000) + 1);
    }
    rangeDays ||= 7;
    const bucketCount = rangeDays === 7 ? 7 : 6;
    const periodStart = new Date(today);
    periodStart.setDate(periodStart.getDate() - rangeDays + 1);
    const buckets = Array.from({ length: bucketCount }, (_, index) => {
        const startOffset = Math.floor(index * rangeDays / bucketCount);
        const start = new Date(periodStart);
        start.setDate(periodStart.getDate() + startOffset);
        return { start, encryptions: 0, decryptions: 0 };
    });
    const periodEnd = new Date(today);
    periodEnd.setDate(periodEnd.getDate() + 1);

    records.forEach((record) => {
        const date = getActivityDate(record);
        if (!date || date < periodStart || date >= periodEnd) return;
        const dayOffset = Math.floor((date - periodStart) / 86400000);
        const bucketIndex = Math.min(bucketCount - 1, Math.floor(dayOffset * bucketCount / rangeDays));
        if (record.operation === "Encryption") buckets[bucketIndex].encryptions += 1;
        if (record.operation === "Decryption") buckets[bucketIndex].decryptions += 1;
    });

    const peak = Math.max(1, ...buckets.flatMap((bucket) => [bucket.encryptions, bucket.decryptions]));
    const total = buckets.reduce((sum, bucket) => sum + bucket.encryptions + bucket.decryptions, 0);
    const svgNamespace = "http://www.w3.org/2000/svg";
    const series = document.getElementById(`${prefix}Series`);
    const axis = document.getElementById(`${prefix}Axis`);
    series.replaceChildren();
    axis.replaceChildren();
    const xFor = (index) => 40 + index * (640 / Math.max(1, buckets.length - 1));
    const yFor = (value) => 110 - value / peak * 82;

    const drawSeries = (field, label, color, fillId) => {
        const points = buckets.map((bucket, index) => ({
            x: xFor(index),
            y: yFor(bucket[field]),
            value: bucket[field],
            bucket
        }));
        const pointString = points.map((point) => `${point.x},${point.y}`).join(" ");
        const area = document.createElementNS(svgNamespace, "path");
        area.setAttribute("d", `M ${points[0].x} 110 L ${pointString.replaceAll(" ", " L ")} L ${points.at(-1).x} 110 Z`);
        area.setAttribute("fill", `url(#${fillId})`);
        const line = document.createElementNS(svgNamespace, "polyline");
        line.setAttribute("points", pointString);
        line.setAttribute("fill", "none");
        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "3");
        line.setAttribute("stroke-linecap", "round");
        line.setAttribute("stroke-linejoin", "round");
        series.append(area, line);

        points.forEach((point) => {
            const circle = document.createElementNS(svgNamespace, "circle");
            circle.setAttribute("cx", String(point.x));
            circle.setAttribute("cy", String(point.y));
            circle.setAttribute("r", "3.5");
            circle.setAttribute("fill", color);
            const title = document.createElementNS(svgNamespace, "title");
            const dateLabel = rangeDays === 7
                ? point.bucket.start.toLocaleDateString(undefined, { weekday: "long" })
                : point.bucket.start.toLocaleDateString(undefined, { month: "long", day: "numeric" });
            title.textContent = `${dateLabel}: ${point.value} ${label.toLowerCase()}`;
            circle.appendChild(title);
            series.appendChild(circle);
        });
    };

    drawSeries("encryptions", "Encryptions", "#28c8ff", historyChart ? "historyEncryptionArea" : "encryptionArea");
    drawSeries("decryptions", "Decryptions", "#a24df4", historyChart ? "historyDecryptionArea" : "decryptionArea");
    buckets.forEach((bucket, index) => {
        const text = document.createElementNS(svgNamespace, "text");
        text.setAttribute("x", String(xFor(index)));
        text.setAttribute("y", "143");
        text.setAttribute("class", "chart-axis-label");
        text.textContent = rangeDays === 7
            ? bucket.start.toLocaleDateString(undefined, { weekday: "short" })
            : bucket.start.toLocaleDateString(undefined, { month: "numeric", day: "numeric" });
        axis.appendChild(text);
    });
    const rangeDescription = rangeValue === "all" ? "all recorded time" : `the last ${rangeDays} days`;
    document.getElementById(prefix).setAttribute("aria-label", `${total} encryption and decryption events in ${rangeDescription}`);
    document.getElementById(`${prefix}Empty`).hidden = total > 0;
}

function getFilteredSavedRecords() {
    const term = recordSearch.value.trim().toLowerCase();
    const cipher = recordCipherFilter.value;
    const action = recordActionFilter.value;
    const range = recordDateFilter.value;
    const cutoff = range === "all" ? null : Date.now() - Number(range) * 86400000;
    return savedRecords.filter((record) => {
        const matchesCipher = cipher === "all" || record.cipherId === cipher;
        const matchesAction = action === "all" || action === "saved";
        const matchesDate = cutoff === null || Date.parse(record.createdAt) >= cutoff;
        const searchable = `${record.title} ${record.algorithm} ${record.ciphertext}`.toLowerCase();
        return matchesCipher && matchesAction && matchesDate && searchable.includes(term);
    });
}

function renderSavedRecords(userId) {
    if (!userId) return;
    const emptyState = document.getElementById("savedRecordsEmpty");
    try {
        const stored = JSON.parse(localStorage.getItem(`${SAVED_RECORDS_STORAGE_KEY}:${userId}`) || "[]");
        savedRecords = Array.isArray(stored) ? stored.filter((record) =>
            record && typeof record.id === "string" && typeof record.title === "string" &&
            typeof record.ciphertext === "string" && typeof record.algorithm === "string" &&
            savedRecordCipherIds.has(record.cipherId) && Number.isFinite(Date.parse(record.createdAt))
        ) : [];
    } catch {
        savedRecords = [];
        document.getElementById("savedCount").textContent = "—";
        document.getElementById("recordsTotalCount").textContent = "—";
        emptyState.textContent = "Browser storage is unavailable, so saved records cannot be loaded.";
        emptyState.hidden = false;
        savedRecordsRows.replaceChildren();
        return;
    }

    const filteredRecords = getFilteredSavedRecords();
    const classicalCount = savedRecords.filter((record) => record.cipherId !== "aes").length;
    const aesCount = savedRecords.filter((record) => record.cipherId === "aes").length;
    document.getElementById("savedCount").textContent = String(savedRecords.length);
    document.getElementById("recordsTotalCount").textContent = String(savedRecords.length);
    document.getElementById("classicalRecordCount").textContent = String(classicalCount);
    document.getElementById("aesRecordCount").textContent = String(aesCount);
    selectedSavedRecordId = filteredRecords.some((record) => record.id === selectedSavedRecordId) ? selectedSavedRecordId : null;

    const pageSize = 6;
    const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
    recordsPage = Math.min(recordsPage, pageCount - 1);
    const start = recordsPage * pageSize;
    const pageRecords = filteredRecords.slice(start, start + pageSize);
    savedRecordsRows.replaceChildren();
    emptyState.hidden = filteredRecords.length > 0;
    pageRecords.forEach((record, index) => {
        const row = document.createElement("tr");
        row.classList.toggle("is-selected", record.id === selectedSavedRecordId);
        row.addEventListener("click", (event) => {
            if (event.target.closest("button")) return;
            selectedSavedRecordId = record.id;
            renderSavedRecords(currentUserId);
        });
        const number = document.createElement("td");
        number.textContent = String(start + index + 1);
        const cipher = document.createElement("td");
        cipher.textContent = record.algorithm;
        const action = document.createElement("td");
        action.textContent = "Saved";
        const preview = document.createElement("td");
        preview.className = "record-cipher-preview";
        preview.textContent = record.ciphertext.length > 28 ? `${record.ciphertext.slice(0, 28)}…` : record.ciphertext;
        preview.title = record.ciphertext;
        const date = document.createElement("td");
        date.textContent = new Date(record.createdAt).toLocaleString();
        const status = document.createElement("td");
        status.textContent = "Saved locally";
        status.dataset.status = "Completed";
        const actions = document.createElement("td");
        actions.className = "activity-row-actions";
        [["details", "View record details", "◉"], ["download", "Download encrypted record", "↓"], ["delete", "Delete record", "×"]].forEach(([operation, label, icon]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.recordAction = operation;
            button.dataset.recordId = record.id;
            button.title = label;
            button.setAttribute("aria-label", label);
            button.textContent = icon;
            actions.appendChild(button);
        });
        row.append(number, cipher, action, preview, date, status, actions);
        savedRecordsRows.appendChild(row);
    });

    document.getElementById("recordsPageLabel").textContent = filteredRecords.length
        ? `Showing ${start + 1}–${Math.min(start + pageSize, filteredRecords.length)} of ${filteredRecords.length} records`
        : "Showing 0 records";
    document.getElementById("recordsPreviousPage").disabled = recordsPage === 0;
    document.getElementById("recordsNextPage").disabled = recordsPage >= pageCount - 1;
    renderSelectedRecordDetails();
}

function renderSelectedRecordDetails() {
    const record = savedRecords.find((item) => item.id === selectedSavedRecordId);
    document.getElementById("recordDetailsEmpty").hidden = Boolean(record);
    document.getElementById("recordDetailsBody").hidden = !record;
    if (!record) return;
    document.getElementById("recordDetailTitle").textContent = record.title;
    document.getElementById("recordDetailCipher").textContent = record.algorithm;
    document.getElementById("recordDetailDate").textContent = new Date(record.createdAt).toLocaleString();
    document.getElementById("recordDetailCiphertext").textContent = record.ciphertext;
}

function downloadSavedRecord(record) {
    if (!record) return;
    const exportData = JSON.stringify({
        title: record.title,
        cipherId: record.cipherId,
        algorithm: record.algorithm,
        ciphertext: record.ciphertext,
        createdAt: record.createdAt
    }, null, 2);
    const url = URL.createObjectURL(new Blob([exportData], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${record.title.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "securetext-record"}.securetext.json`;
    link.click();
    URL.revokeObjectURL(url);
}

function exportSavedRecordList(records) {
    const exportData = JSON.stringify(records.map(({ title, cipherId, algorithm, ciphertext, createdAt }) => ({ title, cipherId, algorithm, ciphertext, createdAt })), null, 2);
    const url = URL.createObjectURL(new Blob([exportData], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "securetext-encrypted-records.json";
    link.click();
    URL.revokeObjectURL(url);
}

async function runSelectedRecordAction(action) {
    const record = savedRecords.find((item) => item.id === selectedSavedRecordId);
    if (!record) return;
    if (action === "copy") {
        try {
            await navigator.clipboard.writeText(record.ciphertext);
            document.getElementById("copyRecordDetail").textContent = "✓ Copied";
            window.setTimeout(() => { document.getElementById("copyRecordDetail").textContent = "▢ Copy"; }, 1200);
        } catch {
            const feedback = document.getElementById("dashboardFeedback");
            feedback.textContent = "Clipboard access was denied by the browser.";
            feedback.hidden = false;
        }
    }
}

function openSelectedRecord() {
    const record = savedRecords.find((item) => item.id === selectedSavedRecordId);
    if (!record) return;
    if (record.cipherId === "caesar" || record.cipherId === "mono" || record.cipherId === "aes") {
        setToolCipher(record.cipherId);
        toolPlaintext.value = "";
        toolCiphertext.value = record.ciphertext;
        updateToolCounts();
        setToolStatus("Saved ciphertext loaded. Enter its original key or password, then choose Decrypt.", "success");
        showView("tools");
        window.requestAnimationFrame(() => toolCiphertext.focus({ preventScroll: true }));
        return;
    }

    const feedback = document.getElementById("dashboardFeedback");
    feedback.textContent = `${record.algorithm} records cannot be decrypted in the dashboard editor. The saved record is still available here to copy or download.`;
    feedback.hidden = false;
}

async function handleSavedRecordAction(event) {
    const button = event.target.closest("button[data-record-action]");
    if (!button) return;
    const record = savedRecords.find((item) => item.id === button.dataset.recordId);
    if (!record) return;
    if (button.dataset.recordAction === "details") {
        selectedSavedRecordId = record.id;
        renderSavedRecords(currentUserId);
    } else if (button.dataset.recordAction === "download") {
        downloadSavedRecord(record);
    } else if (button.dataset.recordAction === "delete" && window.confirm(`Delete “${record.title}” from this browser?`)) {
        try {
            const remainingRecords = savedRecords.filter((item) => item.id !== record.id);
            localStorage.setItem(`${SAVED_RECORDS_STORAGE_KEY}:${currentUserId}`, JSON.stringify(remainingRecords));
            if (selectedSavedRecordId === record.id) selectedSavedRecordId = null;
            renderSavedRecords(currentUserId);
        } catch {
            const feedback = document.getElementById("dashboardFeedback");
            feedback.textContent = "Could not delete the saved record.";
            feedback.hidden = false;
        }
    }
}

function renderActivityTrends(records) {
    const now = Date.now();
    const week = 7 * 24 * 60 * 60 * 1000;
    const currentStart = now - week;
    const previousStart = now - week * 2;

    [["Encryption", "encryptionTrend"], ["Decryption", "decryptionTrend"]].forEach(([operation, elementId]) => {
        const element = document.getElementById(elementId);
        const currentCount = records.filter((record) => {
            const date = getActivityDate(record)?.getTime();
            return record.operation === operation && date >= currentStart && date <= now;
        }).length;
        const previousCount = records.filter((record) => {
            const date = getActivityDate(record)?.getTime();
            return record.operation === operation && date >= previousStart && date < currentStart;
        }).length;

        if (!currentCount && !previousCount) {
            element.textContent = "No recent activity";
            element.dataset.trend = "steady";
        } else if (!previousCount) {
            element.textContent = "New this week";
            element.dataset.trend = "up";
        } else {
            const change = Math.round(((currentCount - previousCount) / previousCount) * 100);
            element.textContent = `${change > 0 ? "↑ " : change < 0 ? "↓ " : ""}${Math.abs(change)}% vs prior week`;
            element.dataset.trend = change > 0 ? "up" : change < 0 ? "down" : "steady";
        }
    });
}

function loadUserData(user) {
    dashboardUser = user;
    currentUserId = user.uid;
    activityRecords = [];
    loadNotificationReadIds(user.uid);
    renderNotifications();
    const displayName = user.displayName || user.email?.split("@")[0] || "SecureText user";
    const initial = displayName.charAt(0).toUpperCase();
    const providers = [...new Set(user.providerData.map((item) => item.providerId === "google.com" ? "Google" : item.providerId === "password" ? "Email and password" : item.providerId))];
    const verified = Boolean(user.emailVerified);

    document.getElementById("welcomeName").textContent = `Welcome back, ${displayName}!`;
    document.getElementById("profileName").textContent = displayName;
    document.getElementById("profileEmail").textContent = user.email || "";
    document.getElementById("profileMenuName").textContent = displayName;
    document.getElementById("profileMenuEmail").textContent = user.email || "Email unavailable";
    document.getElementById("profileMenuAvatar").textContent = initial;
    document.getElementById("profileDisplayName").value = displayName;
    document.getElementById("profilePhotoUrl").value = user.photoURL || "";
    document.getElementById("profileEmailLarge").textContent = user.email || "";
    document.getElementById("profilePhoneNumber").textContent = user.phoneNumber || "Not provided";
    const providerSummary = providers.join(", ") || "Firebase";
    const hasPasswordProvider = user.providerData.some((provider) => provider.providerId === "password");
    const hasMfa = Boolean(user.multiFactor?.enrolledFactors?.length);
    document.getElementById("profileAvatar").textContent = initial;
    document.getElementById("profileAvatarLarge").textContent = initial;
    const profilePhoto = document.getElementById("profilePhoto");
    const profileAvatarLarge = document.getElementById("profileAvatarLarge");
    profilePhoto.hidden = true;
    profilePhoto.removeAttribute("src");
    profileAvatarLarge.hidden = false;
    if (user.photoURL) {
        try {
            const photoUrl = new URL(user.photoURL);
            if (photoUrl.protocol === "https:") {
                profilePhoto.src = photoUrl.href;
                profilePhoto.alt = `${displayName} profile photo`;
                profilePhoto.hidden = false;
                profileAvatarLarge.hidden = true;
                profilePhoto.addEventListener("error", () => {
                    profilePhoto.hidden = true;
                    profileAvatarLarge.hidden = false;
                }, { once: true });
            }
        } catch {
            profilePhoto.hidden = true;
        }
    }
    document.getElementById("profileBannerStatus").textContent = verified ? "Email verified" : "Email verification needed";
    document.getElementById("profileBannerProvider").textContent = `Signed in with ${providerSummary}`;
    document.getElementById("profileVerificationState").textContent = verified ? "Email address verified" : "Email not verified";
    document.getElementById("profileVerificationHelp").textContent = verified
        ? "Your sign-in email has been confirmed."
        : "Confirm your email to support account recovery.";
    const verificationMark = document.getElementById("profileVerificationMark");
    verificationMark.textContent = verified ? "✓" : "!";
    verificationMark.dataset.state = verified ? "verified" : "pending";
    document.getElementById("profileResendVerification").hidden = verified || !user.email;
    document.getElementById("profileSecurityState").textContent = "Active";
    document.getElementById("profileSecurityState").dataset.state = "active";
    document.getElementById("profileSecurityVerification").textContent = verified ? "Verified" : "Not verified";
    document.getElementById("profileSecurityMfa").textContent = hasMfa ? "Enabled" : "Not enrolled";
    document.getElementById("profileSecurityMfa").dataset.state = hasMfa ? "active" : "attention";
    const lastSignIn = user.metadata?.lastSignInTime;
    document.getElementById("profileSecurityLastLogin").textContent = lastSignIn
        ? new Date(lastSignIn).toLocaleString()
        : "Not available";
    document.getElementById("profileSecurityProvider").textContent = providerSummary;
    document.getElementById("profilePasswordForm").hidden = !hasPasswordProvider;
    document.querySelector(".profile-password-requirements").hidden = !hasPasswordProvider;
    document.getElementById("profilePasswordProviderNote").textContent = hasPasswordProvider
        ? "Use this form to update your password. Your current password is verified by Firebase and is never stored by SecureText."
        : `Password changes are managed by ${providerSummary}. SecureText does not manage or store that credential.`;
    document.getElementById("profilePasswordProviderNote").hidden = hasPasswordProvider;
    document.getElementById("profilePasswordReset").hidden = !hasPasswordProvider || !user.email;
    updateProfilePasswordRules();
    document.getElementById("connectionState").textContent = "Signed in";
    document.getElementById("verificationState").textContent = verified ? "Email verified" : "Email not verified";
    document.getElementById("verificationIcon").textContent = verified ? "✓" : "!";
    document.getElementById("accountSecurityValue").textContent = verified ? "Verified" : "Review";
    document.getElementById("accountSecurityNote").textContent = verified ? "Email confirmed" : "Verify your email";
    document.getElementById("securityStatusTag").textContent = verified ? "Verified" : "Review";
    document.getElementById("accountStatusTitle").textContent = verified ? "Email is verified" : "Verify your email";
    document.getElementById("accountStatusDescription").textContent = verified
        ? `Signed in with ${providers.join(", ") || "Firebase"}.`
        : "Confirm your email address to improve account recovery.";
    document.getElementById("accountStatusIcon").textContent = verified ? "✓" : "!";
    document.getElementById("accountStatusMark").classList.toggle("is-verified", verified);
    document.getElementById("accountStatusMark").classList.toggle("needs-attention", !verified);
    document.getElementById("lastLogin").textContent = lastSignIn
        ? `Last login: ${new Date(lastSignIn).toLocaleString()}`
        : "Last login: Not available";
    renderSavedRecords(user.uid);

    const activityRef = collection(db, "users", user.uid, "activity");
    const activityQuery = query(activityRef, orderBy("createdAt", "desc"));
    return onSnapshot(activityQuery, (snapshot) => {
        activityRecords = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
        const encryptCount = activityRecords.filter((record) => record.operation === "Encryption").length;
        const decryptCount = activityRecords.filter((record) => record.operation === "Decryption").length;
        const successfulCount = activityRecords.filter((record) => record.status === "Completed").length;
        document.getElementById("activityTotalCount").textContent = String(activityRecords.length);
        document.getElementById("activityEncryptCount").textContent = String(encryptCount);
        document.getElementById("activityDecryptCount").textContent = String(decryptCount);
        document.getElementById("activitySuccessRate").textContent = activityRecords.length
            ? `${Math.round(successfulCount / activityRecords.length * 100)}%`
            : "—";
        document.getElementById("activitySuccessDetail").textContent = `${successfulCount} of ${activityRecords.length} logged operations completed`;
        document.getElementById("encryptCount").textContent = String(encryptCount);
        document.getElementById("decryptCount").textContent = String(decryptCount);
        renderActivityTrends(activityRecords);
        renderNotifications();
        document.getElementById("databaseStatus").textContent = "Firestore connected";
        renderActivity(activityRecords);
    }, (error) => {
        activityRecords = [];
        document.getElementById("databaseStatus").textContent = "Firestore access unavailable";
        document.getElementById("activityChartEmpty").textContent = "Activity could not be loaded.";
        document.getElementById("activityChartEmpty").hidden = false;
        document.getElementById("encryptCount").textContent = "—";
        document.getElementById("decryptCount").textContent = "—";
        document.getElementById("encryptionTrend").textContent = "Unavailable";
        document.getElementById("decryptionTrend").textContent = "Unavailable";
        document.getElementById("activityTotalCount").textContent = "—";
        document.getElementById("activityEncryptCount").textContent = "—";
        document.getElementById("activityDecryptCount").textContent = "—";
        document.getElementById("activitySuccessRate").textContent = "—";
        document.getElementById("activitySuccessDetail").textContent = "Activity could not be loaded";
        renderActivity([]);
        renderNotifications();
        console.error("Dashboard activity load failed:", error);
    });
}

async function signOutDashboard() {
    if (!auth) return;
    const feedback = document.getElementById("dashboardFeedback");
    const buttons = [document.getElementById("dashboardSignOut"), document.getElementById("profileMenuSignOut")];
    buttons.forEach((button) => {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        const label = button.querySelector("[data-signout-label], strong");
        if (label) label.textContent = "Signing out…";
    });
    feedback.hidden = true;
    try {
        await signOut(auth);
        window.location.href = "index.html";
    } catch (error) {
        buttons.forEach((button) => {
            button.disabled = false;
            button.removeAttribute("aria-busy");
            const label = button.querySelector("[data-signout-label], strong");
            if (label) label.textContent = "Sign out";
        });
        feedback.textContent = `Sign out failed: ${error.message || "Please try again."}`;
        feedback.hidden = false;
    }
}

document.getElementById("dashboardSignOut")?.addEventListener("click", signOutDashboard);
document.getElementById("profileMenuSignOut")?.addEventListener("click", signOutDashboard);

if (firebaseConfigError) {
    document.getElementById("dashboardError").hidden = false;
    document.getElementById("databaseStatus").textContent = "Firebase setup required";
} else if (auth) {
    let stopActivityListener = null;
    onAuthStateChanged(auth, (user) => {
        stopActivityListener?.();
        stopActivityListener = null;
        userFileManager.stop();
        if (!user) {
            window.location.replace("index.html");
            return;
        }
        stopActivityListener = loadUserData(user);
        userFileManager.start(user);
    });
}
