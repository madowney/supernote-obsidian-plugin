import { createCustomDictionarySettingsUI, CUSTOM_DICTIONARY_DEFAULT_SETTINGS, CustomDictionarySettings } from "./customDictionary";
import SupernotePlugin from "./main";
import { App, ExtraButtonComponent, PluginSettingTab, Setting } from 'obsidian';

export const IP_VALIDATION_PATTERN = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)){3}$/;


export interface SupernotePluginSettings extends CustomDictionarySettings {
    directConnectIP: string;
    invertColorsWhenDark: boolean;
    showTOC: boolean;
    showExportButtons: boolean;
    collapseRecognizedText: boolean,
    noteImageMaxDim: number;
    
    // LLM Transcription Settings
    enableLLMTranscription: boolean;
    
    // API Keys
    geminiApiKey: string;
    openaiApiKey: string;
    anthropicApiKey: string;
    
    // Model Selection
    selectedLLMProvider: 'gemini' | 'openai' | 'anthropic';
    selectedModel: string;
    
    // Transcription Options
    convertAllCapsToMixedCase: boolean;
    llmTranscriptionPrompt: string;
    
    // Advanced Settings
    maxImageSizeForLLM: number; // Max dimension before resizing
    enableCostEstimates: boolean;
}

export const DEFAULT_SETTINGS: SupernotePluginSettings = {
    directConnectIP: '',
    invertColorsWhenDark: true,
    showTOC: true,
    showExportButtons: true,
    collapseRecognizedText: false,
    noteImageMaxDim: 800, // Sensible default for Nomad pages to be legible but not too big. Unit: px
	...CUSTOM_DICTIONARY_DEFAULT_SETTINGS,
    
    // LLM Transcription Defaults
    enableLLMTranscription: false,
    geminiApiKey: '',
    openaiApiKey: '',
    anthropicApiKey: '',
    selectedLLMProvider: 'gemini',
    selectedModel: 'gemini-2.0-flash-exp',
    convertAllCapsToMixedCase: false,
    llmTranscriptionPrompt: 'Transcribe the handwritten text in this image accurately. Return only the transcribed text without any formatting or explanations.',
    maxImageSizeForLLM: 1600, // Max dimension in pixels
    enableCostEstimates: true,
}

export class SupernoteSettingTab extends PluginSettingTab {
    plugin: SupernotePlugin;

