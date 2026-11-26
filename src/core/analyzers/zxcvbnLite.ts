// zxcvbn-lite v36 Analytical Engine:
// - Exact grapheme-indexed pattern matching across Dictionary, Multi-Map L33t, Layout Shift, Translit,
//   Reversed words, Personal Context, Calendar Dates/Years, Spatial Keyboard Walks, Repeats (up to len 32
//   with recursive base cost), Arithmetic Sequences, and OMEN-style Markov Trigram Surprisal.
// - Two-state Contiguous-Span DP guaranteeing exact mathematical consistency:
//   total logGuesses === sum(breakdown[].logGuesses) with zero bruteforce split inflation or emoji inflation!
// - Combinatorial multinomial bruteforce entropy (strictly monotonic, never overestimates 15 lower + 1 upper).

import { toGraphemes } from '../crypto/crypto.ts';
import type { AnalysisOptions, TokenBreakdown } from '../models/types.ts';
import { markovLogGuesses } from './markov.ts';
import {
  buildTrie,
  commonPasswords,
  EN_TO_RU,
  getCombinedDict,
  getContextCacheSignature,
  getEnSet,
  getLeetCandidates,
  getRuBaseSet,
  hasEnWordOrForm,
  hasRuWordOrForm,
  isDictWordAny,
  leetNormalize,
  leetNormalizeAlt,
  leetNormalizeRu,
  matchDate,
  matchKeyboard,
  matchRepeat,
  matchSequence,
  resolveContextItems,
  RU_TO_EN,
  TRANSLIT_WEAK,
  translitToCyrillic
} from './patterns.ts';

const SPECIAL_LOCAL = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\«»—–§±°•·…©®™€£¥₽₹₿]/;
const REFERENCE_YEAR = new Date().getFullYear();
const MAX_DICT_WORD_LEN = 15;
const MAX_ANALYSIS_GRAPHEMES = 256;

// Precomputed log2(n!) table for fast O(1) multinomial combinatorial entropy up to n = 520
const LOG2_FACT = new Float64Array(521);
for (let i = 1; i < LOG2_FACT.length; i++) {
  LOG2_FACT[i] = LOG2_FACT[i - 1] + Math.log2(i);
}

// Character class sizes aligned with index 0..7
const CLASS_CARDINALITIES = [26, 26, 33, 33, 10, 32, 1, 200] as const;
const CLASS_LOG2 = CLASS_CARDINALITIES.map(c => Math.log2(Math.max(1, c)));

export interface RawMatch {
  pattern: string;
  subPattern?: string;
  i: number;
  j: number;
  token: string;
  logGuesses?: number;
  [key: string]: any;
}

export function charClassIndex(ch: string): number {
  if (!ch) return 7;
  if (ch.length === 1) {
    const code = ch.charCodeAt(0);
    if (code >= 97 && code <= 122) return 0; // latin lower (26)
    if (code >= 65 && code <= 90) return 1;  // latin upper (26)
    if ((code >= 1072 && code <= 1103) || code === 1105) return 2; // cyr lower (33)
    if ((code >= 1040 && code <= 1071) || code === 1025) return 3; // cyr upper (33)
    if (code >= 48 && code <= 57) return 4;  // digit (10)
    if (code === 32 || code === 9 || code === 10) return 6; // whitespace (1)
    if (SPECIAL_LOCAL.test(ch) || /^[^\p{L}\p{N}\s]$/u.test(ch)) return 5; // symbol (32)
  }
  return 7; // unicode / emoji / astral grapheme (200)
}

export function charClassMask(ch: string): number {
  return 1 << charClassIndex(ch);
}

export function cardinalityFromMask(mask: number): number {
  let c = 0;
  for (let b = 0; b < 8; b++) {
    if (mask & (1 << b)) c += CLASS_CARDINALITIES[b];
  }
  return c || 10;
}

