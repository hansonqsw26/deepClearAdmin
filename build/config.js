// Runtime settings, read before the app starts.
// Production serves this empty file, so the app uses its built-in live URLs.
// The dev site serves its own config.js instead (see deepClear repo: deploy/portal-config.dev.*.js):
//   window.DEEPCLEAR_CONFIG = { environment: 'dev', apiBaseUrl: 'https://dev.deepclear.ca/api', ... };
window.DEEPCLEAR_CONFIG = window.DEEPCLEAR_CONFIG || {};
