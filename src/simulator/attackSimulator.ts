// Interactive Cryptographic Attack Simulator (v36 Engine)
// Models 5 distinct attack vectors with physically consistent salted/unsalted KDF scaling,
// customizable attacker rig hardware (GPU count, electricity cost), energy (kWh), cost (USD), and CO2 footprint.

import { isOfflineLeaked } from '../core/bloom/bloom.ts';
import { strLen } from '../core/crypto/crypto.ts';
import { commonPasswords } from '../core/analyzers/patterns.ts';
import { isVeryCommonPassword } from '../core/analyzers/strength.ts';

export type AttackVectorType = 'rainbow' | 'dictionary_rules' | 'gpu_farm' | 'asic_cluster' | 'grover_quantum';
export type SimHashProfile = 'raw_md5' | 'sha256' | 'pbkdf2' | 'bcrypt' | 'argon2id';

export interface SimHardwareConfig {
  /** Number of RTX 4090 GPUs in the attacking rig (default: 8). */
  gpuCount?: number;
  /** Electricity price in USD per kWh (default: 0.16). */
  electricityUsdPerKwh?: number;
}

export interface SimHashProfileMeta {
  id: SimHashProfile;
  labelRu: string;
  labelEn: string;
  descRu: string;
  descEn: string;
  isSalted: boolean;
  gpuSpeedMultiplier: number;
  asicSpeedMultiplier: number;
  quantumMultiplier: number;
}

export const SIM_HASH_PROFILES: Record<SimHashProfile, SimHashProfileMeta> = {
  raw_md5: {
    id: 'raw_md5',
    labelRu: 'MD5 / NTLM (без соли)',
    labelEn: 'MD5 / NTLM (unsalted)',
    descRu: 'Устаревший быстрый хеш без соли. Уязвим к радужным таблицам и максимальной скорости GPU/ASIC.',
    descEn: 'Legacy fast unsalted hash. Vulnerable to rainbow tables and peak GPU/ASIC throughput.',
    isSalted: false,
    gpuSpeedMultiplier: 1,
    asicSpeedMultiplier: 1,
    quantumMultiplier: 1
  },
  sha256: {
    id: 'sha256',
    labelRu: 'SHA-256 + Salt',
    labelEn: 'SHA-256 + Salt',
    descRu: 'Быстрый криптографический хеш с солью. Соль нейтрализует радужные таблицы, но ASIC/GPU остаются быстрыми.',
    descEn: 'Salted fast cryptographic digest. Salt defeats rainbow tables, but ASIC/GPU remain fast.',
    isSalted: true,
    gpuSpeedMultiplier: 0.35,
    asicSpeedMultiplier: 1,
    quantumMultiplier: 0.5
  },
  pbkdf2: {
    id: 'pbkdf2',
    labelRu: 'PBKDF2-SHA256 (600k итер.)',
    labelEn: 'PBKDF2-SHA256 (600k iter)',
    descRu: 'Стандарт OWASP/NIST с 600 000 итераций. Замедляет перебор на GPU и ASIC в ~500 000 раз.',
    descEn: 'OWASP/NIST standard with 600,000 iterations. Slows down GPU and ASIC cracking by ~500,000x.',
    isSalted: true,
    gpuSpeedMultiplier: 1 / 500000,
    asicSpeedMultiplier: 1 / 500000,
    quantumMultiplier: 1 / 600000
  },
  bcrypt: {
    id: 'bcrypt',
    labelRu: 'bcrypt (cost=12, 4 КБ)',
    labelEn: 'bcrypt (cost=12, 4 KB)',
    descRu: 'Cache-hard алгоритм Blowfish. Требует быстрой L1-памяти, лишая ASIC преимущества над GPU.',
    descEn: 'Cache-hard Blowfish KDF. Requires low-latency SRAM, neutralizing cheap ASIC advantages.',
    isSalted: true,
    gpuSpeedMultiplier: 1 / 3200000,
    asicSpeedMultiplier: 1 / 25000000,
    quantumMultiplier: 1 / 4096
  },
  argon2id: {
    id: 'argon2id',
    labelRu: 'Argon2id (64 МБ RAM, t=3)',
    labelEn: 'Argon2id (64 MB RAM, t=3)',
    descRu: 'Золотой стандарт memory-hard KDF. Требует 64 МБ оперативной памяти на каждую попытку, парализуя GPU/ASIC.',
    descEn: 'Gold-standard memory-hard KDF. Demands 64 MB RAM per hash, crippling parallel GPU/ASIC rigs.',
    isSalted: true,
    gpuSpeedMultiplier: 1 / 400000000,
    asicSpeedMultiplier: 1 / 2000000000,
    quantumMultiplier: 1 / 100000
  }
};