/**
 * Exact combinatorial bruteforce entropy for a contiguous span of graphemes `chars[start..end)`.
 * Computes `min(L * log2(unionCardinality), multinomialMaskBits + charBits + profileOverheadBits)`:
 * - Single-class spans equal `L * log2(|class|)` exactly.
 * - Balanced random CSPRNG spans equal `L * log2(unionCardinality)`.
 * - Skewed spans (e.g. 15 lowercase + 1 uppercase) are accurately bounded without naive overestimation.
 * - Single ZWJ emojis count as 1 grapheme (never inflated by UTF-16 code unit count).
 * - Strictly monotonic as random graphemes are appended.
 */
function bruteforceFromClassCounts(counts: readonly number[], subLen: number): number {
  if (subLen <= 0) return 0;

  let unionCard = 0;
  let activeClasses = 0;
  let charBits = 0;
  let denomLogFact = 0;

  for (let t = 0; t < 8; t++) {
    const ct = counts[t];
    if (ct > 0) {
      unionCard += CLASS_CARDINALITIES[t];
      activeClasses++;
      charBits += ct * CLASS_LOG2[t];
      denomLogFact += LOG2_FACT[Math.min(ct, 520)];
    }
  }

  const uniformCap = subLen * Math.log2(Math.max(2, unionCard));
  if (activeClasses <= 1 || subLen === 1) {
    return uniformCap;
  }

  const clampedLen = Math.min(subLen, 520);
  const multinomialBits = Math.max(0, LOG2_FACT[clampedLen] - denomLogFact);
  // Overhead to choose which non-empty class counts sum to subLen: C(subLen - 1, K - 1)
  const kMinus1 = activeClasses - 1;
  const profileBits = clampedLen > kMinus1
    ? Math.max(0, LOG2_FACT[clampedLen - 1] - LOG2_FACT[kMinus1] - LOG2_FACT[clampedLen - 1 - kMinus1])
    : 0;

  // Monotonic class-subset overhead (strictly non-decreasing as activeClasses increases)
  const subsetBits = activeClasses * 1.5;
  return Math.min(uniformCap, charBits + multinomialBits + profileBits + subsetBits);
}

export function bruteforceLogGuesses(password: string | string[], start: number, end: number): number {
  const chars = Array.isArray(password) ? password : toGraphemes(password, 512);
  const maxIdx = Math.min(chars.length, end);
  const subLen = Math.max(0, maxIdx - start);
  if (subLen === 0) return 0;

  const counts = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = start; i < maxIdx; i++) {
    counts[charClassIndex(chars[i])]++;
  }
  return bruteforceFromClassCounts(counts, subLen);
}

export function uppercaseVariantsMultiplier(token: string): number {
  if (!token) return 1;
  const chars = toGraphemes(token, 128);
  const isUpper = (c: string) => c.length === 1 && /[A-ZА-ЯЁ]/.test(c);
  const isLower = (c: string) => c.length === 1 && /[a-zа-яё]/.test(c);
  const upperCount = chars.filter(isUpper).length;
  const lowerCount = chars.filter(isLower).length;
  if (upperCount === 0) return 1;
  if (
    lowerCount === 0 ||
    (upperCount === 1 && (isUpper(chars[0]) || isUpper(chars[chars.length - 1]))) ||
    (lowerCount === 1 && (isLower(chars[0]) || isLower(chars[chars.length - 1])))
  ) {
    return 2;
  }
  const alphaLen = upperCount + lowerCount;
  const k = Math.min(upperCount, lowerCount);
  let comb = 1;
  for (let i = 1; i <= k; i++) comb = (comb * (alphaLen - i + 1)) / i;
  return Math.max(2, Math.round(comb));
}

