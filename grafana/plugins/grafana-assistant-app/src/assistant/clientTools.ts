// Tools that run in the browser, next to Grafana's MCP tools: navigation,
// live dashboard editing (Grafana's Dashboard Mutation API), dashboard
// previews, and functions other plugins expose to the Assistant.

import { locationService } from '@grafana/runtime';
import { z } from 'zod';
import type { ToolResult } from './agent';

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ClientTool {
  definition: ToolDefinition;
  run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>;
}

/** Grafana's Dashboard Mutation API (restricted API, granted to grafana-assistant-app). */
export interface DashboardMutationAPI {
  execute(mutation: { type: string; payload: unknown }): Promise<unknown>;
  getPayloadSchema(commandId: string): unknown;
  getAvailableCommands(): string[];
}

/** Functions other plugins expose on grafana-assistant-app/callback/v0-alpha. */
export interface FunctionNamespace {
  namespace: string;
  functions: Record<string, (...args: unknown[]) => unknown>;
}

/** Minimal user storage (usePluginUserStorage). */
export interface KeyValueStorage {
  setItem(key: string, value: string): Promise<void>;
}

export interface ClientToolEnv {
  mutationApi?: DashboardMutationAPI;
  functions?: FunctionNamespace[];
  userStorage?: KeyValueStorage;
  /** Tools passed in by callers (e.g. inline assistant `tools`, created with createTool). */
  extraTools?: ClientTool[];
}

const ok = (text: string): ToolResult => ({ text, isError: false });
const fail = (text: string): ToolResult => ({ text, isError: true });

function stringify(v: unknown): string {
  if (typeof v === 'string') {
    return v;
  }
  try {
    return JSON.stringify(v, null, 2) ?? String(v);
  } catch {
    return String(v);
  }
}

/** Only in-app Grafana paths: "/d/abc", "/explore?...". */
export function safeGrafanaPath(path: unknown): string | null {
  if (typeof path !== 'string') {
    return null;
  }
  const p = path.trim();
  if (!p.startsWith('/') || p.startsWith('//')) {
    return null;
  }
  return p;
}

/** JSON Schema for a Grafana mutation command payload (zod schema from core). */
export function payloadJsonSchema(schema: unknown): unknown {
  if (!schema) {
    return null;
  }
  try {
    return z.toJSONSchema(schema as z.ZodType, { unrepresentable: 'any' });
  } catch {
    return { type: 'object', description: 'Payload schema unavailable; see the command name.' };
  }
}

function navigationTools(): ClientTool[] {
  return [
    {
      definition: {
        type: 'function',
        function: {
          name: 'navigate_to',
          description:
            'Open a page in Grafana for the user (the assistant stays open). Use a Grafana path such as "/d/<uid>", "/explore?...", "/alerting/list", "/dashboards". Use it after creating something so the user sees it.',
          parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
        },
      },
      run: async (args) => {
        const path = safeGrafanaPath(args.path);
        if (!path) {
          return fail('path must be a Grafana path starting with "/"');
        }
        locationService.push(path);
        return ok(`Opened ${path}`);
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'open_dashboard',
          description: 'Open a dashboard by UID for the user (the assistant stays open).',
          parameters: { type: 'object', properties: { uid: { type: 'string' } }, required: ['uid'] },
        },
      },
      run: async (args) => {
        if (typeof args.uid !== 'string' || !args.uid) {
          return fail('uid is required');
        }
        locationService.push(`/d/${encodeURIComponent(args.uid)}`);
        return ok(`Opened dashboard ${args.uid}`);
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'get_current_page',
          description: 'The Grafana page the user is looking at right now (path, query, title).',
          parameters: { type: 'object', properties: {} },
        },
      },
      run: async () => {
        const loc = locationService.getLocation();
        return ok(stringify({ path: loc.pathname, query: loc.search, title: document.title }));
      },
    },
  ];
}

