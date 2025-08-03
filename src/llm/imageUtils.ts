/**
 * Utility functions for image processing before sending to LLM APIs
 */

/**
 * Convert a data URL to base64 string
 * @param dataUrl The data URL to convert
 * @returns The base64 string without the data URL prefix
 */
export function dataUrlToBase64(dataUrl: string): string {
    if (!dataUrl || typeof dataUrl !== 'string') {
        throw new Error('Invalid data URL: must be a non-empty string');
    }
    
    if (!dataUrl.startsWith('data:')) {
        throw new Error('Invalid data URL: must start with "data:"');
    }
    
    const commaIndex = dataUrl.indexOf(',');
    if (commaIndex === -1) {
        throw new Error('Invalid data URL: missing comma separator');
    }
    
    const base64 = dataUrl.substring(commaIndex + 1);
    if (!base64 || base64.length < 10) {
        throw new Error('Invalid data URL: base64 data too short or missing');
    }
    
    // Validate base64 format
    const base64Regex = /^[A-Za-z0-9+/]+={0,2}$/;
    if (!base64Regex.test(base64)) {
        throw new Error('Invalid data URL: base64 data contains invalid characters');
    }
    
    console.log(`Base64 data extracted: ${base64.length} characters`);
    return base64;
}

/**
 * Get the MIME type from a data URL
 * @param dataUrl The data URL
 * @returns The MIME type (e.g., 'image/png')
 */
export function getMimeTypeFromDataUrl(dataUrl: string): string {
    const matches = dataUrl.match(/^data:([^;]+);/);
    if (!matches || matches.length < 2) {
        throw new Error('Invalid data URL format');
    }
    return matches[1];
}

/**
 * Resize an image if it exceeds the maximum dimension
 * @param dataUrl The image as a data URL
 * @param maxDimension Maximum width or height in pixels
 * @returns Promise resolving to the resized data URL
 */
export async function resizeImageIfNeeded(dataUrl: string, maxDimension: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        
        img.onload = () => {
            console.log(`Original image: ${img.width}x${img.height}`);
            
            // Check if resize is needed
            if (img.width <= maxDimension && img.height <= maxDimension) {
                console.log('No resize needed');
                resolve(dataUrl);
                return;
            }
            
            // Calculate new dimensions maintaining aspect ratio
            let newWidth = img.width;
            let newHeight = img.height;
            
            if (img.width > img.height) {
                newWidth = maxDimension;
                newHeight = (img.height * maxDimension) / img.width;
            } else {
                newHeight = maxDimension;
                newWidth = (img.width * maxDimension) / img.height;
            }
            
            console.log(`Resizing to: ${Math.round(newWidth)}x${Math.round(newHeight)}`);
            
            // Create canvas and resize
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(newWidth);
            canvas.height = Math.round(newHeight);
            
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('Failed to get canvas context'));
                return;
            }
            
            // Use high-quality image rendering
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            
            // Fill with white background (in case image has transparency)
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            ctx.drawImage(img, 0, 0, Math.round(newWidth), Math.round(newHeight));
            
            // Convert back to data URL with high quality
            const resizedDataUrl = canvas.toDataURL('image/png', 1.0);
            console.log(`Resized image data URL length: ${resizedDataUrl.length}`);
            
            // Validate the resized image isn't corrupted
            if (!resizedDataUrl || resizedDataUrl.length < 100) {
                reject(new Error('Canvas produced invalid or empty image'));
                return;
            }
            
            // Additional validation: check if it's actually a valid PNG data URL
            if (!resizedDataUrl.startsWith('data:image/png;base64,')) {
                reject(new Error('Canvas did not produce a valid PNG data URL'));
                return;
            }
            
            resolve(resizedDataUrl);
        };
        
        img.onerror = () => {
            reject(new Error('Failed to load image'));
        };
        
        img.src = dataUrl;
    });
}

/**
 * Estimate the size of an image from its data URL
 * @param dataUrl The data URL
 * @returns Approximate size in bytes
 */
export function estimateImageSize(dataUrl: string): number {
    // Base64 encoding increases size by ~33%
    const base64 = dataUrl.split(',')[1] || '';
    return Math.round((base64.length * 3) / 4);
}

/**
 * Apply prompt modifications based on user settings
 * @param basePrompt The base prompt
 * @param convertAllCaps Whether to convert ALL CAPS to mixed case
 * @returns The modified prompt
 */
export function buildTranscriptionPrompt(basePrompt: string, convertAllCaps: boolean): string {
    let prompt = basePrompt.trim();
    
    if (convertAllCaps) {
        // Add instruction to convert ALL CAPS
        if (!prompt.includes('ALL CAPS') && !prompt.includes('all caps')) {
            prompt += '\n\nIMPORTANT: Convert any ALL CAPS text to normal mixed case (proper capitalization).';
        }
    }
    
    // Ensure the prompt asks for clean text output
    if (!prompt.includes('only the transcribed text') && !prompt.includes('Return only')) {
        prompt += '\n\nReturn only the transcribed text without any additional formatting, markdown, or explanations.';
    }
    
    return prompt;
}

/**
 * Post-process transcribed text based on settings
 * @param text The raw transcribed text
 * @param convertAllCaps Whether to convert remaining ALL CAPS
 * @returns The processed text
 */
export function postProcessTranscription(text: string, convertAllCaps: boolean): string {
    let processed = text.trim();
    
    // Remove common LLM response artifacts
    processed = processed.replace(/^```[\s\S]*?\n/, ''); // Remove opening code block
    processed = processed.replace(/\n```$/, ''); // Remove closing code block
    processed = processed.replace(/^(Here is|Here's) the transcribed text:?\s*/i, ''); // Remove common prefixes
    processed = processed.replace(/^Transcription:?\s*/i, ''); // Remove "Transcription:" prefix
    
    // Additional ALL CAPS conversion if needed (in case LLM didn't follow instruction)
    if (convertAllCaps) {
        // Convert words that are ALL CAPS (3+ characters) to Title Case
        processed = processed.replace(/\b[A-Z]{3,}\b/g, (match) => {
            // Common acronyms to preserve
            const acronyms = ['USA', 'UK', 'API', 'URL', 'PDF', 'PNG', 'LLM', 'AI', 'OCR'];
            if (acronyms.includes(match)) {
                return match;
            }
            
            // Convert to title case
            return match.charAt(0) + match.slice(1).toLowerCase();
        });
    }
    
    return processed;
}