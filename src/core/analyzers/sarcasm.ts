import type { MetricsResult, PasswordFacts } from '../models/types.ts';
import { onlySameTypePattern } from './patterns.ts';
import { buildFacts } from './strength.ts';

export const exactRu: Record<string, string> = {
  '123456': 'Серьёзно? Даже мой тостер подберёт это за 0.0001 секунды.',
  'password': 'Ты назвал пароль «пароль». Это как назвать собаку «Собака».',
  'qwerty': 'Ты просто провёл пальцем по клавиатуре. Хакеры тоже так умеют.',
  '123123': 'Повторяющиеся цифры — это не пароль, это ритм. Хакеры танцуют под него.',
  'admin': 'Ты буквально написал «админ». Взломщики даже не вспотеют.',
  'iloveyou': 'Любовь — прекрасна. Твой пароль — нет.',
  'superman': 'Имя Супермена — не лучший выбор для пароля. Хакеры тоже смотрели кино.',
  'supermen': 'Опечатка в имени Супермена? Даже он не спасёт этот пароль.',
  'qwerty123': 'Клавиатура + цифры = классика жанра «меня взломают за секунду».',
  'abc123': 'Алфавит и цифры. Хакеры плачут от смеха, а не от сложности.',
  '123456789': 'Девять цифр по порядку. Мой калькулятор и то сложнее.',
  '111111': 'Шесть единиц. Ты думал, что количество = качество?',
  'nokia': 'Нокиа. Неубиваемый телефон? А пароль — убиваемый.',
  'privet': 'Привет. Это не пароль, это приветствие. Хакеры уже ответили.',
  'privetkakdela': 'Привет, как дела? Хакеры тоже спросят, когда взломают твой пароль.',
  'пароль': 'Ты назвал пароль «пароль». По-русски. Хакеры тоже говорят по-русски.',
  'йцукен': 'Русская раскладка qwerty. Та же беда, только на кириллице.',
  'parol': '«parol» — это «пароль» латиницей. Хакеры знают это слово на обоих языках.',
  'lyubov': '«lyubov» — это «любовь» латиницей. Мило, но небезопасно.',
  'tr0ub4dor&3': 'Классика из комикса XKCD 936! 28 бит энтропии — сложно запомнить человеку, легко подобрать машине.'
};

export const exactEn: Record<string, string> = {
  '123456': 'Seriously? Even a smart toaster could crack this in 0.0001 seconds.',
  'password': 'You named your password “password”. That’s like naming a dog “Dog”.',
  'qwerty': 'You just swiped your finger across the top row. Hackers do that too.',
  '123123': 'Repeating digits isn’t security, it’s a drum beat. Hackers are dancing to it.',
  'admin': 'You literally typed “admin”. Attackers won’t even break a sweat.',
  'iloveyou': 'Love is wonderful. Your password is not.',
  'superman': 'Superman’s name is kryptonite for your account security.',
  'supermen': 'A typo in Superman? Even he can’t save this password.',
  'qwerty123': 'Keyboard row + 123 = the timeless classic of getting hacked in a millisecond.',
  'abc123': 'Alphabet and 123. Hackers are crying from laughter, not difficulty.',
  '123456789': 'Nine digits in a row. A pocket calculator has more plot twists.',
  '111111': 'Six ones. Quantity does not equal quality.',
  'nokia': 'Nokia phones are indestructible. This password is the exact opposite.',
  'privet': '“Privet” means hello. That’s a greeting, not a security barrier.',
  'privetkakdela': '“Hello, how are you?” Hackers will ask you the same inside your account.',
  'пароль': 'You typed “password” in Russian. Spoiler: crackers speak Russian too.',
  'йцукен': 'Russian QWERTY row. Same disaster, just in Cyrillic.',
  'parol': '“parol” is Russian for “password” in Latin letters. Every dictionary knows it.',
  'lyubov': '“lyubov” is Russian for “love”. Cute, but cracked in microseconds.',
  'tr0ub4dor&3': 'The legendary XKCD 936 anti-example! Hard for humans to remember, easy for modern GPUs to guess.'
};

