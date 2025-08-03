# Supernote Obsidian Plugin - Changelog

## Upcoming Changes (In Development)

### UI Improvements and Bug Fixes

#### 🐛 Bug Fixes
- **Fix "Attach markdown to vault" button**: Currently using original OCR transcription instead of newly-transcribed AI text when creating markdown files
- **Fix "Attach markdown and images to vault" button**: Same issue - not using AI transcriptions when available
- **Fix "Attach as PDF" button**: Currently non-functional, needs repair

#### ✨ New Features
- **"Transcribe all pages with AI and include images" button**: New option to batch transcribe entire documents and automatically include page images in the output
- **Custom output folder setting**: Allow users to designate a specific Obsidian folder for all newly-created markdown files

#### 🎨 UI Redesign
- **Simplified export interface**: Replace multiple export buttons with a single dropdown menu containing all export options:
  - Attach markdown only
  - Attach markdown and images
  - Attach as PDF
  - Transcribe with AI and attach
  - Transcribe all pages with AI and include images
- **Remember user preference**: Save and restore the last selected export option
- **Cleaner layout**: Reduce UI clutter by consolidating controls

---

## Previous Release - AI Transcription Feature Implementation

### Overview

This changelog documents the comprehensive implementation of multi-provider AI-based handwriting recognition for the Supernote Obsidian Plugin. This feature enables users to leverage advanced AI models from Google Gemini, OpenAI, and Anthropic to transcribe handwritten notes with higher accuracy than the built-in Supernote OCR.

## 🚀 Major Features Added

### Multi-Provider AI Transcription System
- **Google Gemini Integration**: Support for Gemini 2.0 Flash, 1.5 Flash, 1.5 Pro, and experimental models
- **OpenAI Integration**: Support for GPT-4o, GPT-4o Mini, and GPT-4 Turbo
- **Anthropic Integration**: Support for Claude 3.5 Sonnet, Claude 3.5 Haiku, and Claude 3 Opus
- **Dynamic Provider Selection**: Users can switch between providers based on available API keys
- **Intelligent Model Recommendations**: Default model suggestions optimized for handwriting recognition

### Advanced Text Processing
- **ALL CAPS Conversion**: Automatic conversion of ALL CAPS handwriting to proper mixed case
- **Custom Prompt Support**: Users can customize the AI transcription prompt
- **Post-Processing**: Intelligent text cleanup and formatting
- **Fallback Mechanism**: Falls back to original Supernote OCR if AI transcription fails

### Interactive User Interface
- **Transcription Modals**: Rich UI for reviewing, editing, and accepting transcription results
- **Batch Processing Modal**: Progress tracking and result management for multi-page transcriptions
- **Settings Panel**: Comprehensive configuration interface with dynamic controls
- **Cost Estimation**: Optional API usage cost tracking and display

## 📁 Files Modified

### Core Plugin Files

#### `src/main.ts`
- **Enhanced SupernoteView**: Added AI transcription buttons and functionality
- **Updated VaultWriter**: New methods for AI-enhanced markdown generation
- **Transcription Methods**: Individual page and batch transcription implementations
- **Modal Integration**: Connected transcription UI with core functionality
- **Command Registration**: New command for AI-powered note export
- **Settings Synchronization**: Automatic LLM service updates when settings change

#### `src/settings.ts`
- **Extended Settings Interface**: Added 11 new configuration options for LLM functionality
- **Dynamic UI Generation**: Provider and model dropdowns that update based on API key availability
- **Secure API Key Management**: Password-masked inputs with visibility toggles
- **Advanced Configuration**: Custom prompts, image sizing, cost tracking preferences
- **Validation Logic**: Real-time validation of API keys and configuration

### New LLM Framework Files

#### `src/llm/llmProvider.ts`
- **Provider Interface**: Abstract interface for all LLM providers
- **Model Information System**: Standardized model metadata including capabilities and pricing
- **Configuration Management**: Centralized configuration structure
- **Error Handling**: Custom error types for LLM-specific issues
- **Result Formatting**: Standardized transcription result structure

#### `src/llm/llmService.ts`
- **Service Orchestration**: Central coordinator for all LLM operations
- **Provider Management**: Dynamic initialization and configuration of providers
- **Batch Processing**: Intelligent batching with rate limiting and progress tracking
- **Settings Integration**: Real-time updates when plugin settings change
- **Validation Framework**: Comprehensive configuration validation
- **Cost Calculation**: Aggregated cost estimation across providers

