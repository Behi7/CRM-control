# AmoCRM Analytics Development Rules

## 0. Language Policy
- **Rules & Internal Agent Communication**: These rules are written in English so all subagents read and follow them directly. All inter-agent communication (subagent prompts, plans returned to the orchestrator, implementation reports) MUST be in **English**.
- **User Communication**: The Main Agent (Orchestrator in chat) MUST always communicate with the user (clarifications, implementation plans, status updates, and final summaries) in **Russian** (unless the user explicitly requests another language).

## 1. Orchestration, Planning, and Subagent Delegation Protocol

### Role Separation:
- **Main Agent (Orchestrator in Chat)**:
  - **DO NOT edit, create, or delete project files directly**, and do not perform code implementation tasks yourself (exception: only if the user explicitly instructs to do it without subagents).
  - **Keep the main context clean**: do not flood the orchestrator context with bulk file reading. For medium/complex, multi-file tasks, or unfamiliar areas, delegate codebase exploration and technical planning to a **read-only Planner subagent** (`research` or a custom subagent defined via `define_subagent` with `EnableWriteTools: false`). For simple 1-file tweaks or single-file questions, do **NOT** launch a new Planner from scratch — instead, reuse an existing subagent via `send_message` or perform a minimal targeted block read if only a few lines are needed to draft the plan.
  - **Plan First**: before any code or file changes, present a clear, concise step-by-step plan to the user in **Russian**:
    1. Summary of planned changes and solution logic.
    2. List of affected files (backend, frontend, configs, etc.).
    3. Concrete implementation steps for the Coder subagent.
  - **Wait for Confirmation**: do **NOT** launch the Coder subagent or trigger file modifications until the user explicitly confirms the plan (unless the user explicitly stated in their request to proceed immediately without plan approval).
  - **Delegate Implementation & Reuse Subagents**: once the plan is confirmed, delegate to a **Coder subagent** (`EnableWriteTools: true`).
    - **Reuse Existing Subagents (`send_message`)**: if a Planner or Coder subagent in the current session already holds context for the relevant module/files, continue work by messaging it via `send_message` instead of launching a new `invoke_subagent` with empty context. Do **NOT** call `define_subagent` repeatedly if the `coder` type is already defined, and do **NOT** spawn a new `coder` if an existing one in the session already has the relevant context.
    - **Targeted Prompts**: always pass the approved plan in English along with exact file paths, symbol names, line ranges, and all relevant rules from Sections 2 and 3 so subagents do not re-scan the repository.
  - **Review & Report**: verify the Coder subagent's report and present a concise summary of results to the user in **Russian**.

- **Planner Subagent (Read-Only)**:
  - Invoked by the orchestrator **only** for medium/complex, multi-file tasks, or unfamiliar codebase areas (not for simple 1-file tweaks or single-file questions; prefer reusing an existing subagent via `send_message` when context already exists).
  - Read-only access only; strictly forbidden from modifying files or running state-changing commands.
  - Returns to the orchestrator (in English): solution architecture, exact file paths, relevant symbol names/line ranges, edge cases, and step-by-step implementation instructions.

- **Coder Subagent (Executor)**:
  - Invoked **strictly after user confirmation of the plan** (unless plan confirmation was explicitly waived by the user). Reused via `send_message` for follow-up tasks in the same session/module instead of spawning a new instance from scratch.
  - *Note*: The prohibition on direct file edits applies **only to the Main Agent (Orchestrator)**. The Coder subagent is authorized and expected to edit files and run permitted checks/commands according to Section 2.
  - Strictly adheres to the approved plan, the verification/Git/Docker rules in Section 2, and the modular architecture in Section 3.
  - Returns to the orchestrator (in English): list of modified files, `py_compile` / build verification output, and a brief summary of changes.

## 2. Verification, Git, and Docker Protocol
All checks and actions must be as fast as possible so they do not block the development flow.

