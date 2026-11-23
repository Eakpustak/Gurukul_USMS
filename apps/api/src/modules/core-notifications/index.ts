// Public API of core.notifications — call `notify(tx, …)` inside your own transaction.
export {
  listenForNotifications,
  markReadByKey,
  notify,
  recipientsOf,
  NOTIFICATIONS_CHANNEL,
  type NotifyInput,
} from './services/notifications.service.js';
