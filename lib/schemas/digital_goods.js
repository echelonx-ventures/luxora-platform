/**
 * Digital Goods validation schemas
 * Domain: Digital Goods (Offering foundation)
 */

const Joi = require('joi');

const deliverableSchema = Joi.object({
  subject_id: Joi.string().required(),
  kind: Joi.string().max(64).required(),
  payload: Joi.object().default({}),
  status: Joi.string().valid('pending', 'available', 'delivered', 'expired', 'revoked').default('pending'),
  expires_at: Joi.date().iso().allow(null),
  metadata: Joi.object().default({})
});

const deliverableKindSchema = Joi.object({
  key: Joi.string().max(64).required(),
  name: Joi.string().max(120).required(),
  description: Joi.string().max(500).allow('', null),
  payload_schema: Joi.object().default({}),
  requires_pool: Joi.boolean().default(false),
  metadata: Joi.object().default({})
});

const poolSchema = Joi.object({
  kind: Joi.string().max(64).required(),
  items: Joi.array().items(Joi.object({
    value: Joi.string().required(),
    metadata: Joi.object().default({})
  })).min(1).required()
});

module.exports = {
  deliverableSchema,
  deliverableKindSchema,
  poolSchema
};