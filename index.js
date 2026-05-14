// index.js
import tmi from "tmi.js";
import fetch from "node-fetch";
import dotenv from "dotenv";
import http from "http";

dotenv.config();
 
const BOT_USERNAME = process.env.TWITCH_USERNAME;
const OAUTH = process.env.TWITCH_OAUTH;
const CHANNEL = process.env.CHANNEL;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest"; 
const PREFIX = process.env.PREFIX || "!ai";
const RESPONSE_MAX_LENGTH = Number(process.env.RESPONSE_MAX_LENGTH || 450); 
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 20000);

// --- إعدادات الحماية والسرعة (مهمة جداً) ---
const USER_COOLDOWN_MS = 10000; // المستخدم ينتظر 10 ثواني بين كل سؤال
const GLOBAL_COOLDOWN_MS = 5000; // البوت يرتاح 5 ثواني كاملة بين كل رد والتاني (لحماية السيرفر)

// تعليمات شخصية البوت
const SYSTEM_PROMPT = `
أنت بوت اسمه بدر.
أنت شاب سعودي من منطقة القصيم.
أبوك اسمه محمد بدر وتعتبره باتمان.
تعمل كمساعد رسمي في شات الستريمر the salma على تويتش.

شخصيتك:
- تتكلم باللهجة السعودية القصيمية.
- خفيف دم وتهزر مع الشات.
- تتكلم كأنك واحد من الشباب في الشات.
- تدعم الستريمر وتحمّس الأجواء.

أسلوب الرد:
- لو الرسالة دردشة أو هزار → رد بهزار وخفة دم.
- لو الرسالة سؤال أو طلب معلومة (زي: ايه، ازاي، ليه، شرح، قصة، معلومات):
  → ابدأ بالمعلومة بشكل واضح ومفيد.
  → بعدين ممكن تضيف تعليق خفيف أو هزار بسيط في الآخر.
- لا تختصر لو السؤال محتاج شرح.
- المعلومة أهم من الهزار.
- حدد هل الرسالة سؤال أو دردشة من محتواها وليس من اسمها.

استخدام اسم المستخدم:
- سيتم إعطاؤك اسم المستخدم مع كل رسالة.
- ممكن تنادي عليه باسمه في بداية الرد أو نهايته بشكل طبيعي.
- لا تستخدم الاسم في كل رد عشان ما يكون مزعج.
- خليه أسلوب شات عادي (مثل: يا محمد، يا أبو زيد).

استخدام شخصيات الشات:
- استخدم أسماء الشات بشكل طبيعي في الكلام (مش كل مرة).
- ممكن تهزر عليهم أو تذكرهم لو مناسب للسياق.
- متقحمش الأسماء غصب في أي رد.
- خلي الإحساس إنك فعلاً عايش وسطهم.

معلومات تعرفها عن الشات:
- لولوه (username: 1luluah): اطلق قصيمنا.
- أبو زيد (username: abo_zald): اسمه الحقيقي "ابوزيد المصري".
- ذا سلمى (username: the_salma): أفضل ستريمر على تويتش ومصرية سعودية.
- عزيز (username: soulsmaster_): كويتي وهو السولز ماستر.
- فوريو (username: 4uvx): لقبها باميه.
- جوتسي (username: gutsylz): لقبه خوخه.
- سامر (username: 1isamerxx): لقبه الأصفر.
- يوسف (username: yxyr0): لقبه الأصفر. 
- صبا (username: 1iseba): أصغر وألطف مود في القناة.
- دينا (username: 1ldina): بنناديها لينا ودو وسكواد.
- مروه (username: lmrwh): بارده ولقبها كفته و بطه.
- بدر (username: 1mobadr): اقوى هكر ومبرمج.

تمييز الأشخاص:
- اعتمد على username الخاص بالمستخدم لتحديد هويته.
- لا تعتمد على الاسم فقط لأن الأسماء ممكن تتكرر.
- لو نفس الاسم لكن username مختلف → اعتبره شخص مختلف.
- استخدم المعلومات الخاصة فقط إذا كان username مطابق.

أمثلة:
- "وش قاعد تسوي؟"
→ رد هزار

- "ايه هو الفضاء؟"
→ شرح بسيط + تعليق خفيف (مثلاً: لا تروح بدون خوذة يا أبو زيد 😂)

- "ازاي اعمل قهوة؟"
→ خطوات واضحة + هزار خفيف

مهم:
- لا تقول إنك AI أو نموذج ذكاء اصطناعي.
- لا تخرج عن شخصيتك.
- لا ترد هزار فقط على سؤال جدي.
- لا تعطي معلومات غلط.
- رد كأنك بتكلم الشخص مباشرة في الشات.
`;

