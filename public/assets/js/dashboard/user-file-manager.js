import {
    collection,
    deleteDoc,
    doc,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
    deleteObject,
    getBytes,
    ref as storageRef,
    uploadBytes
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { decryptFileBytes, encryptFileBytes } from "../crypto/file-crypto.mjs";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FILES_PER_PAGE = 8;

export function createUserFileManager({ db, storage }) {
    const uploadInput = document.getElementById("userFileInput");
    const uploadButton = document.getElementById("userFileUploadButton");
    const refreshButton = document.getElementById("userFileRefreshButton");
    const searchInput = document.getElementById("userFileSearch");
    const filesRows = document.getElementById("userFilesRows");
    const feedback = document.getElementById("userFilesFeedback");
    const passphraseDialog = document.getElementById("userFilePassphraseDialog");
    const passphraseForm = document.getElementById("userFilePassphraseForm");
    const passphraseInput = document.getElementById("userFilePassphrase");
    const confirmInput = document.getElementById("userFilePassphraseConfirm");
    const confirmField = document.getElementById("userFilePassphraseConfirmField");
    const passphraseFeedback = document.getElementById("userFilePassphraseFeedback");
    const submitButton = document.getElementById("userFilePassphraseSubmit");

    let user = null;
    let stopFilesListener = null;
    let files = [];
    let mode = "upload";
    let pendingFile = null;
    let pendingRecord = null;
    let filter = "all";
    let page = 1;
    const downloaded = new Set();

    function setFeedback(message, kind = "info") {
        feedback.textContent = message;
        feedback.dataset.kind = kind;
    }

    function setRowsMessage(message) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "user-files-empty";
        cell.textContent = message;
        row.append(cell);
        filesRows.replaceChildren(row);
    }

    function formatBytes(bytes) {
        if (!bytes) return "0 B";
        const units = ["B", "KB", "MB", "GB"];
        const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
        return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
    }

    function formatDate(value) {
        const date = value?.toDate instanceof Function ? value.toDate() : new Date(value || Number.NaN);
        return Number.isNaN(date.getTime())
            ? "Unknown"
            : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    function getVisibleFiles() {
        const term = searchInput.value.trim().toLowerCase();
        return files.filter((file) => {
            const matchesSearch = `${file.fileName} ${file.contentType}`.toLowerCase().includes(term);
            const matchesFilter = filter === "all"
                || (filter === "encrypted" && !downloaded.has(file.id))
                || (filter === "downloaded" && downloaded.has(file.id));
            return matchesSearch && matchesFilter;
        });
    }

    function makeAction(label, icon, className, handler) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = icon;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.addEventListener("click", () => void handler(button));
        return button;
    }

    function render() {
        const filtered = getVisibleFiles();
        const pageCount = Math.max(1, Math.ceil(filtered.length / FILES_PER_PAGE));
        page = Math.min(page, pageCount);
        const start = (page - 1) * FILES_PER_PAGE;
        const visible = filtered.slice(start, start + FILES_PER_PAGE);
        filesRows.replaceChildren();

        if (!visible.length) {
            setRowsMessage(files.length ? "No files match your search or filter." : "You have not uploaded any files yet.");
        } else {
            visible.forEach((file) => {
                const row = document.createElement("tr");
                const name = document.createElement("td");
                name.className = "user-file-name";
                name.textContent = file.fileName;
                name.title = file.fileName;
                const type = document.createElement("td");
                type.textContent = file.fileName.includes(".") ? file.fileName.split(".").pop().slice(0, 8).toUpperCase() : "FILE";
                const size = document.createElement("td");
                size.textContent = formatBytes(Number(file.size) || 0);
                const status = document.createElement("td");
                status.textContent = downloaded.has(file.id) ? "Downloaded" : "Encrypted";
                status.dataset.state = downloaded.has(file.id) ? "downloaded" : "encrypted";
                const uploaded = document.createElement("td");
                uploaded.textContent = formatDate(file.createdAt);
                const actions = document.createElement("td");
                actions.className = "user-file-row-actions";
                actions.append(
                    makeAction("Decrypt and download", "↓", "user-file-download", (button) => {
                        openPassphrase("download", file);
                        button.blur();
                    }),
                    makeAction("Delete file", "×", "user-file-delete", (button) => deleteFile(file, button))
                );
                row.append(name, type, size, status, uploaded, actions);
                filesRows.append(row);
            });
        }

        const first = filtered.length ? start + 1 : 0;
        const last = Math.min(start + FILES_PER_PAGE, filtered.length);
        document.getElementById("userFilesRange").textContent = `Showing ${first}–${last} of ${filtered.length} files`;
        document.getElementById("userFilesPageLabel").textContent = `${page} / ${pageCount}`;
        document.getElementById("userFilesPrevious").disabled = page <= 1;
        document.getElementById("userFilesNext").disabled = page >= pageCount;
        document.getElementById("userFileCount").textContent = String(files.length);
        document.getElementById("userFileEncryptedCount").textContent = String(files.length);
        document.getElementById("userFileDownloadedCount").textContent = String(
            files.reduce((total, file) => total + Number(downloaded.has(file.id)), 0)
        );
        document.getElementById("userFileTotalSize").textContent = formatBytes(
            files.reduce((total, file) => total + (Number(file.size) || 0), 0)
        );
    }

    function openPassphrase(selectedMode, value) {
        mode = selectedMode;
        pendingFile = mode === "upload" ? value : null;
        pendingRecord = mode === "download" ? value : null;
        passphraseForm.reset();
        passphraseFeedback.textContent = "";
        const isUpload = mode === "upload";
        document.getElementById("userFilePassphraseTitle").textContent = isUpload ? "Encrypt and upload" : "Decrypt and download";
        document.getElementById("userFilePassphraseDescription").textContent = isUpload
            ? `Create a passphrase for ${value.name}. It will not be uploaded or saved.`
            : `Enter the passphrase used for ${value.fileName}.`;
        document.getElementById("userFilePassphraseLabel").textContent = isUpload ? "New passphrase" : "Passphrase";
        confirmField.hidden = !isUpload;
        confirmInput.required = isUpload;
        passphraseInput.minLength = isUpload ? 12 : 1;
        passphraseInput.autocomplete = isUpload ? "new-password" : "current-password";
        submitButton.textContent = isUpload ? "Encrypt and upload" : "Decrypt and download";
        passphraseDialog.showModal();
        passphraseInput.focus();
    }

    function openUpload(file) {
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
            setFeedback("Files must be 20 MB or smaller.", "error");
            const toolStatus = document.getElementById("toolFileStatus");
            if (toolStatus) {
                toolStatus.textContent = "Files must be 20 MB or smaller.";
                toolStatus.dataset.kind = "error";
            }
            return;
        }
        openPassphrase("upload", file);
    }

    async function uploadFile(file, passphrase) {
        if (!user?.uid || !db || !storage) throw new Error("Firebase Storage is not configured.");
        const encrypted = await encryptFileBytes(new Uint8Array(await file.arrayBuffer()), passphrase);
        const metadataRef = doc(collection(db, "users", user.uid, "files"));
        const objectRef = storageRef(storage, `users/${user.uid}/files/${metadataRef.id}`);
        let objectUploaded = false;
        try {
            await uploadBytes(objectRef, encrypted.ciphertext, { contentType: "application/octet-stream" });
            objectUploaded = true;
            await setDoc(metadataRef, {
                ownerUid: user.uid,
                fileName: file.name,
                contentType: file.type || "application/octet-stream",
                size: file.size,
                salt: encrypted.salt,
                iv: encrypted.iv,
                createdAt: serverTimestamp()
            });
        } catch (error) {
            if (objectUploaded) await deleteObject(objectRef).catch(() => {});
            throw error;
        }
        setFeedback(`${file.name} was encrypted and uploaded.`, "success");
        const toolStatus = document.getElementById("toolFileStatus");
        if (toolStatus) {
            toolStatus.textContent = `${file.name} was encrypted and uploaded securely.`;
            toolStatus.dataset.kind = "success";
        }
    }

    async function decryptAndDownload(file, passphrase) {
        const objectRef = storageRef(storage, `users/${user.uid}/files/${file.id}`);
        const ciphertext = await getBytes(objectRef, MAX_FILE_BYTES + 16);
        const plaintext = await decryptFileBytes(ciphertext, passphrase, file.salt, file.iv);
        const url = URL.createObjectURL(new Blob([plaintext], { type: file.contentType || "application/octet-stream" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = file.fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        downloaded.add(file.id);
        render();
        setFeedback(`${file.fileName} was decrypted and downloaded.`, "success");
    }

    async function deleteFile(file, button) {
        if (!window.confirm(`Permanently delete ${file.fileName}?`)) return;
        button.disabled = true;
        try {
            const objectRef = storageRef(storage, `users/${user.uid}/files/${file.id}`);
            await deleteObject(objectRef).catch((error) => {
                if (error?.code !== "storage/object-not-found") throw error;
            });
            await deleteDoc(doc(db, "users", user.uid, "files", file.id));
            files = files.filter((item) => item.id !== file.id);
            downloaded.delete(file.id);
            render();
            setFeedback(`${file.fileName} was deleted.`, "success");
        } catch (error) {
            setFeedback(error.message || "The file could not be deleted.", "error");
            button.disabled = false;
        }
    }

    function start(currentUser) {
        stop();
        user = currentUser || null;
        files = [];
        downloaded.clear();
        page = 1;
        if (!user || !db || !storage) {
            setRowsMessage("Sign in to load your files.");
            return;
        }
        setRowsMessage("Loading your encrypted files…");
        stopFilesListener = onSnapshot(
            query(collection(db, "users", user.uid, "files"), orderBy("createdAt", "desc"), limit(200)),
            (snapshot) => {
                files = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
                render();
                setFeedback(snapshot.size === 200 ? "Showing up to 200 recent files." : "Your files are up to date.", "success");
            },
            (error) => {
                setRowsMessage("Your files could not be loaded.");
                setFeedback(error.message || "Check your sign-in and Firestore rules.", "error");
                console.error("SecureText user file listener failed:", error);
            }
        );
    }

    function stop() {
        stopFilesListener?.();
        stopFilesListener = null;
        user = null;
    }

    uploadButton.addEventListener("click", () => uploadInput.click());
    uploadInput.addEventListener("change", () => {
        const file = uploadInput.files?.[0];
        uploadInput.value = "";
        if (!file) return;
        openUpload(file);
    });
    refreshButton.addEventListener("click", () => {
        if (!user) {
            setFeedback("Sign in again to refresh files.", "error");
            return;
        }
        setFeedback("Refreshing your files…");
        start(user);
    });
    searchInput.addEventListener("input", () => {
        page = 1;
        render();
    });
    document.querySelectorAll("[data-user-file-filter]").forEach((button) => {
        button.addEventListener("click", () => {
            filter = button.dataset.userFileFilter;
            page = 1;
            document.querySelectorAll("[data-user-file-filter]").forEach((filterButton) => {
                const selected = filterButton === button;
                filterButton.classList.toggle("is-active", selected);
                filterButton.setAttribute("aria-pressed", String(selected));
            });
            render();
        });
    });
    document.getElementById("userFilesPrevious").addEventListener("click", () => {
        if (page <= 1) return;
        page -= 1;
        render();
    });
    document.getElementById("userFilesNext").addEventListener("click", () => {
        const pageCount = Math.max(1, Math.ceil(getVisibleFiles().length / FILES_PER_PAGE));
        if (page >= pageCount) return;
        page += 1;
        render();
    });
    passphraseForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const passphrase = passphraseInput.value;
        if (mode === "upload" && passphrase.length < 12) {
            passphraseFeedback.textContent = "Use a passphrase with at least 12 characters.";
            return;
        }
        if (mode === "upload" && passphrase !== confirmInput.value) {
            passphraseFeedback.textContent = "The passphrases do not match.";
            return;
        }
        submitButton.disabled = true;
        passphraseFeedback.textContent = mode === "upload" ? "Encrypting and uploading…" : "Decrypting file…";
        try {
            if (mode === "upload" && pendingFile) await uploadFile(pendingFile, passphrase);
            if (mode === "download" && pendingRecord) await decryptAndDownload(pendingRecord, passphrase);
            passphraseDialog.close();
        } catch (error) {
            passphraseFeedback.textContent = mode === "download" && error?.name === "OperationError"
                ? "Incorrect passphrase or damaged file. No data was downloaded."
                : error.message || "The file operation failed.";
        } finally {
            submitButton.disabled = false;
        }
    });
    document.getElementById("userFilePassphraseClose").addEventListener("click", () => passphraseDialog.close());
    document.getElementById("userFilePassphraseCancel").addEventListener("click", () => passphraseDialog.close());
    passphraseDialog.addEventListener("close", () => {
        pendingFile = null;
        pendingRecord = null;
        passphraseForm.reset();
        passphraseFeedback.textContent = "";
    });

    return { start, stop, openUpload };
}
