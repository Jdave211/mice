/** Plugin-owned styles embedded in the anonymous script, with the same lifetime as its element. */
export const pairingStyles = `
mice-device-pairing {
  display: block;
  min-width: 0;
}

.mice-device-pairing-pairing {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
}

.mice-device-pairing-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mice-device-pairing-panel[hidden] {
  display: none;
}

.mice-device-pairing-title {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
}

.mice-device-pairing-hint,
.mice-device-pairing-message,
.mice-device-pairing-countdown {
  margin: 0;
  color: var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 72%, transparent));
}

.mice-device-pairing-countdown {
  flex: none;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.mice-device-pairing-message {
  min-width: 0;
  overflow-wrap: anywhere;
}

.mice-device-pairing-message[role='alert'],
.mice-device-pairing-panel[data-state='denied'] .mice-device-pairing-message,
.mice-device-pairing-panel[data-state='expired'] .mice-device-pairing-message {
  grid-column: 1 / -1;
  padding: 12px;
  border: 0.5px solid color-mix(in srgb, var(--mice-pairing-banner-color) 40%, transparent);
  border-radius: var(--dsw-radius-lg, 12px);
  color: var(--dsw-alias-label-primary, light-dark(#222, #eee));
  line-height: 20px;
}

.mice-device-pairing-message[role='alert'] {
  --mice-pairing-banner-color: var(--dsw-alias-state-error-primary, light-dark(#ec1313, #f25a5a));
  background: color-mix(in srgb, var(--mice-pairing-banner-color) 10%, transparent);
}

.mice-device-pairing-panel[data-state='denied'] .mice-device-pairing-message,
.mice-device-pairing-panel[data-state='expired'] .mice-device-pairing-message {
  --mice-pairing-banner-color: var(--dsw-alias-state-warn-primary, light-dark(#bd720b, #e7a53c));
  background: var(--dsw-alias-state-warn-tertiary, color-mix(in srgb, var(--mice-pairing-banner-color) 10%, transparent));
}

.mice-device-pairing-code {
  padding: 8px 0;
  text-align: center;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, monospace);
  font-size: 24px;
  font-weight: 500;
  letter-spacing: 3px;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary, light-dark(#222, #eee));
}

.mice-device-pairing-feedback {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.mice-device-pairing-countdown {
  grid-column: 2;
}

.mice-device-pairing-button {
  box-sizing: border-box;
  min-height: 44px;
  padding: 8px 12px;
  font: inherit;
  font-weight: 500;
  border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 16%, transparent));
  border-radius: var(--dsw-radius-sm, 8px);
  color: var(--dsw-alias-label-primary, light-dark(#222, #eee));
  background: var(--dsw-alias-bg-layer-1, light-dark(#fff, #232324));
  cursor: pointer;
}

.mice-device-pairing-button:disabled {
  cursor: default;
}

.mice-device-pairing-button:disabled:not(.mice-device-pairing-primary) {
  color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 48%, transparent));
}

.mice-device-pairing-button:focus-visible {
  outline-style: solid;
  outline-offset: 2px;
}

.mice-device-pairing-primary {
  font-size: 14px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary-foreground, light-dark(#fff, #222));
  background: var(--dsw-alias-button-primary-fill, light-dark(#222, #eee));
  border: 0;
}

@media (hover: hover) {
  .mice-device-pairing-button:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover, light-dark(#f5f5f5, #303031));
  }

  .mice-device-pairing-primary:hover:not(:disabled) {
    background: var(--dsw-alias-button-primary-hover, light-dark(#3c3c3d, #d4d4d4));
  }
}
`
