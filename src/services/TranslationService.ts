// language data in window.i18next.store.data

import { I18next } from 'src/types';

export class TranslationService {
    private readonly i18next: I18next;

    constructor(i18next: I18next | undefined) {
        if (!i18next) {
            throw Error('No translations found');
        }
        this.i18next = i18next;
    }

    getTranslation(key: string, placeholders?: Record<string, string>): string {
        return this.i18next.t(key, placeholders);
    }
}
