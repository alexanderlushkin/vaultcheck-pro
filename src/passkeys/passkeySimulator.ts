// Passkeys (FIDO2 / WebAuthn) Educational Playground + Live Web Crypto ECDSA P-256 Ceremony Sandbox
// Contrasts asymmetric domain-bound authentication with symmetric passwords using real cryptographic signatures.

import { encodeUtf8, generateSecureHex, sha256 } from '../core/crypto/crypto.ts';

export interface CeremonyStep {
  step: number;
  titleRu: string;
  titleEn: string;
  actor: 'User' | 'Browser' | 'Authenticator' | 'Server';
  actionRu: string;
  actionEn: string;
  payload?: Record<string, string>;
  securityNoteRu: string;
  securityNoteEn: string;
}

export const REGISTRATION_CEREMONY: CeremonyStep[] = [
  {
    step: 1,
    titleRu: '1. Запрос параметров регистрации',
    titleEn: '1. Registration Options Request',
    actor: 'Server',
    actionRu: 'Сервер генерирует случайный криптографический вызов (challenge) и параметры RP (Relying Party ID = domain.com).',
    actionEn: 'Server issues a cryptographic challenge nonce and Relying Party parameters (rp.id = domain.com).',
    payload: {
      challenge: 'a8f3b9c02d1e... (32 random bytes)',
      rpId: 'vaultcheck.app',
      userVerification: 'required'
    },
    securityNoteRu: 'Вызов случаен и одноразов, что исключает атаки повторного воспроизведения (replay attacks).',
    securityNoteEn: 'The challenge is cryptographically fresh and single-use, eliminating replay attacks.'
  },
  {
    step: 2,
    titleRu: '2. Локальная биометрия и генерация ключей',
    titleEn: '2. Biometric Verification & Keygen',
    actor: 'Authenticator',
    actionRu: 'Чип безопасности (Secure Enclave / TPM / Touch ID) запрашивает биометрию и локально генерирует пару ключей P-256.',
    actionEn: 'Hardware security enclave (TPM / Touch ID) verifies biometric presence and generates a P-256 ECC key pair.',
    payload: {
      privateKey: 'SECURE_IN_ENCLAVE (never leaves device)',
      publicKey: '04c89f1a7d... (ECDSA P-256)',
      credentialId: 'cred_98bf41a7'
    },
    securityNoteRu: 'Приватный ключ запечатан в аппаратном чипе. Ни сайт, ни троян не могут его извлечь.',
    securityNoteEn: 'Private key is sealed in silicon. Neither the website nor malware can extract it.'
  },
  {
    step: 3,
    titleRu: '3. Сохранение открытого ключа на сервере',
    titleEn: '3. Store Public Key on Server',
    actor: 'Server',
    actionRu: 'Браузер отправляет на сервер открытый ключ и Credential ID. Сервер привязывает их к аккаунту.',
    actionEn: 'Browser sends the public key and Credential ID. Server associates them with user profile.',
    payload: {
      storedOnServer: 'Public Key only (No secret passwords stored!)',
      breachResistance: '100% leak-proof'
    },
    securityNoteRu: 'Если базу данных сервера полностью украдут, хакеры получат только публичные ключи, с которыми нельзя залогиниться!',
    securityNoteEn: 'Even if the server database is completely breached, attackers only get public keys—zero passwords to stuff.'
  }
];

