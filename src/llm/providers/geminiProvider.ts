import { LLMProvider, ModelInfo, LLMProviderError } from '../llmProvider';
import { dataUrlToBase64, getMimeTypeFromDataUrl, resizeImageIfNeeded, estimateImageSize } from '../imageUtils';

/**
 * Google Gemini provider implementation
 */
export class GeminiProvider implements LLMProvider {
    name = 'Gemini';
    private apiKey: string;
    
    constructor(apiKey: string) {
        this.apiKey = apiKey;
    }
    
    async transcribeImage(imageDataUrl: string, prompt: string): Promise<string> {
        if (!this.isConfigured()) {
            throw new LLMProviderError('Gemini API key not configured', this.name);
        }
        
        const startTime = Date.now();
        
        try {
            // Resize image if needed - using more conservative size for better processing
            const resizedDataUrl = await resizeImageIfNeeded(imageDataUrl, 1024);
            const base64Image = dataUrlToBase64(resizedDataUrl);
            const mimeType = getMimeTypeFromDataUrl(resizedDataUrl);
            
            // Validate image data
            if (!base64Image || base64Image.length < 100) {
                throw new LLMProviderError('Invalid or empty image data', this.name);
            }
            
            // Log image details for debugging
            const imageSize = estimateImageSize(resizedDataUrl);
            console.log(`Gemini: Processing image - Size: ${imageSize} bytes, MIME: ${mimeType}`);
            
            // Prepare the request
            const model = this.getDefaultModel();
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`;
            
            const requestBody = {
                contents: [{
                    parts: [
                        {
                            text: prompt
                        },
                        {
                            inline_data: {
                                mime_type: mimeType,
                                data: base64Image
                            }
                        }
                    ]
                }],
                generationConfig: {
                    temperature: 0.1, // Low temperature for more accurate transcription
                    maxOutputTokens: 2048,
                },
                safetySettings: [
                    {
                        category: "HARM_CATEGORY_HARASSMENT",
                        threshold: "BLOCK_NONE"
                    },
                    {
                        category: "HARM_CATEGORY_HATE_SPEECH", 
                        threshold: "BLOCK_NONE"
                    },
                    {
                        category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                        threshold: "BLOCK_NONE"
                    },
                    {
                        category: "HARM_CATEGORY_DANGEROUS_CONTENT",
                        threshold: "BLOCK_NONE"
                    }
                ]
            };
            
            // Debug logging
            console.log(`Gemini request URL: ${apiUrl}`);
            console.log(`Gemini request body (image data truncated):`, {
                ...requestBody,
                contents: [{
                    ...requestBody.contents[0],
                    parts: [
                        requestBody.contents[0].parts[0],
                        {
                            inline_data: {
                                mime_type: mimeType,
                                data: `[${base64Image.length} characters]`
                            }
                        }
                    ]
                }]
            });
            
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestBody)
            });
            
            if (!response.ok) {
                const errorData = await response.json();
                throw new LLMProviderError(
                    `Gemini API error: ${errorData.error?.message || response.statusText}`,
                    this.name,
                    response.status.toString(),
                    errorData
                );
            }
            
            const data = await response.json();
            
            // Log full response for debugging
            console.log('Gemini API response:', JSON.stringify(data, null, 2));
            
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            
            if (!text) {
                // Enhanced error reporting for no text scenarios
                const finishReason = data.candidates?.[0]?.finishReason;
                const safetyRatings = data.candidates?.[0]?.safetyRatings;
                
                let errorMessage = 'No text returned from Gemini API';
                if (finishReason) {
                    errorMessage += ` (finish reason: ${finishReason})`;
                }
                if (safetyRatings && safetyRatings.length > 0) {
                    errorMessage += ` (safety ratings: ${JSON.stringify(safetyRatings)})`;
                }
                
                throw new LLMProviderError(errorMessage, this.name, undefined, data);
            }
            
            const processingTime = Date.now() - startTime;
            console.log(`Gemini transcription completed in ${processingTime}ms`);
            
            return text;
            
        } catch (error) {
            if (error instanceof LLMProviderError) {
                throw error;
            }
            throw new LLMProviderError(
                `Failed to transcribe with Gemini: ${error.message}`,
                this.name,
                undefined,
                error
            );
        }
    }
    
    getAvailableModels(): ModelInfo[] {
        return [
            {
                id: 'gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                description: 'Most capable model for complex tasks',
                contextWindow: 2097152, // 2M tokens
                pricePerImage: 0.001, // Estimated
                recommended: true,
                capabilities: ['vision', 'advanced', 'stable']
            },
            {
                id: 'gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                description: 'Fast and efficient for most tasks',
                contextWindow: 1048576, // 1M tokens
                pricePerImage: 0.0001, // Estimated
                recommended: true,
                capabilities: ['vision', 'fast', 'stable']
            },
            {
                id: 'gemini-2.5-flash-lite',
                displayName: 'Gemini 2.5 Flash Lite',
                description: 'Lightweight model for simple tasks',
                contextWindow: 1048576, // 1M tokens
                pricePerImage: 0.00005, // Estimated lower cost
                recommended: false,
                capabilities: ['vision', 'fast', 'lightweight']
            }
        ];
    }
    
    estimateCost(imageSize: number, model: string): number {
        const modelInfo = this.getAvailableModels().find(m => m.id === model);
        return modelInfo?.pricePerImage || 0.001;
    }
    
    isConfigured(): boolean {
        return Boolean(this.apiKey && this.apiKey.trim().length > 0);
    }
    
    getDefaultModel(): string {
        return 'gemini-2.5-flash'; // Changed to Flash for better compatibility and speed
    }
}