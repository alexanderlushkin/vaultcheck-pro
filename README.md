# VaultCheck Pro

<p align="center">
  <img src="public/icons/icon.svg" alt="VaultCheck Pro Logo" width="80" height="80" />
</p>

<h3 align="center">Zero-Telemetry Vault & Password Auditor</h3>

<p align="center">
  100% автономный офлайн-аудит безопасности паролей, импорт и проверка менеджеров хранилищ, криптографический анализ энтропии и интерактивный симулятор атак.
</p>

<p align="center">
  <a href="https://alexanderlushkin.github.io/vaultcheck-pro/">
    <img src="https://img.shields.io/badge/🌐_Live_Demo-alexanderlushkin.github.io%2Fvaultcheck--pro-00C7B7?style=for-the-badge&logo=githubpages&logoColor=white" alt="Live Demo" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript_5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite_8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS_v4-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/PWA-Ready-orange?style=flat-square&logo=pwa&logoColor=white" alt="PWA" />
  <img src="https://img.shields.io/badge/Zero--Telemetry-100%25_Offline-00b894?style=flat-square" alt="Zero Telemetry" />
</p>

---

## 📸 Скриншоты интерфейса

### 1. Глубокий анализатор паролей (Энтропия, zxcvbn, проверка утечек)
![VaultCheck Pro — Анализатор паролей](docs/screenshots/01-analyzer.png)

### 2. Симулятор криптографических атак (Hashcat rules, GPU-ферма, KDF)
![VaultCheck Pro — Симулятор атак](docs/screenshots/03-attack-simulator.png)

### 3. Пакетный аудит хранилищ паролей (Bitwarden, 1Password, KeePass)
![VaultCheck Pro — Аудит хранилища](docs/screenshots/02-vault-audit.png)

---

## ⚡ О проекте

**VaultCheck Pro** — современное высокопроизводительное Progressive Web Application (PWA), спроектированное для полной локальной проверки паролей и баз менеджеров паролей. 

Главный принцип архитектуры — **Zero Telemetry**:
- Все вычисления (расчёт энтропии, структуры шаблонов, zxcvbn, фильтры Блума для оффлайн-утечек) выполняются строго в памяти браузера с использованием **Web Workers**.
- Открытый текст паролей и мастер-ключи **никогда не покидают устройство**.
- Поддержка стандартов безопасности **NIST SP 800-63B**, **OWASP ASVS v4.0** и **PCI-DSS 4.0**.

---

## 🚀 Основные возможности

- 🔍 **Анализатор стойкости**: 
  - Расчёт эффективной энтропии (Shannon & Markov-based).
  - Оценка времени взлома на различных кластерах (от домашнего ПК до промышленных суперкомпьютеров).
  - Саркастичные подсказки и рекомендации по улучшению пароля.
- 🛡️ **Пакетный аудит хранилищ**:
  - Импорт экспортированных данных популярных менеджеров: **Bitwarden**, **1Password**, **KeePass (CSV/XML)**, **Chrome/Firefox/Safari**.
  - Выявление повторяющихся, скомпрометированных и слабых паролей.
- 💥 **Симулятор криптографических атак**:
  - Моделирование 5 векторов перебора: радужные таблицы, словарные атаки с мутациями Hashcat, GPU-фермы (NVIDIA RTX 4090), ASIC-суперкластеры и квантовый алгоритм Гровера.
  - Поддержка различных KDF: MD5, NTLM, SHA-256 + Salt, PBKDF2-SHA256, bcrypt, Argon2id.
  - Расчёт затрат электроэнергии ($/кВт·ч), времени и углеродного следа.
- 🔑 **Passkey Simulator (FIDO2 / WebAuthn)**:
  - Наглядная демонстрация регистрации и входа по открытым/закрытым ключам без паролей.
- 🎲 **Криптографический генератор**:
  - Генерация надёжных паролей на базе Web Crypto API (`crypto.getRandomValues`), настраиваемые наборы символов, Passphrase (Diceware XKCD).
- 📱 **100% Offline & PWA**:
  - Автономная работа благодаря Service Worker и кэшированию ресурсов.
  - Установка в качестве нативного приложения на Windows, macOS, Linux, iOS и Android.

---

## 🛠️ Стек технологий

| Технология | Назначение |
|---|---|
| **React 19** | Современная компонентная архитектура и хуки |
| **TypeScript 5.8** | Строгая типизация и безопасность типов |
| **Vite 8** | Мгновенная сборка и оптимизация бандла |
| **Tailwind CSS v4** | Современная утилитарная стилизация и темная тема |
| **Motion** | Плавные аппаратные анимации интерфейса |
| **Web Workers** | Вынос тяжелых вычислений криптоанализа из UI-потока |
| **Web Crypto API** | Клиентская криптография высокой энтропии |
| **Vite PWA Plugin** | Полноценная поддержка офлайн-режима и манифеста |

---

## 💻 Установка и локальный запуск

```bash
# 1. Клонируйте репозиторий
git clone https://github.com/alexanderlushkin/vaultcheck-pro.git
cd vaultcheck-pro

# 2. Установите зависимости
npm install

# 3. Запустите dev-сервер
npm run dev

# 4. Сборка для продакшена
npm run build
```

После запуска приложение будет доступно по адресу `http://localhost:3000/`.

---

## 🔒 Безопасность и конфиденциальность

- **Никаких бэкендов**: Все операции выполняются исключительно на клиенте.
- **Безопасный буфер обмена**: Встроенный механизм с таймером автоочистки буфера обмена для скопированных секретов.
- **Инкогнито-режим**: Возможность временного отключения локального сохранения истории проверок.
- **Защита от скриншотов**: Опциональный визуальный щит (Screen Blurring) от случайной утечки при записи экрана.

---

## 📄 Лицензия

Проект распространяется под открытой лицензией Apache-2.0.
