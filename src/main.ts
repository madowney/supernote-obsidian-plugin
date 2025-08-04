import { installAtPolyfill } from './polyfills';
import { App, Modal, TFile, Plugin, Editor, MarkdownView, WorkspaceLeaf, FileView, Notice } from 'obsidian';
import { SupernotePluginSettings, SupernoteSettingTab, DEFAULT_SETTINGS } from './settings';
import { SupernoteX, fetchMirrorFrame } from 'supernote-typescript';
import { DownloadListModal, UploadListModal } from './FileListModal';
import { jsPDF } from 'jspdf';
import { SupernoteWorkerMessage, SupernoteWorkerResponse } from './myworker.worker';
import Worker from 'myworker.worker';
import { replaceTextWithCustomDictionary } from './customDictionary';
import { LLMService } from './llm/llmService';
import { TranscriptionModal, BatchTranscriptionModal } from './transcriptionModal';

function generateTimestamp(): string {
	const date = new Date();
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0'); // Add leading zero for single-digit months
	const day = String(date.getDate()).padStart(2, '0');
	const hours = String(date.getHours()).padStart(2, '0');
	const minutes = String(date.getMinutes()).padStart(2, '0');
	const seconds = String(date.getSeconds()).padStart(2, '0');

	const timestamp = `${year}-${month}-${day}-${hours}-${minutes}-${seconds}`;
	return timestamp;
}

