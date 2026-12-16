import React, { useState } from 'react';
import { css } from '@emotion/css';
import { AppPluginMeta, GrafanaTheme2, PluginConfigPageProps, PluginMeta } from '@grafana/data';
import { getBackendSrv } from '@grafana/runtime';
import { Alert, Button, Field, FieldSet, IconButton, Input, InlineSwitch, SecretInput, Select, Stack, Text, TextArea, useStyles2 } from '@grafana/ui';
import { PLUGIN_ID } from '../../constants';

interface ModelRow {
  id: string;
  label: string;
  reasoning: boolean;
}

interface JsonData {
  providerUrl?: string;
  models?: ModelRow[];
  defaultModel?: string;
  defaultEffort?: string;
  orgRules?: string;
}

export type AppConfigProps = PluginConfigPageProps<AppPluginMeta<JsonData>>;

const EFFORTS = ['none', 'low', 'medium', 'high'].map((e) => ({ label: e, value: e }));

/** Admin configuration: provider key, allowed models, defaults, org rules. */
export default function AppConfig({ plugin }: AppConfigProps) {
  const styles = useStyles2(getStyles);
  const { enabled, pinned, jsonData, secureJsonFields } = plugin.meta;
  const [providerUrl, setProviderUrl] = useState(jsonData?.providerUrl ?? 'https://openrouter.ai/api/v1');
  const [apiKey, setApiKey] = useState('');
  const [keySet, setKeySet] = useState(Boolean(secureJsonFields?.apiKey));
  const [models, setModels] = useState<ModelRow[]>(
    jsonData?.models?.length ? jsonData.models : [{ id: 'deepseek/deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash', reasoning: true }]
  );
  const [defaultModel, setDefaultModel] = useState(jsonData?.defaultModel ?? models[0]?.id);
  const [defaultEffort, setDefaultEffort] = useState(jsonData?.defaultEffort ?? 'low');
  const [orgRules, setOrgRules] = useState(jsonData?.orgRules ?? '');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const updateModel = (i: number, patch: Partial<ModelRow>) => setModels(models.map((m, j) => (i === j ? { ...m, ...patch } : m)));

  const save = async () => {
    setStatus(null);
    const clean = models.filter((m) => m.id.trim()).map((m) => ({ ...m, id: m.id.trim(), label: m.label.trim() || m.id.trim() }));
    if (clean.length === 0) {
      setStatus({ ok: false, text: 'Add at least one model.' });
      return;
    }
    try {
      await getBackendSrv().post(`/api/plugins/${PLUGIN_ID}/settings`, {
        enabled: enabled ?? true,
        pinned: pinned ?? true,
        jsonData: {
          ...(jsonData ?? {}),
          providerUrl: providerUrl.trim(),
          models: clean,
          defaultModel: clean.some((m) => m.id === defaultModel) ? defaultModel : clean[0].id,
          defaultEffort,
          orgRules,
        },
        ...(apiKey ? { secureJsonData: { apiKey } } : {}),
      });
      if (apiKey) {
        setKeySet(true);
        setApiKey('');
      }
      setStatus({ ok: true, text: 'Saved. Open conversations pick up the changes after a page reload.' });
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : 'Saving failed' });
    }
  };

  return (
    <div className={styles.page}>
      <FieldSet label="Model provider">
        <Text color="secondary">
          Any OpenAI-compatible API. OpenRouter gives access to many models with one key; the key is stored encrypted and never
          sent to browsers.
        </Text>
        <Field label="API URL" className={styles.field}>
          <Input value={providerUrl} onChange={(e) => setProviderUrl(e.currentTarget.value)} placeholder="https://openrouter.ai/api/v1" />
        </Field>
        <Field label="API key" className={styles.field}>
          <SecretInput
            isConfigured={keySet}
            value={apiKey}
            onChange={(e) => setApiKey(e.currentTarget.value)}
            onReset={() => setKeySet(false)}
            placeholder="sk-or-…"
          />
        </Field>
      </FieldSet>

      <FieldSet label="Models users can pick">
        <div className={styles.models}>
          <div className={styles.modelHeader}>
            <span>Model ID</span>
            <span>Label</span>
            <span>Reasoning</span>
            <span />
          </div>
          {models.map((m, i) => (
            <div key={i} className={styles.modelRow}>
              <Input value={m.id} onChange={(e) => updateModel(i, { id: e.currentTarget.value })} placeholder="provider/model" />
              <Input value={m.label} onChange={(e) => updateModel(i, { label: e.currentTarget.value })} placeholder="Shown in the picker" />
              <InlineSwitch value={m.reasoning} onChange={(e) => updateModel(i, { reasoning: e.currentTarget.checked })} />
              <IconButton name="trash-alt" tooltip="Remove" onClick={() => setModels(models.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div>
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setModels([...models, { id: '', label: '', reasoning: false }])}>
              Add model
            </Button>
          </div>
        </div>
        <Stack gap={2}>
          <Field label="Default model">
            <Select
              width={36}
              options={models.filter((m) => m.id).map((m) => ({ label: m.label || m.id, value: m.id }))}
              value={defaultModel}
              onChange={(v) => setDefaultModel(v.value!)}
            />
          </Field>
          <Field label="Default reasoning effort">
            <Select width={20} options={EFFORTS} value={defaultEffort} onChange={(v) => setDefaultEffort(v.value!)} />
          </Field>
        </Stack>
      </FieldSet>

      <FieldSet label="Organization rules">
        <Text color="secondary">Instructions added to every conversation, for every user. Users can’t remove them.</Text>
        <TextArea dir="auto" rows={6} value={orgRules} onChange={(e) => setOrgRules(e.currentTarget.value)} placeholder="One rule per line" />
      </FieldSet>

      {status && (
        <Alert title={status.ok ? 'Saved' : 'Couldn’t save'} severity={status.ok ? 'success' : 'error'}>
          {status.text}
        </Alert>
      )}
      <div>
        <Button onClick={save}>Save settings</Button>
      </div>
    </div>
  );
}

export type { PluginMeta };

const getStyles = (theme: GrafanaTheme2) => ({
  page: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2), maxWidth: 900 }),
  field: css({ marginTop: theme.spacing(1) }),
  models: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), marginBottom: theme.spacing(2) }),
  modelHeader: css({
    display: 'grid',
    gridTemplateColumns: '2fr 1.5fr 90px 32px',
    gap: theme.spacing(1),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
  }),
  modelRow: css({ display: 'grid', gridTemplateColumns: '2fr 1.5fr 90px 32px', gap: theme.spacing(1), alignItems: 'center' }),
});
