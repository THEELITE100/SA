# SecureID - IAM Authentication & Registration System

A authentication system. Implements secure registration, login, OTP based MFA, session management, and JWT authentication.

## ✨ Features

### Registration Flow
- Full registration form with real time validation
- Email OTP verification (6-digit code)
- SMS OTP verification (6-digit code)
- Password strength indicator with live feedback
- Terms & Conditions acceptance
- Registration success screen with checklist

### Login Flow
- Email/username and password authentication
- Show/hide password toggle
- "Remember me" functionality
- Google OAuth placeholder (UI ready)
- Invalid credential handling with visual feedback
- MFA challenge after successful credentials

### OTP / MFA
- Server generated 6-digit OTPs
- OTP expiry timer (5 minutes)
- Resend code functionality with cooldown (25 seconds)
- Maximum 3 verification attempts
- Single use OTPs (invalidated after verification)
- Visual error states for wrong/expired codes

### Session Management
- Server-side sessions with secure cookies
- `HttpOnly`, `Secure`, `SameSite=strict` cookie attributes
- Session expiry (24 hours default, 7 days with "Remember me")
- `/api/me` - Get current user
- `/api/logout` - Invalidate session

### JWT Authentication
- Separate `/api/token` endpoint for JWT issuance
- Short-lived JWT tokens (15 minutes)
- `/api/protected` - JWT-protected resource
- Bearer token validation
- No localStorage token storage (security best practice)

### Security
- Password hashing with bcrypt (12 rounds)
- OTP hashing with SHA-256 (stored as hash only)
- Account lockout after 5 failed login attempts (15 min)
- Helmet.js for security headers
- CSP (Content Security Policy)
- XSS protection headers
- Input validation and sanitization
- Simulated email/SMS delivery (console output)

---

## 📁 Project Structure

```
secureid-auth/
├── server.js                 # Express backend (all APIs)
├── package.json              # Dependencies & scripts
├── .env                      # Environment variables
├── .gitignore               # Git ignore rules
├── README.md                # This file
│
└── public/                  # Static frontend files
    ├── index.html            # Single Page Application
    ├── css/
    │   └── styles.css        # Complete responsive styles
    └── js/
        └── app.js            # Frontend logic & API calls
```

---

## 🔧 Prerequisites

- **Node.js** >= 16.0.0
- **npm** >= 8.0.0

---

## 🚀 Installation

1. **Clone or extract the project:**
   ```bash
   cd secureid-auth
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

---

## ▶️ Running the Application

### Development Mode
```bash
npm run dev
```
Uses `nodemon` for auto-restart on file changes.

### Production Mode
```bash
npm start
```

The server will start at `http://localhost:3000`


## 📄 License

MIT License