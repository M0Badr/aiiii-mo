// index.js
import tmi from "tmi.js";
import fetch from "node-fetch";
import dotenv from "dotenv"; // يفضل استخدام مكتبة لقراءة ملف .env
import http from "http";

dotenv.config();

const BOT_USERNAME = process.env.TWITCH_USERNAME;
const OAUTH = process.env.TWITCH_OAUTH;
const CHANNEL = process.env.CHANNEL;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash"; 
const PREFIX = process.env.PREFIX || "!ai";
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS || 10000); // خليناها 10 ثواني
const RESPONSE_MAX_LENGTH = Number(process.env.RESPONSE_MAX_LENGTH || 450); // تويتش آخره 500
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 15000);

// تعليمات شخصية البوت (مهمة جداً عشان الردود تكون قصيرة ومناسبة للشات)
const SYSTEM_PROMPT = "أنت مساعد ذكي في شات تويتش. ردودك يجب أن تكون قصيرة جداً، مضحكة، ومفيدة. لا تستخدم تنسيقات معقدة. تكلم باللهجة المصرية.";

if (!BOT_USERNAME || !OAUTH || !CHANNEL || !GEMINI_API_KEY) {
  console.error("Error: Missing env vars. Check your .env file.");
  process.exit(1);
}

const cooldowns = new Map();

const client = new tmi.Client({
  options: { debug: true },
  identity: { username: BOT_USERNAME, password: OAUTH },
  channels: [ CHANNEL ]
});

client.connect().catch(console.error);

client.on("message", async (channel, tags, message, self) => {
  if (self) return;
  if (!message.startsWith(PREFIX)) return;

  const username = tags["display-name"] || tags.username;
  
  // Cooldown Check
  const last = cooldowns.get(username) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    // ممكن نلغي الرد هنا عشان منعملش زحمة في الشات لو حد بيعمل سبام
    return; 
  }
  cooldowns.set(username, Date.now());

  const prompt = message.slice(PREFIX.length).trim();
  if (!prompt) return;

  // Word Filter
  const forbidden = (process.env.FORBIDDEN_WORDS || "").split(",").map(w => w.trim()).filter(w => w);
  if (forbidden.some(w => prompt.toLowerCase().includes(w.toLowerCase()))) {
    return; // تجاهل الرسالة السيئة
  }

  // Optional: Send a specific emoji to show bot is thinking (instead of text to reduce spam)
  // client.say(channel, `@${username} 🤖...`); 

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

    const body = {
      "contents": [
        { "role": "user", "parts": [{ "text": prompt }] }
      ],
      "systemInstruction": {
        "parts": [{ "text": SYSTEM_PROMPT }]
      },
      "generationConfig": {
        "temperature": 0.7,
        "maxOutputTokens": 1000
      },
      // الإضافة الجديدة: إلغاء فلاتر الأمان عشان ميعملش بلوك
      "safetySettings": [
        { "category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE" },
        { "category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE" },
        { "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE" },
        { "category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE" }
      ]
    };

    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const apiRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    clearTimeout(id);

    if (!apiRes.ok) {
      const txt = await apiRes.text();
      console.error(`API Error: ${txt}`);
      return;
    }

    const json = await apiRes.json();
    
    // سطر مهم جداً: هيطبع رد جوجل في اللوج عشان نشوف المشكلة فين لو مردش
    console.log("Full Gemini Response:", JSON.stringify(json)); 

    let answer = json?.candidates?.[0]?.content?.parts?.[0]?.text;

    // لو مفيش رد، نكتب السبب من JSON
    if (!answer) {
        answer = "جوجل مبعتش رد (ممكن بسبب فلاتر الأمان). بص على اللوج.";
    }

    // تنظيف الرد
    answer = answer.replace(/\n/g, ' ').trim();
    if (answer.length > RESPONSE_MAX_LENGTH) {
        answer = answer.slice(0, RESPONSE_MAX_LENGTH) + "...";
    }

    client.say(channel, `@${username} ${answer}`);

  } catch (err) {
    console.error("Gemini Error:", err);
  }
});

// --- خدعة لفتح بورت عشان Render ميفصلش البوت ---
const port = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Bot is running!');
});

server.listen(port, () => {
    console.log(`Server running on port ${port}`);
});