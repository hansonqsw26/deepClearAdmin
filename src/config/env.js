/**
 * Build-time settings. Create React App only exposes variables that start with
 * REACT_APP_ — set them in .env.local (dev) or .env.production (build).
 */
const trimSlash = (value) => value.replace(/\/+$/, '');

/**
 * Settings from /config.js, loaded by index.html before the app. Empty on production;
 * the dev site serves one that points at the dev API. Lets one build serve both sites.
 */
const runtime = (typeof window !== 'undefined' && window.DEEPCLEAR_CONFIG) || {};
const pick = (key, envValue, fallback) => runtime[key] || envValue || fallback;

/** "production" or "dev". Dev shows a DEV badge so nobody mistakes it for the live site. */
export const ENVIRONMENT = pick('environment', process.env.REACT_APP_ENVIRONMENT, 'production');
export const IS_DEV_ENVIRONMENT = ENVIRONMENT !== 'production';

/** Base URL of the DeepClear API, without a trailing slash. */
export const API_BASE_URL = trimSlash(pick('apiBaseUrl', process.env.REACT_APP_API_BASE_URL, 'https://deepclear.ca/api'));

/** Portal addresses, used in welcome messages with login details. */
export const CLIENT_PORTAL_URL = trimSlash(pick('clientPortalUrl', process.env.REACT_APP_CLIENT_PORTAL_URL, 'https://client.deepclear.ca'));
export const ADMIN_PORTAL_URL = trimSlash(pick('adminPortalUrl', process.env.REACT_APP_ADMIN_PORTAL_URL, 'https://admin.deepclear.ca'));

/** localStorage key that holds the logged-in user (and their token). */
export const SESSION_STORAGE_KEY = 'adminUser';

/** Which portal this build is: decides the /admin or /client API prefix. */
export const APP_ROLE = 'admin';

/**
 * Trucking (truck tickets): hidden for now. Build with REACT_APP_TRUCKING_ENABLED=true to show the
 * menu entry, the pages and the dashboard lines again. Nothing is deleted.
 */
export const TRUCKING_ENABLED = process.env.REACT_APP_TRUCKING_ENABLED === 'true';
