import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { ALL_ACHIEVEMENTS } from '../achievements/achievements.ts';
import { generateBoosters } from '../analyzers/booster.ts';
import { analyzeNaturalLanguage, markovBitsPerChar } from '../analyzers/markov.ts';
import {
  detectHomoglyphs,
  detectPassphrase,
  isLeetOfCommon,
  repeatedBlock,
  setContextTokens,
  splitByDict
} from '../analyzers/patterns.ts';
import { getSarcasmComment } from '../analyzers/sarcasm.ts';
import {
  analyzeCharacters,
  analyzePasswordCore,
  buildFacts,
  checkCompliance,
  computeMetrics,
  computeNextRankAdvice,
  computePopularity,
  evaluateRequirements,
  evaluateServicePolicies,
  evaluateStrength,
  evaluateVulnerabilities
} from '../analyzers/strength.ts';
import { bruteforceLogGuesses, estimate } from '../analyzers/zxcvbnLite.ts';
import { createCompactBloomFilter, getKnownLeakCount, isOfflineLeaked } from '../bloom/bloom.ts';
import {
  encodeUtf8,
  escapeCSV,
  escapeHtml,
  fastFingerprint,
  generatePassword,
  generatePin,
  generatePronounceablePassword,
  isTrivialPin,
  secureRandom,
  sha1,
  sha1Pure,
  sha256,
  sha256Pure,
  strLen,
  toGraphemes
} from '../crypto/crypto.ts';
import { dictionaries, tr, type TranslationKey } from '../../i18n/translations.ts';
import { executeLiveAssertion, generateLivePasskey } from '../../passkeys/passkeySimulator.ts';
import { formatSimCo2, formatSimCost, formatSimEnergy, simulateAttacks } from '../../simulator/attackSimulator.ts';
import {
  auditVault,
  exportPatchedVaultCSV,
  exportVaultReportCSV,
  parseRawVaultData
} from '../../vault/vaultAudit.ts';
import { analyzerWorkerClient } from '../../worker/analyzerClient.ts';

