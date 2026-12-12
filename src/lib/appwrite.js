import { Client, Account, TablesDB, Functions, Realtime, Channel, ID, Query, Permission, Role } from 'appwrite';

export const cfg = {
  // Public identifiers (safe in the browser). Defaults keep the app working if the
  // Vercel environment variables were not set; they can still be overridden there.
  endpoint: import.meta.env.VITE_APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1',
  project: import.meta.env.VITE_APPWRITE_PROJECT_ID || '6b13be00001c5b1d1524',
  db: import.meta.env.VITE_APPWRITE_DATABASE_ID || 'zarrar_crm',
  adminFn: import.meta.env.VITE_APPWRITE_ADMIN_FUNCTION_ID || 'crm-admin',
};

const client = new Client().setEndpoint(cfg.endpoint).setProject(cfg.project);

export const account = new Account(client);
export const tablesDB = new TablesDB(client);
export const functions = new Functions(client);
// One shared Realtime client keeps the paid-closing listener alive across CRM routes.
export const realtime = new Realtime(client);
export { Channel, ID, Query, Permission, Role };
