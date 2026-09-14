# SiteMaster Pro — Multi-Branch Construction Operations Platform (MERN Stack)

SiteMaster Pro is a production-grade internal operations system built for multi-branch construction enterprises. It manages construction sites (branches), site budgets, threshold-based expense approvals, bilingual voice-driven inventory tracking, GPS-verified progress photo geotagging, cloud document management, and tamper-evident SHA-256 audit trails.

---

## 🚀 Key Architectural Features & Core Modules

### 1. **Role-Based Access Control (RBAC) & Dynamic Query Scoping**
* **Roles Implemented:** `admin`, `site_manager`, `field_engineer`, `auditor`.
* **Query-Level Data Privacy:**
  * **Chief Admin & Auditor:** Global cross-branch visibility across all sites and enterprise financial ledgers.
  * **Site Manager & Field Engineer:** Automatically scoped via Mongoose query middleware to only access assigned branch sites.
* **Admin Profile Switcher / Preview Mode:** Chief Admins can dynamically toggle preview lenses (`Admin`, `Site Manager`, `Field Engineer`, `Auditor`) directly from the top navigation bar to test UI permissions and scoped views. Every profile switch is logged to the audit trail.

### 2. **Bilingual Voice Stock Assistant (Web Speech API + Custom NLP)**
* Field Engineers and Managers can speak stock commands in **Hindi/Hinglish** (e.g., *"40 bori cement aur 12 tan sariya bacha hai"*) or **English**.
* Features live mic waveform animation, speech-to-text transcript processing, material fuzzy matching algorithm, and automated low-stock reorder alerts.

### 3. **Expense Approval Workflow & Tamper-Evident SHA-256 Hashes**
* **Auto-Approval Threshold:** Expenses under **₹5,00,000** are automatically approved.
* **High-Value Sign-Off:** Expenses **≥ ₹5,00,000** route into a pending queue requiring Chief Admin sign-off.
* **Cryptographic Integrity:** Every expense entry generates a unique `SHA-256` integrity hash computed from amount, vendor, category, and date.

### 4. **GPS-Verified Progress Photo Geotagging (Haversine Formula)**
* Computes exact distance in meters between captured photo coordinates and the designated site's latitude/longitude.
* Distance ≤ site geofence radius (e.g., 500m) → **`GPS_VERIFIED`** badge.
* Distance > site geofence radius → **`FLAGGED_FOR_REVIEW`** badge with distance mismatch details and an Admin approval queue.

### 5. **Immutable Audit Trail & Real-Time Socket.io Notifications**
* Automated write-through audit logger records actor name, role, action type, IP address, target entity ID, and SHA-256 signature hash.
* Export compliance reports directly in JSON format.
* Socket.io WebSocket server broadcasts real-time push notifications for low-stock triggers, high-value approval requests, and geofence mismatches.

---

## 🔑 Quick Demo Login Persona Credentials

All users share default password: `password123`

| Persona | Email | Assigned Scope & Role |
| :--- | :--- | :--- |
| **Chief Admin** | `admin@sitemaster.com` | Enterprise-wide access + Admin Profile Switcher Lens |
| **Site Manager (Delhi)** | `manager.delhi@sitemaster.com` | Scoped to Delhi Metro Sky Tower branch |
| **Site Manager (Mumbai)** | `manager.mumbai@sitemaster.com` | Scoped to Mumbai Oceanfront Towers branch |
| **Field Engineer (Delhi)** | `eng.delhi@sitemaster.com` | Delhi site photo & material stock updates |
| **Chief Auditor** | `auditor@sitemaster.com` | Read-only ledger inspection & compliance exports |

---

## 🛠️ Project Structure & Setup

```
sales_crm/
├── client/                 # Vite + React + Tailwind CSS + Recharts
│   ├── src/
│   │   ├── components/    # Navbar, Sidebar, RoleSwitcherModal, VoiceAssistantModal, etc.
│   │   ├── context/       # AuthContext, SocketContext
│   │   ├── pages/         # Dashboard, Branches, Expenses, Materials, Photos, Documents, AuditTrail, Login
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
└── server/                 # Node.js + Express.js + Mongoose + Socket.io
    ├── config/            # db.js
    ├── middleware/        # auth.js, auditLogger.js
    ├── models/            # User, Branch, Expense, Material, Photo, Document, AuditLog, Notification
    ├── routes/            # auth, branch, expense, material, photo, document, auditLog, notification
    ├── utils/             # haversine.js, integrityHash.js, nlpParser.js
    ├── seed.js            # Automated Database Seeder
    ├── server.js          # Main Express & Socket.io server
    └── package.json
```

### Installation & Execution

1. **Start MongoDB:** Ensure MongoDB service (`mongod`) is running on `mongodb://127.0.0.1:27017/sitemaster_pro`.
2. **Seed the Database:**
   ```bash
   cd server
   node seed.js
   ```
3. **Run Backend Server:**
   ```bash
   cd server
   npm run dev
   ```
4. **Run Frontend Client:**
   ```bash
   cd client
   npm run dev
   ```
5. Open browser at `http://localhost:5173`.
