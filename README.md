# TO-DO APP — Full-Stack Task Management Platform

A collaborative full-stack To-Do Web Application built with a **React + TypeScript + Vite** frontend, a **Python Flask** REST API secured with **JWT** and **`bcrypt`**, and a **MySQL** relational database supporting **User / Admin Role-Based Access Control (RBAC)**.

---

## Tech Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7, Motion, Lucide React |
| **Reminders & Client State** | Context API, Web Audio API (alarm chime synthesizer), Browser Notifications API, `localStorage` offline fallback |
| **Backend API** | Python, Flask, Flask-JWT-Extended, Flask-CORS, `bcrypt`, `python-dotenv` |
| **Database** | MySQL 8.0+ / MariaDB 10.3+ (`InnoDB`, `utf8mb4`), `mysql-connector-python` / PyMySQL |
| **Architecture & QA** | RESTful APIs, Role-Based Access Control (`user` / `admin`), Git feature-branch workflow, structured QA docs |

---

## Key Features

- **Authentication & Role-Based Access Control (RBAC)**:
  - JWT-authenticated registration (`password >= 8` chars) and login with `bcrypt` password hashing.
  - Role-protected routes (`user` and `admin`) plus an **Admin Panel** (`/admin`) with system statistics, user role management, user deletion, and a cross-user task overview.
- **Task Management & Productivity Views**:
  - Create, edit, complete, delete, search, filter (`All` / `Pending` / `Completed` + priority filter), and sort (`Due Date`, `Priority`, `Recently Added`) tasks.
  - Quick inline task creation bar on **My Tasks**.
  - **Dashboard** with live KPI cards, completion rate, weekly productivity chart, and **Calendar** view for per-day scheduling.
- **Due Time & Alarm Reminders**:
  - Schedule optional due times (`+5m`, `+1h`, or custom time) when adding or editing a task.
  - Automatic in-browser Web Audio alarm chime and notification alert when a task is due, with an interactive ringing dialog (**Mark Done**, **Snooze 5m**, **Dismiss**).
- **Theming & Offline Resilience**:
  - Light & Dark modes, 4 accent color themes (`Sunset Orange`, `Warm Amber`, `Forest Green`, `Cobalt Blue`), multi-tab session sync, and automatic `localStorage` fallback when the local Flask backend is offline.

---

## Team Roles & Responsibilities

| Member Name | Assigned Task | Git Branch | Target Folder |
| :--- | :--- | :--- | :--- |
| **Namit Yadav** | Develop the frontend for TO-DO APP | `feature/frontend` | `frontend/` |
| **Shivani Krishnakumar Gupta** | Connect the frontend with the backend APIs and ensure data is exchanged correctly | `feature/integration` | `frontend/services/` & `backend/` |
| **Kirti Nair** | Database setup for TO-DO APP and merge everything at the end in Git | `feature/database` | `database/` (and final GitHub PR merges) |
| **Gayatri Ganesh Gaikwad** | Develop the backend including APIs for adding, viewing, updating, and deleting tasks | `feature/backend-api` | `backend/` |
| **Samiksha Sangram Patil** | UI/UX design for To-Do App screens (Login, Dashboard, Add Task, Task List) | `feature/ui-ux` | `docs/ui-ux/` & `frontend/styles/` |
| **Aayush Ananda Achare** | Test all app features, identify bugs, prepare test cases, and maintain project docs | `feature/testing-docs` | `docs/` |

---

## Project Structure

```text
.
├── backend/                  # Python Flask REST API
│   ├── app.py                # Flask entry point & blueprint registration
│   ├── config.py             # Environment configuration
│   ├── db.py                 # MySQL connection helper
│   ├── middleware/           # JWT role_required RBAC decorator
│   ├── routes/               # auth_routes.py, task_routes.py, admin_routes.py
│   ├── utils/                # bcrypt password hashing & verification
│   ├── .env.example          # Backend environment variables template
│   └── requirements.txt      # Python dependencies
├── database/                 # MySQL database scripts
│   ├── schema.sql            # todo_app database, users & tasks tables (InnoDB, utf8mb4)
│   └── seed.sql              # Seeded admin & user accounts + sample tasks
├── docs/                     # QA & UI/UX documentation
│   ├── bug-report.md         # Defect log & bug reports
│   ├── test-cases.md         # Functional, RBAC & integration test cases
│   └── ui-ux/                # Style guide & wireframes
├── public/                   # Static assets (favicon.svg)
├── src/                      # React + TypeScript + Vite frontend
│   ├── components/           # AppShell, Sidebar, TaskModal, TaskRow, AlarmOverlay, ProductivityChart
│   ├── context/              # TaskContext (JWT auth, Flask API + offline fallback, alarm scheduler, theme)
│   ├── lib/                  # api.ts, alarm.ts, storage.ts, date.ts
│   ├── pages/                # Login, Dashboard, Tasks, Calendar, Admin, Settings
│   ├── types/                # Shared TypeScript interfaces
│   ├── App.tsx               # Route configuration & User/Admin guards
│   └── index.css             # Tailwind CSS v4 theme & accent overrides
├── .env.example              # Frontend environment variables template
├── package.json              # Frontend dependencies & scripts
└── README.md                 # Project overview & setup documentation
```

