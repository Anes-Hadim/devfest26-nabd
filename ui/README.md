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

## Layout

```
src/
  app/            routes: / (redirect), /login, /home, root layout and global styles
  api/            typed client, /status polling hook, role -> department map
  auth/           session context (token in sessionStorage, restored with GET /auth/me)
  i18n/           fr.ts, ar.ts, bilingual department and hospital names
  components/     department sign, language switch, demo accounts
  screens/        Login.tsx, Home.tsx
```

`next dev` writes an `AGENTS.md` here by itself (Next.js agent notes). It can be committed or ignored.
