/**
 * Pricing validation schemas
 * Domain: Pricing (Value foundation)
 */

const Joi = require('joi');

const priceListSchema = Joi.object({
  key: Joi.string().max(64).required(),
  name: Joi.string().max(120).required(),
  segment: Joi.string().max(64).allow('', null),
  currency: Joi.string().length(3).default('USD'),
  is_default: Joi.boolean().default(false),
  valid_from: Joi.date().iso().allow(null),
  valid_until: Joi.date().iso().allow(null),
  metadata: Joi.object().default({})
});

const priceListItemSchema = Joi.object({
  price_list_id: Joi.string().required(),
  product_id: Joi.string().allow(null),
  variant_id: Joi.string().allow(null),
  price: Joi.number().precision(2).min(0).required(),
  compare_at_price: Joi.number().precision(2).min(0).allow(null),
  unit: Joi.string().max(32).default('each'),
  min_qty: Joi.number().integer().min(1).default(1),
  max_qty: Joi.number().integer().min(1).allow(null),
  metadata: Joi.object().default({})
});

const surgeZoneSchema = Joi.object({
  key: Joi.string().max(64).required(),
  name: Joi.string().max(120).required(),
  description: Joi.string().max(500).allow('', null),
  multiplier: Joi.number().precision(2).min(0.1).max(10).required(),
  geo_scope: Joi.object().required(),
  schedule: Joi.object().allow(null),
  active: Joi.boolean().default(true),
  metadata: Joi.object().default({})
});

const priceCalculationSchema = Joi.object({
  product_id: Joi.string().required(),
  variant_id: Joi.string().allow(null),
  quantity: Joi.number().integer().min(1).default(1),
  segment: Joi.string().max(64).allow('', null),
  currency: Joi.string().length(3).allow('', null),
  context: Joi.object().default({})
});

module.exports = {
  priceListSchema,
  priceListItemSchema,
  surgeZoneSchema,
  priceCalculationSchema
};