function dataUrlToBuffer(dataUrl: string): ArrayBuffer {
    // Remove data URL prefix (e.g., "data:image/png;base64,")
    const base64 = dataUrl.split(',')[1];
    // Convert base64 to binary string
    const binaryString = atob(base64);
    // Create buffer and view
    const bytes = new Uint8Array(binaryString.length);
    // Convert binary string to buffer
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

/**
 * Processes the Supernote text based on the provided settings.
 * 
 * @param text - The input text to be processed.
 * @param settings - The settings for the Supernote plugin.
 * @returns The processed text.
 */
function processSupernoteText(text: string, settings: SupernotePluginSettings): string {
	let processedText = text;
	if (settings.isCustomDictionaryEnabled) {
		processedText = replaceTextWithCustomDictionary(processedText, settings.customDictionary);
	}
	return processedText;
}

export class WorkerPool {
    private workers: Worker[];

    constructor(private maxWorkers: number = navigator.hardwareConcurrency) {
        this.workers = Array(maxWorkers).fill(null).map(() =>
            new Worker()
        );
    }

    private processChunk(worker: Worker, note: SupernoteX, pageNumbers: number[]): Promise<any[]> {
        return new Promise((resolve, reject) => {
            const startTime = Date.now();

            worker.onmessage = (e: MessageEvent<SupernoteWorkerResponse>) => {
                const duration = Date.now() - startTime;
                //console.log(`Processed pages ${pageNumbers.join(',')} in ${duration}ms`);

                if (e.data.error) {
                    reject(new Error(e.data.error));
                } else {
                    resolve(e.data.images);
                }
            };

            worker.onerror = (error) => {
                console.error('Worker error:', error);
                reject(error);
            };

            const message: SupernoteWorkerMessage = {
                type: 'convert',
                note,
                pageNumbers
            };

            worker.postMessage(message);
        });
    }

    async processPages(note: SupernoteX, allPageNumbers: number[]): Promise<any[]> {
        //console.time('Total processing time');

        // Split pages into chunks based on number of workers
        const chunkSize = Math.ceil(allPageNumbers.length / this.workers.length);
        const chunks: number[][] = [];

        for (let i = 0; i < allPageNumbers.length; i += chunkSize) {
            chunks.push(allPageNumbers.slice(i, i + chunkSize));
        }

        //console.log(`Processing ${allPageNumbers.length} pages in ${chunks.length} chunks`);

        // Process chunks in parallel using available workers
        const results = await Promise.all(
            chunks.map((chunk, index) =>
                this.processChunk(this.workers[index % this.workers.length], note, chunk)
            )
        );

        //console.timeEnd('Total processing time');
        return results.flat();
    }

    terminate() {
        this.workers.forEach(worker => worker.terminate());
        this.workers = [];
    }
}

export class ImageConverter {
    private workerPool: WorkerPool;

    constructor(maxWorkers = navigator.hardwareConcurrency) {  // Default to 4 workers
        this.workerPool = new WorkerPool(maxWorkers);
    }

    async convertToImages(note: SupernoteX, pageNumbers?: number[]): Promise<any[]> {
        const pages = pageNumbers ?? Array.from({length: note.pages.length}, (_, i) => i+1);
        const results = await this.workerPool.processPages(note, pages);
        return results;
    }

    terminate() {
        this.workerPool.terminate();
    }
}

class VaultWriter {
	app: App;
	settings: SupernotePluginSettings;
	private llmService: LLMService;

	constructor(app: App, settings: SupernotePluginSettings) {
		this.app = app;
		this.settings = settings;
		this.llmService = new LLMService(settings);
	}
	
	/**
	 * Update the LLM service when settings change
	 */
	updateSettings(settings: SupernotePluginSettings) {
		this.settings = settings;
		this.llmService.updateSettings(settings);
	}

	async writeMarkdownFile(file: TFile, sn: SupernoteX, imgs: TFile[] | null) {
		let content = '';

		// Generate a non-conflicting filename - it has a bit of a race but that is OK
		let filename = `${file.parent?.path}/${file.basename}.md`;
		let i = 0;
		while (this.app.vault.getFileByPath(filename) !== null) {
			filename = `${file.parent?.path}/${file.basename} ${++i}.md`;
		}

		content = this.app.fileManager.generateMarkdownLink(file, filename);
		content += '\n';

		for (let i = 0; i < sn.pages.length; i++) {
			content += `## Page ${i + 1}\n\n`
			if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
				content += `${processSupernoteText(sn.pages[i].text, this.settings)}\n`;
			}
			if (imgs) {
				let subpath = '';
				if (this.settings.invertColorsWhenDark) {
					subpath = '#supernote-invert-dark';
				}

				const link = this.app.fileManager.generateMarkdownLink(imgs[i], filename, subpath);
				content += `${link}\n`;
			}
		}

		this.app.vault.create(filename, content);
	}
	
	/**
	 * Write markdown file using AI transcriptions
	 */
	async writeMarkdownFileWithAI(file: TFile, sn: SupernoteX, imgs: TFile[] | null, transcriptions: any[]) {
		let content = '';

		// Generate a non-conflicting filename
		let filename = `${file.parent?.path}/${file.basename}-ai.md`;
		let i = 0;
		while (this.app.vault.getFileByPath(filename) !== null) {
			filename = `${file.parent?.path}/${file.basename}-ai-${++i}.md`;
		}

		content = this.app.fileManager.generateMarkdownLink(file, filename);
		content += '\n';
		content += `*Transcribed with ${this.settings.selectedLLMProvider} (${this.settings.selectedModel})*\n\n`;

		for (let i = 0; i < sn.pages.length; i++) {
			content += `## Page ${i + 1}\n\n`;
			
			// Use AI transcription if available, fallback to original OCR
			const transcription = transcriptions[i];
			if (transcription && transcription.text && !transcription.metadata?.error) {
				content += `${transcription.text}\n`;
			} else if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
				content += `${processSupernoteText(sn.pages[i].text, this.settings)}\n`;
				content += `\n*Note: AI transcription failed, using built-in OCR*\n`;
			} else {
				content += `*No text detected*\n`;
			}
			
			if (imgs) {
				let subpath = '';
				if (this.settings.invertColorsWhenDark) {
					subpath = '#supernote-invert-dark';
				}

				const link = this.app.fileManager.generateMarkdownLink(imgs[i], filename, subpath);
				content += `${link}\n`;
			}
		}
		
		// Add transcription metadata
		content += `\n---\n\n`;
		content += `**Transcription Details**:\n`;
		content += `- Provider: ${this.settings.selectedLLMProvider}\n`;
		content += `- Model: ${this.settings.selectedModel}\n`;
		content += `- Generated: ${new Date().toISOString()}\n`;
		
		const successCount = transcriptions.filter(t => t && t.text && !t.metadata?.error).length;
		content += `- Success rate: ${successCount}/${transcriptions.length} pages\n`;
		
		if (this.settings.enableCostEstimates) {
			const totalCost = transcriptions.reduce((sum, t) => sum + (t?.estimatedCost || 0), 0);
			if (totalCost > 0) {
				content += `- Estimated cost: $${totalCost.toFixed(4)}\n`;
			}
		}

		this.app.vault.create(filename, content);
		return filename;
	}
	
	/**
	 * Attach note files with AI transcription option
	 */
	async attachNoteFilesWithAI(file: TFile) {
		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));

		// Generate images
		const imgs = await this.writeImageFiles(file, sn);
		
		// Check if AI transcription is enabled and configured
		if (this.settings.enableLLMTranscription && this.llmService.isAnyProviderConfigured()) {
			try {
				// Convert images to data URLs for transcription
				const imageDataUrls: string[] = [];
				const converter = new ImageConverter();
				
				try {
					const dataUrls = await converter.convertToImages(sn);
					imageDataUrls.push(...dataUrls);
				} finally {
					converter.terminate();
				}
				
				// Prepare data for batch transcription
				const imageData = imageDataUrls.map((dataUrl, index) => ({
					dataUrl,
					pageNumber: index + 1
				}));
				
				// Perform AI transcription
				new Notice('Starting AI transcription...', 2000);
				const transcriptions = await this.llmService.transcribeImages(imageData);
				
				// Write markdown with AI transcriptions
				const aiFilename = await this.writeMarkdownFileWithAI(file, sn, imgs, transcriptions);
				
				// Also write regular markdown as backup
				this.writeMarkdownFile(file, sn, imgs);
				
				new Notice(`Files attached with AI transcription: ${aiFilename}`);
				
			} catch (error) {
				console.error('AI transcription failed:', error);
				new Notice(`AI transcription failed: ${error.message}. Creating regular markdown instead.`);
				
				// Fallback to regular markdown
				this.writeMarkdownFile(file, sn, imgs);
			}
		} else {
			// Regular markdown without AI
			this.writeMarkdownFile(file, sn, imgs);
		}
	}

	async writeImageFiles(file: TFile, sn: SupernoteX): Promise<TFile[]> {
		let images: string[] = [];

		const converter = new ImageConverter();
		try {
			images = await converter.convertToImages(sn);
		} finally {
			// Clean up the worker when done
			converter.terminate();
		}

		let imgs: TFile[] = [];
		for (let i = 0; i < images.length; i++) {
			let filename = await this.app.fileManager.getAvailablePathForAttachment(`${file.basename}-${i}.png`);
			const buffer = dataUrlToBuffer(images[i]);
			imgs.push(await this.app.vault.createBinary(filename, buffer));
		}
		return imgs;
	}

	async attachMarkdownFile(file: TFile) {
		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));

		this.writeMarkdownFile(file, sn, null);
	}

	/**
	 * Attach markdown file with AI transcriptions
	 */
	async attachMarkdownFileWithTranscriptions(file: TFile, transcriptionData: any[]) {
		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));

		let content = '';

		// Generate a non-conflicting filename
		let filename = `${file.parent?.path}/${file.basename}.md`;
		let i = 0;
		while (this.app.vault.getFileByPath(filename) !== null) {
			filename = `${file.parent?.path}/${file.basename} ${++i}.md`;
		}

		content = this.app.fileManager.generateMarkdownLink(file, filename);
		content += '\n';
		
		// Add note about AI transcription if any pages were transcribed
		const aiPages = transcriptionData.filter(t => t.hasAITranscription);
		if (aiPages.length > 0) {
			const providers = [...new Set(aiPages.map(t => t.aiProvider).filter(p => p))].join(', ');
			content += `*Includes AI transcriptions from: ${providers}*\n\n`;
		}

		for (let i = 0; i < sn.pages.length; i++) {
			content += `## Page ${i + 1}\n\n`;
			
			// Get transcription data for this page
			const pageData = transcriptionData.find(t => t.pageNumber === i + 1);
			
			if (pageData && (pageData.hasAITranscription || pageData.isAIReplaced)) {
				// Case 1: AI replaced the original text (user checked "Replace default transcription")
				if (pageData.isAIReplaced && pageData.aiText) {
					// Only show AI text since user chose to replace
					content += `${pageData.aiText}\n`;
					content += `\n*AI transcribed (replaced original)*\n`;
				}
				// Case 2: AI transcription exists separately (user didn't check "Replace default transcription")
				else if (pageData.hasAITranscription && pageData.aiText && pageData.originalText) {
					// Show both original and AI text
					content += `### Original Transcription\n${pageData.originalText}\n\n`;
					content += `### AI Transcription\n${pageData.aiText}\n`;
					if (pageData.aiProvider) {
						content += `\n*AI transcribed by ${pageData.aiProvider} (${pageData.aiModel})*\n`;
					}
				}
				// Case 3: Only AI text exists (no original)
				else if (pageData.aiText) {
					content += `${pageData.aiText}\n`;
					if (pageData.aiProvider) {
						content += `\n*AI transcribed by ${pageData.aiProvider} (${pageData.aiModel})*\n`;
					}
				}
			} else if (pageData && pageData.originalText) {
				// No AI transcription, use original
				content += `${pageData.originalText}\n`;
			} else if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
				// Fall back to raw OCR from file
				content += `${processSupernoteText(sn.pages[i].text, this.settings)}\n`;
			} else {
				content += `*No text detected*\n`;
			}
		}

		await this.app.vault.create(filename, content);
		new Notice(`Markdown file created: ${filename}`);
	}

	async attachNoteFiles(file: TFile) {
		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));

		const imgs = await this.writeImageFiles(file, sn);
		this.writeMarkdownFile(file, sn, imgs);
	}

	/**
	 * Attach markdown and image files with AI transcriptions
	 */
	async attachNoteFilesWithTranscriptions(file: TFile, transcriptionData: any[]) {
		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));

		// First create the image files
		const imgs = await this.writeImageFiles(file, sn);
		
		// Then create markdown with AI transcriptions
		let content = '';

		// Generate a non-conflicting filename
		let filename = `${file.parent?.path}/${file.basename}.md`;
		let i = 0;
		while (this.app.vault.getFileByPath(filename) !== null) {
			filename = `${file.parent?.path}/${file.basename} ${++i}.md`;
		}

		content = this.app.fileManager.generateMarkdownLink(file, filename);
		content += '\n';
		
		// Add note about AI transcription if any pages were transcribed
		const aiPages = transcriptionData.filter(t => t.hasAITranscription);
		if (aiPages.length > 0) {
			const providers = [...new Set(aiPages.map(t => t.aiProvider).filter(p => p))].join(', ');
			content += `*Includes AI transcriptions from: ${providers}*\n\n`;
		}

		for (let i = 0; i < sn.pages.length; i++) {
			content += `## Page ${i + 1}\n\n`;
			
			// Get transcription data for this page
			const pageData = transcriptionData.find(t => t.pageNumber === i + 1);
			
			if (pageData && (pageData.hasAITranscription || pageData.isAIReplaced)) {
				// Case 1: AI replaced the original text (user checked "Replace default transcription")
				if (pageData.isAIReplaced && pageData.aiText) {
					// Only show AI text since user chose to replace
					content += `${pageData.aiText}\n`;
					content += `\n*AI transcribed (replaced original)*\n`;
				}
				// Case 2: AI transcription exists separately (user didn't check "Replace default transcription")
				else if (pageData.hasAITranscription && pageData.aiText && pageData.originalText) {
					// Show both original and AI text
					content += `### Original Transcription\n${pageData.originalText}\n\n`;
					content += `### AI Transcription\n${pageData.aiText}\n`;
					if (pageData.aiProvider) {
						content += `\n*AI transcribed by ${pageData.aiProvider} (${pageData.aiModel})*\n`;
					}
				}
				// Case 3: Only AI text exists (no original)
				else if (pageData.aiText) {
					content += `${pageData.aiText}\n`;
					if (pageData.aiProvider) {
						content += `\n*AI transcribed by ${pageData.aiProvider} (${pageData.aiModel})*\n`;
					}
				}
			} else if (pageData && pageData.originalText) {
				// No AI transcription, use original
				content += `${pageData.originalText}\n`;
			} else if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
				// Fall back to raw OCR from file
				content += `${processSupernoteText(sn.pages[i].text, this.settings)}\n`;
			} else {
				content += `*No text detected*\n`;
			}
			
			// Add image link
			if (imgs && imgs[i]) {
				let subpath = '';
				if (this.settings.invertColorsWhenDark) {
					subpath = '#supernote-invert-dark';
				}

				const link = this.app.fileManager.generateMarkdownLink(imgs[i], filename, subpath);
				content += `${link}\n`;
			}
		}

		await this.app.vault.create(filename, content);
		new Notice(`Markdown file created with images: ${filename}`);
	}

	async exportToPDF(file: TFile) {
		try {
			const note = await this.app.vault.readBinary(file);
			let sn = new SupernoteX(new Uint8Array(note));

			if (!sn.pages || sn.pages.length === 0) {
				throw new Error('No pages found in Supernote file');
			}

			// Create PDF document
			const pdf = new jsPDF({
				orientation: 'portrait',
				unit: 'px',
				format: [sn.pageWidth, sn.pageHeight]
			});

			// Convert note pages to images
			const converter = new ImageConverter();
			let images: string[] = [];
			try {
				images = await converter.convertToImages(sn);
				
				if (images.length === 0) {
					throw new Error('Failed to convert pages to images');
				}
			} finally {
				converter.terminate();
			}

			// Add each page to PDF
			for (let i = 0; i < images.length; i++) {
				if (i > 0) {
					pdf.addPage();
				}

				// Add searchable text layer (invisible)
				if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
					pdf.setFontSize(10);
					pdf.setTextColor(0, 0, 0, 0); // Transparent text
					const processedText = processSupernoteText(sn.pages[i].text, this.settings);
					pdf.text(processedText, 20, 20, { maxWidth: sn.pageWidth - 40 });
					pdf.setTextColor(0, 0, 0, 1); // Reset to visible
				}

				// Add the page image
				pdf.addImage(images[i], 'PNG', 0, 0, sn.pageWidth, sn.pageHeight);
			}

			// Generate filename and save
			let filename = await this.app.fileManager.getAvailablePathForAttachment(`${file.basename}.pdf`);
			const pdfOutput = pdf.output('arraybuffer');
			await this.app.vault.createBinary(filename, pdfOutput);
			
			return filename; // Return filename for success notification
		} catch (error) {
			console.error('PDF export error:', error);
			throw new Error(`PDF export failed: ${error.message}`);
		}
	}
}