function mutationTools(api: DashboardMutationAPI): ClientTool[] {
  const commands = () => {
    try {
      return api.getAvailableCommands();
    } catch {
      return [];
    }
  };
  const available = commands();
  if (available.length === 0) {
    return [];
  }
  return [
    {
      definition: {
        type: 'function',
        function: {
          name: 'dashboard_commands',
          description:
            'Live-edit the dashboard that is open on screen (Grafana Dashboard Mutation API). Returns the payload JSON Schema of the given commands. Call it before dashboard_execute for any command you have not used yet. Available commands: ' +
            available.join(', '),
          parameters: {
            type: 'object',
            properties: { commands: { type: 'array', items: { type: 'string' } } },
            required: ['commands'],
          },
        },
      },
      run: async (args) => {
        const names = Array.isArray(args.commands) ? args.commands.map(String) : [];
        const out: Record<string, unknown> = {};
        for (const n of names) {
          out[n] = commands().includes(n) ? payloadJsonSchema(api.getPayloadSchema(n)) : 'not available here';
        }
        return ok(stringify(out));
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'dashboard_execute',
          description:
            'Run one Dashboard Mutation API command on the open dashboard, e.g. GET_DASHBOARD_INFO, LIST_PANELS, GET_SPEC, ADD_PANEL, UPDATE_PANEL, REMOVE_PANEL, ADD_VARIABLE, UNDO. Changes show up immediately and the user decides whether to save. Use START_BATCH/END_BATCH around several edits.',
          parameters: {
            type: 'object',
            properties: { command: { type: 'string' }, payload: { type: 'object' } },
            required: ['command'],
          },
        },
      },
      run: async (args) => {
        const command = String(args.command ?? '');
        if (!commands().includes(command)) {
          return fail(`Unknown or unavailable command "${command}". Available: ${commands().join(', ')}`);
        }
        try {
          const result = await api.execute({ type: command, payload: args.payload ?? {} });
          return ok(stringify(result ?? 'done'));
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    },
  ];
}

function functionTools(namespaces: FunctionNamespace[]): ClientTool[] {
  const list = namespaces.flatMap((n) => Object.keys(n.functions ?? {}).map((f) => `${n.namespace}.${f}`));
  if (list.length === 0) {
    return [];
  }
  return [
    {
      definition: {
        type: 'function',
        function: {
          name: 'call_plugin_function',
          description: 'Call a function another Grafana plugin exposes to the assistant. Available: ' + list.join(', '),
          parameters: {
            type: 'object',
            properties: {
              namespace: { type: 'string' },
              function: { type: 'string' },
              args: { type: 'array', items: {}, description: 'Positional arguments' },
            },
            required: ['namespace', 'function'],
          },
        },
      },
      run: async (args) => {
        const ns = namespaces.find((n) => n.namespace === args.namespace);
        const fn = ns?.functions?.[String(args.function)];
        if (!fn) {
          return fail(`No function ${String(args.namespace)}.${String(args.function)}`);
        }
        try {
          const result = await fn(...(Array.isArray(args.args) ? args.args : []));
          return ok(stringify(result ?? 'done'));
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    },
  ];
}

function previewTool(storage: KeyValueStorage): ClientTool {
  return {
    definition: {
      type: 'function',
      function: {
        name: 'preview_dashboard',
        description:
          'Show the user a draft dashboard without saving it (Grafana opens it as an assistant preview; the user can save it from there). Pass the full dashboard JSON model.',
        parameters: {
          type: 'object',
          properties: { dashboard: { type: 'object', description: 'Dashboard JSON (title, panels, ...)' } },
          required: ['dashboard'],
        },
      },
    },
    run: async (args) => {
      if (!args.dashboard || typeof args.dashboard !== 'object') {
        return fail('dashboard (JSON object) is required');
      }
      const key = `preview-${Date.now()}`;
      await storage.setItem(key, JSON.stringify(args.dashboard));
      // Core reads it back with loadAssistantPreviewDashboard(base64(key)).
      locationService.push(`/dashboard/assistant-preview/${encodeURIComponent(btoa(key))}`);
      return ok('Opened the dashboard preview for the user.');
    },
  };
}

export function buildClientTools(env: ClientToolEnv): ClientTool[] {
  return [
    ...navigationTools(),
    ...(env.mutationApi ? mutationTools(env.mutationApi) : []),
    ...(env.functions ? functionTools(env.functions) : []),
    ...(env.userStorage ? [previewTool(env.userStorage)] : []),
    ...(env.extraTools ?? []),
  ];
}

/**
 * After a tool created or saved a dashboard, the dashboard to open for the
 * user (Grafana's update_dashboard returns its uid/url), unless it's already open.
 */
export function dashboardToOpen(toolName: string, resultText: string, currentPath: string): string | null {
  if (toolName !== 'update_dashboard') {
    return null;
  }
  let parsed: { uid?: unknown; url?: unknown } | null = null;
  try {
    parsed = JSON.parse(resultText);
  } catch {
    const m = resultText.match(/"uid"\s*:\s*"([^"]+)"/);
    parsed = m ? { uid: m[1] } : null;
  }
  const url = typeof parsed?.url === 'string' ? safeGrafanaPath(parsed.url) : null;
  const uid = typeof parsed?.uid === 'string' ? parsed.uid : null;
  const target = url ?? (uid ? `/d/${encodeURIComponent(uid)}` : null);
  if (!target) {
    return null;
  }
  const targetUid = uid ?? target.match(/^\/d\/([^/?]+)/)?.[1];
  if (targetUid && currentPath.startsWith(`/d/${targetUid}`)) {
    return null;
  }
  return target;
}
