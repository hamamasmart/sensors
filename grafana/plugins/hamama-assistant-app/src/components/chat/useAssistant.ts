import { useCallback, useEffect, useState } from 'react';
import { llm, mcp } from '@grafana/llm';
import { config, getBackendSrv, locationService } from '@grafana/runtime';
import { PageContext, contextFromLocation } from '../../assistant/context';
import { systemPrompt } from '../../assistant/prompt';
import { createDeps, listTools } from '../../assistant/transport';
import { ChatStore, getChatStore, useChatState } from '../../state/chatStore';

export type Health = { state: 'loading' } | { state: 'ok'; large: boolean } | { state: 'error'; message: string };

let healthPromise: Promise<Health> | null = null;
function loadHealth(): Promise<Health> {
  if (!healthPromise) {
    healthPromise = llm
      .health()
      .then<Health>((h) =>
        h.configured && h.ok
          ? { state: 'ok', large: h.models?.large?.ok ?? false }
          : { state: 'error', message: h.error || 'The Grafana LLM plugin is not configured.' }
      )
      .catch((e) => ({ state: 'error', message: e?.message ?? 'Could not reach the Grafana LLM plugin.' }));
  }
  return healthPromise;
}

/** Clears the per-tab caches (for tests). */
export function resetAssistantCaches() {
  healthPromise = null;
  titleCache.clear();
}

const titleCache = new Map<string, Promise<{ title?: string; panels: Map<string, string> }>>();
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

/** Everything a chat view needs: shared state, health, and send/stop actions. */
export function useAssistant(opts: { trackPage: boolean }) {
  const user = config.bootData.user;
  const store: ChatStore = getChatStore(user.login);
  const state = useChatState(store);
  const { client, enabled: mcpEnabled, error: mcpError } = mcp.useMCPClient();
  const [health, setHealth] = useState<Health>({ state: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadHealth().then((h) => !cancelled && setHealth(h));
    return () => {
      cancelled = true;
    };
  }, []);

  // Follow the page the user is on (side chat only; the full page has no page context).
  useEffect(() => {
    if (!opts.trackPage) {
      return;
    }
    let seq = 0;
    const update = (pathname: string, search: string) => {
      if (pathname.startsWith('/a/hamama-assistant-app')) {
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

  const send = useCallback(
    (text: string, retry = false) => {
      if (!client) {
        return;
      }
      store.send(
        text,
        {
          makeDeps: async (deep) => {
            const tools = await listTools(client);
            const prompt = systemPrompt({
              userName: user.name || user.login,
              userRole: user.orgRole,
              now: new Date(),
              timezone: 'Asia/Jerusalem',
            });
            return createDeps(client, tools, deep ? llm.Model.LARGE : llm.Model.BASE, prompt);
          },
        },
        { retry }
      );
    },
    [client, store, user]
  );

  const ready = health.state === 'ok' && Boolean(client);
  return { store, state, health, ready, mcpEnabled, mcpError, send, userName: user.name || user.login };
}