export function estimateMatchCost(m: RawMatch): number {
  let guesses: number;
  switch (m.pattern) {
    case 'context':
      guesses = m.logGuesses !== undefined ? Math.pow(2, m.logGuesses) : 2;
      break;
    case 'dictionary': {
      let factor = m.rank || 100;
      factor *= uppercaseVariantsMultiplier(m.token);
      if (m.l33t) factor *= Math.pow(2, m.l33tCount || 1);
      if (m.reversed) factor *= 2;
      guesses = Math.max(factor, 1);
      break;
    }
    case 'date': {
      const yearDist = Math.max(1, Math.abs(m.year - REFERENCE_YEAR));
      guesses = m.isYearOnly ? Math.max(10, yearDist) : 365 * yearDist;
      break;
    }
    case 'keyboard': {
      const subLen = m.j - m.i;
      guesses = 4 * ((m.turns ?? 0) + 1) * Math.max(1, subLen);
      break;
    }
    case 'repeat': {
      const base = m.base || '';
      const baseGraphemes = toGraphemes(base, 64);
      let baseLog = bruteforceLogGuesses(baseGraphemes, 0, baseGraphemes.length);
      // If the repeated base itself is a common/dictionary/sequence pattern, discount base cost realistically
      if (baseGraphemes.length >= 2) {
        const lowerBase = base.toLowerCase();
        if (commonPasswords.has(lowerBase)) {
          baseLog = Math.min(baseLog, Math.log2(80 * uppercaseVariantsMultiplier(base)));
        } else if (isDictWordAny(lowerBase)) {
          baseLog = Math.min(baseLog, Math.log2(850 * uppercaseVariantsMultiplier(base)));
        } else if (m.baseCostLog !== undefined) {
          baseLog = Math.min(baseLog, m.baseCostLog);
        }
      }
      guesses = Math.pow(2, baseLog) * Math.max(1, Math.pow(m.count || 1, 0.75));
      break;
    }
    case 'sequence': {
      const subLen = m.j - m.i;
      guesses = 4 * Math.max(1, subLen);
      break;
    }
    case 'markov': {
      guesses = Math.pow(2, m.markovLog ?? 0) * uppercaseVariantsMultiplier(m.token);
      break;
    }
    case 'bruteforce': {
      const tok = m.token || '';
      const tokGraphemes = toGraphemes(tok, 512);
      guesses = Math.pow(2, bruteforceLogGuesses(tokGraphemes, 0, tokGraphemes.length));
      break;
    }
    default:
      guesses = 100;
  }
  return Math.max(guesses, 1);
}

