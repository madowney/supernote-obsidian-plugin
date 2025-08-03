import { LLMProvider, ModelInfo, LLMProviderError } from '../llmProvider';
import { resizeImageIfNeeded, estimateImageSize } from '../imageUtils';

/**
 * OpenAI provider implementation
 */
export class OpenAIProvider implements LLMProvider {
    name = 'OpenAI';
    private apiKey: string;
    
    constructor(apiKey: string) {
        this.apiKey = apiKey;
    }
    
    async transcribeImage(imageDataUrl: string, prompt: string): Promise<string> {
        if (!this.isConfigured()) {
            throw new LLMProviderError('OpenAI API key not configured', this.name);
        }
        
        const startTime = Date.now();
        
        try {
            // Resize image if needed
            const resizedDataUrl = await resizeImageIfNeeded(imageDataUrl, 1600);
            
            // Prepare the request
            const model = this.getDefaultModel();
            const apiUrl = 'https://api.openai.com/v1/chat/completions';
            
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
                                type: 'image_url',
                                image_url: {
                                    url: resizedDataUrl,
                                    detail: 'high' // High detail for better handwriting recognition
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
                    'Authorization': `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(requestBody)
            });
            
            if (!response.ok) {
                const errorData = await response.json();
                throw new LLMProviderError(
                    `OpenAI API error: ${errorData.error?.message || response.statusText}`,
                    this.name,
                    response.status.toString(),
                    errorData
                );
            }
            
            const data = await response.json();
            const text = data.choices?.[0]?.message?.content;
            
            if (!text) {
                throw new LLMProviderError('No text returned from OpenAI API', this.name);
            }
            
            const processingTime = Date.now() - startTime;
            console.log(`OpenAI transcription completed in ${processingTime}ms`);
            
            return text;
            
        } catch (error) {
            if (error instanceof LLMProviderError) {
                throw error;
            }
            throw new LLMProviderError(
                `Failed to transcribe with OpenAI: ${error.message}`,
                this.name,
                undefined,
                error
            );
        }
    }
    
    getAvailableModels(): ModelInfo[] {
        return [
            {
                id: 'gpt-4o',
                displayName: 'GPT-4o',
                description: 'Most capable vision model, optimized for accuracy',
                contextWindow: 128000,
                pricePerImage: 0.01, // Estimated based on typical image size
                recommended: true,
                capabilities: ['vision', 'advanced', 'stable']
            },
            {
                id: 'gpt-4o-mini',
                displayName: 'GPT-4o Mini',
                description: 'Smaller, faster, and more affordable',
                contextWindow: 128000,
                pricePerImage: 0.002, // Estimated
                recommended: true,
                capabilities: ['vision', 'fast', 'affordable']
            },
            {
                id: 'gpt-4-turbo',
                displayName: 'GPT-4 Turbo',
                description: 'Previous generation vision model',
                contextWindow: 128000,
                pricePerImage: 0.015, // Estimated
                recommended: false,
                capabilities: ['vision', 'stable']
            }
        ];
    }
    
    estimateCost(imageSize: number, model: string): number {
        // OpenAI charges based on tokens, but we'll estimate based on image size
        const modelInfo = this.getAvailableModels().find(m => m.id === model);
        if (!modelInfo) return 0.01;
        
        // Adjust cost based on image size (larger images cost more)
        const sizeFactor = Math.min(imageSize / (1024 * 1024), 2); // Cap at 2x for very large images
        return modelInfo.pricePerImage * sizeFactor;
    }
    
    isConfigured(): boolean {
        return Boolean(this.apiKey && this.apiKey.trim().length > 0);
    }
    
    getDefaultModel(): string {
        return 'gpt-4o';
    }
}