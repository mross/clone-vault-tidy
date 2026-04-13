import {
	Plugin,
	Notice,
	PluginSettingTab,
	Setting,
	Modal,
	App,
	FileSystemAdapter,
} from "obsidian";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

interface CloneVaultPluginSettings {
	defaultVaultLocation: string;
	foldersToCopy: string; // Comma or line-separated
	configOnly: boolean;
	addToVaultList: boolean;
	settingsToDelete: string; // Comma or line-separated filenames under .obsidian/
	showRibbonIcon: boolean;
}

const DEFAULT_SETTINGS: CloneVaultPluginSettings = {
	defaultVaultLocation: "",
	foldersToCopy: "",
	configOnly: false,
	addToVaultList: true,
	settingsToDelete: "workspaces.json",
	showRibbonIcon: false,
};

class NamePromptModal extends Modal {
	vaultName: string;
	onSubmit: (vaultName: string) => void;

	constructor(app: App, onSubmit: (vaultName: string) => void) {
		super(app);
		this.onSubmit = onSubmit;
		this.vaultName = "";
		this.setTitle("New vault name");
	}

	onOpen() {
		const { contentEl } = this;

		new Setting(contentEl).setName("Vault name").addText((text) =>
			text.onChange((value) => {
				this.vaultName = value;
			}),
		);

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText("Create")
				.setCta()
				.onClick(() => {
					this.close();
					this.onSubmit(this.vaultName);
				}),
		);
	}

	onClose() {
		this.contentEl.empty();
	}
}

export default class CloneVaultPlugin extends Plugin {
	settings: CloneVaultPluginSettings;
	private ribbonIconEl: HTMLElement | null = null;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new CloneVaultPluginSettingTab(this.app, this));

		this.addCommand({
			id: "create-new-vault",
			name: "Create new vault",
			callback: () => this.openCreateVaultModal(),
		});

		if (this.settings.showRibbonIcon) {
			this.enableRibbonIcon();
		}
	}

	enableRibbonIcon() {
		this.ribbonIconEl = this.addRibbonIcon(
			"copy",
			"Create new vault",
			() => this.openCreateVaultModal(),
		);
	}

	disableRibbonIcon() {
		this.ribbonIconEl?.remove();
		this.ribbonIconEl = null;
	}

	openCreateVaultModal() {
		const modal = new NamePromptModal(
			this.app,
			async (vaultName: string) => {
				if (!vaultName) {
					new Notice("No vault name provided!");
					return;
				}
				try {
					const currentVaultPath = (
						this.app.vault.adapter as FileSystemAdapter
					).getBasePath();
					const newVaultPath = path.join(
						this.settings.defaultVaultLocation,
						vaultName,
					);
					const configDir = this.app.vault.configDir;

					copyObsidianFolder(
						currentVaultPath,
						newVaultPath,
						configDir,
						this.settings.settingsToDelete,
					);

					if (!this.settings.configOnly) {
						copyFolderStructure(
							currentVaultPath,
							newVaultPath,
							configDir,
							this.settings.foldersToCopy,
						);
					}

					if (this.settings.addToVaultList) {
						addVaultToObsidian(newVaultPath);
					}

					new Notice(`Vault "${vaultName}" created successfully!`);
				} catch (err) {
					console.error(err);
					new Notice("Vault creation failed!");
				}
			},
		);
		modal.open();
	}

	async onunload() {}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			await this.loadData(),
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

class CloneVaultPluginSettingTab extends PluginSettingTab {
	plugin: CloneVaultPlugin;

