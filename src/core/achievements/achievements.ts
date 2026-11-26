import type { Achievement } from '../models/types.ts';

export const ALL_ACHIEVEMENTS: Achievement[] = [
  {
    id: 'worst-1',
    emoji: '🚮',
    title: 'Нашёл мусор',
    titleEn: 'Trash Finder',
    desc: 'Проверить пароль уровня «Мусор» (L1)',
    descEn: 'Test a “Trash” tier password (L1)',
    check: (pwd, s) => Boolean(pwd && s.level === 1)
  },
  {
    id: 'classic-123456',
    emoji: '1️⃣',
    title: 'Классика жанра',
    titleEn: 'Timeless Classic',
    desc: 'Проверить пароль «123456»',
    descEn: 'Test the password “123456”',
    check: pwd => pwd === '123456'
  },
  {
    id: 'classic-password',
    emoji: '🔑',
    title: 'Пароль — это пароль',
    titleEn: 'Password is Password',
    desc: 'Проверить пароль «password»',
    descEn: 'Test the password “password”',
    check: pwd => Boolean(pwd && pwd.toLowerCase() === 'password')
  },
  {
    id: 'keyboard-warrior',
    emoji: '⌨️',
    title: 'Клавиатурный воин',
    titleEn: 'Keyboard Warrior',
    desc: 'Проверить клавиатурный пароль (qwerty, asdf)',
    descEn: 'Test a keyboard walk password (qwerty, asdf)',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.dominantKeyboard || f?.hasKeyboard))
  },
  {
    id: 'sequence-lover',
    emoji: '🔢',
    title: 'Любитель последовательностей',
    titleEn: 'Sequence Lover',
    desc: 'Проверить пароль с последовательностью',
    descEn: 'Test a password with sequential chars (123, abc)',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.dominantSequential || f?.hasSequential))
  },
  {
    id: 'repeater',
    emoji: '🔁',
    title: 'Повторитель',
    titleEn: 'Repeater',
    desc: 'Проверить пароль с повторами',
    descEn: 'Test a password with repeated characters',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.hasRepeats || f?.repeatedBlock))
  },
  {
    id: 'pii-year',
    emoji: '📅',
    title: 'Год в пароле',
    titleEn: 'Year in Password',
    desc: 'Проверить пароль с годом',
    descEn: 'Test a password containing a 4-digit year',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.hasYear)
  },
  {
    id: 'pii-date',
    emoji: '📸',
    title: 'Дата рождения',
    titleEn: 'Birthday Date',
    desc: 'Проверить пароль с датой',
    descEn: 'Test a password containing a calendar date',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.hasDate)
  },
  {
    id: 'admin-fail',
    emoji: '👑',
    title: 'Я админ!',
    titleEn: 'I Am Root!',
    desc: 'Проверить пароль «admin» или «root»',
    descEn: 'Test “admin” or “root”',
    check: pwd => Boolean(pwd && ['admin', 'root', 'admin123', 'root123'].includes(pwd.toLowerCase()))
  },
  {
    id: 'short-3',
    emoji: '📏',
    title: 'Три символа',
    titleEn: 'Three Characters',
    desc: 'Проверить пароль из 3 символов',
    descEn: 'Test a 3-character password',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.len === 3)
  },
  {
    id: 'breached',
    emoji: '💾',
    title: 'Найдено в утечках',
    titleEn: 'Pwned in Breaches',
    desc: 'Проверить пароль, найденный в базах утечек',
    descEn: 'Test a password found in breach databases',
    check: (_pwd, _s, bs) => bs === 'found'
  },
  {
    id: 'legend',
    emoji: '🏆',
    title: 'Легенда',
    titleEn: 'Legend',
    desc: 'Получить ранг «Легенда» (L7)',
    descEn: 'Achieve the “Legend” rank (L7)',
    check: (pwd, s, bs, netOn) => Boolean(pwd && s.level === 7 && (!netOn || bs === 'clean' || bs === 'error'))
  },
  {
    id: 'russian',
    emoji: '🇷🇺',
    title: 'По-русски',
    titleEn: 'Cyrillic Classic',
    desc: 'Проверить пароль «пароль» или «йцукен»',
    descEn: 'Test “пароль” or “йцукен”',
    check: pwd => Boolean(pwd && ['пароль', 'йцукен', 'любовь', 'привет'].includes(pwd.toLowerCase()))
  },
  {
    id: 'same-char',
    emoji: '🔂',
    title: 'Спамер',
    titleEn: 'One-Key Spammer',
    desc: 'Проверить пароль из одного повторяющегося символа',
    descEn: 'Test a password made of a single repeated character',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.allSameChar)
  },
  {
    id: 'long-memory',
    emoji: '🧠',
    title: 'Длинная дистанция',
    titleEn: 'Long Distance',
    desc: 'Проверить сложный пароль длиннее 32 символов',
    descEn: 'Test a complex password longer than 32 characters',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.len ?? 0) > 32 && !f?.allSameChar && (f?.repeatedRatio ?? 0) < 0.3)
  },
  {
    id: 'leet-speaker',
    emoji: '🎭',
    title: 'L33t-хакер',
    titleEn: 'L33t Speaker',
    desc: 'Проверить l33t-версию словарного пароля',
    descEn: 'Test a l33t-substituted dictionary password (p@ssw0rd)',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.isLeet)
  },
  {
    id: 'passphrase-master',
    emoji: '📜',
    title: 'Мастер фраз (XKCD 936)',
    titleEn: 'Passphrase Master (XKCD 936)',
    desc: 'Проверить или сгенерировать надёжную парольную фразу',
    descEn: 'Test or generate a multi-word Diceware passphrase',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.phraseInfo.isPass)
  },
  {
    id: 'pin-generated',
    emoji: '🔐',
    title: 'PIN-мастер',
    titleEn: 'PIN Master',
    desc: 'Сгенерировать или проверить PIN-код',
    descEn: 'Generate or test a PIN code',
    check: pwd => Boolean(pwd && /^\d{4,12}$/.test(pwd))
  },
  {
    id: 'dict-word',
    emoji: '📖',
    title: 'Словарный запас',
    titleEn: 'Bookworm',
    desc: 'Проверить пароль из словарных слов (10+ симв.)',
    descEn: 'Test a password made of dictionary words (10+ chars)',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && f?.isMostlyDict && (f?.len ?? 0) > 10)
  },
  {
    id: 'translit',
    emoji: '🔤',
    title: 'Транслит и раскладка',
    titleEn: 'Layout & Translit',
    desc: 'Проверить слово латиницей или в неверной раскладке',
    descEn: 'Test a transliterated or wrong-layout word',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.isTranslit || Boolean(f?.wrongLayout)))
  },
  {
    id: 'unicode-ninja',
    emoji: '🥷',
    title: 'Юникод-ниндзя',
    titleEn: 'Unicode Ninja',
    desc: 'Проверить пароль с эмодзи или графемным кластером',
    descEn: 'Test a password containing an emoji or Unicode grapheme cluster',
    check: pwd => Boolean(pwd && /\p{Extended_Pictographic}/u.test(pwd))
  },
  {
    id: 'context-guard',
    emoji: '🕵️',
    title: 'Страж контекста',
    titleEn: 'Context Guard',
    desc: 'Поймать личные данные внутри пароля через поле контекста',
    descEn: 'Catch personal data inside a password using the context input',
    check: (pwd, _s, _bs, _net, f) => Boolean(pwd && (f?.ctxMatches?.length ?? 0) > 0)
  },
  {
    id: 'vault-auditor',
    emoji: '🗄️',
    title: 'Аудитор хранилища',
    titleEn: 'Vault Auditor',
    desc: 'Выполнить пакетный аудит хранилища паролей',
    descEn: 'Run a batch password vault audit',
    manual: true
  },
  {
    id: 'attack-analyst',
    emoji: '⚡',
    title: 'Криптоаналитик',
    titleEn: 'Attack Analyst',
    desc: 'Запустить симуляцию 5 векторов атак',
    descEn: 'Execute the 5-vector cryptographic attack simulation',
    manual: true
  },
  {
    id: 'passkey-pioneer',
    emoji: '🧬',
    title: 'Пионер FIDO2',
    titleEn: 'Passkey Pioneer',
    desc: 'Пройти криптографическую церемонию пасскея (P-256)',
    descEn: 'Complete an interactive FIDO2 / ECDSA P-256 passkey ceremony',
    manual: true
  },
  {
    id: 'cert-issuer',
    emoji: '📜',
    title: 'Сертифицированный аудитор',
    titleEn: 'Certified Auditor',
    desc: 'Сформировать автономный HTML-сертификат аудита',
    descEn: 'Export an offline zero-knowledge HTML audit certificate',
    manual: true
  }
];
