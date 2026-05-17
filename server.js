const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');

// Load DB & RAG Services
const dbService = require('./services/dbService');
const ragService = require('./services/ragService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
// Set limits high enough to handle text file uploads
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* ==========================================================================
   DATABASE CHAT ROUTERS (SERVER-SIDE STORAGE)
   ========================================================================== */
app.get('/api/db/chats', (req, res) => {
  try {
    const chats = dbService.getChats();
    res.json({ success: true, chats });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/db/chats', (req, res) => {
  const { id, title, messages } = req.body;
  try {
    const chat = dbService.saveChat(id, { title, messages });
    res.json({ success: true, chat });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/db/chats/:id', (req, res) => {
  try {
    const success = dbService.deleteChat(req.params.id);
    res.json({ success });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/* ==========================================================================
   KNOWLEDGE BASE & RAG ROUTERS
   ========================================================================== */
app.get('/api/rag/files', (req, res) => {
  try {
    const kb = ragService.loadKnowledgeBase();
    res.json({ success: true, files: kb.files || {} });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/rag/upload', async (req, res) => {
  const { fileName, fileText, fileBase64, config } = req.body;
  
  if (!fileName || (!fileText && !fileBase64) || !config) {
    return res.status(400).json({ success: false, message: 'Thiếu dữ liệu tệp hoặc cấu hình cài đặt.' });
  }

  try {
    let textToProcess = fileText || '';

    // Nếu tệp được tải lên dưới dạng nhị phân Base64 (ví dụ: tệp PDF hoặc Word)
    if (fileBase64) {
      const buffer = Buffer.from(fileBase64, 'base64');
      const ext = path.extname(fileName).toLowerCase();

      if (ext === '.pdf') {
        const pdfParse = require('pdf-parse');
        const data = await pdfParse(buffer);
        textToProcess = data.text;
      } else if (ext === '.docx') {
        const mammoth = require('mammoth');
        const data = await mammoth.extractRawText({ buffer: buffer });
        textToProcess = data.value;
      } else {
        // Dự phòng cho các định dạng văn bản mã hóa base64 khác
        textToProcess = buffer.toString('utf8');
      }
    }

    if (!textToProcess || !textToProcess.trim()) {
      throw new Error('Không thể bóc tách nội dung văn bản hợp lệ từ tệp này.');
    }

    const result = await ragService.addDocument(fileName, textToProcess, config);
    res.json({ success: true, chunks: result.chunksProcessed });
  } catch (error) {
    console.error('RAG upload failed:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/rag/files', async (req, res) => {
  const { fileName } = req.body;
  
  if (!fileName) {
    return res.status(400).json({ success: false, message: 'Missing file name' });
  }

  try {
    const success = await ragService.removeDocument(fileName);
    res.json({ success });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/* ==========================================================================
   CONNECTION TESTING & UTILS
   ========================================================================== */
app.post('/api/ollama-models', async (req, res) => {
  const { url } = req.body;
  const ollamaUrl = url || 'http://localhost:11434';
  
  try {
    const response = await fetch(`${ollamaUrl}/api/tags`);
    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.statusText}`);
    }
    const data = await response.json();
    res.json({ success: true, models: data.models || [] });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: `Cannot connect to Ollama. Make sure Ollama is running at ${ollamaUrl}. Error: ${error.message}` 
    });
  }
});

app.post('/api/custom-models', async (req, res) => {
  const { url, apiKey } = req.body;
  const customUrl = url || 'http://localhost:1234/v1';
  
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    const response = await fetch(`${customUrl}/models`, { headers });
    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.statusText}`);
    }
    const data = await response.json();
    res.json({ success: true, models: data.data || [] });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: `Cannot connect to Custom Server. Make sure it is running at ${customUrl}. Error: ${error.message}` 
    });
  }
});

app.post('/api/test-connection', async (req, res) => {
  const { provider, apiBaseUrl, apiKey } = req.body;
  
  try {
    if (provider === 'ollama') {
      const url = apiBaseUrl || 'http://localhost:11434';
      const response = await fetch(`${url}/api/tags`);
      if (response.ok) {
        return res.json({ success: true, message: 'Successfully connected to Ollama!' });
      }
    } else if (provider === 'openai' || provider === 'custom' || provider === 'gemini') {
      let targetUrl = '';
      let headers = {};
      
      if (provider === 'openai') {
        targetUrl = 'https://api.openai.com/v1/models';
        headers = { 'Authorization': `Bearer ${apiKey}` };
      } else if (provider === 'gemini') {
        targetUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
      } else {
        targetUrl = `${apiBaseUrl}/models`;
        if (apiKey) {
          headers = { 'Authorization': `Bearer ${apiKey}` };
        }
      }
      
      const response = await fetch(targetUrl, { headers });
      if (response.ok) {
        return res.json({ success: true, message: `Successfully connected to ${provider.toUpperCase()}!` });
      } else {
        const errorText = await response.text();
        throw new Error(`Status ${response.status}: ${errorText || response.statusText}`);
      }
    }
    
    throw new Error('Unsupported provider or invalid configuration');
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/* ==========================================================================
   MASTER CHAT STREAM ROUTER (WITH RAG INTEGRATION)
   ========================================================================== */
app.post('/api/chat', async (req, res) => {
  const { 
    provider, 
    model, 
    messages, 
    temperature, 
    maxTokens, 
    systemPrompt, 
    apiBaseUrl, 
    apiKey,
    useRag 
  } = req.body;

  // Prepare Server-Sent Events headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    let finalSystemPrompt = systemPrompt || 'You are a helpful assistant.';
    let referencedSources = [];

    // RAG Logic Integration: Query Knowledge Base if enabled
    if (useRag && messages.length > 0) {
      const lastUserMsg = messages[messages.length - 1].content;
      const embeddingConfig = { provider, apiBaseUrl, apiKey, model };
      
      // Perform Vector / Keyword semantic search (fetches top 3 chunks)
      const matchedChunks = await ragService.queryKnowledgeBase(lastUserMsg, 3, embeddingConfig);
      
      if (matchedChunks.length > 0) {
        referencedSources = matchedChunks.map(c => ({
          file: c.file,
          score: c.score,
          text: c.text
        }));

        // Gửi nguồn tài liệu tham chiếu về giao diện client lập tức để hiển thị đẹp mắt
        sendEvent('sources', referencedSources);

        // ==========================================================================
        // TÍCH HỢP CHUỖI SUY NGHĨ MẪU TÁI SỬ DỤNG (PHƯƠNG PHÁP LUẬN T³ CORPUS)
        // Thay vì bộ lọc cứng, RAG tự động truy xuất các vết tư duy lập luận mẫu
        // và dẫn dắt LLM bắt chước, tái sử dụng các khung logic đó để giải quyết bài toán.
        // ==========================================================================
        const contextBlock = matchedChunks.map((c, i) => {
          if (c.t3) {
            return `[TIẾN TRÌNH SUY NGHĨ MẪU T³ #${i+1} - NGUỒN: ${c.file}]
- MỤC TIÊU CỐT LÕI (GOAL): ${c.t3.goal}
- KHUNG LẬP LUẬN TƯ DUY (SCAFFOLD):
${c.t3.scaffold}
- PHẢN TƯ / LỖI CẦN TRÁNH (REFLECTION):
${c.t3.reflection}
- NỘI DUNG GỐC CHI TIẾT (FULL TEXT):
${c.text}`;
          } else {
            return `[TIẾN TRÌNH SUY NGHĨ MẪU #${i+1} - NGUỒN: ${c.file}]:\n${c.text}`;
          }
        }).join('\n\n');
        
        finalSystemPrompt = `${finalSystemPrompt}

[HỆ THỐNG TRUY XUẤT SUY LUẬN T-CUBE (REUSABLE THINKING TRACES)]:
Dưới đây là các Tiến trình suy nghĩ mẫu (Thinking Traces / Few-shot Reasoning Exemplars) liên quan được truy xuất từ cơ sở tri thức cục bộ.
Nhiệm vụ của bạn:
1. Nghiên cứu và **TÁI SỬ DỤNG (REUSE)** cấu trúc lập luận, các bước logic, hoặc cách phân tích vấn đề từ các tiến trình suy nghĩ mẫu dưới đây.
2. Áp dụng bộ khung tư duy đó để thực hiện chuỗi suy nghĩ từng bước (Chain-of-Thought) nhằm giải quyết yêu cầu hiện tại của người dùng.
3. Đưa ra câu trả lời cuối cùng chính xác và trích dẫn rõ nguồn file tài liệu dạng [File: tên_tài_liệu] ở vị trí phù hợp.

[TIẾN TRÌNH SUY NGHĨ MẪU CÓ THỂ TÁI SỬ DỤNG]:
${contextBlock}`;
      }
    }

    // 1. OLLAMA PROVIDER
    if (provider === 'ollama') {
      const url = apiBaseUrl || 'http://localhost:11434';
      
      const ollamaMessages = [];
      if (finalSystemPrompt) {
        ollamaMessages.push({ role: 'system', content: finalSystemPrompt });
      }
      ollamaMessages.push(...messages);

      const requestBody = {
        model,
        messages: ollamaMessages,
        options: {
          temperature: parseFloat(temperature) || 0.7,
          num_predict: parseInt(maxTokens) || 2048,
        },
        stream: true
      };

      const response = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Ollama Error (${response.status}): ${errText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (line.trim() === '') continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed.message && parsed.message.content) {
              sendEvent('message', { content: parsed.message.content });
            }
            if (parsed.done) {
              sendEvent('done', { 
                model: parsed.model,
                total_duration: parsed.total_duration,
                eval_count: parsed.eval_count,
                eval_duration: parsed.eval_duration
              });
            }
          } catch (e) {
            console.error('Error parsing Ollama stream chunk:', e);
          }
        }
      }
    } 
    // 2. OPENAI / GEMINI / CUSTOM PROVIDER (OpenAI-compatible)
    else {
      let targetUrl = '';
      let headers = { 'Content-Type': 'application/json' };

      if (provider === 'openai') {
        targetUrl = 'https://api.openai.com/v1/chat/completions';
        headers['Authorization'] = `Bearer ${apiKey}`;
      } else if (provider === 'gemini') {
        targetUrl = 'https://generativelanguage.googleapis.com/v1beta/openai/v1/chat/completions';
        headers['Authorization'] = `Bearer ${apiKey}`;
      } else {
        targetUrl = `${apiBaseUrl}/chat/completions`;
        if (apiKey) {
          headers['Authorization'] = `Bearer ${apiKey}`;
        }
      }

      const formattedMessages = [];
      if (finalSystemPrompt) {
        formattedMessages.push({ role: 'system', content: finalSystemPrompt });
      }
      formattedMessages.push(...messages);

      const requestBody = {
        model: model,
        messages: formattedMessages,
        temperature: parseFloat(temperature) || 0.7,
        max_tokens: parseInt(maxTokens) || 2048,
        stream: true
      };

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`${provider.toUpperCase()} Error (${response.status}): ${errText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          const cleanedLine = line.trim();
          if (cleanedLine === '') continue;
          if (cleanedLine === 'data: [DONE]') {
            sendEvent('done', { success: true });
            continue;
          }

          if (cleanedLine.startsWith('data: ')) {
            try {
              const dataStr = cleanedLine.slice(6);
              const parsed = JSON.parse(dataStr);
              const choice = parsed.choices?.[0];
              if (choice && choice.delta && choice.delta.content) {
                sendEvent('message', { content: choice.delta.content });
              }
            } catch (e) {
              // Ignore partial lines
            }
          }
        }
      }
    }
  } catch (error) {
    console.error('Chat stream proxy error:', error);
    sendEvent('error', { message: error.message });
  } finally {
    res.end();
  }
});

// Start Server and listen
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`  AetherChat Local Server is running on port ${PORT}`);
  console.log(`  Access the app at: http://localhost:${PORT}`);
  console.log(`=======================================================`);
});
