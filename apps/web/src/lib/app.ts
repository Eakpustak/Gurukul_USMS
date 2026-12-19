/** True in the phone app's build (ADR-030). Fixed when building, so the website leaves the app's code out. */
export const isApp = import.meta.env.VITE_APP === 'android';
