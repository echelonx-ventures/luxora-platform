/**
 * Product Options validation schemas
 * Domain: Product Options (Offering foundation)
 */

const Joi = require('joi');

const optionGroupSchema = Joi.object({
  key: Joi.string().max(64).required(),
  name: Joi.string().max(120).required(),
  kind: Joi.string().valid('size', 'color', 'topping', 'engraving', 'material', 'finish', 'warranty', 'gift_wrap', 'custom').required(),
  description: Joi.string().max(500).allow('', null),
  required: Joi.boolean().default(false),
  min_selections: Joi.number().integer().min(1).default(1),
  max_selections: Joi.number().integer().min(1).default(1),
  display_type: Joi.string().valid('select', 'radio', 'checkbox', 'swatch', 'dropdown').default('select'),
  metadata: Joi.object().default({})
});

const optionValueSchema = Joi.object({
  key: Joi.string().max(64).required(),
  name: Joi.string().max(120).required(),
  price_delta: Joi.number().precision(2).default(0),
  price_type: Joi.string().valid('fixed', 'percentage').default('fixed'),
  sku_suffix: Joi.string().max(32).allow('', null),
  image_url: Joi.string().uri().allow('', null),
  display_order: Joi.number().integer().min(0).default(0),
  metadata: Joi.object().default({})
});

module.exports = {
  optionGroupSchema,
  optionValueSchema
};