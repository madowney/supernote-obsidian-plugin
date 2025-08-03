import { App, Modal, ButtonComponent, Setting } from 'obsidian';
import { TranscriptionResult } from './llm/llmProvider';

/**
 * Modal for displaying and editing transcription results
 */
export class TranscriptionModal extends Modal {
    private result: TranscriptionResult;
    private originalText: string;
    private editedText: string;
    private onAccept?: (text: string, replaceDefault?: boolean) => void;
    private onCancel?: () => void;
    private pageNumber?: number;
    private replaceDefaultTranscription: boolean = false;

    constructor(
        app: App,
        result: TranscriptionResult,
        pageNumber?: number,
        onAccept?: (text: string, replaceDefault?: boolean) => void,
        onCancel?: () => void
    ) {
        super(app);
        this.result = result;
        this.originalText = result.text;
        this.editedText = result.text;
        this.pageNumber = pageNumber;
        this.onAccept = onAccept;
        this.onCancel = onCancel;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();

        // Title
        const title = this.pageNumber 
            ? `AI Transcription - Page ${this.pageNumber}`
            : 'AI Transcription Result';
        contentEl.createEl('h2', { text: title });

        // Provider info
        const providerInfo = contentEl.createEl('div', {
            cls: 'transcription-provider-info'
        });
        providerInfo.setAttr('style', 'margin-bottom: 15px; padding: 10px; background: var(--background-secondary); border-radius: 5px;');
        
        providerInfo.createEl('div', {
            text: `Provider: ${this.result.provider}`,
            cls: 'transcription-provider'
        });
        
        providerInfo.createEl('div', {
            text: `Model: ${this.result.model}`,
            cls: 'transcription-model'
        });
        
        if (this.result.estimatedCost) {
            providerInfo.createEl('div', {
                text: `Estimated cost: $${this.result.estimatedCost.toFixed(4)}`,
                cls: 'transcription-cost'
            });
        }
        
        providerInfo.createEl('div', {
            text: `Processing time: ${this.result.processingTime}ms`,
            cls: 'transcription-time'
        });

        // Text editor
        contentEl.createEl('h3', { text: 'Transcribed Text' });
        
        const textAreaContainer = contentEl.createEl('div');
        const textArea = textAreaContainer.createEl('textarea', {
            cls: 'transcription-editor'
        });
        textArea.value = this.editedText;
        textArea.rows = 10;
        textArea.cols = 80;
        textArea.setAttr('style', 'width: 100%; min-height: 200px; font-family: var(--font-monospace); resize: vertical;');
        
        textArea.addEventListener('input', (e) => {
            this.editedText = (e.target as HTMLTextAreaElement).value;
        });

        // Comparison section if text was edited
        if (this.hasTextChanged()) {
            this.createComparisonSection(contentEl);
        }

        // Statistics section
        this.createStatisticsSection(contentEl);

        // Action buttons
        this.createActionButtons(contentEl);
    }

    private hasTextChanged(): boolean {
        return this.editedText !== this.originalText;
    }

    private createComparisonSection(contentEl: HTMLElement) {
        contentEl.createEl('h3', { text: 'Original vs Edited' });
        
        const comparisonContainer = contentEl.createEl('div', {
            cls: 'transcription-comparison'
        });
        comparisonContainer.setAttr('style', 'display: flex; gap: 10px; margin-bottom: 20px;');

        // Original text
        const originalContainer = comparisonContainer.createEl('div');
        originalContainer.setAttr('style', 'flex: 1;');
        originalContainer.createEl('h4', { text: 'Original' });
        const originalText = originalContainer.createEl('div', {
            text: this.originalText,
            cls: 'transcription-original'
        });
        originalText.setAttr('style', 'background: var(--background-secondary); padding: 10px; border-radius: 5px; min-height: 100px; font-family: var(--font-monospace);');

        // Edited text
        const editedContainer = comparisonContainer.createEl('div');
        editedContainer.setAttr('style', 'flex: 1;');
        editedContainer.createEl('h4', { text: 'Edited' });
        const editedText = editedContainer.createEl('div', {
            text: this.editedText,
            cls: 'transcription-edited'
        });
        editedText.setAttr('style', 'background: var(--background-secondary); padding: 10px; border-radius: 5px; min-height: 100px; font-family: var(--font-monospace);');
    }

