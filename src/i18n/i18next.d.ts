import type { resources } from './resources';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    // Keys are typed from the Russian (complete) locale.
    resources: (typeof resources)['ru'];
  }
}
