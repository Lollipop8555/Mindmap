import { parseMarkdown } from '@/mindmap/markdown/parse'
import { serializeDoc } from '@/mindmap/markdown/serialize'
import { BRANCH_COUNT, type LayoutMode, type MindDoc } from '@/mindmap/model'
import { NODE_STYLE_IDS, type NodeStyleId } from '@/mindmap/theme/styles'

export type EmbedTheme = 'light' | 'dark' | 'auto'
export type EmbedBackground = 'paper' | 'white' | 'transparent'

export interface EmbedConfig {
  version: 1
  markdown: string
  title: string
  layout: LayoutMode
  theme: EmbedTheme
  style: NodeStyleId
  background: EmbedBackground
  /** 根节点与一级分支的颜色下标，顺序与根节点的 children 一致 */
  colors: number[]
}

export interface EmbedAppearance {
  theme: EmbedTheme
  style: NodeStyleId
  background: EmbedBackground
}

export interface EmbedIframeOptions {
  title?: string
  width?: string
  height?: string
}

export type EmbedRequest =
  | { kind: 'token'; token: string }
  | {
      kind: 'markdown'
      markdown: string
      title?: string
      layout?: LayoutMode
      theme?: EmbedTheme
      style?: NodeStyleId
      background?: EmbedBackground
    }

interface WireEmbedConfig {
  v: 1
  md: string
  title?: string
  layout?: LayoutMode
  theme?: EmbedTheme
  style?: NodeStyleId
  background?: EmbedBackground
  colors?: number[]
}

type ByteStream = ReadableWritablePair<Uint8Array, Uint8Array>
type ByteStreamCtor = new (format: 'deflate') => ByteStream

const MAX_TOKEN_LENGTH = 2_000_000
const MAX_UNCOMPRESSED_BYTES = 4_000_000
const MAX_COLORS = 512
const COMPRESSED_PREFIX = 'z'
const RAW_PREFIX = 'r'

function isLayout(value: unknown): value is LayoutMode {
  return value === 'two-sided' || value === 'tree'
}

function isTheme(value: unknown): value is EmbedTheme {
  return value === 'auto' || value === 'light' || value === 'dark'
}

function isBackground(value: unknown): value is EmbedBackground {
  return value === 'paper' || value === 'white' || value === 'transparent'
}

function isStyle(value: unknown): value is NodeStyleId {
  return NODE_STYLE_IDS.includes(value as NodeStyleId)
}

function isBranch(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < BRANCH_COUNT
}

export function createEmbedConfig(doc: MindDoc, appearance: EmbedAppearance): EmbedConfig {
  const root = doc.nodes[doc.rootId]
  const title = (doc.title || root?.text || '').trim()
  const colors: number[] = []
  if (root) {
    colors.push(isBranch(root.branch) ? root.branch : 0)
    for (const childId of root.children) {
      const branch = doc.nodes[childId]?.branch
      colors.push(isBranch(branch) ? branch : 0)
    }
  }
  return {
    version: 1,
    markdown: serializeDoc(doc),
    title,
    layout: doc.layout,
    theme: appearance.theme,
    style: appearance.style,
    background: appearance.background,
    colors,
  }
}

function toWire(config: EmbedConfig): WireEmbedConfig {
  return {
    v: 1,
    md: config.markdown,
    ...(config.title ? { title: config.title } : {}),
    layout: config.layout,
    theme: config.theme,
    style: config.style,
    background: config.background,
    ...(config.colors.length ? { colors: config.colors.slice(0, MAX_COLORS) } : {}),
  }
}

function fromWire(value: unknown): EmbedConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('嵌入参数格式不正确')
  }
  const raw = value as Partial<WireEmbedConfig>
  if (raw.v !== 1) throw new Error('嵌入参数版本不受支持')
  if (typeof raw.md !== 'string') throw new Error('嵌入参数缺少导图内容')
  const colors = Array.isArray(raw.colors)
    ? raw.colors.slice(0, MAX_COLORS).map((item) => (isBranch(item) ? item : 0))
    : []
  return {
    version: 1,
    markdown: raw.md,
    title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : '',
    layout: isLayout(raw.layout) ? raw.layout : 'two-sided',
    theme: isTheme(raw.theme) ? raw.theme : 'auto',
    style: isStyle(raw.style) ? raw.style : 'card',
    background: isBackground(raw.background) ? raw.background : 'paper',
    colors,
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  const cleaned = value.trim().replace(/=+$/, '')
  if (!cleaned || !/^[A-Za-z0-9+/_-]+$/.test(cleaned)) {
    throw new Error('嵌入参数包含非法字符')
  }
  const normalized = cleaned.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(padded)
  } catch {
    throw new Error('嵌入参数不是有效的 Base64 数据')
  }
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function transformBytes(
  data: Uint8Array,
  ctor: ByteStreamCtor | undefined,
): Promise<Uint8Array> {
  if (!ctor) throw new Error('当前环境不支持压缩流')
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data)
      controller.close()
    },
  })
  const stream = source.pipeThrough(new ctor('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function streamCtor(name: 'CompressionStream' | 'DecompressionStream'): ByteStreamCtor | undefined {
  return (globalThis as unknown as Record<string, ByteStreamCtor | undefined>)[name]
}

export async function encodeEmbedConfig(config: EmbedConfig): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(toWire(config)))
  const Compressor = streamCtor('CompressionStream')
  if (Compressor) {
    try {
      const compressed = await transformBytes(bytes, Compressor)
      return `${COMPRESSED_PREFIX}${toBase64Url(compressed)}`
    } catch {
      // 压缩流不可用时退回未压缩数据，保证老浏览器也能生成链接
    }
  }
  return `${RAW_PREFIX}${toBase64Url(bytes)}`
}