let vw: VaultWriter;
export const VIEW_TYPE_SUPERNOTE = "supernote-view";

export class SupernoteView extends FileView {
	file: TFile;
	settings: SupernotePluginSettings;
	private llmService: LLMService;
	
	constructor(leaf: WorkspaceLeaf, settings: SupernotePluginSettings) {
		super(leaf);
		this.settings = settings;
		this.llmService = new LLMService(settings);
	}

	getViewType() {
		return VIEW_TYPE_SUPERNOTE;
	}

	getDisplayText() {
		if (!this.file) {
			return "Supernote View"
		}
		return this.file.basename;
	}

	async onLoadFile(file: TFile): Promise<void> {
		const container = this.containerEl.children[1];
		container.empty();
		container.createEl("h1", { text: file.name });

		const note = await this.app.vault.readBinary(file);
		let sn = new SupernoteX(new Uint8Array(note));
		let images: string[] = [];

		const converter = new ImageConverter();
		try {
			images = await converter.convertToImages(sn);
		} finally {
			// Clean up the worker when done
			converter.terminate();
		}

		if (this.settings.showExportButtons) {
			const exportNoteBtn = container.createEl("p").createEl("button", {
				text: "Attach markdown to vault",
				cls: "mod-cta",
			});

			exportNoteBtn.addEventListener("click", async () => {
				console.log('=== DEBUG: Attach markdown to vault button clicked ===');
				try {
					// Get the SupernoteX object to access original text
					const note = await this.app.vault.readBinary(file);
					const sn = new SupernoteX(new Uint8Array(note));
					
					// Gather transcription data from the DOM
					const transcriptionData = this.gatherTranscriptionData(container as HTMLElement, sn);
					const hasAnyAI = transcriptionData.some(t => t.hasAITranscription || t.isAIReplaced);
					console.log('=== DEBUG: Has AI transcriptions:', hasAnyAI);
					
					if (hasAnyAI) {
						console.log('=== DEBUG: Using AI transcription method');
						// Use new method that supports AI transcriptions
						await vw.attachMarkdownFileWithTranscriptions(file, transcriptionData);
					} else {
						console.log('=== DEBUG: Using original method (no AI)');
						// Fall back to original method
						vw.attachMarkdownFile(file);
					}
				} catch (error) {
					console.error('=== DEBUG: Error in exportNoteBtn click handler:', error);
					new Notice(`Error creating markdown: ${error.message}`);
				}
			});

			const exportAllBtn = container.createEl("p").createEl("button", {
				text: "Attach markdown and images to vault",
				cls: "mod-cta",
			});

			exportAllBtn.addEventListener("click", async () => {
				console.log('=== DEBUG: Attach markdown and images button clicked ===');
				try {
					// Get the SupernoteX object to access original text
					const note = await this.app.vault.readBinary(file);
					const sn = new SupernoteX(new Uint8Array(note));
					
					// Gather transcription data from the DOM
					const transcriptionData = this.gatherTranscriptionData(container as HTMLElement, sn);
					const hasAnyAI = transcriptionData.some(t => t.hasAITranscription || t.isAIReplaced);
					console.log('=== DEBUG: Has AI transcriptions:', hasAnyAI);
					
					if (hasAnyAI) {
						console.log('=== DEBUG: Using AI transcription method');
						// Use new method that supports AI transcriptions
						await vw.attachNoteFilesWithTranscriptions(file, transcriptionData);
					} else {
						console.log('=== DEBUG: Using original method (no AI)');
						// Fall back to original method
						vw.attachNoteFiles(file);
					}
				} catch (error) {
					console.error('=== DEBUG: Error in exportAllBtn click handler:', error);
					new Notice(`Error creating markdown: ${error.message}`);
				}
			});

			const exportPDFBtn = container.createEl("p").createEl("button", {
				text: "Attach as PDF",
				cls: "mod-cta",
			});

			exportPDFBtn.addEventListener("click", async () => {
				try {
					new Notice('Creating PDF...', 2000);
					const filename = await vw.exportToPDF(file);
					new Notice(`PDF created successfully: ${filename}`);
				} catch (error) {
					console.error('PDF export failed:', error);
					new Notice(`Failed to create PDF: ${error.message}`);
				}
			});
			
			// Add AI transcription buttons if enabled
			if (this.settings.enableLLMTranscription && this.llmService.isAnyProviderConfigured()) {
				const transcribeAllBtn = container.createEl("p").createEl("button", {
					text: "Transcribe all pages with AI",
					cls: "mod-cta",
				});

				transcribeAllBtn.addEventListener("click", async () => {
					await this.transcribeAllPages(file, sn, images);
				});
			}
		}

		if (images.length > 1 && this.settings.showTOC) {
			const atoc = container.createEl("a");
			atoc.id = "toc";
			atoc.createEl("h2", { text: "Table of contents" });
			const ul = container.createEl("ul");
			for (let i = 0; i < images.length; i++) {
				const a = container.createEl("li").createEl("a");
				a.href = `#page${i + 1}`
				a.text = `Page ${i + 1}`
			}
		}

		for (let i = 0; i < images.length; i++) {
			const imageDataUrl = images[i];

			const pageContainer = container.createEl("div", {
				cls: 'page-container',
			})
			pageContainer.setAttr('style', 'max-width: ' + this.settings.noteImageMaxDim + 'px;')

			if (images.length > 1 && this.settings.showTOC) {
				const a = pageContainer.createEl("a");
				a.id = `page${i + 1}`;
				a.href = "#toc";
				a.createEl("h3", { text: `Page ${i + 1}` });
			}

			// Show the text of the page, if any
			if (sn.pages[i].text !== undefined && sn.pages[i].text.length > 0) {
				let text;

				// If Collapse Text setting is enabled, place the text into an HTML `details` element
				if (this.settings.collapseRecognizedText) {
					text = pageContainer.createEl('details', {
						text: '\n' + processSupernoteText(sn.pages[i].text,this.settings),
						cls: 'page-recognized-text',
					});
					text.createEl('summary', { text: `Page ${i + 1} Recognized Text` });
				} else {
					text = pageContainer.createEl('div', {
						text: processSupernoteText(sn.pages[i].text, this.settings),
						cls: 'page-recognized-text',
					});
				}
			}

			// Show the img of the page
			const imgElement = pageContainer.createEl("img");
			imgElement.src = imageDataUrl;
			if (this.settings.invertColorsWhenDark) {
				imgElement.addClass("supernote-invert-dark");
			}
			imgElement.setAttr('style', 'max-height: ' + this.settings.noteImageMaxDim + 'px;')
			imgElement.draggable = true;

			// Create a button to save image to vault
			if (this.settings.showExportButtons) {
				const saveButton = pageContainer.createEl("button", {
					text: "Save image to vault",
					cls: "mod-cta",
				});

				saveButton.addEventListener("click", async () => {
					const filename = await this.app.fileManager.getAvailablePathForAttachment(`${file.basename}-${i}.png`);
					const buffer = dataUrlToBuffer(imageDataUrl);
					await this.app.vault.createBinary(filename, buffer);
				});
				
				// Add AI transcription button for individual pages
				if (this.settings.enableLLMTranscription && this.llmService.isAnyProviderConfigured()) {
					const transcribeButton = pageContainer.createEl("button", {
						text: "Transcribe with AI",
						cls: "mod-cta",
					});

					transcribeButton.addEventListener("click", async () => {
						await this.transcribePage(i + 1, imageDataUrl, pageContainer);
					});
				}
			}
		}
	}

