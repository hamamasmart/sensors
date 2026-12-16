import React from 'react';
import { PluginPage } from '@grafana/runtime';
import { ChatView } from '../components/chat/ChatView';

export default function ChatPage() {
  return (
    <PluginPage>
      <ChatView variant="page" />
    </PluginPage>
  );
}
