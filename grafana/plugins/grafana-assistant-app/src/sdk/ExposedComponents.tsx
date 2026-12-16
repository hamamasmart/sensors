// Components Grafana core embeds by ID:
//  - grafana-assistant-app/standalone-prompt/v1 (dashboard landing prompt)
//  - grafana-assistant-app/grot-topic/v1 (Grafana Cloud "grots"; not available here)

import React, { ReactNode, useState } from 'react';
import { Alert } from '@grafana/ui';
import { Composer, Option } from '../components/chat/Composer';
import { ChatContextItem, chipOf } from './contextItems';

export interface StandalonePromptProps {
  onSubmit: (prompt: string, contextItems: ChatContextItem[]) => void | Promise<void>;
  placeholder?: string;
  hideModeSelector?: boolean;
  mode?: string;
  className?: string;
  hostContextItems?: ChatContextItem[];
  onHostContextItemRemove?: (id: string) => void;
  renderHostActions?: () => ReactNode;
  focusRequest?: number;
}

const MODES: Option[] = [
  { value: 'dashboarding', label: 'Dashboarding' },
  { value: 'assistant', label: 'Assistant' },
  { value: 'investigation', label: 'Investigation' },
];

export function StandalonePrompt(props: StandalonePromptProps) {
  const [value, setValue] = useState('');
  const [chosenMode, setMode] = useState<string | undefined>(undefined);
  const mode = chosenMode ?? props.mode ?? 'dashboarding';
  const [busy, setBusy] = useState(false);
  const items = props.hostContextItems ?? [];
  const submit = async () => {
    const prompt = value.trim();
    if (!prompt) {
      return;
    }
    setBusy(true);
    try {
      // A rejected promise keeps the text (core contract).
      await props.onSubmit(prompt, items);
      setValue('');
    } catch {
      // keep the prompt
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={props.className}>
      <Composer
        value={value}
        onChange={setValue}
        onSend={submit}
        busy={busy}
        disabled={false}
        chips={items.map((i) => {
          const c = chipOf(i);
          return { ...c, onRemove: props.onHostContextItemRemove ? () => props.onHostContextItemRemove!(c.id) : undefined };
        })}
        modes={props.hideModeSelector ? undefined : MODES}
        mode={mode}
        onModeChange={setMode}
        placeholder={props.placeholder ?? 'Describe the dashboard you want…'}
        focusRequest={props.focusRequest}
        extraActions={props.renderHostActions?.()}
        footnote={false}
      />
    </div>
  );
}

export function GrotTopic(_props: { grotId?: string; topic?: number }) {
  return (
    <Alert severity="info" title="Not available in this Grafana">
      Grot topics are a Grafana Cloud Assistant feature. This Grafana runs a self-hosted assistant without it.
    </Alert>
  );
}
