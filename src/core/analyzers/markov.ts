// Character-level Markov language model (interpolated trigram, OMEN/PCFG-style)
//
// Why: uniform brute-force (26^n) massively overestimates the strength of letter strings
// that "sound like" human language — names, nicknames, fandom characters, glued words in
// transliteration, etc. Real crackers (hashcat --markov-hcstat2, OMEN, PCFG, JtR incremental)
// enumerate candidates in descending Markov probability, so pronounceable strings fall long
// before random ones. Instead of hardcoding any specific names, we train an interpolated
// trigram model on the dictionaries embedded in the app and score tokens by Markov surprisal.
//
// Cross-entropy guarantee: for truly random letter strings, the expected surprisal under ANY
// proper distribution is >= log2(|alphabet|), so random passwords are never under-rated on
// average — only human-like strings get cheaper.

import { commonPasswords, cyrillicToTranslitVariants, getEnSet, getRuBaseSet, TRANSLIT_WEAK } from './patterns.ts';

interface MarkovModel {
  alphabet: string;
  index: Map<string, number>;
  size: number; // alphabet size + 1 (start boundary)
  uni: Float64Array;
  uniTotal: number;
  bi: Float64Array;
  biCtx: Float64Array;
  tri: Float64Array;
  triCtx: Float64Array;
}

const LATIN = 'abcdefghijklmnopqrstuvwxyz';
const CYRILLIC = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';

const LAMBDA_TRI = 0.6;
const LAMBDA_BI = 0.3;
const LAMBDA_UNI = 0.1;

/**
 * Bits/char below which a letters-only string is considered "human-language-like".
 * Calibrated empirically (n=2000 uniform random strings of length 8..17):
 *   Latin random:    min 3.72 · p1 4.61 · p5 5.30 · median 6.60
 *   Cyrillic random: min 4.51 · p1 5.57 · median 7.42
 *   Names / nicknames / words / translit: 2.9 … 4.6
 * → thresholds keep the false-positive rate on random strings below ~1%.
 */
export const NATURAL_BPC_THRESHOLD_LATIN = 4.4;
export const NATURAL_BPC_THRESHOLD_CYRILLIC = 5.0;
/** Minimal letters-core length to apply natural-language classification. */
export const NATURAL_MIN_LEN = 6;

function createModel(alphabet: string): MarkovModel {
  const index = new Map<string, number>();
  [...alphabet].forEach((ch, i) => index.set(ch, i));
  const size = alphabet.length + 1;
  return {
    alphabet,
    index,
    size,
    uni: new Float64Array(size),
    uniTotal: 0,
    bi: new Float64Array(size * size),
    biCtx: new Float64Array(size),
    tri: new Float64Array(size * size * size),
    triCtx: new Float64Array(size * size)
  };
}

function train(model: MarkovModel, word: string): void {
  const start = model.size - 1;
  let p2 = start;
  let p1 = start;
  for (const ch of word) {
    const c = model.index.get(ch);
    if (c === undefined) {
      p2 = start;
      p1 = start;
      continue;
    }
    model.uni[c]++;
    model.uniTotal++;
    model.bi[p1 * model.size + c]++;
    model.biCtx[p1]++;
    const ctx = p2 * model.size + p1;
    model.tri[ctx * model.size + c]++;
    model.triCtx[ctx]++;
    p2 = p1;
    p1 = c;
  }
}

function probability(model: MarkovModel, p2: number, p1: number, c: number): number {
  const V = model.alphabet.length;
  const ctx = p2 * model.size + p1;
  const triCtx = model.triCtx[ctx];
  const biCtx = model.biCtx[p1];

  const w3 = triCtx > 0 ? LAMBDA_TRI : 0;
  const w2 = biCtx > 0 ? LAMBDA_BI : 0;
  const w1 = LAMBDA_UNI;
  const norm = w3 + w2 + w1;

  const pTri = triCtx > 0 ? model.tri[ctx * model.size + c] / triCtx : 0;
  const pBi = biCtx > 0 ? model.bi[p1 * model.size + c] / biCtx : 0;
  const pUni = (model.uni[c] + 1) / (model.uniTotal + V); // add-one smoothing -> never zero

  return (w3 * pTri + w2 * pBi + w1 * pUni) / norm;
}

let _latin: MarkovModel | null = null;
let _cyrillic: MarkovModel | null = null;

function getLatinModel(): MarkovModel {
  if (_latin) return _latin;
  const m = createModel(LATIN);
  const onlyLatin = /^[a-z]+$/;
  for (const w of getEnSet()) if (onlyLatin.test(w)) train(m, w);
  for (const w of commonPasswords) if (onlyLatin.test(w)) train(m, w);
  for (const w of TRANSLIT_WEAK) if (onlyLatin.test(w)) train(m, w);
  // Russian vocabulary in Latin transliteration (very common in RU-speaking password corpora)
  for (const w of getRuBaseSet()) {
    const primary = cyrillicToTranslitVariants(w)[0];
    if (primary && onlyLatin.test(primary)) train(m, primary);
  }
  _latin = m;
  return m;
}

