# Task 4: Multi-Language (i18n) Support — Role 6 QA Test Cases & Report

**Role:** Role 6 — Tasks & Modal UI Localization + End-to-End QA Testing (`Aayush`)  
**Branch:** `feature/i18n-tasks-qa` (base: `main`)  
**Assigned Components:** `frontend/src/pages/Tasks.tsx`, `frontend/src/components/TaskModal.tsx`, `frontend/src/components/TaskRow.tsx`  
**Date Executed:** December 4, 2026

---

## 1. Project & Testing Overview

This document records the end-to-end QA verification of Multi-Language Support across the TaskFlow To-Do Application (`Tasks`, `TaskModal`, and `TaskRow`). Testing focused on immediate language switching, `localStorage` (`app_language`) persistence, CRUD operations against live MySQL/Flask, preservation of user-entered task data, English fallback behavior for missing translations, and responsive layout integrity.

---

## 2. Supported Languages

| Code | Language | Script | Status |
| :--- | :--- | :--- | :--- |
| `en` | English | Latin | Default / Complete |
| `hi` | Hindi (`हिन्दी`) | Devanagari | Active |
| `mr` | Marathi (`मराठी`) | Devanagari | Active (falls back to English for unmapped keys) |

---

## 3. Test Environment

* **Frontend:** React 19, TypeScript, Vite 8.3.8 (`http://localhost:3000`)
* **Backend:** Flask (`http://127.0.0.1:5000`)
* **Database:** MySQL via XAMPP (`127.0.0.1:3306`, database `todo_app`)
* **Test Account:** Seeded user `jane.doe@example.com` / `Password123!` (5 seeded tasks)
* **Browser & Viewports:** Google Chrome — Desktop (`1280×800`) and Mobile (`375×812`)

---

## 4. End-to-End QA Test Cases & Actual Results

### A. Language Switching

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-01** | Switch English (`en`) → Hindi (`hi`) | UI updates immediately without reload (`मेरे कार्य`, `कार्य जोड़ें`, `सभी`, `लंबित`, `पूरे किए गए`, `उच्च`). | Switched immediately; all localized headings, tabs, buttons, and priority badges rendered in Hindi. | **PASS** |
| **TC-I18N-02** | Switch Hindi (`hi`) → Marathi (`mr`) | UI updates immediately without reload (`माझी कामे`, `काम जोडा`, `सर्व`, `प्रलंबित`, `पूर्ण झालेले`, `उच्च`). | Switched immediately; all Marathi labels rendered cleanly. | **PASS** |
| **TC-I18N-03** | Switch Marathi (`mr`) → English (`en`) | UI returns cleanly to English (`My Tasks`, `Add Task`, `All`, `Pending`, `Completed`, `High`). | Switched immediately back to English. | **PASS** |

---

### B. Language Persistence

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-04** | Refresh `/tasks` while in Marathi (`mr`) | `app_language` remains `mr` in `localStorage`; UI stays in Marathi after reload. | Reloaded `/tasks`; Marathi persisted and MySQL tasks reloaded cleanly. | **PASS** |
| **TC-I18N-05** | Navigate between `/tasks`, `/settings`, and `/dashboard` | Selected language persists across all routes. | Language persisted across all navigated routes. | **PASS** |
| **TC-I18N-06** | Sign out and sign back in (`jane.doe@example.com`) | `TaskContext.logout()` preserves `app_language`; `/dashboard` and `/tasks` remain in Marathi after re-login. | After sign-out and live re-login, Marathi remained active on `/dashboard` and `/tasks`. | **PASS** |

---

### C. Task Creation & D. Task Editing (MySQL-Backed)

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-07** | Create task in English (`Complete ML Assignment`, notes `Study regression models`, Priority `High`) | Task saved to MySQL (`POST /api/tasks` `201`/`200`), appears in `/tasks` with `High` badge. | Created and displayed in `/tasks`; persisted across reloads. | **PASS** |
| **TC-I18N-08** | Create task in Hindi (`हिंदी कार्य परीक्षण`, Priority `Low`) | Task saved to MySQL; title remains `हिंदी कार्य परीक्षण`, badge shows `कम`. | Created and displayed with `कम` priority badge. | **PASS** |
| **TC-I18N-09** | Create task in Marathi (`मराठी काम चाचणी`) | Task saved to MySQL; title remains `मराठी काम चाचणी`. | Created and displayed in `/tasks`. | **PASS** |
| **TC-I18N-10** | Edit task in Marathi (change `Complete ML Assignment` Priority `High` → `Medium`) | Modal opens in Marathi (`काम संपादित करा`, `बदल जतन करा`); badge updates to `मध्यम`; title/notes unchanged. | Modal labels rendered in Marathi; priority updated to `मध्यम`; title/notes preserved. | **PASS** |
| **TC-I18N-11** | Toggle task completion status | Checkbox toggles status, `PUT /api/tasks/:id` returns `200`, `Completed` count increments (`2` → `3`). | `PUT /api/tasks/13` returned `200`; `Completed(3)` and `Pending(5)` updated accurately. *(Minor note: no toast banner is shown for row checkbox toggle.)* | **PASS** |
| **TC-I18N-12** | Delete test tasks via confirmation modal | `"Delete Task?"` confirmation appears; deleting removes tasks from MySQL (`DELETE /api/tasks/:id` `200`). | All 3 test tasks deleted cleanly (`200 OK`); seeded count restored to `All(5)`. | **PASS** |

