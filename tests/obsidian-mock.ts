// Runtime stand-ins for the parts of the obsidian API the services touch.
// Test files mock the package with: vi.mock('obsidian', async () => await import('./obsidian-mock'));
// Importing this module directly gives access to the same classes (instanceof) and
// the captured notices.

export const notices: { message: unknown }[] = [];

export class Notice {
    constructor(message: unknown) {
        notices.push({ message });
    }
}

export class TAbstractFile {
    constructor(public path: string) {}
}

export class TFile extends TAbstractFile {}

export class TFolder extends TAbstractFile {}

export class MarkdownView {
    file: { path: string } | null = null;
    containerEl: { contains: (el: unknown) => boolean } | null = null;
    editor: unknown = null;
}

export class Menu {
    shownAtEvent: unknown = null;
    showAtMouseEvent(ev: unknown) {
        this.shownAtEvent = ev;
    }
}

export class Modal {
    contentEl: unknown = null;
    openCount = 0;
    open() {
        this.openCount++;
    }
    close() {}
}

export class Vault {}

export class Workspace {}

export class Plugin {}

export class MetadataCache {}
