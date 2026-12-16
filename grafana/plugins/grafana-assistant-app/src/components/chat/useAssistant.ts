import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePageComponents, usePageContext, useQuestions } from '@grafana/assistant';
import { useRestrictedGrafanaApis } from '@grafana/data';
import { mcp } from '@grafana/llm';
import { config, getBackendSrv, locationService, usePluginUserStorage } from '@grafana/runtime';
import type { AgentDeps } from '../../assistant/agent';
import { AssistantConfig, fetchConfig, streamCompletion } from '../../assistant/backendClient';
import { ClientTool, DashboardMutationAPI, buildClientTools, dashboardToOpen } from '../../assistant/clientTools';
import { PageContext, contextFromLocation } from '../../assistant/context';
import { systemPrompt } from '../../assistant/prompt';
import { filterToolsByAvailability } from '../../assistant/toolFilter';
import { PLUGIN_BASE_URL } from '../../constants';
import { formatItem } from '../../sdk/contextItems';
import { useAssistantExtensions } from '../../sdk/extensions';
import { ChatStore, OpenRequest, SendEnv, getChatStore, useChatState } from '../../state/chatStore';

export type Health = { state: 'loading' } | { state: 'ok' } | { state: 'error'; message: string };

let datasourceTypesPromise: Promise<Set<string>> | null = null;
function datasourceTypes(): Promise<Set<string>> {
  if (!datasourceTypesPromise) {
    datasourceTypesPromise = getBackendSrv()
      .get('/api/datasources', undefined, undefined, { showErrorAlert: false })
      .then((list: Array<{ type: string }>) => new Set(list.map((d) => d.type)))
      .catch(() => new Set<string>());
  }
  return datasourceTypesPromise;
}

let configPromise: Promise<AssistantConfig> | null = null;
function loadConfig(): Promise<AssistantConfig> {
  if (!configPromise) {
    configPromise = fetchConfig().catch((e) => {
      configPromise = null;
      throw e;
    });
  }
  return configPromise;
}

const titleCache = new Map<string, Promise<{ title?: string; panels: Map<string, string> }>>();

/** Clears the per-tab caches (for tests, and after an admin changes settings). */
export function resetAssistantCaches() {
  configPromise = null;
  datasourceTypesPromise = null;
  titleCache.clear();
}

function dashboardInfo(uid: string) {
  if (!titleCache.has(uid)) {
    titleCache.set(
      uid,
      getBackendSrv()
        .get(`/api/dashboards/uid/${encodeURIComponent(uid)}`, undefined, undefined, { showErrorAlert: false })
        .then((r: { dashboard?: { title?: string; panels?: Array<{ id?: number; title?: string; panels?: unknown[] }> } }) => {
          const panels = new Map<string, string>();
          const walk = (list?: Array<{ id?: number; title?: string; panels?: unknown[] }>) =>
            list?.forEach((p) => {
              if (p.id !== undefined && p.title) {
                panels.set(String(p.id), p.title);
              }
              walk(p.panels as typeof list);
            });
          walk(r.dashboard?.panels);
          return { title: r.dashboard?.title, panels };
        })
        .catch(() => ({ panels: new Map<string, string>() }))
    );
  }
  return titleCache.get(uid)!;
}

/** Adds dashboard/panel titles to a context derived from the URL. */
export async function enrichContext(ctx: PageContext | null): Promise<PageContext | null> {
  if (!ctx || (ctx.kind !== 'dashboard' && ctx.kind !== 'panel') || ctx.dashboardTitle) {
    return ctx;
  }
  const info = await dashboardInfo(ctx.dashboardUid);
  if (ctx.kind === 'panel') {
    return { ...ctx, dashboardTitle: info.title, panelTitle: ctx.panelTitle ?? info.panels.get(String(ctx.panelId)) };
  }
  return { ...ctx, dashboardTitle: info.title };
}

const RULES_KEY = 'rules';
const PREFS_KEY = 'preferences';