export interface AttackVectorResult {
  id: AttackVectorType;
  titleRu: string;
  titleEn: string;
  descRu: string;
  descEn: string;
  speedLabel: string;
  isEffective: boolean;
  statusReason: 'cracked' | 'salt_defeated' | 'exhausted' | 'budget_exceeded';
  timeSeconds: number;
  timeFormattedRu: string;
  timeFormattedEn: string;
  energyKwh: number;
  costUsd: number;
  co2Kg: number;
  difficultyRating: 'instant' | 'trivial' | 'medium' | 'hard' | 'impossible';
}

export interface SimulationSummary {
  passwordLength: number;
  entropy: number;
  isLeaked: boolean;
  hashProfile: SimHashProfile;
  gpuCount: number;
  electricityUsdPerKwh: number;
  fastestVector: AttackVectorResult;
  vectors: AttackVectorResult[];
}

export function formatSimTime(seconds: number, lang: 'ru' | 'en'): string {
  if (!isFinite(seconds) || seconds === Infinity) return '∞';
  const isEn = lang === 'en';
  if (seconds <= 0 || seconds < 1e-4) return isEn ? 'Instant (< 0.1 ms)' : 'Мгновенно (< 0.1 мс)';
  if (seconds < 1) return `${(seconds * 1000).toFixed(1)} ${isEn ? 'ms' : 'мс'}`;
  if (seconds < 60) return `${seconds.toFixed(1)} ${isEn ? 'sec' : 'с'}`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} ${isEn ? 'min' : 'мин'}`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} ${isEn ? 'hr' : 'ч'}`;
  if (seconds < 31557600) return `${(seconds / 86400).toFixed(1)} ${isEn ? 'days' : 'дней'}`;
  const years = seconds / 31557600;
  if (years < 1000) return `${years.toFixed(1)} ${isEn ? 'years' : 'лет'}`;
  if (years < 1e6) return `${(years / 1000).toFixed(1)} ${isEn ? 'thousand years' : 'тыс. лет'}`;
  if (years < 1e9) return `${(years / 1e6).toFixed(1)} ${isEn ? 'million years' : 'млн лет'}`;
  if (years < 1e12) return `${(years / 1e9).toFixed(1)} ${isEn ? 'billion years' : 'млрд лет'}`;
  return isEn ? 'Trillions of years' : 'Триллионы лет';
}

export function formatSimEnergy(kwh: number): string {
  if (!isFinite(kwh) || kwh < 0) return '∞';
  if (kwh < 0.001) return '< 0.001 kWh';
  if (kwh < 1e3) return `${kwh.toFixed(2)} kWh`;
  if (kwh < 1e6) return `${(kwh / 1e3).toFixed(1)} MWh`;
  if (kwh < 1e9) return `${(kwh / 1e6).toFixed(1)} GWh`;
  if (kwh < 1e12) return `${(kwh / 1e9).toFixed(1)} TWh`;
  if (kwh < 1e15) return `${(kwh / 1e12).toFixed(1)} PWh`;
  const exp = Math.floor(Math.log10(kwh));
  return `> 10^${exp} kWh`;
}

export function formatSimCost(usd: number): string {
  if (!isFinite(usd) || usd < 0) return '∞';
  if (usd < 0.01) return '< $0.01';
  if (usd < 1e3) return `$${usd.toFixed(2)}`;
  if (usd < 1e6) return `$${(usd / 1e3).toFixed(1)}K`;
  if (usd < 1e9) return `$${(usd / 1e6).toFixed(1)}M`;
  if (usd < 1e12) return `$${(usd / 1e9).toFixed(1)}B`;
  if (usd < 1e15) return `$${(usd / 1e12).toFixed(1)}T`;
  const exp = Math.floor(Math.log10(usd));
  return `> $10^${exp}`;
}