---

### E. Filters & Search

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-13** | Filter tabs (`All`, `Pending`, `Completed`) | Tabs filter list accurately and update counts (`All(8)`, `Pending(5)`, `Completed(3)`). | All three tabs filtered accurately. | **PASS** |
| **TC-I18N-14** | Priority filter (`All Priorities`, `High`, `Medium`, `Low`) | Dropdown filters list by selected priority. | Accurately filtered High, Medium, Low, and All Priorities. | **PASS** |
| **TC-I18N-15** | Search & Clear search (`"ML Assignment"`) | Search narrows list to matching task; Clear search restores full list. | Filtered to `"Complete ML Assignment"` and restored all 8 tasks on Clear search. | **PASS** |

---

### F. Add/Edit Modals & Validation

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-16** | Empty title validation in English | Submitting empty title displays `"Please enter a task title."`. | Validation message `"Please enter a task title."` displayed. | **PASS** |
| **TC-I18N-17** | Empty title validation in Hindi | Submitting empty title displays `"कृपया कार्य का शीर्षक दर्ज करें।"`. | Validation message `"कृपया कार्य का शीर्षक दर्ज करें।"` displayed (`messages.taskTitleRequired`). | **PASS** |

---

### G. User-Entered Task Data Preservation

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-18** | Switch `en` → `hi` → `mr`, reload browser, and open Edit modal | UI labels translate to active language, while `"Complete ML Assignment"` and `"Study regression models"` remain untouched. | Title and description remained `"Complete ML Assignment"` and `"Study regression models"` across all 3 languages, reload, and Edit modal. | **PASS** |

---

### H. English Fallback

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-19** | Verify missing `hi`/`mr` keys fall back to English | Untranslated keys display readable English text (e.g., `Overdue`, `Today`, `Upcoming`, `Add New Task`), never raw key strings. | Zero raw translation keys appeared on screen in `hi` or `mr`; all unmapped keys fell back cleanly to English. | **PASS** |

---

### I. Responsive Design (`1280×800` & `375×812`)

| ID | Test Case | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-I18N-20** | `/tasks` & `TaskModal` in Hindi/Marathi at `1280×800` and `375×812` | No horizontal overflow, no clipped buttons, proper badge alignment, clean Devanagari wrapping. | Verified visually in Chrome at both `1280×800` and `375×812`: zero clipping, zero horizontal scroll, clean wrapping. | **PASS** |

---

## 5. Known Issues, Missing Keys & Recommendations

1. **Keys Missing in `mr.json` (exists in `en.json` & `hi.json`, coordinate with Role 3 — Samiksha):**
   * `actions.clearSearch`, `actions.clearTime`, `actions.testAlarm`
   * `messages.taskTitleRequired`, `messages.unableToSaveTask`
   * `tasks.allPriorities`, `tasks.highPriority`, `tasks.lowPriority`, `tasks.mediumPriority`, `tasks.quickAddToday`, `tasks.quickAddTodayPlaceholder`, `tasks.recentlyAdded`
2. **Fallback-Only Keys Used in `Tasks.tsx`, `TaskModal.tsx`, `TaskRow.tsx` (not yet in `en.json`/`hi.json`/`mr.json`, coordinate with Role 2/3):**
   * `actions.clearFilters`
   * `messages.confirmClearCompletedBody`, `messages.confirmClearCompletedTitle`, `messages.confirmDeleteBody`, `messages.confirmDeleteTitle`
   * `tasks.addNewTask`, `tasks.alarmPaused`, `tasks.alarmSelectTimeHint`, `tasks.alarmSetFor`, `tasks.deleteNamed`, `tasks.dueDateAndTime`, `tasks.editNamed`, `tasks.enterTitlePlaceholder`, `tasks.filterByPriority`, `tasks.filterByStatus`, `tasks.markAsCompleted`, `tasks.markAsPending`, `tasks.noDate`, `tasks.noMatchingSubtitle`, `tasks.noMatchingTitle`, `tasks.notesOptional`, `tasks.overdue`, `tasks.ringAlarmReminder`, `tasks.sortTasks`, `tasks.testAlarmSound`, `tasks.today`, `tasks.toggleTaskAlarm`, `tasks.tomorrow`, `tasks.upcoming`, `tasks.yesterday`
3. **Minor UI Observation:** Toggling a task checkbox in `TaskRow` updates MySQL (`PUT /api/tasks/:id` `200 OK`) and counters immediately, but does not trigger an alert banner in `Tasks.tsx` (unlike Quick Add / Delete / Clear Completed).
4. **Console:** Zero application JS/React errors observed during QA (only an unrelated browser extension message: `Cannot find menu item with id translate-page`).
