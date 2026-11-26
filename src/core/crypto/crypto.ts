// Cryptographically secure PRNG, Web Crypto API abstractions, pure-JS FIPS 180-4 SHA-1/SHA-256 fallbacks,
// universal clipboard helper (Secure & Non-Secure contexts), local hardware micro-benchmark, and string generators.

const CUR_YEAR = new Date().getFullYear();

export const TRIVIAL4_SET = new Set([
  '1234', '4321', '1111', '0000', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1212', '2121', '1122', '2211', '0011', '1100', '1313', '6969', '4200', '0420',
  '2580', '0852', '1470', '0741', '1379', '9731', '1590', '3570', '1004', '2000',
  '1980', '1985', '1988', '1989', '1990', '1991', '1992', '1993', '1994', '1995',
  '1996', '1997', '1998', '1999', '2001', '2002', '2003', '2004', '2005',
  String(CUR_YEAR - 2), String(CUR_YEAR - 1), String(CUR_YEAR), String(CUR_YEAR + 1), String(CUR_YEAR + 2)
]);

const segmenter = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
  ? new Intl.Segmenter('ru', { granularity: 'grapheme' })
  : null;

/**
 * Safely slices a string to at most `maxCodeUnits` UTF-16 code units without splitting a surrogate pair.
 */
function safePreSlice(str: string, maxCodeUnits: number): string {
  if (str.length <= maxCodeUnits) return str;
  let end = maxCodeUnits;
  const lastCode = str.charCodeAt(end - 1);
  // High surrogate at boundary -> step back 1 so we don't emit a lone surrogate
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return str.slice(0, end);
}

/**
 * Splits a string into Unicode grapheme clusters (preserving ZWJ emoji sequences, skin-tone modifiers, flags).
 * Bounded to `maxGraphemes` (default 512) with O(maxGraphemes) worst-case time even on multi-megabyte pastes.
 */
export function toGraphemes(s: string, maxGraphemes = 512): string[] {
  const raw = String(s ?? '');
  if (!raw || maxGraphemes <= 0) return [];
  // Upper-bound raw UTF-16 length (complex ZWJ emojis can take up to ~11 code units)
  const bounded = safePreSlice(raw, maxGraphemes * 12);
  const out: string[] = [];
  if (segmenter) {
    for (const seg of segmenter.segment(bounded)) {
      out.push(seg.segment);
      if (out.length >= maxGraphemes) break;
    }
    return out;
  }
  for (const ch of bounded) {
    out.push(ch);
    if (out.length >= maxGraphemes) break;
  }
  return out;
}

export function strLen(s: string, maxGraphemes = 512): number {
  return toGraphemes(s, maxGraphemes).length;
}

export function utf8ByteLength(s: string): number {
  if (!s) return 0;
  return encodeUtf8(s).length;
}

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"'`]/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;'
  }[c] || c));
}

export function escapeCSV(s: string | number | null | undefined): string {
  let str = String(s ?? '');
  // Prevent CSV / Spreadsheet Formula Injection (CWE-1236)
  if (/^\s*[=+\-@|\t\r]/.test(str)) str = "'" + str;
  if (/[;,\t \n\r|]/.test(str) || str.includes('"')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Spec-compliant UTF-8 encoder (WHATWG Encoding standard).
 * Emits U+FFFD (0xEF 0xBF 0xBD) for unpaired high or low surrogates.
 */
export function encodeUtf8(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const utf8: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let charcode = str.charCodeAt(i);
    if (charcode < 0x80) {
      utf8.push(charcode);
    } else if (charcode < 0x800) {
      utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f));
    } else if (charcode >= 0xd800 && charcode <= 0xdbff) {
      // High surrogate: verify paired low surrogate
      if (i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i++;
          charcode = 0x10000 + (((charcode & 0x3ff) << 10) | (next & 0x3ff));
          utf8.push(
            0xf0 | (charcode >> 18),
            0x80 | ((charcode >> 12) & 0x3f),
            0x80 | ((charcode >> 6) & 0x3f),
            0x80 | (charcode & 0x3f)
          );
          continue;
        }
      }
      // Unpaired high surrogate -> U+FFFD
      utf8.push(0xef, 0xbf, 0xbd);
    } else if (charcode >= 0xdc00 && charcode <= 0xdfff) {
      // Unpaired low surrogate -> U+FFFD
      utf8.push(0xef, 0xbf, 0xbd);
    } else {
      utf8.push(
        0xe0 | (charcode >> 12),
        0x80 | ((charcode >> 6) & 0x3f),
        0x80 | (charcode & 0x3f)
      );
    }
  }
  return new Uint8Array(utf8);
}

function rotl(n: number, s: number): number {
  return (n << s) | (n >>> (32 - s));
}

function rotr(n: number, s: number): number {
  return (n >>> s) | (n << (32 - s));
}

