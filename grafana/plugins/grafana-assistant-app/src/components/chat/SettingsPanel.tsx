import React, { useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { getBackendSrv } from '@grafana/runtime';
import { Alert, Button, LinkButton, Stack, Text, TextArea, useStyles2 } from '@grafana/ui';
import { PLUGIN_ID } from '../../constants';

interface Props {
  userRules: string;
  onSaveUserRules: (rules: string) => Promise<void>;
  orgRules: string;
  isAdmin: boolean;
  /** Called after an admin saved org rules (so config is reloaded). */
  onOrgRulesSaved: () => void;
}

/** Saves org rules into the plugin's jsonData (admin only; Grafana enforces it). */
export async function saveOrgRules(rules: string) {
  const current = await getBackendSrv().get(`/api/plugins/${PLUGIN_ID}/settings`);
  await getBackendSrv().post(`/api/plugins/${PLUGIN_ID}/settings`, {
    enabled: current.enabled,
    pinned: current.pinned,
    jsonData: { ...(current.jsonData ?? {}), orgRules: rules },
  });
}

export function SettingsPanel({ userRules, onSaveUserRules, orgRules, isAdmin, onOrgRulesSaved }: Props) {
  const styles = useStyles2(getStyles);
  const [mine, setMine] = useState(userRules);
  const [org, setOrg] = useState(orgRules);
  const [saved, setSaved] = useState<'mine' | 'org' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flash = (which: 'mine' | 'org') => {
    setSaved(which);
    setTimeout(() => setSaved(null), 2000);
  };

  return (
    <div className={styles.panel}>
      <section className={styles.section}>
        <Text element="h4">Your rules</Text>
        <Text color="secondary" variant="bodySmall">
          Instructions the assistant follows in all your conversations, e.g. “Answer in English”, “Use Celsius”, “Prefer
          time series panels”. Only you see them.
        </Text>
        <TextArea dir="auto" rows={6} value={mine} onChange={(e) => setMine(e.currentTarget.value)} placeholder="One rule per line" />
        <Stack justifyContent="flex-end" alignItems="center">
          {saved === 'mine' && <Text color="success">Saved</Text>}
          <Button
            size="sm"
            disabled={mine === userRules}
            onClick={async () => {
              setError(null);
              try {
                await onSaveUserRules(mine);
                flash('mine');
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Save my rules
          </Button>
        </Stack>
      </section>

      <section className={styles.section}>
        <Text element="h4">Organization rules</Text>
        <Text color="secondary" variant="bodySmall">
          {isAdmin
            ? 'Set by admins and applied to everyone’s conversations; users can’t turn them off.'
            : 'Set by your Grafana admins and applied to all conversations.'}
        </Text>
        {isAdmin ? (
          <>
            <TextArea dir="auto" rows={6} value={org} onChange={(e) => setOrg(e.currentTarget.value)} placeholder="One rule per line" />
            <Stack justifyContent="space-between" alignItems="center">
              <LinkButton size="sm" variant="secondary" fill="text" icon="cog" href={`/plugins/${PLUGIN_ID}`}>
                Models and provider key
              </LinkButton>
              <Stack alignItems="center">
                {saved === 'org' && <Text color="success">Saved</Text>}
                <Button
                  size="sm"
                  disabled={org === orgRules}
                  onClick={async () => {
                    setError(null);
                    try {
                      await saveOrgRules(org);
                      onOrgRulesSaved();
                      flash('org');
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  Save organization rules
                </Button>
              </Stack>
            </Stack>
          </>
        ) : orgRules.trim() ? (
          <pre className={styles.readonly} dir="auto">
            {orgRules}
          </pre>
        ) : (
          <Text color="secondary" italic>
            None
          </Text>
        )}
      </section>
      {error && (
        <Alert title="Couldn’t save" severity="error">
          {error}
        </Alert>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  panel: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(3) }),
  section: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  readonly: css({
    margin: 0,
    whiteSpace: 'pre-wrap',
    fontFamily: theme.typography.fontFamily,
    fontSize: theme.typography.bodySmall.fontSize,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1),
  }),
});
