import { LLMProvider, LLMConfig, TranscriptionResult, ModelInfo, LLMProviderError } from './llmProvider';
import { GeminiProvider } from './providers/geminiProvider';
import { OpenAIProvider } from './providers/openaiProvider';
import { AnthropicProvider } from './providers/anthropicProvider';
import { buildTranscriptionPrompt, postProcessTranscription, estimateImageSize } from './imageUtils';
import { SupernotePluginSettings } from '../settings';

/**
 * Service to manage LLM providers and handle transcriptions
 */
export class LLMService {
    private providers: Map<string, LLMProvider> = new Map();
    private settings: SupernotePluginSettings;
    
    constructor(settings: SupernotePluginSettings) {
        this.settings = settings;
        this.initializeProviders();
    }
    
    /**
     * Initialize providers based on available API keys
     */
    private initializeProviders() {
        this.providers.clear();
        
        if (this.settings.geminiApiKey) {
            this.providers.set('gemini', new GeminiProvider(this.settings.geminiApiKey));
        }
        
        if (this.settings.openaiApiKey) {
            this.providers.set('openai', new OpenAIProvider(this.settings.openaiApiKey));
        }
        
        if (this.settings.anthropicApiKey) {
            this.providers.set('anthropic', new AnthropicProvider(this.settings.anthropicApiKey));
        }
    }
    
    /**
     * Update settings and reinitialize providers
     */
    updateSettings(settings: SupernotePluginSettings) {
        this.settings = settings;
        this.initializeProviders();
    }
    
    /**
     * Get list of configured providers
     */
    getConfiguredProviders(): string[] {
        return Array.from(this.providers.keys());
    }
    
    /**
     * Get available models for a specific provider
     */
    getAvailableModels(provider: string): ModelInfo[] {
        const llmProvider = this.providers.get(provider);
        if (!llmProvider) {
            return [];
        }
        return llmProvider.getAvailableModels();
    }
    
    /**
     * Get all available models across all configured providers
     */
    getAllAvailableModels(): { provider: string; models: ModelInfo[] }[] {
        const result: { provider: string; models: ModelInfo[] }[] = [];
        
        for (const [providerName, provider] of this.providers.entries()) {
            result.push({
                provider: providerName,
                models: provider.getAvailableModels()
            });
        }
        
        return result;
    }
    
    /**
     * Check if any provider is configured
     */
    isAnyProviderConfigured(): boolean {
        return this.providers.size > 0;
    }
    
    /**
     * Get the current provider instance
     */
    getCurrentProvider(): LLMProvider | null {
        return this.providers.get(this.settings.selectedLLMProvider) || null;
    }
    
    /**
     * Transcribe an image using the selected provider
     */
    async transcribeImage(
        imageDataUrl: string,
        pageNumber?: number
    ): Promise<TranscriptionResult> {
        const startTime = Date.now();
        
        console.log(`LLMService: Starting transcription for page ${pageNumber || 'unknown'}`);
        
        // Get the current provider
        const provider = this.getCurrentProvider();
        if (!provider) {
            const error = `No provider configured for ${this.settings.selectedLLMProvider}`;
            console.error('LLMService error:', error);
            throw new Error(error);
        }
        
        console.log(`LLMService: Using provider ${provider.name} with model ${this.settings.selectedModel}`);
        
        // Build the prompt
        const prompt = buildTranscriptionPrompt(
            this.settings.llmTranscriptionPrompt,
            this.settings.convertAllCapsToMixedCase
        );
        
        console.log(`LLMService: Built prompt:`, prompt.substring(0, 100) + '...');
        
        try {
            // Transcribe the image
            console.log(`LLMService: Calling provider.transcribeImage...`);
            const rawText = await provider.transcribeImage(imageDataUrl, prompt);
            console.log(`LLMService: Raw text received:`, rawText?.substring(0, 100) + '...');
            
            // Post-process the transcription
            const processedText = postProcessTranscription(
                rawText,
                this.settings.convertAllCapsToMixedCase
            );
            
            console.log(`LLMService: Processed text:`, processedText?.substring(0, 100) + '...');
            
            // Estimate cost
            const imageSize = estimateImageSize(imageDataUrl);
            const estimatedCost = this.settings.enableCostEstimates
                ? provider.estimateCost(imageSize, this.settings.selectedModel)
                : undefined;
            
            const processingTime = Date.now() - startTime;
            
            const result = {
                text: processedText,
                provider: provider.name,
                model: this.settings.selectedModel,
                estimatedCost,
                processingTime,
                metadata: {
                    pageNumber,
                    imageSize,
                    promptUsed: prompt
                }
            };
            
            console.log(`LLMService: Transcription completed in ${processingTime}ms for page ${pageNumber}:`, result);
            
            return result;
            
        } catch (error) {
            console.error(`LLMService: Transcription failed for page ${pageNumber}:`, error);
            
            // Enhance error with context
            if (error instanceof LLMProviderError) {
                throw error;
            }
            
            throw new LLMProviderError(
                `Transcription failed: ${error.message}`,
                provider.name,
                undefined,
                { pageNumber, originalError: error }
            );
        }
    }
    
    /**
     * Batch transcribe multiple images
     */
    async transcribeImages(
        images: { dataUrl: string; pageNumber: number }[],
        onProgress?: (completed: number, total: number, latestResult?: TranscriptionResult) => void
    ): Promise<TranscriptionResult[]> {
        const results: TranscriptionResult[] = [];
        const total = images.length;
        
        for (let i = 0; i < images.length; i++) {
            let result: TranscriptionResult;
            
            try {
                result = await this.transcribeImage(
                    images[i].dataUrl,
                    images[i].pageNumber
                );
                results.push(result);
                
                if (onProgress) {
                    onProgress(i + 1, total, result);
                }
                
                // Add small delay to avoid rate limiting
                if (i < images.length - 1) {
                    await this.delay(500); // 500ms delay between requests
                }
                
            } catch (error) {
                // Store error in results but continue processing
                result = {
                    text: '',
                    provider: this.settings.selectedLLMProvider,
                    model: this.settings.selectedModel,
                    processingTime: 0,
                    metadata: {
                        pageNumber: images[i].pageNumber,
                        error: error.message
                    }
                };
                results.push(result);
                
                if (onProgress) {
                    onProgress(i + 1, total, result);
                }
            }
        }
        
        return results;
    }
    
    /**
     * Validate the current configuration
     */
    validateConfiguration(): { isValid: boolean; errors: string[] } {
        const errors: string[] = [];
        
        if (!this.settings.enableLLMTranscription) {
            errors.push('LLM transcription is not enabled');
        }
        
        if (!this.isAnyProviderConfigured()) {
            errors.push('No API keys configured. Please add at least one API key in settings.');
        }
        
        const currentProvider = this.getCurrentProvider();
        if (!currentProvider) {
            errors.push(`Selected provider "${this.settings.selectedLLMProvider}" is not configured`);
        }
        
        if (!this.settings.selectedModel) {
            errors.push('No model selected');
        }
        
        return {
            isValid: errors.length === 0,
            errors
        };
    }
    
    /**
     * Get recommended model for the current provider
     */
    getRecommendedModel(): string | null {
        const provider = this.getCurrentProvider();
        if (!provider) return null;
        
        const models = provider.getAvailableModels();
        const recommended = models.find(m => m.recommended);
        
        return recommended?.id || provider.getDefaultModel();
    }
    
    /**
     * Utility function to add delay
     */
    private delay(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}