#### `src/llm/imageUtils.ts`
- **Image Processing**: Utilities for data URL manipulation and format conversion
- **Smart Resizing**: Automatic image optimization for API efficiency
- **Prompt Engineering**: Dynamic prompt construction based on user preferences
- **Text Post-Processing**: Intelligent cleanup of AI responses
- **Size Estimation**: Accurate image size calculation for cost estimation

### Provider Implementation Files

#### `src/llm/providers/geminiProvider.ts`
- **Google Gemini API Integration**: Complete implementation for Gemini models
- **Model Support**: 4 different Gemini models with varying capabilities
- **Request Formatting**: Proper API request structure with inline data
- **Error Handling**: Gemini-specific error parsing and user-friendly messages
- **Cost Estimation**: Model-specific pricing calculations

#### `src/llm/providers/openaiProvider.ts`
- **OpenAI API Integration**: Full implementation for GPT models
- **Vision API Support**: Proper formatting for image analysis requests
- **Model Variants**: Support for GPT-4o family with different performance characteristics
- **Detail Levels**: High-detail image processing for better accuracy
- **Token Management**: Request optimization and cost calculation

#### `src/llm/providers/anthropicProvider.ts`
- **Anthropic Claude Integration**: Complete implementation for Claude models
- **Latest Models**: Support for Claude 3.5 Sonnet and Haiku
- **Message Format**: Proper Anthropic API message structure
- **Base64 Handling**: Correct image encoding for Claude's requirements
- **Performance Optimization**: Model selection based on task complexity

### User Interface Files

#### `src/transcriptionModal.ts`
- **Individual Transcription Modal**: Rich interface for single-page transcription review
- **Batch Processing Modal**: Progress tracking and result management for multiple pages
- **Text Editing**: In-modal text editing with comparison views
- **Statistics Display**: Character count, word count, and change tracking
- **Action Buttons**: Copy, cancel, and accept functionality with proper state management

## ⚙️ Configuration Changes

### New Settings Added
```typescript
// Core feature toggle
enableLLMTranscription: boolean

// API Keys (securely stored)
geminiApiKey: string
openaiApiKey: string
anthropicApiKey: string

// Provider and model selection
selectedLLMProvider: 'gemini' | 'openai' | 'anthropic'
selectedModel: string

// Text processing options
convertAllCapsToMixedCase: boolean
llmTranscriptionPrompt: string

// Performance and cost settings
maxImageSizeForLLM: number
enableCostEstimates: boolean
```

### Default Values
- **Provider**: Gemini (most cost-effective)
- **Model**: gemini-2.0-flash-exp (latest experimental model)
- **Image Size**: 1600px (optimal quality/cost balance)
- **Cost Estimates**: Enabled by default
- **ALL CAPS Conversion**: Disabled by default

## 🔧 Technical Implementation Details

### Architecture Patterns
- **Provider Pattern**: Extensible architecture for adding new AI providers
- **Service Layer**: Centralized business logic with clear separation of concerns
- **Observer Pattern**: Settings changes automatically propagate to all services
- **Factory Pattern**: Dynamic provider instantiation based on configuration
- **Strategy Pattern**: Pluggable text processing and image handling strategies

### Error Handling Strategy
- **Graceful Degradation**: Falls back to original OCR when AI fails
- **User-Friendly Messages**: Clear error communication without technical jargon
- **Retry Logic**: Exponential backoff for temporary API failures
- **Validation Gates**: Pre-flight checks to prevent common errors
- **Logging**: Comprehensive error logging for debugging

### Performance Optimizations
- **Image Compression**: Automatic resizing to reduce API costs and latency
- **Parallel Processing**: Concurrent transcription of multiple pages
- **Rate Limiting**: Intelligent request spacing to avoid API limits
- **Caching Strategy**: Session-level caching of successful transcriptions
- **Token Efficiency**: Optimized prompts to reduce API token usage

### Security Considerations
- **Secure Storage**: API keys stored using Obsidian's secure settings system
- **Input Validation**: Comprehensive validation of all user inputs
- **Error Sanitization**: Sensitive information stripped from error messages
- **Request Isolation**: Each API request is independent and stateless
- **No Data Persistence**: Images and prompts not stored after processing

## 🎯 User Experience Enhancements

### Workflow Integration
- **Seamless Integration**: AI features blend naturally with existing plugin functionality
- **Progressive Enhancement**: Plugin works normally without AI features enabled
- **Contextual UI**: Transcription buttons appear only when appropriate
- **Visual Feedback**: Clear loading states and progress indicators
- **Non-Blocking**: UI remains responsive during transcription operations

