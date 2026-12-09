<script setup lang="ts">
import archive from '../assets/papicons/archive.svg?inline'
import gallery from '../assets/papicons/gallery.svg?inline'
import users from '../assets/papicons/users.svg?inline'
import user from '../assets/papicons/user.svg?inline'
import list from '../assets/papicons/list.svg?inline'
import menu from '../assets/papicons/menu.svg?inline'
import gears from '../assets/papicons/gears.svg?inline'
import search from '../assets/papicons/search.svg?inline'
import home from '../assets/papicons/home.svg?inline'
import minus from '../assets/papicons/minus.svg?inline'
import cross from '../assets/papicons/cross.svg?inline'
import check from '../assets/papicons/check.svg?inline'
import play from '../assets/papicons/play.svg?inline'
import pause from '../assets/papicons/pause.svg?inline'
import volume from '../assets/papicons/volume.svg?inline'
import volume_cross from '../assets/papicons/volume-cross.svg?inline'
import arrow_up from '../assets/papicons/arrow-up.svg?inline'
import arrow_down from '../assets/papicons/arrow-down.svg?inline'
import trash from '../assets/papicons/trash.svg?inline'
import arrow_right_up from '../assets/papicons/arrow-right-up.svg?inline'
import arrow_left from '../assets/papicons/arrow-left.svg?inline'
import plus from '../assets/papicons/plus.svg?inline'
import placeholder from '../assets/papicons/placeholder.svg?inline'
import dots_horizontal from '../assets/papicons/dots-horizontal.svg?inline'
import grid from '../assets/papicons/grid.svg?inline'

const icons = {
  archive,
  gallery,
  users,
  user,
  list,
  menu,
  gears,
  search,
  home,
  minus,
  cross,
  check,
  play,
  pause,
  volume,
  'volume-cross': volume_cross,
  'arrow-up': arrow_up,
  'arrow-down': arrow_down,
  trash,
  'arrow-right-up': arrow_right_up,
  'arrow-left': arrow_left,
  plus,
  placeholder,
  'dots-horizontal': dots_horizontal,
  grid,
}

const iconUrl = (name: keyof typeof icons): string => 'url(' + JSON.stringify(icons[name]) + ')'
withDefaults(defineProps<{ name: keyof typeof icons; size?: number | string }>(), { size: 18 })
</script>

<template>
  <span
    class="app-icon"
    aria-hidden="true"
    :style="{
      '--icon-source': iconUrl(name),
      '--icon-size': typeof size === 'number' ? `${size}px` : size
    }"
  />
</template>

<style scoped>
.app-icon {
  display: inline-block;
  width: var(--icon-size);
  height: var(--icon-size);
  flex: none;
  vertical-align: middle;
  background-color: currentColor;
  mask: var(--icon-source) center / contain no-repeat;
  pointer-events: none;
}
</style>
