import { App, Plugin, TAbstractFile } from 'obsidian';

export enum EventType {
    Create = 'create',
    Rename = 'rename',
    Delete = 'delete',
    Modify = 'modify'
}

export default class EventService {
    constructor(private plugin: Plugin) {}

    // vault.on is overloaded per event name, so a union-typed name would need an
    // unsafe cast; the switch maps each EventType onto its typed overload instead.
    onVaultEvent(type: EventType, callback: (file: TAbstractFile) => void): void {
        const { vault } = this.plugin.app;
        switch (type) {
            case EventType.Create:
                this.plugin.registerEvent(vault.on('create', callback));
                break;
            case EventType.Rename:
                this.plugin.registerEvent(vault.on('rename', callback));
                break;
            case EventType.Delete:
                this.plugin.registerEvent(vault.on('delete', callback));
                break;
            case EventType.Modify:
                this.plugin.registerEvent(vault.on('modify', callback));
                break;
        }
    }

    static waitForLayoutReady(app: App): Promise<void> {
        const workspace = app.workspace;
        if (workspace.layoutReady) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            workspace.onLayoutReady(() => resolve());
        });
    }

    // bootstrap inspired event handler (source: https://github.com/twbs/bootstrap/blob/main/js/src/dom/event-handler.js)
    onDOMEvent(
        container: Window,
        type: keyof WindowEventMap,
        selector: string,
        handler: (element: HTMLElement, event: Event) => void,
        options?: boolean | AddEventListenerOptions
    ): void {
        this.plugin.registerDomEvent(
            container,
            type,
            (ev) => {
                const target = (ev.target as HTMLElement).closest(selector);
                if (target) {
                    handler(target as HTMLElement, ev);
                }
            },
            options
        );
    }
}
