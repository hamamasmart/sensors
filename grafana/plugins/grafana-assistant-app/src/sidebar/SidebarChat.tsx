import React, { useEffect, useMemo } from 'react';
import { mcp } from '@grafana/llm';
import { config } from '@grafana/runtime';
import type { PageContext } from '../assistant/context';
import { ChatView } from '../components/chat/ChatView';
import { enrichContext } from '../components/chat/useAssistant';
import type { ChatContextItem } from '../sdk/contextItems';
import { type OpenRequest, getChatStore } from '../state/chatStore';
import pluginJson from '../plugin.json';

export { SIDEBAR_TITLE } from '../constants';

/** Props core forwards from openAssistant()/toggleAssistant() (@grafana/assistant SDK), plus our panel context. */
export interface SidebarProps {
  initialRequestId?: string;
  initialPrompt?: string;
  initialContext?: ChatContextItem[];
  initialAutoSend?: boolean;
  origin?: string;
  initialMode?: string;
  chatId?: string;
  appendContext?: boolean;
  initialAgentSkillInvocationName?: string;
  extensionSidebarPresentation?: 'docked' | 'floating';
  /** From our "Ask Assistant" panel menu link. */
  context?: PageContext;
}

/** The side chat, docked in Grafana's extension sidebar on every page. */
export default function SidebarChat(props: SidebarProps) {
  const { context } = props;
  useEffect(() => {
    if (context) {
      const store = getChatStore(config.bootData.user.login);
      enrichContext(context).then((c) => store.setPageContext(c, { pin: true }));
    }
  }, [context]);

  const request: OpenRequest | undefined = useMemo(
    () =>
      props.initialRequestId || props.initialPrompt || props.initialContext?.length
        ? {
            requestId: props.initialRequestId,
            prompt: props.initialPrompt,
            context: props.initialContext,
            autoSend: props.initialAutoSend,
            origin: props.origin,
            mode: props.initialMode,
            chatId: props.chatId,
            appendContext: props.appendContext,
            skill: props.initialAgentSkillInvocationName,
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one request per initialRequestId
    [props.initialRequestId, props.initialPrompt]
  );

  return (
    <mcp.MCPClientProvider appName={pluginJson.id} appVersion={pluginJson.info.version}>
      <ChatView
        key={request?.requestId ?? 'sidebar'}
        variant="sidebar"
        request={request}
        presentation={props.extensionSidebarPresentation}
      />
    </mcp.MCPClientProvider>
  );
}
