import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@/mindmap/markdown/parse'
import { serializeDoc } from '@/mindmap/markdown/serialize'
import {
  buildEmbedIframe,
  buildEmbedUrl,
  createEmbedConfig,
  decodeEmbedConfig,
  embedConfigToDoc,
  encodeEmbedConfig,
  readEmbedRequest,
  resolveEmbedRequest,
} from './embed'

function sampleDoc() {
  const doc = parseMarkdown('# 项目计划\n\n- 第一分支\n  - 子节点 A\n- 第二分支\n', {
    layout: 'tree',
  }).docs[0]
  if (!doc) throw new Error('测试文档创建失败')
  doc.title = '自定义标题'
  doc.nodes[doc.rootId].branch = 3
  const [first, second] = doc.nodes[doc.rootId].children
  if (first) doc.nodes[first].branch = 2
  if (second) doc.nodes[second].branch = 7
  return doc
}

describe('embed config', () => {
  it('round-trips markdown, appearance and branch colors through a URL-safe token', async () => {
    const doc = sampleDoc()
    const config = createEmbedConfig(doc, {
      theme: 'dark',
      style: 'vine',
      background: 'transparent',
    })
    expect(config.markdown).toBe(serializeDoc(doc))
    expect(config.colors).toEqual([3, 2, 7])

    const token = await encodeEmbedConfig(config)
    expect(token).toMatch(/^[zr][A-Za-z0-9_-]+$/)

    const decoded = await decodeEmbedConfig(token)
    expect(decoded).toEqual(config)

    const rebuilt = embedConfigToDoc(decoded)
    expect(rebuilt).not.toBeNull()
    expect(rebuilt!.title).toBe('自定义标题')
    expect(rebuilt!.layout).toBe('tree')
    expect(rebuilt!.nodes[rebuilt!.rootId].branch).toBe(3)
    expect(
      rebuilt!.nodes[rebuilt!.rootId].children.map((id) => rebuilt!.nodes[id]?.branch),
    ).toEqual([2, 7])
  })

  it('supports an uncompressed token for fallback encoding', async () => {
    const json = JSON.stringify({ v: 1, md: '# Raw\n\n- A', layout: 'tree' })
    const rawToken = `r${btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
    const decoded = await decodeEmbedConfig(rawToken)
    expect(decoded.markdown).toBe('# Raw\n\n- A')
    expect(decoded.layout).toBe('tree')
  })

  it('builds a hash-based URL that static hosts never receive', async () => {
    const config = createEmbedConfig(sampleDoc(), {
      theme: 'auto',
      style: 'card',
      background: 'paper',
    })
    const url = await buildEmbedUrl('https://looly.top/Mindmap/', config)
    expect(url.startsWith('https://looly.top/Mindmap/#embed=')).toBe(true)
    expect(url).not.toContain('?')
    const token = url.split('#embed=')[1]
    expect(await decodeEmbedConfig(token!)).toEqual(config)
  })

  it('resolves a generated URL end to end', async () => {
    const source = sampleDoc()
    const config = createEmbedConfig(source, {
      theme: 'light',
      style: 'fade',
      background: 'white',
    })
    const url = await buildEmbedUrl('https://looly.top/Mindmap/', config)
    const parsed = new URL(url)
    const request = readEmbedRequest({ hash: parsed.hash, search: parsed.search })
    expect(request).not.toBeNull()
    const resolved = await resolveEmbedRequest(request!)
    const rebuilt = embedConfigToDoc(resolved)
    expect(rebuilt).not.toBeNull()
    expect(serializeDoc(rebuilt!)).toBe(config.markdown)
    expect(rebuilt!.layout).toBe('tree')
    expect(rebuilt!.title).toBe('自定义标题')
  })

  it('rejects malformed payloads with a readable error', async () => {
    await expect(decodeEmbedConfig('')).rejects.toThrow('嵌入参数为空')
    await expect(decodeEmbedConfig('znot-base64!')).rejects.toThrow('非法字符')
    const invalidVersion = `r${btoa('{"v":2,"md":"x"}').replace(/=+$/, '')}`
    await expect(decodeEmbedConfig(invalidVersion)).rejects.toThrow('版本')
  })

  it('reads embed requests from hash and query parameters', () => {
    expect(readEmbedRequest({ hash: '#embed=zabc', search: '' })).toEqual({
      kind: 'token',
      token: 'zabc',
    })
    expect(readEmbedRequest({ hash: '', search: '?embed=zabc' })).toEqual({
      kind: 'token',
      token: 'zabc',
    })
    expect(readEmbedRequest({ hash: '#new', search: '' })).toBeNull()

    const request = readEmbedRequest({
      hash: '',
      search: `?md=${encodeURIComponent('# 标题\n\n- A')}&layout=tree&theme=dark&style=vine&bg=transparent&title=测试`,
    })
    expect(request).toEqual({
      kind: 'markdown',
      markdown: '# 标题\n\n- A',
      title: '测试',
      layout: 'tree',
      theme: 'dark',
      style: 'vine',
      background: 'transparent',
    })
  })

  it('turns a simple ?md= request into a document', async () => {
    const config = await resolveEmbedRequest({
      kind: 'markdown',
      markdown: '# 手动嵌入\n\n- 分支 A\n  - 叶子',
      layout: 'tree',
      theme: 'light',
      style: 'fade',
      background: 'white',
    })
    const doc = embedConfigToDoc(config)
    expect(doc).not.toBeNull()
    expect(doc!.title).toBe('手动嵌入')
    expect(doc!.layout).toBe('tree')
    expect(doc!.nodes[doc!.rootId].children).toHaveLength(1)
  })

  it('formats a safe iframe block', () => {
    const code = buildEmbedIframe('https://looly.top/Mindmap/#embed=zabc', {
      title: 'A "quoted" <map>',
      width: '100%',
      height: '480',
    })
    expect(code).toContain('src="https://looly.top/Mindmap/#embed=zabc"')
    expect(code).toContain('width:100%;height:480px;border:0')
    expect(code).toContain('title="A &quot;quoted&quot; &lt;map&gt;"')
    expect(
      buildEmbedIframe('https://x/', { width: 'bad;color:red', height: '400' }),
    ).toContain('width:100%;height:400px')
  })
})
