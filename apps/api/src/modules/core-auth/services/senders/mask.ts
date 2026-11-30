/** Addresses in logs: enough to tell messages apart, never the whole number or mailbox. */
export const maskPhone = (phone: string) => `******${phone.slice(-4)}`;
export const maskEmail = (email: string) => {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 1)}***@${domain}`;
};