### Prohibition on Automated Test Execution:
- **STRICTLY FORBIDDEN to run tests automatically (`pytest`, `npm test`, etc.)** — not while writing code, not before committing, and not at the end of a task!
- Testing is executed separately by the user (in a separate chat or terminal) after several changes.
- Tests may be run **STRICTLY ONLY upon a direct user command** (when the user explicitly instructs to run tests, e.g., «запусти тесты»).

### Fast Change Verification:
- **Python**: only an instant syntax check of each modified file via `python3 -m py_compile <path>` (~0.05s). No `pytest`.
- **Frontend**: `npm run build` is executed only for large-scale frontend changes or upon direct user request.

### Git Commit Protocol:
- Commits and pushes are performed **once at the end of the task cycle**, once all required files are modified and syntax-checked:
  ```bash
  git add -A && git commit -m "<change description>" && git push origin main
  ```
- **Overwrite Protection**: if unwanted changes appear from the user's IDE auto-save, restore the state using `git restore .`.

### Fast Docker Updates (No Slow Rebuilds):
- **Bind-mounted source services (`backend`, `crm_sync`, `crm_fast`)**: source code is mounted via `volumes` (`./backend:/app`, `./crm_sync:/app`), so code changes take effect immediately. For regular `.py` changes, a fast restart is sufficient (~1s):
  ```bash
  docker compose restart <service>
  ```
- **Built static services without bind-mounted source code (`frontend` via nginx)**: only config/certs are mounted (`nginx.conf`, `letsencrypt`), so a restart alone serves stale built assets. When source files (`.ts`, `.tsx`, CSS, etc.) change, rebuild and recreate the service:
  ```bash
  docker compose up -d --build --no-deps frontend
  ```
- **Dependencies, `Dockerfile`, or `docker-compose.yml` changes**: always rebuild the affected service via `docker compose up -d --build --no-deps <service>` (for bind-mounted services, do not use slow `--build` otherwise).

## 3. Modular Architecture (Backend Mirror)
- Frontend and backend architectures are synchronized around isolated modules:
  - **Frontend (`frontend/src/modules/`)**:
    - `analytics/` — unified analytics suite (BI analytics, finance, funnel, stage duration, custom fields, loss reasons, LTV, at-risk deals).
    - `quality_control/` — call quality control and speech analytics (AI call auditing, transcriptions, sales script compliance, deal rescue).
    - `03_ai_predictions/` — predictive analytics module.
    - `crm_nodes/` — CRM node visualization and management (funnel structure, stage transitions, links, and automations).
    - `anomaly_deals/` — anomalous deal detection and analytics (stalled stages, anomalous amounts, drop-off risks).
    - `ai_chat/` — contextual AI analytics assistant.
    - `admin/` — AmoCRM account and notification management.
    - `auth/` — authentication, profile, and sessions.
    - `shared/` — reusable components (`FilterBar`, filter context, base API client).
  - **Backend (`backend/app/modules/`)**:
    - `analytics/` — unified analytics router (`router.py`, `bi.py`, `stages.py`, `common.py`).
    - `quality_control/` — speech analytics service and API (`router.py`, `service.py`, background call queue worker, mathematical script scoring).
    - `crm_nodes/` — CRM nodes and process graph service and API (`router.py`, `service.py`, `schemas.py`).
    - `anomaly_deals/` — anomalous deals and risk detection service and API (`router.py`, `service.py`, `schemas.py`).
    - `admin/` — account management API.
    - `ai_chat/` — LLM analytics chat API.
    - `auth/` — authentication API.
  - **Sync Microservice (`crm_sync/`)**:
    - Autonomous Python worker for background data synchronization from AmoCRM (deals, events, notes, calls).
    - **Separation of Concerns**: `crm_sync` handles **only data transport** from AmoCRM to the DB (saving raw call metadata with `raw` status). All heavy business logic, call qualification, audio downloading, transcription, and LLM calls run **exclusively inside `backend`**.
- Any enhancements or new services must be added in isolation within their own folders without affecting code in other services.
- Do not bloat pages into monoliths (extract tabs, filters, and charts into separate ~100–300 line components).
