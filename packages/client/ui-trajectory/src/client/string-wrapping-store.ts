import {
  createSnapshotStore, type SnapshotStore,
} from '@mice-ai/mice-client-store'

/**
 * Create the browser-wide default for expanded JSON strings.
 * @returns A persisted preference sampled only when a string is expanded.
 */
export function createTrajectoryStringWrappingStore(): SnapshotStore<boolean> {
  return createSnapshotStore(false, {
    persist: { name: 'mice.trajectory.jsonStringWrapping' },
  })
}
