import { EventRef, MetadataCache } from 'obsidian';
import EventService, { EventType } from './EventService';

// Time between the last vault event and the rebuild of a burst, same as FolderService.
const REFRESH_DELAY_MS = 50;

// Maps folder-link text (e.g. "./sub/") to the notes containing it, from
// unresolvedLinks. The cache updates unresolvedLinks asynchronously after
// indexing, so the metadata cache "resolved" event is a refresh trigger too.
export default class LinkSourceService {
    private sources = new Map<string, Set<string>>();
    private refreshTimer: number | null = null;
    private dirty = false;
    private resolvedRef: EventRef | null = null;

    constructor(
        private metadataCache: MetadataCache,
        private eventService: EventService
    ) {
        this.rebuild();

        const onVaultChange = () => {
            this.dirty = true;
            this.scheduleRefresh();
        };
        this.eventService.onVaultEvent(EventType.Create, onVaultChange);
        this.eventService.onVaultEvent(EventType.Rename, onVaultChange);
        this.eventService.onVaultEvent(EventType.Delete, onVaultChange);
        this.eventService.onVaultEvent(EventType.Modify, onVaultChange);
        this.resolvedRef = this.metadataCache.on('resolved', onVaultChange);
    }

    // Notes containing the given folder link, in no particular order.
    getSources(linkText: string): string[] {
        return Array.from(this.sources.get(linkText) ?? []);
    }

    private rebuild() {
        const sources = new Map<string, Set<string>>();
        for (const [sourcePath, links] of Object.entries(this.metadataCache.unresolvedLinks)) {
            for (const linkText of Object.keys(links)) {
                if (!linkText.endsWith('/')) {
                    continue;
                }
                let fileNames = sources.get(linkText);
                if (!fileNames) {
                    fileNames = new Set();
                    sources.set(linkText, fileNames);
                }
                fileNames.add(sourcePath);
            }
        }
        this.sources = sources;
    }

    // Events only restart the timer; the map is rebuilt at most once per burst.
    private scheduleRefresh() {
        if (this.refreshTimer !== null) {
            window.clearTimeout(this.refreshTimer);
        }
        this.refreshTimer = window.setTimeout(() => {
            this.refreshTimer = null;
            if (this.dirty) {
                this.rebuild();
                this.dirty = false;
            }
        }, REFRESH_DELAY_MS);
    }

    dispose() {
        if (this.resolvedRef !== null) {
            this.metadataCache.offref(this.resolvedRef);
            this.resolvedRef = null;
        }
        if (this.refreshTimer !== null) {
            window.clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
        this.sources.clear();
    }
}
