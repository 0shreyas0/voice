# SilentSignal — Test Accounts & Credentials

This document lists all seeded accounts, roles, credentials, and their respective login URLs.

---

## 📱 User Accounts

Used for the **Mobile Distress App** and **User Web Dashboard**.

| Role | Email | Password | Allowed Apps / URLs | Description |
|---|---|---|---|---|
| **End User (Demo)** | `demo@silentsignal.dev` | `demo-password-123` | • Mobile App: [http://localhost:8081](http://localhost:8081)<br>• User Web: [http://localhost:5173](http://localhost:5173) | Pre-configured with trusted contact (*Priya*), medium sensitivity, and code word setup. |
| **New User** | *(Any valid email)* | *(Your password)* | • Click **"Create an account"** on login screen | Creates a new user record in PostgreSQL via `POST /api/auth/signup`. |

---

## 🛡️ Admin & Operator Accounts

Used for the **Admin & Security Operations Dashboard** ([http://localhost:5174](http://localhost:5174)).

| Role | Email | Password | Access Level & Permissions |
|---|---|---|---|
| **Operator** | `operator@silentsignal.dev` | `operator-password-123` | • View real-time alert triage queue<br>• Claim & assign distress incidents<br>• Acknowledge & resolve active alerts<br>• Add incident review notes |
| **Admin** | `admin@silentsignal.dev` | `admin-password-123` | • All Operator permissions<br>• Configure automated routing rules<br>• Set escalation timeout thresholds<br>• Access daily analytics & system health |
| **Super Admin** | `super@silentsignal.dev` | `super-password-123` | • Full system access<br>• Manage admin & operator accounts<br>• View complete immutable audit logs<br>• System-wide policy management |

---

## 🌐 Quick Links

| Service | URL | Default Role |
|---|---|---|
| **Mobile App (Web)** | [http://localhost:8081](http://localhost:8081) | `demo@silentsignal.dev` |
| **User Dashboard** | [http://localhost:5173](http://localhost:5173) | `demo@silentsignal.dev` |
| **Admin Dashboard** | [http://localhost:5174](http://localhost:5174) | `operator@silentsignal.dev` / `admin@silentsignal.dev` |
| **User API Docs (Swagger)** | [http://localhost:8000/docs](http://localhost:8000/docs) | — |
| **Admin API Docs (Swagger)** | [http://localhost:8001/docs](http://localhost:8001/docs) | — |
| **Agents API Docs (Swagger)** | [http://localhost:8002/docs](http://localhost:8002/docs) | — |
