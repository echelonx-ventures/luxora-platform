/**
 * Product Content validation schemas
 * Domain: Product Content (Content foundation)
 */

const Joi = require('joi');

const richContentSchema = Joi.object({
  product_id: Joi.string().required(),
  module_key: Joi.string().max(64).required(),
  title: Joi.string().max(200).required(),
  content: Joi.object().required(),
  status: Joi.string().valid('draft', 'pending_review', 'approved', 'rejected', 'published').default('draft'),
  display_order: Joi.number().integer().min(0).default(0),
  metadata: Joi.object().default({})
});

module.exports = {
  richContentSchema
};