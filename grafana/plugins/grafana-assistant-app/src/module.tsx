import React, { Suspense, lazy } from 'react';
import { AppPlugin, AppRootProps, PluginExtensionPanelContext, PluginExtensionPoints } from '@grafana/data';
import { mcp } from '@grafana/llm';
import { LoadingPlaceholder } from '@grafana/ui';
import type { PageContext } from './assistant/context';
import type { AppConfigProps } from './components/AppConfig/AppConfig';
import { SIDEBAR_TITLE } from './constants';
import pluginJson from './plugin.json';
import { registerInlineAssistant } from './sdk/inline';
import type { SidebarProps } from './sidebar/SidebarChat';
import type { StandalonePromptProps } from './sdk/ExposedComponents';

const LazyApp = lazy(() => import('./components/App/App'));
const LazySidebar = lazy(() => import('./sidebar/SidebarChat'));
const LazyConfig = lazy(() => import('./components/AppConfig/AppConfig'));
const LazyStandalonePrompt = lazy(() => import('./sdk/ExposedComponents').then((m) => ({ default: m.StandalonePrompt })));
const LazyGrotTopic = lazy(() => import('./sdk/ExposedComponents').then((m) => ({ default: m.GrotTopic })));

// The SDK's inline generation (useInlineAssistant, AITextArea) looks up a
// factory on window; register it as soon as Grafana preloads the plugin.
registerInlineAssistant();

const fallback = <LoadingPlaceholder text="" />;

// The MCP client connects (over Grafana Live) to the Grafana LLM app's MCP
// server, which provides the Grafana tools.
function Root(props: AppRootProps) {
  return (
    <mcp.MCPClientProvider appName={pluginJson.id} appVersion={pluginJson.info.version}>
      <Suspense fallback={fallback}>
        <LazyApp {...props} />
      </Suspense>
    </mcp.MCPClientProvider>
  );
}

const Sidebar = (props: SidebarProps) => (
  <Suspense fallback={fallback}>
    <LazySidebar {...props} />
  </Suspense>
);

const Config = (props: AppConfigProps) => (
  <Suspense fallback={fallback}>
    <LazyConfig {...props} />
  </Suspense>
);

export const plugin = new AppPlugin<{}>()
  .setRootPage(Root)
  .addConfigPage({ title: 'Configuration', icon: 'cog', body: Config, id: 'configuration' })
  // The side chat. The title is an identifier: the @grafana/assistant SDK
  // (isAssistantAvailable/openAssistant) looks for exactly this component and link.
  .addComponent<SidebarProps>({
    targets: [PluginExtensionPoints.ExtensionSidebar],
    title: SIDEBAR_TITLE,
    description: 'Chat about dashboards and data',
    component: Sidebar,
  })
  .addLink({
    targets: [PluginExtensionPoints.ExtensionSidebar],
    title: SIDEBAR_TITLE,
    description: 'Chat about dashboards and data',
    configure: () => ({}),
    onClick: (_event, helpers) => helpers.openSidebar(SIDEBAR_TITLE),
  })
  // Panel menu → open the side chat about this panel.
  .addLink<PluginExtensionPanelContext>({
    targets: [PluginExtensionPoints.DashboardPanelMenu],
    title: 'Ask Assistant',
    description: 'Ask the assistant about this panel',
    icon: 'ai-sparkle',
    onClick: (_event, helpers) => {
      const panel = helpers.context;
      const context: PageContext | undefined =
        panel?.dashboard?.uid !== undefined
          ? { kind: 'panel', dashboardUid: panel.dashboard.uid, dashboardTitle: panel.dashboard.title, panelId: panel.id, panelTitle: panel.title }
          : undefined;
      helpers.openSidebar(SIDEBAR_TITLE, { context });
    },
  })
  // Components Grafana core embeds by ID.
  .exposeComponent<StandalonePromptProps>({
    id: 'grafana-assistant-app/standalone-prompt/v1',
    title: 'Assistant prompt',
    description: 'Prompt input that starts an assistant conversation',
    component: (props) => (
      <Suspense fallback={fallback}>
        <LazyStandalonePrompt {...props} />
      </Suspense>
    ),
  })
  .exposeComponent<{ grotId?: string; topic?: number }>({
    id: 'grafana-assistant-app/grot-topic/v1',
    title: 'Assistant topic',
    description: 'Shows an assistant topic',
    component: (props) => (
      <Suspense fallback={fallback}>
        <LazyGrotTopic {...props} />
      </Suspense>
    ),
  });
