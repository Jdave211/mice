/** Dependency-free IPC names shared with the sandboxed mandatory-update preload. */
export const MANDATORY_IPC = {
  status: 'mice-desktop:mandatory-status', state: 'mice-desktop:mandatory-state', action: 'mice-desktop:mandatory-action',
} as const
