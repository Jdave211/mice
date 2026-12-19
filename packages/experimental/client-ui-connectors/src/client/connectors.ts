/** The official connectors the Connectors tab offers, in display order. */

/** Dictionary prefix of one connector's title and description: its package name without the scope prefix. */
export type ConnectorId = 'feishu' | 'wecom' | 'dingtalk' | 'tencent-meeting' | 'notion' | 'tencent-docs' | 'linear'

/** One official connector bundle. */
export interface Connector {
  /** Dictionary prefix of its title and description. */
  readonly id: ConnectorId
  /** npm package name of its bundle, released with MICE at the same version. */
  readonly packageName: string
}

/** Every official connector, in display order. */
export const CONNECTORS: readonly Connector[] = [
  { id: 'feishu', packageName: '@mice-ai/mice-feishu' },
  { id: 'wecom', packageName: '@mice-ai/mice-wecom' },
  { id: 'dingtalk', packageName: '@mice-ai/mice-dingtalk' },
  { id: 'tencent-meeting', packageName: '@mice-ai/mice-tencent-meeting' },
  { id: 'notion', packageName: '@mice-ai/mice-notion' },
  { id: 'tencent-docs', packageName: '@mice-ai/mice-tencent-docs' },
  { id: 'linear', packageName: '@mice-ai/mice-linear' },
]
