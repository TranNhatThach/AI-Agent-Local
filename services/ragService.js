const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '../data');
const KNOWLEDGE_FILE = path.join(DB_DIR, 'knowledge.db.json');

// Ensure DB directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

// Ensure knowledge database exists
if (!fs.existsSync(KNOWLEDGE_FILE)) {
  fs.writeFileSync(KNOWLEDGE_FILE, JSON.stringify({ files: {}, chunks: [] }, null, 2), 'utf-8');
}

/**
 * Atomic write helper
 */
function safeWriteJSON(filePath, data) {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tempPath, filePath);
}

/**
 * Loads RAG Database
 */
function loadKnowledgeBase() {
  try {
    const content = fs.readFileSync(KNOWLEDGE_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('Failed to read knowledge base, using fallback:', error);
    return { files: {}, chunks: [] };
  }
}

/**
 * Saves RAG Database
 */
function saveKnowledgeBase(kb) {
  try {
    safeWriteJSON(KNOWLEDGE_FILE, kb);
    return true;
  } catch (error) {
    console.error('Failed to write to knowledge base:', error);
    return false;
  }
}

/**
 * Intelligent sentence-aware chunker
 */
function chunkText(text, maxLength = 600, overlap = 120) {
  if (!text) return [];
  
  // Split into sentences using a regex
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|.+?(\s|$)/g) || [text];
  const chunks = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    if ((currentChunk + sentence).length > maxLength) {
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
      // Retain semantic overlap
      currentChunk = currentChunk.slice(-overlap) + sentence;
    } else {
      currentChunk += sentence;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

/**
 * Core embedding driver calling local Ollama or cloud endpoints
 */
async function generateEmbedding(text, config) {
  const { provider, apiBaseUrl, apiKey, model } = config;

  try {
    if (provider === 'ollama') {
      const url = apiBaseUrl || 'http://localhost:11434';
      // Use standard Ollama embedding model 'nomic-embed-text' or fallback to the active chat model
      const embedModel = 'nomic-embed-text'; 
      
      const response = await fetch(`${url}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: embedModel,
          prompt: text
        })
      });

      if (!response.ok) {
        // Fallback: try active chat model in case nomic-embed-text is not pulled
        const fallbackResponse = await fetch(`${url}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: model,
            prompt: text
          })
        });

        if (!fallbackResponse.ok) {
          throw new Error(`Embedding model failed. Make sure to pull it: "ollama pull ${embedModel}"`);
        }
        const fallbackData = await fallbackResponse.json();
        return fallbackData.embedding;
      }

      const data = await response.json();
      return data.embedding;
    } 
    else if (provider === 'openai' || provider === 'custom') {
      let targetUrl = 'https://api.openai.com/v1/embeddings';
      let headers = { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      };

      if (provider === 'custom') {
        targetUrl = `${apiBaseUrl}/embeddings`;
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: provider === 'openai' ? 'text-embedding-3-small' : model,
          input: text
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Cloud Embedding failed: ${errText}`);
      }

      const data = await response.json();
      return data.data[0].embedding;
    }
    else if (provider === 'gemini') {
      // Google Gemini native embeddings
      const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`;
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: { parts: [{ text }] }
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Gemini Embedding failed: ${errText}`);
      }

      const data = await response.json();
      return data.embedding.values;
    }
    
    throw new Error('Unsupported embedding provider');
  } catch (e) {
    console.error('Embedding Generation Error:', e.message);
    return null; // Return null so search fallback can trigger keyword matching
  }
}

/**
 * Standard Vector Cosine Similarity
 */
function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Intelligent keyword scoring fallback (TF-IDF keyword intersection)
 */
function keywordMatchScore(chunkText, queryText) {
  const queryWords = queryText.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  if (queryWords.length === 0) return 0;
  
  let score = 0;
  const chunkTextLower = chunkText.toLowerCase();

  queryWords.forEach(word => {
    if (chunkTextLower.includes(word)) {
      score += 1;
      // Bonus score for exact/frequency matches
      const occurrences = chunkTextLower.split(word).length - 1;
      score += occurrences * 0.2;
    }
  });

  return score;
}

/**
 * Bộ xử lý ngoại tuyến T3 (Biến đổi chuỗi suy nghĩ)
 * Chuyển đổi các chuỗi suy nghĩ thô, ồn ào thành cấu trúc tri thức chuẩn hóa, dễ dàng truy xuất.
 * Bao gồm các trường: Goal (Mục tiêu), Procedural Scaffold (Khung lập luận), Reflection (Phản tư), và Semantic Distillation (Tóm tắt ngữ nghĩa).
 */
function transformThinkingTrace(text) {
  const lines = text.split('\n');
  let goal = '';
  let scaffoldSteps = [];
  let reflections = [];
  let distilledKeywords = [];

  // Phân tích cú pháp dựa trên heuristic cho các chuỗi suy nghĩ
  let isParsingGoal = true;

  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Phát hiện Mục tiêu (Goal) / Định nghĩa bài toán
    if (isParsingGoal) {
      if (trimmed.toLowerCase().includes('step') || trimmed.match(/^(\d+\.|-|\*)/)) {
        isParsingGoal = false;
      } else {
        if (goal.length < 200) {
          goal += (goal ? ' ' : '') + trimmed;
        }
      }
    }

    // Phát hiện các bước trong Khung lập luận (Scaffold) (ví dụ: các gạch đầu dòng, số thứ tự, từ nối)
    if (trimmed.match(/^(\d+\.|-|\*|step|bước)/i) || trimmed.toLowerCase().includes('first') || trimmed.toLowerCase().includes('then') || trimmed.toLowerCase().includes('finally')) {
      // Làm sạch định dạng bước lập luận
      const cleanStep = trimmed.replace(/^(\d+\.|\-|\*)\s*/, '').trim();
      if (cleanStep.length > 5 && scaffoldSteps.length < 8) {
        scaffoldSteps.push(cleanStep);
      }
    }

    // Phát hiện Phản tư / Lỗi sai (Reflection) (các đoạn tự sửa lỗi, lưu ý quan trọng)
    const reflectionKeywords = ['actually', 'wait', 'mistake', 'error', 'but', 'however', 'instead of', 'correction', 'tuy nhiên', 'nhầm', 'sai', 'sửa lại'];
    if (reflectionKeywords.some(kw => trimmed.toLowerCase().includes(kw))) {
      if (reflections.length < 3) {
        reflections.push(trimmed);
      }
    }

    // Trích xuất các từ khóa/khái niệm tóm tắt để phục vụ việc nhúng Vector
    const cleanWords = trimmed
      .replace(/[^\w\sàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi, '')
      .split(/\s+/)
      .filter(w => w.length > 3 && !['about', 'would', 'should', 'could', 'their', 'there', 'these', 'those', 'trong', 'những', 'chúng'].includes(w.toLowerCase()));
    
    cleanWords.forEach(word => {
      if (!distilledKeywords.includes(word.toLowerCase())) {
        distilledKeywords.push(word.toLowerCase());
      }
    });
  }

  // Giá trị dự phòng nếu phân tích heuristic trả về kết quả rỗng
  if (!goal.trim()) {
    goal = text.slice(0, 150) + '...';
  }
  if (scaffoldSteps.length === 0) {
    scaffoldSteps = text.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 20).slice(0, 4);
  }

  // Tạo chuỗi tóm tắt ngữ nghĩa để nhúng Vector
  const distillation = `GOAL: ${goal}\nCORE LOGIC: ${scaffoldSteps.slice(0, 3).join(' -> ')}\nCONCEPTS: ${distilledKeywords.slice(0, 15).join(', ')}`;

  return {
    goal: goal.trim(),
    scaffold: scaffoldSteps.join('\n'),
    reflection: reflections.join('\n') || 'Không có ghi nhận lỗi/phản tư nào trong chuỗi suy nghĩ này.',
    distillation: distillation
  };
}

/**
 * Xử lý tài liệu: Cắt nhỏ, Nhúng Vector, lập chỉ mục với cấu trúc Biến đổi T3
 */
async function addDocument(fileName, fileText, config) {
  const kb = loadKnowledgeBase();
  
  // Nếu file đã tồn tại, xóa đi trước để tránh trùng lặp
  if (kb.files[fileName]) {
    await removeDocument(fileName);
    return addDocument(fileName, fileText, config); // Chạy lại
  }

  const chunks = chunkText(fileText);
  if (chunks.length === 0) {
    throw new Error('Tài liệu không chứa nội dung văn bản hợp lệ để lập chỉ mục.');
  }

  console.log(`[T3 Offline Transformer]: Đang xử lý file: ${fileName} | Số mảnh chunk: ${chunks.length}`);
  const parsedChunks = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunkContent = chunks[i];
    
    // Áp dụng biến đổi T3 ngoại tuyến
    const t3 = transformThinkingTrace(chunkContent);
    
    // Tạo Vector nhúng (Embedding) dựa trên chuỗi tóm tắt ngữ nghĩa (distillation) để triệt tiêu hoàn toàn nhiễu
    const vector = await generateEmbedding(t3.distillation, config);
    
    parsedChunks.push({
      id: `${fileName}_chunk_${i}`,
      file: fileName,
      text: chunkContent,
      embedding: vector, // Có thể là null nếu đang ngoại tuyến
      t3: t3 // Lưu cấu trúc tri thức T3 đã phân tách
    });
  }

  // Tải lại trạng thái KB mới nhất để lưu
  const freshKb = loadKnowledgeBase();
  freshKb.files[fileName] = {
    chunkCount: chunks.length,
    size: Buffer.byteLength(fileText, 'utf8'),
    dateAdded: new Date().toISOString()
  };
  freshKb.chunks.push(...parsedChunks);

  saveKnowledgeBase(freshKb);
  return { success: true, chunksProcessed: chunks.length };
}

/**
 * Xóa tài liệu và toàn bộ các mảnh chunk liên quan
 */
async function removeDocument(fileName) {
  const kb = loadKnowledgeBase();
  
  if (!kb.files[fileName]) return false;

  // Xóa siêu dữ liệu tài liệu
  delete kb.files[fileName];

  // Loại bỏ toàn bộ các mảnh chunk của file này
  kb.chunks = kb.chunks.filter(chunk => chunk.file !== fileName);

  saveKnowledgeBase(kb);
  return true;
}

/**
 * Tìm kiếm trong Cơ sở Tri thức (Tìm kiếm RAG - Lấy ra các vết tư duy T3 tái sử dụng)
 */
async function queryKnowledgeBase(queryText, limit = 4, config) {
  const kb = loadKnowledgeBase();
  if (kb.chunks.length === 0) return [];

  // Tạo Vector nhúng cho câu hỏi của người dùng
  const queryVector = await generateEmbedding(queryText, config);

  const results = [];

  if (queryVector) {
    console.log('[T3 RAG Engine]: Đang thực hiện tìm kiếm ngữ nghĩa cho các vết tư duy mẫu...');
    for (const chunk of kb.chunks) {
      if (chunk.embedding) {
        const similarity = cosineSimilarity(queryVector, chunk.embedding);
        results.push({
          file: chunk.file,
          text: chunk.text,
          score: similarity,
          t3: chunk.t3 // Trả về các trường T3 đã được cấu trúc hóa
        });
      } else {
        const kwScore = keywordMatchScore(chunk.text, queryText);
        results.push({
          file: chunk.file,
          text: chunk.text,
          score: kwScore * 0.05,
          t3: chunk.t3
        });
      }
    }
  } else {
    console.log('[T3 RAG Engine Fallback]: Hệ thống đang sử dụng bộ tìm kiếm dự phòng bằng từ khóa...');
    for (const chunk of kb.chunks) {
      const score = keywordMatchScore(chunk.text, queryText);
      if (score > 0) {
        results.push({
          file: chunk.file,
          text: chunk.text,
          score: score,
          t3: chunk.t3
        });
      }
    }
  }

  // Sắp xếp điểm số giảm dần và trả về top K kết quả hàng đầu
  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

module.exports = {
  addDocument,
  removeDocument,
  queryKnowledgeBase,
  loadKnowledgeBase
};