export function matchDictionaryFast(password: string | string[]): RawMatch[] {
  const chars = Array.isArray(password) ? password : toGraphemes(password, MAX_ANALYSIS_GRAPHEMES);
  const matches: RawMatch[] = [];
  const lowerChars = chars.map(c => c.toLowerCase());
  const trie = buildTrie();

  for (let i = 0; i < chars.length; i++) {
    let node: ReturnType<typeof buildTrie> | undefined = trie;
    const maxEnd = Math.min(chars.length, i + MAX_DICT_WORD_LEN);
    for (let j = i; j < maxEnd; j++) {
      node = node.children.get(lowerChars[j]);
      if (!node) break;
      if (node.word && (j + 1 - i) >= 2) {
        matches.push({
          pattern: 'dictionary',
          subPattern: node.isCommon ? 'common' : 'combined',
          i,
          j: j + 1,
          token: chars.slice(i, j + 1).join(''),
          rank: node.rank,
          reversed: false
        });
      }
    }

    const maxWin = Math.min(chars.length, i + 12);
    for (let j = i + 4; j <= maxWin; j++) {
      const sub = lowerChars.slice(i, j).join('');
      const rawToken = chars.slice(i, j).join('');

      if (/^[a-z\[\];',.]+$/.test(sub) && !getEnSet().has(sub)) {
        let ru = '';
        for (const ch of sub) ru += EN_TO_RU[ch] || ch;
        if (hasRuWordOrForm(ru)) {
          matches.push({ pattern: 'dictionary', subPattern: 'layout', i, j, token: rawToken, rank: 600, reversed: false, layoutShift: true });
        } else if (/^[a-z]+$/.test(sub)) {
          const cyr = translitToCyrillic(sub);
          if (TRANSLIT_WEAK.has(sub) || hasRuWordOrForm(cyr)) {
            matches.push({ pattern: 'dictionary', subPattern: 'translit', i, j, token: rawToken, rank: 650, reversed: false, translit: true });
          }
        }
      } else if (/^[а-яё]+$/.test(sub) && !getRuBaseSet().has(sub)) {
        let en = '';
        for (const ch of sub) en += RU_TO_EN[ch] || ch;
        if (hasEnWordOrForm(en) || commonPasswords.has(en)) {
          matches.push({ pattern: 'dictionary', subPattern: 'layout', i, j, token: rawToken, rank: 600, reversed: false, layoutShift: true });
        }
      }

      const rev = lowerChars.slice(i, j).reverse().join('');
      if (rev !== sub && (commonPasswords.has(rev) || getCombinedDict().has(rev))) {
        matches.push({
          pattern: 'dictionary',
          subPattern: commonPasswords.has(rev) ? 'common' : 'combined',
          i,
          j,
          token: rawToken,
          rank: commonPasswords.has(rev) ? 90 : 950,
          reversed: true
        });
      }
    }
  }
  return matches;
}

/**
 * Grapheme-indexed Markov (human-language-likeness) matches over MAXIMAL single-script letter runs only.
 */
export function matchMarkov(password: string | string[]): RawMatch[] {
  const chars = Array.isArray(password) ? password : toGraphemes(password, MAX_ANALYSIS_GRAPHEMES);
  const matches: RawMatch[] = [];
  const n = chars.length;

  const isLat = (c: string) => c.length === 1 && /[A-Za-z]/.test(c);
  const isCyr = (c: string) => c.length === 1 && /[А-Яа-яЁё]/.test(c);

  let i = 0;
  while (i < n) {
    const kind = isLat(chars[i]) ? 1 : isCyr(chars[i]) ? 2 : 0;
    if (kind === 0) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && (kind === 1 ? isLat(chars[j]) : isCyr(chars[j]))) j++;
    if (j - i >= 5) {
      const token = chars.slice(i, j).join('');
      const markovLog = markovLogGuesses(token);
      if (markovLog !== null) {
        matches.push({ pattern: 'markov', subPattern: 'markov', i, j, token, markovLog });
      }
    }
    i = j;
  }
  return matches;
}

/**
 * Grapheme-indexed multi-mapping l33t detector (supports 1->i/l, !->i/l, 2->z, 6->g/b, 9->g, (/<->c, RU l33t).
 */
