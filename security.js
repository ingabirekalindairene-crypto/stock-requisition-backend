const rateLimit = require('express-rate-limit');

// ─── Rate Limiters ────────────────────────────────────────────────────────────

// Strict limiter for login & register — max 10 attempts per 15 minutes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many attempts. Please wait 15 minutes and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// General API limiter — max 200 requests per 15 minutes per IP
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: { success: false, message: 'Too many requests from this IP. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Admin-only limiter — max 100 requests per 15 minutes
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: 'Too many admin requests. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// ─── Password Strength Validator ─────────────────────────────────────────────
const validatePasswordStrength = (password) => {
  const errors = [];
  if (password.length < 8) errors.push('At least 8 characters');
  if (!/[A-Z]/.test(password)) errors.push('At least one uppercase letter (A-Z)');
  if (!/[a-z]/.test(password)) errors.push('At least one lowercase letter (a-z)');
  if (!/[0-9]/.test(password)) errors.push('At least one number (0-9)');
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) errors.push('At least one special character (!@#$%^&*)');
  return errors;
};

// Middleware to enforce strong passwords on register/create user
const enforceStrongPassword = (req, res, next) => {
  const { password } = req.body;
  if (!password) return next();
  const errors = validatePasswordStrength(password);
  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Password is too weak',
      requirements: errors,
    });
  }
  next();
};

// ─── Admin Action Logger ──────────────────────────────────────────────────────
const logAdminAction = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    const timestamp = new Date().toISOString();
    const action = `[ADMIN LOG] ${timestamp} | User: ${req.user.email} | ${req.method} ${req.originalUrl} | IP: ${req.ip}`;
    console.log(action);
  }
  next();
};

// ─── Sanitize inputs — strip dangerous characters ─────────────────────────────
const sanitizeInputs = (req, res, next) => {
  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const key of Object.keys(obj)) {
      if (typeof obj[key] === 'string') {
        // Remove script tags and dangerous HTML
        obj[key] = obj[key]
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
          .replace(/javascript:/gi, '')
          .replace(/on\w+\s*=/gi, '')
          .trim();
      } else if (typeof obj[key] === 'object') {
        sanitize(obj[key]);
      }
    }
  };
  sanitize(req.body);
  sanitize(req.query);
  next();
};

// ─── Block suspicious patterns (SQL injection, etc.) ─────────────────────────
const blockSuspiciousInput = (req, res, next) => {
  const suspicious = /(\bDROP\b|\bDELETE\b|\bINSERT\b|\bUNION\b|\bSELECT\b.*\bFROM\b|--|;--|\/\*|\*\/|xp_)/i;
  const bodyStr = JSON.stringify(req.body || {});
  const queryStr = JSON.stringify(req.query || {});
  if (suspicious.test(bodyStr) || suspicious.test(queryStr)) {
    console.warn(`[SECURITY] Suspicious input blocked from IP: ${req.ip} | URL: ${req.originalUrl}`);
    return res.status(400).json({ success: false, message: 'Invalid input detected' });
  }
  next();
};

module.exports = {
  authLimiter,
  apiLimiter,
  adminLimiter,
  enforceStrongPassword,
  logAdminAction,
  sanitizeInputs,
  blockSuspiciousInput,
  validatePasswordStrength,
};
