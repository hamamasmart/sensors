import React, { Suspense, lazy } from 'react';
import { AppPlugin, AppRootProps } from '@grafana/data';
import { mcp } from '@grafana/llm';
import { LoadingPlaceholder } from '@grafana/ui';
import pluginJson from './plugin.json';

const LazyApp = lazy(() => import('./components/App/App'));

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

export const plugin = new AppPlugin<{}>().setRootPage(Root);
