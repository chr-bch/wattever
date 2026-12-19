<script lang="ts">
  interface Props {
    /** Backup folder, empty while the server is unreachable */
    folder: string;
    error: string;
    onrestore: () => Promise<number>;
    onfolders: () => void;
  }
  let { folder, error, onrestore, onfolders }: Props = $props();

  let restored = $state('');
  async function restore() {
    restored = '';
    try {
      const count = await onrestore();
      restored = count ? `${count} restored.` : 'Nothing missing.';
    } catch (e) {
      restored = `⚠ Restoring failed: ${(e as Error).message}`;
    }
  }
</script>

<section class="card stack">
  {#if folder}
    <p class="muted">Workouts and rides are saved automatically as files in <code>{folder}</code>, rides also as TCX. Deleted items are kept in the <code>deleted</code> folder.</p>
    <p>{#if error}⚠ Backup failed, retrying: {error}{:else}<span class="ok">●</span> Everything is saved.{/if}</p>
    <div class="row"><button onclick={restore}>Restore missing items</button><span role="status">{restored}</span></div>
    <p class="muted">To use a different folder, go to <button class="link" onclick={onfolders}>Folders</button>.</p>
  {:else}
    <p class="muted">The backup folder is not available. Is the Wattever server running?</p>
  {/if}
</section>

<style>
  .ok { color: var(--good); }
  .link { background: none; border: none; padding: 0; color: var(--plan); text-decoration: underline; }
</style>
