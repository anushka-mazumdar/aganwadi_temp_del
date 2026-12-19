export const DEMO_MODE = false;
export const SHOW_DASHBOARD_OPERATIONS = true;

// Pilot mode (default on): the landing page lists the pilot features.
// Every page is shown; supply pages say which movement data they use (components/DataBanner.jsx).
export const PILOT_MODE = import.meta.env.VITE_PILOT_MODE !== '0';
