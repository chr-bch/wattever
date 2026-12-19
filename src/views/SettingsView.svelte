<script lang="ts">
  import { SETTINGS_TABS, type SettingsTab } from '../lib/route';
  import type { Settings } from '../lib/settings';
  import BackupTab from './settings/BackupTab.svelte';
  import FoldersTab from './settings/FoldersTab.svelte';
  import LogsTab from './settings/LogsTab.svelte';
  import RiderTab from './settings/RiderTab.svelte';

  interface Props {
    tab: SettingsTab;
    ontab: (tab: SettingsTab) => void;
    settings: Settings;
    /** Backup folder, empty while the server is unreachable */
    folder: string;
    backupError: string;
    onchange: (s: Settings) => void;
    onrestore: () => Promise<number>;
    /** Copies everything to the new folder. Resolves with an error message, or '' */
    onfolder: (folder: string) => Promise<string>;
  }
  let { tab, ontab, settings, folder, backupError, onchange, onrestore, onfolder }: Props = $props();

  const LABELS: Record<SettingsTab, string> = { rider: 'Rider', backup: 'Backup', folders: 'Folders', logs: 'Logs' };
  const tabs = SETTINGS_TABS.map((t) => [t, LABELS[t]] as const);
  const show = (t: SettingsTab) => ontab(t);

  /** Arrow keys move between tabs, as usual for tab lists. */
  function onkeydown(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex(([t]) => t === tab);
    const next = tabs[(i + step + tabs.length) % tabs.length]![0];
    show(next);
    document.getElementById(`tab-${next}`)?.focus();
  }
</script>

<div class="stack">
  <h1>Settings</h1>
  <div class="tabs" role="tablist" aria-label="Settings" tabindex="-1" {onkeydown}>
    {#each tabs as [name, label]}
      <button
        id="tab-{name}"
        class="ghost"
        role="tab"
        aria-selected={tab === name}
        aria-controls="settings-panel"
        tabindex={tab === name ? 0 : -1}
        onclick={() => show(name)}>{label}</button>
    {/each}
  </div>
  <div id="settings-panel" class="stack" role="tabpanel" aria-labelledby="tab-{tab}">
    {#if tab === 'rider'}
      <RiderTab {settings} {onchange} />
    {:else if tab === 'backup'}
      <BackupTab {folder} error={backupError} {onrestore} onfolders={() => show('folders')} />
    {:else if tab === 'folders'}
      <FoldersTab onchange={onfolder} />
    {:else}
      <LogsTab />
    {/if}
  </div>
</div>

<style>
  .tabs { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--grid); flex-wrap: wrap; }
  .tabs button { border-radius: 8px 8px 0 0; border-bottom: 2px solid transparent; margin-bottom: -1px; }
  .tabs button[aria-selected='true'] { border-bottom-color: var(--plan); font-weight: 600; }
</style>