export const AUTHENTICATION_CEREMONY: CeremonyStep[] = [
  {
    step: 1,
    titleRu: '1. Сервер отправляет одноразовый вызов',
    titleEn: '1. Server Issues Authentication Challenge',
    actor: 'Server',
    actionRu: 'Сервер отправляет клиенту случайную соль-вызов (challenge nonce, 32 байта) и список разрешённых credential ID.',
    actionEn: 'Server sends a random challenge nonce (32 bytes) and allowed credential IDs.',
    payload: {
      challenge: 'f72a91e5c0... (fresh nonce)',
      allowedCredentials: 'cred_98bf41a7'
    },
    securityNoteRu: 'Каждый вход требует новый вызов. Перехватить и использовать старый ответ невозможно.',
    securityNoteEn: 'Every login attempt requires a new challenge, preventing replay.'
  },
  {
    step: 2,
    titleRu: '2. Проверка домена и подпись аппаратным чипом',
    titleEn: '2. Origin Binding & Cryptographic Signature',
    actor: 'Authenticator',
    actionRu: 'Браузер сверяет домен страницы с доменом ключа. При совпадении Enclave подписывает вызов приватным ключом.',
    actionEn: 'Browser enforces exact domain binding (origin check). Secure Enclave signs the challenge using the private key.',
    payload: {
      originVerified: 'vaultcheck.app (FIDO2 origin check)',
      signature: '3045022100... (ECDSA signature)'
    },
    securityNoteRu: 'Защита от фишинга: если пользователь зашёл на фальшивый сайт «paypa1.com», ключ от «paypal.com» физически не подпишет запрос!',
    securityNoteEn: 'Phishing-resistant: on a fake phishing domain "paypa1.com", the authenticator refuses to release the signature.'
  },
  {
    step: 3,
    titleRu: '3. Серверная валидация подписи',
    titleEn: '3. Server Signature Verification',
    actor: 'Server',
    actionRu: 'Сервер проверяет подпись вызова с помощью сохранённого открытого ключа и авторизует сессию.',
    actionEn: 'Server verifies the cryptographic signature with stored public key and grants authenticated session.',
    payload: {
      verification: 'SUCCESS (crypto verified)',
      sessionGranted: 'Authenticated'
    },
    securityNoteRu: 'Секрет ни разу не передавался по сети. Никаких паролей, утечек баз и подборов на GPU!',
    securityNoteEn: 'The secret was never transmitted over the wire. No passwords, zero dictionary attacks, zero credential stuffing.'
  }
];

export interface PasskeyComparisonAspect {
  aspectRu: string;
  aspectEn: string;
  traditionalPasswordRu: string;
  traditionalPasswordEn: string;
  passkeyRu: string;
  passkeyEn: string;
  advantage: 'passkey' | 'tie';
}

export const PASSKEY_VS_PASSWORD: PasskeyComparisonAspect[] = [
  {
    aspectRu: 'Устойчивость к фишингу',
    aspectEn: 'Phishing Resistance',
    traditionalPasswordRu: '❌ Нулевая: пользователь легко вводит пароль на фейковом сайте',
    traditionalPasswordEn: '❌ None: users easily enter passwords on lookalike domains',
    passkeyRu: '✅ Абсолютная: браузер сверяет домен на аппаратном уровне (WebAuthn Origin)',
    passkeyEn: '✅ Hardware-enforced: browser strictly checks RP origin before signing',
    advantage: 'passkey'
  },
  {
    aspectRu: 'Утечки базы данных сервера',
    aspectEn: 'Server Database Breaches',
    traditionalPasswordRu: '❌ Высокий риск: базы с миллионами хэшей утекают и подбираются на GPU',
    traditionalPasswordEn: '❌ Catastrophic: stolen hash dumps are cracked on GPU rigs',
    passkeyRu: '✅ Нулевой риск: сервер хранит только открытые ключи (Public Key Cryptography)',
    passkeyEn: '✅ Zero risk: server only stores public keys, useless to attackers',
    advantage: 'passkey'
  },
  {
    aspectRu: 'Атаки повторного использования (Stuffing)',
    aspectEn: 'Credential Stuffing & Reuse',
    traditionalPasswordRu: '❌ Критично: 65% людей используют один пароль на нескольких сервисах',
    traditionalPasswordEn: '❌ Critical: 65% of people reuse passwords across services',
    passkeyRu: '✅ Невозможно: для каждого домена создаётся уникальная пара ключей',
    passkeyEn: '✅ Impossible: every domain gets its own cryptographically unique key pair',
    advantage: 'passkey'
  },
  {
    aspectRu: 'Встроенная двухфакторная защита (MFA)',
    aspectEn: 'Built-In Multi-Factor Auth (MFA)',
    traditionalPasswordRu: '⚠️ Требует отдельные SMS/TOTP коды, уязвимые к перехвату в реальном времени',
    traditionalPasswordEn: '⚠️ Requires separate SMS/TOTP codes that remain vulnerable to AiTM phishing',
    passkeyRu: '✅ 2-в-1: владение аппаратным ключом + локальная биометрия/PIN устройства',
    passkeyEn: '✅ 2-in-1: device possession + local biometric/PIN user verification',
    advantage: 'passkey'
  },
  {
    aspectRu: 'Удобство и скорость входа',
    aspectEn: 'User Experience & Speed',
    traditionalPasswordRu: '⚠️ Сложно: нужно придумывать, запоминать или копировать из менеджера',
    traditionalPasswordEn: '⚠️ Tedious: requires typing, remembering, or copy-pasting',
    passkeyRu: '✅ Мгновенно: Face ID, Touch ID или PIN устройства за 1 секунду',
    passkeyEn: '✅ 1-second login: Face ID, Touch ID, or Windows Hello biometrics',
    advantage: 'passkey'
  }
];