export async function decodeEmbedConfig(token: string): Promise<EmbedConfig> {
  const value = token.trim()
  if (!value) throw new Error('嵌入参数为空')
  if (value.length > MAX_TOKEN_LENGTH) throw new Error('嵌入参数过长')
  const prefix = value[0]
  const body = prefix === COMPRESSED_PREFIX || prefix === RAW_PREFIX ? value.slice(1) : value
  if (!body) throw new Error('嵌入参数为空')

  let bytes = fromBase64Url(body)
  if (prefix === COMPRESSED_PREFIX) {
    const Decompressor = streamCtor('DecompressionStream')
    if (!Decompressor) throw new Error('当前浏览器不支持解压嵌入参数')
    try {
      bytes = await transformBytes(bytes, Decompressor)
    } catch {
      throw new Error('嵌入参数解压失败')
    }
  }
  if (bytes.byteLength > MAX_UNCOMPRESSED_BYTES) throw new Error('嵌入内容过大')

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error('嵌入参数内容无法解析')
  }
  return fromWire(parsed)
}

export function embedConfigToDoc(config: EmbedConfig): MindDoc | null {
  const doc = parseMarkdown(config.markdown, { layout: config.layout }).docs[0]
  if (!doc) return null
  doc.title = config.title || doc.title
  doc.layout = config.layout
  const root = doc.nodes[doc.rootId]
  if (root && config.colors.length) {
    const rootColor = config.colors[0]
    if (isBranch(rootColor)) root.branch = rootColor
    root.children.forEach((childId, index) => {
      const child = doc.nodes[childId]
      const color = config.colors[index + 1]
      if (child && isBranch(color)) child.branch = color
    })
  }
  return doc
}

function decodeFragment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function markdownRequest(markdown: string, params: URLSearchParams): EmbedRequest {
  const layout = params.get('layout')
  const theme = params.get('theme')
  const style = params.get('style')
  const background = params.get('background') ?? params.get('bg')
  const title = params.get('title')
  return {
    kind: 'markdown',
    markdown,
    ...(title ? { title: title.slice(0, 200) } : {}),
    ...(isLayout(layout) ? { layout } : {}),
    ...(isTheme(theme) ? { theme } : {}),
    ...(isStyle(style) ? { style } : {}),
    ...(isBackground(background) ? { background } : {}),
  }
}

export function readEmbedRequest(location: Pick<Location, 'hash' | 'search'>): EmbedRequest | null {
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
  const params = new URLSearchParams(location.search)

  if (hash.startsWith('embed=')) {
    const token = decodeFragment(hash.slice('embed='.length))
    if (token) return { kind: 'token', token }
  }
  if (hash.startsWith('md=')) {
    const markdown = decodeFragment(hash.slice('md='.length))
    if (markdown) return markdownRequest(markdown, params)
  }

  const embed = params.get('embed')
  const markdown = params.get('md')
  if (embed && embed !== 'md' && embed !== '1') {
    return { kind: 'token', token: decodeFragment(embed) }
  }
  if (markdown) return markdownRequest(markdown, params)
  if (embed) return { kind: 'token', token: decodeFragment(embed) }
  return null
}

export async function resolveEmbedRequest(request: EmbedRequest): Promise<EmbedConfig> {
  if (request.kind === 'token') return decodeEmbedConfig(request.token)
  if (request.markdown.length > MAX_TOKEN_LENGTH) {
    throw new Error('嵌入内容过长，请改用分享面板生成的链接')
  }
  return {
    version: 1,
    markdown: request.markdown,
    title: request.title ?? '',
    layout: request.layout ?? 'two-sided',
    theme: request.theme ?? 'auto',
    style: request.style ?? 'card',
    background: request.background ?? 'paper',
    colors: [],
  }
}

export async function buildEmbedUrl(baseUrl: string, config: EmbedConfig): Promise<string> {
  const url = new URL(baseUrl)
  const token = await encodeEmbedConfig(config)
  url.hash = `embed=${token}`
  return url.href
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function cssDimension(value: string | undefined, fallback: string): string {
  const clean = (value ?? '').trim()
  if (/^\d+(?:\.\d+)?(?:px|%)$/.test(clean)) return clean
  if (/^\d+(?:\.\d+)?$/.test(clean)) return `${clean}px`
  return fallback
}

export function buildEmbedIframe(url: string, options: EmbedIframeOptions = {}): string {
  const rawTitle = (options.title ?? '').replace(/\s+/g, ' ').trim() || '思维导图'
  const width = cssDimension(options.width, '100%')
  const height = cssDimension(options.height, '480px')
  return `<iframe src="${escapeAttribute(url)}" style="display:block;width:${width};height:${height};border:0" loading="lazy" title="${escapeAttribute(rawTitle)}"></iframe>`
}
