import { DICT_COUNTS } from '../bloom/bloom.ts';
import { strLen, toGraphemes, utf8ByteLength } from '../crypto/crypto.ts';
import type {
  AnalysisOptions,
  BreachStatus,
  KdfProfile,
  MetricsResult,
  PasswordFacts,
  StrengthLevelMeta
} from '../models/types.ts';
import { analyzeNaturalLanguage } from './markov.ts';
import {
  commonPasswords,
  datePattern,
  detectHomoglyphs,
  detectPassphrase,
  detectWrongLayout,
  extractCore,
  findContextMatches,
  isLeetOfCommon,
  isMostlyDictionary,
  isTransliteratedRu,
  keyboardPatterns,
  matchKeyboard,
  matchSequence,
  repeatedBlock,
  repeatedCharsRatio,
  repeatsPattern,
  sequentialPatterns,
  splitByDict,
  yearPattern
} from './patterns.ts';
import { estimate } from './zxcvbnLite.ts';

const SPECIAL_RE = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\«»—–§±°•·…©®™€$£¥₽₹₿]/;
const UNICODE_SYMBOL_RE = /[^\p{L}\p{N}\s]/u;
export const YEAR = 31557600;

export const KDF_PROFILES: Record<string, KdfProfile> = {
  'online-100': {
    speed: 100,
    label: 'Rate-limited API (100 req/s)',
    labelRu: 'Онлайн API с лимитом (100 req/s)',
    labelEn: 'Rate-limited API (100 req/s)',
    noteRu: '🛡️ лимит 100 попыток/с (сетевой rate-limit)',
    noteEn: '🛡️ 100 req/s rate-limiting'
  },
  'argon2id': {
    speed: 450,
    label: 'Argon2id (m=64MB, t=3, p=4 · ~450 H/s on RTX 4090)',
    labelRu: 'Argon2id (64 МБ, t=3 · ~450 H/s на RTX 4090)',
    labelEn: 'Argon2id (m=64MB, t=3, p=4 · ~450 H/s on RTX 4090)',
    noteRu: '🧠 memory-hard (64 МБ RAM · ~450 H/s на RTX 4090)',
    noteEn: '🧠 memory-hard (64 MB RAM · ~450 H/s on RTX 4090)'
  },
  'scrypt': {
    speed: 18000,
    label: 'scrypt (N=2¹⁷, r=8, p=1 · ~18k H/s on RTX 4090)',
    labelRu: 'scrypt (N=2¹⁷, r=8 · ~18 тыс. H/s на RTX 4090)',
    labelEn: 'scrypt (N=2¹⁷, r=8, p=1 · ~18k H/s on RTX 4090)',
    noteRu: '🧩 memory-hard KDF (128 МБ буфер · 18 тыс. H/s)',
    noteEn: '🧩 memory-hard KDF (128 MB buffer · 18k H/s)'
  },
  '10000': {
    speed: 45000,
    label: 'bcrypt (cost=12, 4KB · ~45k H/s on RTX 4090)',
    labelRu: 'bcrypt (cost=12, 4 КБ · ~45 тыс. H/s на RTX 4090)',
    labelEn: 'bcrypt (cost=12, 4KB · ~45k H/s on RTX 4090)',
    noteRu: '🔒 cache-hard KDF (cost=12 · 45 тыс. H/s на RTX 4090)',
    noteEn: '🔒 cache-hard KDF (cost=12 · 45k H/s on RTX 4090)'
  },
  'pbkdf2': {
    speed: 2800000,
    label: 'PBKDF2-SHA256 (600k iter · ~2.8M H/s on RTX 4090)',
    labelRu: 'PBKDF2-SHA256 (600k итер. · ~2.8M H/s на RTX 4090)',
    labelEn: 'PBKDF2-SHA256 (600k iter · ~2.8M H/s on RTX 4090)',
    noteRu: '⚙️ 600k итераций (2.8 млн H/s на RTX 4090)',
    noteEn: '⚙️ 600k iterations (2.8M H/s on RTX 4090)'
  },
  '1e10': {
    speed: 1.8e11,
    label: 'GPU MD5/NTLM (raw hash · 180 GH/s on RTX 4090)',
    labelRu: 'GPU MD5/NTLM (сырой хеш · 180 GH/s на RTX 4090)',
    labelEn: 'GPU MD5/NTLM (raw hash · 180 GH/s on RTX 4090)',
    noteRu: '⚡ сырой хеш без соли/KDF (180 млрд H/s на RTX 4090)',
    noteEn: '⚡ unsalted raw hash (180 GH/s on RTX 4090)'
  },
  '1e12': {
    speed: 1e13,
    label: 'ASIC Cluster SHA-256 (~10 TH/s)',
    labelRu: 'ASIC-кластер SHA-256 (~10 TH/s)',
    labelEn: 'ASIC Cluster SHA-256 (~10 TH/s)',
    noteRu: '🏭 промышленный ASIC-пул (10 трлн H/s)',
    noteEn: '🏭 industrial ASIC cluster (10 TH/s)'
  },
  'grover-1e10': {
    speed: 1e9,
    label: 'Grover Quantum (π/4·√N · 1 GHz logical oracle)',
    labelRu: 'Квантовый Гровер (π/4·√N · оракул 1 ГГц)',
    labelEn: 'Grover Quantum (π/4·√N · 1 GHz logical oracle)',
    noteRu: '⚛️ квантовый алгоритм Гровера (π/4·√N при 10⁹ гейт/с ⓘ)',
    noteEn: '⚛️ quantum Grover search (π/4·√N at 10⁹ gates/s ⓘ)'
  }
};

export const KDF_DISPLAY_ORDER = [
  'online-100',
  'argon2id',
  'scrypt',
  '10000',
  'pbkdf2',
  '1e10',
  '1e12',
  'grover-1e10'
];

export function computeCrackTime(entropy: number, kdfKey = '1e10'): number {
  const prof = KDF_PROFILES[kdfKey] || KDF_PROFILES['1e10'];
  const speed = prof.speed;
  if (kdfKey === 'grover-1e10') {
    return ((Math.PI / 4) * Math.pow(2, entropy / 2)) / speed;
  }
  return Math.pow(2, Math.max(0, entropy - 1)) / speed;
}

export function formatBits(bits: number): string {
  const num = Number(bits) || 0;
  if (num === 0) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
}

