import React, { Suspense, lazy } from 'react';
import { AppPlugin, AppRootProps, PluginExtensionPanelContext, PluginExtensionPoints } from '@grafana/data';
import { mcp } from '@grafana/llm';
import { LoadingPlaceholder } from '@grafana/ui';
import type { PageContext } from './assistant/context';
import pluginJson from './plugin.json';
import { SIDEBAR_TITLE } from './constants';
import type { SidebarProps } from './sidebar/SidebarChat';

const LazyApp = lazy(() => import('./components/App/App'));
const LazySidebar = lazy(() => import('./sidebar/SidebarChat'));

// The MCP client connects (over Grafana Live) to the Grafana LLM app's MCP
// server, which provides the Grafana tools.
function Root(props: AppRootProps) {
  return (
    <mcp.MCPClientProvider appName={pluginJson.id} appVersion={pluginJson.info.version}>
      <Suspense fallback={<LoadingPlaceholder text="" />}>
        <LazyApp {...props} />
      </Suspense>
    </mcp.MCPClientProvider>
  );
}

function Sidebar(props: SidebarProps) {
  return (
    <Suspense fallback={<LoadingPlaceholder text="" />}>
      <LazySidebar {...props} />
    </Suspense>
  );
}

const ASK_TITLE = 'Ask Hamama Assistant';

export const plugin = new AppPlugin<{}>()
  .setRootPage(Root)
  // Side chat, docked next to any page (Grafana's extension sidebar).
  .addComponent<SidebarProps>({
    targets: [PluginExtensionPoints.ExtensionSidebar],
    title: SIDEBAR_TITLE,
    description: 'Chat about dashboards and sensor data',
    component: Sidebar,
  })
  // Grafana only offers a sidebar component when the plugin also adds a link
  // with the same title to the sidebar extension point; returning {} from
  // configure makes it available on every page.
  .addLink({
    targets: [PluginExtensionPoints.ExtensionSidebar],
    title: SIDEBAR_TITLE,
    description: 'Chat about dashboards and sensor data',
    configure: () => ({}),
    onClick: (_event, helpers) => helpers.openSidebar(SIDEBAR_TITLE),
  })
  // Panel menu → open the side chat about this panel.
  .addLink<PluginExtensionPanelContext>({
    targets: [PluginExtensionPoints.DashboardPanelMenu],
    title: ASK_TITLE,
    description: 'Ask the assistant about this panel',
    icon: 'ai-sparkle',
    onClick: (_event, helpers) => {
      const panel = helpers.context;
      const context: PageContext | undefined =
        panel?.dashboard?.uid !== undefined
          ? {
              kind: 'panel',
              dashboardUid: panel.dashboard.uid,
              dashboardTitle: panel.dashboard.title,
              panelId: panel.id,
              panelTitle: panel.title,
            }
          : undefined;
      helpers.openSidebar(SIDEBAR_TITLE, { context });
    },
  })
  // Command palette (Ctrl/Cmd+K) → open the side chat.
  .addLink({
    targets: [PluginExtensionPoints.CommandPalette],
    title: ASK_TITLE,
    description: 'Open the AI assistant',
    onClick: (_event, helpers) => helpers.openSidebar(SIDEBAR_TITLE),
  });
