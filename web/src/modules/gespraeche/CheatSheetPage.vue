<script setup>
import CheatSheet from './CheatSheet.vue';

// the own window: the cheat sheet alone, the shell shows no navigation around it (App.vue)
defineProps({ arg: String });
</script>

<template><CheatSheet :task-id="arg" standalone /></template>