describe('VaultCheck v36 Core Cryptographic & Analytical Engine', () => {
  it('1. Immutability Invariant: evaluateStrength never mutates input MetricsResult', () => {
    const pwd = 'correct-horse-battery-staple';
    const m = computeMetrics(pwd);
    const frozenMetrics = Object.freeze({ ...m, zxBreakdown: [...m.zxBreakdown] });
    const facts = buildFacts(pwd);

    assert.doesNotThrow(() => {
      const s = evaluateStrength(pwd, frozenMetrics, 'clean', facts, 'ru');
      assert.ok(s.level >= 5, `Expected passphrase level >= 5, got L${s.level}`);
    });
    assert.equal(m.entropy, frozenMetrics.entropy);
  });

  it('2. Determinism Invariant: computeMetrics, buildFacts, evaluateStrength, and simulateAttacks are 100% deterministic', () => {
    const sample = 'K9#mQ2$vL8*wP4!xZ7';
    const baseMetrics = computeMetrics(sample);
    const baseFacts = buildFacts(sample);
    const baseStrength = evaluateStrength(sample, baseMetrics, 'clean', baseFacts, 'en');
    const baseSim = simulateAttacks(sample, baseMetrics.entropy, 'argon2id');

    for (let i = 0; i < 50; i++) {
      const m = computeMetrics(sample);
      const f = buildFacts(sample);
      const s = evaluateStrength(sample, m, 'clean', f, 'en');
      const sim = simulateAttacks(sample, m.entropy, 'argon2id');

      assert.equal(m.entropy, baseMetrics.entropy);
      assert.equal(s.level, baseStrength.level);
      assert.equal(sim.fastestVector.timeSeconds, baseSim.fastestVector.timeSeconds);
      assert.equal(sim.fastestVector.costUsd, baseSim.fastestVector.costUsd);
    }
  });

  it('3. Canonical Passwords & Linguistic Pattern Detection (Leet, Layout Shift, Translit, Passphrase)', () => {
    setContextTokens('');

    // Top-100 leak
    const m1 = computeMetrics('123456');
    const f1 = buildFacts('123456');
    const s1 = evaluateStrength('123456', m1, 'found', f1, 'ru');
    assert.equal(s1.level, 1);
    assert.ok(m1.entropy <= 4);

    // L33t substitution
    const mLeet = computeMetrics('P@ssw0rd');
    const fLeet = buildFacts('P@ssw0rd');
    const sLeet = evaluateStrength('P@ssw0rd', mLeet, 'unchecked', fLeet, 'en');
    assert.equal(fLeet.isLeet, true);
    assert.ok(sLeet.level <= 3);

    // Wrong keyboard layout ('ghbdtn' -> 'привет')
    const fLayout = buildFacts('ghbdtn');
    const mLayout = computeMetrics('ghbdtn');
    const sLayout = evaluateStrength('ghbdtn', mLayout, 'unchecked', fLayout, 'ru');
    assert.ok(Boolean(fLayout.wrongLayout));
    assert.ok(sLayout.level <= 2);

    // Transliterated Russian ('privet' -> 'привет')
    const fTranslit = buildFacts('privet');
    const mTranslit = computeMetrics('privet');
    const sTranslit = evaluateStrength('privet', mTranslit, 'unchecked', fTranslit, 'ru');
    assert.equal(fTranslit.isTranslit, true);
    assert.ok(sTranslit.level <= 2);

    // XKCD 936 Diceware Passphrase
    const phrase = 'correct-horse-battery-staple-42!';
    const mPhrase = computeMetrics(phrase);
    const fPhrase = buildFacts(phrase);
    const sPhrase = evaluateStrength(phrase, mPhrase, 'clean', fPhrase, 'en');
    assert.equal(fPhrase.phraseInfo.isPass, true);
    assert.ok(mPhrase.entropy >= 45, `Expected passphrase entropy >= 45, got ${mPhrase.entropy}`);
    assert.ok(sPhrase.level >= 5, `Expected passphrase level >= 5, got L${sPhrase.level}`);
  });

  it('4. Personal Context Matching (Direct, Translit, Layout-Shifted) & Pure Context Isolation', () => {
    setContextTokens('ivan, github, 1995');

    const pwdDirect = 'Ivan_Github_99!';
    const mDirect = computeMetrics(pwdDirect);
    const fDirect = buildFacts(pwdDirect);
    const sDirect = evaluateStrength(pwdDirect, mDirect, 'clean', fDirect, 'ru');

    assert.ok(fDirect.ctxMatches.length > 0, 'Should detect personal context tokens');
    assert.ok(sDirect.level <= 2, 'Passwords with personal context must be capped at L2');

    // Explicit empty context MUST isolate from global context!
    const fIsolated = buildFacts(pwdDirect, { context: '' });
    assert.equal(fIsolated.ctxMatches.length, 0, 'Explicit empty context must not inherit global tokens');

    // Explicit context MUST also cap Diceware passphrases at L2!
    const phraseWithCtx = 'ivan-github-rocket-compass';
    const mPhraseCtx = computeMetrics(phraseWithCtx, null, { context: 'ivan, github' });
    const fPhraseCtx = buildFacts(phraseWithCtx, { context: 'ivan, github' });
    const sPhraseCtx = evaluateStrength(phraseWithCtx, mPhraseCtx, 'clean', fPhraseCtx, 'en', { context: 'ivan, github' });
    assert.ok(fPhraseCtx.ctxMatches.length > 0);
    assert.ok(sPhraseCtx.level <= 2, `Passphrase containing personal context must be capped at L2, got L${sPhraseCtx.level}`);

    setContextTokens('');
  });

  it('5. DP Dictionary Splitting (splitByDict) for glued words', () => {
    const glued = 'correcthorsebatterystaple';
    const words = splitByDict(glued);
    assert.ok(Array.isArray(words), 'Expected glued dictionary words to be split');
    assert.ok((words?.length ?? 0) >= 3);
  });

  it('6. Bloom Filter & Curated Breach Accuracy (0% False Positives on 500 Random CSPRNG Secrets)', () => {
    assert.ok(getKnownLeakCount('123456') > 1_000_000);
    assert.ok(getKnownLeakCount('password') > 1_000_000);
    assert.equal(isOfflineLeaked('123456', 3.3), true);
    assert.equal(isOfflineLeaked('P@$$w0rd2024!', 35), true);

    // Verify 0% false positives on 500 random CSPRNG passwords of lengths 8..24
    for (let i = 0; i < 500; i++) {
      const len = 8 + (i % 17);
      const strong = generatePassword(len, {
        upper: true,
        lower: true,
        numbers: true,
        symbols: true,
        excludeSimilar: true
      })!;
      const m = computeMetrics(strong, null, { context: '' });
      assert.equal(isOfflineLeaked(strong, m.entropy), false, `False positive offline leak on random ${len}-char password: ${strong}`);
    }
  });

  it('7. Password Booster Recipes: Guaranteed Gold/Legend, Toxic Root Replacement & Context Exclusion', () => {
    // Leaked root ('123456') should NOT be preserved in Recipe #2
    for (const testLang of ['ru', 'en'] as const) {
      const fWeak = buildFacts('123456', { context: '' });
      const boostersWeak = generateBoosters('123456', fWeak, testLang, { context: '' });

      assert.equal(boostersWeak.length, 3);
      for (const b of boostersWeak) {
        assert.ok(b.newLevel >= 6, `[${testLang}] Booster "${b.titleEn}" produced L${b.newLevel} (< L6 Gold)`);
        assert.ok(b.newEntropy >= 58, `[${testLang}] Booster "${b.titleEn}" produced entropy ${b.newEntropy} (< 58 bits)`);
      }
      assert.ok(!boostersWeak[1].boostedPassword.includes('123456'), 'Recipe #2 must replace leaked root 123456');
      assert.equal(boostersWeak[2].newLevel, 7, 'Recipe #3 CSPRNG must always reach L7 Legend');
    }

    // Non-leaked custom root ('X7q9M2k') SHOULD be preserved in Recipe #2
    const fCustom = buildFacts('X7q9M2k', { context: '' });
    const boostersCustom = generateBoosters('X7q9M2k', fCustom, 'en', { context: '' });
    assert.ok(boostersCustom[1].boostedPassword.includes('X7q9M2k'), 'Recipe #2 should preserve non-leaked custom root');
  });

  it('8. Attack Simulator KDF Profiles: Salt defeats Rainbow Tables, Argon2id slows GPU/ASIC/Grover', () => {
    const pwd = 'password123';
    const m = computeMetrics(pwd);

    const simMd5 = simulateAttacks(pwd, m.entropy, 'raw_md5');
    const rainbowMd5 = simMd5.vectors.find(v => v.id === 'rainbow')!;
    assert.equal(rainbowMd5.isEffective, true);
    assert.equal(rainbowMd5.statusReason, 'cracked');
    assert.ok(rainbowMd5.timeSeconds < 0.01);

    const simArgon = simulateAttacks(pwd, m.entropy, 'argon2id');
    const rainbowArgon = simArgon.vectors.find(v => v.id === 'rainbow')!;
    assert.equal(rainbowArgon.isEffective, false);
    assert.equal(rainbowArgon.statusReason, 'salt_defeated');
    assert.equal(rainbowArgon.timeSeconds, Infinity);

    const gpuMd5 = simMd5.vectors.find(v => v.id === 'gpu_farm')!;
    const gpuArgon = simArgon.vectors.find(v => v.id === 'gpu_farm')!;
    assert.ok(gpuArgon.timeSeconds > gpuMd5.timeSeconds * 1e6, 'Argon2id must slow down GPU brute-force by >1,000,000x');

    // Grover on Argon2id must be significantly slower than Grover on raw MD5 even for leaked passwords
    const groverMd5 = simMd5.vectors.find(v => v.id === 'grover_quantum')!;
    const groverArgon = simArgon.vectors.find(v => v.id === 'grover_quantum')!;
    assert.ok(groverArgon.timeSeconds > groverMd5.timeSeconds * 1000, 'Grover oracle must scale with KDF cost');

    // Extreme-magnitude energy/cost/CO2 formatters must NEVER leak raw scientific float notation (e.g. "7.809e+25M")
    assert.equal(formatSimEnergy(0.0001), '< 0.001 kWh');
    assert.equal(formatSimEnergy(7.80954677e31), '> 10^31 kWh');
    assert.equal(formatSimEnergy(Infinity), '∞');
    assert.equal(formatSimCost(0.001), '< $0.01');
    assert.equal(formatSimCost(1.5133166e32), '> $10^32');
    assert.equal(formatSimCo2(3.1238187e31), '> 10^28 t');
    assert.ok(!formatSimEnergy(1e29).includes('e+'), 'Energy formatter must not emit raw JS e+ notation');
    assert.ok(!formatSimCost(1e29).includes('e+'), 'Cost formatter must not emit raw JS e+ notation');
    assert.ok(!formatSimCo2(1e29).includes('e+'), 'CO2 formatter must not emit raw JS e+ notation');
  });

  it('9. Unicode Grapheme Clusters, Surrogate Safety & CSV Injection Protection (CWE-1236)', () => {
    const familyEmoji = '👨‍👩‍👧‍👦';
    assert.equal(strLen(familyEmoji), 1, 'ZWJ family emoji must count as 1 grapheme cluster');
    assert.equal(toGraphemes('A👨‍👩‍👧‍👦B').length, 3);

    // Surrogate boundary stress test (no split surrogate pairs)
    const manyEmojis = '🔐'.repeat(600);
    const sliced = toGraphemes(manyEmojis, 256);
    assert.equal(sliced.length, 256);
    assert.ok(sliced.every(g => g === '🔐'), 'No surrogate pair may be corrupted at slice boundary');

    // CSV formula injection escaping (including tabs)
    const payload = '=cmd|\' /C calc\'!A0';
    const escaped = escapeCSV(payload);
    assert.ok(escaped.startsWith('"\'=cmd'), `Expected CSV formula to be prefixed with "'", got ${escaped}`);
    assert.ok(escapeCSV('a\tb').startsWith('"'), 'Internal tab must be quoted in CSV');
    assert.equal(escapeHtml('<script>"\'&</script>'), '&lt;script&gt;&quot;&#39;&amp;&lt;/script&gt;');
  });

  it('10. Extended Analytical Helpers & 10-Service Compatibility Matrix', () => {
    const legendPwd = 'K9#mQ2$vL8*wP4!xZ7&rB5';
    const m = computeMetrics(legendPwd, null, { context: '' });
    const f = buildFacts(legendPwd, { context: '' });
    const s = evaluateStrength(legendPwd, m, 'clean', f, 'ru', { context: '' });

    assert.equal(s.level, 7);

    const pop = computePopularity(legendPwd, 'clean', true, m, f, 'ru');
    assert.equal(pop.level, 1);

    const next = computeNextRankAdvice(s, m, 'ru');
    assert.equal(next.isMax, true);

    const chars = analyzeCharacters(legendPwd, 'ru');
    assert.equal(chars.length, 22);

    const reqs = evaluateRequirements(legendPwd, f, 'ru');
    assert.ok(reqs.every(r => r.ok));

    const vulns = evaluateVulnerabilities(legendPwd, m, 'clean', f, 'ru');
    assert.equal(vulns.length, 0);

    const comp = checkCompliance(legendPwd, m, false, false, f);
    assert.deepEqual(comp, { nist: true, pci: true, owasp: true });

    const services = evaluateServicePolicies(legendPwd, m, false, f);
    assert.equal(services.length, 10);
    assert.ok(services.every(sp => sp.passed), '22-char CSPRNG password must pass all 10 service policies');
  });

  it('11. Vault Batch Audit, RFC 4180 Multiline CSV, KeePass XML & Per-Entry Context Detection', () => {
    const pin = generatePin(6, true);
    assert.equal(pin.length, 6);
    assert.match(pin, /^\d{6}$/);
    assert.equal(isTrivialPin(pin), false);

    // Multiline quoted CSV with BOM + entry whose password embeds its own username/site
    const rawCsv = `\uFEFFname,login_username,login_password,login_uri,notes
Site A,user1,123456,https://a.com,"Line 1
Line 2 with ""quotes"""
Site B,user1,123456,https://b.com,"Normal note"
GitHub Corp,alex_dev,AlexDev_GitHub99!,https://github.com,"Note"
Site C,user1,K9#mQ2$vL8*wP4!xZ7,https://c.com,""`;
    const parsed = parseRawVaultData(rawCsv);
    assert.equal(parsed.length, 4, `Expected 4 entries from multiline CSV, got ${parsed.length}`);

    const report = auditVault(parsed, 'en');
    assert.equal(report.totalItems, 4);
    assert.equal(report.reusedCount, 2);
    assert.equal(report.leakedCount, 2);
    assert.ok(report.contextLeakCount >= 1, 'Vault audit must detect entry password containing its own username/service');

    const csvOut = exportVaultReportCSV(report, false);
    assert.ok(!csvOut.includes('K9#mQ2$vL8*wP4!xZ7'), 'Masked CSV export must not leak plaintext passwords');

    const patchedCsv = exportPatchedVaultCSV(parsed);
    assert.ok(patchedCsv.startsWith('name,login_username,login_password,login_uri'));

    // KeePass XML support
    const xml = `<?xml version="1.0"?><KeePassFile><Root><Group><Entry><String><Key>Title</Key><Value>Bank</Value></String><String><Key>UserName</Key><Value>bob</Value></String><String><Key>Password</Key><Value>K9#mQ2$vL8*wP4!xZ7</Value></String></Entry></Group></Root></KeePassFile>`;
    const xmlParsed = parseRawVaultData(xml);
    assert.equal(xmlParsed.length, 1);
    assert.equal(xmlParsed[0].title, 'Bank');
  });

  it('12. ReDoS & Long Input Performance Invariant (< 60ms on 10,000 chars) + Accurate Long Repeat Entropy', () => {
    const longInput = 'aB3$'.repeat(2500); // 10,000 chars
    const t0 = performance.now();
    const isRep = repeatedBlock(longInput);
    const m = computeMetrics(longInput, null, { context: '' });
    const f = buildFacts(longInput, { context: '' });
    const s = evaluateStrength(longInput, m, 'unchecked', f, 'ru', { context: '' });
    const elapsed = performance.now() - t0;

    assert.equal(isRep, true, '10,000-char repeating block must be detected without ReDoS');
    assert.equal(m.length, 256, 'computeMetrics must cap input at 256 graphemes for DoS protection');
    assert.ok(m.entropy < 40, `Repeated 4-char block must have low entropy (< 40 bits), NOT 1000+ bits! Got ${m.entropy}`);
    assert.equal(s.level, 2, 'Repeating block password must be capped at L2');
    assert.ok(elapsed < 60, `Expected 10,000-char analysis in < 60ms, took ${elapsed.toFixed(1)}ms`);
  });

  it('13. Exact DP Mathematical Consistency: total entropy === sum(breakdown[].logGuesses) across ALL input classes', () => {
    const samples = [
      'aA1!',
      'Tr0ub4dor&3',
      'P@$$w0rd2024!',
      'K9#mQ2$vL8*wP4!xZ7&n',
      '👨‍👩‍👧‍👦qwerty123',
      'X9password!Z',
      'aB3$'.repeat(40),
      'привет2024!K9#m'
    ];
    for (const p of samples) {
      const est = estimate(p, { context: '' });
      const sumBrk = est.breakdown.reduce((acc, b) => acc + b.logGuesses, 0);
      const tolerance = Math.max(0.3, est.breakdown.length * 0.1);
      assert.ok(
        Math.abs(est.entropy - sumBrk) <= tolerance,
        `Entropy mismatch on "${p.slice(0, 20)}": entropy=${est.entropy} vs sum(breakdown)=${sumBrk.toFixed(1)}`
      );
    }
    // Single ZWJ emoji must cost ~7.6 bits, NOT 53.5 bits (7x inflation bug fix!)
    const emojiEst = estimate('👨‍👩‍👧‍👦', { context: '' });
    assert.ok(emojiEst.entropy < 10, `Single ZWJ emoji should be ~7.6 bits, got ${emojiEst.entropy}`);
  });

  it('14. Bruteforce Monotonicity Property-Based Test (appending any grapheme never drops bruteforce entropy)', () => {
    const alphabet = ['a', 'Z', '7', '!', 'я', 'Ж', ' ', '🔐'];
    let cur: string[] = [];
    let prevBits = 0;
    for (let step = 0; step < 64; step++) {
      const nextCh = alphabet[secureRandom(alphabet.length)];
      cur.push(nextCh);
      const bits = bruteforceLogGuesses(cur, 0, cur.length);
      assert.ok(bits >= prevBits - 1e-9, `Non-monotonic bruteforce drop at step ${step}: ${prevBits} -> ${bits}`);
      prevBits = bits;
    }
  });

  it('15. Multi-Mapping L33t Detection (h3110, c0ff33, 123P@ssw0rd, P@$$w0rd2024!, 1oveyou)', () => {
    for (const leet of ['P@ssw0rd', 'P@$$w0rd2024!', 'h3110', 'c0ff33', '123P@ssw0rd', '1oveyou', 'm0nk3y99']) {
      assert.equal(isLeetOfCommon(leet), true, `Expected "${leet}" to be detected as l33t`);
    }
    assert.equal(isLeetOfCommon('K9#mQ2$vL8*wP4!xZ7'), false);
  });

  it('16. Markov Natural-Language Detection (Name + 5-char suffix like Alexandr2024!) & Low Random FPR', () => {
    const alex = analyzeNaturalLanguage('Alexandr2024!');
    assert.equal(alex.isNatural, true, 'Alexandr2024! must be flagged as natural-language + trivial suffix');
    assert.equal(alex.isPure, false);

    const pure = analyzeNaturalLanguage('aleksandr');
    assert.equal(pure.isNatural, true);
    assert.equal(pure.isPure, true);

    const mAlex = computeMetrics('Alexandr2024!', null, { context: '' });
    const fAlex = buildFacts('Alexandr2024!', { context: '' });
    const sAlex = evaluateStrength('Alexandr2024!', mAlex, 'unchecked', fAlex, 'ru', { context: '' });
    assert.ok(sAlex.level <= 3, `Alexandr2024! must be capped <= L3, got L${sAlex.level}`);

    // Verify random Latin strings have low Markov FPR (< 3% on 400 samples)
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    let fp = 0;
    for (let i = 0; i < 400; i++) {
      let s = '';
      for (let k = 0; k < 10; k++) s += letters[secureRandom(26)];
      const bpc = markovBitsPerChar(s)!;
      if (bpc < 4.4) fp++;
    }
    assert.ok(fp / 400 < 0.03, `Markov random FPR too high: ${fp}/400`);
  });

  it('17. No Cap-Shadowing Bug: repeatedBlock (L2) is NEVER bypassed by hasSequential/dominantKeyboard', () => {
    const pwd = 'abcX9$abcX9$abcX9$'; // length 18, repeatedBlock=true, hasSequential=true ('abc')
    const m = computeMetrics(pwd, null, { context: '' });
    const f = buildFacts(pwd, { context: '' });
    const s = evaluateStrength(pwd, m, 'unchecked', f, 'en', { context: '' });
    assert.equal(f.repeatedBlock, true);
    assert.ok(s.level <= 2, `Repeated block with incidental 'abc' must be capped at L2, got L${s.level}`);
  });

  it('18. Grapheme-Safe Keyboard & Sequence Detection After Multi-Code-Unit Emojis', () => {
    const pwd = '👨‍👩‍👧‍👦qwerty123';
    const f = buildFacts(pwd, { context: '' });
    assert.equal(f.dominantKeyboard, true, 'Keyboard walk after ZWJ emoji must still be detected as dominant');
    const s = evaluateStrength(pwd, computeMetrics(pwd, null, { context: '' }), 'unchecked', f, 'en', { context: '' });
    assert.ok(s.level <= 3);
  });

  it('19. Homoglyph Confusables & Invisible Zero-Width Unicode Character Detection', () => {
    const invisible = detectHomoglyphs('MySecret\u200BPass99!');
    assert.equal(invisible.hasInvisibleChars, true);
    assert.equal(invisible.invisibleCount, 1);

    // Cyrillic 'а' (U+0430) mixed into Latin 'password'
    const mixed = detectHomoglyphs('p\u0430sswordStrong9!');
    assert.equal(mixed.hasMixedScriptConfusables, true);

    const clean = detectHomoglyphs('K9#mQ2$vL8*wP4!xZ7');
    assert.equal(clean.hasInvisibleChars, false);
    assert.equal(clean.hasMixedScriptConfusables, false);
  });

  it('20. FIPS 180-4 Pure-JS SHA-1 & SHA-256 Exact Match Against Node Native OpenSSL + Async WebCrypto', async () => {
    const vectors = [
      '',
      'abc',
      'password',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'a'.repeat(128),
      'пароль123🔐👨‍👩‍👧‍👦',
      'The quick brown fox jumps over the lazy dog'
    ];
    for (const v of vectors) {
      const expSha1 = crypto.createHash('sha1').update(v).digest('hex').toUpperCase();
      const expSha256 = crypto.createHash('sha256').update(v).digest('hex');
      assert.equal(sha1Pure(v), expSha1, `sha1Pure mismatch for len ${v.length}`);
      assert.equal(sha256Pure(v), expSha256, `sha256Pure mismatch for len ${v.length}`);
      assert.equal(await sha1(v), expSha1);
      assert.equal(await sha256(v), expSha256);
    }

    // Unpaired surrogate must not crash encodeUtf8
    const loneSurrogate = encodeUtf8('A\uD800B');
    assert.ok(loneSurrogate.length >= 3);
  });

  it('21. CSPRNG secureRandom Bounds, 53-Bit Safety (No Infinite Loop > 2^32) & Trivial PIN Rejection', () => {
    assert.equal(secureRandom(1), 0);
    assert.throws(() => secureRandom(0), RangeError);
    assert.throws(() => secureRandom(-5), RangeError);

    // Verify max > 2^32 terminates immediately without hanging!
    const bigMax = 0x100000000 * 100; // 100 * 2^32
    for (let i = 0; i < 20; i++) {
      const v = secureRandom(bigMax);
      assert.ok(v >= 0 && v < bigMax && Number.isSafeInteger(v));
    }

    // Trivial PIN patterns rejected
    for (const bad of ['1234', '111111', '121212', '112233', '123321', '2580', '1995', '890123']) {
      assert.equal(isTrivialPin(bad), true, `Expected PIN "${bad}" to be flagged as trivial`);
    }
    assert.equal(isTrivialPin('749216'), false);

    // Pronounceable generator produces strong password
    const pron = generatePronounceablePassword(5, '-');
    assert.ok(pron.length >= 18);
  });

  it('22. Stage 2 Bloom Filter Mathematical Accuracy (FPR < 0.01% over 10,000 random strings, 0% FN)', () => {
    const bf = createCompactBloomFilter(131072, 11);
    const inserted: string[] = [];
    for (let i = 0; i < 3500; i++) {
      const item = `leaked_word_${i}_pass`;
      inserted.push(item);
      bf.add(item);
    }

    // 0% false negatives
    for (const item of inserted) {
      assert.equal(bf.has(item), true, `False negative in Bloom filter for ${item}`);
    }

    // Serialization round-trip
    const b64 = bf.toBase64();
    const bf2 = createCompactBloomFilter(131072, 11);
    bf2.init(b64);
    assert.equal(bf2.has(inserted[0]), true);
    assert.equal(bf2.has(inserted[3499]), true);

    // Empirical FPR over 10,000 unseen random strings must be < 0.01% (<= 1 hit)
    let fp = 0;
    for (let i = 0; i < 10000; i++) {
      const unseen = 'unseen_' + crypto.randomBytes(8).toString('hex');
      if (bf2.has(unseen)) fp++;
    }
    assert.ok(fp / 10000 < 0.0001, `Bloom FPR ${(fp / 100).toFixed(4)}% exceeded 0.01% threshold (fp=${fp})`);
  });

  it('23. Passphrase Anti-Gaming: common-password chains rejected & script detection accurate', () => {
    const fakePhrase = detectPassphrase('password-admin-qwerty-dragon');
    assert.equal(fakePhrase.isPass, false, 'Chain of top-100 leaked words must NOT be scored as a strong Diceware passphrase');

    const ruPhrase = detectPassphrase('солнце-ракета-компас-океан-99!');
    assert.equal(ruPhrase.isPass, true);
    assert.equal(ruPhrase.lang, 'ru');
    assert.equal(ruPhrase.wordCount, 4);
  });

  it('24. NextRankAdvice Does Not Falsely Cite Non-Limiting Length Reason', () => {
    // 20 chars (lengthLevel=7), capped at L3 by dominantKeyboard -> capHint should NOT blame length!
    const pwd = 'qwertyuiopasdfghjkl!';
    const m = computeMetrics(pwd, null, { context: '' });
    const f = buildFacts(pwd, { context: '' });
    const s = evaluateStrength(pwd, m, 'unchecked', f, 'en', { context: '' });
    const next = computeNextRankAdvice(s, m, 'en');
    if (next.capHint) {
      assert.ok(!next.capHint.includes('By length:'), `capHint should not cite non-limiting length: ${next.capHint}`);
    }
  });

  it('25. Real Web Crypto ECDSA P-256 Passkey Sandbox: Origin Binding & Phishing Rejection', async () => {
    const cred = await generateLivePasskey('vaultcheck.app');
    assert.ok(cred !== null, 'ECDSA P-256 keygen must succeed in Node 26 / Web Crypto');

    // Legitimate origin succeeds cryptographically
    const ok = await executeLiveAssertion(cred!, 'https://vaultcheck.app');
    assert.equal(ok.originMatches, true);
    assert.equal(ok.verified, true);
    assert.ok(Boolean(ok.signatureHex && ok.signatureHex.length >= 64));
    assert.equal(ok.signCount, 1);

    // Lookalike phishing domain is rejected BEFORE signing
    const phish = await executeLiveAssertion(cred!, 'https://vau1tcheck.app');
    assert.equal(phish.originMatches, false);
    assert.equal(phish.verified, false);
    assert.equal(phish.signatureHex, null);
    assert.equal(phish.signCount, 1, 'signCount must not increment on blocked phishing attempt');
  });

  it('26. Worker Client Fallback, Sarcasm, Achievements & Full Runtime i18n Symmetry', async () => {
    const outcome = await analyzerWorkerClient.analyzeAsync('K9#mQ2$vL8*wP4!xZ7&n', '');
    assert.equal(outcome.bundle.metrics.length, 20);
    assert.ok(outcome.bundle.metrics.entropy >= 100);

    const coreBundle = analyzePasswordCore('Tr0ub4dor&3', { context: '' });
    assert.ok(getSarcasmComment('Tr0ub4dor&3', coreBundle.metrics, 4, coreBundle.facts, 'en').length > 10);
    assert.ok(getSarcasmComment('Tr0ub4dor&3', coreBundle.metrics, 4, coreBundle.facts, 'ru').length > 10);

    assert.ok(ALL_ACHIEVEMENTS.length >= 25);
    assert.equal(fastFingerprint('abc'), fastFingerprint('abc'));
    assert.notEqual(fastFingerprint('abc'), fastFingerprint('abd'));

    // Verify every single i18n key is non-empty in BOTH RU and EN
    const ruKeys = Object.keys(dictionaries.ru) as TranslationKey[];
    const enKeys = Object.keys(dictionaries.en) as TranslationKey[];
    assert.deepEqual(ruKeys.sort(), enKeys.sort());
    for (const k of ruKeys) {
      assert.ok(tr(k, 'ru').trim().length > 0, `Empty RU translation for ${k}`);
      assert.ok(tr(k, 'en').trim().length > 0, `Empty EN translation for ${k}`);
    }
  });
});
