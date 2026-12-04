/**
 * Voucher validation schemas
 * Domain: Vouchers (Commerce foundation)
 */

const Joi = require('joi');

const voucherSchema = Joi.object({
  code: Joi.string().max(64).pattern(/^[A-Z0-9-_]+$/).required(),
  kind: Joi.string().valid('bank_voucher', 'benefits_note', 'organisation_credit', 'gift_voucher', 'promo_code').required(),
  value: Joi.number().precision(2).min(0).required(),
  currency: Joi.string().length(3).default('USD'),
  issuer: Joi.string().max(120).allow('', null),
  reference: Joi.string().max(120).allow('', null),
  valid_from: Joi.date().iso().allow(null),
  valid_until: Joi.date().iso().min(Joi.ref('valid_from')).allow(null),
  partial_allowed: Joi.boolean().default(true),
  max_uses: Joi.number().integer().min(1).default(1),
  metadata: Joi.object().default({})
});

const voucherUpdateSchema = Joi.object({
  value: Joi.number().precision(2).min(0),
  currency: Joi.string().length(3),
  issuer: Joi.string().max(120).allow('', null),
  reference: Joi.string().max(120).allow('', null),
  valid_from: Joi.date().iso().allow(null),
  valid_until: Joi.date().iso().allow(null),
  partial_allowed: Joi.boolean(),
  max_uses: Joi.number().integer().min(1),
  status: Joi.string().valid('active', 'voided', 'exhausted', 'expired'),
  metadata: Joi.object()
}).min(1);

const validateSchema = Joi.object({
  code: Joi.string().max(64).required(),
  amount: Joi.number().precision(2).min(0),
  currency: Joi.string().length(3)
});

const redeemSchema = Joi.object({
  code: Joi.string().max(64).required(),
  amount: Joi.number().precision(2).min(0).required(),
  currency: Joi.string().length(3),
  order_id: Joi.string().allow(null),
  metadata: Joi.object().default({})
});

module.exports = {
  voucherSchema,
  voucherUpdateSchema,
  validateSchema,
  redeemSchema
};