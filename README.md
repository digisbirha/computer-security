# SecureText

A browser-based cryptography learning site with Caesar and monoalphabetic ciphers, Firebase Authentication, private activity metadata, and encrypted Cloud Storage files.

## Project layout

```text
SecureText-Firebase-Integrated/
├── index.html              # Convenience redirect to the hosted app
├── public/                 # Firebase Hosting document root and app source
│   ├── assets/
│   │   ├── css/            # Site and dashboard styles
│   │   ├── images/         # Brand and instructional images
│   │   └── js/
│   │       ├── app/        # Landing-page behavior
│   │       ├── crypto/     # Cipher and file-encryption logic
│   │       ├── dashboard/  # Signed-in user features
│   │       └── firebase/   # Firebase setup and authentication
│   ├── index.html          # Main site and sign-in entry point
│   └── dashboard.html      # Authenticated user dashboard
├── docs/                   # Firebase setup guide
├── tests/crypto/            # Cipher and file-encryption unit tests
├── .github/workflows/      # GitHub Actions CI
├── firebase.json           # Hosting and Firebase rules configuration
├── package.json            # Test command and Firebase client dependency
├── firestore.rules         # Owner-scoped Firestore security rules
└── storage.rules           # Owner-scoped encrypted object rules
```

## Run locally

Serve `public/index.html` over HTTP. In VS Code, open that file and start Live Server. Do not use a `file://` URL because the app uses JavaScript modules.

Firebase client configuration is in `public/assets/js/firebase/firebase.js`. Authentication providers and authorized domains must be enabled in the Firebase Console. See [docs/FIREBASE-SETUP.md](docs/FIREBASE-SETUP.md) for setup details.

The user dashboard includes Caesar and monoalphabetic text tools and **My Files** for passphrase-protected encryption/decryption of files up to 20 MB. Each user can access only their own profile, activity, and files.

Run the cipher and file-encryption tests with:

```powershell
npm test
```

GitHub Actions runs the application tests on pushes and pull requests using Node.js 22.

## Deploy

From the project root:

```powershell
firebase deploy --only firestore:rules,storage,hosting
```

## Security note

Caesar and substitution ciphers are educational examples, not modern encryption. Firestore activity stores operation metadata only; message contents and encryption keys are not uploaded. User file content is encrypted in the browser with AES-GCM before Cloud Storage upload. Each signed-in user can access only their own data.
