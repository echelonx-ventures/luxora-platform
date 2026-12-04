const D = require('./lib/db.js');
const sec = require('./lib/security.js');

// Configure email sender for master tenant (tenant_id=1)
// SMTP provider fields: host, port, user, pass (secret), from
const emailConfig = {
  host: 'smtp.example.com',
  port: 587,
  user: 'noreply@luxora.shop',
  pass: sec.encryptSecret('CHANGE_ME_REAL_PASSWORD', '1|notify:smtp|pass'),
  from: 'LUXORA <noreply@luxora.shop>'
};
const sealed = JSON.stringify(emailConfig);
D.run('INSERT INTO tenant_gateways (tenant_id, provider_id, config, enabled, mode, position) VALUES (?, ?, ?, 1, ?, 0) ON CONFLICT(tenant_id, provider_id) DO UPDATE SET config=excluded.config, enabled=excluded.enabled, mode=excluded.mode',
  1, 'notify:smtp', sealed, 'live');
console.log('Email sender configured');

// Configure Stripe payment gateway
const stripeConfig = {
  publishableKey: 'pk_test_CHANGE_ME',
  secretKey: sec.encryptSecret('sk_test_CHANGE_ME', '1|stripe|secretKey'),
  webhookSecret: sec.encryptSecret('whsec_CHANGE_ME', '1|stripe|webhookSecret')
};
const sealedStripe = JSON.stringify(stripeConfig);
D.run('INSERT INTO tenant_gateways (tenant_id, provider_id, config, enabled, mode, position) VALUES (?, ?, ?, 1, ?, 0) ON CONFLICT(tenant_id, provider_id) DO UPDATE SET config=excluded.config, enabled=excluded.enabled, mode=excluded.mode',
  1, 'stripe', sealedStripe, 'live');
console.log('Stripe payment gateway configured');

// Configure legal settings
const legalSettings = {
  businessName: 'LUXORA Commerce Ltd',
  address: '123 Commerce Street, San Francisco, CA 94102, USA',
  state: 'CA',
  taxId: 'US-123456789',
  companyId: 'DE-123456',
  supportEmail: 'support@luxora.shop',
  phone: '+1-555-0123',
  privacyEmail: 'privacy@luxora.shop',
  officer: 'Data Protection Officer <privacy@luxora.shop>',
  paymentProvider: 'Stripe',
  carriers: 'UPS, FedEx, USPS',
  messaging: 'SendGrid',
  hosting: 'AWS',
  deliveryAreas: 'USA, Canada, EU',
  deliveryCharges: 'Standard $5.99, Free over $35',
  deliveryTimes: '2-5 business days',
  noReturns: 'Digital goods, personalized items',
  returnPostage: 'Customer pays return shipping',
  refundDays: '30',
  retention: '7 years for transactional data',
  legalBasis: 'GDPR Art. 6(1)(b) contract, Art. 6(1)(f) legitimate interest',
  authority: 'California Attorney General',
  answerDays: '30',
  minAge: '13',
  governingLaw: 'California, USA',
  courts: 'San Francisco County, California',
  liability: 'Limited to fees paid in preceding 12 months',
  updatedOn: '2026-12-04',
  reviewedOn: '2026-12-04'
};
D.run('INSERT INTO settings (tenant_id, key, value) VALUES (1, ?, ?) ON CONFLICT(tenant_id, key) DO UPDATE SET value=excluded.value', 'legal', JSON.stringify(legalSettings));
console.log('Legal settings configured');

console.log('Done');