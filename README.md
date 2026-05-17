# 🌌 AetherChat: Premium Local & Custom AI Console

<div align="center">

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/Node.js->=18.0.0-green.svg)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.19.2-blue.svg)](https://expressjs.com/)
[![Ollama](https://img.shields.io/badge/Ollama-Offline%20LLM-orange.svg)](https://ollama.com/)
[![Vector Search](https://img.shields.io/badge/RAG-T³%20Reasoning-purple.svg)](#-t³-thought-trace-transformer-rag-engine)

A state-of-the-art, private, local-first artificial intelligence assistant portal. Engineered with a stunning, high-performance sci-fi console, it allows you to run offline local models (Ollama) and elite cloud neural networks (OpenAI, Gemini, Custom API) with absolute data privacy, custom personas, persistent server-side history, and advanced RAG semantic search.

[Explore Features](#-core-features) • [Getting Started](#-getting-started) • [T³ RAG Engine](#-t³-thought-trace-transformer-rag-engine) • [API Providers](#-api-providers-setup) • [Git Push Guide](#-git-deployment-quickstart)

<br/>

<img src="./public/screenshot.png" alt="AetherChat Sci-Fi Terminal Interface" width="900" style="border-radius: 12px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5); border: 1px solid rgba(255, 255, 255, 0.1);"/>

</div>

---

## 🚀 Core Features

- **💎 Elite Glassmorphic Interface**: A stunning, responsive Single-Page Application (SPA) designed with **Vanilla CSS3**. Features dark space canvas gradients, frosted-glass panels (`backdrop-filter`), glowing neon accents, pulsing animations, and micro-interactions.
- **⚡ CORS-Free Express SSE Proxy**: A Node.js backend acting as a central relay proxy. Resolves CORS restrictions completely and translates streaming schemas from various providers into unified **Server-Sent Events (SSE)** for high-speed, real-time word-by-word streaming.
- **🧠 Reusable T³ RAG Reasoner**: Highly innovative Retrieval-Augmented Generation that ingests PDFs, Word documents (`.docx`), and text. Powered by the **T³ (Thought-Trace-Transformer)** heuristic framework that decomposes text chunks into structured reasoning blueprints for the LLM.
- **🗄️ Server-Side Chat Persistence**: A lightweight local database engine (`data/chats.db.json`) allowing you to securely save, search, load, rename, and delete conversation histories across browser reloads.
- **🎙️ Speech-to-Text Voice Dictation**: A microphone capsule powered by the **Web Speech API**, offering real-time English and Vietnamese voice transcription directly into your chat prompt.
- **🖥️ Tokyo Night Syntax & Instant Copy**: Full markdown renderer displaying code blocks (JS, Python, HTML, etc.) in a gorgeous dark Tokyo Night theme, complete with language labels and instant clipboard copy feedback.
- **🎭 AI Persona Presets**: Quick-select dropdown in the header to modify system prompt rules on-the-fly (e.g., General Assistant, Software Engineer, Creative Novelist, Academic Tutor).

---

## 🛠️ System Architecture

```mermaid
graph TD
    A[Client UI - Vanilla CSS3 & SPA JS] <-->|Server-Sent Events / HTTP API| B[Express.js Proxy Server :3000]
    B <-->|Local FS Storage| C[(JSON Database: chats / knowledge)]
    B <-->|Ollama API :11434| D[Local Offline LLMs]
    B <-->|OpenAI / Gemini / Custom HTTPS| E[Cloud AI Services]
    
    subgraph RAG Pipeline
        F[Uploaded File: PDF, DOCX, TXT] -->|Ingested & Chunked| G[T³ Offline Transformer]
        G -->|Goals / Scaffolds / Reflections| H[Semantic Distillation Vector]
        H -->|Index & Persist| C
    end
```

---

## 🚀 Getting Started

Your workspace is fully initialized, programmed, and ready to go. Run the following commands from the root directory to boot the server:

### 1. Installation & Booting

```bash
# 1. Install all backend and parser dependencies
npm install

# 2. Run the application (Starts the backend on port 3000)
npm start
```

### 2. Access AetherChat
Open your web browser and navigate to:
👉 **[http://localhost:3000](http://localhost:3000)**

---

## 🧠 T³ (Thought-Trace-Transformer) RAG Engine

AetherChat features an innovative approach to **Retrieval-Augmented Generation (RAG)** called the **T³ Core Method**. 

### The T³ Processing Pipeline
When you upload a document (PDF, Word, or TXT), AetherChat does not just save plain text. The **T³ Offline Transformer** (`services/ragService.js`) processes the text through a specialized heuristic parser:

1. **Goal Extraction (Mục tiêu cốt lõi)**: Isolates the primary topic, problem, or objective.
2. **Procedural Scaffold (Khung lập luận)**: Captures step-by-step logic, blueprints, and workflow connections.
3. **Reflection Analysis (Phản tư / Sai sót)**: Identifies exceptions, edge cases, and mistakes to avoid.
4. **Semantic Distillation (Tóm tắt ngữ nghĩa)**: Synthesizes this structured reasoning trace into a dense, high-signal package.

```
Raw Text Chunk ──> [T³ Heuristic Parser] ──> Structured Scaffold ──> Semantic Vector Embedding
```

### Vector Embeddings & Fallback Search
- **Vector Embeddings**: AetherChat automatically generates embeddings for the *Semantic Distillation* package instead of the noisy raw text. It supports Ollama (`nomic-embed-text`), Google Gemini native (`text-embedding-004`), OpenAI (`text-embedding-3-small`), and Custom providers.
- **Thought Retrieval**: When a query matches, the retrieved structured T³ reasoning templates are injected into the System Prompt as **Reusable Thinking Traces (Few-shot Reasoning Exemplars)**. This guides the LLM to reuse identical logical paths.
- **Offline TF-IDF Fallback**: If vector generation is offline or fails, the engine seamlessly switches to an intelligent keyword score intersection (TF-IDF keyword matching).

---

## 🦾 API Providers Setup

Configure your credentials inside the slide-out **Control Center** Settings panel.

### 1. Ollama (Offline Local LLMs)
Runs models completely offline on your CPU/GPU hardware.
- **API Base URL**: `http://localhost:11434` (Ollama's default)
- **Auto Model Tag Scanning**: Click the refresh button and AetherChat will automatically query your Ollama tags, instantly populating the model selection dropdown with your local downloads.
- **Setup Guide**:
  1. Download and install Ollama from [ollama.com](https://ollama.com).
  2. Pull your favorite models from the terminal:
     ```bash
     ollama pull qwen2.5:7b       # Outstanding balance for coding & Vietnamese language
     ollama pull nomic-embed-text # HIGHLY RECOMMENDED for high-quality offline RAG Vector search
     ollama pull llama3           # Standard Meta general model
     ```
  3. Ensure Ollama is running, then click **Test API Connection** in AetherChat.

### 2. Google Gemini API
High-speed cloud LLMs accessed via their official OpenAI-compatible endpoint.
- **API Base URL**: Configured automatically to:
  `https://generativelanguage.googleapis.com/v1beta/openai/v1/chat/completions`
- **API Key**: Retrieve your secret key for free at [Google AI Studio](https://aistudio.google.com/).
- **Models**: Recommended to input `gemini-1.5-flash` or `gemini-1.5-pro`.

### 3. OpenAI API
Standard enterprise cloud intelligence.
- **API Base URL**: Configured automatically to `https://api.openai.com/v1/chat/completions`
- **API Key**: Enter your secret token (`sk-...`).
- **Models**: Select or type `gpt-4o`, `gpt-4o-mini`, or `gpt-4`.

### 4. Custom API (LM Studio, vLLM, LocalAI)
Integrate with custom local orchestrators.
- **API Base URL**: E.g., `http://localhost:1234/v1` (LM Studio's default endpoint).
- **API Key**: Optional (unless required by your server).
- **Models**: Input the exact string of the model currently loaded in your custom launcher.

---

## 📁 Repository Directory Structure

```text
AI-Agent-Local/
├── data/                  # Local storage databases (Git ignored dynamically)
│   ├── chats.db.json      # Chat history database
│   └── knowledge.db.json  # RAG Indexed documents and T³ scaffolds
├── public/                # Premium Frontend Assets
│   ├── app.js             # Core Frontend SPA logic & event handlers
│   ├── index.css          # Premium Dark Glassmorphism Styling
│   └── index.html         # User Interface Layout
├── services/              # Core Logic Services
│   ├── dbService.js       # Persistent chat database driver
│   └── ragService.js      # T³ Chunking, Vector embedding, and RAG search
├── .gitignore             # Git exclusion rules
├── package.json           # Project dependencies and script endpoints
├── README.md              # Documentation portal (You are here)
└── server.js              # Express Backend Proxy and SSE Stream Handler
```

---

## 📄 License
This project is licensed under the MIT License - see the [package.json](package.json) file for details.

Developed with 💖 by **Vanitas-TNT**. Enjoy your elite offline AI terminal!