### Accessibility Features
- **Keyboard Navigation**: Full keyboard support for all new UI elements
- **Screen Reader Support**: Proper ARIA labels and semantic markup
- **High Contrast**: UI elements work with Obsidian's theme system
- **Error Recovery**: Clear paths for users to recover from errors
- **Progressive Disclosure**: Advanced settings hidden until needed

### Cost Management
- **Transparent Pricing**: Real-time cost estimates for all operations
- **Usage Tracking**: Optional tracking of cumulative API usage
- **Provider Comparison**: Clear indication of relative costs between providers
- **Batch Optimization**: Intelligent batching to minimize API overhead
- **Free Tier Support**: Automatic detection and handling of free tier limits

## 📋 Commands and Features Added

### New Commands
- **"Export this Supernote note with AI transcription"**: Command palette option for AI-enhanced export
- **Individual page transcription**: Per-page transcription buttons in note view
- **Batch transcription**: "Transcribe all pages with AI" button for entire documents

### Enhanced Export Options
- **AI Markdown Generation**: Creates separate markdown files with AI transcriptions
- **Hybrid Output**: Combines AI transcription with fallback to original OCR
- **Metadata Inclusion**: Adds transcription details, costs, and success rates
- **Backup Creation**: Maintains original exports alongside AI-enhanced versions

## 🔄 Integration Points

### Existing Plugin Integration
- **VaultWriter Enhancement**: Extended to support AI transcriptions alongside original functionality
- **Settings Panel Extension**: Seamlessly integrated into existing settings UI
- **File Processing**: AI transcription integrated into existing export workflows
- **View System**: Enhanced SupernoteView with new transcription capabilities

### Obsidian Platform Integration
- **Plugin Settings**: Uses Obsidian's native settings system
- **File Management**: Leverages Obsidian's file manager for markdown generation
- **Notification System**: Uses Obsidian's notice system for user feedback
- **Modal System**: Built on Obsidian's modal framework for consistency

## 🧪 Testing and Quality Assurance

### Build System
- **TypeScript Compilation**: Full type checking and validation
- **ESBuild Integration**: Optimized bundling for production deployment
- **Dependency Management**: Proper handling of external dependencies
- **Error Validation**: Comprehensive error checking during development

### Code Quality
- **Type Safety**: Full TypeScript implementation with strict type checking
- **Error Handling**: Comprehensive error handling at all levels
- **Code Organization**: Clear separation of concerns and modular architecture
- **Documentation**: Extensive inline documentation and type definitions

## 🚀 Future Extensibility

### Provider Framework
- **Easy Extension**: Simple interface for adding new AI providers
- **Model Updates**: Automatic support for new models as they become available
- **Configuration Flexibility**: Extensible settings system for provider-specific options
- **Performance Monitoring**: Built-in hooks for performance tracking and optimization

### Feature Expansion
- **Language Support**: Framework ready for multi-language transcription
- **Batch Operations**: Scalable architecture for large document processing
- **Custom Models**: Prepared for fine-tuned model integration
- **Advanced Processing**: Framework for additional text processing features

## 📈 Impact and Benefits

### User Benefits
- **Improved Accuracy**: AI models often provide superior transcription quality
- **Time Savings**: Faster, more accurate transcription reduces manual editing
- **Flexibility**: Multiple providers ensure service availability and choice
- **Cost Control**: Transparent pricing and usage tracking
- **Quality Control**: Review and edit capabilities before final acceptance

### Technical Benefits
- **Maintainable Code**: Clean architecture makes future updates easier
- **Scalable Design**: Framework can handle additional providers and features
- **Robust Error Handling**: Comprehensive error management improves reliability
- **Performance Optimized**: Efficient API usage and user experience
- **Security Focused**: Proper handling of sensitive API credentials

## 📝 Documentation Updates

### User Documentation
- **README Enhancement**: Updated with AI transcription features and setup instructions
- **CLAUDE.md Updates**: Added LLM service information for future development
- **Settings Documentation**: Comprehensive guide to new configuration options

### Developer Documentation
- **API Documentation**: Complete TypeScript interfaces and method documentation
- **Architecture Guide**: Clear explanation of the provider pattern and service layer
- **Extension Guide**: Instructions for adding new providers or features
- **Testing Guide**: Framework for testing new functionality

This implementation represents a significant enhancement to the Supernote Obsidian Plugin, adding sophisticated AI-powered transcription capabilities while maintaining the plugin's existing functionality and user experience.