	async onClose() { }
	
	/**
	 * Transcribe a single page with AI
	 */
	private async transcribePage(pageNumber: number, imageDataUrl: string, pageContainer: HTMLElement) {
		console.log(`Starting transcription for page ${pageNumber}`);
		
		try {
			// Validate configuration first
			const validation = this.llmService.validateConfiguration();
			if (!validation.isValid) {
				throw new Error(`Configuration invalid: ${validation.errors.join(', ')}`);
			}
			
			// Show loading state
			const transcribeButton = pageContainer.querySelector('button:last-child') as HTMLButtonElement;
			const originalText = transcribeButton.textContent;
			transcribeButton.textContent = 'Transcribing...';
			transcribeButton.disabled = true;
			
			console.log(`Calling LLM service for page ${pageNumber}...`);
			
			// Perform transcription
			const result = await this.llmService.transcribeImage(imageDataUrl, pageNumber);
			
			console.log(`Transcription completed for page ${pageNumber}:`, result);
			
			// Restore button first
			transcribeButton.textContent = originalText;
			transcribeButton.disabled = false;
			
			// Validate result
			if (!result) {
				throw new Error('No result returned from transcription service');
			}
			
			// Show transcription modal
			const modal = new TranscriptionModal(
				this.app,
				result,
				pageNumber,
				(editedText, replaceDefault) => {
					if (replaceDefault) {
						// If user chose to replace default transcription, update the page text only
						this.replaceDefaultTranscription(pageContainer, editedText);
					} else {
						// User accepted the transcription - display it in the AI Transcription box
						this.displayTranscriptionResult(
							{ ...result, text: editedText },
							pageContainer,
							pageNumber
						);
					}
				},
				() => {
					// User cancelled - do nothing
					console.log('Transcription cancelled by user');
				}
			);
			modal.open();
			
		} catch (error) {
			console.error('Transcription error for page', pageNumber, ':', error);
			// Show error notification
			new Notice(`Failed to transcribe page ${pageNumber}: ${error.message}`);
			
			// Restore button
			const transcribeButton = pageContainer.querySelector('button:last-child') as HTMLButtonElement;
			transcribeButton.textContent = 'Transcribe with AI';
			transcribeButton.disabled = false;
		}
	}
	
