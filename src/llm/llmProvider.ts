/**
 * Interface for LLM provider implementations
 */
export interface LLMProvider {
    /**
     * The name of the provider (e.g., "Gemini", "OpenAI", "Anthropic")
     */
    name: string;
    
    /**
     * Transcribe text from an image using the provider's API
     * @param imageDataUrl The image as a data URL
     * @param prompt The prompt to use for transcription
     * @returns The transcribed text
     */
    transcribeImage(imageDataUrl: string, prompt: string): Promise<string>;
    
    /**
     * Get the list of available models for this provider
     * @returns Array of available models
     */
    getAvailableModels(): ModelInfo[];
    
    /**
     * Estimate the cost of transcribing an image
     * @param imageSize The size of the image in bytes
     * @param model The model to use
     * @returns Estimated cost in USD
     */
    estimateCost(imageSize: number, model: string): number;
    
    /**
     * Check if the provider is properly configured with valid API key
     * @returns true if configured, false otherwise
     */
    isConfigured(): boolean;
    
    /**
     * Get the default model for this provider
     * @returns The default model ID
     */
    getDefaultModel(): string;
}

/**
 * Information about an LLM model
 */
export interface ModelInfo {
    /**
     * The model ID used in API calls
     */
    id: string;
    
    /**
     * Display name for the UI
     */
    displayName: string;
    
    /**
     * Description of the model's capabilities
     */
    description?: string;
    
    /**
     * Maximum context window in tokens
     */
    contextWindow: number;
    
    /**
     * Estimated price per image (USD)
     */
    pricePerImage: number;
    
    /**
     * Whether this model is recommended for handwriting transcription
     */
    recommended: boolean;
    
    /**
     * Additional capabilities
     */
    capabilities?: string[];
}

/**
 * Configuration for LLM providers
 */
export interface LLMConfig {
    /**
     * The selected provider
     */
    provider: 'gemini' | 'openai' | 'anthropic';
    
    /**
     * The selected model ID
     */
    modelId: string;
    
    /**
     * API keys for each provider
     */
    apiKeys: {
        gemini?: string;
        openai?: string;
        anthropic?: string;
    };
    
    /**
     * Maximum image size before resizing (in pixels)
     */
    maxImageSize: number;
    
    /**
     * Custom prompt for transcription
     */
    customPrompt?: string;
    
    /**
     * Whether to convert ALL CAPS to mixed case
     */
    convertAllCaps: boolean;
}

/**
 * Result from LLM transcription
 */
export interface TranscriptionResult {
    /**
     * The transcribed text
     */
    text: string;
    
    /**
     * The provider used
     */
    provider: string;
    
    /**
     * The model used
     */
    model: string;
    
    /**
     * Estimated cost in USD
     */
    estimatedCost?: number;
    
    /**
     * Time taken in milliseconds
     */
    processingTime: number;
    
    /**
     * Any additional metadata
     */
    metadata?: Record<string, any>;
}

/**
 * Error thrown by LLM providers
 */
export class LLMProviderError extends Error {
    constructor(
        message: string,
        public provider: string,
        public code?: string,
        public details?: any
    ) {
        super(message);
        this.name = 'LLMProviderError';
    }
}