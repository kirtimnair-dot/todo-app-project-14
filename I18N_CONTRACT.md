# Multi-Language (i18n) Integration Contract

This document defines the shared i18n API, JSON key schema, and file ownership boundaries so all 6 team roles can build UI wiring and translations in parallel without merge conflicts.

---

## 1. Supported Languages & Persistence

- **Supported codes:** `'en'` (English, default), `'hi'` (Hindi), `'mr'` (Marathi)
- **Persistence key:** `localStorage.getItem('app_language')`
- **HTML attribute:** Automatically syncs `document.documentElement.lang` on mount and language change.
- **Logout safety:** `TaskContext.logout()` only removes user/token keys (`todo_app_user_v1`, `todo_app_token_v1`) and never calls `localStorage.clear()`, preserving `app_language` across reloads, logouts, and future logins.

---

## 2. How to Use `useLanguage()` and `t()`

Import `useLanguage` from `src/context/LanguageContext.jsx`:

```jsx
import { useLanguage } from '../context/LanguageContext.jsx';

function ExampleComponent() {
  const { language, setLanguage, t, supportedLanguages } = useLanguage();

  return (
    <div>
      <h1>{t('nav.tasks')}</h1>
      <p>{t('tasks.count', { count: 5 })}</p>
      <button onClick={() => setLanguage('hi')}>हिन्दी</button>
    </div>
  );
}
```

### `t(key, params)` Behavior
1. **Nested dot-notation:** `t('nav.tasks')`, `t('tasks.emptyState')`, `t('auth.loginTitle')`.
2. **Variable interpolation:** Pass an object as the second argument: `t('tasks.count', { count: 12 })` replaces `{{count}}` with `12`.
3. **Automatic fallback:** If a key is missing or `""` in `hi.json` or `mr.json`, `t()` automatically falls back to `en.json`.
4. **Graceful missing-key fallback:** If a key does not exist in any file, `t()` returns the `key` string itself (never `undefined` or crashes).

---

## 3. JSON Key Schema (`frontend/src/i18n/*.json`)

All three files (`en.json`, `hi.json`, `mr.json`) share this exact structure:

| Namespace | Keys |
| :--- | :--- |
| **`app`** | `title`, `tagline` |
| **`nav`** | `dashboard`, `tasks`, `calendar`, `admin`, `settings`, `logout`, `login`, `register`, `languageLabel` |
| **`actions`** | `add`, `addTask`, `edit`, `delete`, `save`, `saveChanges`, `cancel`, `close`, `filter`, `search`, `clear`, `clearCompleted`, `quickAdd` |
| **`tasks`** | `title`, `description`, `priority`, `high`, `medium`, `low`, `dueDate`, `dueTime`, `status`, `all`, `pending`, `completed`, `emptyState`, `emptySubtitle`, `estimatedMinutes`, `priorityOrder`, `searchPlaceholder`, `quickAddPlaceholder`, `count` |
| **`auth`** | `name`, `email`, `password`, `loginTitle`, `loginSubtitle`, `registerTitle`, `registerSubtitle`, `submitLogin`, `submitRegister`, `demoUser`, `demoAdmin`, `switchToRegister`, `switchToLogin` |
| **`messages`** | `taskAdded`, `taskUpdated`, `taskDeleted`, `errorGeneric`, `loading`, `signingIn`, `creatingAccount`, `saving` |

> **Rule:** Do not rename existing keys. If you need a new key, add it to `en.json`, `hi.json`, and `mr.json` under the appropriate namespace.

---

## 4. Team File Ownership Boundaries (Conflict-Free Parallel Work)

| Role | Owned Files | Responsibilities |
| :--- | :--- | :--- |
| **Role 1: i18n Core & Architecture (Done)** | `frontend/src/context/LanguageContext.jsx`, `frontend/src/App.tsx`, `frontend/src/i18n/en.json`, `I18N_CONTRACT.md` | Context, persistence, `t()` fallback/interpolation, root `<LanguageProvider>` |
| **Role 2: Hindi Translator** | `frontend/src/i18n/hi.json` | Fill all Hindi translations (preserve `{{count}}` placeholders) |
| **Role 3: Marathi Translator** | `frontend/src/i18n/mr.json` | Fill all Marathi translations (preserve `{{count}}` placeholders) |
| **Role 4: Navigation & Settings UI** | `frontend/src/components/Sidebar.tsx`, `frontend/src/pages/Settings.tsx` | Language switcher dropdown/buttons (`en` / `hi` / `mr`) + nav labels |
| **Role 5: Auth & Dashboard UI** | `frontend/src/pages/Login.tsx`, `frontend/src/pages/Dashboard.tsx` | Wire `t('auth.*')`, `t('app.*')`, `t('nav.*')` |
| **Role 6: Tasks & Modal UI** | `frontend/src/pages/Tasks.tsx`, `frontend/src/components/TaskModal.tsx`, `frontend/src/components/TaskRow.tsx` | Wire `t('tasks.*')`, `t('actions.*')`, `t('messages.*')` |
