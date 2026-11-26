export type Lang = 'ru' | 'en';

export interface TokenBreakdown {
  pattern: string;
  subPattern: string;
  token: string;
  logGuesses: number;
  cls: string;
}

export interface MetricsResult {
  length: number;
  charset: number;
  entropy: number;
  /** Raw Shannon entropy H1 in bits (length * H1_per_char) for diagnostic comparison. */
  shannonEntropy: number;
  /** Raw theoretical pool entropy (length * log2(charset)) before pattern discounts. */
  poolEntropy: number;
  /** Byte length in UTF-8 (critical for bcrypt's 72-byte truncation limit). */
  byteLength: number;
  uniqueness: number;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  hasSpace: boolean;
  zxBreakdown: TokenBreakdown[];
}

export interface ContextItem {
  variant: string;
  original: string;
  kind: 'original' | 'translit' | 'layout';
}

export interface ContextMatch {
  token: string;
  original: string;
  kind: 'original' | 'translit' | 'layout';
  matchType: 'exact' | 'l33t';
  label: string;
}

export interface PassphraseInfo {
  isPass: boolean;
  wordCount?: number;
  lang?: 'ru' | 'en' | 'both';
  capitalizedCount?: number;
  hasTrailingDigitSym?: boolean;
  modifierDigitCount?: number;
  modifierSymCount?: number;
  /** Count of words that belong to top common leaked passwords (e.g. password-admin-qwerty). */
  commonWordCount?: number;
}

export interface HomoglyphInfo {
  /** Contains invisible zero-width or bidirectional control characters (e.g. U+200B, U+FEFF). */
  hasInvisibleChars: boolean;
  /** Mixes Cyrillic and Latin homoglyphs inside a single contiguous word token (e.g. pаssword). */
  hasMixedScriptConfusables: boolean;
  /** Human-readable count of invisible / control characters found. */
  invisibleCount: number;
  /** Examples of suspicious mixed-script tokens (masked-safe summary). */
  suspiciousScripts: string[];
}

export interface PasswordFacts {
  password: string;
  len: number;
  isVeryCommon: boolean;
  isCommon: boolean;
  allSameChar: boolean;
  repeatedBlock: boolean;
  repeatedRatio: number;
  core: string;
  dominantKeyboard: boolean;
  dominantSequential: boolean;
  hasKeyboard: boolean;
  hasSequential: boolean;
  hasRepeats: boolean;
  hasDate: boolean;
  hasYear: boolean;
  isLeet: boolean;
  isMostlyDict: boolean;
  phraseInfo: PassphraseInfo;
  ctxMatches: readonly ContextMatch[];
  wrongLayout: { text: string; direction: string } | null;
  isTranslit: boolean;
  dictSplit: string[] | null;
  /** Letters core is human-language-like by Markov surprisal (name, nickname, word, translit). */
  isNaturalLang: boolean;
  /** Whole password is exactly that natural-language core, single case, no mangling. */
  isPureNaturalLang: boolean;
  /** Markov bits per character of the letters core (null if not applicable). */
  naturalBpc: number | null;
  /** Unicode confusables, mixed-script homoglyphs, and invisible zero-width character analysis. */
  homoglyphs: HomoglyphInfo;
  /** Exceeds bcrypt's 72-byte UTF-8 truncation limit. */
  exceedsBcrypt72Bytes: boolean;
}

export interface StrengthLevelMeta {
  level: number;
  name: string;
  rank: string;
  title: string;
  emoji: string;
  color: string;
  c1: string;
  c2: string;
  percent: number;
  threshold: number;
  reasons: string[];
}

export type BreachStatus = 'unchecked' | 'checking' | 'stale' | 'clean' | 'found' | 'short' | 'error';

export type BreachSource = 'hibp' | 'local_curated' | 'local_bloom' | 'none';

export interface HistoryItem {
  id: string;
  /** Ephemeral session-salted fingerprint for exact deduplication without storing plaintext. */
  fingerprint: string;
  mask: string;
  length: number;
  level: number;
  levelName: string;
  emoji: string;
  rank: string;
  color: string;
  entropy: number;
  comment: string;
  commentRu: string;
  commentEn: string;
  breachStatus: BreachStatus;
  breachCount?: number;
  timestamp: number;
}

export interface KdfProfile {
  speed: number;
  label: string;
  labelRu: string;
  labelEn: string;
  noteRu: string;
  noteEn: string;
}

export interface Achievement {
  id: string;
  emoji: string;
  title: string;
  titleEn: string;
  desc: string;
  descEn: string;
  manual?: boolean;
  check?: (pwd: string, s: StrengthLevelMeta, bs: BreachStatus, netOn: boolean, f: PasswordFacts | null) => boolean;
}

export interface CompareItem {
  id: string;
  password: string;
  m: MetricsResult | null;
  strength: StrengthLevelMeta | null;
  breachStatus: BreachStatus;
  breachCount: number;
  localLeak: boolean;
}

export interface AnalysisOptions {
  /**
   * Optional explicit personal context tokens (raw string, token array, or pre-parsed ContextItem[]).
   * When omitted (`undefined`), falls back to module-level context set via `setContextTokens()`.
   * Pass `''` or `[]` to explicitly isolate analysis from any global context.
   */
  context?: string | string[] | readonly ContextItem[];
}

export interface WorkerRuntimeStats {
  mode: 'worker' | 'main-thread-fallback';
  pending: number;
  completed: number;
  dropped: number;
  crashed: boolean;
  lastDurationMs: number;
}
