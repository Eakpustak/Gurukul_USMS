/** "Change school" on the sign-in page; set by the phone app only, so the website never shows it. */
let change: (() => Promise<void>) | null = null;
export const changeSchool = () => change;
export const setChangeSchool = (fn: () => Promise<void>) => {
  change = fn;
};
