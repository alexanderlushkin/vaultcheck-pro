import { CompactBloomFilter, getWordlists } from '../bloom/bloom.ts';
import { strLen, toGraphemes } from '../crypto/crypto.ts';
import type { AnalysisOptions, ContextItem, ContextMatch, HomoglyphInfo, PassphraseInfo } from '../models/types.ts';

export const EN_TO_RU: Record<string, string> = {
  'q':'й','w':'ц','e':'у','r':'к','t':'е','y':'н','u':'г','i':'ш','o':'щ','p':'з','[':'х',']':'ъ',
  'a':'ф','s':'ы','d':'в','f':'а','g':'п','h':'р','j':'о','k':'л','l':'д',';':'ж','\'':'э',
  'z':'я','x':'ч','c':'с','v':'м','b':'и','n':'т','m':'ь',',':'б','.':'ю',
  '`':'ё','~':'Ё','{':'Х','}':'Ъ',':':'Ж','"':'Э','<':'Б','>':'Ю'
};

export const RU_TO_EN: Record<string, string> = {
  'й':'q','ц':'w','у':'e','к':'r','е':'t','н':'y','г':'u','ш':'i','щ':'o','з':'p','х':'[','ъ':']',
  'ф':'a','ы':'s','в':'d','а':'f','п':'g','р':'h','о':'j','л':'k','д':'l','ж':';','э':'\'',
  'я':'z','ч':'x','с':'c','м':'v','и':'b','т':'n','ь':'m','б':',','ю':'.','ё':'`'
};

export const commonPasswords = new Set([
  'password','123456','12345678','qwerty','abc123','111111','1234567','letmein',
  'trustno1','dragon','baseball','iloveyou','loveyou','master','sunshine','ashley','bailey',
  'passw0rd','shadow','123123','654321','superman','qazwsx','michael','football',
  'password1','password123','admin','welcome','hello','charlie','donald','password1!',
  'qwerty123','1q2w3e4r','000000','qwertyuiop','пароль','йцукен','123456789',
  'qwerty1234','password1234','admin123','root','toor','test','test123','guest',
  'supermen','superman1','batman','spiderman','ironman',
  'nokia','samsung','iphone','android','google','yandex','telegram','vkontakte',
  'moscow','russia','london','paris','berlin','tokyo','barcelona','madrid',
  'coffee','chocolate','princess','basketball','privet','kakdela','monkey','dragon1',
  'freedom','whatever','mustang','harley','ranger','hunter','buster','thomas',
  'soccer','hockey','killer','george','sexy','andrew','charlie1','super','asshole',
  'fuckyou','dallas','jessica','panties','pepper','1234','12345','1234567890'
]);

let _ruBaseSet: Set<string> | null = null;
export function getRuBaseSet(): Set<string> {
  if (!_ruBaseSet) {
    const wl = getWordlists();
    _ruBaseSet = new Set((wl?.ru || []).map(w => w.toLowerCase()));
    [
      'привет','какдела','пароль','любовь','наташа','андрей','сергей','москва','россия',
      'мария','аня','катя','лена','оля','таня','света','тест','гость','админ','мама',
      'папа','баба','деда','даша','саша','витя','дима','ваня','вася','петя','натали',
      'машенька','кошка','собака','любимый','любимая','солнышко','зайка','киска','пупсик',
      'счастье','деньги','работа','школа','институт','универ','телефон','смартфон','компьютер',
      'интернет','трава','трамвай','машина','такси','поезд','самолет','дурак','умный',
      'красивый','быстрый','медленный','холодный','горячий','секрет','доступ','аккаунт',
      'сервер','система','безопасность','кошелек','биткоин','крипта'
    ].forEach(w => _ruBaseSet!.add(w));
  }
  return _ruBaseSet;
}

let _enSet: Set<string> | null = null;
export function getEnSet(): Set<string> {
  if (!_enSet) {
    const wl = getWordlists();
    _enSet = new Set((wl?.en || []).map(w => w.toLowerCase()));
    [
      'correct','horse','battery','staple','secret','access','account','server','system',
      'security','wallet','bitcoin','crypto','github','gitlab','docker','kubernetes','linux',
      'ubuntu','debian','windows','apple','oracle','postgres','mongodb','redis','nginx',
      'apache','python','golang','rust','qwerty','asdfgh','zxcvbn','admin','administrator',
      'support','service','manager'
    ].forEach(w => _enSet!.add(w));
  }
  return _enSet;
}

let _combinedDict: Set<string> | null = null;
export function getCombinedDict(): Set<string> {
  if (!_combinedDict) {
    _combinedDict = new Set([...getEnSet(), ...getRuBaseSet()]);
  }
  return _combinedDict;
}

const RU_SUFFIX_RE = /(?:ами|ями|ого|его|ому|ему|ими|ыми|ость|ости|иков|ек|ок|ик|ка|ки|ку|ке|ой|ей|ом|ем|ах|ях|ов|ев|ам|ям|ую|юю|ая|яя|ое|ее|ые|ие|ый|ий|а|я|о|е|ы|и|у|ю)$/;
const EN_SUFFIX_RE = /(?:ingly|edly|ness|ment|able|ible|tion|sion|ings|ers|ies|ied|ing|est|ful|less|ous|ive|ed|er|es|ly|s)$/;

export function stemRuWord(w: string): string {
  if (!w || w.length < 4) return w;
  const stemmed = w.replace(RU_SUFFIX_RE, '');
  return stemmed.length >= 3 ? stemmed : w;
}

export function stemEnWord(w: string): string {
  if (!w || w.length < 4) return w;
  if (w.endsWith('ies') && w.length >= 5) return w.slice(0, -3) + 'y';
  const stemmed = w.replace(EN_SUFFIX_RE, '');
  if (stemmed.length >= 3) {
    if (stemmed.length >= 4 && stemmed[stemmed.length - 1] === stemmed[stemmed.length - 2] && !/[aeiouylsz]/.test(stemmed[stemmed.length - 1])) {
      return stemmed.slice(0, -1);
    }
    return stemmed;
  }
  return w;
}

export function hasRuWordOrForm(word: string): boolean {
  if (!word || word.length < 2) return false;
  const lw = word.toLowerCase();
  const ruSet = getRuBaseSet();
  if (ruSet.has(lw)) return true;
  if (lw.length >= 4 && ruSet.has(stemRuWord(lw))) return true;
  return false;
}

