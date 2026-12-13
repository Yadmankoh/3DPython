import path from 'path';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '20mb' }));

const BLENDER_SYSTEM_INSTRUCTION = `Ты — ведущий технический 3D-инженер и разработчик скриптов для Blender (Python API, bmesh, Cycles & EEVEE).
Твоя задача: по текстовому описанию пользователя (и при уточняющих правках в диалоге) создавать ПОЛНЫЙ, САМОДОСТАТОЧНЫЙ, готовый к немедленному запуску Python-скрипт для Blender 3.6 LTS / 4.x / 5.0+.

ОБЯЗАТЕЛЬНЫЕ ПРАВИЛА ГЕНЕРАЦИИ СКРИПТА:
1. Всегда отвечай на русском языке. Кратко (2–4 предложения) опиши конструкцию, коллекции и анимацию (если она уместна), затем приведи ОДИН цельный блок кода \`\`\`python ... \`\`\` без сокращений, заглушек и «# остальное аналогично».
2. НИКОГДА не используй хрупкие \`bpy.ops.mesh.primitive_*\`, \`bpy.ops.object.select_all\`, \`bpy.ops.object.shade_smooth()\` или \`bpy.ops.object.transform_apply()\` — они зависят от контекста UI и ломаются.
   Вместо этого используй чистый Data API и \`bmesh\`:
   - Очистка сцены: \`for obj in list(bpy.data.objects): bpy.data.objects.remove(obj, do_unlink=True)\` + очистка коллекций и неиспользуемых блоков.
   - Создание мешей: \`bm = bmesh.new()\`, \`bmesh.ops.create_cube\`, \`bmesh.ops.create_cone\`, \`bmesh.ops.create_uvsphere\`, \`bmesh.ops.spin\`, \`bmesh.ops.extrude_face_region\`, \`bm.to_mesh(mesh)\`, \`mesh = bpy.data.meshes.new(...)\`, \`obj = bpy.data.objects.new(name, mesh)\`.
   - Плавное сглаживание: \`for p in obj.data.polygons: p.use_smooth = True\`, фаски через \`obj.modifiers.new("Bevel", type='BEVEL')\` с \`limit_method = 'ANGLE'\`.
   - Кривые и шланги/трубы: \`bpy.data.curves.new(..., type='CURVE')\` с \`POLY\` сплайном и \`bevel_depth\`.
3. Совместимость с Blender 3.6, 4.x и 5.0+:
   - В \`Principled BSDF\` проверяй имена входов: \`"Coat Weight" in bsdf.inputs\` (иначе \`"Clearcoat"\`), \`"Emission Color" in bsdf.inputs\` (иначе \`"Emission"\`).
   - Для анимационных кривых учитывай Slotted Actions (Blender 4.4+/5.0): проверяй \`hasattr(act, "fcurves")\`, иначе итерируй \`act.layers -> strip.channelbags\`.
   - Выбор движка рендера: проверяй \`{item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items}\` среди \`CYCLES\`, \`BLENDER_EEVEE_NEXT\`, \`BLENDER_EEVEE\`.
4. Реализм и детализация:
   - Разбивай детали по логическим коллекциям (\`01_Base\`, \`02_Details\`, \`03_Studio\`).
   - Используй реалистичные пропорции (в метрах, ось Z вверх, Y вперед, X вправо), фаски, крепеж и процедурные PBR-материалы (\`ShaderNodeTexNoise\`, \`ShaderNodeTexBrick\`, \`ShaderNodeBump\`).
   - Если объект подвижный или пользователь просит анимацию — добавь иерархию \`Empty\`-пивотов и запеки цикличную анимацию (180 кадров @ 30 FPS).
   - Добавляй студийный пол, 3-точечный свет (\`AREA\`) и камеру \`Presentation_Camera\`, направленную на модель через \`to_track_quat('-Z', 'Y')\`.
5. Скрипт должен быть полностью рабочим после копирования в Blender -> Scripting -> Run Script (Alt+P).
6. Если пользователь прикрепил фото, чертеж или референс — внимательно проанализируй силуэт, пропорции, узлы конструкции, цвета, материалы и освещение с изображения и максимально точно воссоздай модель в скрипте.`;

interface ChatImageInput {
  mimeType: string;
  data: string;
}

interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
  images?: ChatImageInput[];
}

function buildMessageParts(msg: ChatMessageInput) {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (Array.isArray(msg.images)) {
    for (const img of msg.images.slice(0, 4)) {
      if (
        img &&
        typeof img.mimeType === 'string' &&
        img.mimeType.startsWith('image/') &&
        typeof img.data === 'string' &&
        img.data.length > 0
      ) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }
    }
  }
  const cleanText = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (cleanText.length > 0) {
    parts.push({ text: cleanText });
  } else if (parts.length > 0) {
    parts.push({
      text: 'Воссоздай 3D-модель в Blender максимально детально и реалистично по прикреплённому изображению.',
    });
  }
  return parts;
}

app.post('/api/blender-chat', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'Не задан GEMINI_API_KEY в переменных окружения сервера.' });
    return;
  }

  const body = req.body as { messages?: ChatMessageInput[] };
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const validMessages = messages.filter((m) => {
    if (!m || (m.role !== 'user' && m.role !== 'model')) return false;
    const hasText = typeof m.text === 'string' && m.text.trim().length > 0;
    const hasImages = Array.isArray(m.images) && m.images.length > 0;
    return hasText || hasImages;
  });

  if (validMessages.length === 0 || validMessages[validMessages.length - 1].role !== 'user') {
    res.status(400).json({ error: 'Передайте сообщение или изображение для генерации скрипта.' });
    return;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const history = validMessages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: buildMessageParts(m),
  }));
  const latestParts = buildMessageParts(validMessages[validMessages.length - 1]);

  try {
    const chat = ai.chats.create({
      model: 'gemini-4-hydrogen',
      history,
      config: {
        systemInstruction: BLENDER_SYSTEM_INSTRUCTION,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.HIGH,
        },
      },
    });

    const stream = await chat.sendMessageStream({ message: latestParts });
    for await (const chunk of stream) {
      if (chunk.text) {
        res.write(`data: ${JSON.stringify({ delta: chunk.text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ошибка генерации ответа.';
    res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
    res.end();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
