/** Whether a paid-closing popup may be presented over the active CRM page.
 * The route is intentionally ignored: this is a global, app-wide notification.
 */
export function canShowDashboardNotifications({ visibilityState, hasFocus, online }) {
  return visibilityState === 'visible' && hasFocus === true && online !== false;
}