export function hasEnWordOrForm(word: string): boolean {
  if (!word || word.length < 2) return false;
  const lw = word.toLowerCase();
  const en = getEnSet();
  if (en.has(lw)) return true;
  if (lw.length >= 4) {
    const st = stemEnWord(lw);
    if (en.has(st) || en.has(st + 'e')) return true;
  }
  return false;
}

export function isDictWordAny(word: string): boolean {
  if (!word || word.length < 2) return false;
  const lw = word.toLowerCase();
  return commonPasswords.has(lw) || getEnSet().has(lw) || getRuBaseSet().has(lw) || hasEnWordOrForm(lw) || hasRuWordOrForm(lw);
}

const localKnownLeaks = new Set<string>();
for (const w of commonPasswords) {
  const lw = w.toLowerCase();
  localKnownLeaks.add(lw);
  localKnownLeaks.add(lw + '1');
  localKnownLeaks.add(lw + '123');
  localKnownLeaks.add(lw + '!');
  localKnownLeaks.add(lw + '2024');
  localKnownLeaks.add(lw + '2025');
  localKnownLeaks.add(lw + '2026');
  localKnownLeaks.add(lw + '2027');
}

export function isKnownLocalLeak(str: string): boolean {
  if (!str) return false;
  const lw = str.toLowerCase();
  return localKnownLeaks.has(lw) || CompactBloomFilter.has(lw);
}

const sortedWords = Array.from(commonPasswords).sort((a, b) => b.length - a.length);
export const keyboardPatterns = [
  'qwerty','ytrewq','asdfgh','hgfdsa','zxcvbn','nbvcxz','qazwsx','xswzaq','1qaz2wsx',
  '1q2w3e4r','1q2w3e','qweasd','qweasdzxc','йцукен','фывап','ячсмит','1qaz','2wsx',
  '3edc','4rfv','5tgb','6yhn','7ujm','8ik,','9ol.','0p;/','qwer','rewq','asdf','fdsa',
  'zxcv','vcxz','йцук','укцй','фыва','авыф','ячсм','мсчя','azerty','qwertz'
];
export const sequentialPatterns = [
  '123','234','345','456','567','678','789','890','098','987','876','765','654',
  '543','432','321','abc','bcd','cde','abcd','12345','67890'
];
export const repeatsPattern = /(.)\1{2,}/;
export const yearPattern = /(?:^|[^0-9])(?:19\d{2}|20[0-5]\d)(?![0-9])/;
export const datePattern = /(0?[1-9]|[12][0-9]|3[01])[.\-\/](0?[1-9]|1[0-2])[.\-\/](19|20)\d{2}|(19|20)\d{2}[.\-\/](0?[1-9]|1[0-2])[.\-\/](0?[1-9]|[12][0-9]|3[01])|(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])|(0[1-9]|[12][0-9]|3[01])(0[1-9]|1[0-2])(19|20)\d{2}/;
export const onlySameTypePattern = /^(?:[a-zа-яё]+|[A-ZА-ЯЁ]+|\d+|[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+)$/;

// Multi-mapping l33t normalizers (handles 1->i/l, !->i/l, 2->z, 6->g/b, 9->g, (/< -> c, etc.)
const LEET_PRIMARY_MAP: Record<string, string> = {
  '@': 'a', '4': 'a', '0': 'o', '1': 'i', '!': 'i', '$': 's', '5': 's',
  '3': 'e', '7': 't', '+': 't', '8': 'b', '|': 'l', '2': 'z', '6': 'g',
  '9': 'g', '(': 'c', '<': 'c'
};

const LEET_ALT_MAP: Record<string, string> = {
  '@': 'a', '4': 'a', '0': 'o', '1': 'l', '!': 'l', '$': 's', '5': 's',
  '3': 'e', '7': 't', '+': 't', '8': 'b', '|': 'i', '2': 's', '6': 'b',
  '9': 'g', '(': 'c', '<': 'c'
};

const LEET_RU_MAP: Record<string, string> = {
  '0': 'о', '3': 'з', '4': 'ч', '6': 'б', '@': 'а', '1': 'и', '!': 'и', '|': 'и', 'i': 'и', '8': 'в'
};

function applyCharMap(p: string, map: Record<string, string>): string {
  if (!p) return '';
  const chars = [...p];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    out += map[ch] ?? ch.toLowerCase();
  }
  return out;
}

export function leetNormalize(p: string): string {
  return applyCharMap(p, LEET_PRIMARY_MAP);
}

export function leetNormalizeAlt(p: string): string {
  return applyCharMap(p, LEET_ALT_MAP);
}

export function leetNormalizeRu(p: string): string {
  return applyCharMap(p, LEET_RU_MAP);
}

export function getLeetCandidates(p: string): string[] {
  if (!p) return [];
  const lower = p.toLowerCase();
  const c1 = leetNormalize(p);
  const c2 = leetNormalizeAlt(p);
  const c3 = leetNormalizeRu(p);
  const out: string[] = [];
  if (c1 !== lower) out.push(c1);
  if (c2 !== lower && c2 !== c1) out.push(c2);
  if (c3 !== lower && c3 !== c1 && c3 !== c2) out.push(c3);
  return out;
}

