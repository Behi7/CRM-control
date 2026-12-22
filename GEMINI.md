# AmoCRM Analytics Development Rules

## 0. Language Policy
- **Rules & Inter-Agent**: Always **English** (prompts, plans, reports).
- **User**: Main Agent (Orchestrator) always replies in **Russian** unless requested otherwise.

## 1. Orchestration & Subagent Protocol
- **Orchestrator**: Do NOT edit/create/delete files or implement code directly (unless explicitly waived).
- **Keep Context Clean**: Delegate multi-file/unfamiliar exploration to a read-only Planner (`research` or `EnableWriteTools: false`). For 1–2 known files, use `codegraph_explore` or targeted line-range reads instead.
- **Plan First**: Before any edits, present a concise Russian plan (summary, affected files, Coder steps) and wait for explicit user confirmation (unless waived).
- **Coder Delegation**: Invoke `coder` (`EnableWriteTools: true`) with targeted English prompts (paths, symbols, line ranges, relevant Sections 2–3 rules). Do NOT repeat `define_subagent` if `coder` already exists.
- **Subagent Lifecycle (anti-bloat)**:
  - Reuse an existing subagent via `send_message` **only** for follow-ups on the **same task/module**.
  - Spawn a **fresh** subagent for a new unrelated task, module/layer switch, or heavy context (with `codegraph_explore`, fresh beats a bloated 80–90% context).
  - Split large full-stack tasks into separate backend and frontend `coder` subagents (parallel when independent).
- **Review & Report**: Verify Coder's English report (`py_compile`/build, changed files) and summarize concisely in Russian.
- **Code Exploration**: Use `codegraph` MCP (`codegraph_explore`) first for symbols, callers/callees, and cross-file dependencies instead of broad grep/full-file reads. Read files >~500 lines using targeted `StartLine`/`EndLine` ranges.

## 2. Verification, Git & Docker
- **NO Automated Tests**: Strictly forbidden to run `pytest`, `npm test`, etc. automatically. Run tests **only** on explicit user command (e.g., «запусти тесты»).
- **Fast Verification**: `python3 -m py_compile <path>` for modified `.py` files; `npm run build` only for large frontend changes or explicit user request.
- **Git**: Commit & push once at end of cycle: `git add -A && git commit -m "<desc>" && git push origin main`. Revert unwanted IDE auto-save edits via `git restore .`.
- **Docker**:
  - Bind-mounted (`backend`, `crm_sync`, `crm_fast`): `docker compose restart <service>` for regular `.py` changes.
  - Built static (`frontend`, nginx): `docker compose up -d --build --no-deps frontend` for `.ts`/`.tsx`/CSS changes.
  - Deps, `Dockerfile`, or `docker-compose.yml`: `docker compose up -d --build --no-deps <service>`.

## 3. Modular Architecture
Mirrored isolated modules (use `codegraph_explore` to discover files/symbols):
- **Frontend (`frontend/src/modules/`)**: `analytics`, `quality_control`, `03_ai_predictions`, `crm_nodes`, `anomaly_deals`, `ai_chat`, `admin`, `auth`, `call_pins`, `managers`, `telegram_bots`
- **Backend (`backend/app/modules/`)**: `analytics`, `quality_control`, `crm_nodes`, `anomaly_deals`, `admin`, `ai_chat`, `auth`, `call_pins`, `managers`, `telegram_bots`
- **Sync (`crm_sync/`)**: AmoCRM transport only (saves raw metadata/calls as `raw`); all heavy logic (qualification, audio download, transcription, LLM) runs **exclusively in `backend`**.
- Keep changes isolated in their module folder; avoid monolithic pages (extract tabs/filters/charts into ~100–300 line components).
