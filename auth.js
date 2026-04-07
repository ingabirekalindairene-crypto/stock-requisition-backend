const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { register, login, getMe, changePassword } = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter, enforceStrongPassword } = require('../middleware/security');

// Apply strict rate limiting to all auth routes
router.use(authLimiter);

router.post('/register', [
  body('firstName').notEmpty().trim().escape().withMessage('First name is required'),
  body('lastName').notEmpty().trim().escape().withMessage('Last name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
], enforceStrongPassword, register);

router.post('/login', [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
], login);

router.get('/me', protect, getMe);

router.put('/change-password', protect, [
  body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
], enforceStrongPassword, changePassword);

module.exports = router;
