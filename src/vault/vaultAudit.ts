// Password Manager Vault Batch Audit (v36 Engine)
// Supports Bitwarden (CSV/JSON), 1Password (CSV/JSON), KeePass (CSV/XML), Chrome/Edge/Firefox/Safari CSV,
// LastPass, Dashlane, and raw password lists.
// 100% Client-side in-memory processing with RFC 4180 multiline CSV support & per-entry personal context analysis.

import { checkHibpBreach, isOfflineLeaked } from '../core/bloom/bloom.ts';
import { escapeCSV, generateSecureHex, strLen } from '../core/crypto/crypto.ts';
import { commonPasswords } from '../core/analyzers/patterns.ts';
import { buildFacts, computeMetrics, evaluateStrength, isVeryCommonPassword } from '../core/analyzers/strength.ts';
import type { BreachStatus, MetricsResult, PasswordFacts, StrengthLevelMeta } from '../core/models/types.ts';

export interface RawVaultEntry {
  title: string;
  username: string;
  password: string;
  url?: string;
}

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url?: string;
  metrics: MetricsResult;
  facts: PasswordFacts;
  strength: StrengthLevelMeta;
  isLeaked: boolean;
  breachStatus: BreachStatus;
  breachCount: number;
  hasContextLeak: boolean;
  duplicateGroupCount: number;
}

export interface VaultAuditReport {
  totalItems: number;
  averageEntropy: number;
  overallScorePercent: number; // 0 - 100
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  weakCount: number; // L1 - L3
  moderateCount: number; // L4 - L5
  strongCount: number; // L6 - L7
  reusedCount: number;
  reusedGroups: Map<string, VaultEntry[]>;
  leakedCount: number;
  contextLeakCount: number;
  entries: VaultEntry[];
}

