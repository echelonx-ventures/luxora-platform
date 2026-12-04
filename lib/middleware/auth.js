/**
 * Authentication middleware
 * Provides requireAuth, requireRole for route protection
 */

const jwt = require('jsonwebtoken');
const db = require('../db');

/**
 * Extract and verify JWT token from Authorization header
 * Attaches user info to req object
 */
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const token = authHeader.slice(7);
    const secret = process.env.JWT_SECRET || 'luxora-secret-key-change-in-production';

    let decoded;
    try {
      decoded = jwt.verify(token, secret);
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Attach user info to request
    req.userId = decoded.userId || decoded.sub;
    req.tenantId = decoded.tenantId;
    req.role = decoded.role || 'customer';
    req.platformAdmin = decoded.platformAdmin || false;
    req.apiKey = decoded.apiKey || null;

    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Authentication error' });
  }
}

/**
 * Require specific role(s)
 * @param {string|string[]} roles - Required role(s)
 */
function requireRole(roles) {
  const allowedRoles = Array.isArray(roles) ? roles : [roles];

  return (req, res, next) => {
    if (!req.userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Platform admin has access to everything
    if (req.platformAdmin) {
      return next();
    }

    if (!allowedRoles.includes(req.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}`
      });
    }

    next();
  };
}

/**
 * Optional authentication - doesn't fail if no token
 */
async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }

    const token = authHeader.slice(7);
    const secret = process.env.JWT_SECRET || 'luxora-secret-key-change-in-production';

    try {
      const decoded = jwt.verify(token, secret);
      req.userId = decoded.userId || decoded.sub;
      req.tenantId = decoded.tenantId;
      req.role = decoded.role || 'customer';
      req.platformAdmin = decoded.platformAdmin || false;
      req.apiKey = decoded.apiKey || null;
    } catch (err) {
      // Invalid token, just continue without auth
    }

    next();
  } catch (err) {
    next();
  }
}

module.exports = {
  requireAuth,
  requireRole,
  optionalAuth
};