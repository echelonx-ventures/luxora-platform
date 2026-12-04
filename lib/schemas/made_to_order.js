/**
 * Made to Order validation schemas
 * Domain: Made to Order (Offering foundation)
 */

const Joi = require('joi');

const artworkProofSchema = Joi.object({
  product_id: Joi.string().required(),
  files: Joi.array().items(Joi.object({
    url: Joi.string().uri().required(),
    type: Joi.string().max(64).required(),
    size: Joi.number().integer().min(0)
  })).min(1).required(),
  specifications: Joi.object().default({}),
  metadata: Joi.object().default({})
});

const sampleOrderSchema = Joi.object({
  subject_id: Joi.string().required(),
  product_id: Joi.string().required(),
  artwork_proof_id: Joi.string().allow(null),
  quantity: Joi.number().integer().min(1).default(1),
  price: Joi.number().precision(2).min(0).required(),
  metadata: Joi.object().default({})
});

module.exports = {
  artworkProofSchema,
  sampleOrderSchema
};