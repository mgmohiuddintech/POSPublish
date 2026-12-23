/**
 * Google Authenticator codes (RFC 6238: six digits, 30 seconds, SHA-1). An authorized person proves they are
 * standing at the till by typing the code their phone shows right now.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const CODE_SECONDS = 30;

export function base32(bytes: Uint8Array): string {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  let out = "";
  for (let at = 0; at < bits.length; at += 5) out += ALPHABET[parseInt(bits.slice(at, at + 5).padEnd(5, "0"), 2)];
  return out;
}

export function fromBase32(text: string): Uint8Array {
  let bits = "";
  for (const letter of text.toUpperCase().replace(/[\s=]/g, "")) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) throw new Error("server");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let at = 0; at < bytes.length; at += 1) bytes[at] = parseInt(bits.slice(at * 8, at * 8 + 8), 2);
  return bytes;
}

/** A new secret key: 160 random bits, as the letters an authenticator app accepts. */
export function newSecret(): string {
  return base32(crypto.getRandomValues(new Uint8Array(20)));
}

/** The 30-second step a moment falls in. */
export function stepAt(time: number): number {
  return Math.floor(time / 1000 / CODE_SECONDS);
}

/** The six digits an authenticator shows for a secret during one step. */
export async function codeAt(secret: string, step: number): Promise<string> {
  const counter = new Uint8Array(8);
  let rest = step;
  for (let at = 7; at >= 0; at -= 1) {
    counter[at] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  const key = await crypto.subtle.importKey("raw", fromBase32(secret) as BufferSource, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter as BufferSource));
  const offset = (mac[19] ?? 0) & 15;
  const number =
    (((mac[offset] ?? 0) & 127) * 2 ** 24 + (mac[offset + 1] ?? 0) * 2 ** 16 + (mac[offset + 2] ?? 0) * 2 ** 8 + (mac[offset + 3] ?? 0)) %
    1_000_000;
  return String(number).padStart(6, "0");
}

/**
 * The step a typed code belongs to, or null when it is wrong. The code before and the code after the current one
 * are accepted, for a phone clock that is a little off; a step at or before `usedStep` is refused, so a code works once.
 */
export async function matchingStep(secret: string, typed: string, time: number, usedStep = 0): Promise<number | null> {
  if (!/^\d{6}$/.test(typed)) return null;
  const now = stepAt(time);
  let found: number | null = null;
  for (const step of [now - 1, now, now + 1]) {
    // Every candidate is computed, so the time taken says nothing about which one matched.
    const code = await codeAt(secret, step);
    let same = 0;
    for (let at = 0; at < 6; at += 1) same |= code.charCodeAt(at) ^ typed.charCodeAt(at);
    if (same === 0 && step > usedStep && found === null) found = step;
  }
  return found;
}

/** The link an authenticator app opens (or reads from a QR code) to add the account. */
export function authenticatorLink(secret: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