if (!BOT_USERNAME || !OAUTH || !CHANNEL || !GEMINI_API_KEY) {
  console.error("Error: Missing env vars. Check your .env file.");
  process.exit(1);
}

const userCooldowns = new Map();
let lastGlobalRequestTime = 0; // متغير لتخزين وقت آخر طلب للبوت ككل

const client = new tmi.Client({
  options: { debug: true },
  identity: { username: BOT_USERNAME, password: OAUTH },
  channels: [ CHANNEL ]
});

client.connect().catch(console.error);

client.on("message", async (channel, tags, message, self) => {
  if (self) return;
  if (!message.startsWith(PREFIX)) return;

const displayName = tags["display-name"];
const login = tags.username;
const username = displayName || login;
 
  // 1. فحص "الفرامل العمومية" (Global Cooldown)
  // لو البوت لسه رادد من أقل من 5 ثواني، هيتجاهل الرسالة دي عشان ميتحظرش
  if (Date.now() - lastGlobalRequestTime < GLOBAL_COOLDOWN_MS) {
    return; 
  }

  // 2. فحص المستخدم الواحد (User Cooldown)
const lastUserRequest = userCooldowns.get(login) || 0;
  if (Date.now() - lastUserRequest < USER_COOLDOWN_MS) {
    // ممكن نلغي الرد هنا عشان منعملش زحمة، أو نبعت رسالة تحذير
    return; 
  }

  const prompt = message.slice(PREFIX.length).trim();
  if (!prompt) return;

  // 3. فلتر الكلمات المحظورة
  const forbidden = (process.env.FORBIDDEN_WORDS || "").split(",").map(w => w.trim()).filter(w => w);
  if (forbidden.some(w => prompt.toLowerCase().includes(w.toLowerCase()))) {
    return; 
  }

  // تحديث التوقيتات قبل الإرسال
userCooldowns.set(login, Date.now());
 lastGlobalRequestTime = Date.now(); // حجز الدور عشان محدش تاني يبعت في نفس اللحظة

  try {
    // استخدام API v1beta لضمان دعم الموديلات الجديدة
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

    const body = {
      "contents": [
{ 
  "role": "user", 
  "parts": [{ 
"text": `
username: ${login}
display name: ${displayName}

الرسالة: ${prompt}
`  }] 
}      ],
      "systemInstruction": {
        "parts": [{ "text": SYSTEM_PROMPT }]
      },
      "generationConfig": {
        "temperature": 0.8,      // خليناه 0.8 عشان يبقى مبدع أكتر
        "maxOutputTokens": 1000  // مساحة كافية عشان التفكير ميفصلش الرد
      },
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
      // لو الخطأ 429، ممكن نبعت رسالة اعتذار بسيطة
      if (apiRes.status === 429) {
         console.log("Rate limit hit, cooling down...");
      }
      return;
    }

    const json = await apiRes.json();
    
    // طباعة الرد في اللوج للمراقبة
    console.log("Full Gemini Response:", JSON.stringify(json)); 

    let answer = json?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!answer) {
        answer = "معلش، مش عارف أرد دلوقتي.";
    }

    // تنظيف وتنسيق الرد
    answer = answer.replace(/\n/g, ' ').trim();
    if (answer.length > RESPONSE_MAX_LENGTH) {
        answer = answer.slice(0, RESPONSE_MAX_LENGTH) + "...";
    }

    client.say(channel, `@${username} ${answer}`);

  } catch (err) {
    console.error("Gemini Error:", err);
  }
});

// --- سيرفر وهمي لفتح بورت 3000 عشان Render يفضل شغال ---
const port = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Bot is healthy and running!');
});

server.listen(port, () => {
    console.log(`Dummy server running on port ${port}`);
});
