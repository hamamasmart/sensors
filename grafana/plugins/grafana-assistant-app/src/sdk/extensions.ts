// What other plugins contribute to the assistant, per the @grafana/assistant SDK:
//  - grafana-assistant-app/callback/v0-alpha: namespaces of functions we can call
//  - grafana-assistant-app/extension/v1: manifests with starters, skills, modes (prompt contributions), chits

import { useMemo } from 'react';
import { usePluginFunctions } from '@grafana/runtime';
import type { ModeContribution, SkillInfo } from '../assistant/prompt';
import type { FunctionNamespace } from '../assistant/clientTools';

export const CALLBACK_EXTENSION_POINT = 'grafana-assistant-app/callback/v0-alpha';
export const ASSISTANT_EXTENSION_POINT = 'grafana-assistant-app/extension/v1';

export interface Starter {
  label?: string;
  message: string;
}

interface Manifest {
  schemaVersion?: number;
  starters?: Starter[];
  skills?: SkillInfo[];
  promptContributions?: ModeContribution[];
}

export interface AssistantExtensions {
  functions: FunctionNamespace[];
  starters: Starter[];
  skills: SkillInfo[];
  modes: ModeContribution[];
}

function safeCall<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/** Reads callback functions and extension manifests from installed plugins. */
export function useAssistantExtensions(): AssistantExtensions {
  const callbacks = usePluginFunctions<() => FunctionNamespace[]>({ extensionPointId: CALLBACK_EXTENSION_POINT });
  const manifests = usePluginFunctions<() => Manifest>({ extensionPointId: ASSISTANT_EXTENSION_POINT });
  return useMemo(() => {
    const functions = callbacks.functions.flatMap((f) => safeCall(() => f.fn()) ?? []).filter((n) => n?.namespace && n.functions);
    const list = manifests.functions.map((f) => safeCall(() => f.fn())).filter((m): m is Manifest => Boolean(m));
    return {
      functions,
      starters: list.flatMap((m) => m.starters ?? []).filter((s) => s?.message),
      skills: list.flatMap((m) => m.skills ?? []).filter((s) => s?.id && s.content),
      modes: list.flatMap((m) => m.promptContributions ?? []).filter((m) => m?.modeId),
    };
  }, [callbacks.functions, manifests.functions]);
}
