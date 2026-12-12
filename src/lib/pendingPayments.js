import { serviceFinancials } from './finance.js';

const EPSILON = 0.005;

/**
 * Build the read-only Pending Payments view from the existing client_services,
 * payments and clients rows. All money values come from serviceFinancials();
 * pending/failed transaction records are exposed for context only.
 */
export function buildPendingPaymentData({ clients = [], services = [], payments = [] }, today = new Date()) {
  const clientsById = new Map(clients.map((client) => [client.$id, client]));
  const paymentsByService = new Map();
  payments.forEach((payment) => {
    if (!payment.clientServiceId) return;
    const group = paymentsByService.get(payment.clientServiceId) || [];
    group.push(payment);
    paymentsByService.set(payment.clientServiceId, group);
  });

  const rows = services.reduce((list, service) => {
    const financials = serviceFinancials(service, payments, today);
    if (financials.outstanding <= EPSILON) return list;

    const servicePayments = paymentsByService.get(service.$id) || [];
    const isPartiallyPaid = financials.received > EPSILON;
    list.push({
      ...service,
      id: service.$id,
      client: clientsById.get(service.clientId) || null,
      ...financials,
      isPartiallyPaid,
      isFullyUnpaid: !isPartiallyPaid,
      paymentProgress: financials.value > EPSILON
        ? Math.min(100, Math.max(0, (financials.received / financials.value) * 100))
        : 0,
      pendingTransactions: servicePayments.filter((payment) => payment.status === 'pending'),
      failedTransactions: servicePayments.filter((payment) => payment.status === 'failed'),
    });
    return list;
  }, []);

  // Keep overdue items at the top, then the earliest known due dates.
  rows.sort((a, b) => {
    if ((a.status === 'overdue') !== (b.status === 'overdue')) return a.status === 'overdue' ? -1 : 1;
    const aDue = a.nextPaymentDue ? new Date(a.nextPaymentDue).getTime() : Number.POSITIVE_INFINITY;
    const bDue = b.nextPaymentDue ? new Date(b.nextPaymentDue).getTime() : Number.POSITIVE_INFINITY;
    return aDue - bDue;
  });

  const outstandingByCurrency = {};
  const partiallyPaidOutstandingByCurrency = {};
  let fullyUnpaidCount = 0;
  let partiallyPaidCount = 0;
  let overdueCount = 0;

  rows.forEach((row) => {
    const currency = row.currency || 'Unknown';
    outstandingByCurrency[currency] = (outstandingByCurrency[currency] || 0) + row.outstanding;
    if (row.isPartiallyPaid) {
      partiallyPaidCount += 1;
      partiallyPaidOutstandingByCurrency[currency] = (partiallyPaidOutstandingByCurrency[currency] || 0) + row.outstanding;
    } else {
      fullyUnpaidCount += 1;
    }
    if (row.status === 'overdue') overdueCount += 1;
  });

  return {
    rows,
    summary: {
      outstandingByCurrency,
      partiallyPaidOutstandingByCurrency,
      fullyUnpaidCount,
      partiallyPaidCount,
      overdueCount,
    },
    currencies: Object.keys(outstandingByCurrency).sort(),
  };
}