/** Everything a chat view needs: shared state, config, rules, and send/stop actions. */
export function useAssistant(opts: { trackPage: boolean }) {
  const user = config.bootData.user;
  const store: ChatStore = getChatStore(user.login);
  const state = useChatState(store);
  const { client, enabled: mcpEnabled, error: mcpError } = mcp.useMCPClient();
  const restricted = useRestrictedGrafanaApis() as { dashboardMutationAPI?: DashboardMutationAPI };
  const userStorage = usePluginUserStorage();
  const pageItems = usePageContext({ allowQuestions: false, allowComponents: true });
  const questions = useQuestions();
  const components = usePageComponents();
  const extensions = useAssistantExtensions();
  const [assistantConfig, setAssistantConfig] = useState<AssistantConfig | null>(null);
  const [health, setHealth] = useState<Health>({ state: 'loading' });
  const [userRules, setUserRules] = useState<string>('');
  const prefsLoaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadConfig()
      .then((c) => {
        if (cancelled) {
          return;
        }
        setAssistantConfig(c);
        setHealth(c.configured ? { state: 'ok' } : { state: 'error', message: 'No model provider key is configured. An admin can set it on the plugin’s configuration page.' });
        if (!store.getState().model) {
          store.setModel(c.defaultModel);
        }
        if (!store.getState().effort) {
          store.setEffort(c.defaultEffort);
        }
      })
      .catch((e) => !cancelled && setHealth({ state: 'error', message: e?.message ?? 'Could not reach the assistant backend.' }));
    return () => {
      cancelled = true;
    };
  }, [store]);

  // Per-user rules and model/effort preferences (Grafana user storage).
  useEffect(() => {
    let cancelled = false;
    userStorage.getItem(RULES_KEY).then((r) => !cancelled && setUserRules(r ?? ''));
    userStorage.getItem(PREFS_KEY).then((p) => {
      if (cancelled || !p) {
        return;
      }
      try {
        const prefs = JSON.parse(p) as { model?: string; effort?: string };
        if (prefs.model) {
          store.setModel(prefs.model);
        }
        if (prefs.effort) {
          store.setEffort(prefs.effort);
        }
      } catch {
        // ignore
      } finally {
        prefsLoaded.current = true;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userStorage, store]);

  const saveUserRules = useCallback(
    async (rules: string) => {
      await userStorage.setItem(RULES_KEY, rules);
      setUserRules(rules);
    },
    [userStorage]
  );

  const setModel = useCallback(
    (model: string) => {
      store.setModel(model);
      void userStorage.setItem(PREFS_KEY, JSON.stringify({ model, effort: store.getState().effort }));
    },
    [store, userStorage]
  );
  const setEffort = useCallback(
    (effort: string) => {
      store.setEffort(effort);
      void userStorage.setItem(PREFS_KEY, JSON.stringify({ model: store.getState().model, effort }));
    },
    [store, userStorage]
  );

  // Follow the page the user is on (side chat only).
  useEffect(() => {
    if (!opts.trackPage) {
      return;
    }
    let seq = 0;
    const update = (pathname: string, search: string) => {
      if (pathname.startsWith(PLUGIN_BASE_URL)) {
        return;
      }
      const mine = ++seq;
      enrichContext(contextFromLocation(pathname, search)).then((ctx) => {
        if (mine === seq) {
          store.setPageContext(ctx);
        }
      });
    };
    const loc = locationService.getLocation();
    update(loc.pathname, loc.search);
    const sub = locationService.getLocationObservable().subscribe((l) => update(l.pathname, l.search));
    return () => sub.unsubscribe();
  }, [opts.trackPage, store]);

  const mutationApi = restricted.dashboardMutationAPI;
  const env: SendEnv = useMemo(
    () => ({
      makeDeps: async ({ model, effort, mode, skill, context }): Promise<AgentDeps> => {
        const clientTools: ClientTool[] = buildClientTools({
          mutationApi,
          functions: extensions.functions,
          userStorage,
        });
        const allMcpTools = client ? mcp.convertToolsToOpenAI((await client.listTools()).tools) : [];
        const mcpTools = filterToolsByAvailability(allMcpTools, await datasourceTypes(), new Set(Object.keys(config.apps ?? {})));
        const clientNames = new Set(clientTools.map((t) => t.definition.function.name));
        const tools = [...clientTools.map((t) => t.definition), ...mcpTools.filter((t) => !clientNames.has(t.function.name))];
        const skillInfo = skill ? extensions.skills.find((s) => s.id === skill || s.title === skill) : undefined;
        const prompt = systemPrompt({
          userName: user.name || user.login,
          userRole: user.orgRole,
          now: new Date(),
          timezone: 'Asia/Jerusalem',
          mode,
          userRules,
          contributedModes: extensions.modes,
          skill: skillInfo,
          context: [...pageItems.map(formatItem), ...context],
          canEditOpenDashboard: Boolean(mutationApi && clientNames.has('dashboard_execute')),
        });
        return {
          complete: (messages, onUpdate, signal) =>
            streamCompletion({ model, effort, messages: [{ role: 'system', content: prompt }, ...messages], tools }, onUpdate, signal),
          callTool: async (name, args, signal) => {
            const local = clientTools.find((t) => t.definition.function.name === name);
            if (local) {
              return local.run(args, signal);
            }
            if (!client) {
              return { text: 'Grafana tools are unavailable', isError: true };
            }
            const result = (await client.callTool({ name, arguments: args }, undefined, { signal })) as {
              content?: Array<{ type?: string; text?: string }>;
              isError?: boolean;
            };
            const text = (result.content ?? [])
              .map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : JSON.stringify(c)))
              .join('\n');
            return { text: text || '(no output)', isError: Boolean(result.isError) };
          },
          afterTool: (name, result) => {
            if (result.isError) {
              return;
            }
            const target = dashboardToOpen(name, result.text, locationService.getLocation().pathname);
            if (target) {
              locationService.push(target);
            }
          },
        };
      },
    }),
    [client, mutationApi, extensions, userStorage, user, userRules, pageItems]
  );

  const send = useCallback(
    (text: string, retry = false) => {
      void store.send(text, env, { retry });
    },
    [store, env]
  );

  const open = useCallback((req: OpenRequest) => store.open(req, env), [store, env]);

  const ready = health.state === 'ok';
  return {
    store,
    state,
    health,
    ready,
    mcpEnabled,
    mcpError,
    send,
    open,
    userName: user.name || user.login,
    config: assistantConfig,
    userRules,
    saveUserRules,
    setModel,
    setEffort,
    extensions,
    questions,
    components,
    pageItems,
    canEditDashboard: Boolean(mutationApi),
  };
}
