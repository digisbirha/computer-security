export const MIN_PASSWORD_LENGTH = 8;

export function isValidEmailAddress(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function getPasswordLengthError(password) {
    const charactersNeeded = Math.max(0, MIN_PASSWORD_LENGTH - password.length);
    return charactersNeeded
        ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters (${charactersNeeded} more needed).`
        : "";
}

export function validateAuthFields(fields, touched, mode) {
    const emailValid = isValidEmailAddress(fields.email);
    const passwordError = getPasswordLengthError(fields.password);
    const passwordValid = passwordError.length === 0;
    const registering = mode === "register";
    const nameValid = !registering || fields.name.trim().length > 0;
    const confirmPasswordValid = !registering
        || (fields.confirmPassword.length > 0 && fields.confirmPassword === fields.password);

    return {
        name: {
            valid: nameValid,
            message: !touched.name ? "" : nameValid ? "Name looks good." : "Please enter your full name."
        },
        email: {
            valid: emailValid,
            message: !touched.email
                ? ""
                : emailValid
                    ? "Email address looks good."
                    : "Please enter a valid email address (e.g., name@example.com)."
        },
        password: {
            valid: passwordValid,
            message: !touched.password
                ? ""
                : passwordValid
                    ? "Password meets the 8-character requirement."
                    : passwordError
        },
        confirmPassword: {
            valid: confirmPasswordValid,
            message: !registering || !touched.confirmPassword
                ? ""
                : confirmPasswordValid
                    ? "Passwords match."
                    : "Passwords do not match."
        }
    };
}
