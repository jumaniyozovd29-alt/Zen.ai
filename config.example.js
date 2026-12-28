// Rename this file to config.js for local/static hosting use.
// Publishable key is intended for browser use with RLS enabled. Never put a secret/service_role key here.
window.ZENAI_CONFIG = {
  SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'YOUR_SUPABASE_PUBLISHABLE_KEY',
  // Optional legacy alias during migration:
  SUPABASE_ANON_KEY: '',
  API_BASE: 'https://YOUR_BACKEND.example.com'
};