export function formatSimCo2(kg: number): string {
  if (!isFinite(kg) || kg < 0) return '∞';
  if (kg < 0.01) return '< 0.01 kg';
  if (kg < 1e3) return `${kg.toFixed(2)} kg`;
  if (kg < 1e6) return `${(kg / 1e3).toFixed(1)} t`;
  if (kg < 1e9) return `${(kg / 1e6).toFixed(1)} kt`;
  if (kg < 1e12) return `${(kg / 1e9).toFixed(1)} Mt`;
  if (kg < 1e15) return `${(kg / 1e12).toFixed(1)} Gt`;
  const exp = Math.floor(Math.log10(kg / 1000));
  return `> 10^${exp} t`;
}

function formatHashRate(rate: number): string {
  if (rate >= 1e12) return `${(rate / 1e12).toFixed(2).replace(/\.00$/, '')} TH/s`;
  if (rate >= 1e9) return `${(rate / 1e9).toFixed(1).replace(/\.0$/, '')} GH/s`;
  if (rate >= 1e6) return `${(rate / 1e6).toFixed(1).replace(/\.0$/, '')} MH/s`;
  if (rate >= 1e3) return `${(rate / 1e3).toFixed(1).replace(/\.0$/, '')} kH/s`;
  if (rate >= 1) return `${Math.round(rate)} H/s`;
  return `${rate.toFixed(2)} H/s`;
}

