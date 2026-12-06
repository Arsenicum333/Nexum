# Nexum [In Progress]

Chat platform that you never asked, but always wanted.

## Prerequisites

- Node.js 24+
- Docker Desktop

## Project Setup

Install the frontend and backend dependencies:
```bash
cd frontend
npm install

cd src-pwa
npm install

cd ../../backend
npm install
```

Create the backend environment file and generate the app key (still in `backend`):
```bash
cp .env.example .env
node ace generate:key
```
On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

The defaults in `backend/.env.example` match the PostgreSQL container from
`docker-compose.yml`, so no other changes are needed for local development.

The frontend works without an environment file and talks to
`http://localhost:3333/api/v1`. To point it elsewhere, copy
`frontend/.env.example` to `frontend/.env` and set `VITE_API_URL`.

## Database

Start PostgreSQL from the project root:
```bash
docker compose up -d postgres
```

The default connection uses database `nexum`, user `user`, and password `password`.
These values can be overridden with `DB_DATABASE`, `DB_USER`, `DB_PASSWORD`, and `DB_PORT` in `backend/.env`.

On a fresh clone, start the backend once so AdonisJS generates its files in
`backend/.adonisjs` (the `ace` commands below need them). Stop it with `Ctrl+C`
when it prints `started HTTP server`:
```bash
cd backend
npm run dev
```

Run the database migrations:
```bash
node ace migration:run
```

Seed a repeatable local development dataset:
```bash
node ace db:seed
```

The seed creates the `Nexum` workspace, its initial channels, and the users
`demo@example.com`, `alex@example.com`, and `mariya@example.com`. Their password
is `password123`. New workspaces start with an empty channel list.

Newly registered users are not in any workspace. They can create their own, or a
workspace member can add them by nickname with the "Add people to workspace"
button next to the workspace name.

Check the database container:
```bash
docker compose ps
```

Stop PostgreSQL when it is no longer needed:
```bash
docker compose down
```

## Development

Run the frontend and backend in separate terminals.

**Frontend (Quasar):**
```bash
cd frontend
npm run dev       # SPA
npm run dev:pwa   # PWA
```
The SPA opens at `http://localhost:9000`, the PWA at `http://localhost:9200`.
To install the PWA, use Chrome or Edge (Firefox desktop does not install PWAs).

**Backend (AdonisJS):**
```bash
cd backend
npm run dev
```
The API runs at `http://localhost:3333`.

## Build

**Frontend:**
```bash
cd frontend
npm run build       # SPA
npm run build:pwa   # PWA
```

**Backend:**
```bash
cd backend
npm run build
```
