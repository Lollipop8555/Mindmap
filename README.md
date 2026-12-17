# MindMap

浏览器里的思维导图。打开就能写，离线也能用，数据只留在这台设备上。

## 能做什么

- **两种布局**：左右平衡 / 单侧生长，随时切换；折叠层级、收起整侧都支持。
- **直接拖**：拖到别的节点上就换了父级，同级拖动改顺序，双击改文字。
- **节点里能写字**：Markdown 正文与列表、表格、代码、公式，外加徽标、进度、日期、图标等内联写法。
- **配色有出处**：浅色 / 深色 / 跟随系统，画布底色可选纸色、纯白、透明；节点和根卡片都按分支颜色染色，一眼看出哪支归哪。
- **能带走**：导入 `.md`（可多选）；导出 `.md`、PNG、SVG，或复制图片、走系统分享。
- **可嵌入**：把当前导图与外观配置编码进链接，以只读 iframe 视图嵌入任意网页，无需服务端。
- **不丢**：自动保存到浏览器本地，回收站可恢复，全部资源离线缓存。

## 开始用

打开站点 → 新建导图 → 双击改文字 → `Tab` 加子节点 → 顶栏切布局、主题 → 右上「分享」导出。

| 操作 | 快捷键 |
| --- | --- |
| 新子节点 / 同级节点 | `Tab` / `Enter` |
| 降级为父级的兄弟 | `Shift + Tab` |
| 同级上移 / 下移 | `Alt + ↑ / ↓` |
| 编辑 / 删除 | 双击 或 `F2` / `Delete` |
| 折叠 / 展开 | `空格` |
| 在节点间移动 | `↑ ↓ ← →` |
| 适应画布 / 缩放 | `0` / `+` `-` |
| 撤销 / 重做 | `⌘Z` / `⇧⌘Z` |
| 帮助 | `?` |

## 节点内联写法

`==高亮==`、`++下划线++`、`^上标^`、`#标签`、`**粗体**`、`` `代码` `` 与 GFM 一致；另有：

| 写法 | 效果 |
| --- | --- |
| `:badge[进行中]{tone="amber"}` | 徽标 |
| `:progress[60]{tone="sage"}` | 进度条 |
| `:date[2026-12-31]` | 日期（过期标红） |
| `:icon[rocket]` | 图标 |
| `:kbd[⌘K]` `:sup[2]` `:sub[2]` | 键帽 / 上下标 |
| `:color[文字]{c="rose"}` | 指定颜色 |
| `$a^2+b^2$` | 公式 |

## 数据在哪

没有账号也没有服务端，文档仅存在当前浏览器。换设备或清理浏览数据前，用「更多 → 整库备份」导出成 `.md`，需要时再导入回来。

## 嵌入网页

在导图里打开「分享 → 嵌入 iframe」，可复制链接或完整的 `<iframe>` 代码。生成的地址形如：

```text
https://looly.top/Mindmap/#embed=<压缩后的配置>
```

配置包含当前 Markdown 内容、标题、布局、主题、节点样式、背景与一级分支颜色。内容放在 `#` 片段里，不会发送给 GitHub Pages 的服务器，也能避开静态托管的 URL 长度限制。嵌入视图会隐藏编辑界面并展开完整导图，支持滚轮缩放、空白处拖拽平移和点击折叠点。

也可以手动拼简单的查询参数（适合短内容）：

```text
https://looly.top/Mindmap/?md=<URL 编码的 Markdown>&layout=tree&theme=dark&style=card&bg=paper
```

可选参数：`layout` 为 `two-sided` / `tree`，`theme` 为 `auto` / `light` / `dark`，`style` 为 `card` / `vine` / `fade`，`bg` 为 `paper` / `white` / `transparent`，`title` 用于覆盖标题。

### 在 Markdown 中使用

把「复制 iframe」得到的内容直接作为原始 HTML 粘贴到 Markdown 文件里：

```markdown
<iframe src="https://looly.top/Mindmap/#embed=..." style="display:block;width:100%;height:480px;border:0" loading="lazy" title="思维导图"></iframe>
```

是否生效取决于 Markdown 渲染器是否允许原始 HTML 和 `<iframe>`。Hugo 需要开启 `markup.goldmark.renderer.unsafe: true`；VitePress、Jekyll 等静态站点通常按各自的 HTML 配置处理；GitHub README、Issues 以及部分带 HTML sanitize 的平台会过滤 `<iframe>`。

如果渲染器不支持 iframe，可以改用普通链接（打开后也是只读嵌入视图），或导出 PNG / SVG 图片后配链接：

```markdown
[打开思维导图](https://looly.top/Mindmap/#embed=...)
```

## 自己跑

```bash
npm install
npm run dev      # http://localhost:5173/Mindmap/
npm run build    # 产物在 dist/
```

纯静态产物，放任意静态站点即可。仓库自带 GitHub Pages 工作流（push 到 `main` 即发布，需把 Pages 的 Source 设为 GitHub Actions）；部署在子路径时用 `BASE_PATH=/your-path/ npm run build`。

## 许可

[MIT](./LICENSE)