	constructor(app: App, plugin: CloneVaultPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Default vault location")
			.setDesc("Base folder where new vaults will be created.")
			.addText((text) =>
				text
					.setPlaceholder("/Users/username/Documents/ObsidianVaults")
					.setValue(this.plugin.settings.defaultVaultLocation)
					.onChange(async (value) => {
						this.plugin.settings.defaultVaultLocation = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Config only")
			.setDesc(
				"Copy only the .obsidian config folder. No user content or folder structure will be copied.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.configOnly)
					.onChange(async (value) => {
						this.plugin.settings.configOnly = value;
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		if (!this.plugin.settings.configOnly) {
			new Setting(containerEl)
				.setName("Folders to copy with files")
				.setDesc(
					"Comma or line-separated folder names to copy entirely. " +
					"All other folders will have their structure recreated but files left behind.",
				)
				.addTextArea((textArea) =>
					textArea
						.setPlaceholder("templates, media, etc.")
						.setValue(this.plugin.settings.foldersToCopy)
						.onChange(async (value) => {
							this.plugin.settings.foldersToCopy = value;
							await this.plugin.saveSettings();
						}),
				);
		}

		new Setting(containerEl)
			.setName("Add to vault list")
			.setDesc(
				"Automatically register the new vault in Obsidian's vault switcher.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.addToVaultList)
					.onChange(async (value) => {
						this.plugin.settings.addToVaultList = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Show ribbon icon")
			.setDesc("Add a button to the ribbon bar to quickly create a new vault.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showRibbonIcon)
					.onChange(async (value) => {
						this.plugin.settings.showRibbonIcon = value;
						await this.plugin.saveSettings();
						if (value) {
							this.plugin.enableRibbonIcon();
						} else {
							this.plugin.disableRibbonIcon();
						}
					}),
			);

		new Setting(containerEl)
			.setName("Config files to delete from clone")
			.setDesc(
				"Files inside .obsidian/ to remove from the new vault after cloning. " +
				"Use this to prevent state-heavy config (e.g. workspace layouts with " +
				"generated IDs) from carrying over. One filename per line.",
			)
			.addTextArea((textArea) =>
				textArea
					.setPlaceholder("workspaces.json")
					.setValue(this.plugin.settings.settingsToDelete)
					.onChange(async (value) => {
						this.plugin.settings.settingsToDelete = value;
						await this.plugin.saveSettings();
					}),
			);
	}
}

function copyObsidianFolder(
	currentVaultPath: string,
	newVaultPath: string,
	configDir: string,
	settingsToDelete: string,
) {
	const oldConfigFolder = path.join(currentVaultPath, configDir);
	const newConfigFolder = path.join(newVaultPath, configDir);
	if (!fs.existsSync(oldConfigFolder)) return;

	fs.mkdirSync(newVaultPath, { recursive: true });
	fs.mkdirSync(newConfigFolder, { recursive: true });

	const items = fs.readdirSync(oldConfigFolder);
	for (const item of items) {
		const src = path.join(oldConfigFolder, item);
		const dest = path.join(newConfigFolder, item);
		const stats = fs.statSync(src);

		if (stats.isDirectory()) {
			fs.mkdirSync(dest, { recursive: true });
			copyDirectory(src, dest);
		} else {
			fs.copyFileSync(src, dest);
		}
	}

	const filesToDelete = settingsToDelete
		.split(/[\n,]+/)
		.map((f) => f.trim())
		.filter(Boolean);
	for (const file of filesToDelete) {
		const filePath = path.join(newConfigFolder, file);
		if (fs.existsSync(filePath)) {
			fs.rmSync(filePath, { recursive: true });
		}
	}
}

function copyDirectory(src: string, dest: string) {
	const items = fs.readdirSync(src);
	for (const item of items) {
		const s = path.join(src, item);
		const d = path.join(dest, item);
		const stats = fs.statSync(s);

		if (stats.isDirectory()) {
			fs.mkdirSync(d, { recursive: true });
			copyDirectory(s, d);
		} else {
			fs.copyFileSync(s, d);
		}
	}
}

function copyFolderStructure(
	currentVaultPath: string,
	newVaultPath: string,
	configDir: string,
	foldersToCopyStr: string,
) {
	const foldersToCopy = foldersToCopyStr
		.split(/[\n,]+/)
		.map((f) => f.trim())
		.filter(Boolean);

	const entries = fs.readdirSync(currentVaultPath, { withFileTypes: true });
	for (const entry of entries) {
		if (!entry.isDirectory() || entry.name === configDir) continue;

		const folderPath = path.join(currentVaultPath, entry.name);
		const newFolderPath = path.join(newVaultPath, entry.name);
		fs.mkdirSync(newFolderPath, { recursive: true });

		if (foldersToCopy.includes(entry.name)) {
			copyDirectory(folderPath, newFolderPath);
		} else {
			copyFolderStructure(
				folderPath,
				newFolderPath,
				configDir,
				foldersToCopyStr,
			);
		}
	}
}

function getObsidianConfigPath(): string | null {
	const platform = process.platform;
	if (platform === "win32") {
		const appData = process.env.APPDATA;
		if (!appData) return null;
		return path.join(appData, "obsidian", "obsidian.json");
	} else if (platform === "darwin") {
		return path.join(
			os.homedir(),
			"Library",
			"Application Support",
			"obsidian",
			"obsidian.json",
		);
	} else {
		const xdgConfig =
			process.env.XDG_CONFIG_HOME ||
			path.join(os.homedir(), ".config");
		return path.join(xdgConfig, "obsidian", "obsidian.json");
	}
}

function addVaultToObsidian(vaultPath: string) {
	const configPath = getObsidianConfigPath();
	if (!configPath || !fs.existsSync(configPath)) return;

	const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
	if (!config.vaults) config.vaults = {};

	const vaultId = Array.from({ length: 16 }, () =>
		Math.floor(Math.random() * 16).toString(16),
	).join("");

	config.vaults[vaultId] = {
		path: vaultPath,
		ts: Date.now(),
		open: false,
	};

	fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}