export function isLeetOfCommon(p: string): boolean {
  if (!p) return false;
  const lower = p.toLowerCase();
  if (commonPasswords.has(lower)) return false;

  // Test multiple candidate slices so trailing l33t digits (e.g., h3110, c0ff33) AND
  // trailing years/symbols (e.g., P@$$w0rd2024!, 123P@ssw0rd) are ALL caught!
  const slices = new Set<string>();
  slices.add(lower);

  // Strip trailing 4-digit year + optional symbols (e.g. P@$$w0rd2024! -> p@$$w0rd)
  const noYearTail = lower.replace(/(?:19\d{2}|20[0-5]\d)[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]*$/, '');
  if (noYearTail.length >= 4) slices.add(noYearTail);

  // Strip trailing pure symbols/digits
  const noTrailing = lower.replace(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]+$/, '');
  if (noTrailing.length >= 4) slices.add(noTrailing);

  // Strip leading pure digits/symbols + optional trailing pure digits/symbols
  const noLead = lower.replace(/^[0-9!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+/, '');
  if (noLead.length >= 4) {
    slices.add(noLead);
    const noLeadYear = noLead.replace(/(?:19\d{2}|20[0-5]\d)[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]*$/, '');
    if (noLeadYear.length >= 4) slices.add(noLeadYear);
    const noLeadTrail = noLead.replace(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]+$/, '');
    if (noLeadTrail.length >= 4) slices.add(noLeadTrail);
  }

  // Strip only non-l33t punctuation tails like '!', '!!', '?.'
  const noPunct = lower.replace(/^[!?.,\-_*#%&]+|[!?.,\-_*#%&]+$/g, '');
  if (noPunct.length >= 4) slices.add(noPunct);

  for (const slice of slices) {
    if (slice.length < 4) continue;
    // Must contain at least one alphabetic char (avoid matching pure numbers like 1337 as l33t dict if accidental)
    if (!/[a-zа-яё]/.test(slice)) continue;
    for (const candidate of getLeetCandidates(slice)) {
      if (candidate === slice) continue;
      if (commonPasswords.has(candidate) || isDictWordAny(candidate) || TRANSLIT_WEAK.has(candidate)) {
        return true;
      }
      if (candidate.length >= 6 && /^[a-zа-яё]+$/.test(candidate)) {
        const parts = splitByDict(candidate);
        if (parts && parts.length >= 2) return true;
      }
    }
  }
  return false;
}

// Homoglyph / Confusable & Invisible Unicode character detection
const INVISIBLE_CHAR_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C]/g;
const CYRILLIC_CONFUSABLES = /[авекмнорстухАВЕКМНОРСТУХёЁ]/;
const LATIN_CONFUSABLES = /[abekmnopctyxABEKMNOPCTYXeE]/;

export function detectHomoglyphs(password: string): HomoglyphInfo {
  if (!password) {
    return {
      hasInvisibleChars: false,
      hasMixedScriptConfusables: false,
      invisibleCount: 0,
      suspiciousScripts: []
    };
  }
  const bounded = password.slice(0, 1024);
  const invMatches = bounded.match(INVISIBLE_CHAR_RE);
  const invisibleCount = invMatches ? invMatches.length : 0;

  // Check contiguous alphabetic tokens for mixed Latin + Cyrillic confusable spoofing (e.g. "pаssword")
  const tokens = bounded.match(/[A-Za-zА-Яа-яЁё]{3,}/g) || [];
  let hasMixedScriptConfusables = false;
  const scriptsSet = new Set<string>();
  for (const tok of tokens) {
    const hasLat = /[A-Za-z]/.test(tok);
    const hasCyr = /[А-Яа-яЁё]/.test(tok);
    if (hasLat && hasCyr && (CYRILLIC_CONFUSABLES.test(tok) || LATIN_CONFUSABLES.test(tok))) {
      hasMixedScriptConfusables = true;
      scriptsSet.add('Latin+Cyrillic');
    }
  }

  return {
    hasInvisibleChars: invisibleCount > 0,
    hasMixedScriptConfusables,
    invisibleCount,
    suspiciousScripts: Array.from(scriptsSet)
  };
}

export interface TrieNode {
  children: Map<string, TrieNode>;
  word: string | null;
  rank: number;
  isCommon: boolean;
}

let _trieRoot: TrieNode | null = null;
export function buildTrie(): TrieNode {
  if (_trieRoot) return _trieRoot;
  _trieRoot = { children: new Map(), word: null, rank: 900, isCommon: false };
  let rCommon = 1;
  for (const word of commonPasswords) {
    if (word.length < 2) continue;
    let node = _trieRoot;
    for (const ch of word) {
      let next = node.children.get(ch);
      if (!next) {
        next = { children: new Map(), word: null, rank: 900, isCommon: false };
        node.children.set(ch, next);
      }
      node = next;
    }
    node.word = word;
    node.rank = rCommon++;
    node.isCommon = true;
  }
  let rComb = 1;
  const dict = getCombinedDict();
  for (const word of dict) {
    if (word.length < 3) continue;
    let node = _trieRoot;
    for (const ch of word) {
      let next = node.children.get(ch);
      if (!next) {
        next = { children: new Map(), word: null, rank: 900, isCommon: false };
        node.children.set(ch, next);
      }
      node = next;
    }
    if (!node.word) {
      node.word = word;
      node.rank = rComb++;
    }
  }
  return _trieRoot;
}

export function allWordsFrom(chars: string[], start: number): Array<{ word: string; end: number; rank: number; isCommon: boolean }> {
  const trie = buildTrie();
  let node: TrieNode | undefined = trie;
  const matches: Array<{ word: string; end: number; rank: number; isCommon: boolean }> = [];
  const maxEnd = Math.min(chars.length, start + 15);
  for (let i = start; i < maxEnd; i++) {
    node = node.children.get(chars[i]);
    if (!node) break;
    if (node.word) {
      matches.push({ word: node.word, end: i + 1, rank: node.rank, isCommon: node.isCommon });
    }
  }
  return matches;
}

const _splitCache = new Map<string, string[] | null>();
export function splitByDict(p: string): string[] | null {
  if (!p) return null;
  const gLen = strLen(p, 260);
  if (gLen < 6 || gLen > 256) return null;
  if (_splitCache.has(p)) return _splitCache.get(p)!;

  const lower = p.toLowerCase().replace(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]+$/, '');
  const chars = toGraphemes(lower, 130);
  if (chars.length < 6 || chars.length > 128) {
    if (_splitCache.size >= 64) _splitCache.delete(_splitCache.keys().next().value!);
    _splitCache.set(p, null);
    return null;
  }
  const n = chars.length;
  const dp: Array<string[] | null> = new Array(n + 1).fill(null);
  dp[0] = [];
  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    const matches = allWordsFrom(chars, i);
    for (let m = matches.length - 1; m >= 0; m--) {
      const { word, end } = matches[m];
      const candidate = dp[i]!.concat(word);
      if (!dp[end] || candidate.length < dp[end]!.length) dp[end] = candidate;
    }
  }
  const result = dp[n] && dp[n]!.length >= 2 ? dp[n] : null;
  if (_splitCache.size >= 64) _splitCache.delete(_splitCache.keys().next().value!);
  _splitCache.set(p, result);
  return result;
}

