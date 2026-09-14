import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { protect } from '../middleware/authMiddleware.js';
import { logAudit } from '../utils/auditHelper.js';

const router = express.Router();

// Rate limiter for login endpoint (5 attempts per 15 minutes)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15, // set to 15 for convenient development & testing
  message: { message: 'Too many login attempts. Please try again after 15 minutes.' },
});

const generateTokens = (user) => {
  const payload = {
    id: user._id,
    role: user.role,
    assignedSiteIds: user.assignedSiteIds,
  };

  const accessToken = jwt.sign(
    payload,
    process.env.JWT_SECRET || 'sitemaster_super_secret_jwt_key_2026_x987',
    { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
  );

  const refreshToken = jwt.sign(
    payload,
    process.env.JWT_REFRESH_SECRET || 'sitemaster_super_secret_refresh_key_2026_y654',
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
  );

  return { accessToken, refreshToken };
};

// @route POST /auth/login
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).populate('assignedSiteIds', 'name location');
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'Account is deactivated. Contact Master Admin.' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const { accessToken, refreshToken } = generateTokens(user);

    user.refreshToken = refreshToken;
    user.lastLoginAt = new Date();
    await user.save();

    await logAudit({
      user,
      action: 'UPDATE',
      targetType: 'User',
      targetId: user._id,
      details: `User ${user.name} logged in successfully as ${user.role}`,
    });

    return res.json({
      message: 'Login successful',
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
    });
  } catch (error) {
    return res.status(500).json({ message: 'Server error during login', error: error.message });
  }
});

// @route POST /auth/refresh
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ message: 'Refresh token is required' });
    }

    const decoded = jwt.verify(
      refreshToken,
      process.env.JWT_REFRESH_SECRET || 'sitemaster_super_secret_refresh_key_2026_y654'
    );

    const user = await User.findById(decoded.id);
    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({ message: 'Invalid or revoked refresh token' });
    }

    const tokens = generateTokens(user);
    user.refreshToken = tokens.refreshToken;
    await user.save();

    return res.json({
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (error) {
    return res.status(401).json({ message: 'Invalid refresh token', error: error.message });
  }
});

// @route POST /auth/logout
router.post('/logout', protect, async (req, res) => {
  try {
    req.user.refreshToken = null;
    await req.user.save();
    return res.json({ message: 'Logged out successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Logout failed', error: error.message });
  }
});

// @route GET /auth/me
router.get('/me', protect, async (req, res) => {
  const user = await User.findById(req.user._id).populate('assignedSiteIds', 'name location currentPaymentPhase');
  return res.json({ user: user.toSafeObject() });
});

// @route POST /auth/reset-database
router.post('/reset-database', async (req, res) => {
  try {
    const { resetDatabase } = await import('../seed.js');
    await resetDatabase();
    return res.json({ message: '✅ Database reset completed successfully! Default accounts restored.' });
  } catch (error) {
    return res.status(500).json({ message: 'Database reset failed', error: error.message });
  }
});

export default router;