export function matchL33t(password: string | string[]): RawMatch[] {
  const chars = Array.isArray(password) ? password : toGraphemes(password, MAX_ANALYSIS_GRAPHEMES);
  const matches: RawMatch[] = [];
  for (let i = 0; i < chars.length; i++) {
    const maxEnd = Math.min(chars.length, i + 12);
    for (let j = i + 3; j <= maxEnd; j++) {
      const sub = chars.slice(i, j).join('');
      if (!/[4@8$0357!|2+961(<]/.test(sub)) continue;
      if (!/[a-zA-Zа-яА-ЯёЁ]/.test(sub)) continue;
      const lowerSub = sub.toLowerCase();
      for (const candidate of getLeetCandidates(sub)) {
        let subCount = 0;
        const candChars = [...candidate];
        const lowChars = [...lowerSub];
        const lenMin = Math.min(candChars.length, lowChars.length);
        for (let k = 0; k < lenMin; k++) if (candChars[k] !== lowChars[k]) subCount++;
        if (subCount === 0) continue;

        if (commonPasswords.has(candidate)) {
          matches.push({ pattern: 'dictionary', subPattern: 'l33t', i, j, token: sub, rank: 80, reversed: false, l33t: true, l33tCount: Math.max(1, subCount) });
          break;
        } else if (isDictWordAny(candidate)) {
          matches.push({ pattern: 'dictionary', subPattern: 'l33t', i, j, token: sub, rank: 850, reversed: false, l33t: true, l33tCount: Math.max(1, subCount) });
          break;
        }
      }
    }
  }
  return matches;
}

/**
 * Grapheme-indexed personal context matcher inside zxcvbn-lite DP.
 */
export function matchContext(password: string | string[], context?: AnalysisOptions['context']): RawMatch[] {
  const items = resolveContextItems(context);
  const chars = Array.isArray(password) ? password : toGraphemes(password, MAX_ANALYSIS_GRAPHEMES);
  if (!chars.length || !items.length) return [];

  const matches: RawMatch[] = [];
  const gLower = chars.map(c => c.toLowerCase());
  const gNorm1 = chars.map(c => leetNormalize(c));
  const gNorm2 = chars.map(c => leetNormalizeAlt(c));
  const gNormRu = chars.map(c => leetNormalizeRu(c));

  const findAll = (haystack: string[], needle: string[]): number[] => {
    const indices: number[] = [];
    const nLen = needle.length;
    if (nLen < 2 || nLen > haystack.length) return indices;
    outer: for (let i = 0; i <= haystack.length - nLen; i++) {
      for (let k = 0; k < nLen; k++) {
        if (haystack[i + k] !== needle[k]) continue outer;
      }
      indices.push(i);
    }
    return indices;
  };

  for (const item of items) {
    const vGraphemes = toGraphemes(item.variant, 64).map(c => c.toLowerCase());
    if (vGraphemes.length < 2) continue;
    const vLen = vGraphemes.length;

    const exactPositions = new Set(findAll(gLower, vGraphemes));
    for (const startIdx of exactPositions) {
      matches.push({
        pattern: 'context',
        subPattern: item.kind === 'original' ? 'personal' : `personal_${item.kind}`,
        i: startIdx,
        j: startIdx + vLen,
        token: chars.slice(startIdx, startIdx + vLen).join(''),
        logGuesses: item.kind === 'original' ? 1 : 1.5
      });
    }

    const l33tSeen = new Set<number>(exactPositions);
    for (const normArr of [gNorm1, gNorm2, gNormRu]) {
      for (const idx of findAll(normArr, vGraphemes)) {
        if (l33tSeen.has(idx)) continue;
        l33tSeen.add(idx);
        matches.push({
          pattern: 'context',
          subPattern: 'personal_l33t',
          i: idx,
          j: idx + vLen,
          token: chars.slice(idx, idx + vLen).join(''),
          logGuesses: 2
        });
      }
    }
  }

  return matches;
}

/**
 * Two-state Contiguous-Span Dynamic Programming optimal match sequence finder:
 * - State 0 (`dpMatch[k]`): optimal cover of `chars[0..k]` ending with a non-bruteforce pattern match.
 * - State 1 (`dpAny[k]`): optimal cover of `chars[0..k]` ending with EITHER `dpMatch[k]` OR a single
 *   contiguous bruteforce span `[s..k]` immediately following `dpMatch[s - 1]` (or start of string).
 *
 * Because adjacent bruteforce tokens can NEVER be split arbitrarily, `logGuesses` is mathematically
 * consistent with `sum(breakdown[].logGuesses)` AND preserves full character-class combination entropy!
 */
export function mostGuessableMatchSequence(
  password: string | string[],
  matches: RawMatch[]
): { logGuesses: number; sequence: RawMatch[] } {
  const chars = Array.isArray(password) ? password : toGraphemes(password, MAX_ANALYSIS_GRAPHEMES);
  const n = chars.length;
  if (n === 0) return { logGuesses: 0, sequence: [] };

  // Precompute prefix sums of character class counts for O(1) range bruteforce entropy queries
  const prefixCounts = new Int16Array((n + 1) * 8);
  for (let i = 0; i < n; i++) {
    const base = i * 8;
    const next = (i + 1) * 8;
    for (let t = 0; t < 8; t++) prefixCounts[next + t] = prefixCounts[base + t];
    prefixCounts[next + charClassIndex(chars[i])]++;
  }

  const spanCounts = [0, 0, 0, 0, 0, 0, 0, 0];
  const rangeBruteforceBits = (start: number, endExcl: number): number => {
    const subLen = endExcl - start;
    if (subLen <= 0) return 0;
    const bStart = start * 8;
    const bEnd = endExcl * 8;
    for (let t = 0; t < 8; t++) {
      spanCounts[t] = prefixCounts[bEnd + t] - prefixCounts[bStart + t];
    }
    return bruteforceFromClassCounts(spanCounts, subLen);
  };

  const matchesEndingAt: RawMatch[][] = Array.from({ length: n }, () => []);
  for (const m of matches) {
    if (m.pattern === 'bruteforce') continue;
    if (m.i >= 0 && m.j > m.i && m.j <= n) {
      matchesEndingAt[m.j - 1].push(m);
    }
  }

  interface DpNode {
    logGuesses: number;
    match: RawMatch | null;
    prev: number;
    prevIsMatchOnly: boolean;
  }

  const dpMatch: DpNode[] = Array.from({ length: n }, () => ({
    logGuesses: Infinity,
    match: null,
    prev: -1,
    prevIsMatchOnly: false
  }));

  const dpAny: DpNode[] = Array.from({ length: n }, () => ({
    logGuesses: Infinity,
    match: null,
    prev: -1,
    prevIsMatchOnly: false
  }));

  for (let k = 0; k < n; k++) {
    // 1. Evaluate all non-bruteforce pattern matches ending at k (can follow ANY optimal prefix dpAny[start-1])
    for (const m of matchesEndingAt[k]) {
      const start = m.i;
      const prevLog = start === 0 ? 0 : dpAny[start - 1].logGuesses;
      if (prevLog === Infinity) continue;
      const costLog = Math.log2(estimateMatchCost(m));
      const candLog = prevLog + costLog;
      if (candLog < dpMatch[k].logGuesses) {
        dpMatch[k] = {
          logGuesses: candLog,
          match: { ...m, logGuesses: costLog },
          prev: start - 1,
          prevIsMatchOnly: false
        };
      }
    }

    // Start dpAny[k] from dpMatch[k]
    if (dpMatch[k].logGuesses < dpAny[k].logGuesses) {
      dpAny[k] = { ...dpMatch[k] };
    }

    // 2. Evaluate contiguous bruteforce spans [s..k] starting at 0 or immediately after dpMatch[s - 1]
    // Whole-prefix pure bruteforce [0..k]
    const fullBruteLog = rangeBruteforceBits(0, k + 1);
    if (fullBruteLog < dpAny[k].logGuesses) {
      dpAny[k] = {
        logGuesses: fullBruteLog,
        match: {
          pattern: 'bruteforce',
          subPattern: 'bruteforce',
          i: 0,
          j: k + 1,
          token: chars.slice(0, k + 1).join(''),
          logGuesses: fullBruteLog
        },
        prev: -1,
        prevIsMatchOnly: true
      };
    }

    for (let s = 1; s <= k; s++) {
      const prevMatchLog = dpMatch[s - 1].logGuesses;
      if (prevMatchLog === Infinity) continue;
      const bruteLog = rangeBruteforceBits(s, k + 1);
      const candLog = prevMatchLog + bruteLog;
      if (candLog < dpAny[k].logGuesses) {
        dpAny[k] = {
          logGuesses: candLog,
          match: {
            pattern: 'bruteforce',
            subPattern: 'bruteforce',
            i: s,
            j: k + 1,
            token: chars.slice(s, k + 1).join(''),
            logGuesses: bruteLog
          },
          prev: s - 1,
          prevIsMatchOnly: true
        };
      }
    }
  }

  // Reconstruct optimal path
  const sequence: RawMatch[] = [];
  let pos = n - 1;
  let useMatchOnly: boolean = false;
  while (pos >= 0) {
    const node: DpNode = useMatchOnly ? dpMatch[pos] : dpAny[pos];
    if (!node.match) break;
    sequence.unshift(node.match);
    useMatchOnly = node.prevIsMatchOnly;
    pos = node.prev;
  }

  return { logGuesses: dpAny[n - 1].logGuesses, sequence };
}

export interface EstimateResult {
  entropy: number;
  logGuesses: number;
  sequence: RawMatch[];
  breakdown: TokenBreakdown[];
  isPreview?: boolean;
}

const ZX_CACHE_LIMIT = 64;
const _zxCache = new Map<string, EstimateResult>();

export function estimate(originalPassword: string, opts?: AnalysisOptions): EstimateResult {
  if (!originalPassword) return { entropy: 0, logGuesses: 0, sequence: [], breakdown: [] };

  const ctxSig = getContextCacheSignature(opts?.context);
  const cacheKey = `${originalPassword}\u0000${ctxSig}`;
  const cached = _zxCache.get(cacheKey);
  if (cached) {
    _zxCache.delete(cacheKey);
    _zxCache.set(cacheKey, cached);
    return cached;
  }

  const cps = toGraphemes(originalPassword, MAX_ANALYSIS_GRAPHEMES);

  const allMatches: RawMatch[] = [];
  allMatches.push(...matchContext(cps, opts?.context));
  allMatches.push(...matchDictionaryFast(cps));
  allMatches.push(...matchL33t(cps));
  allMatches.push(...matchDate(cps));
  allMatches.push(...matchKeyboard(cps));
  allMatches.push(...matchRepeat(cps));
  allMatches.push(...matchSequence(cps));
  allMatches.push(...matchMarkov(cps));

  const result = mostGuessableMatchSequence(cps, allMatches);

  const breakdown: TokenBreakdown[] = result.sequence.map(m => {
    const logG = m.logGuesses !== undefined ? m.logGuesses : Math.log2(estimateMatchCost(m));
    let cls = 'bruteforce';
    if (m.pattern === 'context') cls = 'context';
    else if (m.pattern === 'dictionary') {
      if (m.l33t) cls = 'l33t';
      else if (m.layoutShift) cls = 'layout';
      else if (m.translit) cls = 'translit';
      else cls = 'dictionary';
    }
    else if (m.pattern === 'date') cls = 'date';
    else if (m.pattern === 'keyboard') cls = 'keyboard';
    else if (m.pattern === 'repeat') cls = 'repeat';
    else if (m.pattern === 'sequence') cls = 'sequence';
    else if (m.pattern === 'markov') cls = 'markov';
    return {
      pattern: m.pattern,
      subPattern: m.subPattern || m.pattern,
      token: m.token,
      logGuesses: Number(logG.toFixed(1)),
      cls
    };
  });

  const estResult: EstimateResult = {
    entropy: Number(result.logGuesses.toFixed(1)),
    logGuesses: result.logGuesses,
    sequence: result.sequence,
    breakdown
  };

  if (_zxCache.size >= ZX_CACHE_LIMIT) {
    const oldest = _zxCache.keys().next().value;
    if (oldest !== undefined) _zxCache.delete(oldest);
  }
  _zxCache.set(cacheKey, estResult);
  return estResult;
}

export function fastPreviewEstimate(pwd: string): EstimateResult {
  if (!pwd) return { entropy: 0, logGuesses: 0, sequence: [], breakdown: [] };
  const cps = toGraphemes(pwd, MAX_ANALYSIS_GRAPHEMES);
  const logG = Number(bruteforceLogGuesses(cps, 0, cps.length).toFixed(1));
  return {
    entropy: logG,
    logGuesses: logG,
    sequence: [{ pattern: 'bruteforce', subPattern: 'bruteforce', i: 0, j: cps.length, token: cps.join(''), logGuesses: logG }],
    breakdown: [{ pattern: 'bruteforce', subPattern: 'bruteforce', token: cps.join(''), logGuesses: logG, cls: 'bruteforce' }],
    isPreview: true
  };
}
