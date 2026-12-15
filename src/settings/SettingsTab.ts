import { App, PluginSettingTab, SettingDefinitionItem } from 'obsidian';
import FolderLinksPlugin from 'src/main';

export class SettingsTab extends PluginSettingTab {
    constructor(
        public app: App,
        plugin: FolderLinksPlugin
    ) {
        super(app, plugin);
    }

    // Obsidian 1.13+ renders these definitions (with settings search) and skips
    // display(); values persist through the framework default, which writes
    // plugin.settings — the same object the services read.
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                name: 'Show Folder Links in Outgoing Links Tab',
                control: { type: 'toggle', key: 'showInBackLinks' }
            },
            {
                name: 'Automatically update folder links',
                desc: 'Turn off to be prompted to update links after renaming a folder.',
                control: { type: 'toggle', key: 'alwaysUpdate' }
            },
            {
                name: 'Expand folder',
                desc: 'When clicking a link, expand the folder in the file pane.',
                control: { type: 'toggle', key: 'expandOnReveal' }
            },
            {
                name: "Show '/' in graph view",
                desc: 'Folder-link nodes in the graph view keep the trailing "/" they have in the editor.',
                control: { type: 'toggle', key: 'showSlashInGraphView' }
            }
        ];
    }
}