// Pure-JS FIPS 180-4 SHA-1 implementation for non-HTTPS LAN origins where crypto.subtle is unavailable
export function sha1Pure(str: string): string {
  const msg = encodeUtf8(str);
  const ml = msg.length;
  const bitLenHi = Math.floor((ml * 8) / 0x100000000);
  const bitLenLo = (ml * 8) >>> 0;

  const padLen = ((ml + 8) >>> 6) + 1;
  const words = new Int32Array(padLen * 16);

  for (let i = 0; i < ml; i++) {
    words[i >> 2] |= msg[i] << (24 - (i & 3) * 8);
  }
  words[ml >> 2] |= 0x80 << (24 - (ml & 3) * 8);
  words[words.length - 2] = bitLenHi;
  words[words.length - 1] = bitLenLo;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Int32Array(80);

  for (let i = 0; i < words.length; i += 16) {
    for (let t = 0; t < 16; t++) w[t] = words[i + t];
    for (let t = 16; t < 80; t++) {
      w[t] = rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4;

    for (let t = 0; t < 80; t++) {
      let f = 0, k = 0;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[t]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  return [h0, h1, h2, h3, h4]
    .map(h => (h >>> 0).toString(16).padStart(8, '0'))
    .join('')
    .toUpperCase();
}

const SHA256_K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

// Pure-JS FIPS 180-4 SHA-256 implementation for non-HTTPS contexts
export function sha256Pure(str: string): string {
  const msg = encodeUtf8(str);
  const ml = msg.length;
  const bitLenHi = Math.floor((ml * 8) / 0x100000000);
  const bitLenLo = (ml * 8) >>> 0;

  const padLen = ((ml + 8) >>> 6) + 1;
  const words = new Int32Array(padLen * 16);

  for (let i = 0; i < ml; i++) {
    words[i >> 2] |= msg[i] << (24 - (i & 3) * 8);
  }
  words[ml >> 2] |= 0x80 << (24 - (ml & 3) * 8);
  words[words.length - 2] = bitLenHi;
  words[words.length - 1] = bitLenLo;

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  const w = new Int32Array(64);

  for (let i = 0; i < words.length; i += 16) {
    for (let t = 0; t < 16; t++) w[t] = words[i + t];
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;

    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(v => (v >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

const UINT32_RANGE = 0x100000000;
const SAFE_53_RANGE = 0x20000000000000; // 2^53

/**
 * Unbiased cryptographically secure integer in [0, max).
 * Handles all positive safe integers up to Number.MAX_SAFE_INTEGER (2^53 - 1) without modulo bias or infinite loops.
 */
export function secureRandom(max: number): number {
  if (!Number.isSafeInteger(max) || max <= 0) {
    throw new RangeError('max must be a positive safe integer');
  }
  if (max === 1) return 0;

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    if (max <= UINT32_RANGE) {
      const arr = new Uint32Array(1);
      const limit = Math.floor(UINT32_RANGE / max) * max;
      let v: number;
      do {
        crypto.getRandomValues(arr);
        v = arr[0];
      } while (v >= limit);
      return v % max;
    }
    // 53-bit unbiased rejection sampling for max in (2^32, 2^53 - 1]
    const arr = new Uint32Array(2);
    const limit = Math.floor(SAFE_53_RANGE / max) * max;
    let v: number;
    do {
      crypto.getRandomValues(arr);
      // Combine 21 bits from arr[0] and 32 bits from arr[1] -> uniform integer in [0, 2^53)
      v = (arr[0] >>> 11) * UINT32_RANGE + arr[1];
    } while (v >= limit);
    return v % max;
  }
  return Math.floor(Math.random() * max);
}

/**
 * Generates a CSPRNG hexadecimal ID string (suitable for audit certificates, sessions, and nonces).
 */
export function generateSecureHex(byteLength = 4): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function sha1(str: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    }
  } catch {
    // Fall through to pure-JS SHA-1
  }
  return sha1Pure(str);
}

export async function sha256(str: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fall through to pure-JS SHA-256
  }
  return sha256Pure(str);
}

// Universal clipboard copy helper that works in both Secure (HTTPS/localhost)
// and Non-Secure (HTTP LAN IP, embedded webview) contexts.
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to synchronous execCommand('copy') fallback
    }
  }

  if (typeof document !== 'undefined') {
    let textArea: HTMLTextAreaElement | null = null;
    const activeEl = document.activeElement as HTMLElement | null;
    try {
      textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.setAttribute('readonly', '');
      textArea.setAttribute('aria-hidden', 'true');
      textArea.tabIndex = -1;
      textArea.style.position = 'fixed';
      textArea.style.top = '-9999px';
      textArea.style.left = '-9999px';
      textArea.style.opacity = '0';
      textArea.style.pointerEvents = 'none';
      document.body.appendChild(textArea);

      textArea.focus({ preventScroll: true });
      textArea.select();
      textArea.setSelectionRange(0, text.length);

      return document.execCommand('copy') === true;
    } catch {
      return false;
    } finally {
      if (textArea && textArea.parentNode) {
        textArea.parentNode.removeChild(textArea);
      }
      if (activeEl && activeEl.isConnected && typeof activeEl.focus === 'function') {
        try {
          activeEl.focus({ preventScroll: true });
        } catch {
          // Ignore focus restore errors
        }
      }
    }
  }

  return false;
}