    constructor(app: App, plugin: SupernotePlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display(): void {
        const { containerEl } = this;

        containerEl.empty();
        let alert: ExtraButtonComponent;

        new Setting(containerEl)
            .setName('Supernote IP address')
            .setDesc('(Optional) When using the Supernote "Browse and Access" for document upload/download or "Screen Mirroring" screenshot attachment this is the IP of the Supernote device')
            .addText(text => text
                .setPlaceholder('IP only e.g. 192.168.1.2')
                .setValue(this.plugin.settings.directConnectIP)
                .onChange(async (value) => {
                    if (IP_VALIDATION_PATTERN.test(value) || value === '') {
                        this.plugin.settings.directConnectIP = value;
                        alert.extraSettingsEl.style.display = 'none';
                        await this.plugin.saveSettings();
                    } else {
                        alert.extraSettingsEl.style.display = 'inline';
                    }
                })
                .inputEl.setAttribute('pattern', IP_VALIDATION_PATTERN.source)
            )
            .addExtraButton(btn => {
                btn.setIcon('alert-triangle')
                    .setTooltip('Invalid IP format: must be xxx.xxx.xxx.xxx');
                btn.extraSettingsEl.style.display = 'none';
                alert = btn
                return btn;
            });

        new Setting(containerEl)
            .setName('Invert colors in "Dark mode"')
            .setDesc('When Obsidian is in "Dark mode" increase image visibility by inverting colors of images')
            .addToggle(text => text
                .setValue(this.plugin.settings.invertColorsWhenDark)
                .onChange(async (value) => {
                    this.plugin.settings.invertColorsWhenDark = value;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('Show table of contents and page headings')
            .setDesc(
                'When viewing .note files, show a table of contents and page number headings',
            )
            .addToggle((text) =>
                text
                    .setValue(this.plugin.settings.showTOC)
                    .onChange(async (value) => {
                        this.plugin.settings.showTOC = value;
                        await this.plugin.saveSettings();
                    }),
            );

        new Setting(containerEl)
            .setName('Show export buttons')
            .setDesc(
                'When viewing .note files, show buttons for exporting images and/or markdown files to vault. These features can still be accessed via the command pallete.',
            )
            .addToggle((text) =>
                text
                    .setValue(this.plugin.settings.showExportButtons)
                    .onChange(async (value) => {
                        this.plugin.settings.showExportButtons = value;
                        await this.plugin.saveSettings();
                    }),
            );

        new Setting(containerEl)
            .setName('Collapse recognized text')
            .setDesc('When viewing .note files, hide recognized text in a collapsible element. This does not affect exported markdown.')
            .addToggle(text => text
                .setValue(this.plugin.settings.collapseRecognizedText)
                .onChange(async (value) => {
                    this.plugin.settings.collapseRecognizedText = value;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('Max image side length in .note files')
            .setDesc('Maximum width and height (in pixels) of the note image when viewing .note files. Does not affect exported images and markdown.')
            .addSlider(text => text
                .setLimits(200, 1900, 100) // Resolution of an A5X/A6X2/Nomad page is 1404 x 1872 px (with no upscaling)
                .setDynamicTooltip()
                .setValue(this.plugin.settings.noteImageMaxDim)
                .onChange(async (value) => {
                    this.plugin.settings.noteImageMaxDim = value;
                    await this.plugin.saveSettings();
                })
            );

		// Add custom dictionary settings to the settings tab
		createCustomDictionarySettingsUI(containerEl, this.plugin);
		
		// Add LLM transcription settings
		this.addLLMSettings(containerEl);
    }
    
    private addLLMSettings(containerEl: HTMLElement) {
        containerEl.createEl('h2', { text: 'AI Transcription Settings' });
        
        // Enable LLM transcription toggle
        new Setting(containerEl)
            .setName('Enable AI transcription')
            .setDesc('Use AI models to transcribe handwritten text from images')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.enableLLMTranscription)
                .onChange(async (value) => {
                    this.plugin.settings.enableLLMTranscription = value;
                    await this.plugin.saveSettings();
                    // Refresh the display to show/hide LLM settings
                    this.display();
                })
            );
        
        if (!this.plugin.settings.enableLLMTranscription) {
            return; // Don't show other LLM settings if disabled
        }
        
        // API Keys section
        containerEl.createEl('h3', { text: 'API Keys' });
        containerEl.createDiv({ 
            text: 'Enter one or more API keys. You can get API keys from the respective providers:',
            cls: 'setting-item-description'
        });
        
        // Gemini API key
        new Setting(containerEl)
            .setName('Google Gemini API key')
            .setDesc('Get your API key from Google AI Studio (makersuite.google.com)')
            .addText(text => {
                text.setPlaceholder('Enter Gemini API key')
                    .setValue(this.plugin.settings.geminiApiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.geminiApiKey = value;
                        await this.plugin.saveSettings();
                        this.updateModelDropdown();
                    });
                text.inputEl.type = 'password'; // Set as password field
                return text;
            }).addExtraButton(button => button
                .setIcon('eye-off')
                .setTooltip('Toggle visibility')
                .onClick(() => {
                    const inputEl = button.extraSettingsEl.parentElement?.querySelector('input');
                    if (inputEl) {
                        inputEl.type = inputEl.type === 'password' ? 'text' : 'password';
                        button.setIcon(inputEl.type === 'password' ? 'eye-off' : 'eye');
                    }
                })
            );
        
        // OpenAI API key
        new Setting(containerEl)
            .setName('OpenAI API key')
            .setDesc('Get your API key from platform.openai.com')
            .addText(text => {
                text.setPlaceholder('Enter OpenAI API key')
                    .setValue(this.plugin.settings.openaiApiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.openaiApiKey = value;
                        await this.plugin.saveSettings();
                        this.updateModelDropdown();
                    });
                text.inputEl.type = 'password'; // Set as password field
                return text;
            }).addExtraButton(button => button
                .setIcon('eye-off')
                .setTooltip('Toggle visibility')
                .onClick(() => {
                    const inputEl = button.extraSettingsEl.parentElement?.querySelector('input');
                    if (inputEl) {
                        inputEl.type = inputEl.type === 'password' ? 'text' : 'password';
                        button.setIcon(inputEl.type === 'password' ? 'eye-off' : 'eye');
                    }
                })
            );
        
        // Anthropic API key
        new Setting(containerEl)
            .setName('Anthropic API key')
            .setDesc('Get your API key from console.anthropic.com')
            .addText(text => {
                text.setPlaceholder('Enter Anthropic API key')
                    .setValue(this.plugin.settings.anthropicApiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.anthropicApiKey = value;
                        await this.plugin.saveSettings();
                        this.updateModelDropdown();
                    });
                text.inputEl.type = 'password'; // Set as password field
                return text;
            }).addExtraButton(button => button
                .setIcon('eye-off')
                .setTooltip('Toggle visibility')
                .onClick(() => {
                    const inputEl = button.extraSettingsEl.parentElement?.querySelector('input');
                    if (inputEl) {
                        inputEl.type = inputEl.type === 'password' ? 'text' : 'password';
                        button.setIcon(inputEl.type === 'password' ? 'eye-off' : 'eye');
                    }
                })
            );
        
        // Model selection section
        containerEl.createEl('h3', { text: 'Model Selection' });
        
        // Provider selection
        this.providerSetting = new Setting(containerEl)
            .setName('AI provider')
            .setDesc('Select which AI provider to use for transcription');
        
        // Model selection
        this.modelSetting = new Setting(containerEl)
            .setName('Model')
            .setDesc('Select the AI model to use');
        
        // Initialize dropdowns
        this.updateProviderDropdown();
        this.updateModelDropdown();
        
        // Transcription options
        containerEl.createEl('h3', { text: 'Transcription Options' });
        
        // Convert ALL CAPS setting
        new Setting(containerEl)
            .setName('Convert ALL CAPS to mixed case')
            .setDesc('Automatically convert text that is in ALL CAPS to normal capitalization')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.convertAllCapsToMixedCase)
                .onChange(async (value) => {
                    this.plugin.settings.convertAllCapsToMixedCase = value;
                    await this.plugin.saveSettings();
                })
            );
        
        // Custom prompt
        new Setting(containerEl)
            .setName('Custom transcription prompt')
            .setDesc('Customize the prompt sent to the AI model')
            .addTextArea(text => text
                .setPlaceholder('Enter custom prompt...')
                .setValue(this.plugin.settings.llmTranscriptionPrompt)
                .onChange(async (value) => {
                    this.plugin.settings.llmTranscriptionPrompt = value;
                    await this.plugin.saveSettings();
                })
            );
        
        // Advanced settings
        containerEl.createEl('h3', { text: 'Advanced Settings' });
        
        // Max image size
        new Setting(containerEl)
            .setName('Maximum image size for AI')
            .setDesc('Images larger than this will be resized before sending to AI (in pixels)')
            .addSlider(slider => slider
                .setLimits(800, 3000, 100)
                .setDynamicTooltip()
                .setValue(this.plugin.settings.maxImageSizeForLLM)
                .onChange(async (value) => {
                    this.plugin.settings.maxImageSizeForLLM = value;
                    await this.plugin.saveSettings();
                })
            );
        
        // Cost estimates
        new Setting(containerEl)
            .setName('Show cost estimates')
            .setDesc('Display estimated costs for AI transcriptions')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.enableCostEstimates)
                .onChange(async (value) => {
                    this.plugin.settings.enableCostEstimates = value;
                    await this.plugin.saveSettings();
                })
            );
    }
    
    private providerSetting: Setting;
    private modelSetting: Setting;
    
    private updateProviderDropdown() {
        if (!this.providerSetting) return;
        
        // Clear existing controls
        this.providerSetting.controlEl.empty();
        
        const dropdown = this.providerSetting.addDropdown(dropdown => {
            // Add configured providers
            if (this.plugin.settings.geminiApiKey) {
                dropdown.addOption('gemini', 'Google Gemini');
            }
            if (this.plugin.settings.openaiApiKey) {
                dropdown.addOption('openai', 'OpenAI');
            }
            if (this.plugin.settings.anthropicApiKey) {
                dropdown.addOption('anthropic', 'Anthropic');
            }
            
            // Set current value
            if (dropdown.selectEl.options.length > 0) {
                dropdown.setValue(this.plugin.settings.selectedLLMProvider);
            }
            
            dropdown.onChange(async (value) => {
                this.plugin.settings.selectedLLMProvider = value as 'gemini' | 'openai' | 'anthropic';
                await this.plugin.saveSettings();
                this.updateModelDropdown();
            });
        });
        
        // Show message if no providers configured
        if ((dropdown as any).selectEl?.options?.length === 0) {
            this.providerSetting.setDesc('No API keys configured. Please add at least one API key above.');
            (dropdown as any).setDisabled?.(true);
        } else {
            this.providerSetting.setDesc('Select which AI provider to use for transcription');
            (dropdown as any).setDisabled?.(false);
        }
    }
    
    private updateModelDropdown() {
        if (!this.modelSetting) return;
        
        // Import LLMService to get model information
        import('./llm/llmService').then(({ LLMService }) => {
            const llmService = new LLMService(this.plugin.settings);
            
            // Clear existing controls
            this.modelSetting.controlEl.empty();
            
            const dropdown = this.modelSetting.addDropdown(dropdown => {
                const models = llmService.getAvailableModels(this.plugin.settings.selectedLLMProvider);
                
                models.forEach(model => {
                    const label = model.recommended 
                        ? `${model.displayName} (Recommended)`
                        : model.displayName;
                    dropdown.addOption(model.id, label);
                });
                
                // Set current value or default
                if (models.length > 0) {
                    const currentModel = this.plugin.settings.selectedModel;
                    const validModel = models.find(m => m.id === currentModel);
                    
                    if (validModel) {
                        dropdown.setValue(currentModel);
                    } else {
                        // Set to recommended or first model
                        const recommended = models.find(m => m.recommended) || models[0];
                        dropdown.setValue(recommended.id);
                        this.plugin.settings.selectedModel = recommended.id;
                        this.plugin.saveSettings();
                    }
                }
                
                dropdown.onChange(async (value) => {
                    this.plugin.settings.selectedModel = value;
                    await this.plugin.saveSettings();
                });
            });
            
            // Update description with model details
            const currentModelInfo = llmService.getAvailableModels(this.plugin.settings.selectedLLMProvider)
                .find(m => m.id === this.plugin.settings.selectedModel);
            
            if (currentModelInfo && currentModelInfo.description) {
                this.modelSetting.setDesc(currentModelInfo.description);
            } else {
                this.modelSetting.setDesc('Select the AI model to use');
            }
        });
    }
}