const _mostlyDictCache = new Map<string, boolean>();
export function isMostlyDictionary(p: string): boolean {
  if (!p || strLen(p, 260) > 256) return false;
  const hit = _mostlyDictCache.get(p);
  if (hit !== undefined) return hit;
  if (detectPassphrase(p).isPass) return false;
  if (splitByDict(p)) return true;
  const lower = p.toLowerCase();
  const clean = lower.replace(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\0-9]+$/g, '');
  if (clean.length >= 4 && isDictWordAny(clean)) return true;
  const strippedRoot = lower.replace(/^[0-9!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+|[0-9!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+[a-zа-яё]?$/g, '');
  if (strippedRoot.length >= 4 && isDictWordAny(strippedRoot)) return true;
  let covered = 0, temp = lower;
  for (const w of sortedWords) {
    if (w.length >= 3 && temp.includes(w)) {
      const count = temp.split(w).length - 1;
      covered += [...w].length * count;
      temp = temp.split(w).join('');
    }
  }
  const res = (covered / Math.max(1, strLen(p, 260))) > 0.45;
  if (_mostlyDictCache.size >= 64) _mostlyDictCache.delete(_mostlyDictCache.keys().next().value!);
  _mostlyDictCache.set(p, res);
  return res;
}

const _phraseCache = new Map<string, PassphraseInfo>();
export function detectPassphrase(p: string): PassphraseInfo {
  if (!p || strLen(p, 260) < 8) return { isPass: false };
  const hit = _phraseCache.get(p);
  if (hit) return hit;

  for (const sep of ['-', '_', ' ', '.']) {
    if (!p.includes(sep)) continue;
    const rawParts = p.split(sep).filter(w => w.length > 0);
    if (rawParts.length < 3) continue;

    let modifierDigitCount = 0;
    let modifierSymCount = 0;
    const words = rawParts.map(part => {
      const digits = part.match(/\d/g);
      const syms = part.match(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]/g);
      if (digits) modifierDigitCount += digits.length;
      if (syms) modifierSymCount += syms.length;
      return part.replace(/^[\d!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+|[\d!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+$/g, '');
    });

    const filtered = words.filter(w => w.length > 0);
    if (filtered.length < 3) continue;
    if (!filtered.every(w => strLen(w) >= 2 && /^[a-zа-яё]+$/i.test(w))) continue;

    const lowerWords = filtered.map(w => w.toLowerCase());
    const dictMatches = lowerWords.filter(w => isDictWordAny(w)).length;
    if (dictMatches < Math.ceil(filtered.length * 0.75)) continue;

    // Reject passphrases built predominantly from top-100 leaked passwords (e.g. password-admin-qwerty-dragon)
    const commonWordCount = lowerWords.filter(w => commonPasswords.has(w)).length;
    if (commonWordCount >= Math.ceil(filtered.length * 0.5)) continue;

    const uniqueWords = new Set(lowerWords);
    if (uniqueWords.size === filtered.length) {
      // Determine language by script (more accurate than strict dict membership when 1 word is OOV)
      const allRuScript = lowerWords.every(w => /^[а-яё]+$/.test(w));
      const allEnScript = lowerWords.every(w => /^[a-z]+$/.test(w));
      const lang: 'ru' | 'en' | 'both' = allRuScript ? 'ru' : allEnScript ? 'en' : 'both';
      const capitalizedCount = filtered.filter(w => /^[A-ZА-ЯЁ]/.test(w)).length;
      const hasTrailingDigitSym = modifierDigitCount > 0 && modifierSymCount > 0;
      const passRes: PassphraseInfo = {
        isPass: true,
        wordCount: filtered.length,
        lang,
        capitalizedCount,
        hasTrailingDigitSym,
        modifierDigitCount,
        modifierSymCount,
        commonWordCount
      };
      if (_phraseCache.size >= 64) _phraseCache.delete(_phraseCache.keys().next().value!);
      _phraseCache.set(p, passRes);
      return passRes;
    }
  }

  const failRes: PassphraseInfo = { isPass: false };
  if (_phraseCache.size >= 64) _phraseCache.delete(_phraseCache.keys().next().value!);
  _phraseCache.set(p, failRes);
  return failRes;
}

export function extractCore(p: string): string {
  if (!p) return '';
  const chars = toGraphemes(p, 256);
  let longestStart = -1, longestLen = 0, i = 0;
  while (i < chars.length) {
    let j = i + 1;
    while (j < chars.length && chars[j] === chars[i]) j++;
    const len = j - i;
    if (len >= 3 && len > longestLen) { longestStart = i; longestLen = len; }
    i = j;
  }
  if (longestStart === -1) return p;
  const tailPart = chars.slice(longestStart + longestLen);
  if (tailPart.length <= 2) return chars.slice(0, longestStart).join('');
  return chars.slice(0, longestStart).concat(tailPart).join('');
}

export function repeatedCharsRatio(p: string): number {
  if (!p) return 0;
  const chars = toGraphemes(p, 256);
  if (chars.length === 0) return 0;
  let count = 0, i = 0;
  while (i < chars.length) {
    let j = i + 1;
    while (j < chars.length && chars[j] === chars[i]) j++;
    const runLen = j - i;
    if (runLen >= 3) count += runLen;
    i = j;
  }
  return count / chars.length;
}

/**
 * Detects whether the entire password (up to 512 graphemes) consists of a repeated block of length 1..32.
 * Runs in O(N * 32) worst-case (< 0.1ms even on 10,000-character strings).
 */
export function repeatedBlock(p: string): boolean {
  if (!p) return false;
  const chars = toGraphemes(p, 512);
  const n = chars.length;
  if (n < 4) return false;
  const maxBlock = Math.min(32, Math.floor(n / 2));
  for (let len = 1; len <= maxBlock; len++) {
    if (n % len !== 0) continue;
    let ok = true;
    for (let i = len; i < n; i++) {
      if (chars[i] !== chars[i % len]) {
        ok = false;
        break;
      }
    }
    if (ok && n / len >= 2) return true;
  }
  return false;
}

export function cyrillicToTranslitVariants(word: string): string[] {
  const w = (word || '').toLowerCase().trim().slice(0, 24);
  if (!w) return [];
  const PRIMARY: Record<string, string> = {
    'а':'a', 'б':'b', 'в':'v', 'г':'g', 'д':'d', 'е':'e', 'ё':'yo',
    'ж':'zh', 'з':'z', 'и':'i', 'й':'y', 'к':'k', 'л':'l', 'м':'m',
    'н':'n', 'о':'o', 'п':'p', 'р':'r', 'с':'s', 'т':'t', 'у':'u',
    'ф':'f', 'х':'kh', 'ц':'ts', 'ч':'ch', 'ш':'sh', 'щ':'shch',
    'ъ':'', 'ы':'y', 'ь':'', 'э':'e', 'ю':'yu', 'я':'ya'
  };
  const sourceChars = [...w];
  const primaryParts = sourceChars.map(ch => PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch);
  const primary = primaryParts.join('');
  const variants = new Set<string>([primary]);

  const addSingleCharVariants = (sourceChar: string, replacements: string[], condition: ((idx: number, chars: string[]) => boolean) | null = null) => {
    for (let i = 0; i < sourceChars.length; i++) {
      if (sourceChars[i] !== sourceChar) continue;
      if (condition && !condition(i, sourceChars)) continue;
      for (const replacement of replacements) {
        const candidate = primaryParts.slice();
        candidate[i] = replacement;
        variants.add(candidate.join(''));
      }
    }
  };

  if (w.includes('в')) {
    variants.add([...w].map(ch => ch === 'в' ? 'w' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  if (w.includes('щ')) {
    variants.add([...w].map(ch => ch === 'щ' ? 'sch' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
    variants.add([...w].map(ch => ch === 'щ' ? 'sh' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  if (w.includes('х')) {
    variants.add([...w].map(ch => ch === 'х' ? 'h' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  if (w.includes('ц')) {
    variants.add([...w].map(ch => ch === 'ц' ? 'c' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
    variants.add([...w].map(ch => ch === 'ц' ? 'tc' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  if (/[яюёж]/.test(w)) {
    const jMap: Record<string, string> = { 'я':'ja', 'ю':'ju', 'ё':'jo', 'ж':'j' };
    variants.add([...w].map(ch => jMap[ch] || (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  if (w.includes('кс')) {
    variants.add(primary.replace(/ks/g, 'x'));
  }
  if (w.endsWith('ий') || w.endsWith('ый')) {
    const base = [...w.slice(0, -2)].map(ch => PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch).join('');
    variants.add(base + 'y');
    variants.add(base + 'iy');
    variants.add(base + 'ij');
  }
  if (/[ьъ]/.test(w)) {
    variants.add([...w].map(ch => (ch === 'ь' || ch === 'ъ') ? 'y' : (PRIMARY[ch] !== undefined ? PRIMARY[ch] : ch)).join(''));
  }
  addSingleCharVariants('ы', ['i']);
  addSingleCharVariants('й', ['j', 'i']);
  addSingleCharVariants('е', ['ye', 'je'], (i, chars) => i === 0 || /[аеёиоуыэюяьъ]/i.test(chars[i - 1]));
  addSingleCharVariants('э', ['eh']);

  return Array.from(variants).filter(v => v && v.length >= 2);
}

export function translitToCyrillic(latin: string): string {
  return latin
    .replace(/shch/g, 'щ').replace(/sch/g, 'щ').replace(/yo/g, 'ё').replace(/zh/g, 'ж')
    .replace(/kh/g, 'х').replace(/ts/g, 'ц').replace(/ch/g, 'ч').replace(/sh/g, 'ш')
    .replace(/yu/g, 'ю').replace(/ju/g, 'ю').replace(/ya/g, 'я').replace(/ja/g, 'я')
    .replace(/iy$/g, 'ий').replace(/yi$/g, 'ый')
    .replace(/[a-z]/g, ch => ({
      a:'а', b:'б', v:'в', w:'в', g:'г', d:'д', e:'е', z:'з', i:'и', y:'й', j:'й',
      k:'к', l:'л', m:'м', n:'н', o:'о', p:'п', r:'р', s:'с', t:'т', u:'у', f:'ф',
      h:'х', c:'к', x:'кс', q:'к'
    }[ch] || ch));
}

export const TRANSLIT_WEAK = new Set([
  'privet','parol','parole','lubov','lyubov','moscow','moskva','russia','rossiya',
  'natasha','andrey','serega','seryozha','lenka','yulichka','tatyana','sasha','vanya',
  'petya','misha','dima','vova','kolya','oleg','zhenya','katya','olya','yulya','kotik',
  'sobachka','zayka','lyubimy','lyubimaya','solnyshko','dengi','rabota','shkola',
  'institut','telefon','komputer','internet','tramvay','mashina','poezd','yabloko',
  'pivo','vodka','matreshka','balalayka','krasivaya','krasiviy','umnaya','umnyi',
  'spasibo','pozhaluysta','dobroe','dobryi','utro','vecher','doverie','druzhba',
  'luchshiy','luchshaya','mama','papa','sestra','brat','dochka','synok','jora',
  'vladimir','vlad','nikolay','alexey','maksim','sergey','kakdela','privetkakdela'
]);

export function isTransliteratedRu(p: string): boolean {
  if (!p) return false;
  const lower = p.toLowerCase().replace(/^[0-9!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+|[0-9!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`'"\\]+$/g, '');
  if (lower.length < 4 || !/^[a-z]+$/.test(lower)) return false;
  if (TRANSLIT_WEAK.has(lower)) return true;
  if (hasEnWordOrForm(lower) || commonPasswords.has(lower)) return false;
  const cyr = translitToCyrillic(lower);
  return hasRuWordOrForm(cyr) || getRuBaseSet().has(cyr);
}

export function detectWrongLayout(p: string): { text: string; direction: string } | null {
  if (!p || p.length < 3 || p.length > 32) return null;
  const lower = p.toLowerCase();
  const letters = lower.replace(/^[0-9!@#$%^&*()_+\-=]+|[0-9!@#$%^&*()_+\-=]+$/g, '');
  if (letters.length < 3) return null;

  if (/^[a-z\[\];',.]+$/.test(letters)) {
    if (!hasEnWordOrForm(letters) && !commonPasswords.has(letters)) {
      let ru = '';
      for (const ch of letters) ru += EN_TO_RU[ch] || ch;
      if (hasRuWordOrForm(ru) || getRuBaseSet().has(ru)) return { text: ru, direction: 'en_to_ru' };
    }
  }

  if (/^[а-яё]+$/.test(letters)) {
    if (!hasRuWordOrForm(letters) && !getRuBaseSet().has(letters)) {
      let en = '';
      for (const ch of letters) en += RU_TO_EN[ch] || ch;
      if (hasEnWordOrForm(en) || getEnSet().has(en) || commonPasswords.has(en)) return { text: en, direction: 'ru_to_en' };
    }
  }
  return null;
}

export const KEYBOARD_LAYOUTS: Record<string, string[]> = {
  qwerty: [
    '`1234567890-=',
    'qwertyuiop[]\\',
    "asdfghjkl;'",
    'zxcvbnm,./'
  ],
  russian: [
    'ё1234567890-=',
    'йцукенгшщзхъ\\',
    'фывапролджэ',
    'ячсмитьбю.'
  ],
  qwertz: [
    '^1234567890ß´',
    'qwertzuiopü+',
    'asdfghjklöä#',
    'yxcvbnm,.-'
  ],
  azerty: [
    '²&é"\'(-è_çà)=',
    'azertyuiop^$',
    'qsdfghjklmù*',
    'wxcvbn,;:!'
  ],
  keypad: [
    '123',
    '456',
    '789',
    ' 0 '
  ],
  numpad: [
    '789',
    '456',
    '123',
    '0 .'
  ]
};

const SHIFT_MAP_EN: Record<string, string> = {
  '~':'`','!':'1','@':'2','#':'3','$':'4','%':'5','^':'6','&':'7','*':'8','(':'9',')':'0','_':'-','+':'=',
  '{':'[','}':']','|':'\\',':':';','"':"'",'<':',','>':'.','?':'/'
};

const SHIFT_MAP_RU: Record<string, string> = {
  '!':'1','"':'2','№':'3',';':'4','%':'5',':':'6','?':'7','*':'8','(':'9',')':'0','_':'-','+':'='
};

export const KEYBOARD_GRIDS: Record<string, Map<string, [number, number]>> = {};
for (const [name, rows] of Object.entries(KEYBOARD_LAYOUTS)) {
  const grid = new Map<string, [number, number]>();
  for (let r = 0; r < rows.length; r++) {
    const rowChars = [...rows[r]];
    for (let c = 0; c < rowChars.length; c++) {
      const ch = rowChars[c];
      if (ch === ' ') continue;
      grid.set(ch.toLowerCase(), [r, c]);
      grid.set(ch.toUpperCase(), [r, c]);
    }
  }
  if (name === 'qwerty') {
    for (const [shiftChar, normalChar] of Object.entries(SHIFT_MAP_EN)) {
      if (grid.has(normalChar)) grid.set(shiftChar, grid.get(normalChar)!);
    }
  } else if (name === 'russian') {
    for (const [shiftChar, normalChar] of Object.entries(SHIFT_MAP_RU)) {
      if (grid.has(normalChar)) grid.set(shiftChar, grid.get(normalChar)!);
    }
  }
  KEYBOARD_GRIDS[name] = grid;
}

export interface KeyboardMatch {
  pattern: 'keyboard';
  i: number;
  j: number;
  token: string;
  keyboard: string;
  turns: number;
  logGuesses?: number;
}

/**
 * Grapheme-indexed spatial keyboard walk detector across QWERTY, Russian ЙЦУКЕН, QWERTZ, AZERTY, Keypad, and Numpad.
 */
export function matchKeyboard(password: string | string[]): KeyboardMatch[] {
  const chars = Array.isArray(password) ? password : (typeof password === 'string' && password ? toGraphemes(password, 256) : []);
  if (chars.length < 4) return [];

  const matches: KeyboardMatch[] = [];
  for (const [name, grid] of Object.entries(KEYBOARD_GRIDS)) {
    const isSmallPad = name === 'keypad' || name === 'numpad';
    let i = 0;
    while (i < chars.length - 1) {
      const c1 = chars[i], c2 = chars[i + 1];
      if (!grid.has(c1) || !grid.has(c2)) { i++; continue; }
      const [r1, col1] = grid.get(c1)!;
      const [r2, col2] = grid.get(c2)!;
      const dx = col2 - col1;
      const dy = r2 - r1;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0)) { i++; continue; }
      let j = i + 1;
      let turns = 0;
      let lastDx = dx, lastDy = dy;
      while (j < chars.length - 1 && grid.has(chars[j]) && grid.has(chars[j + 1])) {
        const [r3, col3] = grid.get(chars[j])!;
        const [r4, col4] = grid.get(chars[j + 1])!;
        const ndx = col4 - col3;
        const ndy = r4 - r3;
        if (Math.abs(ndx) > 1 || Math.abs(ndy) > 1 || (ndx === 0 && ndy === 0)) break;
        if (ndx === -lastDx && ndy === -lastDy) break;
        if (ndx !== lastDx || ndy !== lastDy) { turns++; lastDx = ndx; lastDy = ndy; }
        j++;
      }
      const runLen = j - i + 1;
      const maxAllowedTurns = isSmallPad ? 0 : Math.floor((runLen - 3) / 2);
      if (runLen >= 4 && turns <= maxAllowedTurns) {
        const token = chars.slice(i, j + 1).join('');
        const lowerTok = token.toLowerCase();
        const isKnownKb = keyboardPatterns.some(k => lowerTok.includes(k));
        if (isKnownKb || !isDictWordAny(lowerTok)) {
          matches.push({ pattern: 'keyboard', i, j: j + 1, token, keyboard: name, turns });
        }
      }
      i = j;
    }
  }
  return matches;
}

const SEQ_TAPES = ['01234567890', 'abcdefghijklmnopqrstuvwxyz', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', 'абвгдежзийклмнопрстуфхцчшщъыьэюя'];

export function seqDelta(c1: string, c2: string): number | null {
  if (c1.length !== 1 || c2.length !== 1) return null;
  const a = c1.toLowerCase();
  const b = c2.toLowerCase();
  if (a === b) return null;
  for (const tape of SEQ_TAPES) {
    for (let pos = 0; pos < tape.length; pos++) {
      if (tape[pos] !== a) continue;
      if (pos + 1 < tape.length && tape[pos + 1] === b) return 1;
      if (pos - 1 >= 0 && tape[pos - 1] === b) return -1;
    }
  }
  return null;
}

export interface SequenceMatch {
  pattern: 'sequence';
  i: number;
  j: number;
  token: string;
  delta: number;
  length: number;
  logGuesses?: number;
}

export function matchSequence(password: string | string[]): SequenceMatch[] {
  const chars = Array.isArray(password) ? password : (typeof password === 'string' && password ? toGraphemes(password, 256) : []);
  if (chars.length < 3) return [];
  const matches: SequenceMatch[] = [];
  for (let i = 0; i < chars.length - 2; i++) {
    const d1 = seqDelta(chars[i], chars[i + 1]);
    if (d1 === null) continue;
    let j = i + 2;
    while (j < chars.length && seqDelta(chars[j - 1], chars[j]) === d1) j++;
    if (j - i >= 3) {
      matches.push({ pattern: 'sequence', i, j, token: chars.slice(i, j).join(''), delta: d1, length: j - i });
      i = j - 1;
    }
  }
  return matches;
}

export interface RepeatMatch {
  pattern: 'repeat';
  i: number;
  j: number;
  token: string;
  base: string;
  baseLen: number;
  count: number;
  logGuesses?: number;
}

/**
 * Grapheme-indexed repeat detector covering single-character runs (3+) and repeated blocks (len 2..32).
 */
export function matchRepeat(password: string | string[]): RepeatMatch[] {
  const chars = Array.isArray(password) ? password : (typeof password === 'string' && password ? toGraphemes(password, 256) : []);
  const n = chars.length;
  if (n < 3) return [];
  const matches: RepeatMatch[] = [];

  // Single-character runs (len >= 3)
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && chars[j] === chars[i]) j++;
    if (j - i >= 3) {
      matches.push({ pattern: 'repeat', i, j, token: chars.slice(i, j).join(''), base: chars[i], baseLen: 1, count: j - i });
    }
    i = j;
  }

  // Multi-grapheme repeated blocks (blockLen 2..min(32, floor(n/2)))
  const maxBlock = Math.min(32, Math.floor(n / 2));
  for (let blockLen = 2; blockLen <= maxBlock; blockLen++) {
    for (let start = 0; start <= n - blockLen * 2; start++) {
      let j = start + blockLen;
      let reps = 1;
      while (j + blockLen <= n) {
        let equal = true;
        for (let k = 0; k < blockLen; k++) {
          if (chars[start + k] !== chars[j + k]) { equal = false; break; }
        }
        if (!equal) break;
        j += blockLen;
        reps++;
      }
      if (reps >= 2) {
        matches.push({
          pattern: 'repeat',
          i: start,
          j,
          token: chars.slice(start, j).join(''),
          base: chars.slice(start, start + blockLen).join(''),
          baseLen: blockLen,
          count: reps
        });
        start = j - 1;
      }
    }
  }
  return matches;
}

export interface DateMatch {
  pattern: 'date';
  subPattern?: string;
  i: number;
  j: number;
  token: string;
  day: number;
  month: number;
  year: number;
  isYearOnly: boolean;
  logGuesses?: number;
}

const DATE_FORMATS = [
  { re: /^(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})$/, order: 'dm_or_md_y' },
  { re: /^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})$/, order: 'ymd' },
  { re: /^(\d{2})(\d{2})(\d{4})$/, order: 'dm_or_md_y' },
  { re: /^(\d{4})(\d{2})(\d{2})$/, order: 'ymd' }
];

export function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2050 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const daysInMonths = [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= daysInMonths[m - 1];
}

export function matchDate(password: string | string[]): DateMatch[] {
  const chars = Array.isArray(password) ? password : (typeof password === 'string' && password ? toGraphemes(password, 256) : []);
  const n = chars.length;
  if (n < 4) return [];
  const matches: DateMatch[] = [];

  for (let i = 0; i <= n - 4; i++) {
    // Fast skip unless current grapheme is a single ASCII digit
    const c0 = chars[i];
    if (c0.length !== 1 || c0 < '0' || c0 > '9') continue;

    if (i + 4 <= n) {
      const yearSub = chars[i] + chars[i + 1] + chars[i + 2] + chars[i + 3];
      if (/^(?:19\d{2}|20[0-5]\d)$/.test(yearSub)) {
        const yr = +yearSub;
        matches.push({ pattern: 'date', subPattern: 'year', i, j: i + 4, token: yearSub, day: 1, month: 1, year: yr, isYearOnly: true });
      }
    }
    const maxEnd = Math.min(n, i + 10);
    for (let j = i + 6; j <= maxEnd; j++) {
      const sub = chars.slice(i, j).join('');
      if (sub.length > 10) continue;
      for (const fmt of DATE_FORMATS) {
        const m = sub.match(fmt.re);
        if (!m) continue;
        let day = 0, month = 0, year = 0;
        if (fmt.order === 'ymd') { year = +m[1]; month = +m[2]; day = +m[3]; }
        else {
          const p1 = +m[1], p2 = +m[2];
          year = +m[3];
          if (isValidCalendarDate(year, p2, p1)) { day = p1; month = p2; }
          else if (isValidCalendarDate(year, p1, p2)) { month = p1; day = p2; }
        }
        if (!isValidCalendarDate(year, month, day)) continue;
        matches.push({ pattern: 'date', i, j, token: sub, day, month, year, isYearOnly: false });
        break;
      }
    }
  }
  return matches;
}

// =========================================================================
// Pure Functional Personal Context Engine (with legacy global compatibility)
// =========================================================================

let _contextItems: ContextItem[] = [];
let _rawContextTokens: string[] = [];
const _contextParseCache = new Map<string, { raw: string[]; items: ContextItem[] }>();

function parseContextRaw(raw: string | string[]): { raw: string[]; items: ContextItem[] } {
  if (!raw || (Array.isArray(raw) && raw.length === 0)) {
    return { raw: [], items: [] };
  }
  const cacheKey = Array.isArray(raw) ? raw.join('\u0001') : raw;
  const cached = _contextParseCache.get(cacheKey);
  if (cached) return cached;

  const rawList = Array.isArray(raw)
    ? raw.map(t => String(t).trim().toLowerCase())
    : String(raw).split(/[,;\s]+/).map(t => t.trim().toLowerCase());

  const uniqueRaw = Array.from(new Set(rawList.filter(t => strLen(t) >= 2)))
    .slice(0, 24)
    .map(t => toGraphemes(t, 32).join(''));

  const itemsMap = new Map<string, ContextItem>();

  for (const orig of uniqueRaw) {
    if (!itemsMap.has(orig)) itemsMap.set(orig, { variant: orig, original: orig, kind: 'original' });

    if (/[а-яё]/.test(orig)) {
      const transList = cyrillicToTranslitVariants(orig);
      for (const tr of transList) {
        if (tr && tr.length >= 2 && !itemsMap.has(tr)) {
          itemsMap.set(tr, { variant: tr, original: orig, kind: 'translit' });
        }
      }
      let enLayout = '';
      for (const ch of orig) enLayout += RU_TO_EN[ch] || ch;
      if (enLayout && enLayout !== orig && enLayout.length >= 2 && !itemsMap.has(enLayout)) {
        itemsMap.set(enLayout, { variant: enLayout, original: orig, kind: 'layout' });
      }
    }

    if (/[a-z]/.test(orig)) {
      const cyr = translitToCyrillic(orig);
      if (cyr && cyr !== orig && cyr.length >= 2 && !itemsMap.has(cyr)) {
        itemsMap.set(cyr, { variant: cyr, original: orig, kind: 'translit' });
      }
      let ruLayout = '';
      for (const ch of orig) ruLayout += EN_TO_RU[ch] || ch;
      if (ruLayout && ruLayout !== orig && ruLayout.length >= 2 && !itemsMap.has(ruLayout)) {
        itemsMap.set(ruLayout, { variant: ruLayout, original: orig, kind: 'layout' });
      }
    }
  }

  const parsed = { raw: uniqueRaw, items: Array.from(itemsMap.values()) };
  if (_contextParseCache.size >= 48) _contextParseCache.delete(_contextParseCache.keys().next().value!);
  _contextParseCache.set(cacheKey, parsed);
  return parsed;
}

export function buildContextItems(raw: string | string[]): ContextItem[] {
  return parseContextRaw(raw).items;
}

function isStringArray(arr: readonly (string | ContextItem)[]): arr is readonly string[] {
  return arr.length > 0 && typeof arr[0] === 'string';
}

export function resolveContextItems(context?: AnalysisOptions['context']): readonly ContextItem[] {
  if (context === undefined) return _contextItems;
  if (typeof context === 'string') return parseContextRaw(context).items;
  if (Array.isArray(context)) {
    if (context.length === 0) return [];
    const arr = context as readonly (string | ContextItem)[];
    if (isStringArray(arr)) return parseContextRaw(Array.from(arr)).items;
    return arr as readonly ContextItem[];
  }
  return [];
}

export function getContextCacheSignature(context?: AnalysisOptions['context']): string {
  if (context === undefined) return _rawContextTokens.join('\u0001');
  if (typeof context === 'string') return parseContextRaw(context).raw.join('\u0001');
  if (Array.isArray(context)) {
    if (context.length === 0) return '';
    const arr = context as readonly (string | ContextItem)[];
    if (isStringArray(arr)) return parseContextRaw(Array.from(arr)).raw.join('\u0001');
    return (arr as readonly ContextItem[]).map(it => it.variant).join('\u0001');
  }
  return '';
}

export function setContextTokens(raw: string | string[]): void {
  const parsed = parseContextRaw(raw);
  _rawContextTokens = parsed.raw;
  _contextItems = parsed.items;
}

export function getContextTokens(): string[] {
  return _contextItems.map(it => it.variant);
}

export function getContextItems(): ContextItem[] {
  return _contextItems.slice();
}

export function getRawContextTokens(): string[] {
  return _rawContextTokens.slice();
}

/**
 * Finds personal context token occurrences (exact, transliteration, shifted keyboard layout, and multi-map l33t)
 * using grapheme-safe indexing so multi-code-unit characters never skew token extraction.
 */
export function findContextMatches(pwd: string, context?: AnalysisOptions['context']): ContextMatch[] {
  const items = resolveContextItems(context);
  if (!pwd || !items.length) return [];

  const graphemes = toGraphemes(pwd, 256);
  const gLower = graphemes.map(g => g.toLowerCase());
  const gNorm1 = graphemes.map(g => (g.length === 1 ? (LEET_PRIMARY_MAP[g] ?? g.toLowerCase()) : g.toLowerCase()));
  const gNorm2 = graphemes.map(g => (g.length === 1 ? (LEET_ALT_MAP[g] ?? g.toLowerCase()) : g.toLowerCase()));
  const gNormRu = graphemes.map(g => (g.length === 1 ? (LEET_RU_MAP[g] ?? g.toLowerCase()) : g.toLowerCase()));

  const findSubarray = (haystack: string[], needle: string[]): number => {
    const nLen = needle.length;
    if (nLen === 0 || nLen > haystack.length) return -1;
    outer: for (let i = 0; i <= haystack.length - nLen; i++) {
      for (let k = 0; k < nLen; k++) {
        if (haystack[i + k] !== needle[k]) continue outer;
      }
      return i;
    }
    return -1;
  };

  const matched = new Map<string, ContextMatch>();

  for (const item of items) {
    const vGraphemes = toGraphemes(item.variant, 64).map(g => g.toLowerCase());
    if (vGraphemes.length < 2) continue;

    let foundIdx = findSubarray(gLower, vGraphemes);
    let foundType: 'exact' | 'l33t' = 'exact';
    if (foundIdx === -1) {
      foundIdx = findSubarray(gNorm1, vGraphemes);
      if (foundIdx !== -1) foundType = 'l33t';
    }
    if (foundIdx === -1) {
      foundIdx = findSubarray(gNorm2, vGraphemes);
      if (foundIdx !== -1) foundType = 'l33t';
    }
    if (foundIdx === -1) {
      foundIdx = findSubarray(gNormRu, vGraphemes);
      if (foundIdx !== -1) foundType = 'l33t';
    }

    if (foundIdx !== -1) {
      const actualToken = graphemes.slice(foundIdx, foundIdx + vGraphemes.length).join('');
      let label = item.original;
      if (item.kind === 'translit') {
        label = `${item.original} (транслит: ${actualToken})`;
      } else if (item.kind === 'layout') {
        label = `${item.original} (раскладка: ${actualToken})`;
      } else if (foundType === 'l33t') {
        label = `${item.original} (l33t: ${actualToken})`;
      } else {
        label = actualToken !== item.original ? `${item.original} (${actualToken})` : item.original;
      }

      const previousMatch = matched.get(item.original);
      const shouldReplace = !previousMatch ||
        (item.kind === 'original' && previousMatch.kind !== 'original') ||
        ((previousMatch.kind !== 'original' || previousMatch.matchType === 'l33t') && vGraphemes.length > strLen(previousMatch.token || '')) ||
        ((previousMatch.kind !== 'original' || previousMatch.matchType === 'l33t') && vGraphemes.length === strLen(previousMatch.token || '') && previousMatch.matchType === 'l33t' && foundType === 'exact');

      if (shouldReplace) {
        matched.set(item.original, {
          token: actualToken,
          original: item.original,
          kind: item.kind,
          matchType: foundType,
          label
        });
      }
    }
  }

  return Array.from(matched.values());
}
