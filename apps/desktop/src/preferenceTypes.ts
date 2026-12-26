export type Preferences = {
  theme: 'system' | 'light' | 'dark';
  notifications: boolean;
  keepAwake: boolean;
};
export const defaults: Preferences = {theme:'system', notifications:true, keepAwake:true};