	/**
	 * Transcribe all pages with AI
	 */
	private async transcribeAllPages(file: TFile, sn: SupernoteX, images: string[]) {
		// Prepare image data
		const imageData = images.map((dataUrl, index) => ({
			dataUrl,
			pageNumber: index + 1
		}));
		
		// Show batch transcription modal
		const modal = new BatchTranscriptionModal(
			this.app,
			images.length,
			async (results) => {
				// User completed the batch transcription
				await this.createTranscriptionMarkdown(file, sn, results);
				
				const successCount = results.filter(r => !r.metadata?.error).length;
				const totalCost = results.reduce((sum, r) => sum + (r.estimatedCost || 0), 0);
				
				let message = `Transcribed ${successCount}/${results.length} pages`;
				if (this.settings.enableCostEstimates && totalCost > 0) {
					message += ` (Est. cost: $${totalCost.toFixed(4)})`;
				}
				
				new Notice(message);
			}
		);
		modal.open();
		
		// Start the transcription process
		try {
			// Perform batch transcription with progress updates
			const results = await this.llmService.transcribeImages(
				imageData,
				(completed, total, latestResult) => {
					// Update modal progress with the latest result
					modal.updateProgress(completed, total, latestResult);
				}
			);
			
			// Complete the modal with all results
			modal.completeTranscription(results);
		} catch (error) {
			console.error('Batch transcription error:', error);
			new Notice(`Failed to transcribe pages: ${error.message}`);
			modal.close();
		}
	}
	