---

## Getting Started

### Prerequisites
- **Node.js** 18+ and `npm`
- **Python** 3.10+ and `pip`
- **MySQL** 8.0+ (or MariaDB 10.3+)

### 1. Database Setup (MySQL)

```bash
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

**Seeded Accounts** (password for all: `Password123!`):
- **Admin**: `admin@todoapp.com` (`role: admin`)
- **User**: `jane.doe@example.com` (`role: user`)
- **User**: `john.smith@example.com` (`role: user`)

### 2. Backend Setup (Flask API)

```bash
cd backend
cp .env.example .env
```

Update `backend/.env` with your local database and JWT secrets:
```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=todo_app
SECRET_KEY=your_flask_secret_key
JWT_SECRET_KEY=your_jwt_secret_key
```

Install dependencies and start Flask:
```bash
pip install -r requirements.txt
python app.py
```

The backend API runs at `http://127.0.0.1:5000`.

### 3. Frontend Setup (React + Vite)

From the project root (or `frontend/` directory):
```bash
npm install
cp .env.example .env
# Optional: set VITE_API_BASE_URL="http://127.0.0.1:5000"
npm run dev
```

The frontend runs at `http://localhost:3000`. If the Flask server is not running locally, the frontend automatically falls back to browser `localStorage` so all UI features remain usable.

### Build & Type Check
```bash
npm run lint    # TypeScript check (tsc --noEmit)
npm run build   # Production Vite build
```

---

## API Endpoint Summary

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Verify backend API status |
| `POST` | `/api/auth/register` | Public | Register a new user (`password >= 8` chars) |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue JWT token |
| `GET` | `/api/tasks` | Authenticated | Fetch tasks belonging to the current user |
| `POST` | `/api/tasks` | Authenticated | Create a new task |
| `PUT` | `/api/tasks/:id` | Authenticated | Update task title, description, status, priority, or due date |
| `DELETE` | `/api/tasks/:id` | Authenticated | Delete a task belonging to the current user |
| `POST` | `/api/tasks/check-duplicate` | Authenticated | Check if a task is a duplicate (local + Groq semantic) |
| `POST` | `/api/ai/compare-subtasks` | Authenticated | Compare Groq vs Gemini subtask suggestions side-by-side |
| `GET` | `/api/admin/stats` | Admin only | Retrieve system-wide user and task counts |
| `GET` | `/api/admin/users` | Admin only | List all registered users |
| `PUT` | `/api/admin/users/:id/role` | Admin only | Update a user's role (`user` / `admin`) |
| `DELETE` | `/api/admin/users/:id` | Admin only | Delete a user account (cascades user's tasks) |
| `GET` | `/api/admin/tasks` | Admin only | View all tasks across all users |

---

## AI Features

### 1 — Duplicate Task Detector
Automatically detects exact and semantic duplicate tasks when creating or editing. Uses a 3-stage pipeline: exact normalisation → multi-signal fuzzy similarity (Damerau-Levenshtein + Gestalt + trigram Jaccard) → Groq semantic analysis (`openai/gpt-oss-120b`).

> **API Selection Benchmark (Groq vs. Google Gemini):** Both APIs were evaluated side-by-side on 10 identical live test cases (exact, case/whitespace, semantic paraphrases, typos, and false-positive traps). Both achieved **10/10 accuracy**, but **Groq (`openai/gpt-oss-120b`)** averaged **1,333 ms** vs. **18,833 ms** for Gemini (`gemini-3-flash-preview`) — **14.1× faster** — with cleaner score separation on non-duplicates (`0.04–0.18` vs. `0.15–0.65`). Groq is therefore used exclusively for real-time duplicate detection.

### 2 — AI Model Comparison (Groq vs Gemini)
Navigate to **AI Compare** in the sidebar. Select any pending task (or type a custom one) and click **Compare Groq vs Gemini**. Both APIs receive the same prompt simultaneously and return:
- A one-sentence AI summary of the task
- Exactly 5 actionable subtasks with descriptions and time estimates
- Real measured response time

A comparison table and automatic winner selection are shown below the two panels. Use the **Apply Subtasks to Task** button on either panel to add the checked subtasks directly to your task list.

**Environment variables required (add to `backend/.env`):**

```env
# Groq (also powers duplicate detection)
GROQ_API_KEY=gsk_...            # https://console.groq.com/keys
GROQ_MODEL=openai/gpt-oss-120b

# Gemini (required for AI Compare)
GEMINI_API_KEY=AIza...          # https://aistudio.google.com/apikey
GEMINI_MODEL=gemini-3-flash-preview
```

Both APIs operate independently — if one fails, the other panel still shows results.

---

## Documentation & QA

- **Test Cases**: [`docs/test-cases.md`](docs/test-cases.md)
- **Bug Report**: [`docs/bug-report.md`](docs/bug-report.md)
- **UI/UX Style Guide**: [`docs/ui-ux/style-guide.md`](docs/ui-ux/style-guide.md)
