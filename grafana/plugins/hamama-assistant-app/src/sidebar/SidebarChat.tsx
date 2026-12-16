import React, { useEffect } from 'react';
import { mcp } from '@grafana/llm';
import { config } from '@grafana/runtime';
import type { PageContext } from '../assistant/context';
import { ChatView } from '../components/chat/ChatView';
import { enrichContext } from '../components/chat/useAssistant';
import { getChatStore } from '../state/chatStore';
import pluginJson from '../plugin.json';

export { SIDEBAR_TITLE } from '../constants';

export interface SidebarProps {
  /** Context passed by an "Ask Hamama Assistant" link (e.g. a panel). */
  context?: PageContext;
}

/** The side chat, docked in Grafana's extension sidebar on every page. */
export default function SidebarChat({ context }: SidebarProps) {
  useEffect(() => {
    if (context) {
      const store = getChatStore(config.bootData.user.login);
      enrichContext(context).then((c) => store.setPageContext(c, { pin: true }));
    }
  }, [context]);

  return (
    <mcp.MCPClientProvider appName={pluginJson.id} appVersion={pluginJson.info.version}>
      <ChatView variant="sidebar" />
    </mcp.MCPClientProvider>
  );
}
