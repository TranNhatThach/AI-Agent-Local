const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '../data');
const CHATS_FILE = path.join(DB_DIR, 'chats.db.json');

// Ensure DB directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

// Ensure chats file exists with default object
if (!fs.existsSync(CHATS_FILE)) {
  fs.writeFileSync(CHATS_FILE, JSON.stringify({}, null, 2), 'utf-8');
}

/**
 * Atomic write helper to prevent file corruption
 */
function safeWriteJSON(filePath, data) {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tempPath, filePath);
}

/**
 * Load all chats from server database
 */
function getChats() {
  try {
    const content = fs.readFileSync(CHATS_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('Failed to read server database, using fallback:', error);
    return {};
  }
}

/**
 * Save all chats to server database
 */
function saveChats(chats) {
  try {
    safeWriteJSON(CHATS_FILE, chats);
    return true;
  } catch (error) {
    console.error('Failed to write to server database:', error);
    return false;
  }
}

/**
 * Get a specific chat thread
 */
function getChat(id) {
  const chats = getChats();
  return chats[id] || null;
}

/**
 * Update or insert a chat thread
 */
function saveChat(id, chatData) {
  const chats = getChats();
  chats[id] = {
    title: chatData.title || 'Untitled Conversation',
    messages: chatData.messages || []
  };
  saveChats(chats);
  return chats[id];
}

/**
 * Delete a chat thread
 */
function deleteChat(id) {
  const chats = getChats();
  if (chats[id]) {
    delete chats[id];
    saveChats(chats);
    return true;
  }
  return false;
}

module.exports = {
  getChats,
  saveChats,
  getChat,
  saveChat,
  deleteChat
};
