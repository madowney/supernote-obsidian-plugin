import { LLMProvider, ModelInfo, LLMProviderError } from '../llmProvider';
import { dataUrlToBase64, getMimeTypeFromDataUrl, resizeImageIfNeeded, estimateImageSize } from '../imageUtils';

/**
 * Anthropic Claude provider implementation
 */
export class AnthropicProvider implements LLMProvider {
    name = 'Anthropic';
    private apiKey: string;
    
    constructor(apiKey: string) {
        this.apiKey = apiKey;
    }
    
    async transcribeImage(imageDataUrl: string, prompt: string): Promise<string> {
        if (!this.isConfigured()) {
            throw new LLMProviderError('Anthropic API key not configured', this.name);
        }
        
        const startTime = Date.now();
        
        try {
            // Resize image if needed
            const resizedDataUrl = await resizeImageIfNeeded(imageDataUrl, 1600);
            const base64Image = dataUrlToBase64(resizedDataUrl);
            const mimeType = getMimeTypeFromDataUrl(resizedDataUrl);
            
            // Prepare the request
            const model = this.getDefaultModel();
            const apiUrl = 'https://api.anthropic.com/v1/messages';
            
            const requestBody = {
                model: model,
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'text',
                                text: prompt
                            },
                            {
                                type: 'image',
                                source: {
                                    type: 'base64',
                                    media_type: mimeType,
                                    data: base64Image
                                }
                            }
                        ]
                    }
                ],
                max_tokens: 2048,
                temperature: 0.1 // Low temperature for accurate transcription
            };
            
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': this.apiKey,
                    'anthropic-version': '2023-06-01'
                },
                body: JSON.stringify(requestBody)
            });
            
            if (!response.ok) {
                const errorData = await response.json();
                throw new LLMProviderError(
                    `Anthropic API error: ${errorData.error?.message || response.statusText}`,
                    this.name,
                    response.status.toString(),
                    errorData
                );
            }
            
            const data = await response.json();
            const text = data.content?.[0]?.text;
            
            if (!text) {
                throw new LLMProviderError('No text returned from Anthropic API', this.name);
            }
            
            const processingTime = Date.now() - startTime;
            console.log(`Anthropic transcription completed in ${processingTime}ms`);
            
            return text;
            
        } catch (error) {
            if (error instanceof LLMProviderError) {
                throw error;
            }
            throw new LLMProviderError(
                `Failed to transcribe with Anthropic: ${error.message}`,
                this.name,
                undefined,
                error
            );
        }
    }
    
    getAvailableModels(): ModelInfo[] {
        return [
            {
                id: 'claude-sonnet-4-20250514',
                displayName: 'Claude Sonnet 4',
                description: 'Latest Sonnet model with enhanced capabilities',
                contextWindow: 200000,
                pricePerImage: 0.003, // Estimated based on typical usage
                recommended: true,
                capabilities: ['vision', 'advanced', 'accurate']
            },
            {
                id: 'claude-opus-4-20250514',
                displayName: 'Claude Opus 4',
                description: 'Most powerful model for complex tasks',
                contextWindow: 200000,
                pricePerImage: 0.015, // Estimated
                recommended: true,
                capabilities: ['vision', 'powerful', 'comprehensive']
            },
            {
                id: 'claude-3-7-sonnet-20250219',
                displayName: 'Claude 3.7 Sonnet',
                description: 'Intermediate model balancing capability and speed',
                contextWindow: 200000,
                pricePerImage: 0.005, // Estimated
                recommended: false,
                capabilities: ['vision', 'balanced', 'stable']
            }
        ];
    }
    
    estimateCost(imageSize: number, model: string): number {
        // Anthropic charges based on tokens, estimate based on model and image size
        const modelInfo = this.getAvailableModels().find(m => m.id === model);
        if (!modelInfo) return 0.003;
        
        // Adjust cost based on image size
        const sizeFactor = Math.min(imageSize / (1024 * 1024), 2); // Cap at 2x for very large images
        return modelInfo.pricePerImage * sizeFactor;
    }
    
    isConfigured(): boolean {
        return Boolean(this.apiKey && this.apiKey.trim().length > 0);
    }
    
    getDefaultModel(): string {
        return 'claude-sonnet-4-20250514';
    }
}