export function getSarcasmComment(
  pwd: string,
  m: MetricsResult,
  level: number,
  facts: PasswordFacts | null = null,
  lang: 'ru' | 'en' = 'ru'
): string {
  if (!pwd) return '';
  if (!facts) facts = buildFacts(pwd);
  const isEn = lang === 'en';

  const exactDict = isEn ? exactEn : exactRu;
  const exact = exactDict[pwd.toLowerCase()];
  if (exact) return exact;

  if (facts.homoglyphs?.hasInvisibleChars) {
    return isEn
      ? 'Stealth zero-width Unicode characters? Cool party trick until you lock yourself out of your own account.'
      : 'Невидимые zero-width символы? Эффектный фокус, пока сам не потеряешь доступ к аккаунту.';
  }

  if (facts.homoglyphs?.hasMixedScriptConfusables) {
    return isEn
      ? 'Mixing Cyrillic and Latin lookalike letters in one word? Even you will struggle to type this on a phone.'
      : 'Смешал похожие буквы кириллицы и латиницы в одном слове? Потом сам не сможешь ввести это с телефона.';
  }

  if (level >= 6) {
    if (facts.phraseInfo.isPass) {
      return isEn
        ? 'Classic XKCD 936 Diceware passphrase! Easy to remember, hard for machines to crack.'
        : 'Классическая парольная фраза по методу XKCD 936 (Diceware)! Легко запомнить человеку, тяжело взломать машине.';
    }
    if (level === 7) {
      return isEn
        ? 'Legendary tier! Attackers are weeping already. Outstanding password.'
        : 'Легендарный уровень! Взломщики уже плачут. Ты молодец.';
    }
    return isEn
      ? 'Gold tier security! Attackers have zero chance here.'
      : 'Золотой стандарт безопасности! Взломщикам здесь ловить нечего.';
  }

  if (facts.allSameChar) {
    return isEn
      ? 'The exact same character repeated over and over. That’s not a password, that’s a stuck key.'
      : 'Один и тот же символ, повторённый много раз. Это не пароль, это залипшая клавиша на клавиатуре.';
  }
  if (facts.repeatedRatio > 0.5) {
    return isEn
      ? 'Did your keyboard get stuck? Half of this password looks like you fell asleep on a key.'
      : 'У тебя что, клавиатура залипла? Символы повторяются так, будто ты уснул на клавише.';
  }
  if (facts.repeatedBlock) {
    return isEn
      ? 'The entire password is a repeating short block. Crackers spot this pattern instantly.'
      : 'Весь пароль — повтор одного и того же блока. Даже ребёнок догадается, не то что взломщик.';
  }
  if (facts.ctxMatches.length > 0) {
    const labels = facts.ctxMatches.map(item => String(item.original ?? '')).join(', ');
    return isEn
      ? `Your name, username, or other personal data (${labels}) inside the password? Attackers try this first.`
      : `Твоё имя, логин или другие личные данные (${labels}) прямо в пароле? Хакеры проверяют это первым делом.`;
  }
  if (facts.wrongLayout) {
    return isEn
      ? 'Looks like you typed a word in an alternate keyboard layout. Crackers test layout translation rules by default.'
      : 'Похоже, ты набрал слово в неверной раскладке клавиатуры. Хакеры расщепляют этот трюк за миллисекунду.';
  }
  if (facts.isTranslit) {
    return isEn
      ? 'A Russian word written in Latin transliteration? Cracking dictionaries include translit tables by default.'
      : 'Русское слово латиницей? Хакеры читают транслит не хуже тебя.';
  }
  if (facts.isLeet) {
    return isEn
      ? 'Ah, 90s-style l33t speak! Every modern cracking tool tests @→a, 0→o, and 3→e on the very first pass.'
      : 'О, «хакерская» замена символов! Хакеры это видели ещё в 90-х и добавили в свои словари.';
  }
  if (facts.dictSplit && facts.dictSplit.length >= 2) {
    return isEn
      ? 'Glued dictionary words without separators. Combinator attacks slice through this in milliseconds.'
      : 'Пароль из склеенных словарных слов без разделителей. Хакеры режут такое за миллисекунды.';
  }
  if (facts.isCommon || facts.isMostlyDict) {
    return isEn
      ? 'Built from dictionary words? Attackers won’t brute-force it—they’ll just run a wordlist.'
      : 'Пароль из словарных слов? Хакеры не будут его подбирать, они просто запустят словарь.';
  }
  if (facts.isNaturalLang) {
    return isEn
      ? 'Looks like a name, nickname or word in a human language. Markov crackers (hashcat, OMEN) enumerate pronounceable strings long before random ones.'
      : 'Похоже на имя, ник или слово на человеческом языке. Марковские взломщики (hashcat, OMEN) перебирают «произносимые» строки задолго до случайных.';
  }
  if (facts.hasDate && facts.len < 20) {
    return isEn
      ? 'A calendar date in your password? Very convenient—especially for anyone checking your social media.'
      : 'Дата рождения в пароле? Очень удобно. Особенно для того, кто хочет тебя взломать.';
  }
  if (facts.hasYear && facts.len < 20) {
    return isEn
      ? 'A 4-digit year in your password. Attackers check birth years and current years first.'
      : 'Год в пароле. Год рождения или текущий? Хакеры проверяют оба за миллисекунду.';
  }
  if (facts.dominantKeyboard) {
    return isEn
      ? 'Keyboard walk detected. Sliding your finger across adjacent keys is the oldest trick in the book.'
      : 'Клавиатурный паттерн. Ты провёл пальцем по клавишам. Хакеры тоже так умеют.';
  }
  if (facts.dominantSequential) {
    return isEn
      ? 'Sequential characters (123, 890, abc). That’s literally rule #1 in every brute-force script.'
      : 'Последовательность. 123, 234, abc... Это первое, что пробует любой взломщик.';
  }
  if (onlySameTypePattern.test(pwd)) {
    return isEn
      ? 'Only one character class used. Mixing cases, digits, and symbols exponentially widens the search space.'
      : 'Только один тип символов. Это как замок из одного материала — легко ломается.';
  }
  if (facts.len < 6) {
    return isEn
      ? 'Way too short. A cat walking across the keyboard would produce something longer.'
      : 'Слишком коротко. Даже кот на клавиатуре набрал бы длиннее.';
  }

  switch (level) {
    case 1:
      return isEn
        ? 'This password is an unlocked door with a “Welcome” mat. Attackers are already inside.'
        : 'Этот пароль — как открытая дверь с табличкой «входите». Хакеры уже внутри.';
    case 2:
      return isEn
        ? 'Very weak password. A GPU rig will crack it before you finish reading this sentence.'
        : 'Очень слабый пароль. Взломщики подберут его, пока ты читаешь это предложение.';
    case 3:
      return isEn
        ? 'Weak. Plenty of room to grow—start by adding length and mixing character types.'
        : 'Слабо. Есть куда расти. Начни с длины и разнообразия символов.';
    case 4:
      return isEn
        ? 'Bronze tier—not garbage anymore, but still vulnerable to dedicated GPU clusters.'
        : 'Бронза — уже не мусор, но до золота далеко. Добавь длину и спецсимволы.';
    case 5:
      return isEn
        ? 'Silver tier—decent protection, though a few extra characters would make it bulletproof.'
        : 'Серебро — почётно. Но хороший пароль — это как хороший замок: чем больше деталей, тем сложнее.';
    default:
      return '';
  }
}
