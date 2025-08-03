# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Common Development Tasks

### Build the plugin
```bash
npm run build
```

### Development mode with auto-rebuild
```bash
npm run dev
```

### TypeScript validation (no emit)
```bash
tsc -noEmit -skipLibCheck
```

### Push to Android device for testing
```bash
npm run push-android
```

## Architecture Overview

This is an Obsidian plugin that integrates Supernote e-ink devices with Obsidian. The plugin uses web workers for processing Supernote files and relies on a forked TypeScript library for Supernote file parsing.

### Key Components

1. **Main Plugin Class** (`src/main.ts`): Core plugin functionality including:
   - Worker pool management for parallel processing of Supernote pages
   - File viewing and export capabilities
   - Screen mirroring integration
   - Direct device communication via Browse & Access

2. **Worker System** (`src/myworker.worker.ts`): Offloads CPU-intensive note rendering to web workers, enabling parallel page processing

3. **Settings Management** (`src/settings.ts`): Plugin configuration including:
   - Direct connect IP for device communication
   - Display preferences (color inversion, TOC, export buttons)
   - Custom dictionary for text recognition

4. **File Transfer Modals** (`src/FileListModal.ts`): UI for uploading/downloading files directly to/from Supernote device

5. **Supernote TypeScript Library**: Submodule dependency at `supernote-typescript/` that handles the core Supernote file format parsing

### Dependencies

- The plugin depends on a custom fork of `supernote-typescript` managed as a git submodule
- Key external dependencies: `image-js` for image processing, `jspdf` for PDF generation
- Built with esbuild using inline worker plugin for web worker bundling

### Development Setup

Before developing, ensure the submodule is initialized:
```bash
git submodule init
git submodule update
cd supernote-typescript/
npm run build
npm link
cd ..
npm link supernote-typescript/
npm install
```

The plugin uses TypeScript with path aliasing configured to reference the local supernote-typescript source.