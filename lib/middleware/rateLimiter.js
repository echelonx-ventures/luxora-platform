/**
 * In-Memory Rate Limiter
 * Token bucket algorithm implementation for rate limiting
 */

class RateLimiter {
  /**
   * Create a new rate limiter
   * @param {Object} options - Configuration options
   * @param {number} options.max - Maximum tokens (requests) allowed per window
   * @param {number} options.windowMs - Time window in milliseconds
   */
  constructor(options = {}) {
    this.max = options.max || 100;
    this.windowMs = options.windowMs || 60000;
    this.buckets = new Map();
    this.cleanupInterval = null;

    // Start periodic cleanup of expired buckets
    this.startCleanup();
  }

  /**
   * Consume tokens from the bucket for a given key
   * @param {string} key - Rate limit key (e.g., IP address, user ID)
   * @param {number} tokens - Number of tokens to consume (default: 1)
   * @returns {Object} Result with allowed status and remaining tokens
   */
  consume(key, tokens = 1) {
    const now = Date.now();
    let bucket = this.buckets.get(key);

    if (!bucket) {
      // Create new bucket with full tokens
      bucket = {
        tokens: this.max,
        lastRefill: now
      };
      this.buckets.set(key, bucket);
    }

    // Refill tokens based on elapsed time
    const elapsed = now - bucket.lastRefill;
    const refillAmount = (elapsed / this.windowMs) * this.max;
    bucket.tokens = Math.min(this.max, bucket.tokens + refillAmount);
    bucket.lastRefill = now;

    // Check if enough tokens available
    if (bucket.tokens >= tokens) {
      bucket.tokens -= tokens;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        resetAfter: this.windowMs - elapsed
      };
    } else {
      // Not enough tokens - calculate when next token will be available
      const tokensNeeded = tokens - bucket.tokens;
      const resetAfter = (tokensNeeded / this.max) * this.windowMs;
      return {
        allowed: false,
        remaining: 0,
        resetAfter: Math.ceil(resetAfter)
      };
    }
  }

  /**
   * Get current bucket state without consuming tokens
   * @param {string} key - Rate limit key
   * @returns {Object|null} Bucket state or null if not exists
   */
  get(key) {
    const bucket = this.buckets.get(key);
    if (!bucket) return null;

    const now = Date.now();
    const elapsed = now - bucket.lastRefill;
    const refillAmount = (elapsed / this.windowMs) * this.max;
    const tokens = Math.min(this.max, bucket.tokens + refillAmount);

    return {
      tokens: Math.floor(tokens),
      max: this.max,
      windowMs: this.windowMs
    };
  }

  /**
   * Reset bucket for a key (e.g., after successful authentication)
   * @param {string} key - Rate limit key
   */
  reset(key) {
    this.buckets.delete(key);
  }

  /**
   * Reset all buckets
   */
  resetAll() {
    this.buckets.clear();
  }

  /**
   * Start periodic cleanup of expired buckets
   */
  startCleanup() {
    // Clean up every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000);

    // Don't prevent process exit
    this.cleanupInterval.unref();
  }

  /**
   * Stop cleanup interval
   */
  stopCleanup() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Remove expired buckets to prevent memory leaks
   */
  cleanup() {
    const now = Date.now();
    for (const [key, bucket] of this.buckets.entries()) {
      // Remove buckets that haven't been used for 2+ windows
      if (now - bucket.lastRefill > this.windowMs * 2) {
        this.buckets.delete(key);
      }
    }
  }

  /**
   * Get statistics about current buckets
   * @returns {Object} Statistics
   */
  getStats() {
    return {
      totalBuckets: this.buckets.size,
      maxTokens: this.max,
      windowMs: this.windowMs
    };
  }
}

/**
 * Sliding Window Rate Limiter (more accurate but uses more memory)
 * Tracks individual request timestamps for precise limiting
 */
class SlidingWindowRateLimiter {
  constructor(options = {}) {
    this.max = options.max || 100;
    this.windowMs = options.windowMs || 60000;
    this.requests = new Map();
    this.cleanupInterval = null;
    this.startCleanup();
  }

  consume(key, tokens = 1) {
    const now = Date.now();
    const windowStart = now - this.windowMs;

    let timestamps = this.requests.get(key) || [];

    // Remove expired timestamps
    timestamps = timestamps.filter(ts => ts > windowStart);

    if (timestamps.length + tokens <= this.max) {
      // Add new timestamps
      for (let i = 0; i < tokens; i++) {
        timestamps.push(now);
      }
      this.requests.set(key, timestamps);

      return {
        allowed: true,
        remaining: this.max - timestamps.length,
        resetAfter: this.windowMs
      };
    } else {
      // Calculate when oldest request will expire
      const oldest = timestamps[0];
      const resetAfter = oldest + this.windowMs - now;

      return {
        allowed: false,
        remaining: 0,
        resetAfter: Math.max(1, resetAfter)
      };
    }
  }

  get(key) {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const timestamps = (this.requests.get(key) || []).filter(ts => ts > windowStart);

    return {
      tokens: this.max - timestamps.length,
      max: this.max,
      windowMs: this.windowMs
    };
  }

  reset(key) {
    this.requests.delete(key);
  }

  resetAll() {
    this.requests.clear();
  }

  startCleanup() {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      const windowStart = now - this.windowMs;

      for (const [key, timestamps] of this.requests.entries()) {
        const valid = timestamps.filter(ts => ts > windowStart);
        if (valid.length === 0) {
          this.requests.delete(key);
        } else {
          this.requests.set(key, valid);
        }
      }
    }, 5 * 60 * 1000);

    this.cleanupInterval.unref();
  }

  stopCleanup() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  getStats() {
    return {
      totalKeys: this.requests.size,
      maxRequests: this.max,
      windowMs: this.windowMs
    };
  }
}

module.exports = {
  RateLimiter,
  SlidingWindowRateLimiter
};