# Nabd UI

The staff interface of Nabd, starting with the login page. Next.js (App Router) + TypeScript + Tailwind, exported as static files so each department's FastAPI can serve it. Fonts are bundled from npm: nothing is loaded from the internet at runtime.

## Run it

1. Start a department node (Windows, from the repo root, with the venv):

   ```powershell
   $env:NABD_HOSPITAL="H-A"; $env:NABD_DEPARTMENT="admission"; $env:NABD_PORT="8101"
   .venv\Scripts\python -m nabd.core
   ```

   The variable is `NABD_DEPARTMENT` (not `NABD_DEPT`).

2. Start the UI:

   ```bash
   cd ui
   npm install
   npm run dev
   ```

   Open http://localhost:3000.

### "Reconstruction des données en cours" and login stays blocked

A node that starts with an empty database is in rebuild mode until it has copied the data of every other department. If you run admission alone, its peers never answer, so it stays in rebuild mode. The login page blocks sign-in during a rebuild (see below). Either start the whole hospital (`python scripts/nabd.py demo`), or end rebuild mode by hand (dev admin token):

```bash
curl -X POST -H "X-Nabd-Admin: admin-dev" http://127.0.0.1:8101/admin/recovery
```

## Which node it talks to

`NEXT_PUBLIC_API_URL` sets the department node, default `http://127.0.0.1:8101` (admission). Copy `.env.example` to `.env.local` to change it. It is read at build time, so a build is made for one department PC.

| Department | Port |
|---|---|
| Admission et urgences | 8101 |
| Cardiologie (ward) | 8102 |
| Laboratoire | 8103 |
| Pharmacie | 8104 |
| Bloc opératoire | 8105 |
| Radiologie | 8106 |
| Maternité | 8107 |

## Build for a department PC

```bash
NEXT_PUBLIC_API_URL=http://127.0.0.1:8103 npm run build   # writes ./out
```

`out/` is plain HTML/JS/CSS. Serve it at the root of the site (assets are referenced as `/_next/...`), for example with FastAPI's `StaticFiles(directory="ui/out", html=True)`. Routes are `/login/` and `/home/` (trailing slash).

## Demo accounts

Synthetic accounts from `fixtures/users.json`. User name = `user_id`, password `nabd-demo`. In `npm run dev`, the login page lists them under the form, and one click fills the form. The list is not included in a production build.

| User name | Who | Department PC |
|---|---|---|
| `H-A-admission_officer` | Amina, admission officer | Admission (8101) |
| `H-A-er_nurse` | Yacine, ER nurse | Admission (8101) |
| `H-A-er_physician` | Dr Kamel, ER physician | Admission (8101) |
| `H-A-ward_nurse` | Sara, cardiology nurse | Ward (8102) |
| `H-A-ward_physician` | Dr Leila, cardiologist | Ward (8102) |
| `H-A-lab_technician` | Mourad, lab technician | Lab (8103) |
| `H-A-lab_biologist` | Dr Nadia, biologist | Lab (8103) |
| `H-A-pharmacist` | Rachid, pharmacist | Pharmacy (8104) |
| `H-A-surgeon` | Dr Farid, surgeon | Surgery (8105) |
| `H-A-or_coordinator` | Hana, OR coordinator | Surgery (8105) |
| `H-A-radiographer` | Bilal, radiographer | Radiology (8106) |
| `H-A-radiologist` | Dr Souad, radiologist | Radiology (8106) |
| `H-A-midwife` | Fatima, midwife | Maternity (8107) |
| `H-A-obstetrician` | Dr Leila, obstetrician | Maternity (8107) |
| `H-A-hospital_manager` | Mourad, hospital manager | any (read-only) |

## What the login page does that the backend does not

- **Wrong department.** `POST /auth/login` succeeds on any node of the hospital. The page then checks the role against `src/api/roles.ts` (a copy of `ROLES` in `nabd/shared/catalog.py`, because `GET /catalog` does not expose it) and refuses with "open the Laboratoire PC" instead of storing the session. Keep the two lists in step.
- **Rebuild mode.** The backend accepts logins while `recovering` is true and refuses commands. The page refuses the login up front, so nobody starts work they cannot save.
- **Lockout.** The backend answers `too many attempts; try again in N s`. The page reads N and shows a live countdown in French or Arabic.

