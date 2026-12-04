/**
 * Health validation schemas
 * Domain: Health (Offering foundation)
 */

const Joi = require('joi');

const vaultRecordSchema = Joi.object({
  kind: Joi.string().max(64).required(),
  payload: Joi.object().required(),
  metadata: Joi.object().default({})
});

const vaultShareSchema = Joi.object({
  practitioner_id: Joi.string().required(),
  purpose: Joi.string().max(500).required(),
  expires_at: Joi.date().iso().required(),
  metadata: Joi.object().default({})
});

const prescriptionSchema = Joi.object({
  patient_id: Joi.string().required(),
  practitioner_id: Joi.string().allow(null),
  medication: Joi.string().max(200).required(),
  dosage: Joi.string().max(100).required(),
  frequency: Joi.string().max(100).required(),
  duration: Joi.string().max(100).allow('', null),
  refills: Joi.number().integer().min(0).default(0),
  instructions: Joi.string().max(1000).allow('', null),
  valid_from: Joi.date().iso().required(),
  valid_until: Joi.date().iso().min(Joi.ref('valid_from')).required(),
  metadata: Joi.object().default({})
});

module.exports = {
  vaultRecordSchema,
  vaultShareSchema,
  prescriptionSchema
};