/**
 * API Rate Limiting Middleware
 * Provides configurable rate limiting for API endpoints
 */

const RateLimiter = require('./rateLimiter');

/**
 * Create a rate limiter middleware with configurable options
 * @param {Object} options - Rate limiter options
 * @param {number} options.max - Maximum requests allowed
 * @param {number} options.windowMs - Time window in milliseconds
 * @param {Function} options.keyGenerator - Function to generate rate limit key from request
 * @param {string} options.message - Error message when limit exceeded
 * @param {number} options.statusCode - HTTP status code for rate limit response
 */
function createRateLimiter(options = {}) {
  const {
    max = 100,
    windowMs = 60000, // 1 minute
    keyGenerator = (req) => req.ip || req.connection?.remoteAddress,
    message = 'Too many requests, please try again later',
    statusCode = 429,
    skip = () => false,
    standardHeaders = true,
    legacyHeaders = false
  } = options;

  const limiter = new RateLimiter({ max, windowMs });

  return (req, res, next) => {
    // Check if should skip rate limiting
    if (skip(req, res)) {
      return next();
    }

    const key = keyGenerator(req);
    const result = limiter.consume(key);

    // Set standard rate limit headers
    if (standardHeaders) {
      res.setHeader('RateLimit-Limit', max);
      res.setHeader('RateLimit-Remaining', Math.max(0, result.remaining));
      res.setHeader('RateLimit-Reset', new Date(Date.now() + result.resetAfter).toISOString());
    }

    // Set legacy headers (X-RateLimit-*)
    if (legacyHeaders) {
      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, result.remaining));
      res.setHeader('X-RateLimit-Reset', Math.ceil((Date.now() + result.resetAfter) / 1000));
    }

    if (!result.allowed) {
      res.setHeader('Retry-After', Math.ceil(result.resetAfter / 1000));
      return res.status(statusCode).json({
        error: message,
        retryAfter: Math.ceil(result.resetAfter / 1000)
      });
    }

    next();
  };
}

/**
 * Pre-configured rate limiters for common use cases
 */

// Strict rate limiting for authentication endpoints
const authLimiter = createRateLimiter({
  max: 5,
  windowMs: 15 * 60 * 1000, // 15 minutes
  keyGenerator: (req) => `auth:${req.ip || req.connection?.remoteAddress}:${req.body?.email || req.body?.username || 'unknown'}`,
  message: 'Too many authentication attempts, please try again later',
  statusCode: 429
});

// Moderate rate limiting for API endpoints
const apiLimiter = createRateLimiter({
  max: 100,
  windowMs: 60 * 1000, // 1 minute
  keyGenerator: (req) => `api:${req.ip || req.connection?.remoteAddress}:${req.user?.id || 'anonymous'}`,
  message: 'API rate limit exceeded, please slow down',
  statusCode: 429
});

// Generous rate limiting for read operations
const readLimiter = createRateLimiter({
  max: 300,
  windowMs: 60 * 1000, // 1 minute
  keyGenerator: (req) => `read:${req.ip || req.connection?.remoteAddress}:${req.user?.id || 'anonymous'}`,
  message: 'Read rate limit exceeded',
  statusCode: 429
});

// Strict rate limiting for write operations
const writeLimiter = createRateLimiter({
  max: 30,
  windowMs: 60 * 1000, // 1 minute
  keyGenerator: (req) => `write:${req.ip || req.connection?.remoteAddress}:${req.user?.id || 'anonymous'}`,
  message: 'Write rate limit exceeded',
  statusCode: 429
});

// Rate limiting for file uploads
const uploadLimiter = createRateLimiter({
  max: 10,
  windowMs: 60 * 60 * 1000, // 1 hour
  keyGenerator: (req) => `upload:${req.ip || req.connection?.remoteAddress}:${req.user?.id || 'anonymous'}`,
  message: 'Upload rate limit exceeded',
  statusCode: 429
});

// Rate limiting for password reset
const passwordResetLimiter = createRateLimiter({
  max: 3,
  windowMs: 60 * 60 * 1000, // 1 hour
  keyGenerator: (req) => `pwdreset:${req.ip || req.connection?.remoteAddress}:${req.body?.email || 'unknown'}`,
  message: 'Too many password reset requests, please try again later',
  statusCode: 429
});

module.exports = {
  createRateLimiter,
  authLimiter,
  apiLimiter,
  readLimiter,
  writeLimiter,
  uploadLimiter,
  passwordResetLimiter
};