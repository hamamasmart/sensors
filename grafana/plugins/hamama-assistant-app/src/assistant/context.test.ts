import { contextForPrompt, contextFromLocation, contextLabel, sameContext, suggestions } from './context';

describe('contextFromLocation', () => {
  it('reads dashboards and panels from the URL', () => {
    expect(contextFromLocation('/d/ha524pf/avocado-sensors', '')).toEqual({ kind: 'dashboard', dashboardUid: 'ha524pf' });
    expect(contextFromLocation('/d/ha524pf', '?viewPanel=panel-3')).toEqual({ kind: 'panel', dashboardUid: 'ha524pf', panelId: 3 });
    expect(contextFromLocation('/d/ha524pf', '?editPanel=7')).toEqual({ kind: 'panel', dashboardUid: 'ha524pf', panelId: 7 });
  });
  it('knows Explore and Alerting, and nothing else', () => {
    expect(contextFromLocation('/explore', '?left=x')).toEqual({ kind: 'explore' });
    expect(contextFromLocation('/alerting/list', '')).toEqual({ kind: 'alerting' });
    expect(contextFromLocation('/', '')).toBeNull();
    expect(contextFromLocation('/dashboards', '')).toBeNull();
  });
});

describe('context text', () => {
  const panel = { kind: 'panel' as const, dashboardUid: 'u1', dashboardTitle: 'Avocado', panelId: 3, panelTitle: 'Current Lux' };
  it('labels the chip', () => {
    expect(contextLabel(panel)).toBe('Current Lux · Avocado');
    expect(contextLabel({ kind: 'dashboard', dashboardUid: 'u1' })).toBe('This dashboard');
  });
  it('tells the model what "this" refers to', () => {
    expect(contextForPrompt(panel)).toContain('uid u1');
    expect(contextForPrompt(panel)).toContain('(id 3)');
    expect(contextForPrompt({ kind: 'dashboard', dashboardUid: 'u1', dashboardTitle: 'Avocado' })).toContain('"Avocado" (uid u1)');
  });
  it('suggests prompts that fit the page', () => {
    expect(suggestions(panel)[0]).toMatch(/panel/);
    expect(suggestions({ kind: 'dashboard', dashboardUid: 'u1' })[0]).toMatch(/dashboard/);
    expect(suggestions(null).length).toBeGreaterThan(2);
  });
  it('compares contexts', () => {
    expect(sameContext(panel, { ...panel })).toBe(true);
    expect(sameContext(panel, null)).toBe(false);
  });
});