    private createStatisticsSection(contentEl: HTMLElement) {
        const statsContainer = contentEl.createEl('div', {
            cls: 'transcription-stats'
        });
        statsContainer.setAttr('style', 'margin: 20px 0; padding: 10px; background: var(--background-secondary); border-radius: 5px;');

        statsContainer.createEl('h4', { text: 'Statistics' });
        
        const stats = [
            { label: 'Character count', value: this.editedText.length.toString() },
            { label: 'Word count', value: this.editedText.split(/\s+/).filter(word => word.length > 0).length.toString() },
            { label: 'Line count', value: this.editedText.split('\n').length.toString() }
        ];

        if (this.hasTextChanged()) {
            const originalLength = this.originalText.length;
            const editedLength = this.editedText.length;
            const change = editedLength - originalLength;
            stats.push({
                label: 'Characters changed',
                value: change >= 0 ? `+${change}` : change.toString()
            });
        }

        stats.forEach(stat => {
            const statEl = statsContainer.createEl('div');
            statEl.setAttr('style', 'display: flex; justify-content: space-between; margin: 5px 0;');
            statEl.createEl('span', { text: stat.label });
            statEl.createEl('strong', { text: stat.value });
        });
    }

    private createActionButtons(contentEl: HTMLElement) {
        const buttonContainer = contentEl.createEl('div', {
            cls: 'transcription-buttons'
        });
        buttonContainer.setAttr('style', 'display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px; align-items: center;');

        // Copy button
        const copyBtn = new ButtonComponent(buttonContainer);
        copyBtn.setButtonText('Copy to Clipboard')
            .onClick(async () => {
                await navigator.clipboard.writeText(this.editedText);
                copyBtn.setButtonText('Copied!');
                setTimeout(() => {
                    copyBtn.setButtonText('Copy to Clipboard');
                }, 2000);
            });

        // Cancel button
        const cancelBtn = new ButtonComponent(buttonContainer);
        cancelBtn.setButtonText('Cancel')
            .onClick(() => {
                if (this.onCancel) {
                    this.onCancel();
                }
                this.close();
            });

        // Replace default transcription checkbox
        const checkboxContainer = buttonContainer.createEl('div', {
            cls: 'replace-default-container'
        });
        checkboxContainer.setAttr('style', 'display: flex; align-items: center; gap: 5px;');
        
        const checkbox = checkboxContainer.createEl('input', {
            type: 'checkbox',
            cls: 'replace-default-checkbox'
        });
        checkbox.checked = this.replaceDefaultTranscription;
        checkbox.addEventListener('change', (e) => {
            this.replaceDefaultTranscription = (e.target as HTMLInputElement).checked;
        });
        
        const checkboxLabel = checkboxContainer.createEl('label', {
            text: 'Replace default transcription',
            cls: 'replace-default-label'
        });
        checkboxLabel.setAttr('style', 'font-size: 0.9em; cursor: pointer;');
        checkboxLabel.addEventListener('click', () => {
            checkbox.checked = !checkbox.checked;
            this.replaceDefaultTranscription = checkbox.checked;
        });

        // Accept button
        const acceptBtn = new ButtonComponent(buttonContainer);
        acceptBtn.setButtonText('Accept')
            .setCta()
            .onClick(() => {
                if (this.onAccept) {
                    this.onAccept(this.editedText, this.replaceDefaultTranscription);
                }
                this.close();
            });
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

/**
 * Modal for batch transcription progress and results
 */
export class BatchTranscriptionModal extends Modal {
    private results: TranscriptionResult[];
    private totalPages: number;
    private onComplete?: (results: TranscriptionResult[]) => void;

    constructor(
        app: App,
        totalPages: number,
        onComplete?: (results: TranscriptionResult[]) => void
    ) {
        super(app);
        this.totalPages = totalPages;
        this.results = [];
        this.onComplete = onComplete;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();

        contentEl.createEl('h2', { text: 'Batch AI Transcription' });

        // Progress section
        this.createProgressSection(contentEl);

        // Results section (initially empty)
        this.createResultsSection(contentEl);
    }

    private createProgressSection(contentEl: HTMLElement) {
        const progressContainer = contentEl.createEl('div', {
            cls: 'batch-progress'
        });

        progressContainer.createEl('h3', { text: 'Progress' });
        
        const progressBar = progressContainer.createEl('div', {
            cls: 'progress-bar-container'
        });
        progressBar.setAttr('style', 'background: var(--background-secondary); height: 20px; border-radius: 10px; overflow: hidden; margin: 10px 0;');
        
        const progressFill = progressBar.createEl('div', {
            cls: 'progress-bar-fill'
        });
        progressFill.setAttr('style', 'background: var(--interactive-accent); height: 100%; width: 0%; transition: width 0.3s ease;');
        
        const progressText = progressContainer.createEl('div', {
            text: `0 / ${this.totalPages} pages completed`,
            cls: 'progress-text'
        });
    }

    private createResultsSection(contentEl: HTMLElement) {
        const resultsContainer = contentEl.createEl('div', {
            cls: 'batch-results'
        });

        resultsContainer.createEl('h3', { text: 'Results' });
        
        const resultsList = resultsContainer.createEl('div', {
            cls: 'results-list'
        });
        resultsList.setAttr('style', 'max-height: 300px; overflow-y: auto; margin: 10px 0;');
    }

    updateProgress(completed: number, total: number, latestResult?: TranscriptionResult) {
        if (latestResult) {
            this.results.push(latestResult);
        }

        // Update progress bar
        const progressFill = this.contentEl.querySelector('.progress-bar-fill') as HTMLElement;
        const progressText = this.contentEl.querySelector('.progress-text') as HTMLElement;
        
        if (progressFill && progressText) {
            const percentage = (completed / total) * 100;
            progressFill.setAttr('style', `background: var(--interactive-accent); height: 100%; width: ${percentage}%; transition: width 0.3s ease;`);
            progressText.textContent = `${completed} / ${total} pages completed`;
        }

        // Add result to list
        if (latestResult) {
            this.addResultToList(latestResult);
        }

        // If completed, add finish button
        if (completed === total) {
            this.addFinishButton();
        }
    }

    private addResultToList(result: TranscriptionResult) {
        const resultsList = this.contentEl.querySelector('.results-list') as HTMLElement;
        if (!resultsList) return;

        const resultItem = resultsList.createEl('div', {
            cls: 'result-item'
        });
        resultItem.setAttr('style', 'padding: 10px; margin: 5px 0; background: var(--background-secondary); border-radius: 5px;');

        const header = resultItem.createEl('div', {
            cls: 'result-header'
        });
        header.setAttr('style', 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;');

        const pageInfo = header.createEl('div', {
            text: `Page ${result.metadata?.pageNumber || '?'}`,
            cls: 'result-page'
        });
        pageInfo.setAttr('style', 'font-weight: bold;');

        const status = header.createEl('div', {
            cls: 'result-status'
        });

        if (result.metadata?.error) {
            status.textContent = 'Error';
            status.setAttr('style', 'color: var(--text-error);');
        } else if (result.text) {
            status.textContent = 'Success';
            status.setAttr('style', 'color: var(--text-success);');
        } else {
            status.textContent = 'No text';
            status.setAttr('style', 'color: var(--text-muted);');
        }

        // Preview of text or error
        const preview = resultItem.createEl('div', {
            cls: 'result-preview'
        });
        preview.setAttr('style', 'font-size: 0.9em; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;');

        if (result.metadata?.error) {
            preview.textContent = result.metadata.error;
        } else if (result.text) {
            preview.textContent = result.text.substring(0, 100) + (result.text.length > 100 ? '...' : '');
        } else {
            preview.textContent = 'No text detected';
        }
    }

    private addFinishButton() {
        const existingButton = this.contentEl.querySelector('.finish-button');
        if (existingButton) return; // Already added

        const buttonContainer = this.contentEl.createEl('div', {
            cls: 'finish-button-container'
        });
        buttonContainer.setAttr('style', 'text-align: center; margin-top: 20px;');

        const finishBtn = new ButtonComponent(buttonContainer);
        finishBtn.setButtonText('Complete Transcription')
            .setCta()
            .onClick(() => {
                if (this.onComplete) {
                    this.onComplete(this.results);
                }
                this.close();
            });
        
        finishBtn.buttonEl.addClass('finish-button');
    }

    /**
     * Complete the batch transcription with results
     */
    completeTranscription(results: TranscriptionResult[]) {
        this.results = results;
        if (this.onComplete) {
            this.onComplete(this.results);
        }
        this.close();
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}