	/**
	 * Display transcription result in the page container
	 */
	private displayTranscriptionResult(result: any, pageContainer: HTMLElement, pageNumber: number) {
		// Find existing transcription element or create new one
		let transcriptionEl = pageContainer.querySelector('.ai-transcription');
		
		if (!transcriptionEl) {
			transcriptionEl = pageContainer.createEl('div', {
				cls: 'ai-transcription'
			});
			
			// Add some basic styling
			transcriptionEl.setAttr('style', 'margin-top: 10px; padding: 10px; border: 1px solid var(--background-modifier-border); border-radius: 5px; background: var(--background-secondary);');
		}
		
		transcriptionEl.empty();
		
		// Add header
		const header = transcriptionEl.createEl('div', {
			text: `AI Transcription (${result.provider} - ${result.model})`,
			cls: 'ai-transcription-header'
		});
		header.setAttr('style', 'font-weight: bold; margin-bottom: 5px; font-size: 0.9em; color: var(--text-muted);');
		
		// Add transcribed text
		const textEl = transcriptionEl.createEl('div', {
			text: result.text || 'No text detected',
			cls: 'ai-transcription-text'
		});
		
		if (!result.text) {
			textEl.setAttr('style', 'font-style: italic; color: var(--text-muted);');
		}
		
		// Add metadata if enabled
		if (this.settings.enableCostEstimates && result.estimatedCost) {
			const metaEl = transcriptionEl.createEl('div', {
				text: `Est. cost: $${result.estimatedCost.toFixed(4)} | Time: ${result.processingTime}ms`,
				cls: 'ai-transcription-meta'
			});
			metaEl.setAttr('style', 'font-size: 0.8em; color: var(--text-muted); margin-top: 5px;');
		}
		
		// Add copy button
		const copyBtn = transcriptionEl.createEl('button', {
			text: 'Copy',
			cls: 'ai-transcription-copy-btn'
		});
		copyBtn.setAttr('style', 'margin-top: 5px; font-size: 0.8em;');
		
		copyBtn.addEventListener('click', async () => {
			await navigator.clipboard.writeText(result.text);
			new Notice('Transcription copied to clipboard');
		});
	}

	/**
	 * Replace the default transcription text with AI transcription
	 */
	private replaceDefaultTranscription(pageContainer: HTMLElement, newText: string) {
		const defaultTextEl = pageContainer.querySelector('.page-recognized-text');
		if (!defaultTextEl) {
			console.log('No default transcription found to replace');
			return;
		}

		// Process the new text the same way the original text was processed
		const processedText = processSupernoteText(newText, this.settings);

		if (defaultTextEl.tagName.toLowerCase() === 'details') {
			// Handle collapsed text mode - preserve summary but replace text content
			const summaryEl = defaultTextEl.querySelector('summary');
			const summaryText = summaryEl?.textContent || '';
			
			// Clear everything and set new text
			defaultTextEl.textContent = '\n' + processedText;
			
			// Re-create the summary element
			if (summaryText) {
				const newSummary = defaultTextEl.createEl('summary', { text: summaryText });
			}
		} else {
			// Handle expanded text mode - simple text replacement
			defaultTextEl.textContent = processedText;
		}
		
		// Mark this element as having AI-replaced text
		defaultTextEl.setAttribute('data-ai-replaced', 'true');

		console.log('Default transcription replaced with AI transcription');
		new Notice('Default transcription replaced with AI transcription');
	}
	
