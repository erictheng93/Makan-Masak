import { defineStore } from "pinia";
import { ref, computed, readonly } from "vue";

export interface Notification {
  id: string;
  type:
    | "success"
    | "error"
    | "warning"
    | "info"
    | "order_new"
    | "order_ready"
    | "order_urgent"
    | "system_alert";
  title: string;
  message: string;
  sound?: boolean;
  persistent?: boolean;
  createdAt: Date;
  read?: boolean;
  data?: {
    orderNumber?: string;
    tableNumber?: string | number;
    [key: string]: unknown;
  };
}

type AudioContextConstructor = typeof AudioContext;

interface WindowWithWebkitAudioContext extends Window {
  webkitAudioContext?: AudioContextConstructor;
}

export const useNotificationStore = defineStore("notification", () => {
  const notifications = ref<Notification[]>([]);
  const soundEnabled = ref(
    localStorage.getItem("notification_sound") !== "false",
  );

  const unreadCount = computed(
    () => notifications.value.filter((n) => !n.read).length,
  );

  const addNotification = (
    notification: Omit<Notification, "id" | "createdAt">,
  ) => {
    const newNotification: Notification = {
      ...notification,
      id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
      createdAt: new Date(),
      read: false,
    };

    notifications.value.unshift(newNotification);

    // Play sound if enabled
    if (notification.sound && soundEnabled.value) {
      playNotificationSound(notification.type);
    }

    // Auto remove non-persistent notifications after 5 seconds
    if (!notification.persistent) {
      setTimeout(() => {
        removeNotification(newNotification.id);
      }, 5000);
    }

    return newNotification.id;
  };

  const removeNotification = (id: string) => {
    const index = notifications.value.findIndex((n) => n.id === id);
    if (index > -1) {
      notifications.value.splice(index, 1);
    }
  };

  const markAsRead = (id: string) => {
    const notification = notifications.value.find((n) => n.id === id);
    if (notification) {
      notification.read = true;
    }
  };

  const markAllAsRead = () => {
    notifications.value.forEach((n) => {
      n.read = true;
    });
  };

  const clearAll = () => {
    notifications.value = [];
  };

  const clearRead = () => {
    notifications.value = notifications.value.filter((n) => !n.read);
  };

  const toggleSound = () => {
    soundEnabled.value = !soundEnabled.value;
    localStorage.setItem("notification_sound", soundEnabled.value.toString());
  };

  const playNotificationSound = (type: Notification["type"]) => {
    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as WindowWithWebkitAudioContext).webkitAudioContext;
      if (!AudioContextCtor) return;

      const audioContext = new AudioContextCtor();

      // Different frequencies for different notification types
      const frequencies: Record<string, number> = {
        success: 880,
        info: 660,
        warning: 554,
        error: 440,
        order_new: 660,
        order_ready: 880,
        order_urgent: 554,
      };

      const frequency = frequencies[type];
      const duration = 0.2;

      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
      oscillator.type = "sine";

      gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(
        0.01,
        audioContext.currentTime + duration,
      );

      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + duration);
    } catch (error) {
      console.warn("Could not play notification sound:", error);
    }
  };

  // Shorthand methods for common notification types
  const success = (
    title: string,
    message: string,
    options?: Partial<Notification>,
  ) => {
    return addNotification({ type: "success", title, message, ...options });
  };

  const error = (
    title: string,
    message: string,
    options?: Partial<Notification>,
  ) => {
    return addNotification({
      type: "error",
      title,
      message,
      persistent: true,
      ...options,
    });
  };

  const warning = (
    title: string,
    message: string,
    options?: Partial<Notification>,
  ) => {
    return addNotification({ type: "warning", title, message, ...options });
  };

  const info = (
    title: string,
    message: string,
    options?: Partial<Notification>,
  ) => {
    return addNotification({ type: "info", title, message, ...options });
  };

  return {
    notifications: readonly(notifications),
    unreadCount,
    soundEnabled: readonly(soundEnabled),
    addNotification,
    removeNotification,
    markAsRead,
    markAllAsRead,
    clearAll,
    clearRead,
    toggleSound,
    success,
    error,
    warning,
    info,
  };
});
