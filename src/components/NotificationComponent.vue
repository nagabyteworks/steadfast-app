<template>
    <div ref="container" class="notification-container d-flex align-items-center position-relative flex-grow-1">
        <button type="button" class="notification-icon me-2 btn btn-link p-0 position-relative border-0"
            :class="{ 'has-notification': Boolean(brokerMessage) }" aria-label="Notices" @click="open = !open">
            <font-awesome-icon icon="bell" />
            <span v-if="notificationHistory.length" class="badge rounded-pill bg-danger notice-badge">
                {{ notificationHistory.length }}
            </span>
        </button>
        <div v-if="open" class="notice-panel shadow border rounded p-2" aria-label="Notification history">
            <div class="d-flex justify-content-between align-items-center mb-2">
                <strong class="small">Notifications</strong>
                <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="!notificationHistory.length"
                    @click="clearNotifications">Clear</button>
            </div>
            <div v-for="notice in notificationHistory" :key="notice" class="notice-item d-flex gap-2 py-2">
                <span class="small flex-grow-1 text-break">{{ notice }}</span>
                <button type="button" class="btn-close flex-shrink-0" :aria-label="'Dismiss ' + notice"
                    @click="dismissNotification(notice)"></button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { FontAwesomeIcon } from '@/font-awesome';
import { brokerMessage, notificationHistory, dismissNotification, clearNotifications } from '@/stores/globalStore';

const open = ref(false);
const container = ref<HTMLElement | null>(null);
const closeOnOutsideClick = (event: MouseEvent) => {
    if (event.target instanceof Node && !container.value?.contains(event.target)) open.value = false;
};
onMounted(() => document.addEventListener('click', closeOnOutsideClick));

const props = defineProps({
    showToast: Boolean,
    message: String,
    notificationSound: Boolean,
});

const emit = defineEmits(['update:showToast', 'update:message']);

const audio = ref(new Audio('/long-pop.wav')); // Preload the audio
let notificationTimer: ReturnType<typeof setTimeout> | undefined;

watch(() => [props.showToast, props.message], ([visible, message]) => {
    if (visible && message) {
        if (props.notificationSound) {
            playNotificationSound();
        }
        startNotificationTimer();
    }
});

const playNotificationSound = () => {
    try {
        if (audio.value) {
            audio.value.currentTime = 0; // Reset to start
            const playPromise = audio.value.play();

            if (playPromise !== undefined) {
                playPromise.catch(error => {
                    // Auto-play was prevented, this is normal if no user interaction
                    console.log('Notification sound blocked:', error);
                });
            }
        }
    } catch (error) {
        console.error('Error playing notification sound:', error);
    }
};

const startNotificationTimer = () => {
    if (notificationTimer) {
        clearTimeout(notificationTimer);
    }
    notificationTimer = setTimeout(() => {
        clearNotification();
    }, 10000);
};

const clearNotification = () => {
    emit('update:showToast', false);
    emit('update:message', '');
    if (audio.value) {
        audio.value.pause();
        audio.value.currentTime = 0;
    }
    if (notificationTimer) {
        clearTimeout(notificationTimer);
    }
};

onBeforeUnmount(() => {
    document.removeEventListener('click', closeOnOutsideClick);
    clearTimeout(notificationTimer);
    audio.value.pause();
});
</script>

<style scoped>
.notification-container { min-width: 0; }
.notice-badge { position: absolute; top: -6px; right: -10px; font-size: 0.6rem; }
.notice-panel {
    position: absolute; top: 100%; right: 0; z-index: 1050; width: 22rem; max-width: 90vw;
    background: var(--bs-body-bg, #fff); color: var(--bs-body-color, #000);
    max-height: 70vh; overflow-y: auto;
}
.notice-item + .notice-item { border-top: 1px solid var(--bs-border-color); }
</style>
