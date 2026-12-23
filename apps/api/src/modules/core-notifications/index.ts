// Public API of core.notifications — call `notify(tx, …)` inside your own transaction.
export {
  listenForNotifications,
  markReadByKey,
  fillWords,
  notify,
  recipientsOf,
  NOTIFICATIONS_CHANNEL,
  type NotifyInput,
  words,
} from './services/notifications.service.js';
export { createPushQueue, firebaseAccount, type PushQueue } from './services/push.service.js';
export { checkFirebase } from './services/fcm.js';
