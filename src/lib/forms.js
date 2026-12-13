/** '' -> null for optional columns (Appwrite rejects empty strings for email/url/datetime). */
export const nn = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === '' || v === undefined ? null : v]));

export const cleanUrl = (u) => {
  const s = (u || '').trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
};

export const CLIENT_STATUS = [['lead', 'Lead'], ['active', 'Active'], ['completed', 'Completed'], ['inactive', 'Inactive']];
export const PAYMENT_TYPES = [['monthly_recurring', 'Monthly recurring'], ['quarterly', 'Quarterly recurring'], ['one_time', 'One-time payment'], ['milestone', 'Milestone based']];
export const SERVICE_STATUS = [['pending_start', 'Pending start'], ['active', 'Active'], ['on_hold', 'On hold'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
export const METHODS = [['paypal', 'PayPal'], ['stripe', 'Stripe'], ['wise', 'Wise'], ['bank_transfer', 'Bank transfer'], ['card', 'Card'], ['other', 'Other']];
export const PAY_KINDS = [['initial', 'Initial payment'], ['installment', 'Installment'], ['monthly', 'Monthly payment'], ['final', 'Final payment'], ['additional', 'Additional payment'], ['refund', 'Refund']];
export const PAY_STATUS = [['received', 'Received'], ['pending', 'Pending'], ['failed', 'Failed']];
export const PRIORITY = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['urgent', 'Urgent']];
