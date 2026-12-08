# SiteMaster Pro

Construction site operations CRM. Master admins manage sites, staff, stock transfers and audit corrections. Supervisors work with assigned sites to log activity, record stock use and submit requests. Admins review pending requests and manage payment phases and finance records for their assigned sites.

## Local setup

The backend is in this repository. The Vite frontend is a separate Git checkout under `frontend/`. Install dependencies in each directory with `npm ci`.

Set these variables in `backend/.env` locally and in the backend service configuration for deployment.

- `MONGODB_URI` ? MongoDB driver URI for the CRM database.
- `JWT_SECRET` and `JWT_REFRESH_SECRET` ? separate randomly generated secrets.
- `PORT` ? optional, defaults to `5000`.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` ? configure together for hosted photos.

Run `npm run dev` in `backend/` and `frontend/`. Vite serves on port `3000` and forwards local `/api` calls to port `5000`. Stock transfers require MongoDB transactions, so use Atlas or a local replica set.

## Deployment

For a separate frontend deployment, set `VITE_API_BASE_URL` to the backend origin before building. If your host rewrites `/api` to the backend, you can keep the frontend default. Configure the backend secrets in the hosting environment and build both repositories separately.

`GET /health` checks whether the API process responds. `GET /ready` checks configuration and database connectivity. A database outage returns HTTP 503 from readiness and data endpoints while the HTTP process stays up. The app uses the database in `MONGODB_URI`. An empty database needs a master admin to be provisioned before first login. The fixture seed is for disposable test databases.

If Atlas reports an authentication failure, confirm the **database user**, its password, its access to the intended database, and any URL encoding required in the driver URI. If Atlas reports a network access failure, verify the deployed backend's outbound connectivity and approved access to Atlas. Check readiness from the deployed backend after updating configuration.

## Checks

Run `npm run build` in the frontend. The backend integration script `node test_integration.js` writes a stock transfer and expects demo fixtures. Use it only with an isolated seeded server. Set `TEST_API_URL` to that local server when it uses a port other than `5000`.