export function formatTime(seconds: number, lang: 'ru' | 'en' = 'ru'): string {
  if (!isFinite(seconds) || seconds === Infinity) return '∞';
  const isEn = lang === 'en';
  if (seconds <= 0 || seconds < 1e-6) return isEn ? '< 1 µs (instantly)' : '< 1 мкс (мгновенно)';
  if (seconds < 1e-3) return `${Math.max(1, Math.round(seconds * 1e6))} ${isEn ? 'µs' : 'мкс'}`;
  if (seconds < 1) return `${Math.max(1, Math.round(seconds * 1e3))} ${isEn ? 'ms' : 'мс'}`;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} ${isEn ? 'sec' : 'сек'}`;
  if (seconds < 3600) return `${(seconds / 60) < 10 ? (seconds / 60).toFixed(1) : Math.round(seconds / 60)} ${isEn ? 'min' : 'мин'}`;
  if (seconds < 86400) return `${(seconds / 3600) < 10 ? (seconds / 3600).toFixed(1) : Math.round(seconds / 3600)} ${isEn ? 'hr' : 'ч'}`;
  if (seconds < 2629800) return `${Math.round(seconds / 86400)} ${isEn ? 'days' : 'дн'}`;
  if (seconds < YEAR) return `${(seconds / 2629800).toFixed(1).replace(/\.0$/, '')} ${isEn ? 'mo' : 'мес'}`;
  if (seconds < 1000 * YEAR) return `${(seconds / YEAR) < 10 ? (seconds / YEAR).toFixed(1) : Math.round(seconds / YEAR)} ${isEn ? 'yr' : 'лет'}`;
  if (seconds < 1e6 * YEAR) return `${(seconds / (1000 * YEAR)).toFixed(1).replace(/\.0$/, '')} ${isEn ? 'kyr' : 'тыс. лет'}`;
  if (seconds < 1e9 * YEAR) return `${(seconds / (1e6 * YEAR)).toFixed(1).replace(/\.0$/, '')} ${isEn ? 'M yr' : 'млн лет'}`;
  if (seconds < 1e12 * YEAR) return `${(seconds / (1e9 * YEAR)).toFixed(1).replace(/\.0$/, '')} ${isEn ? 'B yr' : 'млрд лет'}`;
  return isEn ? 'Trillions of years' : 'Триллионы лет';
}

export function referencePoint(seconds: number, lang: 'ru' | 'en' = 'ru'): string {
  if (!isFinite(seconds) || seconds === Infinity) return '';
  const EARTH_AGE = 4.54e9 * YEAR;
  const UNIVERSE_AGE = 1.38e10 * YEAR;
  const isEn = lang === 'en';
  if (seconds >= UNIVERSE_AGE) return isEn ? 'longer than the age of the Universe (13.8B yr)' : 'дольше возраста Вселенной (13.8 млрд лет)';
  if (seconds >= EARTH_AGE) return isEn ? 'longer than the age of the Earth (4.54B yr)' : 'дольше возраста Земли (4.54 млрд лет)';
  if (seconds >= 1e9 * YEAR) return `≈ ${(seconds / (1e9 * YEAR)).toFixed(1)} ${isEn ? 'B years' : 'млрд лет'}`;
  if (seconds >= 1e6 * YEAR) return `≈ ${(seconds / (1e6 * YEAR)).toFixed(1)} ${isEn ? 'M years' : 'млн лет'}`;
  return '';
}

export const LEVELS_DATA: Record<number, {
  nameRu: string;
  nameEn: string;
  emoji: string;
  rankRu: string;
  rankEn: string;
  color: string;
  c1: string;
  c2: string;
  titleRu: string;
  titleEn: string;
  percent: number;
  threshold: number;
}> = {
  1: {
    nameRu: 'Мусор',
    nameEn: 'Trash',
    emoji: '💀',
    rankRu: 'МУСОР',
    rankEn: 'TRASH',
    color: '#dc2626',
    c1: '#dc2626',
    c2: '#7f1d1d',
    titleRu: 'Это даже не пароль. Это приглашение',
    titleEn: 'This isn’t a password. It’s an open invitation',
    percent: 5,
    threshold: 0
  },
  2: {
    nameRu: 'Новичок',
    nameEn: 'Rookie',
    emoji: '😬',
    rankRu: 'НОВИЧОК',
    rankEn: 'ROOKIE',
    color: '#ef4444',
    c1: '#ef4444',
    c2: '#b91c1c',
    titleRu: 'Пароль пора срочно менять!',
    titleEn: 'Change this password immediately!',
    percent: 15,
    threshold: 15
  },
  3: {
    nameRu: 'Стажёр',
    nameEn: 'Trainee',
    emoji: '😰',
    rankRu: 'СТАЖЁР',
    rankEn: 'TRAINEE',
    color: '#f97316',
    c1: '#f97316',
    c2: '#c2410c',
    titleRu: 'Слабо. Очень слабо',
    titleEn: 'Weak. Very weak',
    percent: 30,
    threshold: 25
  },
  4: {
    nameRu: 'Бронза',
    nameEn: 'Bronze',
    emoji: '🥉',
    rankRu: 'БРОНЗА',
    rankEn: 'BRONZE',
    color: '#eab308',
    c1: '#eab308',
    c2: '#a16207',
    titleRu: 'Бронзовый уровень. Уже не мусор',
    titleEn: 'Bronze tier. Not trash anymore',
    percent: 45,
    threshold: 36
  },
  5: {
    nameRu: 'Серебро',
    nameEn: 'Silver',
    emoji: '🥈',
    rankRu: 'СЕРЕБРО',
    rankEn: 'SILVER',
    color: '#84cc16',
    c1: '#84cc16',
    c2: '#4d7c0f',
    titleRu: 'Серебро! Неплохо, но не золото',
    titleEn: 'Silver! Not bad, but not gold yet',
    percent: 60,
    threshold: 48
  },
  6: {
    nameRu: 'Золото',
    nameEn: 'Gold',
    emoji: '🥇',
    rankRu: 'ЗОЛОТО',
    rankEn: 'GOLD',
    color: '#22c55e',
    c1: '#22c55e',
    c2: '#15803d',
    titleRu: 'Золото! Стойкий ко взлому пароль',
    titleEn: 'Gold! Solid, crack-resistant password',
    percent: 82,
    threshold: 60
  },
  7: {
    nameRu: 'Легенда',
    nameEn: 'Legend',
    emoji: '🏆',
    rankRu: 'ЛЕГЕНДА',
    rankEn: 'LEGEND',
    color: '#a855f7',
    c1: '#a855f7',
    c2: '#7e22ce',
    titleRu: '🏆 ЛЕГЕНДА! Взломщики плачут',
    titleEn: '🏆 LEGEND! Hackers are crying',
    percent: 99,
    threshold: 72
  }
};

export function getLevelMeta(lvl: number, lang: 'ru' | 'en' = 'ru'): StrengthLevelMeta {
  const raw = LEVELS_DATA[lvl] || LEVELS_DATA[1];
  const isEn = lang === 'en';
  return {
    level: lvl,
    name: isEn ? raw.nameEn : raw.nameRu,
    rank: isEn ? raw.rankEn : raw.rankRu,
    title: isEn ? raw.titleEn : raw.titleRu,
    emoji: raw.emoji,
    color: raw.color,
    c1: raw.c1,
    c2: raw.c2,
    percent: raw.percent,
    threshold: raw.threshold,
    reasons: []
  };
}

export function isAllSameChar(p: string): boolean {
  const g = toGraphemes(p, 256);
  return g.length >= 2 && g.every(ch => ch === g[0]);
}

export function dominantKeyboard(p: string): boolean {
  if (!p) return false;
  const chars = toGraphemes(p, 256);
  const len = chars.length;
  if (len < 4) return false;
  const lower = p.toLowerCase();
  if (keyboardPatterns.some(k => k.length >= 6 && lower.includes(k) && k.length / len >= 0.45)) return true;
  const matches = matchKeyboard(chars);
  if (!matches.length) return false;
  let maxLen = 0;
  const covered = new Uint8Array(len);
  for (const m of matches) {
    const mlen = m.j - m.i;
    if (mlen > maxLen) maxLen = mlen;
    for (let k = m.i; k < m.j && k < len; k++) covered[k] = 1;
  }
  let totalLen = 0;
  for (let k = 0; k < len; k++) totalLen += covered[k];
  if (totalLen / len >= 0.5) return true;
  if (maxLen >= 6 && maxLen / len >= 0.4) return true;
  if (len < 10 && maxLen >= 4) return true;
  return false;
}

export function dominantSequential(p: string): boolean {
  if (!p) return false;
  const chars = toGraphemes(p, 256);
  const len = chars.length;
  if (len < 3) return false;
  const lower = p.toLowerCase();
  if (sequentialPatterns.some(s => s.length >= 5 && lower.includes(s) && s.length / len >= 0.45)) return true;
  const matches = matchSequence(chars);
  if (!matches.length) return false;
  let maxLen = 0;
  const covered = new Uint8Array(len);
  for (const m of matches) {
    const mlen = m.j - m.i;
    if (mlen > maxLen) maxLen = mlen;
    for (let k = m.i; k < m.j && k < len; k++) covered[k] = 1;
  }
  let totalLen = 0;
  for (let k = 0; k < len; k++) totalLen += covered[k];
  if (totalLen / len >= 0.5) return true;
  if (maxLen >= 6 && maxLen / len >= 0.4) return true;
  if (len < 10 && maxLen >= 4) return true;
  return false;
}

export function isVeryCommonPassword(p: string): boolean {
  const VERY_COMMON = [
    '123456','password','12345678','qwerty','abc123','111111','1234567','letmein',
    'iloveyou','admin','welcome','hello','123123','654321','000000','superman','qwerty123','1q2w3e4r'
  ];
  return VERY_COMMON.includes(p.toLowerCase());
}

export function computeShannonEntropy(chars: string[]): number {
  const n = chars.length;
  if (n === 0) return 0;
  const freq = new Map<string, number>();
  for (const ch of chars) {
    freq.set(ch, (freq.get(ch) || 0) + 1);
  }
  let hPerChar = 0;
  for (const count of freq.values()) {
    const p = count / n;
    hPerChar -= p * Math.log2(p);
  }
  return Number((hPerChar * n).toFixed(1));
}

export function buildFacts(password: string, opts?: AnalysisOptions): PasswordFacts {
  if (!password) {
    return {
      password: '',
      len: 0,
      isVeryCommon: false,
      isCommon: false,
      allSameChar: false,
      repeatedBlock: false,
      repeatedRatio: 0,
      core: '',
      dominantKeyboard: false,
      dominantSequential: false,
      hasKeyboard: false,
      hasSequential: false,
      hasRepeats: false,
      hasDate: false,
      hasYear: false,
      isLeet: false,
      isMostlyDict: false,
      phraseInfo: { isPass: false },
      ctxMatches: [],
      wrongLayout: null,
      isTranslit: false,
      dictSplit: null,
      isNaturalLang: false,
      isPureNaturalLang: false,
      naturalBpc: null,
      homoglyphs: { hasInvisibleChars: false, hasMixedScriptConfusables: false, invisibleCount: 0, suspiciousScripts: [] },
      exceedsBcrypt72Bytes: false
    };
  }

  const chars = toGraphemes(password, 256);
  const phraseInfo = detectPassphrase(password);
  const ctxMatches = findContextMatches(password, opts?.context);
  const wrongLayout = detectWrongLayout(password);
  const isTranslit = isTransliteratedRu(password);
  const isVeryCommon = isVeryCommonPassword(password);
  const isCommon = commonPasswords.has(password.toLowerCase());
  const allSameChar = isAllSameChar(password);
  const repeatedBlk = repeatedBlock(password);
  const repeatedRatio = repeatedCharsRatio(password);
  const core = extractCore(password);
  const domKb = dominantKeyboard(password);
  const domSeq = dominantSequential(password);
  const hasKb = keyboardPatterns.some(k => password.toLowerCase().includes(k)) || matchKeyboard(chars).length > 0;
  const hasSeq = sequentialPatterns.some(s => password.toLowerCase().includes(s)) || matchSequence(chars).length > 0;
  const hasReps = repeatsPattern.test(password);
  const hasDt = datePattern.test(password);
  const hasYr = yearPattern.test(password);
  const isLeet = isLeetOfCommon(password);
  const isMostlyDict = !phraseInfo.isPass && isMostlyDictionary(password);
  const dictSplit = splitByDict(password);
  const natural = analyzeNaturalLanguage(password);
  const homoglyphs = detectHomoglyphs(password);
  const exceedsBcrypt72Bytes = utf8ByteLength(password) > 72;

  return {
    password,
    len: chars.length,
    isVeryCommon,
    isCommon,
    allSameChar,
    repeatedBlock: repeatedBlk,
    repeatedRatio,
    core,
    dominantKeyboard: domKb,
    dominantSequential: domSeq,
    hasKeyboard: hasKb,
    hasSequential: hasSeq,
    hasRepeats: hasReps,
    hasDate: hasDt,
    hasYear: hasYr,
    isLeet,
    isMostlyDict,
    phraseInfo,
    ctxMatches,
    wrongLayout,
    isTranslit,
    dictSplit,
    isNaturalLang: natural.isNatural,
    isPureNaturalLang: natural.isPure,
    naturalBpc: natural.bitsPerChar,
    homoglyphs,
    exceedsBcrypt72Bytes
  };
}

export function computeMetrics(pwd: string, precomputedZx: any = null, opts?: AnalysisOptions): MetricsResult {
  if (!pwd) {
    return {
      length: 0,
      charset: 0,
      entropy: 0,
      shannonEntropy: 0,
      poolEntropy: 0,
      byteLength: 0,
      uniqueness: 0,
      hasLower: false,
      hasUpper: false,
      hasDigit: false,
      hasSymbol: false,
      hasSpace: false,
      zxBreakdown: []
    };
  }

  const chars = toGraphemes(pwd, 256);
  const length = chars.length;
  const byteLength = utf8ByteLength(pwd);

  let latinLower = false, latinUpper = false, cyrLower = false, cyrUpper = false;
  let hasDigit = false, hasSymbol = false, hasSpace = false, hasOther = false;

  for (const ch of chars) {
    if (ch.length === 1 && /[a-z]/.test(ch)) latinLower = true;
    else if (ch.length === 1 && /[A-Z]/.test(ch)) latinUpper = true;
    else if (ch.length === 1 && /[а-яё]/.test(ch)) cyrLower = true;
    else if (ch.length === 1 && /[А-ЯЁ]/.test(ch)) cyrUpper = true;
    else if (ch.length === 1 && /\d/.test(ch)) hasDigit = true;
    else if (SPECIAL_RE.test(ch) || (ch.length === 1 && UNICODE_SYMBOL_RE.test(ch))) hasSymbol = true;
    else if (ch.length === 1 && /\s/.test(ch)) hasSpace = true;
    else hasOther = true;
  }

  let charset = 0;
  if (latinLower) charset += 26;
  if (latinUpper) charset += 26;
  if (cyrLower) charset += 33;
  if (cyrUpper) charset += 33;
  if (hasDigit) charset += 10;
  if (hasSymbol) charset += 32;
  if (hasSpace) charset += 1;
  if (hasOther) charset += 200;
  if (charset === 0) charset = 26;

  // Always run full DP estimator up to 256 graphemes (fast < 3ms!) so long repeating strings
  // like 'aB3$'.repeat(40) are accurately decomposed instead of inflated to 1000+ bits.
  const zx = precomputedZx || estimate(pwd, opts);

  let entropy = zx.entropy;
  const phraseInfo = detectPassphrase(pwd);
  if (phraseInfo.isPass && phraseInfo.wordCount) {
    const dictSize = phraseInfo.lang === 'ru' ? DICT_COUNTS.ru
      : phraseInfo.lang === 'en' ? DICT_COUNTS.en
      : DICT_COUNTS.both;
    let baseBits = 0;
    for (let i = 0; i < phraseInfo.wordCount; i++) {
      baseBits += Math.log2(Math.max(1, dictSize - i));
    }
    const extraBits = ((phraseInfo.modifierDigitCount ?? 0) > 0 && (phraseInfo.modifierSymCount ?? 0) > 0)
      ? Math.log2(80)
      : 0;
    entropy = Math.max(entropy, Number((baseBits + extraBits).toFixed(1)));
  }

  if (isVeryCommonPassword(pwd)) entropy = Math.min(entropy, 3.3);
  entropy = Math.max(0, Number(entropy.toFixed(1)));

  const shannonEntropy = computeShannonEntropy(chars);
  const poolEntropy = Number((length * Math.log2(Math.max(2, charset))).toFixed(1));
  const uniqueChars = new Set(chars).size;
  const uniqueness = length ? uniqueChars / length : 0;

  return {
    length,
    charset,
    entropy,
    shannonEntropy,
    poolEntropy,
    byteLength,
    uniqueness,
    hasLower: latinLower || cyrLower,
    hasUpper: latinUpper || cyrUpper,
    hasDigit,
    hasSymbol,
    hasSpace,
    zxBreakdown: zx.breakdown || []
  };
}

export function lengthLevelFor(len: number): number {
  if (len < 6) return 1;
  if (len < 8) return 2;
  if (len < 10) return 3;
  if (len < 12) return 4;
  if (len < 16) return 5;
  if (len < 20) return 6;
  return 7;
}

export function evaluateStrength(
  password: string,
  m: MetricsResult,
  breachStatus: BreachStatus = 'unchecked',
  facts: PasswordFacts | null = null,
  lang: 'ru' | 'en' = 'ru',
  opts?: AnalysisOptions
): StrengthLevelMeta {
  if (!facts) facts = buildFacts(password, opts);
  const isEn = lang === 'en';

  if (!password || facts.len === 0) {
    const meta = getLevelMeta(1, lang);
    return {
      ...meta,
      level: 1,
      reasons: isEn ? ['Empty password'] : ['Пустой пароль']
    };
  }

  const reasons: string[] = [];
  const phraseInfo = facts.phraseInfo;
  const isBreached = breachStatus === 'found';

  if (phraseInfo.isPass && phraseInfo.wordCount) {
    const dictSize = phraseInfo.lang === 'ru' ? DICT_COUNTS.ru
      : phraseInfo.lang === 'en' ? DICT_COUNTS.en
      : DICT_COUNTS.both;
    let baseBits = 0;
    for (let i = 0; i < phraseInfo.wordCount; i++) {
      baseBits += Math.log2(Math.max(1, dictSize - i));
    }
    const extraBits = ((phraseInfo.modifierDigitCount ?? 0) > 0 && (phraseInfo.modifierSymCount ?? 0) > 0)
      ? Math.log2(80)
      : 0;
    const pe = Math.max(m.entropy, Number((baseBits + extraBits).toFixed(1)));

    let level = 3;
    if (pe >= 72) level = 7;
    else if (pe >= 60) level = 6;
    else if (pe >= 48) level = 5;
    else if (pe >= 36) level = 4;

    const langNameRu = phraseInfo.lang === 'ru' ? 'русских' : phraseInfo.lang === 'en' ? 'английских' : 'смешанных';
    const langNameEn = phraseInfo.lang === 'ru' ? 'Russian' : phraseInfo.lang === 'en' ? 'English' : 'mixed';
    reasons.push(isEn
      ? `Passphrase of ${phraseInfo.wordCount} ${langNameEn} words (XKCD 936 / Diceware)`
      : `Парольная фраза из ${phraseInfo.wordCount} ${langNameRu} слов (метод XKCD 936 / Diceware)`);
    reasons.push(isEn
      ? `Passphrase entropy: ${formatBits(pe)} bits → L${level}`
      : `Энтропия фразы: ${formatBits(pe)} бит → L${level}`);

    // CRITICAL FIX: Personal context MUST also cap passphrases at L2!
    if (facts.ctxMatches.length > 0) {
      level = Math.min(level, 2);
      const labels = facts.ctxMatches.map(mt => String(mt.original ?? '')).join(', ');
      reasons.push(isEn
        ? `−× Contains personal data (${labels}) → capped at L2`
        : `−× Содержит личные данные (${labels}) → не выше L2`);
    }
    if (isBreached) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Found in data breaches → capped at L2' : '−× Найден в утечках → не выше L2');
    }
    const meta = getLevelMeta(level, lang);
    return { ...meta, level, reasons };
  }

  const len = facts.len;
  const lengthLevel = lengthLevelFor(len);
  reasons.push(isEn ? `By length: ${len} chars → L${lengthLevel}` : `По длине: ${len} → L${lengthLevel}`);

  let zxLevel = 1;
  if (m.entropy >= 72) zxLevel = 7;
  else if (m.entropy >= 60) zxLevel = 6;
  else if (m.entropy >= 48) zxLevel = 5;
  else if (m.entropy >= 36) zxLevel = 4;
  else if (m.entropy >= 25) zxLevel = 3;
  else if (m.entropy >= 15) zxLevel = 2;
  reasons.push(isEn ? `zxcvbn: ${formatBits(m.entropy)} bits → L${zxLevel}` : `zxcvbn: ${formatBits(m.entropy)} бит → L${zxLevel}`);

  let level = Math.min(lengthLevel, zxLevel);

  // Independent cap evaluation (NEVER lets a weaker rule like hasSequential L4 shadow a stricter cap like repeatedBlock L2!)
  if (facts.ctxMatches.length > 0) {
    level = Math.min(level, 2);
    const labels = facts.ctxMatches.map(mt => String(mt.original ?? '')).join(', ');
    reasons.push(isEn ? `−× Contains personal data (${labels}) → capped at L2` : `−× Содержит личные данные (${labels}) → не выше L2`);
  }

  if (facts.isVeryCommon) {
    level = 1;
    reasons.push(isEn ? '−× In top-100 leaked passwords → L1' : '−× Из топ-100 утечек → L1');
  }
  if (facts.allSameChar) {
    level = 1;
    reasons.push(isEn ? '−× Single repeated character → L1' : '−× Один повторяющийся символ → L1');
  }
  if (!facts.isVeryCommon && !facts.allSameChar) {
    if (facts.repeatedBlock) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Repeated character block → capped at L2' : '−× Повтор блока → не выше L2');
    }
    if (facts.isCommon) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Common dictionary password → capped at L2' : '−× Словарный пароль → не выше L2');
    } else if (facts.wrongLayout) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Dictionary word typed in alternate keyboard layout → capped at L2' : '−× Словарное слово в альтернативной раскладке → не выше L2');
    } else if (facts.isTranslit) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Transliterated dictionary word → capped at L2' : '−× Транслит словарного слова → не выше L2');
    } else if (facts.isLeet) {
      level = Math.min(level, 3);
      reasons.push(isEn ? '−× L33t substitution of a dictionary word → capped at L3' : '−× L33t-замена словарного слова → не выше L3');
    } else if (facts.isMostlyDict) {
      level = Math.min(level, 2);
      reasons.push(isEn ? '−× Composed of dictionary words → capped at L2' : '−× Словарные слова → не выше L2');
    } else if (facts.isPureNaturalLang) {
      level = Math.min(level, 2);
      reasons.push(isEn
        ? `−× Human-language-like string (name / nickname / word, Markov ${facts.naturalBpc} bits/char) without any mangling — first target of Markov/PCFG attacks → capped at L2`
        : `−× Строка «человеческого языка» (имя / ник / слово, Markov ${facts.naturalBpc} бит/симв.) без модификаций — первая цель Markov/PCFG-атак → не выше L2`);
    } else if (facts.isNaturalLang) {
      level = Math.min(level, 3);
      reasons.push(isEn
        ? `−× Human-language-like core + trivial rule (capitalization / short affix) — covered by Hashcat best64 rules → capped at L3`
        : `−× Основа «человеческого языка» + тривиальное правило (заглавная / короткий хвост) — покрывается правилами Hashcat best64 → не выше L3`);
    }

    if (facts.dominantKeyboard || facts.dominantSequential) {
      level = Math.min(level, 3);
      reasons.push(isEn ? '−× Dominant keyboard walk or sequence → capped at L3' : '−× Доминирующий клавиатурный паттерн / последовательность → не выше L3');
    } else if (facts.hasKeyboard || facts.hasSequential) {
      if (len < 12 || m.entropy < 45) {
        level = Math.min(level, 4);
        reasons.push(isEn ? '−× Keyboard walk or sequence with short length → capped at L4' : '−× Клавиатурный паттерн / последовательность при небольшой длине → не выше L4');
      } else {
        reasons.push(isEn ? 'ℹ Contains incidental sequence fragment, compensated by length and entropy' : 'ℹ Содержит фрагмент последовательности, компенсированный длиной и энтропией');
      }
    }

    if ((facts.hasDate || facts.hasYear) && len < 20) {
      level = Math.min(level, 4);
      reasons.push(isEn ? '−× Contains a date or year → capped at L4' : '−× Содержит дату/год → не выше L4');
    }
  }

  if (len > 0) {
    const classCount = (m.hasLower ? 1 : 0) + (m.hasUpper ? 1 : 0) + (m.hasDigit ? 1 : 0) + (m.hasSymbol ? 1 : 0);
    if (classCount <= 1 && !m.hasSpace) {
      level = Math.min(level, 3);
      const whatRu = m.hasDigit ? 'Только цифры' : m.hasUpper ? 'Только заглавные буквы' : m.hasSymbol ? 'Только спецсимволы' : 'Только строчные буквы';
      const whatEn = m.hasDigit ? 'Digits only' : m.hasUpper ? 'Uppercase letters only' : m.hasSymbol ? 'Symbols only' : 'Lowercase letters only';
      reasons.push(isEn ? `−× ${whatEn} → capped at L3` : `−× ${whatRu} → не выше L3`);
    }
  }

  if (facts.homoglyphs.hasInvisibleChars) {
    reasons.push(isEn
      ? `ℹ Contains ${facts.homoglyphs.invisibleCount} invisible zero-width character(s) — may cause login failures or clipboard bugs`
      : `ℹ Содержит ${facts.homoglyphs.invisibleCount} невидимых zero-width символов — риск сбоев при входе`);
  }

  if (isBreached) {
    level = Math.min(level, 2);
    reasons.push(isEn ? '−× Found in data breaches → capped at L2' : '−× Найден в утечках → не выше L2');
  }

  const meta = getLevelMeta(level, lang);
  return { ...meta, level, reasons };
}

export interface ComplianceStatus {
  nist: boolean;
  pci: boolean;
  owasp: boolean;
}

export function checkCompliance(
  password: string,
  m: MetricsResult,
  isBreached: boolean,
  isCommon: boolean,
  facts?: PasswordFacts | null,
  opts?: AnalysisOptions
): ComplianceStatus {
  const len = strLen(password, 260);
  if (!password || len === 0) {
    return { nist: false, pci: false, owasp: false };
  }
  const f = facts ?? buildFacts(password, opts);
  const hasWeakPattern =
    isCommon ||
    f.isVeryCommon ||
    f.isCommon ||
    f.isMostlyDict ||
    f.isLeet ||
    f.isTranslit ||
    Boolean(f.wrongLayout) ||
    f.ctxMatches.length > 0 ||
    f.allSameChar ||
    f.repeatedBlock ||
    f.dominantKeyboard ||
    f.dominantSequential ||
    f.isNaturalLang;

  const nist = len >= 8 && !isBreached && !hasWeakPattern && m.entropy >= 28;
  const pci =
    len >= 12 &&
    /[A-Za-zА-Яа-яЁё]/.test(password) &&
    /\d/.test(password) &&
    !isBreached &&
    !hasWeakPattern &&
    m.entropy >= 36;
  const owasp = len >= 12 && m.entropy >= 40 && !isBreached && !hasWeakPattern;
  return { nist, pci, owasp };
}

export interface PopularityResult {
  level: 1 | 2 | 3 | 4 | 5;
  emoji: string;
  label: string;
  color: string;
  lightColor: string;
  fillPercent: number;
  hint: string;
  isContextDriven: boolean;
}

const POPULARITY_META: Record<1 | 2 | 3 | 4 | 5, {
  emoji: string;
  labelRu: string;
  labelEn: string;
  color: string;
  light: string;
  hintRu: string;
  hintEn: string;
  fill: number;
}> = {
  5: {
    emoji: '🔥🔥🔥',
    labelRu: 'Очень популярный',
    labelEn: 'Extremely popular',
    color: '#dc2626',
    light: '#ef4444',
    hintRu: 'В топ-100 утечек. Взлом гарантирован за микросекунды.',
    hintEn: 'In top-100 leaks. Instant compromise guaranteed.',
    fill: 100
  },
  4: {
    emoji: '🔥🔥',
    labelRu: 'Популярный',
    labelEn: 'Popular',
    color: '#f97316',
    light: '#fb923c',
    hintRu: 'Встречается в словарях взломщиков или следует типичным шаблонам.',
    hintEn: 'Frequently found in cracker dictionaries or follows common patterns.',
    fill: 75
  },
  3: {
    emoji: '🔥',
    labelRu: 'Известный',
    labelEn: 'Common',
    color: '#eab308',
    light: '#facc15',
    hintRu: 'Содержит распространённые конструкции или короткую длину.',
    hintEn: 'Contains common structural patterns or short length.',
    fill: 50
  },
  2: {
    emoji: '❄️',
    labelRu: 'Редкий',
    labelEn: 'Rare',
    color: '#22c55e',
    light: '#4ade80',
    hintRu: 'Не найден в популярных базах и словарях.',
    hintEn: 'Not found in common password lists.',
    fill: 25
  },
  1: {
    emoji: '💎',
    labelRu: 'Уникальный',
    labelEn: 'Unique',
    color: '#a855f7',
    light: '#c084fc',
    hintRu: 'Высокая энтропия, отсутствие шаблонов и утечек.',
    hintEn: 'High entropy and absent from breaches.',
    fill: 8
  }
};

export function computePopularity(
  password: string,
  breachStatus: BreachStatus,
  networkEnabled: boolean,
  m: MetricsResult,
  facts: PasswordFacts,
  lang: 'ru' | 'en' = 'ru'
): PopularityResult {
  const isEn = lang === 'en';
  let level: 1 | 2 | 3 | 4 | 5 = 1;

  if (password) {
    if (breachStatus === 'found' || facts.isVeryCommon || facts.allSameChar) {
      level = 5;
    } else if (
      facts.isCommon ||
      facts.isMostlyDict ||
      facts.ctxMatches.length > 0 ||
      facts.isLeet ||
      facts.wrongLayout ||
      facts.isTranslit ||
      facts.repeatedBlock ||
      facts.repeatedRatio > 0.5 ||
      facts.dominantKeyboard ||
      facts.dominantSequential ||
      facts.isPureNaturalLang
    ) {
      level = 4;
    } else if (facts.phraseInfo.isPass && m.entropy >= 60) {
      level = 1;
    } else if (facts.len >= 16 && !facts.dominantKeyboard && !facts.dominantSequential && m.entropy >= 65) {
      level = 1;
    } else if ((facts.hasKeyboard || facts.hasSequential || facts.isNaturalLang) && m.length < 12) {
      level = 3;
    } else if (m.length < 8) {
      level = 3;
    } else if (m.entropy >= 70) {
      level = 1;
    } else if (m.entropy >= 48) {
      level = 2;
    } else {
      level = 3;
    }
  }

  const info = POPULARITY_META[level];
  const isChecking = networkEnabled && breachStatus === 'checking';
  const offline = !networkEnabled || breachStatus === 'unchecked' || breachStatus === 'short' || breachStatus === 'error';
  const isContextDriven =
    level === 4 &&
    facts.ctxMatches.length > 0 &&
    !facts.isVeryCommon &&
    !facts.isCommon &&
    !facts.isMostlyDict;

  const baseLabel = isContextDriven
    ? (isEn ? 'Personal-context risk' : 'Риск личного контекста')
    : (isEn ? info.labelEn : info.labelRu);
  const suffix = isChecking
    ? (isEn ? ' (checking...)' : ' (проверка...)')
    : offline
    ? (isEn ? ' (local)' : ' (локально)')
    : '';

  const hint = isContextDriven
    ? (isEn
        ? 'Contains a supplied personal context token (name, login, service). Targeted attacks try these first.'
        : 'Пароль содержит имя, логин или сервис из вашего контекста. Целевые атаки проверяют их в первую очередь.')
    : (isEn ? info.hintEn : info.hintRu);

  return {
    level,
    emoji: info.emoji,
    label: baseLabel + suffix,
    color: info.color,
    lightColor: info.light,
    fillPercent: info.fill,
    hint,
    isContextDriven
  };
}

export interface NextRankAdvice {
  isMax: boolean;
  nextLevel: number;
  nextRank: string;
  nextName: string;
  nextEmoji: string;
  nextColor: string;
  nextThreshold: number;
  progressPercent: number;
  bitsNeeded: number;
  capHint: string | null;
}

export function computeNextRankAdvice(
  strength: StrengthLevelMeta,
  m: MetricsResult,
  lang: 'ru' | 'en' = 'ru'
): NextRankAdvice {
  const isEn = lang === 'en';
  if (strength.level >= 7) {
    const meta7 = getLevelMeta(7, lang);
    return {
      isMax: true,
      nextLevel: 7,
      nextRank: meta7.rank,
      nextName: meta7.name,
      nextEmoji: meta7.emoji,
      nextColor: meta7.color,
      nextThreshold: meta7.threshold,
      progressPercent: 100,
      bitsNeeded: 0,
      capHint: null
    };
  }

  const curr = getLevelMeta(strength.level, lang);
  const next = getLevelMeta(strength.level + 1, lang);
  const range = Math.max(1, next.threshold - curr.threshold);
  let progressPercent = Math.max(0, Math.min(100, Math.round(((m.entropy - curr.threshold) / range) * 100)));
  const bitsNeeded = Math.max(0, Number((next.threshold - m.entropy).toFixed(1)));
  let capHint: string | null = null;

  if (progressPercent >= 100) {
    progressPercent = 99;
    const lenCaps = lengthLevelFor(m.length) <= strength.level;
    const capReasons = (strength.reasons || []).filter(r => {
      if (r.startsWith('−×') || r.includes('утечках') || r.includes('breaches')) return true;
      if (lenCaps && (r.startsWith('По длине:') || r.startsWith('By length:'))) return true;
      return false;
    });
    capHint = capReasons.length
      ? (isEn
          ? `Entropy is sufficient for ${next.rank}, but rank is capped: ${capReasons.map(r => r.replace(/^−×\s*/, '')).join('; ')}`
          : `Энтропии достаточно для ранга «${next.rank}», но уровень ограничен: ${capReasons.map(r => r.replace(/^−×\s*/, '')).join('; ')}`)
      : (isEn
          ? 'Entropy is sufficient, but rank is capped by length or pattern rules.'
          : 'Энтропии достаточно, но ранг ограничен правилами длины или паттернов.');
  }

  return {
    isMax: false,
    nextLevel: next.level,
    nextRank: next.rank,
    nextName: next.name,
    nextEmoji: next.emoji,
    nextColor: next.color,
    nextThreshold: next.threshold,
    progressPercent,
    bitsNeeded,
    capHint
  };
}

export interface CharInspectionItem {
  char: string;
  display: string;
  index: number;
  category: 'lower' | 'upper' | 'digit' | 'symbol' | 'space' | 'other';
  label: string;
  colorClass: string;
}

export function analyzeCharacters(password: string, lang: 'ru' | 'en' = 'ru'): CharInspectionItem[] {
  if (!password) return [];
  const isEn = lang === 'en';
  const graphemes = toGraphemes(password, 128);
  return graphemes.map((char, index) => {
    if (char.length === 1 && /\s/.test(char)) {
      return {
        char,
        display: '␣',
        index,
        category: 'space',
        label: isEn ? 'Space / Separator' : 'Пробел / разделитель',
        colorClass: 'bg-slate-500/80 dark:bg-slate-600/80 border-slate-400/40'
      };
    }
    if (char.length === 1 && /[a-zа-яё]/.test(char)) {
      return {
        char,
        display: char,
        index,
        category: 'lower',
        label: isEn ? 'Lowercase letter' : 'Строчная буква',
        colorClass: 'bg-blue-600/85 dark:bg-blue-500/80 border-blue-400/40'
      };
    }
    if (char.length === 1 && /[A-ZА-ЯЁ]/.test(char)) {
      return {
        char,
        display: char,
        index,
        category: 'upper',
        label: isEn ? 'Uppercase letter' : 'Заглавная буква',
        colorClass: 'bg-purple-600/85 dark:bg-purple-500/80 border-purple-400/40'
      };
    }
    if (char.length === 1 && /\d/.test(char)) {
      return {
        char,
        display: char,
        index,
        category: 'digit',
        label: isEn ? 'Digit (0-9)' : 'Цифра (0-9)',
        colorClass: 'bg-emerald-600/85 dark:bg-emerald-500/80 border-emerald-400/40'
      };
    }
    if (SPECIAL_RE.test(char) || (char.length === 1 && UNICODE_SYMBOL_RE.test(char))) {
      return {
        char,
        display: char,
        index,
        category: 'symbol',
        label: isEn ? 'Special symbol' : 'Спецсимвол',
        colorClass: 'bg-amber-600/85 dark:bg-amber-500/80 border-amber-400/40'
      };
    }
    return {
      char,
      display: char,
      index,
      category: 'other',
      label: isEn ? 'Unicode / Emoji' : 'Юникод / Эмодзи',
      colorClass: 'bg-pink-600/85 dark:bg-pink-500/80 border-pink-400/40'
    };
  });
}

export interface RequirementCheckItem {
  id: string;
  label: string;
  ok: boolean;
  exempt: boolean;
}

export function evaluateRequirements(
  password: string,
  facts: PasswordFacts,
  lang: 'ru' | 'en' = 'ru'
): RequirementCheckItem[] {
  const isEn = lang === 'en';
  const isPhrase = facts.phraseInfo.isPass;
  const len = facts.len;
  const hasSymbolOrSpace = SPECIAL_RE.test(password) || UNICODE_SYMBOL_RE.test(password) || /\s/.test(password);
  const hasCtx = facts.ctxMatches.length > 0;
  const noPatterns = password
    ? ((!facts.isCommon &&
        !facts.isVeryCommon &&
        !facts.dominantKeyboard &&
        !facts.dominantSequential &&
        !facts.hasRepeats &&
        !facts.allSameChar &&
        !facts.repeatedBlock &&
        !facts.isLeet &&
        !facts.isMostlyDict &&
        !facts.wrongLayout &&
        !facts.isTranslit &&
        !facts.isNaturalLang &&
        !hasCtx) ||
      (isPhrase && !hasCtx && !facts.isCommon && !facts.isVeryCommon))
    : false;

  return [
    {
      id: 'len12',
      label: isEn ? 'At least 12 characters' : 'Минимум 12 символов',
      ok: len >= 12,
      exempt: false
    },
    {
      id: 'upper',
      label: isEn ? 'Uppercase letters (A-Z, А-Я)' : 'Заглавные буквы (A-Z, А-Я)',
      ok: /[A-ZА-ЯЁ]/.test(password),
      exempt: isPhrase
    },
    {
      id: 'lower',
      label: isEn ? 'Lowercase letters (a-z, а-я)' : 'Строчные буквы (a-z, а-я)',
      ok: /[a-zа-яё]/.test(password),
      exempt: false
    },
    {
      id: 'digit',
      label: isEn ? 'Digits (0-9)' : 'Цифры (0-9)',
      ok: /\d/.test(password),
      exempt: isPhrase
    },
    {
      id: 'symbol',
      label: isEn ? 'Special symbols or space' : 'Спецсимволы или пробел',
      ok: hasSymbolOrSpace,
      exempt: isPhrase
    },
    {
      id: 'nopattern',
      label: isEn ? 'No dictionary / keyboard / personal patterns' : 'Без словарных слов, раскладок и личных данных',
      ok: noPatterns,
      exempt: false
    }
  ];
}

export interface VulnerabilityItem {
  severity: 'critical' | 'warning' | 'info';
  text: string;
}

export function evaluateVulnerabilities(
  password: string,
  m: MetricsResult,
  breachStatus: BreachStatus,
  facts: PasswordFacts,
  lang: 'ru' | 'en' = 'ru'
): VulnerabilityItem[] {
  if (!password) return [];
  const isEn = lang === 'en';
  const v: VulnerabilityItem[] = [];
  const isPhrase = facts.phraseInfo.isPass;
  const len = facts.len;

  if (facts.ctxMatches.length > 0) {
    const labels = facts.ctxMatches.map(item => String(item.original ?? '')).join(', ');
    v.push({
      severity: 'critical',
      text: isEn ? `Contains personal context data (${labels})!` : `Содержит личные данные из контекста (${labels})!`
    });
  }
  if (breachStatus === 'found') {
    v.push({
      severity: 'critical',
      text: isEn ? 'Password found in compromised data breaches!' : 'Пароль обнаружен в базах данных утечек!'
    });
  }
  if (facts.homoglyphs.hasInvisibleChars) {
    v.push({
      severity: 'warning',
      text: isEn
        ? `Contains ${facts.homoglyphs.invisibleCount} invisible zero-width/control Unicode character(s)`
        : `Обнаружены невидимые управляющие символы Unicode (${facts.homoglyphs.invisibleCount} шт.)`
    });
  }
  if (facts.homoglyphs.hasMixedScriptConfusables) {
    v.push({
      severity: 'warning',
      text: isEn
        ? 'Mixes visually identical Latin and Cyrillic homoglyphs inside one word — high typing/lockout risk'
        : 'Смешаны визуально идентичные символы латиницы и кириллицы в одном слове (омоглифы) — риск потери доступа'
    });
  }
  if (facts.exceedsBcrypt72Bytes) {
    v.push({
      severity: 'info',
      text: isEn
        ? `Exceeds bcrypt 72-byte UTF-8 limit (${m.byteLength} bytes) — legacy bcrypt servers silently truncate the tail`
        : `Превышен лимит bcrypt в 72 байта UTF-8 (${m.byteLength} Б) — старые серверы с bcrypt тихо обрезают хвост`
    });
  }
  if (len < 12 && !isPhrase) {
    v.push({
      severity: len < 8 ? 'critical' : 'warning',
      text: isEn ? `Short password (${len} chars — recommended 12+)` : `Короткая длина (${len} симв. — рекомендуется от 12+)`
    });
  }
  if (facts.wrongLayout) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Dictionary word typed in shifted keyboard layout' : 'Словарное слово, набранное в смещённой раскладке клавиатуры'
    });
  }
  if (facts.dictSplit && facts.dictSplit.length >= 2 && !isPhrase) {
    v.push({
      severity: 'critical',
      text: isEn ? `Glued from ${facts.dictSplit.length} dictionary words without separators` : `Склейка из ${facts.dictSplit.length} словарных слов без разделителей`
    });
  }
  if (facts.isCommon || (facts.isMostlyDict && !isPhrase)) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Consists of common dictionary words' : 'Пароль состоит из популярных словарных слов'
    });
  }
  if (facts.isLeet) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Predictable l33t substitution of a dictionary word' : 'Предсказуемая l33t-замена известного словарного пароля'
    });
  }
  if (facts.isTranslit) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Transliterated Russian dictionary word (e.g. privet)' : 'Транслитерация русского словарного слова (например, privet)'
    });
  }
  if (facts.isPureNaturalLang) {
    v.push({
      severity: 'critical',
      text: isEn
        ? `Pronounceable natural-language word/name (Markov ${facts.naturalBpc} bits/char)`
        : `Произносимое слово/имя естественного языка (Markov ${facts.naturalBpc} бит/симв.)`
    });
  } else if (facts.isNaturalLang) {
    v.push({
      severity: 'warning',
      text: isEn
        ? 'Natural-language core with predictable affix (vulnerable to OMEN / Markov rules)'
        : 'Естественно-языковая основа с типичным хвостом/префиксом (уязвима к правилам OMEN / Markov)'
    });
  }
  if (facts.allSameChar) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Consists of a single repeated character' : 'Состоит из одного повторяющегося символа'
    });
  }
  if (facts.repeatedBlock) {
    v.push({
      severity: 'warning',
      text: isEn ? 'Password is a repeating short character block' : 'Пароль представляет собой повтор короткого блока символов'
    });
  }
  if (facts.core.length < 8 && facts.repeatedRatio > 0.5) {
    v.push({
      severity: 'critical',
      text: isEn ? 'More than half of the password is repeated characters' : 'Более половины пароля — повторяющиеся подряд символы'
    });
  } else if (facts.core.length < 12 && facts.repeatedRatio > 0.3) {
    v.push({
      severity: 'warning',
      text: isEn ? 'High ratio of consecutively repeated characters' : 'Много повторяющихся подряд символов'
    });
  }
  if (m.uniqueness < 0.3 && !isPhrase) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Extremely low character uniqueness (< 30%)' : 'Крайне низкая уникальность символов (< 30%)'
    });
  }
  if (len < 20) {
    if (facts.hasDate) {
      v.push({
        severity: 'warning',
        text: isEn ? 'Contains a calendar date (easy to guess)' : 'Содержит календарную дату (легко угадать)'
      });
    } else if (facts.hasYear) {
      v.push({
        severity: 'warning',
        text: isEn ? 'Contains a 4-digit year (19xx / 20xx)' : 'Содержит 4-значный год (19xx / 20xx)'
      });
    }
  }
  if (facts.dominantKeyboard) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Dominant keyboard walk pattern (qwerty, asdf, йцукен)' : 'Доминирующий клавиатурный паттерн (qwerty, asdf, йцукен)'
    });
  } else if (facts.hasKeyboard && len < 14) {
    v.push({
      severity: 'warning',
      text: isEn ? 'Contains a keyboard walk fragment' : 'Содержит фрагмент клавиатурной дорожки'
    });
  }
  if (facts.dominantSequential) {
    v.push({
      severity: 'critical',
      text: isEn ? 'Dominant sequential pattern (1234, abcd)' : 'Доминирующая последовательность символов (1234, abcd)'
    });
  } else if (facts.hasSequential && len < 14) {
    v.push({
      severity: 'warning',
      text: isEn ? 'Contains a sequential character fragment' : 'Содержит фрагмент алфавитной или цифровой последовательности'
    });
  }
  if (!m.hasUpper && !isPhrase) {
    v.push({ severity: 'info', text: isEn ? 'No uppercase letters' : 'Нет заглавных букв' });
  }
  if (!m.hasDigit && !isPhrase) {
    v.push({ severity: 'info', text: isEn ? 'No numeric digits' : 'Нет цифр' });
  }
  if (!m.hasSymbol && !isPhrase) {
    v.push({ severity: 'info', text: isEn ? 'No special symbols' : 'Нет спецсимволов' });
  }

  return v;
}

export function evaluateRecommendations(
  password: string,
  m: MetricsResult,
  facts: PasswordFacts,
  lang: 'ru' | 'en' = 'ru'
): string[] {
  if (!password) return [];
  const isEn = lang === 'en';
  const recs: string[] = [];
  const isPhrase = facts.phraseInfo.isPass;
  const len = facts.len;

  if (facts.ctxMatches.length > 0) {
    recs.push(isEn ? 'Remove personal data, usernames, and service names from the password' : 'Уберите личные данные, логины и названия сервисов из пароля');
  }
  if (facts.homoglyphs.hasInvisibleChars || facts.homoglyphs.hasMixedScriptConfusables) {
    recs.push(isEn
      ? 'Clean invisible Unicode characters and avoid mixing Cyrillic/Latin lookalikes in the same word'
      : 'Удалите невидимые символы Unicode и не смешивайте похожие буквы кириллицы/латиницы в одном слове');
  }
  if (len < 16 && !isPhrase) {
    recs.push(isEn ? 'Increase password length to 16+ characters (or use a 5-word passphrase)' : 'Увеличьте длину пароля до 16+ символов (или используйте фразу из 5 слов)');
  }
  if (!m.hasUpper && !isPhrase) {
    recs.push(isEn ? 'Add uppercase letters in non-initial positions' : 'Добавьте заглавные буквы (не только в самом начале)');
  }
  if (!m.hasLower) {
    recs.push(isEn ? 'Add lowercase letters' : 'Добавьте строчные буквы');
  }
  if (!m.hasDigit && !isPhrase) {
    recs.push(isEn ? 'Add digits dispersed inside the password (not just at the end)' : 'Добавьте цифры внутрь пароля, а не только в конец');
  }
  if (!m.hasSymbol && !isPhrase) {
    recs.push(isEn ? 'Add special symbols (!@#$%^&*) or use hyphenated Diceware words' : 'Добавьте спецсимволы (!@#$%^&*) или разделители между словами');
  }
  if (facts.dictSplit && facts.dictSplit.length >= 2 && !isPhrase) {
    recs.push(isEn ? `Avoid gluing ${facts.dictSplit.length} dictionary words without separators; use 4–5 random words with hyphens` : `Не склеивайте ${facts.dictSplit.length} словарных слова подряд; используйте 4–5 случайных слов через дефис`);
  }
  if (facts.isCommon || (facts.isMostlyDict && !isPhrase)) {
    recs.push(isEn ? 'Replace single dictionary words with a CSPRNG random string or 5-word Diceware phrase' : 'Замените словарные слова на случайную строку CSPRNG или фразу из 5 независимых слов');
  }
  if (facts.isLeet) {
    recs.push(isEn ? 'Do not rely on @→a, 0→o, 3→e substitutions — cracking rules test them automatically' : 'Не полагайтесь на замены @→a, 0→o, 3→e — они проверяются взломщиками автоматически');
  }
  if (facts.isTranslit || facts.wrongLayout) {
    recs.push(isEn ? 'Avoid transliterated words or shifted keyboard layouts (e.g. ghbdtn / privet)' : 'Не используйте транслитерацию и слова в смещённой раскладке (ghbdtn / privet)');
  }
  if (facts.isNaturalLang && !isPhrase) {
    recs.push(isEn ? 'Break pronounceable syllable patterns by inserting random symbols or switching to Diceware' : 'Разорвите произносимую слоговую структуру спецсимволами или перейдите на метод Diceware');
  }
  if (facts.allSameChar || facts.repeatedBlock) {
    recs.push(isEn ? 'Eliminate repeated characters and repeating blocks (ababab)' : 'Уберите повторы одного символа и повторяющиеся блоки (ababab)');
  }
  if (facts.hasYear || facts.hasDate) {
    recs.push(isEn ? 'Remove birth years, current years, and calendar dates' : 'Уберите годы и календарные даты из пароля');
  }
  if (facts.dominantKeyboard || facts.dominantSequential || ((facts.hasKeyboard || facts.hasSequential) && len < 14)) {
    recs.push(isEn ? 'Remove keyboard walks (qwerty, йцукен) and sequential runs (1234, abcd)' : 'Уберите клавиатурные дорожки (qwerty, йцукен) и последовательности (1234, abcd)');
  }
  if (facts.exceedsBcrypt72Bytes) {
    recs.push(isEn
      ? 'Keep password within 72 UTF-8 bytes if using services backed by bcrypt (e.g. GitHub)'
      : 'Держите пароль в пределах 72 байт UTF-8 для сервисов с bcrypt (например, GitHub)');
  }

  return recs;
}

export interface ServicePolicyResult {
  id: string;
  name: string;
  category: 'standard' | 'platform';
  passed: boolean;
  ruleRu: string;
  ruleEn: string;
}

const U_LOWER = /\p{Ll}/u;
const U_UPPER = /\p{Lu}/u;
const U_LETTER = /\p{L}/u;
const U_DIGIT = /\p{Nd}/u;
const U_NONALNUM = /[^\p{L}\p{N}\s]/u;

export function evaluateServicePolicies(
  password: string,
  m: MetricsResult,
  isBreached: boolean,
  facts?: PasswordFacts | null,
  opts?: AnalysisOptions
): ServicePolicyResult[] {
  const f = facts ?? buildFacts(password, opts);
  const len = strLen(password, 260);
  const byteLen = utf8ByteLength(password);
  const baseValid =
    Boolean(password) &&
    password.trim().length > 0 &&
    !password.startsWith(' ') &&
    !password.endsWith(' ') &&
    !isBreached &&
    !f.isCommon &&
    !f.isVeryCommon &&
    !f.allSameChar &&
    !f.repeatedBlock &&
    !f.dominantKeyboard &&
    !f.dominantSequential &&
    m.entropy >= 20;

  const comp = checkCompliance(password, m, isBreached, f.isCommon, f, opts);
  const classCount3 = [U_LOWER, U_UPPER, U_DIGIT, U_NONALNUM].filter(r => r.test(password)).length;

  return [
    {
      id: 'nist',
      name: 'NIST SP 800-63B',
      category: 'standard',
      passed: comp.nist && len <= 128,
      ruleRu: '8–128 симв., нет в утечках и словарях, ≥28 бит',
      ruleEn: '8–128 chars, not breached/dictionary, ≥28 bits'
    },
    {
      id: 'pci',
      name: 'PCI-DSS v4.0',
      category: 'standard',
      passed: comp.pci,
      ruleRu: '12+ симв., буквы + цифры, без утечек, ≥36 бит',
      ruleEn: '12+ chars, letters + digits, no leaks, ≥36 bits'
    },
    {
      id: 'owasp',
      name: 'OWASP ASVS v4.0',
      category: 'standard',
      passed: comp.owasp,
      ruleRu: '12+ симв., энтропия ≥40 бит, без утечек',
      ruleEn: '12+ chars, entropy ≥40 bits, no leaks'
    },
    {
      id: 'google',
      name: 'Google Workspace',
      category: 'platform',
      passed: baseValid && len >= 8 && len <= 100 && m.entropy >= 28 && !f.isLeet,
      ruleRu: '8–100 симв., не в стоп-листе утечек',
      ruleEn: '8–100 chars, not in breach blocklist'
    },
    {
      id: 'apple',
      name: 'Apple ID',
      category: 'platform',
      passed: baseValid && len >= 8 && U_LOWER.test(password) && U_UPPER.test(password) && U_DIGIT.test(password) && !f.hasRepeats && !f.isLeet,
      ruleRu: '8+ симв., строчные + заглавные + цифры, без 3+ повторов',
      ruleEn: '8+ chars, lower + upper + digit, no 3+ repeats'
    },
    {
      id: 'microsoft',
      name: 'Microsoft Entra / AD',
      category: 'platform',
      passed: baseValid && len >= 8 && classCount3 >= 3 && f.ctxMatches.length === 0 && !f.isLeet,
      ruleRu: '8+ симв., минимум 3 из 4 классов символов, без логина',
      ruleEn: '8+ chars, at least 3 of 4 char classes, no username'
    },
    {
      id: 'github',
      name: 'GitHub',
      category: 'platform',
      passed: baseValid && byteLen <= 72 && (len >= 15 || (len >= 8 && U_LETTER.test(password) && U_DIGIT.test(password))),
      ruleRu: '15+ любых симв. ИЛИ 8+ симв. с буквой и цифрой (≤72 байт)',
      ruleEn: '15+ chars OR 8+ chars with letter & digit (≤72 bytes)'
    },
    {
      id: 'telegram',
      name: 'Telegram Cloud 2FA',
      category: 'platform',
      passed: baseValid && len >= 8 && m.entropy >= 30 && !f.isLeet,
      ruleRu: '8+ симв., устойчивость к словарю',
      ruleEn: '8+ chars, dictionary resistance'
    },
    {
      id: 'steam',
      name: 'Steam Guard',
      category: 'platform',
      passed: baseValid && len >= 8 && U_LETTER.test(password) && U_DIGIT.test(password),
      ruleRu: '8+ симв., буквы + цифры, не в популярных утечках',
      ruleEn: '8+ chars, letters + digits, not leaked'
    },
    {
      id: 'banking',
      name: 'FinTech / Banking',
      category: 'platform',
      passed: baseValid && len >= 12 && U_LOWER.test(password) && U_UPPER.test(password) && U_DIGIT.test(password) && U_NONALNUM.test(password) && m.entropy >= 45 && !f.isLeet,
      ruleRu: '12+ симв., все 4 класса символов, ≥45 бит',
      ruleEn: '12+ chars, all 4 character classes, ≥45 bits'
    }
  ];
}

export interface FullAnalysisBundle {
  metrics: MetricsResult;
  facts: PasswordFacts;
  durationMs: number;
}

/**
 * Single atomic evaluation pass used by both main-thread and Web Worker.
 */
export function analyzePasswordCore(password: string, opts?: AnalysisOptions): FullAnalysisBundle {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const metrics = computeMetrics(password, null, opts);
  const facts = buildFacts(password, opts);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    metrics,
    facts,
    durationMs: Number((t1 - t0).toFixed(2))
  };
}
