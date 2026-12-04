// Match the new-password limits in server/auth.go.
const MIN_PASSWORD_CHARACTERS = 12;
const MAX_PASSWORD_BYTES = 72;

export const NEW_PASSWORD_REQUIREMENTS = `Use at least ${MIN_PASSWORD_CHARACTERS} characters and at most ${MAX_PASSWORD_BYTES} UTF-8 bytes.`;

function getLengthIssue(password: string) {
  if (!password) return null;

  const charactersShort = MIN_PASSWORD_CHARACTERS - [...password].length;
  if (charactersShort > 0) {
    return {
      message: `Add ${charactersShort} more ${charactersShort === 1 ? "character" : "characters"}.`,
      announcement: "New password is too short.",
    };
  }

  const bytesOver = new TextEncoder().encode(password).length - MAX_PASSWORD_BYTES;
  if (bytesOver > 0) {
    return {
      message: `New password is ${bytesOver} UTF-8 ${bytesOver === 1 ? "byte" : "bytes"} over the limit.`,
      announcement: "New password is too long.",
    };
  }

  return null;
}

export function getNewPasswordFeedback(password: string, confirmation: string) {
  const lengthIssue = getLengthIssue(password);
  const lengthMessage = lengthIssue?.message ?? (password ? "Length requirements met." : "");
  const hasConfirmation = confirmation !== "";
  const matches = hasConfirmation && confirmation === password;

  return {
    isValid: matches && !lengthIssue,
    lengthInvalid: Boolean(lengthIssue),
    confirmationMismatch: hasConfirmation && !matches,
    lengthMessage,
    lengthAnnouncement: lengthIssue?.announcement ?? lengthMessage,
    confirmationMessage: confirmation && (matches ? "Passwords match." : "Passwords do not match."),
  };
}