	/**
	 * Gather transcription data from the DOM
	 */
	private gatherTranscriptionData(container: HTMLElement, sn?: SupernoteX): any[] {
		console.log('=== DEBUG: Starting gatherTranscriptionData ===');
		const transcriptions: any[] = [];
		const pageContainers = container.querySelectorAll('.page-container');
		console.log(`Found ${pageContainers.length} page containers`);
		
		pageContainers.forEach((pageContainer, index) => {
			console.log(`Processing page ${index + 1}`);
			
			const pageData: any = {
				pageNumber: index + 1,
				hasAITranscription: false,
				isAIReplaced: false,
				originalText: null,
				supernoteOriginalText: null,
				aiText: null,
				aiProvider: null,
				aiModel: null
			};
			
			// Get original Supernote text from file if available
			if (sn && sn.pages[index] && sn.pages[index].text) {
				pageData.supernoteOriginalText = processSupernoteText(sn.pages[index].text, this.settings);
				console.log(`Page ${index + 1}: Supernote original text:`, pageData.supernoteOriginalText.substring(0, 100));
			}
			
			// Check for AI transcription box (not replaced scenario)
			const aiTranscriptionEl = pageContainer.querySelector('.ai-transcription');
			console.log(`Page ${index + 1}: AI transcription element found:`, !!aiTranscriptionEl);
			
			if (aiTranscriptionEl) {
				const textEl = aiTranscriptionEl.querySelector('.ai-transcription-text') as HTMLElement;
				const headerEl = aiTranscriptionEl.querySelector('.ai-transcription-header') as HTMLElement;
				
				console.log(`Page ${index + 1}: AI text element found:`, !!textEl);
				console.log(`Page ${index + 1}: AI text content:`, textEl?.textContent);
				
				if (textEl && textEl.textContent) {
					pageData.hasAITranscription = true;
					pageData.aiText = textEl.textContent;
					
					// Extract provider and model from header if available
					if (headerEl && headerEl.textContent) {
						const match = headerEl.textContent.match(/AI Transcription \(([^-]+) - ([^)]+)\)/);
						if (match) {
							pageData.aiProvider = match[1].trim();
							pageData.aiModel = match[2].trim();
						}
					}
				}
			}
			
			// Get the current displayed text (from the default transcription area)
			const defaultTextEl = pageContainer.querySelector('.page-recognized-text') as HTMLElement;
			console.log(`Page ${index + 1}: Default text element found:`, !!defaultTextEl);
			
			// Check if this is AI-replaced text
			const isAIReplaced = defaultTextEl?.getAttribute('data-ai-replaced') === 'true';
			console.log(`Page ${index + 1}: Is AI replaced:`, isAIReplaced);
			
			if (defaultTextEl && defaultTextEl.textContent) {
				pageData.originalText = defaultTextEl.textContent.trim();
				console.log(`Page ${index + 1}: Current displayed text:`, pageData.originalText.substring(0, 100));
				
				if (isAIReplaced) {
					pageData.isAIReplaced = true;
					// The current text is AI text, not original
					pageData.aiText = pageData.originalText;
					// The original text comes from the Supernote file
					pageData.originalText = pageData.supernoteOriginalText;
				}
			}
			
			console.log(`Page ${index + 1}: Final data:`, pageData);
			transcriptions.push(pageData);
		});
		
		console.log('=== DEBUG: Final transcription data ===', transcriptions);
		return transcriptions;
	}

	/**
	 * Create a markdown file with all transcription results
	 */
	private async createTranscriptionMarkdown(file: TFile, sn: SupernoteX, results: any[]) {
		let content = '';
		
		// Generate filename
		let filename = `${file.parent?.path}/${file.basename}-ai-transcription.md`;
		let i = 0;
		while (this.app.vault.getFileByPath(filename) !== null) {
			filename = `${file.parent?.path}/${file.basename}-ai-transcription-${++i}.md`;
		}
		
		// Add header
		content += `# AI Transcription of ${file.name}\n\n`;
		content += `**Source**: ${this.app.fileManager.generateMarkdownLink(file, filename)}\n`;
		content += `**Provider**: ${this.settings.selectedLLMProvider}\n`;
		content += `**Model**: ${this.settings.selectedModel}\n`;
		content += `**Generated**: ${new Date().toISOString()}\n\n`;
		
		// Add each page
		for (let i = 0; i < results.length; i++) {
			const result = results[i];
			const pageNumber = result.metadata?.pageNumber || i + 1;
			
			content += `## Page ${pageNumber}\n\n`;
			
			if (result.metadata?.error) {
				content += `*Error: ${result.metadata.error}*\n\n`;
			} else if (result.text) {
				content += `${result.text}\n\n`;
			} else {
				content += `*No text detected*\n\n`;
			}
		}
		
		// Add footer with statistics
		const successCount = results.filter(r => !r.metadata?.error).length;
		const totalCost = results.reduce((sum, r) => sum + (r.estimatedCost || 0), 0);
		
		content += `---\n\n`;
		content += `**Statistics**:\n`;
		content += `- Successfully transcribed: ${successCount}/${results.length} pages\n`;
		if (this.settings.enableCostEstimates && totalCost > 0) {
			content += `- Estimated cost: $${totalCost.toFixed(4)}\n`;
		}
		
		// Create the file
		await this.app.vault.create(filename, content);
		
		// Show notification with link
		new Notice(`Transcription saved to ${filename}`);
	}
}

export default class SupernotePlugin extends Plugin {
	settings: SupernotePluginSettings;

