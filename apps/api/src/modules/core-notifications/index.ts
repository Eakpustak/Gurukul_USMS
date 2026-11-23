// Public API of core.notifications — call `notify(tx, …)` inside your own transaction.
export {
  listenForNotifications,
  notify,
  NOTIFICATIONS_CHANNEL,
  type NotifyInput,
} from './services/notifications.service.js';