export function parseCSVLine(line: string, delimiter = ','): string[] {
  const result: string[] = [];
  let cur = '';
  let insideQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (ch === delimiter && !insideQuotes) {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

/**
 * Full RFC 4180 state-machine CSV parser supporting quoted multiline fields, escaped quotes (""),
 * UTF-8 BOM stripping, and CRLF/LF/CR line endings.
 */
export function parseCSVRecords(content: string, delimiter: string): string[][] {
  const clean = content.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let insideQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (insideQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          insideQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        insideQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (clean[i + 1] === '\n') i++;
        row.push(field);
        if (row.some(cell => cell.trim().length > 0)) records.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        if (row.some(cell => cell.trim().length > 0)) records.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  row.push(field);
  if (row.some(cell => cell.trim().length > 0)) records.push(row);
  return records;
}

function detectDelimiter(content: string): string {
  const clean = content.replace(/^\uFEFF/, '');
  // Inspect first logical line outside quotes
  let commas = 0, semis = 0, tabs = 0;
  let inQuotes = false;
  for (let i = 0; i < clean.length && i < 4096; i++) {
    const ch = clean[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }
  if (semis > commas && semis > tabs) return ';';
  if (tabs > commas && tabs > semis) return '\t';
  return ',';
}

function parseKeePassXml(content: string): RawVaultEntry[] {
  const entries: RawVaultEntry[] = [];
  const entryRe = /<Entry\b[^>]*>([\s\S]*?)<\/Entry>/gi;
  const kvRe = /<String>\s*<Key>([^<]+)<\/Key>\s*<Value[^>]*>([\s\S]*?)<\/Value>\s*<\/String>/gi;

  const decodeXml = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(content)) !== null) {
    const block = match[1];
    const map: Record<string, string> = {};
    kvRe.lastIndex = 0;
    let kv: RegExpExecArray | null;
    while ((kv = kvRe.exec(block)) !== null) {
      map[kv[1].trim().toLowerCase()] = decodeXml(kv[2].trim());
    }
    const password = map.password || '';
    if (password) {
      entries.push({
        title: map.title || `Entry ${entries.length + 1}`,
        username: map.username || '',
        password,
        url: map.url || ''
      });
    }
  }
  return entries;
}

export function parseRawVaultData(content: string): RawVaultEntry[] {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  // 1. KeePass XML export
  if (trimmed.startsWith('<?xml') || trimmed.includes('<KeePassFile') || trimmed.includes('<Entry>')) {
    const xmlEntries = parseKeePassXml(trimmed);
    if (xmlEntries.length > 0) return xmlEntries;
  }

  // 2. JSON export (Bitwarden, 1Password, generic array)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const items = Array.isArray(parsed)
        ? parsed
        : (parsed.items || parsed.entries || parsed.accounts || []);
      const entries: RawVaultEntry[] = [];

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const title = String(item.name || item.title || item.label || item.overview?.title || 'Item');
        let username = '';
        let password = '';
        let url = '';

        if (item.login) {
          username = String(item.login.username || '');
          password = String(item.login.password || '');
          if (Array.isArray(item.login.uris) && item.login.uris.length > 0) {
            url = String(item.login.uris[0].uri || '');
          }
        } else if (item.details?.loginFields && Array.isArray(item.details.loginFields)) {
          // 1Password 1PUX format
          for (const field of item.details.loginFields) {
            if (field.designation === 'username') username = String(field.value || '');
            if (field.designation === 'password') password = String(field.value || '');
          }
          url = String(item.overview?.url || '');
        } else {
          username = String(item.username || item.user || item.login_username || item.email || '');
          password = String(item.password || item.pass || item.secret || '');
          url = String(item.url || item.website || item.uri || '');
        }

        if (password) {
          entries.push({ title, username, password, url });
        }
      }

      if (entries.length > 0) return entries;
    } catch {
      // Fall through to CSV
    }
  }

  // 3. RFC 4180 Multiline CSV
  const delimiter = detectDelimiter(trimmed);
  const records = parseCSVRecords(trimmed, delimiter);
  if (records.length === 0) return [];

  const headers = records[0].map(h => h.trim().toLowerCase().replace(/^["']|["']$/g, ''));
  const entries: RawVaultEntry[] = [];

  const TITLE_ALIASES = ['name', 'title', 'account', 'service', 'site', 'название', 'сайт', 'сервис', 'folder', 'group'];
  const USER_ALIASES = ['login_username', 'username', 'user', 'email', 'login name', 'login', 'user name', 'логин', 'пользователь'];
  const PASS_ALIASES = ['login_password', 'password', 'pass', 'pwd', 'secret', 'пароль'];
  const URL_ALIASES = ['login_uri', 'url', 'website', 'web site', 'link', 'uri', 'origin_url', 'адрес'];

  const findHeader = (aliases: string[]) => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  let titleIdx = findHeader(TITLE_ALIASES);
  let userIdx = findHeader(USER_ALIASES);
  let passIdx = findHeader(PASS_ALIASES);
  let urlIdx = findHeader(URL_ALIASES);

  const hasExplicitPassHeader = passIdx !== -1;

  if (passIdx === -1) {
    if (headers.length >= 3) {
      titleIdx = 0;
      userIdx = 1;
      passIdx = 2;
      urlIdx = headers.length > 3 ? 3 : -1;
    } else if (headers.length === 1) {
      for (const rec of records) {
        const p = (rec[0] || '').trim();
        if (p) entries.push({ title: `Account ${entries.length + 1}`, username: '', password: p });
      }
      return entries;
    } else if (headers.length === 2) {
      titleIdx = 0;
      passIdx = 1;
    }
  }

  const startRow = hasExplicitPassHeader ? 1 : 0;

  for (let i = startRow; i < records.length; i++) {
    const cols = records[i];
    const password = (passIdx >= 0 && cols[passIdx] !== undefined) ? cols[passIdx].trim() : '';
    if (!password) continue;

    const title = (titleIdx >= 0 && cols[titleIdx]) ? cols[titleIdx].trim() : `Account ${entries.length + 1}`;
    const username = (userIdx >= 0 && cols[userIdx]) ? cols[userIdx].trim() : '';
    const url = (urlIdx >= 0 && cols[urlIdx]) ? cols[urlIdx].trim() : '';

    entries.push({ title, username, password, url });
  }

  return entries;
}

const GENERIC_CONTEXT_STOPWORDS = new Set([
  'www', 'com', 'org', 'net', 'gov', 'edu', 'app', 'dev', 'local', 'http', 'https',
  'login', 'mail', 'gmail', 'outlook', 'yahoo', 'icloud', 'yandex', 'account',
  'personal', 'work', 'home', 'service', 'site', 'item', 'entry', 'corporate', 'local'
]);

/**
 * Extracts service-specific personal context tokens from an entry's title, username, and URL host
 * so passwords like "github_2024" on GitHub or "alex_smith99" for alex.smith@company.com are flagged!
 */
export function extractEntryContextTokens(entry: RawVaultEntry): string[] {
  const tokens = new Set<string>();
  const addParts = (str?: string) => {
    if (!str) return;
    for (const part of str.toLowerCase().split(/[^a-zа-яё0-9]+/i)) {
      if (part.length >= 3 && !GENERIC_CONTEXT_STOPWORDS.has(part) && !/^\d{1,3}$/.test(part)) {
        tokens.add(part);
      }
    }
  };

  addParts(entry.title);
  addParts(entry.username);
  if (entry.url) {
    try {
      const u = new URL(entry.url.includes('://') ? entry.url : `https://${entry.url}`);
      addParts(u.hostname);
    } catch {
      addParts(entry.url);
    }
  }
  return Array.from(tokens).slice(0, 12);
}

export function auditVault(
  rawEntries: RawVaultEntry[],
  lang: 'ru' | 'en' = 'ru',
  onlineBreachMap?: ReadonlyMap<string, { status: BreachStatus; count: number }>
): VaultAuditReport {
  const passwordCounts = new Map<string, number>();
  for (const item of rawEntries) {
    const p = item.password;
    passwordCounts.set(p, (passwordCounts.get(p) || 0) + 1);
  }

  const entries: VaultEntry[] = [];
  const reusedGroups = new Map<string, VaultEntry[]>();

  let totalEntropy = 0;
  let weakCount = 0;
  let moderateCount = 0;
  let strongCount = 0;
  let leakedCount = 0;
  let reusedCount = 0;
  let contextLeakCount = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const raw = rawEntries[i];
    const pwd = raw.password;
    const entryCtx = extractEntryContextTokens(raw);
    const analysisOpts = { context: entryCtx };

    const m = computeMetrics(pwd, null, analysisOpts);
    const facts = buildFacts(pwd, analysisOpts);

    const onlineHit = onlineBreachMap?.get(pwd);
    const offlineLeak = isVeryCommonPassword(pwd) || commonPasswords.has(pwd.toLowerCase()) || isOfflineLeaked(pwd, m.entropy);

    let breachStatus: BreachStatus = offlineLeak ? 'found' : 'unchecked';
    let breachCount = 0;
    if (onlineHit) {
      breachStatus = onlineHit.status;
      breachCount = onlineHit.count;
    }

    const isLeaked = breachStatus === 'found' || offlineLeak;
    const strength = evaluateStrength(pwd, m, isLeaked ? 'found' : breachStatus, facts, lang, analysisOpts);
    const hasContextLeak = facts.ctxMatches.length > 0;

    const dupCount = passwordCounts.get(pwd) || 1;
    if (dupCount > 1) reusedCount++;
    if (hasContextLeak) contextLeakCount++;

    const entry: VaultEntry = {
      id: `entry_${i}_${generateSecureHex(3)}`,
      title: raw.title,
      username: raw.username,
      password: pwd,
      url: raw.url,
      metrics: m,
      facts,
      strength,
      isLeaked,
      breachStatus: isLeaked ? 'found' : breachStatus,
      breachCount,
      hasContextLeak,
      duplicateGroupCount: dupCount
    };

    entries.push(entry);

    if (dupCount > 1) {
      if (!reusedGroups.has(pwd)) reusedGroups.set(pwd, []);
      reusedGroups.get(pwd)!.push(entry);
    }

    totalEntropy += m.entropy;

    if (strength.level <= 3) weakCount++;
    else if (strength.level <= 5) moderateCount++;
    else strongCount++;

    if (isLeaked) leakedCount++;
  }

  const total = entries.length;
  const avgEntropy = total > 0 ? Number((totalEntropy / total).toFixed(1)) : 0;

  let score = 0;
  if (total > 0) {
    const basePts = (strongCount * 100 + moderateCount * 60 + weakCount * 10) / total;
    const reusePenalty = Math.min(30, (reusedCount / total) * 40);
    const leakPenalty = Math.min(35, (leakedCount / total) * 50);
    const ctxPenalty = Math.min(10, (contextLeakCount / total) * 15);
    score = Math.max(0, Math.min(100, Math.round(basePts - reusePenalty - leakPenalty - ctxPenalty)));
  }

  let grade: VaultAuditReport['grade'] = 'F';
  if (score >= 95) grade = 'A+';
  else if (score >= 85) grade = 'A';
  else if (score >= 70) grade = 'B';
  else if (score >= 50) grade = 'C';
  else if (score >= 35) grade = 'D';
  else grade = 'F';

  return {
    totalItems: total,
    averageEntropy: avgEntropy,
    overallScorePercent: score,
    grade,
    weakCount,
    moderateCount,
    strongCount,
    reusedCount,
    reusedGroups,
    leakedCount,
    contextLeakCount,
    entries
  };
}

/**
 * Performs deduplicated, concurrency-limited k-Anonymity HIBP range scan across all unique vault passwords.
 */
export async function scanVaultWithHibp(
  entries: RawVaultEntry[],
  opts?: {
    signal?: AbortSignal;
    concurrency?: number;
    onProgress?: (checked: number, total: number) => void;
  }
): Promise<Map<string, { status: BreachStatus; count: number }>> {
  const uniquePwds = Array.from(new Set(entries.map(e => e.password).filter(Boolean)));
  const results = new Map<string, { status: BreachStatus; count: number }>();
  const concurrency = Math.max(1, Math.min(6, opts?.concurrency ?? 4));
  let idx = 0;
  let completed = 0;

  const worker = async () => {
    while (idx < uniquePwds.length) {
      if (opts?.signal?.aborted) break;
      const myIdx = idx++;
      const pwd = uniquePwds[myIdx];
      const res = await checkHibpBreach(pwd, { signal: opts?.signal });
      results.set(pwd, { status: res.status, count: res.count });
      completed++;
      opts?.onProgress?.(completed, uniquePwds.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, uniquePwds.length) }, () => worker()));
  return results;
}