	async onload() {
        // Install polyfills before any other code runs
        installAtPolyfill();

		await this.loadSettings();
		vw = new VaultWriter(this.app, this.settings);

		this.addSettingTab(new SupernoteSettingTab(this.app, this));

		this.addCommand({
			id: 'attach-supernote-file-from-device',
			name: 'Attach Supernote file from device',
			callback: () => {
				if (this.settings.directConnectIP.length === 0) {
					new DirectConnectErrorModal(this.app, this.settings, new Error("IP is unset")).open();
					return;
				}
				new DownloadListModal(this.app, this).open();
			}
		});

		this.addCommand({
			id: 'upload-file-to-supernote',
			name: 'Upload the current file to a Supernote device',
			callback: () => {
				if (this.settings.directConnectIP.length === 0) {
					new DirectConnectErrorModal(this.app, this.settings, new Error("IP is unset")).open();
					return;
				}
				const activeFile = this.app.workspace.getActiveFile();
				if (activeFile) {
					new UploadListModal(this.app, this, activeFile).open();
				}
			}
		});

		this.registerView(
			VIEW_TYPE_SUPERNOTE,
			(leaf) => new SupernoteView(leaf, this.settings)
		);
		this.registerExtensions(['note'], VIEW_TYPE_SUPERNOTE);

		this.addCommand({
			id: 'insert-supernote-screen-mirror-image',
			name: 'Insert a Supernote screen mirroring image as attachment',
			editorCallback: async (editor: Editor, view: MarkdownView) => {
				// generate a unique filename for the mirror based on the current note path
				let ts = generateTimestamp();
				const f = this.app.workspace.activeEditor?.file?.basename || '';
				const filename = await this.app.fileManager.getAvailablePathForAttachment(`supernote-mirror-${f}-${ts}.png`);

				try {
					if (this.settings.directConnectIP.length == 0) {
						throw new Error("IP is unset, please set in Supernote plugin settings")
					}
					let image = await fetchMirrorFrame(`${this.settings.directConnectIP}:8080`);

					const file = await this.app.vault.createBinary(filename, image.toBuffer());
					const path = this.app.workspace.activeEditor?.file?.path;
					if (!path) {
						throw new Error("Active file path is null")
					}
					const link = this.app.fileManager.generateMarkdownLink(file, path);
					editor.replaceRange(link, editor.getCursor());
				} catch (err: any) {
					new DirectConnectErrorModal(this.app, this.settings, err).open();
				}
			},
		});

		this.addCommand({
			id: 'export-supernote-note-as-files',
			name: 'Export this Supernote note as a markdown and PNG files as attachments',
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				const ext = file?.extension;

				if (ext === "note") {
					if (checking) {
						return true
					}
					try {
						if (!file) {
							throw new Error("No file to attach");
						}
						vw.attachNoteFiles(file);
					} catch (err: any) {
						new ErrorModal(this.app, err).open();
					}
					return true;
				}

				return false;
			},
		});
		
		// Add AI transcription command
		this.addCommand({
			id: 'export-supernote-note-with-ai',
			name: 'Export this Supernote note with AI transcription',
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				const ext = file?.extension;

				if (ext === "note" && this.settings.enableLLMTranscription) {
					if (checking) {
						return true;
					}
					try {
						if (!file) {
							throw new Error("No file to attach");
						}
						vw.attachNoteFilesWithAI(file);
					} catch (err: any) {
						new ErrorModal(this.app, err).open();
					}
					return true;
				}

				return false;
			},
		});

		this.addCommand({
			id: 'export-supernote-note-as-pdf',
			name: 'Export this Supernote note as PDF',
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				const ext = file?.extension;

				if (ext === "note") {
					if (checking) {
						return true
					}
					try {
						if (!file) {
							throw new Error("No file to attach");
						}
						vw.exportToPDF(file);
					} catch (err: any) {
						new ErrorModal(this.app, err).open();
					}
					return true;
				}

				return false;
			},
		});

		this.addCommand({
			id: 'export-supernote-note-as-markdown',
			name: 'Export this Supernote note as a markdown file attachment',
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				const ext = file?.extension;

				if (ext === "note") {
					if (checking) {
						return true
					}
					try {
						if (!file) {
							throw new Error("No file to attach");
						}
						vw.attachMarkdownFile(file);
					} catch (err: any) {
						new ErrorModal(this.app, err).open();
					}
					return true;
				}

				return false;
			},
		});
	}

	onunload() {

	}

	async activateView() {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(VIEW_TYPE_SUPERNOTE);

		if (leaves.length > 0) {
			// A leaf with our view already exists, use that
			leaf = leaves[0];
		} else {
			// Our view could not be found in the workspace, create a new leaf
			// in the right sidebar for it
			leaf = workspace.getRightLeaf(false);
			if (!leaf) {
				throw new Error("leaf is null");
			}
			await leaf.setViewState({ type: VIEW_TYPE_SUPERNOTE, active: true });
		}

		// "Reveal" the leaf in case it is in a collapsed sidebar
		workspace.revealLeaf(leaf);
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
		// Update VaultWriter settings when settings change
		vw.updateSettings(this.settings);
	}
}


class DirectConnectErrorModal extends Modal {
	error: Error;
	public settings: SupernotePluginSettings;

	constructor(app: App, settings: SupernotePluginSettings, error: Error) {
		super(app);
		this.error = error;
		this.settings = settings;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.setText(`Error: ${this.error.message}. Is the Supernote connected to Wifi on IP ${this.settings.directConnectIP} and running Screen Mirroring?`);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}

class ErrorModal extends Modal {
	error: Error;
	settings: SupernotePluginSettings;

	constructor(app: App, error: Error) {
		super(app);
		this.error = error;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.setText(`Error: ${this.error.message}.`);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}
