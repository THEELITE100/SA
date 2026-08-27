const express = require('express');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const helmet = require('helmet');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// In-memory storage
const users = new Map();
const challenges = new Map();
const sessions = new Map();
const loginAttempts = new Map();

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"],
    },
  },
}));

app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'fallback-secret',
  resave: false,
  saveUninitialized: false,
  name: 'sid',
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// Security middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// Helper functions
function generateOTP() {
  return crypto.randomInt(100000, 999999).toString();
}

function hashOTP(otp) {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

function createChallenge(userId, channel) {
  const otp = generateOTP();
  const challengeId = crypto.randomUUID();
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes

  const challenge = {
    challengeId,
    userId,
    channel,
    otpHash: hashOTP(otp),
    expiresAt,
    attempts: 0,
    maxAttempts: 3,
    verified: false,
    createdAt: Date.now()
  };

  challenges.set(challengeId, challenge);

  // Simulate delivery
  const user = users.get(userId);
  const destination = channel === 'email' ? user.email : user.mobile;
  console.log(`\n[SIMULATED ${channel.toUpperCase()}]`);
  console.log(`To: ${destination}`);
  console.log(`OTP: ${otp}`);
  console.log(`ChallengeID: ${challengeId}`);
  console.log(`Expires: ${new Date(expiresAt).toISOString()}\n`);

  return { challengeId, otp };
}

function validateChallenge(challengeId, otp) {
  const challenge = challenges.get(challengeId);
  if (!challenge) return { valid: false, error: 'Challenge not found' };

  if (challenge.verified) {
    return { valid: false, error: 'OTP already used' };
  }

  if (Date.now() > challenge.expiresAt) {
    return { valid: false, error: 'OTP expired' };
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    return { valid: false, error: 'Maximum attempts reached' };
  }

  challenge.attempts++;

  const otpHash = hashOTP(otp);
  if (otpHash !== challenge.otpHash) {
    const remaining = challenge.maxAttempts - challenge.attempts;
    if (remaining <= 0) {
      return { valid: false, error: 'Maximum attempts reached. Please request a new code.' };
    }
    return { valid: false, error: `Invalid code. You have ${remaining} attempt${remaining !== 1 ? 's' : ''} left.` };
  }

  challenge.verified = true;
  return { valid: true, challenge };
}

function sanitizeUser(user) {
  const { password, ...safe } = user;
  return safe;
}

function authenticateSession(req, res, next) {
  if (req.session && req.session.userId && users.has(req.session.userId)) {
    req.user = users.get(req.session.userId);
    next();
  } else {
    res.status(401).json({ error: 'Unauthorized' });
  }
}

function authenticateJWT(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-jwt-secret');
    const user = users.get(decoded.userId);
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ==================== REGISTRATION API ====================

// Step 1: Register user
app.post('/api/register', async (req, res) => {
  try {
    const { fullName, email, mobile, password } = req.body;

    // Validation
    if (!fullName || !email || !mobile || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    // Check existing
    for (const user of users.values()) {
      if (user.email === email) {
        return res.status(409).json({ error: 'Email already registered' });
      }
      if (user.mobile === mobile) {
        return res.status(409).json({ error: 'Mobile number already registered' });
      }
    }

    const userId = crypto.randomUUID();
    const hashedPassword = await bcrypt.hash(password, 12);

    const user = {
      userId,
      fullName,
      email,
      mobile,
      password: hashedPassword,
      emailVerified: false,
      mobileVerified: false,
      mfaEnabled: false,
      mfaSecret: null,
      createdAt: new Date().toISOString()
    };

    users.set(userId, user);

    // Generate email OTP
    const { challengeId } = createChallenge(userId, 'email');

    res.status(201).json({
      message: 'Registration initiated. Please verify your email.',
      challengeId,
      userId,
      nextStep: 'email-verification'
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Step 2: Verify Email OTP
app.post('/api/verify-email-otp', (req, res) => {
  try {
    const { challengeId, otp, userId } = req.body;

    if (!challengeId || !otp) {
      return res.status(400).json({ error: 'Challenge ID and OTP are required' });
    }

    const result = validateChallenge(challengeId, otp);

    if (!result.valid) {
      const challenge = challenges.get(challengeId);
      const isExpired = challenge && Date.now() > challenge.expiresAt;
      const isMaxAttempts = challenge && challenge.attempts >= challenge.maxAttempts;

      return res.status(400).json({
        error: result.error,
        expired: isExpired,
        maxAttempts: isMaxAttempts,
        attempts: challenge ? challenge.attempts : 0
      });
    }

    const user = users.get(result.challenge.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.emailVerified = true;

    // Generate SMS OTP next
    const smsResult = createChallenge(user.userId, 'sms');

    res.json({
      message: 'Email verified successfully',
      challengeId: smsResult.challengeId,
      nextStep: 'sms-verification'
    });

  } catch (error) {
    console.error('Email verification error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Resend Email OTP
app.post('/api/send-email-otp', (req, res) => {
  try {
    const { userId } = req.body;
    const user = users.get(userId);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Clean old challenges
    for (const [id, ch] of challenges) {
      if (ch.userId === userId && ch.channel === 'email') {
        challenges.delete(id);
      }
    }

    const { challengeId } = createChallenge(userId, 'email');

    res.json({
      message: 'New email OTP sent',
      challengeId
    });

  } catch (error) {
    console.error('Resend email error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Step 3: Verify SMS OTP
app.post('/api/verify-sms-otp', (req, res) => {
  try {
    const { challengeId, otp } = req.body;

    if (!challengeId || !otp) {
      return res.status(400).json({ error: 'Challenge ID and OTP are required' });
    }

    const result = validateChallenge(challengeId, otp);

    if (!result.valid) {
      const challenge = challenges.get(challengeId);
      const isExpired = challenge && Date.now() > challenge.expiresAt;
      const isMaxAttempts = challenge && challenge.attempts >= challenge.maxAttempts;

      return res.status(400).json({
        error: result.error,
        expired: isExpired,
        maxAttempts: isMaxAttempts,
        attempts: challenge ? challenge.attempts : 0
      });
    }

    const user = users.get(result.challenge.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.mobileVerified = true;
    user.mfaEnabled = true;

    // Generate MFA secret (simulated)
    user.mfaSecret = crypto.randomBytes(32).toString('hex');

    res.json({
      message: 'Mobile verified. MFA enabled.',
      nextStep: 'registration-success',
      mfaEnabled: true
    });

  } catch (error) {
    console.error('SMS verification error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Resend SMS OTP
app.post('/api/send-sms-otp', (req, res) => {
  try {
    const { userId } = req.body;
    const user = users.get(userId);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Clean old challenges
    for (const [id, ch] of challenges) {
      if (ch.userId === userId && ch.channel === 'sms') {
        challenges.delete(id);
      }
    }

    const { challengeId } = createChallenge(userId, 'sms');

    res.json({
      message: 'New SMS OTP sent',
      challengeId
    });

  } catch (error) {
    console.error('Resend SMS error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== LOGIN API ====================

app.post('/api/login', async (req, res) => {
  try {
    const { email, password, rememberMe } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Find user
    let user = null;
    for (const u of users.values()) {
      if (u.email === email) {
        user = u;
        break;
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Check lockout
    const attempts = loginAttempts.get(user.userId) || { count: 0, lockedUntil: 0 };
    if (Date.now() < attempts.lockedUntil) {
      const minutes = Math.ceil((attempts.lockedUntil - Date.now()) / 60000);
      return res.status(429).json({ 
        error: `Account temporarily locked. Try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.` 
      });
    }

    // Validate password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      attempts.count = (attempts.count || 0) + 1;

      if (attempts.count >= 5) {
        attempts.lockedUntil = Date.now() + 15 * 60 * 1000; // 15 min lockout
        attempts.count = 0;
        loginAttempts.set(user.userId, attempts);
        return res.status(429).json({ error: 'Too many failed attempts. Account locked for 15 minutes.' });
      }

      loginAttempts.set(user.userId, attempts);
      const remaining = 5 - attempts.count;
      return res.status(401).json({ 
        error: 'Invalid email or password',
        attemptsRemaining: remaining
      });
    }

    // Reset attempts on success
    loginAttempts.delete(user.userId);

    // Check MFA
    if (user.mfaEnabled) {
      const method = 'email'; // Default to email for simplicity
      const { challengeId } = createChallenge(user.userId, method);

      return res.json({
        mfaRequired: true,
        method,
        challengeId,
        message: 'MFA required'
      });
    }

    // No MFA - create session directly
    req.session.userId = user.userId;
    req.session.rememberMe = rememberMe || false;

    if (rememberMe) {
      req.session.cookie.maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
    }

    res.json({
      message: 'Login successful',
      user: sanitizeUser(user),
      session: true
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Verify Login OTP
app.post('/api/verify-login-otp', (req, res) => {
  try {
    const { challengeId, otp, rememberMe } = req.body;

    if (!challengeId || !otp) {
      return res.status(400).json({ error: 'Challenge ID and OTP are required' });
    }

    const result = validateChallenge(challengeId, otp);

    if (!result.valid) {
      const challenge = challenges.get(challengeId);
      const isExpired = challenge && Date.now() > challenge.expiresAt;
      const isMaxAttempts = challenge && challenge.attempts >= challenge.maxAttempts;

      return res.status(400).json({
        error: result.error,
        expired: isExpired,
        maxAttempts: isMaxAttempts,
        attempts: challenge ? challenge.attempts : 0
      });
    }

    const user = users.get(result.challenge.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Create session
    req.session.userId = user.userId;
    req.session.rememberMe = rememberMe || false;

    if (rememberMe) {
      req.session.cookie.maxAge = 7 * 24 * 60 * 60 * 1000;
    }

    res.json({
      message: 'Login successful',
      user: sanitizeUser(user),
      session: true
    });

  } catch (error) {
    console.error('Login OTP verification error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== SESSION API ====================

app.get('/api/me', authenticateSession, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Logout failed' });
    }
    res.clearCookie('sid');
    res.json({ message: 'Logged out successfully' });
  });
});

// ==================== JWT API ====================

app.post('/api/token', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    let user = null;
    for (const u of users.values()) {
      if (u.email === email) {
        user = u;
        break;
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user.userId, email: user.email },
      process.env.JWT_SECRET || 'fallback-jwt-secret',
      { expiresIn: process.env.JWT_EXPIRY || '15m' }
    );

    res.json({
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn: 900 // 15 minutes in seconds
    });

  } catch (error) {
    console.error('Token generation error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/protected', authenticateJWT, (req, res) => {
  res.json({
    message: 'Access granted to protected resource',
    user: sanitizeUser(req.user),
    timestamp: new Date().toISOString()
  });
});

// ==================== TEST ONLY - Retrieve OTP ====================
// This endpoint is for testing/evaluation purposes only
app.get('/api/test/otp/:challengeId', (req, res) => {
  const challenge = challenges.get(req.params.challengeId);
  if (!challenge) {
    return res.status(404).json({ error: 'Challenge not found' });
  }

  // In a real app, we'd never expose this. For assignment testing only.
  res.json({
    challengeId: challenge.challengeId,
    channel: challenge.channel,
    expiresAt: challenge.expiresAt,
    attempts: challenge.attempts,
    maxAttempts: challenge.maxAttempts,
    note: 'This endpoint is for testing purposes only'
  });
});

// ==================== HEALTH CHECK ====================
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

app.listen(PORT, () => {
  console.log(`\n🚀 SecureID Auth Server running on http://localhost:${PORT}`);
  console.log('📋 Available endpoints:');
  console.log('  POST /api/register');
  console.log('  POST /api/verify-email-otp');
  console.log('  POST /api/send-email-otp');
  console.log('  POST /api/verify-sms-otp');
  console.log('  POST /api/send-sms-otp');
  console.log('  POST /api/login');
  console.log('  POST /api/verify-login-otp');
  console.log('  GET  /api/me');
  console.log('  POST /api/logout');
  console.log('  POST /api/token');
  console.log('  GET  /api/protected');
  console.log('  GET  /api/test/otp/:challengeId (test only)\n');
});
