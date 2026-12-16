// What the user is looking at, attached to the conversation as context.

export type PageContext =
  | { kind: 'dashboard'; dashboardUid: string; dashboardTitle?: string }
  | { kind: 'panel'; dashboardUid: string; dashboardTitle?: string; panelId: number | string; panelTitle?: string }
  | { kind: 'explore' }
  | { kind: 'alerting' };

/** Derives the context from a Grafana URL path and query string. */
export function contextFromLocation(pathname: string, search: string): PageContext | null {
  const dashboard = pathname.match(/^\/d\/([^/]+)/);
  if (dashboard) {
    const params = new URLSearchParams(search);
    const panel = params.get('viewPanel') ?? params.get('editPanel');
    const dashboardUid = dashboard[1];
    if (panel) {
      // Grafana 12+ uses "panel-<id>" in viewPanel.
      const panelId = panel.replace(/^panel-/, '');
      return { kind: 'panel', dashboardUid, panelId: /^\d+$/.test(panelId) ? Number(panelId) : panelId };
    }
    return { kind: 'dashboard', dashboardUid };
  }
  if (pathname.startsWith('/explore')) {
    return { kind: 'explore' };
  }
  if (pathname.startsWith('/alerting')) {
    return { kind: 'alerting' };
  }
  return null;
}

export function contextLabel(ctx: PageContext): string {
  switch (ctx.kind) {
    case 'dashboard':
      return ctx.dashboardTitle ?? 'This dashboard';
    case 'panel':
      return ctx.panelTitle ? `${ctx.panelTitle}${ctx.dashboardTitle ? ` · ${ctx.dashboardTitle}` : ''}` : 'This panel';
    case 'explore':
      return 'Explore';
    case 'alerting':
      return 'Alerting';
  }
}

export function contextIcon(ctx: PageContext): 'apps' | 'graph-bar' | 'compass' | 'bell' {
  switch (ctx.kind) {
    case 'dashboard':
      return 'apps';
    case 'panel':
      return 'graph-bar';
    case 'explore':
      return 'compass';
    case 'alerting':
      return 'bell';
  }
}

/** A line for the model describing the attached context. */
export function contextForPrompt(ctx: PageContext): string {
  switch (ctx.kind) {
    case 'dashboard':
      return `The user is viewing the dashboard "${ctx.dashboardTitle ?? ctx.dashboardUid}" (uid ${ctx.dashboardUid}). "This dashboard" means this one.`;
    case 'panel':
      return `The user is asking about the panel ${ctx.panelTitle ? `"${ctx.panelTitle}" ` : ''}(id ${ctx.panelId}) on the dashboard "${ctx.dashboardTitle ?? ctx.dashboardUid}" (uid ${ctx.dashboardUid}). "This panel" means this one; read it with get_dashboard_panel_queries / get_dashboard_property before answering.`;
    case 'explore':
      return 'The user is in Explore.';
    case 'alerting':
      return 'The user is on the Alerting pages.';
  }
}

export function sameContext(a: PageContext | null, b: PageContext | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Suggested prompts for the welcome screen. */
export function suggestions(ctx: PageContext | null): string[] {
  switch (ctx?.kind) {
    case 'panel':
      return ['Explain what this panel shows', 'Is anything unusual in the last 24 hours?', 'Improve this panel’s query'];
    case 'dashboard':
      return ['Summarize this dashboard', 'Which sensors on this dashboard stopped reporting?', 'Add a panel for daily averages'];
    case 'alerting':
      return ['Which alerts are firing and why?', 'Explain the “Sensor stopped reporting” rule'];
    default:
      return [
        'What was the average soil moisture in the tomato greenhouse last week?',
        'Which sensors stopped reporting today?',
        'Find dashboards about the tomato greenhouse',
        'Build a dashboard for the kit4 water sensors',
      ];
  }
}
