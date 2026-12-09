<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { ref, watch } from 'vue'
const props = withDefaults(defineProps<{ src?: string | null; color?: string; size?: string; fallback?: 'placeholder' | 'user' | 'list'; label?: string }>(), {
  color: 'var(--user-accent)', size: '72px', fallback: 'placeholder', label: 'Illustration'
})
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>
<template>
  <div class="artwork" :style="{ '--art-color': color, '--art-size': size }" role="img" :aria-label="label">
    <img v-if="src && !failed" :src="src" :alt="label" loading="lazy" referrerpolicy="no-referrer" @error="failed = true" />
    <AppIcon v-else :name="fallback" size="1em" />
  </div>
</template>
