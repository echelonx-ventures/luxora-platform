/**
 * Validation middleware
 * Provides validateBody, validateQuery, validateParams for request validation
 */

const Joi = require('joi');

/**
 * Validate request body against a Joi schema
 * @param {Joi.Schema} schema - Joi validation schema
 */
function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
      convert: true
    });

    if (error) {
      const details = error.details.map(d => ({
        field: d.path.join('.'),
        message: d.message
      }));
      return res.status(400).json({
        error: 'Validation failed',
        details
      });
    }

    req.body = value;
    next();
  };
}

/**
 * Validate query parameters against a Joi schema
 * @param {Joi.Schema} schema - Joi validation schema
 */
function validateQuery(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.query, {
      abortEarly: false,
      stripUnknown: true,
      convert: true
    });

    if (error) {
      const details = error.details.map(d => ({
        field: d.path.join('.'),
        message: d.message
      }));
      return res.status(400).json({
        error: 'Query validation failed',
        details
      });
    }

    req.query = value;
    next();
  };
}

/**
 * Validate URL parameters against a Joi schema
 * @param {Joi.Schema} schema - Joi validation schema
 */
function validateParams(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.params, {
      abortEarly: false,
      stripUnknown: true,
      convert: true
    });

    if (error) {
      const details = error.details.map(d => ({
        field: d.path.join('.'),
        message: d.message
      }));
      return res.status(400).json({
        error: 'Parameter validation failed',
        details
      });
    }

    req.params = value;
    next();
  };
}

/**
 * Create a middleware that validates multiple parts of the request
 * @param {Object} schemas - Object with body, query, params schemas
 */
function validate(schemas) {
  const middlewares = [];

  if (schemas.body) middlewares.push(validateBody(schemas.body));
  if (schemas.query) middlewares.push(validateQuery(schemas.query));
  if (schemas.params) middlewares.push(validateParams(schemas.params));

  return middlewares;
}

module.exports = {
  validateBody,
  validateQuery,
  validateParams,
  validate
};