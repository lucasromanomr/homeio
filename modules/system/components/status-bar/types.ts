export type Notification = {
  id: string;
  title: string;
  message: string;
  /** Values for {placeholders} in message. Title and message stay English and are translated where shown. */
  messageVars?: Record<string, string | number>;
  /** Preformatted for display; createdAt is what ordering uses. */
  time: string;
  createdAt: string;
  read: boolean;
};
