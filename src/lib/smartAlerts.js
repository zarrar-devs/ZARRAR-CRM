import { serviceFinancials } from './finance.js';
import { addCalendarDays, businessDateKey, businessDateKeyOf, calendarDaysBetween } from './businessDates.js';

const EPSILON = 0.005;

function paymentsByService(payments = []) {
  const grouped = new Map();
  payments.forEach((payment) => {
    if (!payment.clientServiceId) return;
    const rows = grouped.get(payment.clientServiceId) || [];
    rows.push(payment);
    grouped.set(payment.clientServiceId, rows);
  });
  return grouped;
}

/** Build read-only alerts from the existing clients, client_services and payments rows. */
export function buildSmartAlerts({ clients = [], services = [], payments = [] } = {}, now = new Date()) {
  const todayKey = businessDateKey(now);
  if (!todayKey) return [];
  const endOfWindow = addCalendarDays(todayKey, 7);
  const clientsById = new Map(clients.map((client) => [client.$id, client]));
  const groupedPayments = paymentsByService(payments);
  const alerts = [];

  services.forEach((service) => {
    if (!service || !service.$id || service.status === 'cancelled') return;
    const client = clientsById.get(service.clientId) || null;
    const financials = serviceFinancials(service, groupedPayments.get(service.$id) || [], now);

    const dueDate = businessDateKeyOf(service.nextPaymentDue);
    if (dueDate && financials.outstanding > EPSILON) {
      const daysUntilDue = calendarDaysBetween(todayKey, dueDate);
      if (daysUntilDue < 0) {
        alerts.push({
          id: `payment-overdue:${service.$id}`,
          type: 'overdue',
          priority: 0,
          clientId: service.clientId,
          clientName: client?.name || 'Client unavailable',
          serviceName: service.serviceName || 'Unnamed service',
          dueDate,
          daysOverdue: Math.abs(daysUntilDue),
          outstanding: financials.outstanding,
          currency: service.currency || 'Unknown',
        });
      } else if (daysUntilDue === 0) {
        alerts.push({
          id: `payment-today:${service.$id}`,
          type: 'due_today',
          priority: 1,
          clientId: service.clientId,
          clientName: client?.name || 'Client unavailable',
          serviceName: service.serviceName || 'Unnamed service',
          dueDate,
          daysRemaining: 0,
          outstanding: financials.outstanding,
          currency: service.currency || 'Unknown',
        });
      } else if (daysUntilDue <= 7) {
        alerts.push({
          id: `payment-upcoming:${service.$id}`,
          type: 'upcoming_payment',
          priority: 2,
          clientId: service.clientId,
          clientName: client?.name || 'Client unavailable',
          serviceName: service.serviceName || 'Unnamed service',
          dueDate,
          daysRemaining: daysUntilDue,
          outstanding: financials.outstanding,
          currency: service.currency || 'Unknown',
        });
      }
    }

    // End-date reminders are only for services explicitly marked active.
    if (service.status === 'active' && service.endDate) {
      const endDate = businessDateKeyOf(service.endDate);
      if (endDate && endDate >= todayKey && endDate <= endOfWindow) {
        alerts.push({
          id: `service-ending:${service.$id}`,
          type: 'service_ending',
          priority: 3,
          clientId: service.clientId,
          clientName: client?.name || 'Client unavailable',
          serviceName: service.serviceName || 'Unnamed service',
          endDate,
          daysRemaining: calendarDaysBetween(todayKey, endDate),
          currency: service.currency || 'Unknown',
        });
      }
    }
  });

  return alerts.sort((a, b) => a.priority - b.priority
    || ((a.dueDate || a.endDate || '').localeCompare(b.dueDate || b.endDate || ''))
    || a.clientName.localeCompare(b.clientName));
}