## Pages

| Route | Page | Reads |
|---|---|---|
| `/login/` | Department sign, live state, sign-in | `POST /auth/login`, `GET /auth/me`, `GET /status` |
| `/home/` | Worklist: to do for this department, orders sent and their progress, patients here, held operations, departments not heard from | `GET /worklist` (every 8 s), `GET /resources/Patient` |
| `/patients/` | Every patient this PC knows, searchable by name, NIN or file number (accents ignored) | `GET /resources/Patient` |
| `/patient/?id=…` | Patient file: identity band, current stay and bed, orders with their steps, results, notes and handovers, vitals, treatments, specimens. Every item shows who owns it and how fresh the copy is; "Historique" opens its versions | `GET /resources/{type}?patient=` (only the types the role may read, from `GET /catalog`), `GET /orders/status`, `GET /escrow`, `GET /resources/{type}/{id}/history` |
| `/beds/` | Bed and operating-room boards, counted stock, quotas lent to other departments | `GET /escrow` |
| `/poste/` | This PC: connected / offline / rebuilding, event count, data fingerprint, each department and when it was last heard from | `GET /status` (every 2 s), `GET /parked` |
| `/audit/` | The department's chained audit log with its tamper check, filters | `GET /audit` |
| `/bedside/` | Tablet at the bedside: pick or scan a patient, enter vitals, mark a prescribed medicine given, write a care note. Entries are kept on the tablet (`localStorage`) and sent in order; each carries a `command_id`, so a resend after a Wi-Fi cut is applied once. A refusal stays visible with its reason | `GET /worklist`, `GET /resources/Patient`, `GET /escrow`, `GET /orders/status`, `POST /commands` |
| `/conflicts/` | Decisions the network will not take alone: the same person registered at two hospitals during a partition (merge, admission officers only), and a record with two versions (the owner picks one) | gateway `GET /index/disputes`, `GET /index/patients/{gpid}`, `POST /identity/merge`, `POST /records/{id}/resolve` |
| `/lookup/?gpid=…` | Every record of one network patient, by hospital; open one with a purpose, as on `/shared/` | gateway `GET /index/patients/{gpid}`, `GET /index/inbox`, `POST /access` |
| `/mission/` | Mission control: every department node and gateway of the three hospitals, read every 2 s, with activity bars, Raft leader and quorum, and the shared log as it grows | each node's `GET /status`, each gateway's `GET /status`, gateway `GET /index/log` |
| `/members/` | Hospitals (voting) and partners (non-voting, with what they may publish); propose a partner from its public keys and approve pending ones with the hospital's admin key | gateway `GET /index/members`, `POST /members/propose`, `POST /members/approve` |

The patient file uses a query string (`/patient/?id=`) because a static export has no server to render `/patients/<id>`.

Every read is written to the department's audit log, so the UI asks only for what the role may read, polls slowly, and stops polling while the tab is hidden.

### Known backend issue (worked around in the UI)

`nabd/core/store.py` shares one SQLite connection between threads, and its read methods (`search`, `get`, …) do not take `self.lock`. Parallel reads from one browser can fail with `sqlite3.InterfaceError` / `IndexError` and a 500 (without CORS headers, so the browser reports a network error). `src/api/client.ts` therefore sends one request at a time and retries a failed read once. The real fix is to wrap the reads in `with self.lock:` in the store.

## Layout

```
src/
  app/            routes (one folder per page), root layout, global styles and tokens
  api/            typed client (one request at a time), status and polling hooks, catalog, patients, FHIR helpers, role map
  auth/           session context (token in sessionStorage, restored with GET /auth/me)
  i18n/           fr.ts, ar.ts, operation and step labels, bilingual department names, date formats
  components/     shell (green rail), department sign, provenance tag, order track, history panel, demo accounts
  screens/        Login, Worklist, Patients, PatientFile, Beds, Poste, Audit
```

`next dev` writes an `AGENTS.md` here by itself (Next.js agent notes). It can be committed or ignored.