export function exportVaultReportCSV(report: VaultAuditReport, includePlaintext = false): string {
  const headers = ['Title', 'Username', 'URL', 'Length', 'Entropy (bits)', 'Level', 'Status', 'Context Leak', 'Reused Count', 'Password'];
  const rows: string[] = [headers.join(',')];

  for (const e of report.entries) {
    const status = e.isLeaked
      ? 'COMPROMISED/LEAKED'
      : e.duplicateGroupCount > 1
      ? 'REUSED'
      : e.strength.level >= 6
      ? 'STRONG'
      : e.strength.level <= 3
      ? 'WEAK'
      : 'FAIR';
    const maskedOrReal = includePlaintext ? e.password : '•'.repeat(strLen(e.password));

    rows.push([
      escapeCSV(e.title),
      escapeCSV(e.username),
      escapeCSV(e.url || ''),
      escapeCSV(e.metrics.length),
      escapeCSV(e.metrics.entropy),
      escapeCSV(`L${e.strength.level}`),
      escapeCSV(status),
      escapeCSV(e.hasContextLeak ? 'YES' : 'NO'),
      escapeCSV(e.duplicateGroupCount > 1 ? e.duplicateGroupCount : 1),
      escapeCSV(maskedOrReal)
    ].join(','));
  }

  return rows.join('\r\n');
}

/**
 * Exports remediated vault entries in standard Bitwarden-compatible CSV format for direct re-import.
 */
export function exportPatchedVaultCSV(entries: RawVaultEntry[]): string {
  const headers = ['name', 'login_username', 'login_password', 'login_uri'];
  const rows = [headers.join(',')];
  for (const e of entries) {
    rows.push([
      escapeCSV(e.title),
      escapeCSV(e.username),
      escapeCSV(e.password),
      escapeCSV(e.url || '')
    ].join(','));
  }
  return rows.join('\r\n');
}