// =========================================================================
// Live Web Crypto ECDSA P-256 Sandbox (Real Cryptographic Keygen, Sign & Verify)
// =========================================================================

export interface LivePasskeyCredential {
  credentialId: string;
  rpId: string;
  publicKeyHex: string;
  publicKeyFingerprint: string;
  createdAt: string;
  keyPair: CryptoKeyPair;
  signCount: number;
}

export interface LiveAssertionResult {
  origin: string;
  rpId: string;
  originMatches: boolean;
  challengeHex: string;
  clientDataJson: string;
  signatureHex: string | null;
  verified: boolean;
  signCount: number;
  reasonRu: string;
  reasonEn: string;
}

function bytesToHex(buf: ArrayBuffer | Uint8Array): string {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
}

export async function generateLivePasskey(rpId = 'vaultcheck.app'): Promise<LivePasskeyCredential | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, // private key is non-extractable (models hardware enclave isolation)
    ['sign', 'verify']
  );
  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const publicKeyHex = bytesToHex(spki);
  const publicKeyFingerprint = (await sha256(publicKeyHex)).slice(0, 24);
  return {
    credentialId: 'cred_' + generateSecureHex(8),
    rpId,
    publicKeyHex,
    publicKeyFingerprint,
    createdAt: new Date().toISOString(),
    keyPair,
    signCount: 0
  };
}

/**
 * Executes a real Web Crypto ECDSA-SHA256 P-256 WebAuthn assertion & server verification.
 * Demonstrates exact FIDO2 origin binding: when `targetOrigin` belongs to a phishing domain
 * (e.g. `https://vau1tcheck.app` instead of `https://vaultcheck.app`), the authenticator refuses to sign!
 */
export async function executeLiveAssertion(
  cred: LivePasskeyCredential,
  targetOrigin: string
): Promise<LiveAssertionResult> {
  const challengeHex = generateSecureHex(32);
  let hostname = '';
  try {
    hostname = new URL(targetOrigin).hostname.toLowerCase();
  } catch {
    hostname = targetOrigin.toLowerCase();
  }

  const originMatches = hostname === cred.rpId.toLowerCase() || hostname.endsWith('.' + cred.rpId.toLowerCase());
  const clientDataObj = {
    type: 'webauthn.get',
    challenge: challengeHex,
    origin: targetOrigin,
    crossOrigin: false
  };
  const clientDataJson = JSON.stringify(clientDataObj);

  if (!originMatches) {
    return {
      origin: targetOrigin,
      rpId: cred.rpId,
      originMatches: false,
      challengeHex,
      clientDataJson,
      signatureHex: null,
      verified: false,
      signCount: cred.signCount,
      reasonRu: `ОТКЛОНЕНО АУТЕНТИФИКАТОРОМ: домен «${hostname}» не совпадает с RP ID ключа («${cred.rpId}»). Фишинговая атака заблокирована до подписи!`,
      reasonEn: `BLOCKED BY AUTHENTICATOR: origin "${hostname}" does not match key RP ID ("${cred.rpId}"). Phishing attack neutralized before signing!`
    };
  }

  const payload = encodeUtf8(clientDataJson);
  const cleanPayload = new Uint8Array(payload.length);
  cleanPayload.set(payload);

  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cred.keyPair.privateKey,
    cleanPayload
  );
  const signatureHex = bytesToHex(sigBuf);

  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    cred.keyPair.publicKey,
    sigBuf,
    cleanPayload
  );

  cred.signCount += 1;

  return {
    origin: targetOrigin,
    rpId: cred.rpId,
    originMatches: true,
    challengeHex,
    clientDataJson,
    signatureHex,
    verified,
    signCount: cred.signCount,
    reasonRu: verified
      ? `ПОДПИСЬ ECDSA P-256 ПОДТВЕРЖДЕНА СЕРВЕРОМ (signCount=${cred.signCount}). Секрет не покидал устройство!`
      : 'Криптографическая проверка подписи не пройдена.',
    reasonEn: verified
      ? `ECDSA P-256 SIGNATURE VERIFIED BY SERVER (signCount=${cred.signCount}). Private key never left the device!`
      : 'Cryptographic signature verification failed.'
  };
}

export async function detectWebAuthnSupport(): Promise<{ supported: boolean; platformAuthenticator: boolean }> {
  if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
    return { supported: false, platformAuthenticator: false };
  }
  try {
    const platformAuthenticator =
      typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
        ? await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        : false;
    return { supported: true, platformAuthenticator };
  } catch {
    return { supported: true, platformAuthenticator: false };
  }
}
