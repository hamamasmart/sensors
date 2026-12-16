import pluginJson from './plugin.json';

export const PLUGIN_ID = pluginJson.id;
export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

/** Title of the side chat component (Grafana uses it to identify the sidebar component). */
export const SIDEBAR_TITLE = 'Hamama Assistant';
