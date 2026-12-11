# SecureText Firebase Setup

SecureText is a browser-based cipher learning site with Firebase Authentication, owner-scoped Firestore data, and encrypted files in Cloud Storage. Firebase settings and rules apply to the project selected in `.firebaserc`.

## 1. Confirm the Firebase Web App

1. Open Firebase Console and select `SecureText-Firebase-Integrated` (`text-firebase-integrated`).
2. Open **Project settings → General → Your apps** and select the existing Web app.
3. Confirm its configuration matches `public/assets/js/firebase/firebase.js`.

The Web App configuration is used by the browser and is not a service-account credential. Never put service-account keys in `public/` or commit them.

## 2. Enable Authentication

In Firebase Console, open **Authentication → Sign-in method** and enable the providers the site uses:

- Email/Password
- Google, with a project support email configured

Under **Authentication → Settings → Authorized domains**, ensure `localhost` is present for local development. Add `127.0.0.1` if you serve from that hostname, and add your production hostname before deployment.

## 3. Create Firestore

1. Open **Firestore Database** and create the database in an appropriate location.
2. Open its **Rules** tab and publish the project's `firestore.rules`.

The rules restrict each signed-in user to their own profile, activity, and file metadata. Activity writes are limited to operation metadata; do not store plaintext, passwords, or encryption keys.

## 4. Set up Cloud Storage

1. Open **Storage** and create or select the bucket matching `storageBucket` in `public/assets/js/firebase/firebase.js`.
2. Publish the project's `storage.rules`.

Files are encrypted in the browser with AES-256-GCM before upload. Each user can access only their own files. Files are limited to 20 MB; passphrases are not stored or recoverable.

## 5. Run locally

Do not open `public/index.html` using a `file://` URL. In VS Code, start Live Server from `public/index.html`, then use the HTTP URL it opens. JavaScript modules and Firebase Authentication require a web origin.

Sign in or create an account, then use **My Files** on the user dashboard to manage encrypted files. If Firestore reports permission denied, verify that the database exists and that `firestore.rules` was published to the selected project.

## 6. Deploy

From the project root, deploy the user-facing site and Firebase rules:

```powershell
firebase deploy --only firestore:rules,storage,hosting
```

## Data model

```text
users/
  {uid}/
    uid
    email
    displayName
    photoURL
    lastSeenAt
    disabled
    role
    activity/
      {activityId}/
        operation
        algorithm
        status
        occurredAt
        createdAt
    files/
      {fileId}/
        ownerUid
        fileName
        contentType
        size
        salt
        iv
        createdAt
```

Cloud Storage stores encrypted file content under `users/{uid}/files/{fileId}`. Firestore contains file metadata and the salt/IV needed for decryption, not file contents.

## Security notes

- Caesar and monoalphabetic substitution are educational ciphers, not modern encryption.
- Firestore activity stores operation metadata only. Message contents and encryption keys are not uploaded.
- File encryption uses AES-GCM in the browser. A lost passphrase cannot be reset.
- Keep Firebase Authentication, Firestore, and Storage rules enabled. Never use open test rules on a deployed project.
- Firebase client configuration is visible in the browser by design; access control is enforced by Authentication and the published rules.