function getCyrillicModel(): MarkovModel {
  if (_cyrillic) return _cyrillic;
  const m = createModel(CYRILLIC);
  const onlyCyr = /^[а-яё]+$/;
  for (const w of getRuBaseSet()) if (onlyCyr.test(w)) train(m, w);
  for (const w of commonPasswords) if (onlyCyr.test(w)) train(m, w);
  _cyrillic = m;
  return m;
}

function pickModel(lower: string): MarkovModel | null {
  if (/^[a-z]+$/.test(lower)) return getLatinModel();
  if (/^[а-яё]+$/.test(lower)) return getCyrillicModel();
  return null;
}

/**
 * Raw Markov surprisal (in bits) of a single-script letters-only token, without overhead.
 * Returns null for tokens containing non-letters or mixed scripts.
 */
export function markovSurprisal(token: string): number | null {
  if (!token) return null;
  const lower = token.toLowerCase();
  const model = pickModel(lower);
  if (!model) return null;
  const start = model.size - 1;
  let p2 = start;
  let p1 = start;
  let bits = 0;
  for (const ch of lower) {
    const c = model.index.get(ch)!;
    bits += -Math.log2(probability(model, p2, p1, c));
    p2 = p1;
    p1 = c;
  }
  return bits;
}

/**
 * Guess cost (log2) of enumerating this token with an OMEN-like Markov enumerator.
 * Adds log2(length) overhead for length enumeration. Case variants are handled by the caller.
 */
export function markovLogGuesses(token: string): number | null {
  const bits = markovSurprisal(token);
  if (bits === null) return null;
  return bits + Math.log2(Math.max(2, [...token].length));
}

export function markovBitsPerChar(token: string): number | null {
  const bits = markovSurprisal(token);
  if (bits === null) return null;
  return bits / [...token].length;
}

export interface NaturalLanguageInfo {
  /** Letters core looks like a human-language string (name, nickname, word, translit). */
  isNatural: boolean;
  /** The whole password IS that letters core (no capitalization tricks, no prefix/suffix). */
  isPure: boolean;
  bitsPerChar: number | null;
  core: string;
}

const NOT_NATURAL: NaturalLanguageInfo = { isNatural: false, isPure: false, bitsPerChar: null, core: '' };

/**
 * Detects "optional short prefix + human-language-like letters + predictable mangling suffix" structure:
 *   core                          -> pure natural (e.g. lowercase name/nickname)
 *   Core / core123 / Core2024! / Core_1995 / 123core!
 *                                 -> natural with Hashcat-style trivial rules (c, $2$0$2$4$!, ^1^2^3)
 * Does not rely on hardcoded names: only on Markov surprisal of the letters core.
 */
export function analyzeNaturalLanguage(password: string): NaturalLanguageInfo {
  if (!password || password.length > 64) return NOT_NATURAL;
  // Support optional short prefix (0..3 chars) + single-script letters core + optional short suffix (0..6 chars, e.g. "_2024!")
  const m = password.match(/^([0-9!@#$%^&*()_+\-=.?]{0,3})([A-Za-zА-Яа-яЁё]+)([0-9!@#$%^&*()_+\-=.?]{0,6})$/);
  if (!m) return NOT_NATURAL;
  const [, prefix, rawCore, suffix] = m;
  if ([...rawCore].length < NATURAL_MIN_LEN) return NOT_NATURAL;
  // Total non-letter decoration should be predictable (<= 6 chars combined)
  if (prefix.length + suffix.length > 6) return NOT_NATURAL;

  const isAllLower = rawCore === rawCore.toLowerCase();
  const isAllUpper = rawCore === rawCore.toUpperCase();
  const isCapitalized = rawCore[0] === rawCore[0].toUpperCase() && rawCore.slice(1) === rawCore.slice(1).toLowerCase();
  // Arbitrary internal capitalization adds entropy -> not trivially mangled
  if (!isAllLower && !isAllUpper && !isCapitalized) return NOT_NATURAL;

  const core = rawCore.toLowerCase();
  const bpc = markovBitsPerChar(core);
  if (bpc === null) return NOT_NATURAL;

  const threshold = /^[a-z]+$/.test(core) ? NATURAL_BPC_THRESHOLD_LATIN : NATURAL_BPC_THRESHOLD_CYRILLIC;
  const isNatural = bpc < threshold;
  return {
    isNatural,
    isPure: isNatural && prefix.length === 0 && suffix.length === 0 && (isAllLower || isAllUpper),
    bitsPerChar: Number(bpc.toFixed(2)),
    core
  };
}
