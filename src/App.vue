<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Sidebar from '@/components/Sidebar.vue'
import TopBar from '@/components/TopBar.vue'
import Stage from '@/components/Stage.vue'
import ShareDialog from '@/components/ShareDialog.vue'
import SettingsPanel from '@/components/SettingsPanel.vue'
import ImportDialog from '@/components/ImportDialog.vue'
import HelpDialog from '@/components/HelpDialog.vue'
import Toasts from '@/components/Toasts.vue'
import { useEngine } from '@/composables/useEngine'
import { useShortcuts } from '@/composables/useShortcuts'
import {
  embedConfigToDoc,
  readEmbedRequest,
  resolveEmbedRequest,
  type EmbedBackground,
  type EmbedRequest,
} from '@/embed/embed'
import { useLibraryStore } from '@/stores/library'
import { useDocumentStore } from '@/stores/document'
import { useSettingsStore } from '@/stores/settings'
import { useViewStore } from '@/stores/view'

const library = useLibraryStore()
const docs = useDocumentStore()
const settings = useSettingsStore()
const view = useViewStore()

const { controller, mount } = useEngine()

const embedRequest = readEmbedRequest(window.location)
const embedMode = Boolean(embedRequest)
const embedStatus = ref<'loading' | 'ready' | 'error'>(embedMode ? 'loading' : 'ready')
const embedError = ref('')
const embedBackground = ref<EmbedBackground>('paper')

const embedStyle = computed<Record<string, string> | undefined>(() => {
  if (!embedMode) return undefined
  const background =
    embedBackground.value === 'white'
      ? '#ffffff'
      : embedBackground.value === 'paper'
        ? 'var(--mm-paper)'
        : 'transparent'
  return { '--mm-embed-bg': background }
})

async function loadEmbed(request: EmbedRequest) {
  try {
    const config = await resolveEmbedRequest(request)
    const doc = embedConfigToDoc(config)
    if (!doc) throw new Error('导图内容为空')
    embedBackground.value = config.background
    settings.applyEmbed({
      theme: config.theme,
      layout: config.layout,
      nodeStyle: config.style,
    })
    docs.openEmbedded(doc)
    document.documentElement.dataset.embed = 'true'
    document.title = config.title || doc.title || '思维导图'
    embedStatus.value = 'ready'
  } catch (error) {
    console.warn('[mindmap] 嵌入参数解析失败', error)
    embedError.value = error instanceof Error ? error.message : '嵌入参数无效'
    embedStatus.value = 'error'
  }
}

async function openDoc(id: string) {
  await docs.open(id)
  settings.lastDocId = id
  view.mobileSidebarOpen = false
}

/** 新建：先打开一份内存草稿，根节点写了字才会落库 */
async function createDoc() {
  await docs.flush()
  const fresh = await library.create()
  await docs.openDraft(fresh)
  settings.lastDocId = fresh.id
  view.mobileSidebarOpen = false
  // 新导图直接进根节点编辑，省一次双击
  docs.startEditing(fresh.rootId)
}

function fitView() {
  const engine = controller.value
  if (!engine) return
  engine.fit()
  view.zoom = engine.getZoom()
}

useShortcuts({
  fit: fitView,
  zoomBy: (factor) => {
    controller.value?.zoomBy(factor)
    if (controller.value) view.zoom = controller.value.getZoom()
  },
})

function flushOnHide() {
  if (document.visibilityState === 'hidden') void docs.flush()
}
function flushNow() {
  void docs.flush()
}

onMounted(async () => {
  if (embedRequest) {
    await loadEmbed(embedRequest)
    return
  }

  await library.refresh()
  await library.ensureSeed()
  await library.refresh()

  // PWA 快捷方式：/Mindmap/#new
  if (window.location.hash === '#new') {
    await createDoc()
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  } else {
    const preferred = settings.lastDocId
    const target =
      (preferred && library.docs.some((doc) => doc.id === preferred) ? preferred : null) ??
      library.docs[0]?.id
    if (target) await openDoc(target)
  }

  document.addEventListener('visibilitychange', flushOnHide)
  window.addEventListener('pagehide', flushNow)

  // 撤销/重做后需要重新同步扁平列表的标题等元信息（草稿落库前不在列表里，不用查）
  watch(
    () => docs.revision,
    () => {
      if (!docs.persisted || !docs.doc) return
      if (!library.docs.some((doc) => doc.id === docs.doc?.id)) void library.refresh()
    },
  )
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', flushOnHide)
  window.removeEventListener('pagehide', flushNow)
  void docs.flush()
})
</script>

<template>
  <div v-if="embedMode && embedStatus === 'loading'" class="mm-embed-state">正在加载导图…</div>
  <div v-else-if="embedMode && embedStatus === 'error'" class="mm-embed-state">
    <div class="mm-embed-error">
      <h1>无法显示嵌入的导图</h1>
      <p>{{ embedError }}</p>
      <p class="mm-embed-hint">请检查链接是否完整，或回到导图重新复制 iframe 代码。</p>
    </div>
  </div>
  <div v-else-if="embedMode" class="mm-shell mm-shell--embed" :style="embedStyle">
    <div class="mm-main">
      <Stage :controller="controller" :mount-engine="mount" readonly />
    </div>
  </div>
  <div v-else class="mm-shell" :data-collapsed="String(settings.sidebarCollapsed)">
    <Sidebar @open="openDoc" @create="createDoc" />
    <div class="mm-main">
      <TopBar :engine-ready="controller?.ready ?? false" />
      <Stage :controller="controller" :mount-engine="mount" />
    </div>

    <ShareDialog v-if="view.shareOpen" :controller="controller" />
    <SettingsPanel v-if="view.settingsOpen" />
    <ImportDialog v-if="view.importOpen" @done="library.refresh()" />
    <HelpDialog v-if="view.helpOpen" />
    <Toasts />
  </div>
</template>

<style scoped>
.mm-embed-state {
  display: grid;
  place-items: center;
  height: 100%;
  padding: 24px;
  color: var(--mm-text-soft);
  font-size: 13px;
}

.mm-embed-error {
  max-width: 360px;
  text-align: center;
}

.mm-embed-error h1 {
  margin: 0 0 8px;
  color: var(--mm-text);
  font-size: 16px;
}

.mm-embed-error p {
  margin: 0 0 6px;
  line-height: 1.7;
}

.mm-embed-hint {
  color: var(--mm-text-faint);
  font-size: 12px;
}

.mm-shell--embed {
  background: var(--mm-embed-bg, var(--mm-paper));
}
</style>