export function fastFingerprint(str: string): string {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

const KEYPAD_TRIVIAL_LINES = ['2580', '0852', '1470', '0741', '147', '741', '258', '852', '369', '963', '159', '951', '357', '753'];

/**
 * Comprehensive trivial PIN detector:
 * - Known top-trivial 4-digit PINs and years
 * - Single repeated digit (111111)
 * - Ascending / descending sequences (123456, 987654, 890123)
 * - Repeating periodic blocks (121212, 123123, 4545)
 * - Paired repeated digits (112233, 001122)
 * - Palindromes for length <= 8 (1221, 123321)
 * - Keypad column/diagonal walks (2580, 1470, 159753)
 * - Embedded birth/recent years (1940..CUR_YEAR+5) in 4..8 digit PINs
 */
export function isTrivialPin(pin: string): boolean {
  if (!pin || !/^\d+$/.test(pin)) return true;
  if (TRIVIAL4_SET.has(pin) || /^(.)\1+$/.test(pin)) return true;

  const n = pin.length;

  // Monotonic ascending or descending (including mod-10 wrap)
  let ascending = true;
  let descending = true;
  for (let i = 0; i < n - 1; i++) {
    const prev = pin.charCodeAt(i) - 48;
    const next = pin.charCodeAt(i + 1) - 48;
    if (next !== (prev + 1) % 10) ascending = false;
    if (next !== (prev - 1 + 10) % 10) descending = false;
    if (!ascending && !descending) break;
  }
  if (ascending || descending) return true;

  // Repeating periodic block (1212, 123123, 121212, 424242)
  for (let blockLen = 1; blockLen <= Math.floor(n / 2); blockLen++) {
    if (n % blockLen !== 0) continue;
    const block = pin.slice(0, blockLen);
    if (block.repeat(n / blockLen) === pin) return true;
  }

  // Paired repeats (1122, 112233, 998877)
  if (n % 2 === 0) {
    let allPairs = true;
    for (let i = 0; i < n; i += 2) {
      if (pin[i] !== pin[i + 1]) {
        allPairs = false;
        break;
      }
    }
    if (allPairs) return true;
  }

  // Palindrome for short PINs (1221, 123321, 501105)
  if (n <= 6) {
    const rev = [...pin].reverse().join('');
    if (rev === pin) return true;
  }

  // Keypad line / diagonal patterns dominating PIN
  for (const line of KEYPAD_TRIVIAL_LINES) {
    if (line.length >= 4 && pin.includes(line)) return true;
    if (n <= 6 && line.length === 3 && (pin.startsWith(line) && pin.endsWith(line))) return true;
  }

  // Embedded 4-digit birth/recent year inside 4..6 digit PINs
  if (n <= 6) {
    const yrMatch = pin.match(/(19[4-9]\d|20[0-3]\d)/);
    if (yrMatch) {
      const y = Number(yrMatch[1]);
      if (y >= 1940 && y <= CUR_YEAR + 5) return true;
    }
  }

  return false;
}

export function generatePin(length = 6, avoidTrivial = true): string {
  if (!Number.isInteger(length) || length < 4 || length > 32) {
    throw new RangeError('PIN length must be an integer between 4 and 32.');
  }
  let tries = 0;
  while (tries++ < 200) {
    let pin = '';
    for (let i = 0; i < length; i++) pin += secureRandom(10).toString();
    if (!avoidTrivial || !isTrivialPin(pin)) return pin;
  }
  throw new Error('Unable to generate a non-trivial PIN after 200 attempts.');
}

export interface GeneratorOptions {
  upper: boolean;
  lower: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeSimilar: boolean;
  customSymbols?: string;
}

export function generatePassword(length: number, opts: GeneratorOptions): string | null {
  const sets: string[] = [];
  let upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let lower = 'abcdefghijklmnopqrstuvwxyz';
  let numbers = '0123456789';
  const rawSymbols = (opts.customSymbols && opts.customSymbols.trim().length > 0)
    ? Array.from(new Set([...opts.customSymbols.trim()])).join('')
    : '!@#$%^&*()_+-=[]{}|;:,.<>?';
  let symbols = rawSymbols;

  if (opts.excludeSimilar) {
    upper = upper.replace(/[ILO]/g, '');
    lower = lower.replace(/[ilo]/g, '');
    numbers = numbers.replace(/[01]/g, '');
    symbols = symbols.replace(/[|]/g, '');
    if (!symbols) symbols = '!@#$%^&*+-=?';
  }
  if (opts.upper) sets.push(upper);
  if (opts.lower) sets.push(lower);
  if (opts.numbers) sets.push(numbers);
  if (opts.symbols) sets.push(symbols);

  if (!sets.length) return null;
  if (length < sets.length) length = sets.length;

  const all = sets.join('');
  const chars: string[] = sets.map(s => s[secureRandom(s.length)]);
  while (chars.length < length) {
    chars.push(all[secureRandom(all.length)]);
  }

  // Fisher-Yates unbiased shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandom(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const PRONOUNCE_CONS = ['b', 'c', 'd', 'f', 'g', 'h', 'j', 'k', 'm', 'n', 'p', 'r', 's', 't', 'v', 'w', 'x', 'z'];
const PRONOUNCE_VOWELS = ['a', 'e', 'i', 'o', 'u', 'y'];

/**
 * Generates a structured, pronounceable syllable-based password fortified with CSPRNG digits & symbols.
 * Useful when users need to type a credential manually on mobile / TV / BIOS without copy-paste.
 */
export function generatePronounceablePassword(syllables = 5, separator = '-'): string {
  const count = Math.max(3, Math.min(8, syllables));
  const syms = '!#$%&*+@?';
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const c1 = PRONOUNCE_CONS[secureRandom(PRONOUNCE_CONS.length)];
    const v = PRONOUNCE_VOWELS[secureRandom(PRONOUNCE_VOWELS.length)];
    const c2 = PRONOUNCE_CONS[secureRandom(PRONOUNCE_CONS.length)];
    const syl = (i % 2 === 0 ? c1.toUpperCase() : c1) + v + c2;
    parts.push(syl);
  }
  const num = secureRandom(900) + 100;
  const sym = syms[secureRandom(syms.length)];
  const insertPos = secureRandom(parts.length);
  parts[insertPos] = parts[insertPos] + sym + num;
  return parts.join(separator);
}

export interface LocalCryptoBenchmarkResult {
  sha256HashesPerSec: number;
  pbkdf2IterPerSec: number;
  pbkdf2600kMs: number;
  usedWebCrypto: boolean;
  measuredAt: number;
}

/**
 * Runs a real, short (~120ms) cryptographic micro-benchmark in the user's browser
 * using Web Crypto API (SHA-256 and PBKDF2-SHA256) to measure local hardware throughput.
 */
export async function benchmarkLocalCrypto(): Promise<LocalCryptoBenchmarkResult> {
  const usedWebCrypto = typeof crypto !== 'undefined' && Boolean(crypto.subtle);
  const sampleData = encodeUtf8('vaultcheck-benchmark-payload-v36');
  // Ensure clean ArrayBuffer view for strict TS 7 WebCrypto typing
  const sampleBuf = new Uint8Array(sampleData.length);
  sampleBuf.set(sampleData);

  // 1. Measure SHA-256 throughput over ~60ms
  let shaCount = 0;
  const t0 = performance.now();
  if (usedWebCrypto) {
    while (performance.now() - t0 < 60 && shaCount < 10000) {
      await crypto.subtle.digest('SHA-256', sampleBuf);
      shaCount++;
    }
  } else {
    while (performance.now() - t0 < 60 && shaCount < 5000) {
      sha256Pure('vaultcheck-benchmark-' + shaCount);
      shaCount++;
    }
  }
  const shaElapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
  const sha256HashesPerSec = Math.round(shaCount / shaElapsedSec);

  // 2. Measure PBKDF2-SHA256 (50,000 iterations) if Web Crypto available
  let pbkdf2IterPerSec = 50000;
  let pbkdf2600kMs = 12000;
  if (usedWebCrypto && typeof crypto.subtle.importKey === 'function' && typeof crypto.subtle.deriveBits === 'function') {
    try {
      const salt = new Uint8Array(16);
      crypto.getRandomValues(salt);
      const key = await crypto.subtle.importKey('raw', sampleBuf, 'PBKDF2', false, ['deriveBits']);
      const iters = 50000;
      const tp0 = performance.now();
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters },
        key,
        256
      );
      const tpElapsed = Math.max(1, performance.now() - tp0);
      pbkdf2IterPerSec = Math.round((iters / tpElapsed) * 1000);
      pbkdf2600kMs = Math.round((600000 / pbkdf2IterPerSec) * 1000);
    } catch {
      // Keep fallback estimate
    }
  }

  return {
    sha256HashesPerSec,
    pbkdf2IterPerSec,
    pbkdf2600kMs,
    usedWebCrypto,
    measuredAt: Date.now()
  };
}
