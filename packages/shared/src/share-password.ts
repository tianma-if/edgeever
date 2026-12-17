export const SHARE_PASSWORD_MIN_LENGTH = 4;
export const SHARE_PASSWORD_MAX_LENGTH = 64;

/**
 * Letters, digits and a small set of safe symbols. Whitespace, quotes and
 * other shell- or URL-hostile characters are rejected on client and API.
 */
export const SHARE_PASSWORD_PATTERN = /^[A-Za-z0-9\-_.!@#$%&*]+$/;

export const isValidSharePassword = (value: string) =>
  value.length >= SHARE_PASSWORD_MIN_LENGTH
  && value.length <= SHARE_PASSWORD_MAX_LENGTH
  && SHARE_PASSWORD_PATTERN.test(value);

const SHARE_PASSWORD_GENERATED_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** Four characters, a hyphen, four characters: easy to read aloud and to type. */
export const generateSharePassword = (): string => {
  const characters: string[] = [];
  const alphabetLength = SHARE_PASSWORD_GENERATED_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLength) * alphabetLength;
  while (characters.length < 8) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    for (const byte of bytes) {
      if (byte >= maxUnbiased) continue;
      characters.push(SHARE_PASSWORD_GENERATED_ALPHABET[byte % alphabetLength]!);
      if (characters.length === 8) break;
    }
  }
  return `${characters.slice(0, 4).join("")}-${characters.slice(4).join("")}`;
};
