<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Menu, X } from 'lucide-vue-next';
import ChatWorkspace from './components/ChatWorkspace.vue';
import LlmSettingsModal from './components/LlmSettingsModal.vue';
import PinboardView from './components/PinboardView.vue';
import SidebarNav from './components/SidebarNav.vue';
import WarehouseDrawer from './components/WarehouseDrawer.vue';
import { useCopilotStore } from './stores/copilot';

const store = useCopilotStore();
const mobileNavOpen = ref(false);

onMounted(() => {
  void Promise.all([
    store.fetchSessions(),
    store.fetchPins(),
    store.fetchWarehousePreview(),
  ]);
});
</script>

<template>
  <div class="h-screen w-screen flex overflow-hidden bg-[#090e1a] text-slate-100 relative">
    <!-- Mobile Sidebar Toggle -->
    <button
      type="button"
      class="md:hidden fixed top-3 left-3 z-40 p-2 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-200 cursor-pointer"
      @click="mobileNavOpen = !mobileNavOpen"
    >
      <X v-if="mobileNavOpen" class="w-4 h-4" />
      <Menu v-else class="w-4 h-4" />
    </button>

    <!-- Desktop Sidebar -->
    <div class="hidden md:block h-full shrink-0">
      <SidebarNav />
    </div>

    <!-- Mobile Sidebar Overlay -->
    <div
      v-if="mobileNavOpen"
      class="md:hidden fixed inset-0 z-30 flex bg-black/60 backdrop-blur-sm"
      @click.self="mobileNavOpen = false"
    >
      <SidebarNav @close-mobile="mobileNavOpen = false" />
    </div>

    <!-- Main View -->
    <main class="flex-1 min-w-0 h-full flex flex-col">
      <ChatWorkspace v-if="store.activeView === 'workspace'" />
      <PinboardView v-else />
    </main>

    <!-- Drawers & Modals -->
    <WarehouseDrawer />
    <LlmSettingsModal />

    <!-- Toast Notification -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 translate-y-2"
    >
      <div
        v-if="store.toastMessage"
        class="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-sky-500/40 text-xs font-medium text-sky-200 shadow-xl"
      >
        {{ store.toastMessage }}
      </div>
    </Transition>
  </div>
</template>
