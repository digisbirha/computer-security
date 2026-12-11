// SecureText Firebase client setup for text-firebase-integrated.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyAoAFPgRcfLqM7uLvKuwELVHZ4MmKtJD5s",
  authDomain: "text-firebase-integrated.firebaseapp.com",
  projectId: "text-firebase-integrated",
  storageBucket: "text-firebase-integrated.firebasestorage.app",
  messagingSenderId: "169569898608",
  appId: "1:169569898608:web:e3b2aa0d500c6f8581e4b5"
};
const requiredConfigValues = ["apiKey", "authDomain", "projectId", "appId"];
const missingConfig = requiredConfigValues.filter((key) => {
    const value = firebaseConfig[key];
    return !value || value.startsWith("YOUR_");
});

let app = null;
let auth = null;
let db = null;
let storage = null;
let googleProvider = null;
let firebaseConfigError = null;

if (missingConfig.length) {
    firebaseConfigError = `Firebase configuration is incomplete. Add: ${missingConfig.join(", ")}.`;
} else {
    try {
        app = initializeApp(firebaseConfig);
        auth = getAuth(app);
        db = getFirestore(app);
        storage = getStorage(app);
        googleProvider = new GoogleAuthProvider();
        googleProvider.setCustomParameters({ prompt: "select_account" });
    } catch (error) {
        firebaseConfigError = error.message || "Firebase could not be initialized.";
        console.error("SecureText Firebase initialization failed:", error);
    }
}

export { app, auth, db, storage, googleProvider, firebaseConfigError };