export function simulateAttacks(
  password: string,
  entropy: number,
  hashProfile: SimHashProfile = 'raw_md5',
  hardware?: SimHardwareConfig
): SimulationSummary {
  const gpuCount = Math.max(1, Math.min(1024, Math.round(hardware?.gpuCount ?? 8)));
  const elecRate = Math.max(0.01, Math.min(2.0, hardware?.electricityUsdPerKwh ?? 0.16));

  const isLeaked =
    isVeryCommonPassword(password) ||
    commonPasswords.has(password.toLowerCase()) ||
    isOfflineLeaked(password, entropy);

  const prof = SIM_HASH_PROFILES[hashProfile] || SIM_HASH_PROFILES.raw_md5;
  const vectors: AttackVectorResult[] = [];
  const FIVE_YEARS = 31557600 * 5;

  // 1. Rainbow Table / Precomputed Breach Index Lookup
  const rainbowEffective = !prof.isSalted && (isLeaked || entropy < 28);
  const rainbowTime = rainbowEffective ? (isLeaked ? 0.0002 : 0.04) : Infinity;
  vectors.push({
    id: 'rainbow',
    titleRu: 'Поиск по радужным таблицам и индексам утечек',
    titleEn: 'Rainbow Table & Precomputed Leak Lookup',
    descRu: prof.isSalted
      ? 'Криптографическая соль полностью нейтрализует радужные таблицы (предвычисленные хеши неприменимы).'
      : 'Мгновенный O(1) поиск готового несолёного хеша в терабайтных таблицах утечек (RockYou, HIBP).',
    descEn: prof.isSalted
      ? 'Cryptographic salt completely neutralizes rainbow tables (precomputed hash chains cannot match).'
      : 'Instant O(1) precomputed hash index lookup across terabytes of unsalted breach dumps.',
    speedLabel: prof.isSalted ? 'Defeated by Salt' : 'O(1) memory lookup',
    isEffective: rainbowEffective,
    statusReason: rainbowEffective ? 'cracked' : (prof.isSalted ? 'salt_defeated' : 'exhausted'),
    timeSeconds: rainbowTime,
    timeFormattedRu: rainbowEffective ? formatSimTime(rainbowTime, 'ru') : (prof.isSalted ? 'Защищено солью (Salt)' : 'Не найден в таблицах'),
    timeFormattedEn: rainbowEffective ? formatSimTime(rainbowTime, 'en') : (prof.isSalted ? 'Neutralized by Salt' : 'Not in precomputed tables'),
    energyKwh: rainbowEffective ? 0.00001 : 0.0005,
    costUsd: rainbowEffective ? 0.0001 : 0.005,
    co2Kg: 0.000005,
    difficultyRating: rainbowEffective ? 'instant' : 'impossible'
  });

  // 2. Dictionary + Hashcat Rules (Hybrid)
  const dictSearchSpace = 5e10;
  const baseDictSpeed = 5e8 * prof.gpuSpeedMultiplier;
  let dictInScope = false;
  let dictTime = Infinity;
  if (isLeaked) {
    dictInScope = true;
    dictTime = Math.max(0.0005, 50000 / baseDictSpeed);
  } else if (entropy <= 36) {
    dictInScope = true;
    dictTime = Math.pow(2, Math.max(0, entropy - 1)) / baseDictSpeed;
  } else if (entropy <= 44) {
    dictInScope = true;
    dictTime = Math.min(dictSearchSpace / baseDictSpeed, Math.pow(2, entropy - 1) / baseDictSpeed);
  }

  const dictCrackedWithinBudget = dictInScope && dictTime < FIVE_YEARS;
  const dictActualSeconds = dictInScope ? dictTime : dictSearchSpace / baseDictSpeed;
  const dictKwh = (dictActualSeconds * 0.45) / 3600;
  vectors.push({
    id: 'dictionary_rules',
    titleRu: 'Атака по словарю с мутациями (Hashcat Rules)',
    titleEn: 'Dictionary + Rule-Based Mangling (Hashcat)',
    descRu: 'Комбинация словарных баз с правилами подстановок (@→a, 0→o), годами, префиксами и регистрами.',
    descEn: 'Combining dictionary lemmas with rule transforms (l33t substitutions, suffixes, title-casing).',
    speedLabel: `${formatHashRate(baseDictSpeed)} (1× GPU Rules)`,
    isEffective: dictCrackedWithinBudget,
    statusReason: dictCrackedWithinBudget ? 'cracked' : (dictInScope ? 'budget_exceeded' : 'exhausted'),
    timeSeconds: dictInScope ? dictTime : Infinity,
    timeFormattedRu: dictInScope ? formatSimTime(dictTime, 'ru') : 'Устойчив к словарям',
    timeFormattedEn: dictInScope ? formatSimTime(dictTime, 'en') : 'Resistant to rule sets',
    energyKwh: Math.max(0.0001, dictKwh),
    costUsd: Math.max(0.001, dictKwh * elecRate),
    co2Kg: dictKwh * 0.4,
    difficultyRating: dictCrackedWithinBudget
      ? (dictTime < 60 ? 'trivial' : (dictTime < 86400 * 7 ? 'medium' : 'hard'))
      : 'impossible'
  });

  // 3. GPU Farm Brute Force (configurable N × NVIDIA RTX 4090)
  // Per-GPU raw MD5/NTLM speed: 180 GH/s, Power ~0.45 kW per card
  const gpuSpeed = gpuCount * 1.8e11 * prof.gpuSpeedMultiplier;
  const gpuPowerKw = gpuCount * 0.45;
  const gpuGuesses = isLeaked ? 50000 : Math.pow(2, Math.max(0, entropy - 1));
  const gpuTime = gpuGuesses / gpuSpeed;
  const gpuKwh = (gpuTime * gpuPowerKw) / 3600;
  const gpuCost = (gpuKwh * elecRate) + (gpuTime > 3600 ? (gpuTime / 3600) * (gpuCount * 0.8) : 0);
  const gpuEffective = gpuTime < 31557600 * 3;
  vectors.push({
    id: 'gpu_farm',
    titleRu: `GPU-ферма (${gpuCount}× RTX 4090, полный перебор)`,
    titleEn: `GPU Rig Brute-Force (${gpuCount}× RTX 4090 cluster)`,
    descRu: `Выделенный кластер из ${gpuCount} видеокарт NVIDIA RTX 4090 (${gpuPowerKw.toFixed(1)} кВт) для полного перебора по маске.`,
    descEn: `Dedicated ${gpuCount}× RTX 4090 multi-GPU cluster (${gpuPowerKw.toFixed(1)} kW) executing full keyspace mask enumeration.`,
    speedLabel: `${formatHashRate(gpuSpeed)} (${gpuPowerKw.toFixed(1)} kW rig)`,
    isEffective: gpuEffective,
    statusReason: gpuEffective ? 'cracked' : 'budget_exceeded',
    timeSeconds: gpuTime,
    timeFormattedRu: formatSimTime(gpuTime, 'ru'),
    timeFormattedEn: formatSimTime(gpuTime, 'en'),
    energyKwh: gpuKwh,
    costUsd: gpuCost,
    co2Kg: gpuKwh * 0.4,
    difficultyRating: gpuTime < 60 ? 'trivial' : (gpuTime < 86400 * 7 ? 'medium' : (gpuTime < 31557600 ? 'hard' : 'impossible'))
  });

  // 4. Industrial ASIC Supercluster
  const asicSpeed = 1e14 * prof.asicSpeedMultiplier;
  const asicPowerKw = 45;
  const asicGuesses = isLeaked ? 50000 : Math.pow(2, Math.max(0, entropy - 1));
  const asicTime = asicGuesses / asicSpeed;
  const asicKwh = (asicTime * asicPowerKw) / 3600;
  const asicCost = (asicKwh * elecRate) + (asicTime > 3600 ? (asicTime / 3600) * 45 : 0);
  const asicEffective = asicTime < FIVE_YEARS;
  vectors.push({
    id: 'asic_cluster',
    titleRu: 'Промышленный ASIC-суперкластер',
    titleEn: 'Industrial ASIC Supercluster',
    descRu: 'Специализированные кремниевые чипы (45 кВт) для высокоскоростного аппаратного криптоанализа.',
    descEn: 'Custom silicon ASICs (45 kW superpod) tailored for high-throughput cryptographic pipeline cracking.',
    speedLabel: `${formatHashRate(asicSpeed)} (45 kW pod)`,
    isEffective: asicEffective,
    statusReason: asicEffective ? 'cracked' : 'budget_exceeded',
    timeSeconds: asicTime,
    timeFormattedRu: formatSimTime(asicTime, 'ru'),
    timeFormattedEn: formatSimTime(asicTime, 'en'),
    energyKwh: asicKwh,
    costUsd: asicCost,
    co2Kg: asicKwh * 0.4,
    difficultyRating: asicTime < 60 ? 'trivial' : (asicTime < 86400 * 30 ? 'medium' : (asicTime < 31557600 * 2 ? 'hard' : 'impossible'))
  });

  // 5. Grover Quantum Search Algorithm — physically consistent with KDF oracle cost even on leaked salted targets!
  const groverOracleSpeed = 1e9 * prof.quantumMultiplier;
  const groverOracleEvals = isLeaked
    ? (Math.PI / 4) * Math.sqrt(50000)
    : (Math.PI / 4) * Math.pow(2, entropy / 2);
  const groverTime = groverOracleEvals / groverOracleSpeed;
  const groverPowerKw = 25;
  const groverKwh = (groverTime * groverPowerKw) / 3600;
  const groverCost = groverKwh * Math.max(0.20, elecRate) + (groverTime > 60 ? (groverTime / 3600) * 800 : 0);
  const groverEffective = groverTime < 31557600 * 10;
  vectors.push({
    id: 'grover_quantum',
    titleRu: 'Квантовый алгоритм Гровера (π/4 · √N)',
    titleEn: 'Grover Quantum Oracle (π/4 · √N speedup)',
    descRu: 'Отказоустойчивый квантовый компьютер с квадратичным ускорением перебора при тактовой частоте оракула 1 ГГц.',
    descEn: 'Fault-tolerant quantum computer running Grover amplitude amplification at 1 GHz logical gate rate.',
    speedLabel: `${formatHashRate(groverOracleSpeed)} oracle (√N)`,
    isEffective: groverEffective,
    statusReason: groverEffective ? 'cracked' : 'budget_exceeded',
    timeSeconds: groverTime,
    timeFormattedRu: formatSimTime(groverTime, 'ru'),
    timeFormattedEn: formatSimTime(groverTime, 'en'),
    energyKwh: groverKwh,
    costUsd: groverCost,
    co2Kg: groverKwh * 0.4,
    difficultyRating: groverTime < 60 ? 'trivial' : (groverTime < 86400 * 30 ? 'medium' : (groverTime < 31557600 ? 'hard' : 'impossible'))
  });

  // Prefer fastest effective vector; if none are effective within attacker budget, select minimum finite time
  const effectiveVectors = vectors.filter(v => v.isEffective && v.timeSeconds < Infinity);
  const finiteVectors = vectors.filter(v => v.timeSeconds < Infinity);
  const pool = effectiveVectors.length > 0 ? effectiveVectors : finiteVectors;
  const fastestVector = pool.length > 0
    ? pool.reduce((min, v) => (v.timeSeconds < min.timeSeconds ? v : min), pool[0])
    : vectors[vectors.length - 1];

  return {
    passwordLength: strLen(password),
    entropy,
    isLeaked,
    hashProfile,
    gpuCount,
    electricityUsdPerKwh: elecRate,
    fastestVector,
    vectors
  };
}
