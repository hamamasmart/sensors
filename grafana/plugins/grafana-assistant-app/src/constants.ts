import pluginJson from './plugin.json';

export const PLUGIN_ID = pluginJson.id;
export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

/**
 * Title of the sidebar component and link. It's an identifier: the @grafana/assistant SDK
 * (isAssistantAvailable / openAssistant) looks for exactly this title.
 */
export const SIDEBAR_TITLE = 'Grafana Assistant';

/** Name shown in our own UI. */
export const DISPLAY_NAME = 'Hamama Assistant';

/** localStorage key core reads to continue the conversation on screen (assistantSidebarState.ts). */
export const ACTIVE_CHAT_ID_KEY = 'grafana-assistant-active-chat-id';
